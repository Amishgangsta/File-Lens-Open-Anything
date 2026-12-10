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
 * ELF internals that the program screen did not show yet:
 *  - Notes (PT_NOTE segments and SHT_NOTE sections): GNU build id, ABI tag, program properties (CET/IBT/SHSTK, BTI/PAC,
 *    x86 ISA level), gold version, FDO package metadata (which distribution package the file came from), dlopen
 *    metadata, SystemTap probes, Go build id, Android API level, Linux kernel notes, and core-dump notes
 *    (process name and arguments, mapped files).
 *  - Unwind tables: every CIE/FDE in .eh_frame (function start and end, personality routine, LSDA), checked against
 *    the sorted search table in .eh_frame_hdr, with function names from the symbol tables.
 * Pure: works on the file's bytes, both byte orders, 32- and 64-bit.
 */

export interface ElfNote { owner: string; type: number; typeName: string; where: string; offset: number; size: number; text: string; fields?: [string, string][] }
export interface UnwindFde { start: number; end: number; name?: string; lsda?: number; personality?: number; cie: number; offset: number; signalFrame?: boolean }
export interface UnwindReport {
  cies: { offset: number; version: number; augmentation: string; codeAlign: number; dataAlign: number; returnRegister: number; personality?: number; fdeEncoding: number }[];
  fdes: UnwindFde[];
  hdr?: { version: number; entries: number; matches: number; sorted: boolean; ehFramePtr?: number };
  covered: { functions: number; withUnwind: number; missing: string[] };
  notes: string[];
}
export interface ElfInternals { notes: ElfNote[]; unwind?: UnwindReport }

interface Sec { name: string; type: number; addr: number; offset: number; size: number; link: number; entsize: number }
interface Seg { type: number; offset: number; vaddr: number; filesz: number }

function parse(b: Uint8Array) {
  if (b.length < 52 || b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46) throw new Error('Not an ELF file');
  const is64 = b[4] === 2, le = b[5] !== 2;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u8 = (o: number) => b[o] ?? 0;
  const u16 = (o: number) => (o + 2 <= b.length ? dv.getUint16(o, le) : 0);
  const u32 = (o: number) => (o + 4 <= b.length ? dv.getUint32(o, le) : 0);
  const i32 = (o: number) => (o + 4 <= b.length ? dv.getInt32(o, le) : 0);
  const u64 = (o: number) => (o + 8 <= b.length ? Number(dv.getBigUint64(o, le)) : 0);
  const i64 = (o: number) => (o + 8 <= b.length ? Number(dv.getBigInt64(o, le)) : 0);
  const addr = (o: number) => (is64 ? u64(o) : u32(o));
  const type = u16(16);
  const phoff = addr(is64 ? 32 : 28), shoff = addr(is64 ? 40 : 32);
  const phentsize = u16(is64 ? 54 : 42), phnum = u16(is64 ? 56 : 44), shentsize = u16(is64 ? 58 : 46), shnum = u16(is64 ? 60 : 48), shstrndx = u16(is64 ? 62 : 50);
  const segs: Seg[] = [];
  for (let k = 0; k < phnum && phoff + (k + 1) * phentsize <= b.length; k++) {
    const o = phoff + k * phentsize;
    segs.push(is64 ? { type: u32(o), offset: u64(o + 8), vaddr: u64(o + 16), filesz: u64(o + 32) } : { type: u32(o), offset: u32(o + 4), vaddr: u32(o + 8), filesz: u32(o + 16) });
  }
  const raw: Omit<Sec, 'name'>[] = [], names: number[] = [];
  for (let k = 0; k < shnum && shoff && shoff + (k + 1) * shentsize <= b.length; k++) {
    const o = shoff + k * shentsize;
    names.push(u32(o));
    raw.push(is64
      ? { type: u32(o + 4), addr: u64(o + 16), offset: u64(o + 24), size: u64(o + 32), link: u32(o + 40), entsize: u64(o + 56) }
      : { type: u32(o + 4), addr: u32(o + 12), offset: u32(o + 16), size: u32(o + 20), link: u32(o + 24), entsize: u32(o + 36) });
  }
  const cstr = (o: number, max = 4096) => { let e = o; while (e < b.length && e - o < max && b[e]) e++; return new TextDecoder().decode(b.subarray(o, e)); };
  const strOff = raw[shstrndx]?.offset ?? 0;
  const secs: Sec[] = raw.map((s, k) => ({ ...s, name: strOff ? cstr(strOff + names[k], 256) : '' }));
  return { is64, le, type, machine: u16(18), u8, u16, u32, i32, u64, i64, addr, segs, secs, cstr };
}
type P = ReturnType<typeof parse>;

