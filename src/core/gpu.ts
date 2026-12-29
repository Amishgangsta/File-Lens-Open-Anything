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
 * GPU code objects, read by File Lens itself (no CUDA or ROCm tools needed):
 *  - NVIDIA: fat binaries (.nv_fatbin / __nv_relfatbin in Linux programs, .nv_fatb / __nv_rel in Windows DLLs, or
 *    a standalone .fatbin), CUBIN (ELF for EM_CUDA) and PTX text. Entries may be LZ4 (CUDA 11–12) or zstd
 *    (CUDA 13) compressed.
 *  - AMD: HIP offload bundles (__CLANG_OFFLOAD_BUNDLE__), compressed bundles (CCOB, zlib or zstd) in .hip_fatbin,
 *    and AMDGPU code objects (.hsaco / .co), whose kernel list is a msgpack metadata note.
 * For every kernel: its C++ name, parameters (offset, size, and type where the format records it), and per GPU
 * target the registers, shared memory, stack and code size. GPU machine code is not disassembled.
 */
import pako from 'pako';
import { demangleCpp } from './itanium';

export type ZstdDecompress = (data: Uint8Array, size: number) => Uint8Array | Promise<Uint8Array>;
export type GpuVendor = 'nvidia' | 'amd';

export interface GpuParam { index: number; offset: number; size: number; name?: string; type?: string; kind?: string; pointer?: boolean; hidden?: boolean }
export interface GpuKernelBuild {
  target: string; object: number; codeBytes?: number; registers?: number; sgprs?: number; vgprs?: number; agprs?: number;
  sharedBytes?: number; stackBytes?: number; privateBytes?: number; maxThreads?: number; wavefront?: number; paramBytes?: number; spilled?: boolean;
}
export interface GpuKernel { vendor: GpuVendor; name: string; demangled: string; params: GpuParam[]; builds: GpuKernelBuild[] }
export interface GpuObject {
  id: number; vendor: GpuVendor; kind: 'cubin' | 'ptx' | 'amdgpu' | 'nvvm-ir' | 'other'; target: string; where: string; offset: number; size: number;
  compression?: 'lz4' | 'zstd' | 'zlib'; unpackedSize?: number; decoded: boolean; error?: string; relocatable?: boolean;
  toolkit?: string; ptxVersion?: string; codeObjectVersion?: number; kernels: number; deviceFunctions?: number; identifier?: string; text?: string;
}
export interface GpuReport {
  container: string; vendors: GpuVendor[]; objects: GpuObject[]; kernels: GpuKernel[]; targets: string[];
  regions: { where: string; offset: number; size: number; format: string }[]; notes: string[];
}

const FATBIN_MAGIC = 0xba55ed50;
const BUNDLE_MAGIC = '__CLANG_OFFLOAD_BUNDLE__';
const td = new TextDecoder('latin1');
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b: Uint8Array, o: number) => u32(b, o) + u32(b, o + 4) * 2 ** 32;
/** The longest name, and all names of one file together. Many entries can point at the same text, so a small file could be made to name gigabytes. */
const NAME_MOST = 1 << 20, NAMES_MOST = 256 << 20;
/** The allowance for names of one inspection. Everything that turns bytes into a name or label is counted here. */
const namesOf = () => {
  let all = 0;
  const count = (n: number) => { if (n > NAME_MOST || (all += n) > NAMES_MOST) throw new Error('its names are longer than there can be: damaged'); };
  const take = (b: Uint8Array, as = td) => { count(b.length); return as.decode(b); };
  /** A name that ends with a zero. */
  const cstr = (b: Uint8Array, o: number) => { let e = o; while (e < b.length && b[e]) if (++e - o > NAME_MOST) break; return take(b.subarray(o, e)); };
  const made = new Map<string, string>();
  /** The C++ name as it is printed: made, and counted, once for every name. */
  const readable = (name: string) => { let s = made.get(name); if (s === undefined) { s = demangleCpp(name); if (s !== name) count(s.length); made.set(name, s); } return s; };
  return { count, take, cstr, readable };
};
type Names = ReturnType<typeof namesOf>;
const startsWithText = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) if (b[o + i] !== s.charCodeAt(i)) return false; return true; };
function indexOfText(b: Uint8Array, s: string, from: number, to: number) {
  const c0 = s.charCodeAt(0);
  for (let i = b.indexOf(c0, from); i >= 0 && i + s.length <= to; i = b.indexOf(c0, i + 1)) if (startsWithText(b, i, s)) return i;
  return -1;
}

// ── decompression ─────────────────────────────────────────────────────────

