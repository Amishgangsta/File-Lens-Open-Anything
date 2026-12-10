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
 * Program details REA 7.0 reads, without running anything: bytes appended to a Windows program (split around its
 * signature), x64 Windows unwind ranges (.pdata), the Linux libraries and symbol versions a program needs, where its
 * separate debug file is, its DWARF compile units, and matches of your own YARA rules.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';
import { inspectElf } from '../src/core/elf';

const entropy = (b: Uint8Array) => { if (!b.length) return 0; const c = new Array(256).fill(0); for (const x of b) c[x]++; let e = 0; for (const n of c) if (n) { const p = n / b.length; e -= p * Math.log2(p); } return Math.round(e * 100) / 100; };
const hex = (n: number | bigint) => `0x${n.toString(16)}`;

// ── Windows ─────────────────────────────────────────────────────────────────────

function peBasics(b: Buffer) {
  if (b.toString('latin1', 0, 2) !== 'MZ') throw new Error('Not a Windows program (no MZ header).');
  const pe = b.readUInt32LE(0x3c); if (b.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('Not a Windows program (no PE header).');
  const machine = b.readUInt16LE(pe + 4), nSec = b.readUInt16LE(pe + 6), optSize = b.readUInt16LE(pe + 20), opt = pe + 24, magic = b.readUInt16LE(opt), is64 = magic === 0x20b;
  const imageBase = is64 ? b.readBigUInt64LE(opt + 24) : BigInt(b.readUInt32LE(opt + 28));
  const dirBase = opt + (is64 ? 112 : 96), nDirs = b.readUInt32LE(opt + (is64 ? 108 : 92));
  const dir = (i: number) => (i < nDirs ? { rva: b.readUInt32LE(dirBase + i * 8), size: b.readUInt32LE(dirBase + i * 8 + 4) } : { rva: 0, size: 0 });
  const secs = Array.from({ length: nSec }, (_, i) => { const s = opt + optSize + i * 40; return { name: b.toString('latin1', s, s + 8).replace(/\0+$/, ''), va: b.readUInt32LE(s + 12), vsize: b.readUInt32LE(s + 8), raw: b.readUInt32LE(s + 20), rawSize: b.readUInt32LE(s + 16) }; });
  const off = (rva: number) => { const s = secs.find((x) => rva >= x.va && rva < x.va + Math.max(x.vsize, x.rawSize)); return s ? rva - s.va + s.raw : -1; };
  return { machine, is64, imageBase, dir, secs, off };
}

/* eslint-disable no-control-regex -- file signatures are made of control bytes */
const KNOWN = [
  [/^PK\x03\x04/, 'ZIP archive'], [/^7z\xbc\xaf\x27\x1c/, '7-Zip archive'], [/^MSCF/, 'Microsoft cabinet'], [/^Rar!/, 'RAR archive'], [/^\xd0\xcf\x11\xe0/, 'OLE / MSI'],
  [/^\xef\xbe\xad\xdeNullsoftInst/, 'NSIS installer data'], [/^MZ/, 'another Windows program'], [/^\x1f\x8b/, 'gzip'], [/^\xfd7zXZ/, 'xz'], [/^BZh/, 'bzip2'], [/^%PDF/, 'PDF'],
] as const;
/* eslint-enable no-control-regex */
const kindOf = (b: Buffer) => { const s = b.toString('latin1', 0, 32); for (const [re, k] of KNOWN) if (re.test(s)) return k; if (/Inno Setup/.test(b.toString('latin1', 0, 4096))) return 'Inno Setup data'; return null; };

/** Bytes after the last section, split into: before the signature, the signature table, and anything after it. */
export function peOverlay(path: string) {
  const b = readFileSync(path); const p = peBasics(b);
  const end = Math.max(0, ...p.secs.map((s) => s.raw + s.rawSize)); const cert = p.dir(4);
  const certStart = cert.size && cert.rva >= end ? cert.rva : null, certEnd = certStart !== null ? certStart + cert.size : null;
  const region = (kind: string, start: number, stop: number) => { const r = b.subarray(start, stop);
    return { kind, offset: start, size: stop - start, entropy: entropy(r.subarray(0, 8 * 1024 * 1024)), sha256: r.length <= 512 * 1024 * 1024 ? createHash('sha256').update(r).digest('hex') : null, looksLike: kindOf(r), firstBytes: r.subarray(0, 16).toString('hex') }; };
  const regions = [];
  if (certStart !== null) { if (certStart > end) regions.push(region('appended data before the signature', end, certStart)); regions.push({ ...region('signature (certificate table)', certStart, Math.min(certEnd!, b.length)), entries: (() => { const out: { length: number; revision: string; type: string }[] = []; let o = certStart; while (o + 8 <= Math.min(certEnd!, b.length) && out.length < 32) { const len = b.readUInt32LE(o); if (len < 8) break; out.push({ length: len, revision: hex(b.readUInt16LE(o + 4)), type: b.readUInt16LE(o + 6) === 2 ? 'PKCS#7 (Authenticode)' : hex(b.readUInt16LE(o + 6)) }); o += (len + 7) & ~7; } return out; })() });
    if (certEnd! < b.length) regions.push(region('appended data after the signature', certEnd!, b.length)); }
  else if (b.length > end) regions.push(region('appended data', end, b.length));
  const notes = [];
  if (cert.size && certStart === null) notes.push(`The signature table points inside the sections (offset ${hex(cert.rva)}), which is unusual.`);
  if (certEnd !== null && certEnd < b.length) notes.push('Bytes follow the signature table. The signature does not cover them, so they can be changed without breaking it.');
  if (certEnd !== null && certEnd > b.length) notes.push('The signature table runs past the end of the file (cut short).');
  return { file: path, fileSize: b.length, endOfSections: end, signed: certStart !== null, overlayBytes: b.length - end, regions, notes };
}

/** x64 exception directory: every function's start, end and unwind information. */
export function peUnwindRanges(path: string, o: { offset?: number; limit?: number; query?: string } = {}) {
  const b = readFileSync(path); const p = peBasics(b);
  if (p.machine !== 0x8664 && p.machine !== 0xaa64) throw new Error(`Unwind ranges are read for x64 and ARM64 programs (this one is machine ${hex(p.machine)}).`);
  const d = p.dir(3); if (!d.rva || !d.size) return { file: path, total: 0, ranges: [], notes: ['This program has no exception directory (.pdata).'] };
  const start = p.off(d.rva); const n = Math.floor(d.size / (p.machine === 0x8664 ? 12 : 8)); const ranges = [];
  let unsorted = 0, overlaps = 0, prevEnd = 0, prevBegin = -1, handlers = 0, chained = 0;
  for (let i = 0; i < n && start >= 0; i++) {
    if (p.machine === 0x8664) {
      const e = start + i * 12; if (e + 12 > b.length) break; const begin = b.readUInt32LE(e), endR = b.readUInt32LE(e + 4), ui = b.readUInt32LE(e + 8);
      if (begin < prevBegin) unsorted++; if (begin < prevEnd) overlaps++; prevBegin = begin; prevEnd = endR;
      const uo = p.off(ui & ~1); let info = null;
      if (uo >= 0 && uo + 4 <= b.length) { const v = b[uo], flags = v >> 3; const codes = b[uo + 2]; const fr = b[uo + 3];
        if (flags & 3) handlers++; if (flags & 4) chained++;
        const after = uo + 4 + ((codes + 1) & ~1) * 2;
        info = { version: v & 7, flags: [flags & 1 ? 'exception handler' : '', flags & 2 ? 'termination handler' : '', flags & 4 ? 'chained' : ''].filter(Boolean), prologBytes: b[uo + 1], unwindCodes: codes, frameRegister: fr & 15 ? ['rax', 'rcx', 'rdx', 'rbx', 'rsp', 'rbp', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15'][fr & 15] : null,
          handler: flags & 3 && after + 4 <= b.length ? hex(p.imageBase + BigInt(b.readUInt32LE(after))) : null }; }
      ranges.push({ start: hex(p.imageBase + BigInt(begin)), end: hex(p.imageBase + BigInt(endR)), size: endR - begin, unwind: info });
    } else {
      const e = start + i * 8; if (e + 8 > b.length) break; const begin = b.readUInt32LE(e), w = b.readUInt32LE(e + 4); const packed = w & 3;
      const len = packed ? ((w >>> 2) & 0x7ff) * 4 : null; ranges.push({ start: hex(p.imageBase + BigInt(begin)), end: len !== null ? hex(p.imageBase + BigInt(begin + len)) : null, size: len, unwind: { packed: !!packed } });
    }
  }
  const q = (o.query ?? '').toLowerCase(); const list = q ? ranges.filter((r) => r.start.includes(q)) : ranges;
  const offset = Math.max(0, o.offset ?? 0), limit = Math.min(5000, Math.max(1, o.limit ?? 300));
  const notes = []; if (unsorted) notes.push(`${unsorted} entries are out of order (Windows expects them sorted).`); if (overlaps) notes.push(`${overlaps} ranges overlap the one before.`);
  return { file: path, total: ranges.length, withHandlers: handlers, chained, totalCodeBytes: ranges.reduce((a, r) => a + (r.size ?? 0), 0), offset, ranges: list.slice(offset, offset + limit), notes };
}

// ── Linux ───────────────────────────────────────────────────────────────────────

function elfRaw(b: Buffer) {
  if (b.toString('latin1', 0, 4) !== '\x7fELF') throw new Error('Not a Linux program (no ELF header).');
  const is64 = b[4] === 2, le = b[5] === 1;
  const r16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)), r32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o)), rA = (o: number) => (is64 ? Number(le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o)) : r32(o));
  const shoff = rA(is64 ? 0x28 : 0x20), shentsize = r16(is64 ? 0x3a : 0x2e), shnum = r16(is64 ? 0x3c : 0x30), shstrndx = r16(is64 ? 0x3e : 0x32);
  const sec = Array.from({ length: shnum }, (_, i) => { const s = shoff + i * shentsize; return { nameOff: r32(s), type: r32(s + 4), offset: rA(s + (is64 ? 0x18 : 0x10)), size: rA(s + (is64 ? 0x20 : 0x14)), link: r32(s + (is64 ? 0x28 : 0x18)), entsize: rA(s + (is64 ? 0x38 : 0x24)), name: '' }; });
  const strtab = sec[shstrndx]; const cstr = (o: number) => { const e = b.indexOf(0, o); return b.toString('utf8', o, e === -1 ? o : e); };
  if (strtab) for (const s of sec) s.name = cstr(strtab.offset + s.nameOff);
  return { is64, le, r16, r32, sec, cstr, byName: (n: string) => sec.find((s) => s.name === n) };
}