// ── notes ─────────────────────────────────────────────────────────────────

const X86_FEATURES: Record<number, string> = { 1: 'IBT (indirect branch tracking)', 2: 'SHSTK (shadow stack)', 4: 'LAM_U48', 8: 'LAM_U57' };
const AARCH64_FEATURES: Record<number, string> = { 1: 'BTI (branch target identification)', 2: 'PAC (pointer authentication)', 4: 'GCS (guarded control stack)' };
const SIGNALS: Record<number, string> = { 1: 'SIGHUP', 2: 'SIGINT', 3: 'SIGQUIT', 4: 'SIGILL', 5: 'SIGTRAP', 6: 'SIGABRT', 7: 'SIGBUS', 8: 'SIGFPE', 9: 'SIGKILL', 10: 'SIGUSR1', 11: 'SIGSEGV', 12: 'SIGUSR2', 13: 'SIGPIPE', 14: 'SIGALRM', 15: 'SIGTERM', 31: 'SIGSYS' };
const LINUX_CORE: Record<number, string> = { 0x200: 'x86 TLS registers', 0x201: 'x86 I/O permissions', 0x202: 'x86 extended state (AVX registers)', 0x203: 'x86 shadow stack', 0x400: 'ARM VFP registers', 0x401: 'ARM TLS register', 0x402: 'ARM hardware breakpoints', 0x403: 'ARM hardware watchpoints', 0x404: 'ARM system call number', 0x405: 'ARM SVE registers', 0x406: 'ARM pointer authentication mask', 0x409: 'ARM tagged-address control', 0x40b: 'ARM SME registers', 0x900: 'RISC-V CSRs' };
const ABI_OS: Record<number, string> = { 0: 'Linux', 1: 'GNU Hurd', 2: 'Solaris', 3: 'FreeBSD' };
const hex = (u: Uint8Array) => [...u].map((x) => x.toString(16).padStart(2, '0')).join('');
const bits = (v: number, names: Record<number, string>) => { const out: string[] = []; for (const [k, n] of Object.entries(names)) if (v & Number(k)) out.push(n); const rest = v & ~Object.keys(names).reduce((a, k) => a | Number(k), 0); if (rest) out.push(`0x${rest.toString(16)}`); return out.join(', ') || 'none'; };