/**
 * A real part stays far below the first when it is unpacked, and all parts of one file below the second. A file that is damaged, or made to do
 * harm, can name any size. Parts, and the values in a list of kernels, are counted as well: each takes memory of its own, however small it is.
 */
const PART_MOST = 256 * 1024 * 1024, ALL_MOST = 8e9, PARTS_MOST = 200_000, VALUES_MOST = 2e7;
const TOO_BIG = 'it says it is bigger than 256 MB unpacked, where File Lens stops', TOO_MUCH = 'all parts of this file together are too much, so File Lens stopped before this one';

/** LZ4 block format (no frame), as used for compressed fat binary entries. It may have less than `most`, and never more than 255 bytes for a stored one. */
export function lz4Block(src: Uint8Array, most: number, out = new Uint8Array(Math.min(most, src.length * 255))): Uint8Array {
  const outSize = Math.min(most, out.length);
  let i = 0, o = 0;
  while (i < src.length) {
    const tok = src[i++];
    let lit = tok >> 4;
    if (lit === 15) { let x; do { x = src[i++]; lit += x; } while (x === 255 && i < src.length); }
    if (o + lit > outSize || i + lit > src.length) throw new Error('LZ4 data is damaged');
    out.set(src.subarray(i, i + lit), o); i += lit; o += lit;
    if (i >= src.length || o >= outSize) break;
    const off = src[i] | (src[i + 1] << 8); i += 2;
    let len = (tok & 15) + 4;
    if ((tok & 15) === 15) { let x; do { x = src[i++]; len += x; } while (x === 255 && i < src.length); }
    if (off === 0 || off > o || o + len > outSize) throw new Error('LZ4 data is damaged');
    for (let k = 0; k < len; k++, o++) out[o] = out[o - off];
  }
  return o === outSize ? out : out.subarray(0, o);
}

/** zlib data, unpacked as far as it says it goes. What has more in it than that is damaged. */
function inflated(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size), z = new pako.Inflate(); let o = 0;
  z.onData = (piece) => { const c = piece as Uint8Array; if (o + c.length > size) throw new Error('zlib data is damaged'); out.set(c, o); o += c.length; };
  z.push(src, true); if (z.err) throw new Error(z.msg || 'zlib data is damaged');
  return o === size ? out : out.subarray(0, o);
}

// ── msgpack (AMDGPU metadata) ─────────────────────────────────────────────

type Msg = null | boolean | number | string | Uint8Array | Msg[] | { [k: string]: Msg };
export function msgpack(b: Uint8Array, start = 0, names = namesOf()): Msg {
  let i = start, values = 0;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const utf8 = new TextDecoder(), str = (n: number) => { const s = names.take(b.subarray(i, i + n), utf8); i += n; return s; };
  const arr = (n: number): Msg[] => { const a: Msg[] = []; for (let k = 0; k < n; k++) a.push(read()); return a; };
  const map = (n: number) => { const m: { [k: string]: Msg } = {}; for (let k = 0; k < n; k++) { const key = read(); m[typeof key === 'object' ? '' : String(key)] = read(); } return m; };
  function read(): Msg {
    if (i >= b.length) throw new Error('msgpack ends early');
    if (++values > VALUES_MOST) throw new Error('the list of kernels has too many values');
    const c = b[i++];
    if (c < 0x80) return c;
    if (c >= 0xe0) return c - 256;
    if ((c & 0xf0) === 0x80) return map(c & 15);
    if ((c & 0xf0) === 0x90) return arr(c & 15);
    if ((c & 0xe0) === 0xa0) return str(c & 31);
    switch (c) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xc4: { const n = b[i++]; const v = b.subarray(i, i + n); i += n; return v; }
      case 0xc5: { const n = dv.getUint16(i); i += 2; const v = b.subarray(i, i + n); i += n; return v; }
      case 0xc6: { const n = dv.getUint32(i); i += 4; const v = b.subarray(i, i + n); i += n; return v; }
      case 0xca: { const v = dv.getFloat32(i); i += 4; return v; }
      case 0xcb: { const v = dv.getFloat64(i); i += 8; return v; }
      case 0xcc: return b[i++];
      case 0xcd: { const v = dv.getUint16(i); i += 2; return v; }
      case 0xce: { const v = dv.getUint32(i); i += 4; return v; }
      case 0xcf: { const v = Number(dv.getBigUint64(i)); i += 8; return v; }
      case 0xd0: { const v = dv.getInt8(i); i += 1; return v; }
      case 0xd1: { const v = dv.getInt16(i); i += 2; return v; }
      case 0xd2: { const v = dv.getInt32(i); i += 4; return v; }
      case 0xd3: { const v = Number(dv.getBigInt64(i)); i += 8; return v; }
      case 0xd9: { const n = b[i++]; return str(n); }
      case 0xda: { const n = dv.getUint16(i); i += 2; return str(n); }
      case 0xdb: { const n = dv.getUint32(i); i += 4; return str(n); }
      case 0xdc: { const n = dv.getUint16(i); i += 2; return arr(n); }
      case 0xdd: { const n = dv.getUint32(i); i += 4; return arr(n); }
      case 0xde: { const n = dv.getUint16(i); i += 2; return map(n); }
      case 0xdf: { const n = dv.getUint32(i); i += 4; return map(n); }
      default: throw new Error(`msgpack type 0x${c.toString(16)} not supported`);
    }
  }
  return read();
}