/** Needed libraries, where they are looked for, and the symbol versions needed from each (e.g. GLIBC_2.34). */
export function elfDependencies(path: string) {
  const b = readFileSync(path); const rep = inspectElf(new Uint8Array(b.buffer, b.byteOffset, b.length)); const e = elfRaw(b);
  const needs: { library: string; versions: { name: string; weak: boolean; index: number }[] }[] = [];
  const vr = e.sec.find((s) => s.type === 0x6ffffffe); const vrStr = vr ? e.sec[vr.link] : undefined;
  if (vr && vrStr) { let o = vr.offset; for (let n = 0; n < 1000 && o + 16 <= b.length; n++) {
    const cnt = e.r16(o + 2), file = e.cstr(vrStr.offset + e.r32(o + 4)), aux = e.r32(o + 8), next = e.r32(o + 12); const versions = []; let a = o + aux;
    for (let k = 0; k < cnt && a + 16 <= b.length; k++) { versions.push({ name: e.cstr(vrStr.offset + e.r32(a + 8)), weak: (e.r16(a + 4) & 2) !== 0, index: e.r16(a + 6) & 0x7fff }); const nx = e.r32(a + 12); if (!nx) break; a += nx; }
    needs.push({ library: file, versions }); if (!next) break; o += next; } }
  // Which symbols need which version.
  const ver = e.sec.find((s) => s.type === 0x6fffffff), dynsym = e.sec.find((s) => s.type === 11);
  const byIndex = new Map(needs.flatMap((nd) => nd.versions.map((v) => [v.index, `${v.name} (${nd.library})`] as const))); const symbolsByVersion = new Map<string, string[]>();
  if (ver && dynsym && dynsym.entsize) { const str = e.sec[dynsym.link]; const count = Math.min(Math.floor(dynsym.size / dynsym.entsize), 200_000);
    for (let i = 1; i < count; i++) { const idx = e.r16(ver.offset + i * 2) & 0x7fff; const v = byIndex.get(idx); if (!v) continue; const s = dynsym.offset + i * dynsym.entsize; const shndx = e.r16(s + (e.is64 ? 6 : 14)); if (shndx !== 0) continue;
      const name = e.cstr(str.offset + e.r32(s)); if (!symbolsByVersion.has(v)) symbolsByVersion.set(v, []); symbolsByVersion.get(v)!.push(name); } }
  const glibc = needs.flatMap((n) => n.versions.map((v) => v.name)).filter((n) => /^GLIBC_\d/.test(n)).sort((a, z) => a.localeCompare(z, undefined, { numeric: true }));
  const newest = glibc[glibc.length - 1] ?? null;
  return { file: path, soname: rep.soname ?? null, needed: rep.needed, rpath: rep.rpath ?? null, runpath: (rep as { runpath?: string }).runpath ?? null, interpreter: (rep as { interpreter?: string }).interpreter ?? null,
    versionNeeds: needs, newestGlibc: newest, symbolsByVersion: Object.fromEntries([...symbolsByVersion].map(([k, v]) => [k, v.sort().slice(0, 200)])),
    notes: newest ? [`Needs glibc ${newest.replace('GLIBC_', '')} or newer${symbolsByVersion.get([...symbolsByVersion.keys()].find((k) => k.startsWith(`${newest} `)) ?? '')?.length ? ` (because of ${symbolsByVersion.get([...symbolsByVersion.keys()].find((k) => k.startsWith(`${newest} `))!)!.slice(0, 5).join(', ')})` : ''}.`] : [] };
}