function decodeNote(p: P, owner: string, type: number, d: Uint8Array, isCore: boolean): { typeName: string; text: string; fields?: [string, string][] } {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const r32 = (o: number) => (o + 4 <= d.length ? dv.getUint32(o, p.le) : 0);
  const word = (o: number) => (p.is64 ? (o + 8 <= d.length ? Number(dv.getBigUint64(o, p.le)) : 0) : r32(o));
  const ws = p.is64 ? 8 : 4;
  const str = (o: number, n: number) => { const s = d.subarray(o, o + n); const z = s.indexOf(0); return new TextDecoder().decode(z >= 0 ? s.subarray(0, z) : s); };
  if (owner === 'GNU') {
    if (type === 1) { const os = r32(0); return { typeName: 'ABI tag', text: `${ABI_OS[os] ?? `OS ${os}`} ${r32(4)}.${r32(8)}.${r32(12)} or newer` }; }
    if (type === 2) return { typeName: 'hardware capabilities', text: hex(d) };
    if (type === 3) return { typeName: 'build id', text: hex(d) };
    if (type === 4) return { typeName: 'gold linker version', text: str(0, d.length) };
    if (type === 5) {
      const out: string[] = []; const fields: [string, string][] = [];
      for (let o = 0; o + 8 <= d.length;) {
        const pt = r32(o), sz = r32(o + 4), v = r32(o + 8);
        let label = `property 0x${pt.toString(16)}`, val = hex(d.subarray(o + 8, o + 8 + sz));
        if (pt === 0xc0000002 && (p.machine === 62 || p.machine === 3)) { label = 'x86 features'; val = bits(v, X86_FEATURES); }
        else if (pt === 0xc0000000 && p.machine === 183) { label = 'AArch64 features'; val = bits(v, AARCH64_FEATURES); }
        else if (pt === 0xc0008002) { label = 'x86 ISA level needed'; val = bits(v, { 1: 'baseline', 2: 'v2', 4: 'v3', 8: 'v4' }); }
        else if (pt === 0xc0010001) { label = 'x86 features used'; val = `0x${v.toString(16)}`; }
        else if (pt === 0xc0008001) { label = 'x86 ISA levels used'; val = bits(v, { 1: 'baseline', 2: 'v2', 4: 'v3', 8: 'v4' }); }
        else if (pt === 1) { label = 'stack size'; val = String(word(o + 8)); }
        else if (pt === 2) { label = 'no copy-on-protected'; val = 'yes'; }
        fields.push([label, val]); out.push(`${label}: ${val}`);
        o += 8 + Math.ceil(sz / ws) * ws;
      }
      return { typeName: 'program properties', text: out.join('; '), fields };
    }
  }
  if (owner === 'FDO' && type === 0xcafe1a7e) {
    const json = str(0, d.length);
    try { const j = JSON.parse(json) as Record<string, unknown>; return { typeName: 'package metadata', text: json, fields: Object.entries(j).map(([k, v]) => [k, String(v)]) }; }
    catch { return { typeName: 'package metadata', text: json }; }
  }
  if (owner === 'FDO' && type === 0x407c0c0a) return { typeName: 'dlopen metadata (libraries loaded at run time)', text: str(0, d.length) };
  if (owner === 'stapsdt' && type === 3) {
    const pc = word(0), o = 3 * ws;
    const provider = str(o, 256), name = str(o + provider.length + 1, 256), args = str(o + provider.length + name.length + 2, 1024);
    return { typeName: 'SystemTap probe', text: `${provider}:${name} at 0x${pc.toString(16)}${args ? ` (${args})` : ''}`, fields: [['provider', provider], ['name', name], ['address', '0x' + pc.toString(16)], ['arguments', args]] };
  }
  if (owner === 'Go' && type === 4) return { typeName: 'Go build id', text: str(0, d.length) };
  if (owner === 'Android' && type === 1) return { typeName: 'Android API level', text: String(r32(0)) };
  if (owner === 'Android' && type === 4) return { typeName: 'Android memtag (MTE) level', text: String(r32(0)) };
  if (owner === 'Linux' || owner === 'Xen') {
    const nm: Record<number, string> = { 0x100: 'kernel version (Linux)', 0x101: 'Linux kernel note', 6: 'Linux version' };
    return { typeName: nm[type] ?? `kernel note ${type}`, text: d.length <= 64 && d.every((x) => x === 0 || (x >= 32 && x < 127)) ? str(0, d.length) : hex(d.subarray(0, 64)) };
  }
  if ((owner === 'CORE' || owner === 'LINUX') && isCore) {
    if (type === 1) return { typeName: 'process status (registers)', text: `${d.length} bytes` };
    if (type === 2) return { typeName: 'floating-point registers', text: `${d.length} bytes` };
    if (type === 3) {
      // prpsinfo: state, sname, zomb, nice, flag (+pad), uid, gid, pid, ppid, pgrp, sid, fname[16], psargs[80]
      const base = p.is64 ? 40 : 28;
      const fname = str(base, 16), args = str(base + 16, 80);
      return { typeName: 'process info', text: `${fname}: ${args}`, fields: [['program', fname], ['command line', args], ['pid', String(r32(p.is64 ? 24 : 12))]] };
    }
    if (type === 6) return { typeName: 'auxiliary vector', text: `${d.length / (2 * ws)} entries` };
    if (type === 0x46494c45) {
      const n = word(0), page = word(ws);
      let o = 2 * ws + n * 3 * ws; const files: string[] = [];
      for (let k = 0; k < n && o < d.length; k++) { const f = str(o, 4096); files.push(`0x${word(2 * ws + k * 3 * ws).toString(16)}-0x${word(2 * ws + k * 3 * ws + ws).toString(16)} ${f}`); o += f.length + 1; }
      return { typeName: 'mapped files', text: `${n} mappings (page size ${page})`, fields: files.map((f, k) => [String(k), f]) };
    }
    if (type === 0x53494749) { const n = dv.getInt32(0, p.le); return { typeName: 'signal info', text: `signal ${n}${SIGNALS[n] ? ` (${SIGNALS[n]})` : ''}` }; }
  }
  if (owner === 'LINUX' && isCore && LINUX_CORE[type]) return { typeName: LINUX_CORE[type], text: `${d.length} bytes` };
  if (owner === 'GDB' && type === 0xff000000) {
    const xml = str(0, d.length); const arch = /<architecture>([^<]+)</.exec(xml)?.[1]; const os = /<osabi>([^<]+)</.exec(xml)?.[1];
    return { typeName: 'GDB target description', text: `${arch ?? '?'}${os ? `, ${os}` : ''} (${(xml.match(/<reg /g) ?? []).length} registers)` };
  }
  const printable = d.length > 0 && d.length <= 512 && d.every((x) => x === 0 || x === 10 || (x >= 32 && x < 127));
  return { typeName: `type 0x${type.toString(16)}`, text: printable ? str(0, d.length) : hex(d.subarray(0, 64)) + (d.length > 64 ? '…' : '') };
}

