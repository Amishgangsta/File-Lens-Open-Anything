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
 * Linux crash dumps (ELF core files): why the program stopped (signal, its reason code and the faulting address),
 * the process (name, command line, ids), every thread's registers, the memory that was saved, the files that were
 * mapped, and each thread's call chain. The call chain is worked out by File Lens's own DWARF call-frame unwinder
 * (.eh_frame via .eh_frame_hdr, with DWARF expressions), read from the memory saved in the dump or, when the dump
 * left code out, from the program and library files on disk; without unwind tables it follows the frame-pointer
 * chain. Function names come from each module's symbol tables. Pure: file access is a callback.
 * x86-64 and ARM64 are unwound; x86 (32-bit) and ARM (32-bit) registers are decoded.
 */

export type Arch = 'x86-64' | 'ARM64' | 'x86' | 'ARM' | string;
export interface CoreFrame { pc: number; sp: number; module?: string; moduleOffset?: number; symbol?: string; how: 'registers' | 'unwind tables' | 'frame pointer' | 'link register' }
export interface CoreThread { tid: number; signal: number; siginfo?: CoreDump['signal']; registers: [string, bigint][]; pc: number; sp: number; frames: CoreFrame[]; stopReason?: string }
export interface CoreMapping { start: number; end: number; fileOffset: number; path: string }
export interface CoreSegment { start: number; size: number; saved: number; flags: string }
export interface CoreDump {
  arch: Arch; bits: 32 | 64;
  process: { name?: string; args?: string; pid?: number; ppid?: number; uid?: number; gid?: number; state?: string };
  signal: { number: number; name?: string; code?: number; reason?: string; address?: number; senderPid?: number; senderUid?: number };
  threads: CoreThread[]; segments: CoreSegment[]; mappings: CoreMapping[]; modules: { path: string; start: number; buildId?: string; symbolsFrom?: string; unwindTables: boolean }[]; auxv: [string, string][]; executable?: string;
  /** Summary sentence, e.g. "crashme was stopped by SIGSEGV (address not mapped) at 0x10, in level4+0x15". */
  summary: string; notes: string[];
}

export const SIGNAL_NAMES: Record<number, string> = { 1: 'SIGHUP', 2: 'SIGINT', 3: 'SIGQUIT', 4: 'SIGILL', 5: 'SIGTRAP', 6: 'SIGABRT', 7: 'SIGBUS', 8: 'SIGFPE', 9: 'SIGKILL', 10: 'SIGUSR1', 11: 'SIGSEGV', 12: 'SIGUSR2', 13: 'SIGPIPE', 14: 'SIGALRM', 15: 'SIGTERM', 16: 'SIGSTKFLT', 17: 'SIGCHLD', 18: 'SIGCONT', 19: 'SIGSTOP', 20: 'SIGTSTP', 21: 'SIGTTIN', 22: 'SIGTTOU', 23: 'SIGURG', 24: 'SIGXCPU', 25: 'SIGXFSZ', 26: 'SIGVTALRM', 27: 'SIGPROF', 28: 'SIGWINCH', 29: 'SIGIO', 30: 'SIGPWR', 31: 'SIGSYS' };
const SIGNAL_PLAIN: Record<number, string> = { 4: 'illegal instruction', 5: 'breakpoint or trap', 6: 'the program aborted itself', 7: 'bad memory access (bus error)', 8: 'arithmetic error', 9: 'killed', 11: 'bad memory access (segmentation fault)', 13: 'wrote to a closed pipe', 15: 'asked to stop', 31: 'forbidden system call' };
const CODES: Record<number, Record<number, string>> = {
  11: { 1: 'address not mapped', 2: 'no permission for this access', 3: 'bounds check failed', 4: 'protection key', 9: 'memory tag check failed' },
  7: { 1: 'misaligned address', 2: 'address does not exist', 3: 'hardware error', 4: 'machine check (action required)', 5: 'machine check (action optional)' },
  4: { 1: 'illegal opcode', 2: 'illegal operand', 3: 'illegal addressing mode', 4: 'illegal trap', 5: 'privileged opcode', 6: 'privileged register', 7: 'coprocessor error', 8: 'internal stack error' },
  8: { 1: 'integer divide by zero', 2: 'integer overflow', 3: 'floating-point divide by zero', 4: 'floating-point overflow', 5: 'floating-point underflow', 6: 'floating-point inexact result', 7: 'floating-point invalid operation', 8: 'subscript out of range' },
  5: { 1: 'breakpoint', 2: 'trace trap', 3: 'branch trap', 4: 'hardware breakpoint/watchpoint', 5: 'stopped at a system call by a debugger', 133: 'stopped at a system call by a debugger' },
};
const GENERIC_CODES: Record<number, string> = { 0: 'sent by a process (kill)', 128: 'sent by the kernel', [-1]: 'sent by sigqueue', [-2]: 'timer expired', [-3]: 'message queue', [-4]: 'asynchronous I/O', [-5]: 'queued SIGIO', [-6]: 'sent by tkill/tgkill (e.g. abort or raise)' };
const FAULT_SIGNALS = new Set([4, 5, 7, 8, 11]);