/** Where the separate debug file is (debug link with CRC, alternate debug link, build id), and whether it is on this computer. */
export function elfDebugLink(path: string, o: { debugDirs?: string[] } = {}) {
  const b = readFileSync(path); const e = elfRaw(b); const rep = inspectElf(new Uint8Array(b.buffer, b.byteOffset, b.length));
  const dl = e.byName('.gnu_debuglink'); const alt = e.byName('.gnu_debugaltlink');
  const link = dl ? (() => { const name = e.cstr(dl.offset); const crcOff = dl.offset + ((Buffer.byteLength(name) + 1 + 3) & ~3); return { file: name, crc32: crcOff + 4 <= b.length ? e.r32(crcOff).toString(16).padStart(8, '0') : null }; })() : null;
  const altLink = alt ? (() => { const name = e.cstr(alt.offset); const id = b.subarray(alt.offset + Buffer.byteLength(name) + 1, alt.offset + alt.size).toString('hex'); return { file: name, buildId: id }; })() : null;
  const dirs = o.debugDirs ?? ['/usr/lib/debug'];
  const places = [
    ...(rep.buildId ? dirs.map((d) => join(d, '.build-id', rep.buildId!.slice(0, 2), `${rep.buildId!.slice(2)}.debug`)) : []),
    ...(link ? [join(dirname(path), link.file), join(dirname(path), '.debug', link.file), ...dirs.map((d) => join(d, dirname(path), link.file))] : []),
    ...(rep.buildId ? [join(process.env.HOME ?? '', '.cache', 'debuginfod_client', rep.buildId, 'debuginfo')] : []),
  ];
  const found = places.filter((p) => existsSync(p) && p !== path).map((p) => { const ok = link?.crc32 && statSync(p).size < 2 * 1024 ** 3 ? crc32(readFileSync(p)).toString(16).padStart(8, '0') === link.crc32 : null; return { path: p, crcMatches: ok }; });
  const hasOwnDebug = e.sec.some((s) => s.name === '.debug_info' || s.name === '.zdebug_info');
  return { file: path, buildId: rep.buildId ?? null, debugLink: link, altDebugLink: altLink, hasOwnDebugInfo: hasOwnDebug, stripped: rep.stripped, lookedIn: places, found,
    notes: [...(hasOwnDebug ? ['The program carries its own DWARF debug information.'] : []), ...(!link && !rep.buildId ? ['No debug link and no build id: a separate debug file cannot be matched.'] : []), ...(link && !found.length ? ['The debug file is not on this computer; debuginfod or the distribution\'s -dbgsym package has it.'] : [])] };
}