function readNotes(p: P, b: Uint8Array): ElfNote[] {
  const out: ElfNote[] = [], seen = new Set<number>();
  const isCore = p.type === 4;
  const walk = (start: number, size: number, where: string) => {
    const end = Math.min(start + size, b.length);
    for (let o = start; o + 12 <= end;) {
      const nsz = p.u32(o), dsz = p.u32(o + 4), type = p.u32(o + 8);
      if (nsz > 4096 || dsz > end - o) break;
      const owner = p.cstr(o + 12, nsz).replace(/\0+$/, '');
      const align = where.includes('note.gnu.property') || (p.is64 && (p.segs.find((s) => s.type === 4 && s.offset === start) as unknown as { align?: number })?.align === 8) ? 8 : 4;
      const d0 = o + 12 + Math.ceil(nsz / 4) * 4;
      const d = b.subarray(d0, d0 + dsz);
      if (!seen.has(o)) { seen.add(o); out.push({ owner, type, where, offset: o, size: dsz, ...decodeNote(p, owner, type, d, isCore) }); }
      o = d0 + Math.ceil(dsz / (owner === 'GNU' && type === 5 ? (p.is64 ? 8 : 4) : align)) * (owner === 'GNU' && type === 5 ? (p.is64 ? 8 : 4) : align);
    }
  };
  for (const s of p.secs) if (s.type === 7) walk(s.offset, s.size, s.name || 'note section');
  for (const g of p.segs) if (g.type === 4) walk(g.offset, g.filesz, 'PT_NOTE segment');
  return out.sort((a, x) => a.offset - x.offset);
}

// ── unwind tables ─────────────────────────────────────────────────────────