const REGS: Record<string, string[]> = {
  'x86-64': ['r15', 'r14', 'r13', 'r12', 'rbp', 'rbx', 'r11', 'r10', 'r9', 'r8', 'rax', 'rcx', 'rdx', 'rsi', 'rdi', 'orig_rax', 'rip', 'cs', 'eflags', 'rsp', 'ss', 'fs_base', 'gs_base', 'ds', 'es', 'fs', 'gs'],
  ARM64: [...Array.from({ length: 31 }, (_, i) => `x${i}`), 'sp', 'pc', 'pstate'],
  x86: ['ebx', 'ecx', 'edx', 'esi', 'edi', 'ebp', 'eax', 'ds', 'es', 'fs', 'gs', 'orig_eax', 'eip', 'cs', 'eflags', 'esp', 'ss'],
  ARM: [...Array.from({ length: 13 }, (_, i) => `r${i}`), 'sp', 'lr', 'pc', 'cpsr', 'orig_r0'],
};
/** DWARF register numbers → names, for the unwinder. */
const DWARF: Record<string, string[]> = {
  'x86-64': ['rax', 'rdx', 'rcx', 'rbx', 'rsi', 'rdi', 'rbp', 'rsp', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15', 'rip'],
  ARM64: [...Array.from({ length: 31 }, (_, i) => `x${i}`), 'sp'],
};
const AT: Record<number, string> = { 3: 'AT_PHDR', 4: 'AT_PHENT', 5: 'AT_PHNUM', 6: 'AT_PAGESZ', 7: 'AT_BASE (interpreter)', 9: 'AT_ENTRY (entry point)', 11: 'AT_UID', 12: 'AT_EUID', 13: 'AT_GID', 14: 'AT_EGID', 15: 'AT_PLATFORM', 16: 'AT_HWCAP', 17: 'AT_CLKTCK', 23: 'AT_SECURE', 24: 'AT_BASE_PLATFORM', 25: 'AT_RANDOM', 26: 'AT_HWCAP2', 31: 'AT_EXECFN (program path)', 33: 'AT_SYSINFO_EHDR (vDSO)', 51: 'AT_MINSIGSTKSZ' };

// ── a small ELF view (for the core and for modules) ──────────────────────

interface Phdr { type: number; flags: number; offset: number; vaddr: number; filesz: number; memsz: number; align: number }
interface Shdr { name: string; type: number; addr: number; offset: number; size: number; link: number; entsize: number }
class Elf {
  dv: DataView; le: boolean; is64: boolean; machine: number; type: number; ph: Phdr[] = []; sh: Shdr[] = [];
  constructor(public b: Uint8Array) {
    if (b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46) throw new Error('Not an ELF file.');
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); this.is64 = b[4] === 2; this.le = b[5] === 1;
    this.type = this.u16(16); this.machine = this.u16(18);
    const phoff = this.word(this.is64 ? 32 : 28), phent = this.u16(this.is64 ? 54 : 42), phnum = this.u16(this.is64 ? 56 : 44);
    for (let i = 0; i < phnum; i++) {
      const o = phoff + i * phent; if (o + phent > b.length) break;
      this.ph.push(this.is64
        ? { type: this.u32(o), flags: this.u32(o + 4), offset: this.word(o + 8), vaddr: this.word(o + 16), filesz: this.word(o + 32), memsz: this.word(o + 40), align: this.word(o + 48) }
        : { type: this.u32(o), offset: this.u32(o + 4), vaddr: this.u32(o + 8), filesz: this.u32(o + 16), memsz: this.u32(o + 20), flags: this.u32(o + 24), align: this.u32(o + 28) });
    }
    try {
      const shoff = this.word(this.is64 ? 40 : 32), shent = this.u16(this.is64 ? 58 : 46), shnum = this.u16(this.is64 ? 60 : 48), shstr = this.u16(this.is64 ? 62 : 50);
      if (shoff && shoff + shnum * shent <= b.length) {
        const raw = Array.from({ length: shnum }, (_, i) => { const o = shoff + i * shent; return this.is64 ? { n: this.u32(o), type: this.u32(o + 4), addr: this.word(o + 16), offset: this.word(o + 24), size: this.word(o + 32), link: this.u32(o + 40), entsize: this.word(o + 56) } : { n: this.u32(o), type: this.u32(o + 4), addr: this.u32(o + 12), offset: this.u32(o + 16), size: this.u32(o + 20), link: this.u32(o + 24), entsize: this.u32(o + 36) }; });
        const st = raw[shstr];
        this.sh = raw.map((s) => ({ name: st ? this.cstr(st.offset + s.n) : '', type: s.type, addr: s.addr, offset: s.offset, size: s.size, link: s.link, entsize: s.entsize }));
      }
    } catch { this.sh = []; }
  }
  u16(o: number) { return this.dv.getUint16(o, this.le); }
  u32(o: number) { return this.dv.getUint32(o, this.le); }
  word(o: number) { return this.is64 ? Number(this.dv.getBigUint64(o, this.le)) : this.dv.getUint32(o, this.le); }
  cstr(o: number, max = 4096) { let e = o; while (e < this.b.length && e - o < max && this.b[e]) e++; return new TextDecoder().decode(this.b.subarray(o, e)); }
}
const archOf = (m: number): Arch => ({ 62: 'x86-64', 183: 'ARM64', 3: 'x86', 40: 'ARM' } as Record<number, string>)[m] ?? `machine ${m}`;

// ── modules: unwind tables and symbols of the program and its libraries ──

type Mem = (addr: number, len: number) => Uint8Array | undefined;
interface Fde { pcBegin: number; pcEnd: number; cie: Cie; instr: Uint8Array }
interface Cie { codeAlign: number; dataAlign: number; ra: number; instr: Uint8Array; enc: number; signal: boolean }
interface Module { path: string; start: number; end: number; bias: number; ehHdr?: number; ehHdrLen?: number; buildId?: string; symbolsFrom?: string; syms?: { addr: number; size: number; name: string }[]; file?: Elf }

