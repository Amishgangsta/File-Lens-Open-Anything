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
 * File Lens's own program loader (the built-in engine): reads an ELF or PE program into an address map, its
 * sections, start address, named functions, exports, imports and the function starts the unwind tables record
 * (so a program stripped of names still shows where its functions begin). No outside program is used.
 */

export type Arch = 'x86' | 'arm' | 'arm64' | 'mips' | 'ppc' | 'riscv';
export interface ImageSection { name: string; addr: number; size: number; fileOffset: number; fileSize: number; read: boolean; write: boolean; exec: boolean }
export interface ImageSymbol { addr: number; name: string; kind: 'function' | 'export' | 'object' }
/** An import: the slot the program reads the address from (GOT / IAT), its name and library. */
export interface ImageImport { slot: number; name: string; library: string }
export interface Image {
  format: 'elf' | 'pe'; arch: Arch; bits: 32 | 64; bigEndian: boolean; base: number; entry: number;
  sections: ImageSection[]; symbols: ImageSymbol[]; imports: ImageImport[];
  /** Function starts from unwind tables (.eh_frame_hdr, .pdata). */
  unwindStarts: number[];
  /** ARM: addresses whose code is Thumb. */
  thumb?: Set<number>;
  file: Uint8Array;
}

/** Bytes at an address (zero-filled past the file-backed part of a section); null when the address is not mapped. */
export function readAt(img: Image, addr: number, length: number): Uint8Array | null {
  const s = sectionAt(img, addr); if (!s) return null;
  const n = Math.max(0, Math.min(length, s.addr + s.size - addr)); const out = new Uint8Array(n);
  const rel = addr - s.addr; const fileN = Math.max(0, Math.min(n, s.fileSize - rel));
  if (fileN > 0) out.set(img.file.subarray(s.fileOffset + rel, s.fileOffset + rel + fileN));
  return out;
}
export function sectionAt(img: Image, addr: number): ImageSection | undefined {
  let best: ImageSection | undefined;
  for (const s of img.sections) if (addr >= s.addr && addr < s.addr + s.size && (!best || s.size < best.size)) best = s;
  return best;
}
export function fileOffsetOf(img: Image, addr: number): number | null {
  const s = sectionAt(img, addr); if (!s) return null; const rel = addr - s.addr; return rel < s.fileSize ? s.fileOffset + rel : null;
}
export function addrOfFileOffset(img: Image, off: number): number | null {
  for (const s of img.sections) if (s.fileSize > 0 && off >= s.fileOffset && off < s.fileOffset + s.fileSize) return s.addr + (off - s.fileOffset);
  return null;
}

export function loadImage(file: Uint8Array): Image {
  if (file[0] === 0x7f && file[1] === 0x45 && file[2] === 0x4c && file[3] === 0x46) return loadElf(file);
  if (file[0] === 0x4d && file[1] === 0x5a) return loadPe(file);
  throw new Error('The built-in engine reads ELF and PE programs (Linux, Windows, Android native libraries).');
}

