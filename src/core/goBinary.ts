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
 * Go programs (Windows, Linux; 32- and 64-bit; x86, ARM): the build information Go writes into every program
 * (Go version, main module, dependencies with versions and checksums, build settings) and the function table
 * (pclntab) that names every function and source file, even in stripped programs. Written from Go's published
 * file layouts; four table layouts are read (Go 1.2, 1.16, 1.18, 1.20+).
 */
import { elfImage, peImage, type Image } from './il2cppBinary';

export interface GoModule { path: string; version: string; sum?: string; replacedBy?: { path: string; version: string; sum?: string } }
export interface GoFunction { name: string; entry: number }
export interface GoBinary {
  format: string; bits: number; machine: string;
  goVersion?: string; path?: string; main?: GoModule; deps: GoModule[]; settings: { key: string; value: string }[];
  table?: { version: string; at: number; functions: number; files: number };
  functions: GoFunction[]; files: string[];
  packages: { name: string; functions: number; kind: 'own' | 'standard' | 'dependency' | 'generated'; module?: string }[];
}

const MAGIC = [0xff, 0x20, 0x47, 0x6f, 0x20, 0x62, 0x75, 0x69, 0x6c, 0x64, 0x69, 0x6e, 0x66, 0x3a];   // "\xff Go buildinf:"

function find(b: Uint8Array, pat: number[], from = 0, step = 1): number {
  for (let i = b.indexOf(pat[0], from); i >= 0 && i <= b.length - pat.length; i = b.indexOf(pat[0], i + 1)) {
    if (i % step) continue;
    let k = 1; while (k < pat.length && b[i + k] === pat[k]) k++;
    if (k === pat.length) return i;
  }
  return -1;
}

const cstr = (b: Uint8Array, at: number, max = 4096) => { let e = at; while (e < b.length && b[e] && e - at < max) e++; return new TextDecoder().decode(b.subarray(at, e)); };

function vaToOff(img: Image, va: number): number | undefined {
  for (const s of img.secs) if (va >= s.va && va < s.va + Math.min(s.size, s.vsize || s.size)) return s.off + va - s.va;
  return undefined;
}

/** The build information block: Go version and the module list. */
function buildInfo(b: Uint8Array, img: Image | null): { version?: string; mod?: string } {
  const i = find(b, MAGIC, 0, 16);
  if (i < 0) return {};
  const ptr = b[i + 14], flags = b[i + 15];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (flags & 2) {                                                  // Go 1.18+: strings stored inline after the header
    let p = i + 32;
    const varstr = () => { let n = 0, s = 0; for (;;) { const x = b[p++]; n += (x & 0x7f) * 2 ** s; s += 7; if (!(x & 0x80)) break; } const t = new TextDecoder().decode(b.subarray(p, p + n)); p += n; return t; };
    return { version: varstr(), mod: varstr() };
  }
  if (!img) return {};
  const le = !(flags & 1);
  const rp = (o: number) => (ptr === 8 ? Number(v.getBigUint64(o, le)) : v.getUint32(o, le));
  const str = (headerVa: number) => {
    const h = vaToOff(img, headerVa); if (h === undefined) return undefined;
    const data = vaToOff(img, rp(h)), n = rp(h + ptr);
    if (data === undefined || n > 1 << 24) return undefined;
    return new TextDecoder().decode(b.subarray(data, data + n));
  };
  return { version: str(rp(i + 16)), mod: str(rp(i + 16 + ptr)) };
}

function parseModInfo(mod: string) {
  // The text sits between two 16-byte markers.
  const text = mod.length >= 33 && mod[mod.length - 17] === '\n' ? mod.slice(16, -16) : mod;
  let path: string | undefined, main: GoModule | undefined;
  const deps: GoModule[] = [], settings: { key: string; value: string }[] = [];
  let last: GoModule | undefined;
  for (const line of text.split('\n')) {
    const f = line.split('\t');
    if (f[0] === 'path') path = f[1];
    else if (f[0] === 'mod') { main = { path: f[1], version: f[2] ?? '', sum: f[3] || undefined }; last = main; }
    else if (f[0] === 'dep') { last = { path: f[1], version: f[2] ?? '', sum: f[3] || undefined }; deps.push(last); }
    else if (f[0] === '=>' && last) last.replacedBy = { path: f[1], version: f[2] ?? '', sum: f[3] || undefined };
    else if (f[0] === 'build') { const k = f[1].indexOf('='); settings.push(k < 0 ? { key: f[1], value: '' } : { key: f[1].slice(0, k), value: f[1].slice(k + 1).replace(/^"(.*)"$/, '$1') }); }
  }
  return { path, main, deps, settings };
}