function readUnwind(p: P, b: Uint8Array): UnwindReport | undefined {
  const eh = p.secs.find((s) => s.name === '.eh_frame' && s.type !== 8);
  const hdrSec = p.secs.find((s) => s.name === '.eh_frame_hdr');
  if (!eh) return undefined;
  const notes: string[] = [];
  const fileToAddr = (o: number) => eh.addr + (o - eh.offset);
  const uleb = (o: number): [number, number] => { let v = 0, sh = 0, i = o; for (;;) { const x = b[i++]; v += (x & 0x7f) * 2 ** sh; sh += 7; if (!(x & 0x80) || i - o > 10) break; } return [v, i - o]; };
  const sleb = (o: number): [number, number] => { let v = 0, sh = 0, i = o, x = 0; for (;;) { x = b[i++]; v += (x & 0x7f) * 2 ** sh; sh += 7; if (!(x & 0x80) || i - o > 10) break; } if (x & 0x40) v -= 2 ** sh; return [v, i - o]; };
  /** Reads an encoded pointer at file offset o; returns [value, bytes]. base for datarel is .eh_frame_hdr's address. */
  const ptr = (o: number, enc: number, dataBase = 0, noRel = false): [number, number] => {
    if (enc === 0xff) return [0, 0];
    let v: number, n: number;
    switch (enc & 0x0f) {
      case 0x00: v = p.addr(o); n = p.is64 ? 8 : 4; break;
      case 0x01: [v, n] = uleb(o); break;
      case 0x02: v = p.u16(o); n = 2; break;
      case 0x03: v = p.u32(o); n = 4; break;
      case 0x04: v = p.u64(o); n = 8; break;
      case 0x09: [v, n] = sleb(o); break;
      case 0x0a: v = (p.u16(o) << 16) >> 16; n = 2; break;
      case 0x0b: v = p.i32(o); n = 4; break;
      case 0x0c: v = p.i64(o); n = 8; break;
      default: throw new Error(`pointer encoding 0x${enc.toString(16)} not known`);
    }
    if (!noRel) { const app = enc & 0x70; if (app === 0x10) v += fileToAddr(o); else if (app === 0x30) v += dataBase; }
    return [v, n];
  };
  const cies = new Map<number, UnwindReport['cies'][number] & { lsdaEnc: number; z: boolean; signal: boolean }>();
  const fdes: UnwindFde[] = [];
  const end = Math.min(eh.offset + eh.size, b.length);
  const readCie = (o: number) => {
    if (cies.has(o)) return cies.get(o)!;
    let len = p.u32(o), q = o + 4;
    if (len === 0xffffffff) { len = p.u64(q); q += 8; }
    q += 4; // CIE id
    const version = b[q++];
    const aug = p.cstr(q, 32); q += aug.length + 1;
    if (aug.includes('eh')) q += p.is64 ? 8 : 4;
    const [ca, n1] = uleb(q); q += n1;
    const [da, n2] = sleb(q); q += n2;
    let ra: number; if (version === 1) ra = b[q++]; else { const [r, n3] = uleb(q); ra = r; q += n3; }
    let fdeEncoding = 0, lsdaEnc = 0xff, personality: number | undefined, signal = false;
    if (aug.startsWith('z')) {
      const [, n4] = uleb(q); q += n4;
      for (const c of aug.slice(1)) {
        if (c === 'R') fdeEncoding = b[q++];
        else if (c === 'L') lsdaEnc = b[q++];
        else if (c === 'P') { const enc = b[q++]; const [v, n] = ptr(q, enc & 0x7f); personality = v; q += n; }
        else if (c === 'S') signal = true;
      }
    }
    const cie = { offset: o, version, augmentation: aug, codeAlign: ca, dataAlign: da, returnRegister: ra, personality, fdeEncoding, lsdaEnc, z: aug.startsWith('z'), signal };
    cies.set(o, cie);
    return cie;
  };
  try {
    for (let o = eh.offset; o + 4 <= end;) {
      let len = p.u32(o), q = o + 4;
      if (len === 0) break;
      if (len === 0xffffffff) { len = p.u64(q); q += 8; }
      const next = q + len;
      const id = p.u32(q);
      if (id === 0) readCie(o);
      else {
        const cie = readCie(q - id);
        let r = q + 4;
        const [start, n1] = ptr(r, cie.fdeEncoding); r += n1;
        const [range, n2] = ptr(r, cie.fdeEncoding & 0x0f, 0, true); r += n2;
        let lsda: number | undefined;
        if (cie.z) { const [, n3] = uleb(r); r += n3; if (cie.lsdaEnc !== 0xff) { const [v] = ptr(r, cie.lsdaEnc & 0x7f); if (v) lsda = v; } }
        fdes.push({ start, end: start + range, cie: cie.offset, offset: o, lsda, personality: cie.personality, signalFrame: cie.signal || undefined });
      }
      o = next;
    }
  } catch (e) { notes.push(`.eh_frame reading stopped: ${e instanceof Error ? e.message : String(e)}`); }

  // .eh_frame_hdr: version, eh_frame_ptr encoding, count encoding, table encoding, eh_frame_ptr, count, table
  let hdr: UnwindReport['hdr'];
  if (hdrSec && hdrSec.type !== 8) {
    const h = hdrSec.offset, version = b[h], pe = b[h + 1], ce = b[h + 2], te = b[h + 3];
    const hAddr = (o: number) => hdrSec.addr + (o - hdrSec.offset);
    const hptr = (o: number, enc: number): [number, number] => { const [v, n] = ptr(o, enc & 0x0f ? enc : enc, 0, true); const app = enc & 0x70; return [app === 0x10 ? v + hAddr(o) : app === 0x30 ? v + hdrSec.addr : v, n]; };
    let q = h + 4;
    const [ehPtr, n1] = hptr(q, pe); q += n1;
    const [count, n2] = hptr(q, ce); q += n2;
    const starts = new Set(fdes.map((f) => f.start));
    let matches = 0, sorted = true, prev = -Infinity;
    if (te !== 0xff) for (let k = 0; k < count; k++) {
      const [loc, a] = hptr(q, te); q += a;
      const [, c] = hptr(q, te); q += c;
      if (starts.has(loc)) matches++;
      if (loc < prev) sorted = false; prev = loc;
    }
    hdr = { version, entries: count, matches, sorted, ehFramePtr: ehPtr };
    if (ehPtr !== eh.addr) notes.push(`.eh_frame_hdr points at 0x${ehPtr.toString(16)}, but .eh_frame is at 0x${eh.addr.toString(16)}`);
  }

  // function names and coverage from the symbol tables
  const funcs: { name: string; value: number; size: number }[] = [];
  for (const st of p.secs.filter((s) => s.type === 2 || s.type === 11)) {
    const strs = p.secs[st.link]; const es = p.is64 ? 24 : 16;
    for (let o = st.offset + es; o + es <= st.offset + st.size; o += es) {
      const name = strs ? p.cstr(strs.offset + p.u32(o), 512) : '';
      const info = p.is64 ? b[o + 4] : b[o + 12], shndx = p.is64 ? p.u16(o + 6) : p.u16(o + 14);
      const value = p.is64 ? p.u64(o + 8) : p.u32(o + 4), size = p.is64 ? p.u64(o + 16) : p.u32(o + 8);
      if ((info & 15) === 2 && shndx !== 0 && name) funcs.push({ name, value, size });
    }
  }
  const byAddr = new Map<number, string>();
  for (const f of funcs) if (!byAddr.has(f.value)) byAddr.set(f.value, f.name);
  for (const f of fdes) f.name = byAddr.get(f.start);
  const uniq = new Map(funcs.filter((f) => f.size > 0).map((f) => [f.value, f]));
  const fdeStarts = fdes.map((f) => [f.start, f.end] as const).sort((x, y) => x[0] - y[0]);
  const inFde = (a: number) => { let lo = 0, hi = fdeStarts.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (fdeStarts[m][0] <= a) { if (a < fdeStarts[m][1]) return true; lo = m + 1; } else hi = m - 1; } return false; };
  const missing = [...uniq.values()].filter((f) => !inFde(f.value)).map((f) => f.name);
  return {
    cies: [...cies.values()].map((c) => ({ offset: c.offset, version: c.version, augmentation: c.augmentation, codeAlign: c.codeAlign, dataAlign: c.dataAlign, returnRegister: c.returnRegister, personality: c.personality, fdeEncoding: c.fdeEncoding })), fdes: fdes.sort((x, y) => x.start - y.start), hdr,
    covered: { functions: uniq.size, withUnwind: uniq.size - missing.length, missing: missing.slice(0, 200) }, notes,
  };
}

export function readElfInternals(b: Uint8Array): ElfInternals {
  const p = parse(b);
  let unwind: UnwindReport | undefined;
  try { unwind = readUnwind(p, b); } catch (e) { unwind = { cies: [], fdes: [], covered: { functions: 0, withUnwind: 0, missing: [] }, notes: [`Unwind tables could not be read: ${e instanceof Error ? e.message : String(e)}`] }; }
  if (unwind && p.type === 1) unwind.notes.push('This is an object file (not linked yet): function addresses are before relocation, so they start at 0 in each section.');
  return { notes: readNotes(p, b), unwind };
}
