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
 * UEFI flash images read without running anything: firmware volumes, the FFS files in them (type, name, size) and
 * their sections (PE32 drivers, names, dependency expressions, nested volumes; LZMA-compressed sections unpacked),
 * taking chosen parts out with a record of where every byte came from, and the variable stores (EDK2/OVMF
 * authenticated and plain, AMI NVAR) with each variable's name, vendor, attributes and data.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const guidAt = (b: Buffer, o: number) => { const h = (s: number, e: number) => b.subarray(o + s, o + e).toString('hex');
  return `${b.readUInt32LE(o).toString(16).padStart(8, '0')}-${b.readUInt16LE(o + 4).toString(16).padStart(4, '0')}-${b.readUInt16LE(o + 6).toString(16).padStart(4, '0')}-${h(8, 10)}-${h(10, 16)}`; };
const GUIDS: Record<string, string> = {
  '8c8ce578-8a3d-4f1c-9935-896185c32dd3': 'FFS2 file system', '5473c07a-3dcb-4dca-bd6f-1e9689e7349a': 'FFS3 file system', 'fff12b8d-7696-4c8b-a985-2747075b4f50': 'NV data (variables)',
  '7a9354d9-0468-444a-81ce-0bf617d890df': 'FFS (AMI)', '04adeead-61ff-4d31-b6ba-64f8bf901f5a': 'Apple boot volume',
  'ee4e5898-3914-4259-9d6e-dc7bd79403cf': 'LZMA compressed', 'd42ae6bd-1352-4bfb-909a-ca72a6eae889': 'LZMA (x86 filter) compressed', '3d532050-5cda-4fd0-879e-0f7f630d5afb': 'Brotli compressed', 'fc1bcdb0-7d31-49aa-936a-a4600d9dd083': 'CRC32 checked',
  'aaf32c78-947b-439a-a180-2e144ec37792': 'authenticated variable store', 'ddcf3616-3275-4164-98b6-fe85707ffe7d': 'variable store', '8be4df61-93ca-11d2-aa0d-00e098032b8c': 'EFI global variables', 'd719b2cb-3d3a-4596-a3bc-dad00e67656f': 'security database (db/dbx)',
};
const FILE_TYPES: Record<number, string> = { 1: 'raw', 2: 'freeform', 3: 'SEC core', 4: 'PEI core', 5: 'DXE core', 6: 'PEI module', 7: 'DXE driver', 8: 'combined PEIM/driver', 9: 'application', 0xa: 'SMM module', 0xb: 'firmware volume image', 0xc: 'combined SMM/DXE', 0xd: 'SMM core', 0xe: 'MM standalone', 0xf: 'MM core standalone', 0xf0: 'padding' };
const SEC_TYPES: Record<number, string> = { 1: 'compression', 2: 'GUID defined', 3: 'disposable', 0x10: 'PE32', 0x11: 'PIC', 0x12: 'TE', 0x13: 'DXE dependencies', 0x14: 'version', 0x15: 'name', 0x16: '16-bit compatibility', 0x17: 'firmware volume', 0x18: 'freeform subtype GUID', 0x19: 'raw', 0x1b: 'PEI dependencies', 0x1c: 'MM dependencies' };
const u24 = (b: Buffer, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);

/** Where bytes came from: an offset in the image, or an offset inside data unpacked from an offset in the image. */
export interface Origin { imageOffset: number; via: string[] }
export interface Section { type: string; offset: number; size: number; origin: Origin; guid?: string; guidName?: string; name?: string; version?: string; decoded?: string; gap?: string; children?: Section[]; volumes?: Volume[] }
export interface FfsFile { guid: string; name: string | null; type: string; offset: number; size: number; origin: Origin; sections: Section[] }
export interface Volume { offset: number; size: number; origin: Origin; fileSystem: string; guid: string; headerChecksumOk: boolean; revision: number; files: FfsFile[]; free: number; notes: string[] }