const TABLES: Record<number, string> = { 0xfffffffb: '1.2', 0xfffffffa: '1.16', 0xfffffff0: '1.18', 0xfffffff1: '1.20' };

/** Address of the program's code section (.text), for tables that store entries from 0 (Go 1.22 and later). */
function textAddress(b: Uint8Array): number | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] === 0x7f && b[1] === 0x45) {
    const is64 = b[4] === 2;
    const P = (o: number) => (is64 ? Number(v.getBigUint64(o, true)) : v.getUint32(o, true));
    const shoff = P(is64 ? 40 : 32), es = v.getUint16(is64 ? 58 : 46, true), n = v.getUint16(is64 ? 60 : 48, true), si = v.getUint16(is64 ? 62 : 50, true);
    if (!shoff || shoff + n * es > b.length) return undefined;
    const sh = (i: number) => shoff + i * es;
    const strOff = P(sh(si) + (is64 ? 24 : 16));
    for (let i = 0; i < n; i++) if (cstr(b, strOff + v.getUint32(sh(i), true)) === '.text') return P(sh(i) + (is64 ? 16 : 12));
    return undefined;
  }
  const img = peImage(b);
  if (!img) return undefined;
  const pe = v.getUint32(0x3c, true), opt = v.getUint16(pe + 20, true);
  for (let i = 0; i < img.secs.length; i++) if (cstr(b, pe + 24 + opt + i * 40, 8) === '.text') return img.secs[i].va;
  return undefined;
}

/** Reads the function table at t; returns undefined if the bytes there do not hold up as one. */
function pclntab(b: Uint8Array, t: number): { version: string; functions: GoFunction[]; files: string[] } | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = TABLES[v.getUint32(t, true)];
  const minLC = b[t + 6], ps = b[t + 7];
  if (!version || b[t + 4] || b[t + 5] || ![1, 2, 4].includes(minLC) || ![4, 8].includes(ps)) return undefined;
  const P = (o: number) => (ps === 8 ? Number(v.getBigUint64(o, true)) : v.getUint32(o, true));
  const end = b.length;
  const ok = (o: number) => o >= 0 && o < end;
  const functions: GoFunction[] = [], files: string[] = [];
  const nfunc = P(t + 8);
  if (nfunc <= 0 || nfunc > 5e6) return undefined;
  if (version === '1.2') {
    const tab = t + 8 + ps;
    for (let i = 0; i < nfunc; i++) {
      const fo = t + P(tab + i * 2 * ps + ps);
      if (!ok(fo + ps + 4)) return undefined;
      const entry = P(fo), name = t + v.getInt32(fo + ps, true);
      if (!ok(name)) return undefined;
      functions.push({ name: cstr(b, name), entry });
    }
    const ftOff = v.getUint32(tab + (nfunc * 2 + 1) * ps, true);
    if (ok(t + ftOff + 4)) {
      const nf = v.getUint32(t + ftOff, true);
      for (let i = 1; i < nf && i < 1e6; i++) { const o = t + v.getUint32(t + ftOff + i * 4, true); if (ok(o)) files.push(cstr(b, o)); }
    }
  } else {
    const h = t + 8;
    const nfiles = P(h + ps);
    const k = version === '1.16' ? 2 : 3;                          // 1.18+ has textStart before the offsets
    const textStart = version === '1.16' ? 0 : P(h + 2 * ps) || (textAddress(b) ?? 0);
    const names = t + P(h + k * ps), filetab = t + P(h + (k + 2) * ps), pcln = t + P(h + (k + 4) * ps);
    if (![names, filetab, pcln].every(ok)) return undefined;
    for (let i = 0; i < nfunc; i++) {
      let entry: number, fo: number;
      if (version === '1.16') { entry = P(pcln + i * 2 * ps); fo = pcln + P(pcln + i * 2 * ps + ps); }
      else { entry = textStart + v.getUint32(pcln + i * 8, true); fo = pcln + v.getUint32(pcln + i * 8 + 4, true); }
      if (!ok(fo + 8)) return undefined;
      const nameOff = v.getInt32(fo + (version === '1.16' ? ps : 4), true);
      if (!ok(names + nameOff)) return undefined;
      functions.push({ name: cstr(b, names + nameOff), entry });
    }
    for (let o = filetab, i = 0; i < nfiles && ok(o) && i < 1e6; i++) { const s = cstr(b, o); files.push(s); o += s.length + 1; }
  }
  // Entries must rise; a table that does not is not a table.
  for (let i = 1; i < Math.min(functions.length, 200); i++) if (functions[i].entry < functions[i - 1].entry) return undefined;
  return { version, functions, files: files.filter(Boolean) };
}