// ── ELF ───────────────────────────────────────────────────────────────────

interface Sec { name: string; type: number; offset: number; size: number; link: number; info: number; entsize: number }
interface Elf { machine: number; osAbi: number; abiVersion: number; flags: number; sections: Sec[] }
interface Sym { name: string; value: number; size: number; type: number; bind: number; other: number; shndx: number; index: number }

const isElf = (b: Uint8Array) => b.length >= 64 && u32(b, 0) === 0x464c457f && b[5] === 1;
function readElf(b: Uint8Array, names: Names): Elf | undefined {
  if (!isElf(b)) return undefined;
  const is64 = b[4] === 2;
  const machine = u16(b, 18), flags = u32(b, is64 ? 48 : 36);
  const shoff = is64 ? u64(b, 40) : u32(b, 32), shentsize = u16(b, is64 ? 58 : 46), shnum = u16(b, is64 ? 60 : 48), shstrndx = u16(b, is64 ? 62 : 50);
  const raw: Omit<Sec, 'name'>[] = [], nameOffs: number[] = [];
  if (shoff && shoff + shnum * shentsize <= b.length) {
    for (let k = 0; k < shnum; k++) {
      const o = shoff + k * shentsize;
      nameOffs.push(u32(b, o));
      raw.push(is64
        ? { type: u32(b, o + 4), offset: u64(b, o + 24), size: u64(b, o + 32), link: u32(b, o + 40), info: u32(b, o + 44), entsize: u64(b, o + 56) }
        : { type: u32(b, o + 4), offset: u32(b, o + 16), size: u32(b, o + 20), link: u32(b, o + 24), info: u32(b, o + 28), entsize: u32(b, o + 36) });
    }
  }
  const strOff = raw[shstrndx]?.offset ?? 0;
  return { machine, osAbi: b[7], abiVersion: b[8], flags, sections: raw.map((s, k) => ({ ...s, name: strOff ? names.cstr(b, strOff + nameOffs[k]) : '' })) };
}
function elfSymbols(b: Uint8Array, elf: Elf, names: Names): Sym[] {
  const st = elf.sections.find((s) => s.type === 2) ?? elf.sections.find((s) => s.type === 11);
  if (!st) return [];
  const strs = elf.sections[st.link];
  const out: Sym[] = [];
  for (let o = st.offset, k = 0; o + 24 <= st.offset + st.size && o + 24 <= b.length; o += 24, k++) {
    const info = b[o + 4];
    out.push({ name: strs ? names.cstr(b, strs.offset + u32(b, o)) : '', value: u64(b, o + 8), size: u64(b, o + 16), type: info & 15, bind: info >> 4, other: b[o + 5], shndx: u16(b, o + 6), index: k });
  }
  return out;
}

// ── NVIDIA ────────────────────────────────────────────────────────────────

/** SM number from a CUBIN header (CUDA 13 moved it to bits 8–15). */
function cubinSm(elf: Elf): number { return elf.abiVersion >= 8 || elf.osAbi === 0x41 ? (elf.flags >> 8) & 0xff : elf.flags & 0xff; }
const sm = (n: number) => `sm_${n}`;
const cudaVersion = (v: number) => `${Math.floor(v / 10)}.${v % 10}`;

/** EIATTR records of an .nv.info section: [format, attribute, data]. */
function nvInfo(b: Uint8Array, s: Sec): [number, number, Uint8Array][] {
  const out: [number, number, Uint8Array][] = [];
  let o = s.offset; const end = Math.min(s.offset + s.size, b.length);
  while (o + 4 <= end) {
    const fmt = b[o], attr = b[o + 1];
    if (fmt === 4) { const n = u16(b, o + 2); out.push([fmt, attr, b.subarray(o + 4, o + 4 + n)]); o += 4 + n; }
    else if (fmt >= 1 && fmt <= 3) { out.push([fmt, attr, b.subarray(o + 2, o + 4)]); o += 4; }
    else break;
  }
  return out;
}

