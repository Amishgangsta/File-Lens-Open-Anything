// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
/**
 * NTFS evidence files, read by File Lens itself: the master file table ($MFT) and the change journal
 * ($Extend\$UsnJrnl:$J, USN records V2, V3 and V4), alone, paired, or straight out of an NTFS volume image.
 * Every file the MFT knows (also deleted entries still in it), its two sets of times, sizes and named streams;
 * every journal record with its reasons and, through the MFT, its full path. Pure functions; nothing is written.
 */

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset + o, 8).getBigUint64(0, true);
const n64 = (b: Uint8Array, o: number) => Number(u64(b, o));
const utf16 = (b: Uint8Array, o: number, chars: number) => { let s = ''; for (let i = 0; i < chars; i++) s += String.fromCharCode(u16(b, o + 2 * i)); return s; };
/** Windows FILETIME (100 ns since 1601) to milliseconds since 1970, or undefined when empty. */
export const filetime = (b: Uint8Array, o: number) => { const v = u64(b, o); return v === 0n ? undefined : Number(v / 10000n) - 11644473600000; };
export const fileRef = (v: bigint) => ({ record: Number(v & 0xffffffffffffn), seq: Number(v >> 48n) });

export interface Times { created?: number; modified?: number; mftModified?: number; accessed?: number }
export interface MftEntry {
  record: number; seq: number; inUse: boolean; dir: boolean; name: string; names: string[]; parent?: number; parentSeq?: number;
  si: Times; fn: Times; size?: number; allocated?: number; attributes?: number; streams: { name: string; size: number }[];
  base?: number; path?: string; resident?: boolean; usn?: number; notes: string[];
}
export interface Mft { recordSize: number; entries: MftEntry[]; byRecord: Map<number, MftEntry>; bad: number; empty: number; notes: string[] }