const uleb = (b: Uint8Array, o: number): [number, number] => { let v = 0, sh = 0, i = o; for (;;) { const x = b[i++] ?? 0; v += (x & 0x7f) * 2 ** sh; sh += 7; if (!(x & 0x80) || i - o > 10) break; } return [v, i - o]; };
const sleb = (b: Uint8Array, o: number): [number, number] => { let v = 0, sh = 0, i = o, x = 0; for (;;) { x = b[i++] ?? 0; v += (x & 0x7f) * 2 ** sh; sh += 7; if (!(x & 0x80) || i - o > 10) break; } if (x & 0x40) v -= 2 ** sh; return [v, i - o]; };

/** Reads an encoded pointer from `b` at `o`, where `b[0]` lives at address `at`. */
function readPtr(b: Uint8Array, o: number, enc: number, at: number, dataBase: number, is64: boolean, le: boolean): [number, number] {
  if (enc === 0xff) return [0, 0];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let v: number, n: number;
  switch (enc & 0x0f) {
    case 0x00: v = is64 ? Number(dv.getBigUint64(o, le)) : dv.getUint32(o, le); n = is64 ? 8 : 4; break;
    case 0x01: [v, n] = uleb(b, o); break;
    case 0x02: v = dv.getUint16(o, le); n = 2; break;
    case 0x03: v = dv.getUint32(o, le); n = 4; break;
    case 0x04: v = Number(dv.getBigUint64(o, le)); n = 8; break;
    case 0x09: [v, n] = sleb(b, o); break;
    case 0x0a: v = dv.getInt16(o, le); n = 2; break;
    case 0x0b: v = dv.getInt32(o, le); n = 4; break;
    case 0x0c: v = Number(dv.getBigInt64(o, le)); n = 8; break;
    default: throw new Error(`pointer encoding 0x${enc.toString(16)}`);
  }
  switch (enc & 0x70) { case 0x10: v += at + o; break; case 0x30: v += dataBase; break; }
  return [v, n];
}

/** Parses the CIE + FDE at address `fdeAddr` (read through `mem`). */
function readFde(mem: Mem, fdeAddr: number, is64: boolean, le: boolean, dataBase: number): Fde | undefined {
  const hdr = mem(fdeAddr, 12); if (!hdr) return undefined;
  const dv = new DataView(hdr.buffer, hdr.byteOffset, hdr.byteLength);
  const len = dv.getUint32(0, le); if (len === 0 || len === 0xffffffff) return undefined;
  const fb = mem(fdeAddr, 4 + len); if (!fb) return undefined;
  const ciePtr = new DataView(fb.buffer, fb.byteOffset).getUint32(4, le);
  const cieAddr = fdeAddr + 4 - ciePtr;
  const ch = mem(cieAddr, 4); if (!ch) return undefined;
  const clen = new DataView(ch.buffer, ch.byteOffset).getUint32(0, le);
  const cb = mem(cieAddr, 4 + clen); if (!cb) return undefined;
  let o = 9; let aug = ''; while (cb[o]) aug += String.fromCharCode(cb[o++]); o++;
  if (aug.includes('eh')) o += is64 ? 8 : 4;
  const [codeAlign, n1] = uleb(cb, o); o += n1; const [dataAlign, n2] = sleb(cb, o); o += n2;
  let ra: number; if (cb[8] === 1) { ra = cb[o]; o++; } else { const [r, n] = uleb(cb, o); ra = r; o += n; }
  let enc = 0, signal = false;
  if (aug.startsWith('z')) {
    const [alen, n] = uleb(cb, o); o += n; const augEnd = o + alen; let p = o;
    for (const c of aug.slice(1)) {
      if (c === 'R') enc = cb[p++];
      else if (c === 'L') p++;
      else if (c === 'P') { const pe = cb[p++]; const [, pn] = readPtr(cb, p, pe & 0x7f, cieAddr, dataBase, is64, le); p += pn; }
      else if (c === 'S') signal = true;
    }
    o = augEnd;
  }
  const cie: Cie = { codeAlign, dataAlign, ra, instr: cb.subarray(o, 4 + clen), enc, signal };
  let q = 8;
  const [pcBegin, pn] = readPtr(fb, q, enc, fdeAddr, dataBase, is64, le); q += pn;
  const [range, rn] = readPtr(fb, q, enc & 0x0f, fdeAddr, dataBase, is64, le); q += rn;
  if (aug.startsWith('z')) { const [alen, n] = uleb(fb, q); q += n + alen; }
  return { pcBegin, pcEnd: pcBegin + range, cie, instr: fb.subarray(q, 4 + len) };
}

/** Finds the FDE covering `pc` with the module's .eh_frame_hdr binary-search table. */
function findFde(mem: Mem, m: Module, pc: number, is64: boolean, le: boolean): Fde | undefined {
  if (m.ehHdr === undefined) return undefined;
  const h = mem(m.ehHdr, 16); if (!h || h[0] !== 1) return undefined;
  const eptrEnc = h[1], countEnc = h[2], tableEnc = h[3];
  let o = 4;
  const hb = mem(m.ehHdr, 64)!;
  const [, n1] = readPtr(hb, o, eptrEnc, m.ehHdr, m.ehHdr, is64, le); o += n1;
  const [count, n2] = readPtr(hb, o, countEnc, m.ehHdr, m.ehHdr, is64, le); o += n2;
  if (tableEnc !== 0x3b || !count) return undefined; // datarel sdata4: the form every toolchain writes
  const tableAddr = m.ehHdr + o;
  const t = mem(tableAddr, count * 8); if (!t) return undefined;
  const tv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  let lo = 0, hi = count - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; const start = m.ehHdr + tv.getInt32(mid * 8, le); if (start <= pc) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  if (found < 0) return undefined;
  const fde = readFde(mem, m.ehHdr + tv.getInt32(found * 8 + 4, le), is64, le, m.ehHdr);
  return fde && pc >= fde.pcBegin && pc < fde.pcEnd ? fde : undefined;
}