function readCubin(b: Uint8Array, obj: GpuObject, names: Names, add: (k: Omit<GpuKernel, 'builds'>, build: GpuKernelBuild) => void) {
  const elf = readElf(b, names);
  if (!elf || elf.machine !== 190) throw new Error('not a CUBIN');
  if (!obj.target || obj.target === '?') obj.target = sm(cubinSm(elf));
  const syms = elfSymbols(b, elf, names);
  const secByName = new Map(elf.sections.map((s) => [s.name, s]));
  const regs = new Map<number, number>(), frame = new Map<number, number>(), maxStack = new Map<number, number>();
  const global = secByName.get('.nv.info');
  if (global) for (const [fmt, attr, d] of nvInfo(b, global)) {
    if (fmt !== 4 || d.length < 8) continue;
    const sym = u32(d, 0), v = u32(d, 4);
    if (attr === 0x2f) regs.set(sym, v); else if (attr === 0x11) frame.set(sym, v); else if (attr === 0x23) maxStack.set(sym, v);
  }
  let kernels = 0, devFns = 0;
  // Kernels carry STO_CUDA_ENTRY (0x10). NVIDIA's helper routines (__cuda_sm70_warpsync…) also have info sections.
  const flagged = syms.some((s) => s.type === 2 && (s.other & 0x10) !== 0);
  for (const s of syms) {
    if (s.type !== 2 || !s.name) continue;
    const info = secByName.get('.nv.info.' + s.name);
    const isKernel = flagged ? (s.other & 0x10) !== 0 : !!info && !s.name.startsWith('__cuda_');
    if (!isKernel) { devFns++; continue; }
    kernels++;
    const params: GpuParam[] = [];
    let paramBytes: number | undefined, maxThreads: number | undefined;
    if (info) for (const [fmt, attr, d] of nvInfo(b, info)) {
      if (attr === 0x17 && fmt === 4 && d.length >= 12) { const fl = u32(d, 8); params.push({ index: u16(d, 4), offset: u16(d, 6), size: (fl >>> 18) & 0x3fff }); }
      else if (attr === 0x19) paramBytes = u16(d, 0);
      else if (attr === 0x37 && fmt === 4 && d.length >= 4) obj.toolkit = cudaVersion(u32(d, 0));
      else if ((attr === 0x05 || attr === 0x10) && fmt === 4 && d.length >= 12) maxThreads = u32(d, 0) * u32(d, 4) * u32(d, 8);
    }
    params.sort((x, y) => x.index - y.index);
    const shared = secByName.get('.nv.shared.' + s.name);
    add({ vendor: 'nvidia', name: s.name, demangled: names.readable(s.name), params }, {
      target: obj.target, object: obj.id, codeBytes: s.size, registers: regs.get(s.index), sharedBytes: shared?.size,
      stackBytes: maxStack.get(s.index) ?? frame.get(s.index), paramBytes, maxThreads,
    });
  }
  obj.kernels = kernels; obj.deviceFunctions = devFns;
}

const PTX_SIZES: Record<string, number> = { 8: 1, 16: 2, 32: 4, 64: 8 };
function readPtx(text: string, obj: GpuObject, names: Names, add: (k: Omit<GpuKernel, 'builds'>, build: GpuKernelBuild) => void) {
  /** A name cut out of the text. */
  const name = (s: string) => { names.count(s.length); return s; };
  const version = /^\s*\.version\s+([\d.]+)/m.exec(text)?.[1];
  obj.ptxVersion = version && name(version);
  const tgt = /^\s*\.target\s+([\w, ]+)/m.exec(text)?.[1]?.split(',')[0].trim();
  if (tgt && (!obj.target || obj.target === '?' || /^sm_/.test(obj.target))) obj.target = name(tgt).replace(/^sm_/, 'compute_');
  let n = 0;
  for (const m of text.matchAll(/\.entry\s+([\w$.]+)\s*\(([^)]*)\)([^{]*)/g)) {
    n++;
    const params: GpuParam[] = [];
    let offset = 0;
    m[2].split(',').map((x) => x.trim()).filter(Boolean).forEach((line, index) => {
      const tok = line.split(/\s+/);
      const ty = tok.find((t) => /^\.[usbf](8|16|32|64)$/.test(t)) ?? '';
      const align = Number(tok[tok.indexOf('.align') + 1]) || 0;
      const last = tok[tok.length - 1];
      const count = Number(/\[(\d+)\]$/.exec(last)?.[1] ?? 1);
      const size = (PTX_SIZES[ty.slice(2)] ?? 0) * count;
      const al = Math.max(align, PTX_SIZES[ty.slice(2)] ?? 1);
      offset = Math.ceil(offset / al) * al;
      params.push({ index, offset, size, type: ty.slice(1) + (count > 1 ? `[${count}]` : ''), pointer: tok.includes('.ptr') || undefined });
      offset += size;
    });
    const nt = /\.(?:maxntid|reqntid)\s+([\d, ]+)/.exec(m[3])?.[1];
    const maxThreads = nt ? nt.split(',').map(Number).reduce((a, x) => a * (x || 1), 1) : undefined;
    add({ vendor: 'nvidia', name: name(m[1]), demangled: names.readable(m[1]), params }, { target: obj.target, object: obj.id, paramBytes: offset, maxThreads });
  }
  obj.kernels = n;
}