class Reader {
  private dv: DataView;
  constructor(readonly b: Uint8Array, public le: boolean) { this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  ok(o: number, n: number) { return o >= 0 && o + n <= this.b.length; }
  u8(o: number) { return this.ok(o, 1) ? this.b[o] : 0; }
  u16(o: number) { return this.ok(o, 2) ? this.dv.getUint16(o, this.le) : 0; }
  u32(o: number) { return this.ok(o, 4) ? this.dv.getUint32(o, this.le) : 0; }
  i32(o: number) { return this.ok(o, 4) ? this.dv.getInt32(o, this.le) : 0; }
  u64(o: number) { return this.ok(o, 8) ? Number(this.dv.getBigUint64(o, this.le)) : 0; }
  cstr(o: number, max = 1024) { let s = ''; for (let i = o; i < Math.min(this.b.length, o + max) && this.b[i]; i++) s += String.fromCharCode(this.b[i]); return s; }
}

// ── ELF ─────────────────────────────────────────────────────────────────────

const ELF_ARCH: Record<number, Arch> = { 3: 'x86', 62: 'x86', 40: 'arm', 183: 'arm64', 8: 'mips', 20: 'ppc', 21: 'ppc', 243: 'riscv' };

function loadElf(file: Uint8Array): Image {
  const is64 = file[4] === 2; const r = new Reader(file, file[5] !== 2);
  const machine = r.u16(18); const arch = ELF_ARCH[machine];
  if (!arch) throw new Error(`The built-in engine does not read this processor yet (ELF machine ${machine}).`);
  const W = (o: number) => (is64 ? r.u64(o) : r.u32(o));
  const entry = W(24); const phoff = W(is64 ? 32 : 28); const shoff = W(is64 ? 40 : 32);
  const phentsize = r.u16(is64 ? 54 : 42), phnum = r.u16(is64 ? 56 : 44), shentsize = r.u16(is64 ? 58 : 46), shnum = r.u16(is64 ? 60 : 48), shstrndx = r.u16(is64 ? 62 : 50);
  type Sh = { name: string; type: number; flags: number; addr: number; offset: number; size: number; link: number; entsize: number };
  const sh: Sh[] = [];
  for (let i = 0; i < shnum && shoff; i++) {
    const o = shoff + i * shentsize; if (!r.ok(o, shentsize)) break;
    sh.push({ name: '', type: r.u32(o + 4), flags: W(o + 8), addr: W(is64 ? o + 16 : o + 12), offset: W(is64 ? o + 24 : o + 16), size: W(is64 ? o + 32 : o + 20), link: r.u32(is64 ? o + 40 : o + 24), entsize: W(is64 ? o + 56 : o + 36) });
  }
  if (sh[shstrndx]) for (const s of sh) s.name = r.cstr(sh[shstrndx].offset + r.u32(shoff + sh.indexOf(s) * shentsize));
  const loads: { vaddr: number; off: number; filesz: number; memsz: number; flags: number }[] = [];
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize; if (r.u32(o) !== 1) continue;
    loads.push(is64 ? { flags: r.u32(o + 4), off: r.u64(o + 8), vaddr: r.u64(o + 16), filesz: r.u64(o + 32), memsz: r.u64(o + 40) }
      : { off: r.u32(o + 4), vaddr: r.u32(o + 8), filesz: r.u32(o + 16), memsz: r.u32(o + 20), flags: r.u32(o + 24) });
  }
  const sections: ImageSection[] = sh.filter((s) => s.flags & 2 && s.size > 0).map((s) => ({
    name: s.name, addr: s.addr, size: s.size, fileOffset: s.offset, fileSize: s.type === 8 ? 0 : s.size, read: true, write: !!(s.flags & 1), exec: !!(s.flags & 4),
  }));
  // No section table (stripped headers): the loadable segments stand in.
  if (!sections.length) loads.forEach((l, i) => sections.push({ name: `segment${i}`, addr: l.vaddr, size: l.memsz, fileOffset: l.off, fileSize: l.filesz, read: !!(l.flags & 4), write: !!(l.flags & 2), exec: !!(l.flags & 1) }));
  const base = loads.length ? Math.min(...loads.map((l) => l.vaddr)) : 0;

