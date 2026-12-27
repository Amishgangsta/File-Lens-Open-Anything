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
 * What the 3D workshop draws. Everything here is read from the open target itself: its real sections or
 * archive contents, and how mixed its bytes are from start to end. No example data.
 */
export type Stuff = 'head' | 'code' | 'data' | 'text' | 'packed' | 'empty';
export const STUFF: Record<Stuff, { label: string; color: string }> = {
  head: { label: 'Header', color: '#eaf8ff' },
  code: { label: 'Program code', color: '#7fdcff' },
  data: { label: 'Data', color: '#2b9fe6' },
  text: { label: 'Text', color: '#58e6c0' },
  packed: { label: 'Packed or scrambled', color: '#ff4a30' },
  empty: { label: 'Empty space', color: '#5d7885' },
};

export type HoloPart = { id: string; name: string; stuff: Stuff; size: number; offset?: number; unit: 'bytes' | 'items' };
export type HoloCell = { offset: number; mix: number; part: number; stuff: Stuff };
export type Glyph = 'lens' | 'phone' | 'panes' | 'book' | 'grid' | 'report' | 'globe' | 'cube';
export type HoloData =
  | { kind: 'parts'; parts: HoloPart[] }
  | { kind: 'xray'; cells: HoloCell[]; parts: HoloPart[]; size: number; sampled: boolean }
  | { kind: 'graph'; nodes: { id: string; label: string; level: number; state?: 'focus' | 'dim' }[]; links: [string, string][] }
  | { kind: 'compare'; parts: { id: string; name: string; added: number; removed: number; same: number }[]; older: string; newer: string }
  | { kind: 'items'; items: { id: string; label: string; ok: boolean | null; picture?: string }[] }
  | { kind: 'glyph'; glyph: Glyph };

export type Reader = (start: number, length: number) => Promise<Uint8Array | null>;

/** Bits of information per byte, scaled so 1 is as mixed as this many bytes can be. */
export function mixOf(b: Uint8Array): number {
  if (b.length < 2) return 0;
  const n = new Uint32Array(256);
  for (const x of b) n[x]++;
  let h = 0;
  for (const c of n) if (c) { const p = c / b.length; h -= p * Math.log2(p); }
  return h / Math.min(8, Math.log2(b.length));
}

export function stuffOf(b: Uint8Array, mix: number, inCode: boolean): Stuff {
  if (!b.length || mix < 0.02) return 'empty';
  if (inCode) return 'code';
  let printable = 0;
  for (const x of b) if ((x >= 32 && x < 127) || x === 9 || x === 10 || x === 13) printable++;
  if (printable / b.length > 0.88) return 'text';
  return mix > 0.93 ? 'packed' : 'data';
}

type Range = { name: string; offset: number; size: number; code: boolean };
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const cstr = (b: Uint8Array, at: number, max = 64) => { let s = ''; for (let i = at; i < Math.min(b.length, at + max) && b[i]; i++) s += String.fromCharCode(b[i]); return s; };
/** Keeps ranges that really lie inside the file, in order, without overlaps. */
function tidy(list: Range[], size: number): Range[] {
  const out: Range[] = [];
  for (const r of list.filter((x) => x.size > 0 && x.offset >= 0 && x.offset < size).sort((a, b) => a.offset - b.offset)) {
    const from = Math.max(r.offset, out.length ? out[out.length - 1].offset + out[out.length - 1].size : 0);
    const to = Math.min(size, r.offset + r.size);
    if (to > from) out.push({ ...r, offset: from, size: to - from });
  }
  return out;
}