// ── AMD ───────────────────────────────────────────────────────────────────

function readAmdgpu(b: Uint8Array, obj: GpuObject, names: Names, add: (k: Omit<GpuKernel, 'builds'>, build: GpuKernelBuild) => void) {
  const elf = readElf(b, names);
  if (!elf || elf.machine !== 224) throw new Error('not an AMDGPU code object');
  if (elf.osAbi === 64 && elf.abiVersion <= 4) obj.codeObjectVersion = elf.abiVersion + 2;
  let meta: { [k: string]: Msg } | undefined;
  for (const s of elf.sections.filter((x) => x.type === 7)) {
    for (let o = s.offset; o + 12 <= s.offset + s.size;) {
      const nsz = u32(b, o), dsz = u32(b, o + 4), type = u32(b, o + 8);
      const name = names.cstr(b, o + 12), d = o + 12 + Math.ceil(nsz / 4) * 4;
      if (name === 'AMDGPU' && type === 32) meta = msgpack(b.subarray(d, d + dsz), 0, names) as { [k: string]: Msg };
      o = d + Math.ceil(dsz / 4) * 4;
    }
  }
  const syms = elfSymbols(b, elf, names);
  const size = new Map(syms.filter((s) => s.type === 2).map((s) => [s.name, s.size]));
  const target = typeof meta?.['amdhsa.target'] === 'string' ? meta['amdhsa.target'].replace(/^amdgcn-amd-amdhsa--/, '') : '';
  if (target) obj.target = target;
  const list = (Array.isArray(meta?.['amdhsa.kernels']) ? meta['amdhsa.kernels'] : []) as { [k: string]: Msg }[];
  if (!meta) obj.error = 'No AMDGPU metadata note (code object v2 or stripped); kernel names come from the symbol table only.';
  const str = (v: Msg) => (typeof v === 'string' ? v : '');
  const num = (v: Msg) => (typeof v === 'number' ? v : undefined);
  for (const k of list) {
    const name = str(k['.name'] ?? k['.symbol']).replace(/\.kd$/, '');
    const args = (Array.isArray(k['.args']) ? k['.args'] : []) as { [k: string]: Msg }[];
    const params: GpuParam[] = args.map((a, index) => {
      const kind = str(a['.value_kind']);
      return {
        index, offset: num(a['.offset']) ?? 0, size: num(a['.size']) ?? 0, name: typeof a['.name'] === 'string' ? a['.name'] : undefined,
        type: typeof a['.type_name'] === 'string' ? a['.type_name'] : undefined, kind, pointer: kind === 'global_buffer' || a['.address_space'] === 'global' || undefined,
        hidden: kind.startsWith('hidden_') || undefined,
      };
    });
    add({ vendor: 'amd', name, demangled: names.readable(name), params }, {
      target: obj.target, object: obj.id, codeBytes: size.get(name), sgprs: num(k['.sgpr_count']), vgprs: num(k['.vgpr_count']), agprs: num(k['.agpr_count']),
      sharedBytes: num(k['.group_segment_fixed_size']), privateBytes: num(k['.private_segment_fixed_size']), maxThreads: num(k['.max_flat_workgroup_size']),
      wavefront: num(k['.wavefront_size']), paramBytes: num(k['.kernarg_segment_size']),
      spilled: (num(k['.sgpr_spill_count']) ?? 0) + (num(k['.vgpr_spill_count']) ?? 0) > 0 || undefined,
    });
  }
  if (!meta) for (const s of syms) if (s.type === 1 && s.name.endsWith('.kd')) {
    const name = s.name.slice(0, -3);
    add({ vendor: 'amd', name, demangled: names.readable(name), params: [] }, { target: obj.target, object: obj.id, codeBytes: size.get(name) });
  }
  obj.kernels = list.length || syms.filter((s) => s.type === 1 && s.name.endsWith('.kd')).length;
  obj.deviceFunctions = syms.filter((s) => s.type === 2 && s.size > 0).length - obj.kernels;
}

// ── containers ────────────────────────────────────────────────────────────

interface Region { where: string; offset: number; size: number }