function lzma(data: Buffer): Buffer | null {
  const r = spawnSync('xz', ['--format=lzma', '-dc'], { input: data, maxBuffer: 512 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

function sections(b: Buffer, start: number, end: number, origin: (o: number) => Origin, depth: number, budget: { left: number }): Section[] {
  const out: Section[] = []; let o = start;
  while (o + 4 <= end && budget.left-- > 0) {
    let size = u24(b, o), hdr = 4; const type = b[o + 3];
    if (size === 0xffffff) { size = b.readUInt32LE(o + 4); hdr = 8; }
    if (size < hdr || o + size > end) break;
    const s: Section = { type: SEC_TYPES[type] ?? `0x${type.toString(16)}`, offset: o, size, origin: origin(o) };
    const body = o + hdr;
    if (type === 0x15) s.name = b.toString('utf16le', body, o + size).replace(/\0+$/, '');
    else if (type === 0x14) s.version = b.toString('utf16le', body + 2, o + size).replace(/\0+$/, '');
    else if (type === 0x02) {
      s.guid = guidAt(b, body); s.guidName = GUIDS[s.guid]; const dataOff = o + b.readUInt16LE(body + 16);
      if (s.guidName?.startsWith('LZMA') && depth < 6) {
        const u = lzma(b.subarray(dataOff, o + size));
        if (u) { s.decoded = `${u.length} bytes unpacked (LZMA)`; const via = [...origin(dataOff).via, `LZMA section at image ${origin(o).imageOffset}`];
          s.children = sections(u, 0, u.length, (x) => ({ imageOffset: origin(dataOff).imageOffset, via: [...via, `+${x}`] }), depth + 1, budget); }
        else s.gap = 'LZMA data could not be unpacked';
      } else if (s.guidName === 'CRC32 checked' && depth < 6) s.children = sections(b, dataOff, o + size, origin, depth + 1, budget);
      else if (s.guidName?.startsWith('Brotli')) s.gap = 'Brotli-compressed sections are listed, not unpacked';
      else if (!s.guidName) s.gap = 'Unknown GUID-defined section; contents not decoded';
    } else if (type === 0x01) { const kind = b[body + 4]; if (kind === 0 && depth < 6) s.children = sections(b, body + 5, o + size, origin, depth + 1, budget); else s.gap = kind === 1 ? 'EFI/Tiano-compressed section; not unpacked' : `compression type ${kind}`; }
    else if (type === 0x17 && depth < 6) s.volumes = volumes(b, body, o + size, origin, depth + 1, budget);
    out.push(s);
    o = (o + size + 3) & ~3;
  }
  return out;
}

function volumeAt(b: Buffer, o: number, origin: (x: number) => Origin, depth: number, budget: { left: number }): Volume | null {
  if (o + 64 > b.length || b.toString('latin1', o + 40, o + 44) !== '_FVH') return null;
  const len = Number(b.readBigUInt64LE(o + 32)); if (!len || o + len > b.length) return null;
  const hl = b.readUInt16LE(o + 48), ext = b.readUInt16LE(o + 52); let sum = 0; for (let i = 0; i < hl; i += 2) sum = (sum + b.readUInt16LE(o + i)) & 0xffff;
  const fsGuid = guidAt(b, o + 16); const v: Volume = { offset: o, size: len, origin: origin(o), fileSystem: GUIDS[fsGuid] ?? 'unknown', guid: fsGuid, headerChecksumOk: sum === 0, revision: b[o + 55], files: [], free: 0, notes: [] };
  if (!sum) { /* fine */ } else v.notes.push('Header checksum does not add up.');
  if (!/FFS/.test(v.fileSystem)) return v;
  let f = o + (ext ? ext + b.readUInt32LE(o + ext + 16) : hl); f = (f + 7) & ~7; const end = o + len; const large = v.fileSystem === 'FFS3 file system';
  while (f + 24 <= end && budget.left-- > 0) {
    if (b.subarray(f, f + 24).every((x) => x === 0xff)) { v.free = end - f; break; }
    const attrs = b[f + 19]; let size = u24(b, f + 20), hdr = 24; if (large && attrs & 1) { size = Number(b.readBigUInt64LE(f + 24)); hdr = 32; }
    if (size < hdr || f + size > end) { v.notes.push(`File at ${f} has an impossible size; listing stops.`); break; }
    const type = b[f + 18]; const file: FfsFile = { guid: guidAt(b, f), name: null, type: FILE_TYPES[type] ?? `0x${type.toString(16)}`, offset: f, size, origin: origin(f), sections: [] };
    if (type !== 1 && type !== 0xf0) file.sections = sections(b, f + hdr, f + size, origin, depth, budget);
    const findName = (ss: Section[]): string | null => { for (const s of ss) { if (s.name) return s.name; const c = s.children && findName(s.children); if (c) return c; } return null; };
    file.name = findName(file.sections); if (type !== 0xf0) v.files.push(file);
    f = (f + size + 7) & ~7;
  }
  return v;
}

function volumes(b: Buffer, start: number, end: number, origin: (x: number) => Origin, depth: number, budget: { left: number }): Volume[] {
  const out: Volume[] = []; let o = start;
  while (o + 64 <= end) { const i = b.indexOf('_FVH', o + 40, 'latin1'); if (i === -1 || i >= end) break; const v = volumeAt(b, i - 40, origin, depth, budget); if (v) { out.push(v); o = i - 40 + v.size; } else o = i - 39; }
  return out;
}

export function uefiMap(path: string) {
  const b = readFileSync(path); const budget = { left: 200_000 };
  const vols = volumes(b, 0, b.length, (x) => ({ imageOffset: x, via: [] }), 0, budget);
  if (!vols.length) throw new Error('No UEFI firmware volume (_FVH) in this file.');
  const all: FfsFile[] = []; const walk = (vs: Volume[]) => { for (const v of vs) for (const f of v.files) { all.push(f); const sub = (ss: Section[]) => { for (const s of ss) { if (s.volumes) walk(s.volumes); if (s.children) sub(s.children); } }; sub(f.sections); } }; walk(vols);
  const gaps: string[] = []; const g = (ss: Section[]) => { for (const s of ss) { if (s.gap) gaps.push(s.gap); if (s.children) g(s.children); if (s.volumes) for (const v of s.volumes) for (const f of v.files) g(f.sections); } }; for (const f of all) g(f.sections);
  const byType = all.reduce<Record<string, number>>((a, f) => { a[f.type] = (a[f.type] ?? 0) + 1; return a; }, {});
  return { file: path, size: b.length, sha256: createHash('sha256').update(b).digest('hex'), volumes: vols, totals: { volumes: vols.length, files: all.length, named: all.filter((f) => f.name).length, byType }, gaps: [...new Set(gaps)], cut: budget.left <= 0 };
}

/** Take out the files (by GUID or name) or every PE32 driver: each written with the bytes' origin and how they were unpacked. */
export function uefiExtract(path: string, outDir: string, o: { select?: string; what?: 'pe32' | 'file' | 'raw' } = {}) {
  const b = readFileSync(path); const sel = (o.select ?? '').toLowerCase(); const what = o.what ?? 'pe32'; mkdirSync(outDir, { recursive: true });
  // Re-walk keeping the actual bytes of each section, since nested ones live in unpacked buffers.
  const written: { file: string; bytes: number; sha256: string; from: string; origin: Origin }[] = []; const gaps: string[] = [];
  const keep = (bytes: Buffer, name: string, from: string, origin: Origin) => { const f = join(outDir, name.replace(/[^\w.-]+/g, '_')); writeFileSync(f, bytes); written.push({ file: f, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), from, origin }); };
  const walkSecs = (buf: Buffer, start: number, end: number, origin: (x: number) => Origin, file: { guid: string; name: string | null }, depth: number, take: boolean) => {
    let s = start; while (s + 4 <= end) { let size = u24(buf, s), hdr = 4; const t = buf[s + 3]; if (size === 0xffffff) { size = buf.readUInt32LE(s + 4); hdr = 8; } if (size < hdr || s + size > end) break;
      if (t === 0x10 || t === 0x12) { if (take) keep(buf.subarray(s + hdr, s + size), `${file.name ?? 'file'}_${file.guid.slice(0, 8)}.${t === 0x12 ? 'te' : 'efi'}`, `${t === 0x12 ? 'TE' : 'PE32'} section of ${file.name ?? file.guid}`, origin(s)); }
      else if (t === 0x02 && depth < 6) { const g = guidAt(buf, s + hdr); const dataOff = s + buf.readUInt16LE(s + hdr + 16);
        if (GUIDS[g]?.startsWith('LZMA')) { const u = lzma(buf.subarray(dataOff, s + size)); if (u) { const base = origin(dataOff); walkSecs(u, 0, u.length, (x) => ({ imageOffset: base.imageOffset, via: [...base.via, `LZMA at ${base.imageOffset}`, `+${x}`] }), file, depth + 1, take); } else gaps.push(`LZMA in ${file.name ?? file.guid} not unpacked`); }
        else if (GUIDS[g] === 'CRC32 checked') walkSecs(buf, dataOff, s + size, origin, file, depth + 1, take); else gaps.push(`${GUIDS[g] ?? g} section in ${file.name ?? file.guid} not unpacked`); }
      else if (t === 0x17 && depth < 6) walkVols(buf, s + hdr, s + size, origin, depth + 1);
      s = (s + size + 3) & ~3; }
  };
  const walkVols = (buf: Buffer, start: number, end: number, origin: (x: number) => Origin, depth: number) => {
    let o2 = start; while (o2 + 64 <= end) { const i = buf.indexOf('_FVH', o2 + 40, 'latin1'); if (i === -1 || i >= end) break; const v = volumeAt(buf, i - 40, origin, depth, { left: 100_000 }); if (!v) { o2 = i - 39; continue; }
      for (const f of v.files) { const match = !sel || f.guid === sel || (f.name ?? '').toLowerCase() === sel || (f.name ?? '').toLowerCase().includes(sel);
        if (match && what !== 'pe32') keep(buf.subarray(f.offset, f.offset + f.size), `${f.name ?? 'file'}_${f.guid.slice(0, 8)}.ffs`, `FFS file ${f.name ?? f.guid}`, origin(f.offset));
        // Always look inside (nested volumes hold more files); only matching files' drivers are written.
        walkSecs(buf, f.offset + 24, f.offset + f.size, origin, f, depth, match && what === 'pe32'); }
      o2 = i - 40 + v.size; }
  };
  walkVols(b, 0, b.length, (x) => ({ imageOffset: x, via: [] }), 0);
  writeFileSync(join(outDir, 'provenance.json'), JSON.stringify({ source: path, sourceSha256: createHash('sha256').update(b).digest('hex'), select: o.select ?? null, what, written, gaps }, null, 2));
  return { outDir, written: written.length, files: written.slice(0, 500), gaps: [...new Set(gaps)] };
}

// ── Variable stores ─────────────────────────────────────────────────────────────

const ATTRS = [[1, 'non-volatile'], [2, 'boot service'], [4, 'runtime'], [8, 'hardware error record'], [0x10, 'authenticated write'], [0x20, 'time-based authenticated'], [0x40, 'append']] as const;
const VAR_STATE = (s: number) => (s === 0x3f ? 'valid' : s === 0x3e ? 'valid (being replaced)' : (s & 0x02) === 0 ? 'deleted' : `state 0x${s.toString(16)}`);

export function uefiNvram(path: string, o: { includeDeleted?: boolean; query?: string } = {}) {
  const b = readFileSync(path); const stores: { kind: string; offset: number; size: number; format: string; variables: { name: string; vendor: string; vendorName: string | null; attributes: string[]; dataSize: number; state: string; offset: number; preview: string; text: string | null }[] }[] = [];
  for (const sig of ['aaf32c78-947b-439a-a180-2e144ec37792', 'ddcf3616-3275-4164-98b6-fe85707ffe7d']) {
    const needle = Buffer.alloc(16); const p = sig.split('-'); needle.writeUInt32LE(parseInt(p[0], 16), 0); needle.writeUInt16LE(parseInt(p[1], 16), 4); needle.writeUInt16LE(parseInt(p[2], 16), 6); Buffer.from(p[3] + p[4], 'hex').copy(needle, 8);
    let at = b.indexOf(needle);
    while (at !== -1) {
      const size = b.readUInt32LE(at + 16), format = b[at + 20]; const auth = sig.startsWith('aaf3'); const vars: (typeof stores)[number]['variables'] = [];
      if (size > 28 && at + size <= b.length && (format === 0x5a)) {
        let v = at + 28; const end = at + size;
        while (v + 32 <= end && b.readUInt16LE(v) === 0x55aa) {
          const state = b[v + 2], attrs = b.readUInt32LE(v + 4); const [nameSize, dataSize, guidOff, hdr] = auth ? [b.readUInt32LE(v + 36), b.readUInt32LE(v + 40), v + 44, 60] : [b.readUInt32LE(v + 8), b.readUInt32LE(v + 12), v + 16, 32];
          if (v + hdr + nameSize + dataSize > end) break;
          const name = b.toString('utf16le', v + hdr, v + hdr + nameSize).replace(/\0+$/, ''); const data = b.subarray(v + hdr + nameSize, v + hdr + nameSize + dataSize);
          const st = VAR_STATE(state); const vendor = guidAt(b, guidOff);
          if (o.includeDeleted || st.startsWith('valid')) vars.push({ name, vendor, vendorName: GUIDS[vendor] ?? null, attributes: ATTRS.filter(([m]) => attrs & m).map(([, t]) => t), dataSize, state: st, offset: v, preview: data.subarray(0, 32).toString('hex'), text: /^[\x20-\x7e]+$/.test(data.toString('latin1').replace(/\0+$/, '')) && dataSize ? data.toString('latin1').replace(/\0+$/, '') : data.length >= 4 && dataSize % 2 === 0 && /^[\x20-\x7e]+$/.test(data.toString('utf16le').replace(/\0+$/, '')) ? data.toString('utf16le').replace(/\0+$/, '') : null });
          v = (v + hdr + nameSize + dataSize + 3) & ~3;
        }
      }
      stores.push({ kind: auth ? 'EDK2 authenticated variable store' : 'EDK2 variable store', offset: at, size, format: format === 0x5a ? 'formatted' : `format 0x${format.toString(16)}`, variables: vars });
      at = b.indexOf(needle, at + 16);
    }
  }
  // AMI NVAR: "NVAR" entries with a size, a link to the next version, attributes, then a GUID (or GUID index) and a name.
  const nvar: { offset: number; size: number; name: string | null; attributes: string[]; valid: boolean }[] = [];
  for (let i = b.indexOf('NVAR', 0, 'latin1'); i !== -1 && nvar.length < 20_000; i = b.indexOf('NVAR', i + 4, 'latin1')) {
    const size = b.readUInt16LE(i + 4), attr = b[i + 9]; if (size < 11 || i + size > b.length) continue;
    const ascii = (attr & 0x02) !== 0, guidIn = (attr & 0x04) !== 0, dataOnly = (attr & 0x08) !== 0; let p = i + 10 + (guidIn ? 16 : 1); let name: string | null = null;
    if (!dataOnly) { if (ascii) { const e = b.indexOf(0, p); name = b.toString('latin1', p, e); } else { let e = p; while (e + 1 < i + size && (b[e] || b[e + 1])) e += 2; name = b.toString('utf16le', p, e); } }
    void p; p = 0;
    nvar.push({ offset: i, size, name, valid: (attr & 0x80) !== 0, attributes: [[1, 'runtime'], [2, 'ASCII name'], [4, 'GUID inline'], [8, 'data only'], [0x10, 'extended header'], [0x20, 'hardware error'], [0x40, 'authenticated write'], [0x80, 'valid']].filter(([m]) => attr & (m as number)).map(([, t]) => t as string) });
  }
  const q = (o.query ?? '').toLowerCase();
  for (const s of stores) if (q) s.variables = s.variables.filter((v) => v.name.toLowerCase().includes(q));
  return { file: path, stores, nvar: nvar.filter((x) => !q || (x.name ?? '').toLowerCase().includes(q)).slice(0, 2000), totals: { stores: stores.length, variables: stores.reduce((a, s) => a + s.variables.length, 0), nvarEntries: nvar.length },
    notes: [...(!stores.length && !nvar.length ? ['No EDK2 variable store or AMI NVAR entries found.'] : []), ...(nvar.length ? ['AMI NVAR entries are read by their documented layout; names that use a GUID index are shown without the GUID.'] : [])] };
}