/** DWARF compile units (one per source file built in): name, producer (compiler and flags), language, folder, address. */
export function dwarfUnits(path: string, o: { offset?: number; limit?: number; query?: string } = {}) {
  const r = spawnSync('readelf', ['--debug-dump=info', '--dwarf-depth=1', '-W', path], { maxBuffer: 512 * 1024 * 1024, encoding: 'utf8' });
  if (r.error) throw new Error('readelf (binutils) is needed to read DWARF.');
  const units: { offset: string; version: number | null; unitType: string | null; name: string | null; producer: string | null; language: string | null; compDir: string | null; lowPc: string | null }[] = [];
  let cur: (typeof units)[number] | null = null;
  for (const line of r.stdout.split('\n')) {
    let m = /^\s*Compilation Unit @ offset (0x[0-9a-f]+|\d+):/.exec(line); if (m) { cur = { offset: m[1].startsWith('0x') ? m[1] : hex(Number(m[1])), version: null, unitType: null, name: null, producer: null, language: null, compDir: null, lowPc: null }; units.push(cur); continue; }
    if (!cur) continue;
    if ((m = /^\s*Version:\s*(\d+)/.exec(line))) cur.version = Number(m[1]);
    else if ((m = /^\s*Unit Type:\s*(\S+)/.exec(line))) cur.unitType = m[1];
    else if ((m = /DW_AT_(name|producer|language|comp_dir|low_pc)\s*:\s*(?:\(indirect[^)]*\):\s*)?(.*)$/.exec(line))) {
      const v = m[2].trim().replace(/^\(.*?\):\s*/, ''); if (m[1] === 'name' && cur.name === null) cur.name = v; else if (m[1] === 'producer') cur.producer = v; else if (m[1] === 'language') cur.language = (/\(([^()]+)\)\s*$/.exec(v)?.[1] ?? v).trim(); else if (m[1] === 'comp_dir') cur.compDir = v; else if (m[1] === 'low_pc' && cur.lowPc === null) cur.lowPc = v;
    }
  }
  const q = (o.query ?? '').toLowerCase(); const list = q ? units.filter((u) => `${u.name} ${u.producer}`.toLowerCase().includes(q)) : units;
  const count = (k: 'language' | 'producer') => Object.entries(units.reduce<Record<string, number>>((a, u) => { const v = (k === 'producer' ? u.producer?.split(' -')[0] : u.language) ?? '?'; a[v] = (a[v] ?? 0) + 1; return a; }, {})).sort((a, z) => z[1] - a[1]).slice(0, 20);
  const offset = Math.max(0, o.offset ?? 0), limit = Math.min(5000, Math.max(1, o.limit ?? 200));
  return { file: path, units: units.length, languages: count('language'), compilers: count('producer'), offset, list: list.slice(offset, offset + limit),
    notes: units.length ? [] : ['No DWARF compile units: the program was built without -g or its debug information was stripped (see filelens_elf_debug_link).'] };
}