/** GPU sections of a host program (ELF or PE), or the whole file for standalone GPU files. */
function hostRegions(b: Uint8Array, names: Names): { container: string; regions: Region[] } {
  const elf = readElf(b, names);
  if (elf && elf.machine !== 190 && elf.machine !== 224) {
    const regions = elf.sections.filter((s) => ['.nv_fatbin', '__nv_relfatbin', '.hip_fatbin'].includes(s.name) && s.type !== 8)
      .map((s) => ({ where: s.name, offset: s.offset, size: Math.min(s.size, b.length - s.offset) }));
    return { container: 'Linux program (ELF)', regions };
  }
  if (b.length > 0x40 && b[0] === 0x4d && b[1] === 0x5a) {
    const pe = u32(b, 0x3c);
    if (pe + 24 <= b.length && u32(b, pe) === 0x4550) {
      const n = u16(b, pe + 6), opt = u16(b, pe + 20), first = pe + 24 + opt, regions: Region[] = [];
      for (let k = 0; k < n; k++) {
        const o = first + k * 40, name = names.cstr(b.subarray(o, o + 8), 0);
        const raw = u32(b, o + 16), ptr = u32(b, o + 20);
        if (['.nv_fatb', '__nv_rel', '.hip_fat'].includes(name)) regions.push({ where: name, offset: ptr, size: Math.min(raw, b.length - ptr) });
      }
      return { container: 'Windows program (PE)', regions };
    }
  }
  return { container: '', regions: [{ where: 'file', offset: 0, size: b.length }] };
}

/** True when the bytes are GPU code (a standalone object) or a program carrying GPU code sections. */
export function isGpuCode(b: Uint8Array): boolean {
  const elf = readElf(b, namesOf());
  if (elf && (elf.machine === 190 || elf.machine === 224)) return true;
  if (b.length >= 16 && u32(b, 0) === FATBIN_MAGIC) return true;
  if (startsWithText(b, 0, BUNDLE_MAGIC) || startsWithText(b, 0, 'CCOB')) return true;
  const head = td.decode(b.subarray(0, 4096));
  return /^\s*\.version\s+\d+\.\d+/m.test(head) && /^\s*\.target\s+(sm|compute)_\d+/m.test(head);
}