type Rule = { k: 'undef' } | { k: 'same' } | { k: 'off'; n: number } | { k: 'valoff'; n: number } | { k: 'reg'; r: number } | { k: 'expr'; e: Uint8Array } | { k: 'valexpr'; e: Uint8Array };
interface Row { cfaReg: number; cfaOff: number; cfaExpr?: Uint8Array; rules: Map<number, Rule> }

function runCfi(instr: Uint8Array, cie: Cie, start: number, target: number, row: Row, init: Row | undefined, is64: boolean, le: boolean): Row {
  let loc = start; const stack: Row[] = [];
  const copy = (r: Row): Row => ({ cfaReg: r.cfaReg, cfaOff: r.cfaOff, cfaExpr: r.cfaExpr, rules: new Map(r.rules) });
  for (let o = 0; o < instr.length;) {
    const op = instr[o++]; const hi = op & 0xc0, low = op & 0x3f;
    const U = () => { const [v, n] = uleb(instr, o); o += n; return v; };
    const S = () => { const [v, n] = sleb(instr, o); o += n; return v; };
    const adv = (d: number) => { loc += d * cie.codeAlign; };
    if (hi === 0x40) { adv(low); if (loc > target) break; continue; }
    if (hi === 0x80) { row.rules.set(low, { k: 'off', n: U() * cie.dataAlign }); continue; }
    if (hi === 0xc0) { const r = init?.rules.get(low); if (r) row.rules.set(low, r); else row.rules.delete(low); continue; }
    const dv = new DataView(instr.buffer, instr.byteOffset, instr.byteLength);
    switch (op) {
      case 0x00: break;
      case 0x01: { const [v, n] = readPtr(instr, o, cie.enc, 0, 0, is64, le); o += n; loc = v; if (loc > target) return row; break; }
      case 0x02: adv(instr[o]); o += 1; if (loc > target) return row; break;
      case 0x03: adv(dv.getUint16(o, le)); o += 2; if (loc > target) return row; break;
      case 0x04: adv(dv.getUint32(o, le)); o += 4; if (loc > target) return row; break;
      case 0x05: { const r = U(); row.rules.set(r, { k: 'off', n: U() * cie.dataAlign }); break; }
      case 0x06: { const r = U(); const x = init?.rules.get(r); if (x) row.rules.set(r, x); else row.rules.delete(r); break; }
      case 0x07: row.rules.set(U(), { k: 'undef' }); break;
      case 0x08: row.rules.set(U(), { k: 'same' }); break;
      case 0x09: { const r = U(); row.rules.set(r, { k: 'reg', r: U() }); break; }
      case 0x0a: stack.push(copy(row)); break;
      case 0x0b: { const s = stack.pop(); if (s) { row.cfaReg = s.cfaReg; row.cfaOff = s.cfaOff; row.cfaExpr = s.cfaExpr; row.rules = s.rules; } break; }
      case 0x0c: row.cfaReg = U(); row.cfaOff = U(); row.cfaExpr = undefined; break;
      case 0x0d: row.cfaReg = U(); row.cfaExpr = undefined; break;
      case 0x0e: row.cfaOff = U(); break;
      case 0x0f: { const n = U(); row.cfaExpr = instr.subarray(o, o + n); o += n; break; }
      case 0x10: { const r = U(); const n = U(); row.rules.set(r, { k: 'expr', e: instr.subarray(o, o + n) }); o += n; break; }
      case 0x11: { const r = U(); row.rules.set(r, { k: 'off', n: S() * cie.dataAlign }); break; }
      case 0x12: row.cfaReg = U(); row.cfaOff = S() * cie.dataAlign; row.cfaExpr = undefined; break;
      case 0x13: row.cfaOff = S() * cie.dataAlign; break;
      case 0x14: { const r = U(); row.rules.set(r, { k: 'valoff', n: U() * cie.dataAlign }); break; }
      case 0x15: { const r = U(); row.rules.set(r, { k: 'valoff', n: S() * cie.dataAlign }); break; }
      case 0x16: { const r = U(); const n = U(); row.rules.set(r, { k: 'valexpr', e: instr.subarray(o, o + n) }); o += n; break; }
      case 0x2d: break; // AArch64 negate_ra_state (pointer authentication): the return address is cleaned below
      case 0x2e: U(); break;
      case 0x2f: { const r = U(); row.rules.set(r, { k: 'off', n: -U() * cie.dataAlign }); break; }
      default: throw new Error(`unknown call-frame instruction 0x${op.toString(16)}`);
    }
  }
  return row;
}