  const symbols: ImageSymbol[] = []; const imports: ImageImport[] = []; const thumb = new Set<number>();
  const symTables = new Map<number, { name: string; value: number; type: number; shndx: number; bind: number }[]>();
  sh.forEach((s, idx) => {
    if (s.type !== 2 && s.type !== 11) return; // SYMTAB, DYNSYM
    const str = sh[s.link]; if (!str) return; const ent = s.entsize || (is64 ? 24 : 16); const list: { name: string; value: number; type: number; shndx: number; bind: number }[] = [];
    for (let o = s.offset; o + ent <= s.offset + s.size && r.ok(o, ent); o += ent) {
      const nameOff = r.u32(o); const info = is64 ? r.u8(o + 4) : r.u8(o + 12); const shndx = is64 ? r.u16(o + 6) : r.u16(o + 14); const value = is64 ? r.u64(o + 8) : r.u32(o + 4);
      list.push({ name: r.cstr(str.offset + nameOff), value, type: info & 15, bind: info >> 4, shndx });
    }
    symTables.set(idx, list);
    for (const x of list) {
      if (!x.name || x.shndx === 0) continue;
      if (x.type === 2) { // FUNC
        let a = x.value; if (arch === 'arm' && a & 1) { a &= ~1; thumb.add(a); }
        symbols.push({ addr: a, name: x.name, kind: s.type === 11 && x.bind !== 0 ? 'export' : 'function' });
      } else if (x.type === 1 && x.value) symbols.push({ addr: x.value, name: x.name, kind: 'object' });
    }
  });
  // Imports: the jump-slot relocations name the GOT slot each imported function is read from.
  for (const s of sh) {
    if (s.type !== 4 && s.type !== 9) continue; // RELA, REL
    const syms = symTables.get(s.link); if (!syms) continue; const rela = s.type === 4; const ent = s.entsize || (is64 ? (rela ? 24 : 16) : (rela ? 12 : 8));
    for (let o = s.offset; o + ent <= s.offset + s.size && r.ok(o, ent); o += ent) {
      const off = W(o); const info = is64 ? r.u64(o + 8) : r.u32(o + 4); const symIdx = is64 ? Math.floor(info / 2 ** 32) : info >>> 8;
      const sym = syms[symIdx]; if (!sym || !sym.name || sym.shndx !== 0) continue;
      if (sym.type === 2 || sym.type === 0) imports.push({ slot: off, name: sym.name.replace(/@.*$/, ''), library: '' });
    }
  }
  const unwindStarts = ehFrameHdrStarts(r, sh, is64);
  return { format: 'elf', arch, bits: is64 ? 64 : 32, bigEndian: !r.le, base, entry: arch === 'arm' ? entry & ~1 : entry, sections, symbols: dedupe(symbols), imports, unwindStarts, thumb: arch === 'arm' ? (entry & 1 ? new Set([...thumb, entry & ~1]) : thumb) : undefined, file };
}

/** Function starts from .eh_frame_hdr's sorted search table (present in almost every Linux program, even stripped). */
function ehFrameHdrStarts(r: Reader, sh: { name: string; addr: number; offset: number; size: number }[], is64: boolean): number[] {
  const h = sh.find((s) => s.name === '.eh_frame_hdr'); if (!h || h.size < 12 || r.u8(h.offset) !== 1) return [];
  const encPtr = r.u8(h.offset + 1), encCount = r.u8(h.offset + 2), encTable = r.u8(h.offset + 3);
  let p = h.offset + 4;
  const read = (enc: number): number | null => {
    const fmt = enc & 0x0f; const app = enc & 0x70; const at = p; let v: number;
    switch (fmt) {
      case 0x03: v = r.u32(p); p += 4; break; case 0x0b: v = r.i32(p); p += 4; break;
      case 0x04: case 0x0c: v = r.u64(p); p += 8; break; case 0x00: v = is64 ? r.u64(p) : r.u32(p); p += is64 ? 8 : 4; break;
      default: return null;
    }
    if (app === 0x10) v += h.addr + (at - h.offset); else if (app === 0x30) v += h.addr; else if (app !== 0) return null;
    return v;
  };
  if (encPtr === 0xff || encCount === 0xff || encTable === 0xff) return [];
  if (read(encPtr) === null) return []; const count = read(encCount); if (count === null || count > 5_000_000) return [];
  const out: number[] = [];
  for (let i = 0; i < count; i++) { const loc = read(encTable); if (loc === null) break; read(encTable); out.push(loc); }
  return out;
}

// ── PE ──────────────────────────────────────────────────────────────────────