/** Reads all GPU code in a file. zstd is passed in (Node's zlib in the agent, the main process in the app). */
export async function readGpuCode(b: Uint8Array, zstd?: ZstdDecompress): Promise<GpuReport> {
  const names = namesOf();
  const objects: GpuObject[] = [];
  const kernels = new Map<string, GpuKernel>();
  const notes: string[] = [];
  const regionsOut: GpuReport['regions'] = [];
  const add = (k: Omit<GpuKernel, 'builds'>, build: GpuKernelBuild) => {
    const key = k.vendor + ' ' + k.name;
    let e = kernels.get(key);
    if (!e) kernels.set(key, (e = { ...k, builds: [] }));
    else if (k.params.length && (!e.params.length || (k.params.some((p) => p.type) && !e.params.some((p) => p.type)))) e.params = k.params;
    e.builds.push(build);
  };
  const newObj = (o: Omit<GpuObject, 'id' | 'kernels' | 'decoded'>): GpuObject => { const x: GpuObject = { ...o, id: objects.length, kernels: 0, decoded: false }; objects.push(x); return x; };
  let all = 0, full = false;
  const tooMuch = (n: number) => (all += n) > ALL_MOST;
  const more = () => { if (objects.length < PARTS_MOST) return true; full = true; return false; };
  /** The size a part says it has, when it can be true. Asked before any memory is taken for it. */
  const allowed = (size: number) => { if (!Number.isSafeInteger(size) || size > PART_MOST) throw new Error(TOO_BIG); if (tooMuch(size)) throw new Error(TOO_MUCH); return size; };
  const unzstd = async (d: Uint8Array, size: number) => {
    if (!zstd) throw new Error('zstd decompression is not available here');
    const out = new Uint8Array(await zstd(d, size)); all += Math.max(0, out.length - size); return out;
  };
  const decodeObject = (obj: GpuObject, data: Uint8Array) => {
    try {
      if (obj.kind === 'cubin') readCubin(data, obj, names, add);
      else if (obj.kind === 'amdgpu') readAmdgpu(data, obj, names, add);
      else if (obj.kind === 'ptx') { const t = new TextDecoder().decode(data.subarray(0, data.indexOf(0) >= 0 ? data.indexOf(0) : data.length)); readPtx(t, obj, names, add); obj.text = t.length > 2_000_000 ? t.slice(0, 2_000_000) : t; }
      obj.decoded = obj.kind !== 'nvvm-ir' && obj.kind !== 'other';
    } catch (e) { obj.error = e instanceof Error ? e.message : String(e); }
  };

  // NVIDIA fat binary: header (magic, version, header size, body size), then entries.
  const fatbin = async (where: string, at: number, end: number) => {
    const hs = u16(b, at + 6), body = u64(b, at + 8);
    let e = at + hs; const stop = Math.min(at + hs + body, end);
    while (e + 64 <= stop && more()) {
      const kind = u16(b, e), ehs = u32(b, e + 4), size = u64(b, e + 8), csize = u32(b, e + 16), arch = u32(b, e + 28);
      const nameOff = u32(b, e + 32), nameLen = u32(b, e + 36), flags = u32(b, e + 40), unpacked = u64(b, e + 56);
      if (ehs < 64 || ehs > 4096 || e + ehs + size > stop + 8) { notes.push(`${where}: fat binary entry at byte ${e} is damaged; reading stopped there.`); break; }
      const payload = b.subarray(e + ehs, e + ehs + size);
      const compression = flags & 0x8000 ? 'zstd' : flags & 0x2000 ? 'lz4' : undefined;
      const ty = kind === 1 ? 'ptx' : kind === 2 ? 'cubin' : kind === 8 ? 'nvvm-ir' : 'other';
      const obj = newObj({
        vendor: 'nvidia', kind: ty, target: kind === 1 ? `compute_${arch}` : sm(arch), where, offset: e + ehs, size, compression, unpackedSize: compression ? unpacked : undefined,
        relocatable: where.startsWith('__nv_rel') || undefined, identifier: nameLen && nameOff ? names.cstr(b.subarray(e + nameOff, e + nameOff + nameLen), 0) : undefined,
      });
      try {
        const data = compression === 'lz4' ? lz4Block(payload.subarray(0, csize || payload.length), allowed(unpacked))
          : compression === 'zstd' ? await unzstd(payload.subarray(0, csize || payload.length), allowed(unpacked)) : payload;
        decodeObject(obj, data);
      } catch (err) { obj.error = err instanceof Error ? err.message : String(err); }
      e += ehs + size;
    }
    return Math.max(stop, at + 16); // a header that says 0 bytes must not be read again and again
  };

  // Clang offload bundle: magic, count, then (offset, size, triple) per entry; offsets from the bundle start.
  const bundle = async (where: string, d: Uint8Array, base: number) => {
    const n = u64(d, 24);
    let p = 32;
    for (let k = 0; k < n && p + 24 <= d.length && more(); k++) {
      const off = u64(d, p), size = u64(d, p + 8), tl = u64(d, p + 16);
      let triple: string;
      try { triple = names.take(d.subarray(p + 24, p + 24 + tl)); } catch (e) { notes.push(`${where}: offload bundle entry ${k + 1}: ${(e as Error).message}; reading stopped there.`); break; }
      p += 24 + tl;
      if (!size || triple.startsWith('host-')) continue;
      const data = d.subarray(off, off + size);
      const amd = /amdgcn/.test(triple), nv = /nvptx|cuda/.test(triple);
      const target = triple.replace(/^[a-z0-9]+-(amdgcn|nvptx64)-[a-z]+-[a-z]+--?/, '') || triple;
      const obj = newObj({ vendor: nv ? 'nvidia' : 'amd', kind: amd ? 'amdgpu' : nv ? (isElf(data) ? 'cubin' : 'ptx') : 'other', target, where: `${where} · ${triple}`, offset: base + off, size });
      if (tooMuch(data.length)) obj.error = TOO_MUCH; else decodeObject(obj, data); // many can name the same bytes
    }
  };
  const ccob = async (where: string, at: number, end: number): Promise<number> => {
    const version = u16(b, at + 4), method = u16(b, at + 6);
    let total: number | undefined, unc: number, hdr: number;
    if (version === 1) { unc = u32(b, at + 8); hdr = 24; }
    else if (version === 2) { total = u32(b, at + 8); unc = u32(b, at + 12); hdr = 24; }
    else if (version === 3) { total = u64(b, at + 8); unc = u64(b, at + 16); hdr = 32; }
    else { notes.push(`${where}: compressed bundle version ${version} is not known.`); return end; }
    const stop = total ? Math.min(at + total, end) : end;
    const comp = b.subarray(at + hdr, stop);
    regionsOut.push({ where, offset: at, size: stop - at, format: `compressed offload bundle v${version} (${method === 1 ? 'zstd' : 'zlib'}, ${unc.toLocaleString()} bytes unpacked)` });
    try {
      const d = method === 1 ? await unzstd(comp, allowed(unc)) : inflated(comp, allowed(unc));
      if (!startsWithText(d, 0, BUNDLE_MAGIC)) throw new Error('unpacked data is not an offload bundle');
      await bundle(where, d, at);
    } catch (err) {
      objects.push({ id: objects.length, vendor: 'amd', kind: 'other', target: '?', where, offset: at, size: stop - at, compression: method === 1 ? 'zstd' : 'zlib', unpackedSize: unc, decoded: false, kernels: 0, error: err instanceof Error ? err.message : String(err) });
    }
    return stop;
  };

  const { container, regions } = hostRegions(b, names);
  let label = container;
  for (const r of regions) {
    const end = r.offset + r.size;
    if (r.where === 'file') {
      const elf = readElf(b, names);
      if (elf?.machine === 190) { label = 'CUBIN (NVIDIA GPU program)'; decodeObject(newObj({ vendor: 'nvidia', kind: 'cubin', target: '?', where: 'file', offset: 0, size: b.length }), b); continue; }
      if (elf?.machine === 224) { label = 'AMDGPU code object'; decodeObject(newObj({ vendor: 'amd', kind: 'amdgpu', target: '?', where: 'file', offset: 0, size: b.length }), b); continue; }
      if (!u32(b, 0) || (u32(b, 0) !== FATBIN_MAGIC && !startsWithText(b, 0, BUNDLE_MAGIC) && !startsWithText(b, 0, 'CCOB'))) {
        label = 'PTX (NVIDIA GPU assembly text)'; decodeObject(newObj({ vendor: 'nvidia', kind: 'ptx', target: '?', where: 'file', offset: 0, size: b.length }), b); continue;
      }
    }
    let o = r.offset, fat = 0, bund = 0;
    while (o < end && more()) {
      if (o + 16 <= end && u32(b, o) === FATBIN_MAGIC) { fat++; o = Math.ceil(await fatbin(r.where, o, end) / 8) * 8; continue; }
      if (startsWithText(b, o, 'CCOB')) { bund++; o = await ccob(r.where, o, end); continue; }
      if (startsWithText(b, o, BUNDLE_MAGIC)) {
        bund++;
        const n = u64(b, o + 24); let p = o + 32, last = o + 32;
        for (let k = 0; k < n && p + 24 <= end; k++) { const off = u64(b, p), size = u64(b, p + 8), tl = u64(b, p + 16); last = Math.max(last, o + off + size); p += 24 + tl; }
        regionsOut.push({ where: r.where, offset: o, size: last - o, format: 'offload bundle' });
        await bundle(r.where, b.subarray(o, Math.min(last, end)), o); o = last; continue;
      }
      // padding between containers: jump to the next known magic
      const nf = (() => { for (let k = Math.floor(o / 8) * 8 + 8; k + 4 <= end; k += 8) if (u32(b, k) === FATBIN_MAGIC) return k; return end; })();
      const nc = indexOfText(b, 'CCOB', o + 1, end), nb = indexOfText(b, BUNDLE_MAGIC, o + 1, end);
      o = Math.min(nf, nc < 0 ? end : nc, nb < 0 ? end : nb);
    }
    if (fat) regionsOut.push({ where: r.where, offset: r.offset, size: r.size, format: `${fat} NVIDIA fat binar${fat === 1 ? 'y' : 'ies'}` });
    if (!label) label = fat ? 'NVIDIA fat binary' : bund ? 'Clang offload bundle' : 'GPU code';
  }

  // Relocatable copies (device-link input) repeat the final kernels; keep them only for targets with no final build.
  for (const k of kernels.values()) {
    const finals = new Set(k.builds.filter((x) => !objects[x.object].relocatable).map((x) => x.target));
    k.builds = k.builds.filter((x) => !objects[x.object].relocatable || !finals.has(x.target));
  }
  const ks = [...kernels.values()].sort((x, y) => x.demangled.localeCompare(y.demangled));
  const targets = [...new Set(objects.filter((o) => o.decoded && o.kind !== 'ptx').map((o) => o.target))];
  const failed = objects.filter((o) => o.error && !o.decoded);
  if (failed.length) notes.push(`${failed.length} code object${failed.length === 1 ? '' : 's'} could not be read: ${[...new Set(failed.map((o) => o.error))].join('; ')}.`);
  if (full) notes.push(`File Lens stopped after ${PARTS_MOST.toLocaleString('en-US')} code objects; this file says it has more.`);
  if (!objects.length) notes.push('No GPU code was found in this file.');
  notes.push('GPU machine code (SASS / AMDGPU ISA) is listed, not disassembled; nothing was run.');
  return { container: label || 'GPU code', vendors: [...new Set(objects.map((o) => o.vendor))], objects, kernels: ks, targets, regions: regionsOut, notes };
}