/** DWARF expression evaluator (the subset used in call-frame information). */
function evalExpr(e: Uint8Array, regs: Map<number, bigint>, mem: Mem, le: boolean, push?: bigint): bigint {
  const st: bigint[] = push !== undefined ? [push] : []; const M = (1n << 64n) - 1n;
  const dv = new DataView(e.buffer, e.byteOffset, e.byteLength);
  const pop = () => { const v = st.pop(); if (v === undefined) throw new Error('expression stack empty'); return v; };
  for (let o = 0; o < e.length;) {
    const op = e[o++];
    if (op >= 0x30 && op <= 0x4f) { st.push(BigInt(op - 0x30)); continue; }
    if (op >= 0x50 && op <= 0x6f) { const r = regs.get(op - 0x50); if (r === undefined) throw new Error('register unknown'); st.push(r); continue; }
    if (op >= 0x70 && op <= 0x8f) { const [off, n] = sleb(e, o); o += n; const r = regs.get(op - 0x70); if (r === undefined) throw new Error('register unknown'); st.push((r + BigInt(off)) & M); continue; }
    switch (op) {
      case 0x06: { const a = Number(pop()); const d = mem(a, 8); if (!d) throw new Error('memory not saved'); st.push(new DataView(d.buffer, d.byteOffset).getBigUint64(0, le)); break; }
      case 0x08: st.push(BigInt(e[o])); o++; break;
      case 0x09: st.push(BigInt(dv.getInt8(o))); o++; break;
      case 0x0a: st.push(BigInt(dv.getUint16(o, le))); o += 2; break;
      case 0x0b: st.push(BigInt(dv.getInt16(o, le))); o += 2; break;
      case 0x0c: st.push(BigInt(dv.getUint32(o, le))); o += 4; break;
      case 0x0d: st.push(BigInt(dv.getInt32(o, le))); o += 4; break;
      case 0x0e: st.push(dv.getBigUint64(o, le)); o += 8; break;
      case 0x0f: st.push(dv.getBigInt64(o, le)); o += 8; break;
      case 0x10: { const [v, n] = uleb(e, o); o += n; st.push(BigInt(v)); break; }
      case 0x11: { const [v, n] = sleb(e, o); o += n; st.push(BigInt(v)); break; }
      case 0x12: st.push(st[st.length - 1]); break;
      case 0x13: pop(); break;
      case 0x14: st.push(st[st.length - 2]); break;
      case 0x16: { const a = pop(), b = pop(); st.push(a, b); break; }
      case 0x1a: { const b = pop(), a = pop(); st.push(a & b); break; }
      case 0x1c: { const b = pop(), a = pop(); st.push((a - b) & M); break; }
      case 0x1e: { const b = pop(), a = pop(); st.push((a * b) & M); break; }
      case 0x21: { const b = pop(), a = pop(); st.push(a | b); break; }
      case 0x22: { const b = pop(), a = pop(); st.push((a + b) & M); break; }
      case 0x23: { const [v, n] = uleb(e, o); o += n; st.push((pop() + BigInt(v)) & M); break; }
      case 0x24: { const b = pop(), a = pop(); st.push((a << b) & M); break; }
      case 0x25: { const b = pop(), a = pop(); st.push(a >> b); break; }
      case 0x27: { const b = pop(), a = pop(); st.push(a ^ b); break; }
      case 0x29: { const b = pop(), a = pop(); st.push(a === b ? 1n : 0n); break; }
      case 0x2a: { const b = pop(), a = pop(); st.push(BigInt.asIntN(64, a) >= BigInt.asIntN(64, b) ? 1n : 0n); break; }
      case 0x2b: { const b = pop(), a = pop(); st.push(BigInt.asIntN(64, a) > BigInt.asIntN(64, b) ? 1n : 0n); break; }
      case 0x2c: { const b = pop(), a = pop(); st.push(BigInt.asIntN(64, a) <= BigInt.asIntN(64, b) ? 1n : 0n); break; }
      case 0x2d: { const b = pop(), a = pop(); st.push(BigInt.asIntN(64, a) < BigInt.asIntN(64, b) ? 1n : 0n); break; }
      case 0x2e: { const b = pop(), a = pop(); st.push(a !== b ? 1n : 0n); break; }
      case 0x96: break;
      default: throw new Error(`unsupported expression op 0x${op.toString(16)}`);
    }
  }
  return pop();
}

// ── reading the core ──────────────────────────────────────────────────────

export interface ReadCoreOptions { readFile?: (path: string) => Uint8Array | undefined; maxFrames?: number; /** debuginfod cache folders (each holds <build-id>/debuginfo). */ debugDirs?: string[] }