export function peRanges(b: Uint8Array): Range[] | null {
  if (b.length < 0x40 || b[0] !== 0x4d || b[1] !== 0x5a) return null;
  const d = view(b); const pe = d.getUint32(0x3c, true);
  if (pe + 24 > b.length || d.getUint32(pe, true) !== 0x4550) return null;
  const count = d.getUint16(pe + 6, true); const table = pe + 24 + d.getUint16(pe + 20, true);
  const out: Range[] = [];
  for (let i = 0; i < count && table + i * 40 + 40 <= b.length; i++) {
    const at = table + i * 40;
    out.push({ name: cstr(b, at, 8) || `#${i + 1}`, size: d.getUint32(at + 16, true), offset: d.getUint32(at + 20, true), code: (d.getUint32(at + 36, true) & 0x20000020) !== 0 });
  }
  return out;
}

export async function elfRanges(b: Uint8Array, read: Reader): Promise<Range[] | null> {
  if (b.length < 64 || b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46) return null;
  const wide = b[4] === 2; const le = b[5] !== 2; const d = view(b);
  const u = (v: DataView, at: number) => (wide ? Number(v.getBigUint64(at, le)) : v.getUint32(at, le));
  const shoff = u(d, wide ? 0x28 : 0x20); const size = d.getUint16(wide ? 0x3a : 0x2e, le); const count = d.getUint16(wide ? 0x3c : 0x30, le); const names = d.getUint16(wide ? 0x3e : 0x32, le);
  if (!shoff || !count || size < (wide ? 64 : 40) || names >= count) return [];
  const t = await read(shoff, size * count);
  if (!t || t.length < size * count) return [];
  const v = view(t); const off = (i: number) => u(v, i * size + (wide ? 0x18 : 0x10)); const len = (i: number) => u(v, i * size + (wide ? 0x20 : 0x14));
  const s = (await read(off(names), Math.min(len(names), 1 << 20))) ?? new Uint8Array();
  const out: Range[] = [];
  for (let i = 1; i < count; i++) {
    const type = v.getUint32(i * size + 4, le); if (type === 8 || type === 0) continue; // takes no room in the file
    out.push({ name: cstr(s, v.getUint32(i * size, le)) || `#${i}`, offset: off(i), size: len(i), code: (u(v, i * size + 8) & 4) !== 0 });
  }
  return out;
}

export function dolRanges(b: Uint8Array): Range[] {
  if (b.length < 0x100) return [];
  const d = view(b); const out: Range[] = [];
  for (let i = 0; i < 18; i++) out.push({ name: i < 7 ? `text${i}` : `data${i - 7}`, offset: d.getUint32(i * 4), size: d.getUint32(0x90 + i * 4), code: i < 7 });
  return out;
}