function loadPe(file: Uint8Array): Image {
  const r = new Reader(file, true); const pe = r.u32(0x3c);
  if (r.u32(pe) !== 0x4550) throw new Error('Not a PE program.');
  const machine = r.u16(pe + 4); const nsec = r.u16(pe + 6); const optSize = r.u16(pe + 20); const opt = pe + 24; const magic = r.u16(opt);
  const arch: Arch | undefined = ({ 0x14c: 'x86', 0x8664: 'x86', 0xaa64: 'arm64', 0x1c0: 'arm', 0x1c4: 'arm' } as Record<number, Arch>)[machine];
  if (!arch) throw new Error(`The built-in engine does not read this processor yet (PE machine 0x${machine.toString(16)}).`);
  const is64 = magic === 0x20b; const base = is64 ? r.u64(opt + 24) : r.u32(opt + 28); const entryRva = r.u32(opt + 16);
  const dd = opt + (is64 ? 112 : 96); const dir = (i: number) => ({ rva: r.u32(dd + i * 8), size: r.u32(dd + i * 8 + 4) });
  const sections: ImageSection[] = [];
  for (let i = 0; i < nsec; i++) {
    const o = opt + optSize + i * 40; const ch = r.u32(o + 36); const vsize = r.u32(o + 8) || r.u32(o + 16);
    sections.push({ name: r.cstr(o, 8), addr: base + r.u32(o + 12), size: vsize, fileOffset: r.u32(o + 20), fileSize: Math.min(r.u32(o + 16), vsize), read: !!(ch & 0x40000000), write: !!(ch & 0x80000000), exec: !!(ch & 0x20000000) });
  }
  const img: Image = { format: 'pe', arch, bits: is64 ? 64 : 32, bigEndian: false, base, entry: base + entryRva, sections, symbols: [], imports: [], unwindStarts: [], file };
  const off = (rva: number) => fileOffsetOf(img, base + rva);
  // Exports
  const ex = dir(0);
  if (ex.rva && off(ex.rva) !== null) {
    const o = off(ex.rva)!; const nNames = r.u32(o + 24), fnRva = off(r.u32(o + 28)), nameRva = off(r.u32(o + 32)), ordRva = off(r.u32(o + 36));
    if (fnRva !== null && nameRva !== null && ordRva !== null) for (let i = 0; i < Math.min(nNames, 200_000); i++) {
      const no = off(r.u32(nameRva + i * 4)); const ord = r.u16(ordRva + i * 2); const rva = r.u32(fnRva + ord * 4);
      if (no !== null && rva && !(rva >= ex.rva && rva < ex.rva + ex.size)) img.symbols.push({ addr: base + rva, name: r.cstr(no), kind: 'export' });
    }
  }
  // Imports: every IAT slot named dll!function.
  const im = dir(1); const ptr = is64 ? 8 : 4;
  if (im.rva && off(im.rva) !== null) for (let d = off(im.rva)!; r.ok(d, 20) && r.u32(d + 12); d += 20) {
    const dllO = off(r.u32(d + 12)); const dll = dllO !== null ? r.cstr(dllO) : '?'; const iat = r.u32(d + 16); const ilt = r.u32(d) || iat; let lo = off(ilt);
    for (let i = 0; lo !== null && i < 20_000; i++, lo += ptr) {
      const v = is64 ? r.u64(lo) : r.u32(lo); if (!v) break;
      const byOrd = is64 ? v >= 2 ** 63 : v >= 2 ** 31; const ho = byOrd ? null : off(v % 2 ** 31);
      img.imports.push({ slot: base + iat + i * ptr, name: byOrd ? `ord_${v % 65536}` : ho !== null ? r.cstr(ho + 2) : '?', library: dll });
    }
  }
  // x64 / ARM64 exception table: every non-leaf function's start.
  const pd = dir(3);
  if (pd.rva && (machine === 0x8664 || machine === 0xaa64) && off(pd.rva) !== null) {
    const o = off(pd.rva)!; const step = machine === 0x8664 ? 12 : 8;
    for (let p = o; p + step <= o + pd.size && r.ok(p, step); p += step) { const b = r.u32(p); if (b) img.unwindStarts.push(base + b); }
  }
  img.symbols = dedupe(img.symbols);
  if (arch === 'arm') img.thumb = new Set([img.entry]);
  return img;
}

function dedupe(s: ImageSymbol[]): ImageSymbol[] {
  const m = new Map<string, ImageSymbol>();
  for (const x of s) { const k = `${x.addr}:${x.kind === 'object' ? 'o' : 'f'}`; const have = m.get(k); if (!have || (have.kind === 'function' && x.kind === 'export')) m.set(k, x); }
  return [...m.values()].sort((a, b) => a.addr - b.addr);
}