// ── YARA with your own rules ───────────────────────────────────────────────────

export function yaraMatches(path: string, rules: string[], o: { timeoutSeconds?: number } = {}) {
  if (!rules.length) throw new Error('Give one or more YARA rule files.');
  for (const r of rules) if (!existsSync(r)) throw new Error(`No rule file at ${r}.`);
  const args = ['-s', '-m', '-w', '-a', String(Math.min(600, o.timeoutSeconds ?? 60)), ...rules, path];
  const r = spawnSync('yara', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error('The yara command is not installed (sudo apt install yara).');
  if (r.status !== 0) throw new Error(`YARA could not use the rules: ${(r.stderr || r.stdout).trim().slice(0, 600)}`);
  const matches: { rule: string; tags: string[]; meta: Record<string, string>; strings: { offset: string; id: string; text: string }[] }[] = []; let cur: (typeof matches)[number] | null = null;
  for (const line of r.stdout.split('\n')) {
    const s = /^0x([0-9a-f]+):(\$\S*):\s?(.*)$/.exec(line);
    if (s && cur) { if (cur.strings.length < 200) cur.strings.push({ offset: `0x${s[1]}`, id: s[2], text: s[3].slice(0, 200) }); continue; }
    if (!line.trim()) continue;
    // Without -g the line is: RULE [meta] FILE (the [meta] part only when the rule has metadata).
    const head = line.endsWith(path) ? line.slice(0, -path.length).trim() : line.trim(); const sp = head.indexOf(' ');
    const rule = sp === -1 ? head : head.slice(0, sp), rest = sp === -1 ? '' : head.slice(sp + 1).trim(); const meta: Record<string, string> = {};
    const metaM = /^\[(.*)\]$/.exec(rest); if (metaM) for (const kv of metaM[1].matchAll(/(\w+)=("(?:[^"\\]|\\.)*"|[^,]+)/g)) meta[kv[1]] = kv[2].replace(/^"|"$/g, '');
    cur = { rule, tags: [], meta, strings: [] }; matches.push(cur);
  }
  return { file: path, rules: rules.map((x) => basename(x)), matched: matches.length, matches, notes: matches.length ? [] : ['No rule matched.'] };
}