export function readCoreDump(b: Uint8Array, opts: ReadCoreOptions = {}): CoreDump {
  const e = new Elf(b);
  if (e.type !== 4) throw new Error('This ELF file is not a core dump.');
  const arch = archOf(e.machine), bits = e.is64 ? 64 : 32, ws = e.is64 ? 8 : 4;
  const notes: string[] = [];
  const segments: CoreSegment[] = e.ph.filter((p) => p.type === 1).map((p) => ({ start: p.vaddr, size: p.memsz, saved: p.filesz, flags: `${p.flags & 4 ? 'r' : '-'}${p.flags & 2 ? 'w' : '-'}${p.flags & 1 ? 'x' : '-'}` }));
  const loads = e.ph.filter((p) => p.type === 1);
  const process: CoreDump['process'] = {}; const signal: CoreDump['signal'] = { number: 0 };
  const threads: CoreThread[] = []; const mappings: CoreMapping[] = []; const auxv: [string, string][] = [];
  const auxRaw: [number, number][] = [];
  const names = REGS[arch];
  for (const ph of e.ph.filter((p) => p.type === 4)) {
    for (let o = ph.offset; o + 12 <= ph.offset + ph.filesz;) {
      const nsz = e.u32(o), dsz = e.u32(o + 4), type = e.u32(o + 8);
      const owner = e.cstr(o + 12, nsz); const d0 = o + 12 + ((nsz + 3) & ~3); const d = b.subarray(d0, d0 + dsz);
      const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
      o = d0 + ((dsz + 3) & ~3);
      if (owner !== 'CORE' && owner !== 'LINUX') continue;
      if (type === 1) { // NT_PRSTATUS
        const pre = e.is64 ? 112 : 72;
        const tid = dv.getInt32(e.is64 ? 32 : 24, e.le), sig = dv.getInt16(12, e.le);
        const registers: [string, bigint][] = (names ?? []).map((n, i) => [n, e.is64 ? dv.getBigUint64(pre + i * 8, e.le) : BigInt(dv.getUint32(pre + i * 4, e.le))]);
        const get = (n: string) => Number(registers.find(([k]) => k === n)?.[1] ?? 0n);
        const pc = get(arch === 'x86-64' ? 'rip' : arch === 'ARM64' ? 'pc' : arch === 'x86' ? 'eip' : 'pc');
        const sp = get(arch === 'x86-64' ? 'rsp' : arch === 'ARM64' ? 'sp' : arch === 'x86' ? 'esp' : 'sp');
        threads.push({ tid, signal: sig, registers, pc, sp, frames: [] });
      } else if (type === 3) { // NT_PRPSINFO
        const base = e.is64 ? 40 : 28;
        const st = ['running', 'sleeping', 'disk sleep', 'stopped', 'tracing stop', 'zombie', 'dead'][d[0]] ?? String(d[0]);
        Object.assign(process, { state: st, uid: dv.getUint32(e.is64 ? 16 : 8, e.le), gid: dv.getUint32(e.is64 ? 20 : 10, e.le), pid: dv.getInt32(e.is64 ? 24 : 12, e.le), ppid: dv.getInt32(e.is64 ? 28 : 16, e.le), name: e.cstr(d0 + base, 16), args: e.cstr(d0 + base + 16, 80).trim() });
        if (!e.is64) { process.uid = dv.getUint16(8, e.le); process.gid = dv.getUint16(10, e.le); }
      } else if (type === 0x53494749) { // NT_SIGINFO
        const no = dv.getInt32(0, e.le), code = dv.getInt32(8, e.le); const u = e.is64 ? 16 : 12;
        const signal: CoreDump['signal'] = { number: 0 };
        const owner = threads[threads.length - 1]; if (owner && !owner.siginfo) owner.siginfo = signal;
        signal.number = no; signal.name = SIGNAL_NAMES[no]; signal.code = code;
        signal.reason = (code > 0 && CODES[no]?.[code]) || GENERIC_CODES[code] || `code ${code}`;
        if (FAULT_SIGNALS.has(no) && code > 0 && code < 128) signal.address = e.is64 ? Number(dv.getBigUint64(u, e.le)) : dv.getUint32(u, e.le);
        else if (code <= 0) { signal.senderPid = dv.getInt32(u, e.le); signal.senderUid = dv.getUint32(u + 4, e.le); }
      } else if (type === 0x46494c45) { // NT_FILE
        const W = (q: number) => (e.is64 ? Number(dv.getBigUint64(q, e.le)) : dv.getUint32(q, e.le));
        const n = W(0), page = W(ws); let so = 2 * ws + n * 3 * ws;
        for (let k = 0; k < n; k++) { let se = so; while (se < d.length && d[se]) se++; mappings.push({ start: W(2 * ws + k * 3 * ws), end: W(2 * ws + k * 3 * ws + ws), fileOffset: W(2 * ws + k * 3 * ws + 2 * ws) * page, path: new TextDecoder().decode(d.subarray(so, se)) }); so = se + 1; }
      } else if (type === 6) { // NT_AUXV
        for (let q = 0; q + 2 * ws <= d.length; q += 2 * ws) { const k = e.is64 ? Number(dv.getBigUint64(q, e.le)) : dv.getUint32(q, e.le); const v = e.is64 ? Number(dv.getBigUint64(q + ws, e.le)) : dv.getUint32(q + ws, e.le); if (!k) break; auxRaw.push([k, v]); }
      }
    }
  }
  // the kernel writes the thread that got the signal first; its own signal record is the reason for the dump
  Object.assign(signal, threads[0]?.siginfo ?? {});
  if (!signal.number && threads[0]) { signal.number = threads[0].signal; signal.name = SIGNAL_NAMES[signal.number]; }

  // memory: saved bytes first, then the mapped file on disk
  const files = new Map<string, Uint8Array | undefined>();
  const fileBytes = (p: string) => { if (!files.has(p)) { let v: Uint8Array | undefined; try { v = opts.readFile?.(p); } catch { v = undefined; } files.set(p, v); } return files.get(p); };
  const mem: Mem = (addr, len) => {
    for (const p of loads) if (addr >= p.vaddr && addr + len <= p.vaddr + p.filesz) return b.subarray(p.offset + (addr - p.vaddr), p.offset + (addr - p.vaddr) + len);
    const m = mappings.find((x) => addr >= x.start && addr + len <= x.end);
    if (m) { const f = fileBytes(m.path); const fo = m.fileOffset + (addr - m.start); if (f && fo + len <= f.length) return f.subarray(fo, fo + len); }
    return undefined;
  };
  const cstrAt = (addr: number) => { const s = mem(addr, 1) ? (() => { let out = ''; for (let a = addr; a < addr + 4096; a++) { const c = mem(a, 1); if (!c || !c[0]) break; out += String.fromCharCode(c[0]); } return out; })() : undefined; return s; };
  for (const [k, v] of auxRaw) auxv.push([AT[k] ?? `AT_${k}`, (k === 31 || k === 15 || k === 24) ? (cstrAt(v) ?? '0x' + v.toString(16)) : [11, 12, 13, 14, 23, 6, 4, 5, 17, 51].includes(k) ? String(v) : '0x' + v.toString(16)]);
  const execfn = auxRaw.find(([k]) => k === 31); const executable = execfn ? cstrAt(execfn[1]) : mappings[0]?.path;

  // modules: one per mapped file with its ELF header at file offset 0
  const modules: Module[] = [];
  for (const m of mappings) {
    if (m.fileOffset !== 0 || modules.some((x) => x.path === m.path)) continue;
    const all = mappings.filter((x) => x.path === m.path);
    const head = mem(m.start, 64); if (!head || head[0] !== 0x7f || head[1] !== 0x45) continue;
    const mod: Module = { path: m.path, start: Math.min(...all.map((x) => x.start)), end: Math.max(...all.map((x) => x.end)), bias: 0 };
    try {
      const hdr = new Elf(mem(m.start, 4096) ?? head);
      const firstLoad = hdr.ph.find((p) => p.type === 1);
      mod.bias = m.start - (firstLoad ? firstLoad.vaddr - (firstLoad.vaddr % 4096) : 0);
      const eh = hdr.ph.find((p) => p.type === 0x6474e550);
      if (eh) { mod.ehHdr = eh.vaddr + mod.bias; mod.ehHdrLen = eh.memsz; }
      for (const n of hdr.ph.filter((p) => p.type === 4)) {
        const nb = mem(n.vaddr + mod.bias, n.memsz); if (!nb) continue;
        const ndv = new DataView(nb.buffer, nb.byteOffset, nb.byteLength);
        for (let q = 0; q + 12 <= nb.length;) {
          const ns = ndv.getUint32(q, e.le), ds = ndv.getUint32(q + 4, e.le), ty = ndv.getUint32(q + 8, e.le);
          const d0 = q + 12 + ((ns + 3) & ~3);
          if (ty === 3 && ns === 4 && nb[q + 12] === 0x47) mod.buildId = [...nb.subarray(d0, d0 + ds)].map((x) => x.toString(16).padStart(2, '0')).join('');
          q = d0 + ((ds + 3) & ~3);
        }
      }
    } catch { /* header outside the first page */ }
    const f = fileBytes(m.path);
    if (f) { try { mod.file = new Elf(f); } catch { /* not readable */ } }
    modules.push(mod);
  }
  const moduleAt = (pc: number) => modules.find((m) => pc >= m.start && pc < m.end);
  const symbolsOf = (m: Module) => {
    if (m.syms) return m.syms; m.syms = [];
    let f = m.file;
    if (m.buildId && (!f || !f.sh.some((x) => x.type === 2))) {
      // separate debug file, found by build id (Linux distributions' -dbgsym packages, or debuginfod's cache)
      const id = m.buildId;
      for (const dp of [`/usr/lib/debug/.build-id/${id.slice(0, 2)}/${id.slice(2)}.debug`, ...(opts.debugDirs ?? []).map((d) => `${d}/${id}/debuginfo`)]) {
        const d = fileBytes(dp); if (!d) continue;
        try { const de = new Elf(d); if (de.sh.some((x) => x.type === 2)) { f = de; m.symbolsFrom = dp; break; } } catch { /* not ELF */ }
      }
    }
    if (!f) return m.syms;
    for (const s of f.sh.filter((x) => x.type === 2 || x.type === 11)) {
      const str = f.sh[s.link]; if (!str) continue; const ent = f.is64 ? 24 : 16;
      for (let o = s.offset; o + ent <= s.offset + s.size && o + ent <= f.b.length; o += ent) {
        const name = f.u32(o), info = f.is64 ? f.b[o + 4] : f.b[o + 12], shndx = f.u16(f.is64 ? o + 6 : o + 14);
        const value = f.is64 ? f.word(o + 8) : f.u32(o + 4), size = f.is64 ? f.word(o + 16) : f.u32(o + 8);
        if ((info & 15) !== 2 || !shndx || !value) continue;
        m.syms.push({ addr: value, size, name: f.cstr(str.offset + name, 512).replace(/@.*$/, '') });
      }
    }
    m.syms.sort((x, y) => x.addr - y.addr || (x.name.startsWith('_') ? 1 : -1));
    return m.syms;
  };
  const describe = (pc: number): Pick<CoreFrame, 'module' | 'moduleOffset' | 'symbol'> => {
    const m = moduleAt(pc); if (!m) return {};
    const rel = pc - m.bias; const syms = symbolsOf(m);
    let best: { addr: number; size: number; name: string } | undefined;
    for (const s of syms) { if (s.addr > rel) break; if (rel < s.addr + Math.max(s.size, 1) || !best || s.addr > best.addr) best = s; }
    const sym = best && (rel < best.addr + best.size || (best.size === 0 && rel - best.addr < 0x1000)) ? `${best.name}${rel > best.addr ? `+0x${(rel - best.addr).toString(16)}` : ''}` : undefined;
    return { module: m.path, moduleOffset: rel, symbol: sym };
  };

  // unwinding
  const canUnwind = arch === 'x86-64' || arch === 'ARM64';
  const dw = DWARF[arch] ?? [];
  const raReg = arch === 'x86-64' ? 16 : 30, spReg = arch === 'x86-64' ? 7 : 31, fpReg = arch === 'x86-64' ? 6 : 29;
  const read64 = (a: number) => { const d = mem(a, 8); return d ? new DataView(d.buffer, d.byteOffset).getBigUint64(0, e.le) : undefined; };
  const execAt = (pc: number) => segments.some((s) => pc >= s.start && pc < s.start + s.size && s.flags.includes('x')) || mappings.some((m) => pc >= m.start && pc < m.end && moduleAt(pc));
  const clean = (v: bigint) => Number(arch === 'ARM64' ? v & 0xffffffffffffn : v);
  for (const t of threads) {
    const regs = new Map<number, bigint>();
    for (const [n, v] of t.registers) { const k = dw.indexOf(n); if (k >= 0) regs.set(k, v); }
    if (arch === 'x86-64') regs.set(16, BigInt(t.pc));
    t.frames.push({ pc: t.pc, sp: t.sp, how: 'registers', ...describe(t.pc) });
    if (!canUnwind) continue;
    let pc = t.pc, top = true, signalFrame = false;
    for (let depth = 1; depth < (opts.maxFrames ?? 64); depth++) {
      const m = moduleAt(pc);
      const look: number = top || signalFrame ? pc : pc - 1;
      let fde: Fde | undefined;
      try { fde = m ? findFde(mem, m, look, e.is64, e.le) : undefined; } catch { fde = undefined; }
      let next: Map<number, bigint> | undefined; let how: CoreFrame['how'] = 'unwind tables';
      if (fde) {
        try {
          const init = runCfi(fde.cie.instr, fde.cie, fde.pcBegin, Infinity, { cfaReg: spReg, cfaOff: 0, rules: new Map() }, undefined, e.is64, e.le);
          const row = runCfi(fde.instr, fde.cie, fde.pcBegin, look, { cfaReg: init.cfaReg, cfaOff: init.cfaOff, cfaExpr: init.cfaExpr, rules: new Map(init.rules) }, init, e.is64, e.le);
          const base = regs.get(row.cfaReg);
          const cfa = row.cfaExpr ? evalExpr(row.cfaExpr, regs, mem, e.le) : base !== undefined ? (base + BigInt(row.cfaOff)) & ((1n << 64n) - 1n) : undefined;
          if (cfa === undefined) throw new Error('CFA register unknown');
          next = new Map();
          for (const [r, v] of regs) if (r !== raReg) next.set(r, v); // callee-saved registers keep their value unless a rule says otherwise
          for (const [r, rule] of row.rules) {
            if (rule.k === 'undef') next.delete(r);
            else if (rule.k === 'off') { const v = read64(Number(cfa) + rule.n); if (v === undefined) next.delete(r); else next.set(r, v); }
            else if (rule.k === 'valoff') next.set(r, cfa + BigInt(rule.n));
            else if (rule.k === 'reg') { const v = regs.get(rule.r); if (v !== undefined) next.set(r, v); }
            else if (rule.k === 'expr') { const a = evalExpr(rule.e, regs, mem, e.le, cfa); const v = read64(Number(a)); if (v !== undefined) next.set(r, v); }
            else if (rule.k === 'valexpr') next.set(r, evalExpr(rule.e, regs, mem, e.le, cfa));
          }
          next.set(spReg, cfa);
          if (!row.rules.has(fde.cie.ra) && arch === 'ARM64') { const lr = regs.get(30); if (lr !== undefined) next.set(raReg, lr); }
          else if (!row.rules.has(fde.cie.ra)) { t.stopReason = 'the return address is not saved (end of the chain)'; break; }
          signalFrame = fde.cie.signal;
          if (row.rules.get(fde.cie.ra)?.k === 'undef') { t.stopReason = 'end of the chain (the unwind tables mark the outermost frame)'; break; }
        } catch (err) { next = undefined; notes.push(`Thread ${t.tid}: unwind tables at 0x${pc.toString(16)} could not be used (${err instanceof Error ? err.message : String(err)}).`); }
      }
      if (!next) {
        // no tables: the frame-pointer chain (x86-64 rbp, ARM64 x29), or the link register in a leaf on ARM64
        const fp = regs.get(fpReg); if (fp === undefined || fp === 0n) { t.stopReason = 'no unwind tables and no frame pointer here'; break; }
        if (top && arch === 'ARM64' && regs.get(30) !== undefined && !fde) {
          next = new Map(regs); next.set(raReg, regs.get(30)!); how = 'link register';
        } else {
          const savedFp = read64(Number(fp)), ret = read64(Number(fp) + 8);
          if (savedFp === undefined || ret === undefined) { t.stopReason = 'the frame pointer points outside the saved memory'; break; }
          next = new Map(regs); next.set(fpReg, savedFp); next.set(raReg, ret); next.set(spReg, fp + 16n); how = 'frame pointer';
        }
      }
      const ra = next.get(raReg); if (ra === undefined) { t.stopReason = 'the return address is unknown'; break; }
      const npc = clean(ra), nsp = Number(next.get(spReg) ?? 0n);
      if (!npc) { t.stopReason = 'reached the start of the thread'; break; }
      if (!execAt(npc)) { t.stopReason = `the return address 0x${npc.toString(16)} is not in program code`; break; }
      if (nsp <= Number(regs.get(spReg) ?? 0n) && !signalFrame && how !== 'link register') { t.stopReason = 'the stack pointer did not move (a loop)'; break; }
      if (arch === 'x86-64') next.set(16, BigInt(npc));
      regs.clear(); for (const [k, v] of next) regs.set(k, v);
      pc = npc; top = false;
      t.frames.push({ pc, sp: nsp, how, ...describe(pc - 1), ...(() => { const d = describe(pc); return { moduleOffset: d.moduleOffset }; })() });
      const last = t.frames[t.frames.length - 1]; const d1 = describe(pc - 1); last.symbol = d1.symbol; last.module = d1.module;
    }
  }
  const crashed = threads.find((t) => t.signal === signal.number) ?? threads[0];
  const where = crashed?.frames[0]; const short = (p?: string) => p?.split('/').pop();
  const summary = `${process.name ?? 'The program'} was stopped by ${signal.name ?? `signal ${signal.number}`}${SIGNAL_PLAIN[signal.number] ? ` (${SIGNAL_PLAIN[signal.number]}${signal.reason && FAULT_SIGNALS.has(signal.number) ? `: ${signal.reason}` : ''})` : ''}${signal.address !== undefined ? ` at address 0x${signal.address.toString(16)}` : ''}${where ? `, in ${where.symbol ?? `0x${where.pc.toString(16)}`}${where.module ? ` (${short(where.module)})` : ''}` : ''}.`;
  return { arch, bits, process, signal, threads, segments, mappings, modules: modules.map((m) => ({ path: m.path, start: m.start, buildId: m.buildId, symbolsFrom: m.symbolsFrom, unwindTables: m.ehHdr !== undefined })), auxv, executable, summary, notes };
}

export const hex64 = (v: bigint | number, bits = 64) => '0x' + v.toString(16).padStart(bits / 4, '0');