/** Undo the update-sequence fixups of one record (a copy). */
function fixup(rec: Uint8Array): Uint8Array | null {
  const r = rec.slice(); const ofs = u16(r, 4), cnt = u16(r, 6); if (ofs + cnt * 2 > r.length || cnt < 1) return null;
  const usn = u16(r, ofs); let match = 0, miss = 0, already = 0;
  for (let i = 1; i < cnt; i++) { const end = i * 512 - 2; if (end + 2 > r.length) break; if (u16(r, end) === usn) match++; else { miss++; if (u16(r, end) === u16(r, ofs + 2 * i)) already++; } }
  if (miss && !(match === 0 && already === miss)) return null; // torn record
  if (match) for (let i = 1; i < cnt; i++) { const end = i * 512 - 2; if (end + 2 > r.length) break; r[end] = r[ofs + 2 * i]; r[end + 1] = r[ofs + 2 * i + 1]; }
  return r; // (when no sector end matched and all hold the saved bytes, a tool like ntfscat already undid the fixups)
}
function times(b: Uint8Array, o: number): Times { return { created: filetime(b, o), modified: filetime(b, o + 8), mftModified: filetime(b, o + 16), accessed: filetime(b, o + 24) }; }
/** Data runs of a non-resident attribute: [start cluster (null = sparse), clusters][]. */
export function dataRuns(b: Uint8Array, o: number, end: number): [number | null, number][] {
  const runs: [number | null, number][] = []; let lcn = 0;
  while (o < end && b[o] !== 0) {
    const h = b[o++], ln = h & 0xf, of = h >> 4; if (!ln || o + ln + of > end) break;
    let len = 0; for (let i = 0; i < ln; i++) len += b[o + i] * 2 ** (8 * i); o += ln;
    if (!of) { runs.push([null, len]); continue; }
    let d = 0; for (let i = 0; i < of; i++) d += b[o + i] * 2 ** (8 * i); if (b[o + of - 1] & 0x80) d -= 2 ** (8 * of); o += of;
    lcn += d; runs.push([lcn, len]);
  }
  return runs;
}
interface Attr { type: number; name: string; nonResident: boolean; value?: Uint8Array; size: number; allocated: number; runs?: [number | null, number][] }
function attrs(r: Uint8Array): Attr[] {
  const out: Attr[] = []; let o = u16(r, 0x14); const used = Math.min(u32(r, 0x18), r.length);
  while (o + 16 <= used) {
    const type = u32(r, o); if (type === 0xffffffff) break; const len = u32(r, o + 4); if (len < 16 || o + len > used) break;
    const nonRes = r[o + 8] === 1, nlen = r[o + 9], noff = u16(r, o + 10); const name = nlen ? utf16(r, o + noff, nlen) : '';
    if (!nonRes) { const vl = u32(r, o + 0x10), vo = u16(r, o + 0x14); const value = r.subarray(o + vo, o + vo + vl); out.push({ type, name, nonResident: false, value, size: vl, allocated: vl }); }
    else out.push({ type, name, nonResident: true, size: n64(r, o + 0x30), allocated: n64(r, o + 0x28), runs: dataRuns(r, o + u16(r, o + 0x20), o + len) });
    o += len;
  }
  return out;
}
const NS_RANK = [1, 3, 0, 2]; // namespace → preference (Win32 and Win32&DOS first, DOS last)
/** One FILE record (already sized), or null when it is not one. */
export function parseMftRecord(raw: Uint8Array, number: number): MftEntry | null {
  if (raw[0] !== 0x46 || raw[1] !== 0x49 || raw[2] !== 0x4c || raw[3] !== 0x45) return null;
  const r = fixup(raw); if (!r) return null;
  const flags = u16(r, 0x16); const base = n64(r, 0x20) & 0xffffffffffff;
  const e: MftEntry = { record: number, seq: u16(r, 0x10), inUse: !!(flags & 1), dir: !!(flags & 2), name: '', names: [], si: {}, fn: {}, streams: [], base: base || undefined, notes: [] };
  let best = -1;
  for (const a of attrs(r)) {
    if (a.type === 0x10 && a.value && a.value.length >= 0x30) { e.si = times(a.value, 0); e.attributes = u32(a.value, 0x20); if (a.value.length >= 0x48) e.usn = n64(a.value, 0x40); }
    else if (a.type === 0x30 && a.value && a.value.length >= 0x42) {
      const v = a.value, nl = v[0x40], ns = v[0x41]; const nm = utf16(v, 0x42, nl); const p = fileRef(u64(v, 0));
      if (!e.names.includes(nm)) e.names.push(nm);
      const rank = NS_RANK[ns] ?? 0;
      if (rank > best) { best = rank; e.name = nm; e.parent = p.record; e.parentSeq = p.seq; e.fn = times(v, 8); if (e.size === undefined) e.size = n64(v, 0x30); }
    } else if (a.type === 0x80) {
      if (a.name) e.streams.push({ name: a.name, size: a.size });
      else { e.size = a.size; e.allocated = a.allocated; e.resident = !a.nonResident; }
    }
  }
  return e;
}
/** The whole $MFT: every record, extension records merged into their base, paths built from parents. */
export function readMft(b: Uint8Array, o: { max?: number } = {}): Mft {
  const notes: string[] = []; let size = 1024;
  if (b.length >= 0x20 && u32(b, 0) === 0x454c4946) { const s = u32(b, 0x1c); if ([1024, 2048, 4096].includes(s)) size = s; }
  const count = Math.min(Math.floor(b.length / size), o.max ?? 4_000_000);
  if (Math.floor(b.length / size) > count) notes.push(`Only the first ${count.toLocaleString()} records were read.`);
  const entries: MftEntry[] = []; const byRecord = new Map<number, MftEntry>(); let bad = 0, empty = 0; const ext: MftEntry[] = [];
  for (let i = 0; i < count; i++) {
    const raw = b.subarray(i * size, (i + 1) * size); if (raw[0] === 0) continue;
    const e = parseMftRecord(raw, i); if (!e) { bad++; continue; }
    if (e.base) { ext.push(e); continue; }
    if (!e.inUse && !e.names.length && !e.streams.length && e.size === undefined) { empty++; continue; } // formatted, never used
    entries.push(e); byRecord.set(i, e);
  }
  for (const x of ext) { const b0 = byRecord.get(x.base!); if (!b0) continue; for (const n of x.names) if (!b0.names.includes(n)) b0.names.push(n); if (!b0.name && x.name) { b0.name = x.name; b0.parent = x.parent; b0.parentSeq = x.parentSeq; b0.fn = x.fn; } b0.streams.push(...x.streams); if (b0.size === undefined) b0.size = x.size; }
  for (const e of entries) e.path = pathOf(byRecord, e.record);
  for (const e of entries) if (e.si.created && e.fn.created && e.si.created < e.fn.created - 1000) e.notes.push('Created time in $STANDARD_INFORMATION is earlier than in $FILE_NAME: the visible times may have been changed by a program.');
  if (bad) notes.push(`${bad} record(s) did not pass their checks (torn or overwritten).`);
  return { recordSize: size, entries, byRecord, bad, empty, notes };
}
export function pathOf(m: Map<number, MftEntry>, rec: number): string {
  const parts: string[] = []; let cur = m.get(rec); const seen = new Set<number>();
  if (cur && !cur.name && cur.parent === undefined) return `<record ${rec}: no name (reserved)>`;
  while (cur && cur.record !== 5 && !seen.has(cur.record)) {
    seen.add(cur.record); parts.unshift(cur.name || `<record ${cur.record}>`);
    const p = cur.parent === undefined ? undefined : m.get(cur.parent);
    if (!p) { parts.unshift(cur.parent === undefined ? '?' : `<record ${cur.parent}>`); break; }
    if (p.seq !== cur.parentSeq && p.record !== 5) { parts.unshift(`<record ${p.record}, reused>`); break; }
    cur = p;
  }
  return `\\${parts.join('\\')}`;
}