const PICTURES = /\.(png|jpe?g|gif|webp|bmp|ico|svg|mp[34]|ogg|wav|webm|m4a|ttf|otf|woff2?|avif)$/i;
const CODE = /\.(dex|so|class|dll|exe|js|mjs|ts|tsx|jsx|py|c|h|cc|cpp|rs|go|java|kt|cs|smali|wasm|sh|php|rb)$/i;
const TEXT = /\.(txt|md|xml|json|html?|css|csv|ya?ml|properties|ini|po|strings|rels|toml|cfg|log)$/i;
export function stuffOfName(name: string): Stuff { return PICTURES.test(name) ? 'packed' : CODE.test(name) ? 'code' : TEXT.test(name) ? 'text' : /^META-INF\//i.test(name) || /AndroidManifest/.test(name) ? 'head' : 'data'; }

/** A long list grouped by its top folder (loose files by themselves), biggest groups first, the rest together. */
export function groupEntries(list: { name: string; size: number }[], unit: 'bytes' | 'items', max = 9): HoloPart[] {
  const groups = new Map<string, { size: number; by: Partial<Record<Stuff, number>> }>();
  const loose = list.filter((e) => !e.name.includes('/')).length;
  for (const e of list) {
    const top = e.name.includes('/') ? `${e.name.split('/')[0]}/` : loose > 6 ? '*' + (/\.[^.]+$/.exec(e.name)?.[0].toLowerCase() ?? '') : e.name;
    const g = groups.get(top) ?? { size: 0, by: {} }; const s = stuffOfName(e.name);
    g.size += e.size; g.by[s] = (g.by[s] ?? 0) + Math.max(1, e.size); groups.set(top, g);
  }
  const parts = [...groups].map(([name, g]) => ({ id: name, name, unit, size: g.size, stuff: (Object.entries(g.by).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'data') as Stuff })).filter((p) => p.size > 0).sort((a, b) => b.size - a.size);
  if (parts.length <= max) return parts;
  const rest = parts.slice(max - 1);
  return [...parts.slice(0, max - 1), { id: '…', name: `+${rest.length}`, unit, size: rest.reduce((a, p) => a + p.size, 0), stuff: rest[0].stuff }];
}

/** File names and packed sizes from a ZIP's own directory. */
export function zipList(dir: Uint8Array): { name: string; size: number }[] {
  const d = view(dir); const out: { name: string; size: number }[] = []; const text = new TextDecoder();
  for (let at = 0; at + 46 <= dir.length && d.getUint32(at, true) === 0x02014b50 && out.length < 60000;) {
    const n = d.getUint16(at + 28, true); const name = text.decode(dir.subarray(at + 46, at + 46 + n));
    if (!name.endsWith('/')) out.push({ name, size: d.getUint32(at + 20, true) });
    at += 46 + n + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
  }
  return out;
}

async function zipParts(size: number, read: Reader): Promise<HoloPart[] | null> {
  const from = Math.max(0, size - 65557); const tail = await read(from, size - from);
  if (!tail) return null;
  const d = view(tail);
  for (let i = tail.length - 22; i >= 0; i--) if (d.getUint32(i, true) === 0x06054b50) {
    const len = d.getUint32(i + 12, true); const at = d.getUint32(i + 16, true);
    if (len > 64 << 20 || at + len > size) return null;
    const dir = await read(at, len);
    const parts = dir && groupEntries(zipList(dir), 'bytes');
    return parts?.length ? parts : null;
  }
  return null;
}

/** Neighbouring slices of the same sort, joined until there are few enough to show. */
export function runsOf(cells: { offset: number; stuff: Stuff }[], size: number, max = 8): HoloPart[] {
  const runs = cells.reduce<{ stuff: Stuff; offset: number; size: number }[]>((a, c, i) => {
    const len = (cells[i + 1]?.offset ?? size) - c.offset; const last = a[a.length - 1];
    if (last?.stuff === c.stuff) last.size += len; else a.push({ stuff: c.stuff, offset: c.offset, size: len });
    return a;
  }, []);
  while (runs.length > max) {
    let i = 0; runs.forEach((r, k) => { if (r.size < runs[i].size) i = k; });
    const into = i === 0 ? 1 : i === runs.length - 1 ? i - 1 : runs[i - 1].size >= runs[i + 1].size ? i - 1 : i + 1;
    const a = runs[Math.min(i, into)]; const b = runs[Math.max(i, into)];
    a.stuff = runs[into].stuff; a.size += b.size; runs.splice(Math.max(i, into), 1);
    for (let k = runs.length - 1; k > 0; k--) if (runs[k].stuff === runs[k - 1].stuff) { runs[k - 1].size += runs[k].size; runs.splice(k, 1); }
  }
  return runs.map((r) => ({ id: `@${r.offset}`, name: STUFF[r.stuff].label, stuff: r.stuff, size: r.size, offset: r.offset, unit: 'bytes' as const }));
}

const SAMPLE = 4096;
/** Reads the file's own layout and how mixed each slice of it is. Big files are sampled evenly, and say so. */
export async function studyFile(size: number, read: Reader, opts: { dol?: boolean; cells?: number } = {}): Promise<{ parts: HoloPart[]; xray: Extract<HoloData, { kind: 'xray' }> } | null> {
  if (!size) return null;
  const head = await read(0, Math.min(size, 65536));
  if (!head) return null;
  let ranges = peRanges(head) ?? (await elfRanges(head, read)) ?? (opts.dol ? dolRanges(head) : []);
  ranges = tidy(ranges, size);
  const n = Math.max(1, Math.min(opts.cells ?? 2200, Math.ceil(size / 16)));
  const step = size / n; const whole = size <= 32 << 20;
  const cells: HoloCell[] = new Array(n);
  let ri = 0;
  const put = (i: number, b: Uint8Array) => {
    const offset = Math.floor(i * step); while (ri < ranges.length - 1 && offset >= ranges[ri].offset + ranges[ri].size) ri++;
    const r = ranges.find((x) => offset >= x.offset && offset < x.offset + x.size);
    const mix = mixOf(b); cells[i] = { offset, mix, part: r ? ranges.indexOf(r) : -1, stuff: stuffOf(b, mix, !!r?.code) };
  };
  if (whole) {
    const all = size <= head.length ? head : await read(0, size);
    if (!all) return null;
    for (let i = 0; i < n; i++) { const a = Math.floor(i * step); put(i, all.subarray(a, Math.max(a + 1, Math.min(size, Math.floor((i + 1) * step), a + 65536)))); }
  } else {
    for (let i = 0; i < n; i += 48) {
      const got = await Promise.all(Array.from({ length: Math.min(48, n - i) }, (_, k) => read(Math.floor((i + k) * step), SAMPLE)));
      got.forEach((b, k) => put(i + k, b ?? new Uint8Array()));
    }
  }
  let parts: HoloPart[] | null = null;
  if (ranges.length) {
    parts = ranges.map((r, i) => {
      const own = cells.filter((c) => c.part === i); const by: Partial<Record<Stuff, number>> = {}; own.forEach((c) => { by[c.stuff] = (by[c.stuff] ?? 0) + 1; });
      return { id: r.name + i, name: r.name, offset: r.offset, size: r.size, unit: 'bytes' as const, stuff: r.code ? 'code' as const : (Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'data') as Stuff };
    });
    if (ranges[0].offset > 0) parts.unshift({ id: 'head', name: 'Header', offset: 0, size: ranges[0].offset, unit: 'bytes', stuff: 'head' });
    cells.forEach((c) => { if (c.offset < ranges[0].offset) c.stuff = 'head'; });
    const end = ranges[ranges.length - 1]; const after = size - end.offset - end.size;
    if (after > size * 0.01) parts.push({ id: 'after', name: 'After the last section', offset: end.offset + end.size, size: after, unit: 'bytes', stuff: runsOf(cells.filter((c) => c.offset >= end.offset + end.size), size, 1)[0]?.stuff ?? 'data' });
    if (parts.length > 11) { // the biggest ones, in file order; the small ones together
      const keep = new Set([...parts].sort((a, b) => b.size - a.size).slice(0, 10).map((p) => p.id)); const small = parts.filter((p) => !keep.has(p.id));
      parts = [...parts.filter((p) => keep.has(p.id)), { id: '…', name: `+${small.length}`, stuff: 'data', size: small.reduce((a, p) => a + p.size, 0), unit: 'bytes' }];
    }
  } else if (head[0] === 0x50 && head[1] === 0x4b) parts = await zipParts(size, read);
  return { parts: parts ?? runsOf(cells, size), xray: { kind: 'xray', cells, parts: parts ?? [], size, sampled: !whole || step > 65536 } };
}

export function sizeText(n: number, unit: 'bytes' | 'items' = 'bytes'): [string, string] {
  if (unit === 'items') return [n.toLocaleString(), n === 1 ? '' : 'items'];
  return n < 1000 ? [String(n), 'bytes'] : n < 1e6 ? [(n / 1e3).toFixed(n < 1e4 ? 1 : 0), 'KB'] : n < 1e9 ? [(n / 1e6).toFixed(1), 'MB'] : [(n / 1e9).toFixed(2), 'GB'];
}