function findPclntab(b: Uint8Array) {
  for (const m of Object.keys(TABLES).map(Number)) {
    const pat = [m & 0xff, (m >>> 8) & 0xff, (m >>> 16) & 0xff, m >>> 24, 0, 0];
    for (let i = find(b, pat, 0, 1); i >= 0; i = find(b, pat, i + 1, 1)) {
      try { const r = pclntab(b, i); if (r && r.functions.length) return { at: i, ...r }; } catch { /* not a table */ }
    }
  }
  return undefined;
}

/** Package a function belongs to: "github.com/a/b.(*T).M" -> "github.com/a/b". */
export function goPackageOf(fn: string): string {
  const gen = /^(type\.\.|type:|go\.|go:)/.exec(fn);       // compiler-made: type..eq.X, go:buildid, go.shape…
  if (gen) return gen[1];
  const slash = fn.lastIndexOf('/', fn.indexOf('(') >= 0 ? fn.indexOf('(') : fn.length);
  const dot = fn.indexOf('.', slash + 1);
  return dot < 0 ? fn : fn.slice(0, dot);
}

export function isGoBinary(b: Uint8Array): boolean { return find(b, MAGIC, 0, 16) >= 0 || !!findPclntab(b); }

export function readGoBinary(b: Uint8Array): GoBinary {
  const img = peImage(b) ?? (b[0] === 0x7f && b[1] === 0x45 ? elfImage(b.subarray(0)) : null);
  const bi = buildInfo(b, img);
  const mod = bi.mod ? parseModInfo(bi.mod) : { path: undefined, main: undefined, deps: [], settings: [] };
  const tab = findPclntab(b);
  let goVersion = bi.version;
  if (!goVersion) { const m = /go1\.\d+(\.\d+)?/.exec(new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 64 << 20)))); goVersion = m?.[0]; }
  const functions = tab?.functions ?? [];
  // Own code: the main module; without one (GOPATH builds) the repository the program's path is in.
  const repo = (p: string) => { const s = p.split('/'); return /^(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)$/.test(s[0]) ? s.slice(0, 3).join('/') : p; };
  const own = mod.main?.path && mod.main.path !== 'command-line-arguments' ? mod.main.path : mod.path && mod.path !== 'command-line-arguments' ? repo(mod.path) : undefined;
  const depPaths = mod.deps.map((d) => d.path).sort((a, c) => c.length - a.length);
  const counts = new Map<string, number>();
  for (const f of functions) { const p = goPackageOf(f.name); counts.set(p, (counts.get(p) ?? 0) + 1); }
  const packages = [...counts].map(([name, n]) => {
    const module = depPaths.find((d) => name === d || name.startsWith(d + '/'));
    const kind: GoBinary['packages'][number]['kind'] = /^(type:|go:|go\.|type\.\.|\$)/.test(name) ? 'generated'
      : name === 'main' || (own && (name === own || name.startsWith(own + '/'))) ? 'own'
      : module ? 'dependency' : !name.split('/')[0].includes('.') ? 'standard' : 'dependency';
    return { name, functions: n, kind, module: kind === 'own' ? own : module };
  }).sort((a, c) => c.functions - a.functions);
  return {
    format: img?.format ?? (b[0] === 0x7f ? 'ELF' : '?'), bits: img?.bits ?? 0, machine: img?.machine ?? '?',
    goVersion, path: mod.path, main: mod.main, deps: mod.deps, settings: mod.settings,
    table: tab ? { version: tab.version, at: tab.at, functions: tab.functions.length, files: tab.files.length } : undefined,
    functions, files: tab?.files ?? [], packages,
  };
}