// ── change journal ─────────────────────────────────────────────────────────
export const REASONS: [number, string][] = [[0x1, 'data overwrite'], [0x2, 'data extend'], [0x4, 'data truncation'], [0x10, 'named data overwrite'], [0x20, 'named data extend'], [0x40, 'named data truncation'], [0x100, 'file create'], [0x200, 'file delete'], [0x400, 'EA change'], [0x800, 'security change'], [0x1000, 'rename old name'], [0x2000, 'rename new name'], [0x4000, 'indexable change'], [0x8000, 'basic info change'], [0x10000, 'hard link change'], [0x20000, 'compression change'], [0x40000, 'encryption change'], [0x80000, 'object id change'], [0x100000, 'reparse point change'], [0x200000, 'stream change'], [0x400000, 'transacted change'], [0x800000, 'integrity change'], [0x80000000, 'close']];
const ATTRS: [number, string][] = [[0x1, 'read-only'], [0x2, 'hidden'], [0x4, 'system'], [0x10, 'directory'], [0x20, 'archive'], [0x100, 'temporary'], [0x200, 'sparse'], [0x400, 'reparse point'], [0x800, 'compressed'], [0x1000, 'offline'], [0x2000, 'not indexed'], [0x4000, 'encrypted']];
export const reasonNames = (r: number) => REASONS.filter(([b]) => (r & b) >>> 0 === b).map(([, n]) => n);
export const attrNames = (a: number) => ATTRS.filter(([b]) => a & b).map(([, n]) => n);
export interface UsnRecord { offset: number; version: number; usn: number; time?: number; file: { record: number; seq: number; high?: string }; parent: { record: number; seq: number; high?: string }; name: string; reasons: number; source: number; attributes: number; extents?: { offset: number; length: number }[]; path?: string; pathNote?: string }
const ref128 = (b: Uint8Array, o: number) => { const lo = fileRef(u64(b, o)); const hi = u64(b, o + 8); return hi ? { ...lo, high: hi.toString(16) } : lo; };
/** Every USN record in a $J stream (sparse zero regions skipped). */
export function readUsn(b: Uint8Array, o: { max?: number } = {}): { records: UsnRecord[]; skippedZero: number; notes: string[] } {
  const records: UsnRecord[] = []; const notes: string[] = []; let p = 0, zero = 0; const max = o.max ?? 2_000_000;
  while (p + 8 <= b.length && records.length < max) {
    const len = u32(b, p);
    if (len === 0) { zero += 8; p += 8; continue; }
    const major = u16(b, p + 4);
    if (len < 0x38 || len % 8 || len > 0x10000 || p + len > b.length || ![2, 3, 4].includes(major)) { p += 8; continue; }
    const r = b.subarray(p, p + len);
    try {
      if (major === 2) { const nl = u16(r, 0x38), no = u16(r, 0x3a); records.push({ offset: p, version: 2, file: fileRef(u64(r, 8)), parent: fileRef(u64(r, 0x10)), usn: n64(r, 0x18), time: filetime(r, 0x20), reasons: u32(r, 0x28), source: u32(r, 0x2c), attributes: u32(r, 0x34), name: utf16(r, no, nl / 2) }); }
      else if (major === 3) { const nl = u16(r, 0x48), no = u16(r, 0x4a); records.push({ offset: p, version: 3, file: ref128(r, 8), parent: ref128(r, 0x18), usn: n64(r, 0x28), time: filetime(r, 0x30), reasons: u32(r, 0x38), source: u32(r, 0x3c), attributes: u32(r, 0x44), name: utf16(r, no, nl / 2) }); }
      else { const ne = u16(r, 0x3c), es = u16(r, 0x3e) || 16; const ex: { offset: number; length: number }[] = []; for (let k = 0; k < ne && 0x40 + k * es + 16 <= r.length; k++) ex.push({ offset: n64(r, 0x40 + k * es), length: n64(r, 0x48 + k * es) }); records.push({ offset: p, version: 4, file: ref128(r, 8), parent: ref128(r, 0x18), usn: n64(r, 0x28), reasons: u32(r, 0x30), source: u32(r, 0x34), attributes: 0, name: '', extents: ex }); }
    } catch { notes.push(`Record at byte ${p} is cut off.`); }
    p += len;
  }
  if (records.length >= max) notes.push(`Stopped after ${max.toLocaleString()} records.`);
  return { records, skippedZero: zero, notes };
}
/** Full paths for journal records: the MFT's current tree, else names learnt from the journal itself. */
export function pairUsn(records: UsnRecord[], mft?: Mft) {
  const fromJournal = new Map<number, { name: string; parent: number }>();
  for (const r of records) if (r.name && !r.file.high) fromJournal.set(r.file.record, { name: r.name, parent: r.parent.record });
  const dirPath = (rec: number, depth = 0): string | undefined => {
    if (rec === 5) return '';
    const e = mft?.byRecord.get(rec); if (e?.path) return e.path === '\\' ? '' : e.path;
    const j = fromJournal.get(rec); if (!j || depth > 64) return undefined;
    const up = dirPath(j.parent, depth + 1); return up === undefined ? undefined : `${up}\\${j.name}`;
  };
  for (const r of records) {
    if (r.file.high) { r.pathNote = '128-bit file id (ReFS or not NTFS-style): not paired'; continue; }
    const up = dirPath(r.parent.record);
    const name = r.name || mft?.byRecord.get(r.file.record)?.name || '';
    r.path = up === undefined ? `<folder record ${r.parent.record}>\\${name}` : `${up}\\${name}`;
    const e = mft?.byRecord.get(r.file.record);
    if (mft) r.pathNote = !e ? 'not in the MFT' : e.seq !== r.file.seq ? `MFT record ${r.file.record} now holds ${e.inUse ? '' : 'a deleted '}${e.path ?? e.name} (sequence ${e.seq}, journal had ${r.file.seq})` : e.inUse ? undefined : 'deleted (record still in the MFT)';
  }
  return records;
}
export function summariseUsn(records: UsnRecord[]) {
  const by: Record<string, number> = {}; const files = new Map<string, number>(); const ext = new Map<string, number>(); const renames: { from: string; to: string; time?: number; usn: number }[] = [];
  const created: UsnRecord[] = [], deleted: UsnRecord[] = []; const oldName = new Map<number, UsnRecord>();
  for (const r of records) {
    for (const n of reasonNames(r.reasons)) by[n] = (by[n] ?? 0) + 1;
    const key = r.path ?? r.name; files.set(key, (files.get(key) ?? 0) + 1);
    if (r.reasons & 0x100 && r.reasons & 0x80000000) created.push(r);
    if (r.reasons & 0x200 && r.reasons & 0x80000000) deleted.push(r);
    if (r.reasons & 0x1000) oldName.set(r.file.record, r);
    if (r.reasons & 0x2000) { const o = oldName.get(r.file.record); if (o) { oldName.delete(r.file.record); renames.push({ from: o.path ?? o.name, to: r.path ?? r.name, time: r.time, usn: r.usn }); const e = /\.[^.\\]+$/.exec(r.name)?.[0]; if (e && e !== /\.[^.\\]+$/.exec(o.name)?.[0]) ext.set(e, (ext.get(e) ?? 0) + 1); } }
  }
  const t = records.map((r) => r.time).filter((x): x is number => x !== undefined);
  return { records: records.length, versions: [...new Set(records.map((r) => r.version))], from: t.length ? Math.min(...t) : undefined, to: t.length ? Math.max(...t) : undefined, reasons: by,
    created: created.length, deleted: deleted.length, renames, renamedTo: [...ext].sort((a, b) => b[1] - a[1]).map(([e, n]) => ({ extension: e, count: n })),
    busiest: [...files].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([path, n]) => ({ path, records: n })) };
}

// ── straight from a volume image ───────────────────────────────────────────
export interface NtfsBoot { bytesPerSector: number; clusterSize: number; mftLcn: number; recordSize: number; totalSectors: number; serial: string }
export function readBoot(b: Uint8Array): NtfsBoot | null {
  if (String.fromCharCode(...b.subarray(3, 11)) !== 'NTFS    ') return null;
  const bps = u16(b, 0x0b), spcRaw = b[0x0d]; const spc = spcRaw > 0x80 ? 2 ** (256 - spcRaw) : spcRaw; const cs = bps * spc;
  const cpr = (b[0x40] << 24) >> 24; const recordSize = cpr < 0 ? 2 ** -cpr : cpr * cs;
  return { bytesPerSector: bps, clusterSize: cs, mftLcn: n64(b, 0x30), recordSize, totalSectors: n64(b, 0x28), serial: u64(b, 0x48).toString(16).toUpperCase() };
}
/** Read a non-resident stream by its runs; sparse runs give no bytes but keep their place (returns pieces). */
type Reader = (off: number, len: number) => Uint8Array | Promise<Uint8Array>;
async function readRuns(img: Reader, runs: [number | null, number][], cs: number, size: number, cap: number, fromVcn = 0) {
  const out = new Uint8Array(Math.max(0, Math.min(size - fromVcn * cs, cap))); let vcn = 0;
  for (const [lcn, len] of runs) {
    const at = (vcn - fromVcn) * cs; vcn += len; if (at < 0 || lcn === null) continue;
    const n = Math.min(len * cs, out.length - at); if (n <= 0) break;
    out.set(await img(lcn * cs, n), at);
  }
  return out;
}
/** $MFT and the $J journal out of an NTFS image (or a readable volume). */
export async function readNtfsImage(img: Reader, o: { maxMft?: number; maxJournal?: number } = {}) {
  const boot = readBoot(await img(0, 512)); if (!boot) throw new Error('Not an NTFS volume: no NTFS boot sector.');
  const rec0 = await img(boot.mftLcn * boot.clusterSize, boot.recordSize); const e0 = fixup(rec0); if (!e0) throw new Error('The first MFT record is damaged.');
  const data = attrs(e0).find((a) => a.type === 0x80 && !a.name && a.nonResident); if (!data?.runs) throw new Error('No $MFT data runs.');
  const mftBytes = await readRuns(img, data.runs, boot.clusterSize, data.size, o.maxMft ?? 512 * 1024 * 1024);
  const mft = readMft(mftBytes);
  const usnEntry = mft.entries.find((e) => e.name === '$UsnJrnl' && e.parent === 11);
  let journal: Uint8Array | undefined; let journalNote: string | undefined;
  if (usnEntry) {
    const raw = mftBytes.subarray(usnEntry.record * mft.recordSize, (usnEntry.record + 1) * mft.recordSize); const r = fixup(raw)!;
    const j = attrs(r).find((a) => a.type === 0x80 && a.name === '$J');
    if (j?.runs) {
      // the start of $J is sparse (older records freed): begin at the first stored cluster
      let firstVcn = 0; for (const [l, n] of j.runs) { if (l !== null) break; firstVcn += n; }
      journal = await readRuns(img, j.runs, boot.clusterSize, j.size, o.maxJournal ?? 256 * 1024 * 1024, firstVcn);
      journalNote = `$J holds ${j.size.toLocaleString()} bytes; the first ${(firstVcn * boot.clusterSize).toLocaleString()} were freed; ${journal.length.toLocaleString()} bytes read.`;
    }
    else if (j?.value) journal = j.value;
  } else journalNote = 'This volume has no change journal ($Extend\\$UsnJrnl).';
  return { boot, mft, mftBytes, journal, journalNote };
}
export const isMft = (b: Uint8Array) => b.length >= 48 && u32(b, 0) === 0x454c4946 && (u32(b, 0x1c) === 1024 || u32(b, 0x1c) === 4096);
export const isUsnName = (name: string) => /(^|[\\/])(\$J|\$UsnJrnl(-?\$J)?|usnjrnl|\$UsnJrnl%3A\$J)(\.[a-z0-9]+)?$|\.usn$/i.test(name) || /usn.?jrnl/i.test(name);
export const isNtfsImage = (b: Uint8Array) => b.length >= 11 && String.fromCharCode(...b.subarray(3, 11)) === 'NTFS    ';

/** What kind of NTFS evidence file this is, from its first bytes and its name. */
export function ntfsKind(b: Uint8Array, name: string): 'image' | 'mft' | 'usn' | undefined {
  if (isNtfsImage(b)) return 'image';
  if (isMft(b)) return 'mft';
  for (let p = 0; p + 8 <= b.length; p += 8) {
    const len = u32(b, p); if (!len) continue;
    const v = u16(b, p + 4); if (len < 0x38 || len % 8 || len > 0x10000 || u16(b, p + 6) !== 0 || p + 0x4c > b.length) return undefined;
    const nameAt = v === 2 ? [u16(b, p + 0x38), u16(b, p + 0x3a), 0x3c] : v === 3 ? [u16(b, p + 0x48), u16(b, p + 0x4a), 0x4c] : null;
    if (v === 4) return u16(b, p + 0x3e) === 16 && 0x40 + u16(b, p + 0x3c) * 16 === len ? 'usn' : undefined;
    return nameAt && nameAt[1] === nameAt[2] && nameAt[0] > 0 && nameAt[0] % 2 === 0 && nameAt[2] + nameAt[0] <= len ? 'usn' : undefined;
  }
  return b.length && isUsnName(name) ? 'usn' : undefined;
}
export const fmtWhen = (ms?: number) => (ms === undefined ? '' : new Date(ms).toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z').replace(/\.000Z$/, 'Z'));
export interface NtfsStudy { kind: 'image' | 'mft' | 'usn'; boot?: NtfsBoot; mft?: Mft; usn?: UsnRecord[]; usnSkipped?: number; summary?: ReturnType<typeof summariseUsn>; notes: string[] }
/** One evidence file (or a volume image), optionally paired with the other half (MFT + $J). */
export async function openNtfs(kind: 'image' | 'mft' | 'usn', src: { read?: Reader; bytes?: Uint8Array }, pair: { mft?: Uint8Array; usn?: Uint8Array } = {}): Promise<NtfsStudy> {
  const notes: string[] = []; let mft: Mft | undefined; let journal: Uint8Array | undefined; let boot: NtfsBoot | undefined;
  if (kind === 'image') { const r = await readNtfsImage(src.read ?? ((o, l) => src.bytes!.subarray(o, o + l))); boot = r.boot; mft = r.mft; journal = r.journal; if (r.journalNote) notes.push(r.journalNote); }
  else if (kind === 'mft') { mft = readMft(src.bytes!); journal = pair.usn; }
  else { journal = src.bytes; if (pair.mft) mft = readMft(pair.mft); }
  if (mft) notes.push(...mft.notes);
  if (kind === 'usn' && !mft) notes.push('Paths come from names in the journal itself; pair it with the $MFT of the same volume for full paths and to see which files still exist.');
  let usn: UsnRecord[] | undefined; let usnSkipped: number | undefined;
  if (journal) { const r = readUsn(journal); usn = pairUsn(r.records, mft); usnSkipped = r.skippedZero; notes.push(...r.notes); }
  return { kind, boot, mft, usn, usnSkipped, summary: usn ? summariseUsn(usn) : undefined, notes };
}
