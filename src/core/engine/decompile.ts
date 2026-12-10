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
 * File Lens's built-in decompiler (x86 and x86-64): turns a function's machine code into C-like code with no outside
 * program. Each block's instructions are lifted to expressions over registers, stack variables and memory; values
 * that flow into later blocks are kept as variables (register liveness); parameters, local variables, calls with
 * their arguments, strings and return values are named; and the control-flow map is rebuilt as if/else, while,
 * do-while and switch (goto only where the flow cannot be structured).
 */
import type { Analysis, Block, Fn } from './analyze';
import { icedLib } from './disasm';
import { readAt, sectionAt, type Image } from './loader';

// ── Expressions and statements ──────────────────────────────────────────────

type Ex =
  | { k: 'reg'; r: string }
  | { k: 'var'; name: string }
  | { k: 'num'; v: bigint; size: number }
  | { k: 'sym'; name: string }
  | { k: 'load'; a: Ex; size: number }
  | { k: 'bin'; op: string; a: Ex; b: Ex }
  | { k: 'un'; op: string; a: Ex }
  | { k: 'call'; f: Ex; args: Ex[] }
  | { k: 'tern'; c: Ex; a: Ex; b: Ex };
type St =
  | { k: 'set'; dst: Ex; src: Ex }
  | { k: 'expr'; e: Ex }
  | { k: 'ret'; e?: Ex }
  | { k: 'note'; text: string }
  | { k: 'if'; c: Ex; then: St[]; else: St[] }
  | { k: 'loop'; body: St[]; c?: Ex; post?: boolean }
  | { k: 'switch'; e: Ex; cases: { vals: (number | 'default')[]; body: St[] }[] }
  | { k: 'break' } | { k: 'continue' } | { k: 'goto'; label: number } | { k: 'label'; label: number };

type End =
  | { kind: 'cond'; c: Ex; taken: number; fall: number }
  | { kind: 'jump'; to: number }
  | { kind: 'ret'; e?: Ex }
  | { kind: 'switch'; e: Ex; cases: number[] }
  | { kind: 'stop'; why: string };

const num = (v: number | bigint, size = 8): Ex => ({ k: 'num', v: BigInt(v), size });
const bin = (op: string, a: Ex, b: Ex): Ex => simplify({ k: 'bin', op, a, b });
const eq = (a: Ex, b: Ex): boolean => JSON.stringify(a, big) === JSON.stringify(b, big);
function big(_k: string, v: unknown) { return typeof v === 'bigint' ? v.toString() : v; }
const size = (e: Ex): number => { let n = 1; const w = (x: Ex) => { n++; if (x.k === 'load') w(x.a); else if (x.k === 'bin') { w(x.a); w(x.b); } else if (x.k === 'un') w(x.a); else if (x.k === 'call') { w(x.f); x.args.forEach(w); } else if (x.k === 'tern') { w(x.c); w(x.a); w(x.b); } }; w(e); return n; };
const signed = (v: bigint, bytes: number): bigint => { const bits = BigInt(bytes * 8); const m = 1n << bits; const x = ((v % m) + m) % m; return x >= m >> 1n ? x - m : x; };

function simplify(e: Ex): Ex {
  if (e.k !== 'bin') return e;
  const { op, a, b } = e;
  if (a.k === 'num' && b.k === 'num') {
    const x = a.v, y = b.v; const r = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '&' ? x & y : op === '|' ? x | y : op === '^' ? x ^ y : op === '<<' ? x << y : undefined;
    if (r !== undefined) return num(r, Math.max(a.size, b.size));
  }
  if (b.k === 'num') {
    const v = signed(b.v, b.size);
    if ((op === '+' || op === '-' || op === '|' || op === '^' || op === '<<' || op === '>>') && v === 0n) return a;
    if (op === '*' && v === 1n) return a;
    if (op === '+' && v < 0n) return { k: 'bin', op: '-', a, b: num(-v, b.size) };
    if (op === '-' && v < 0n) return { k: 'bin', op: '+', a, b: num(-v, b.size) };
    if ((op === '+' || op === '-') && a.k === 'bin' && (a.op === '+' || a.op === '-') && a.b.k === 'num') {
      const inner = (a.op === '+' ? 1n : -1n) * signed(a.b.v, a.b.size); const outer = (op === '+' ? 1n : -1n) * v;
      return simplify({ k: 'bin', op: '+', a: a.a, b: num(inner + outer, 8) });
    }
  }
  if (a.k === 'num' && (op === '+' || op === '*' || op === '&' || op === '|') && b.k !== 'num') return simplify({ k: 'bin', op, a: b, b: a });
  if (op === '+' || op === '-' || op === '*' || op === '<<') { const r = linear(e); if (r && size(r) < size(e)) return r; }
  return e;
}
/** Sums of multiples of the same values are collected: `x + x*4 + (x + x*4)` → `x * 10`. */
function linear(e: Ex): Ex | undefined {
  const terms = new Map<string, { atom: Ex; c: bigint }>(); let k = 0n; let ok = true; let n = 0;
  const walk = (x: Ex, c: bigint) => {
    if (!ok || ++n > 64) { ok = false; return; }
    if (x.k === 'num') { k += c * signed(x.v, x.size); return; }
    if (x.k === 'bin' && (x.op === '+' || x.op === '-')) { walk(x.a, c); walk(x.b, x.op === '-' ? -c : c); return; }
    if (x.k === 'bin' && x.op === '*' && x.b.k === 'num') { walk(x.a, c * signed(x.b.v, x.b.size)); return; }
    if (x.k === 'bin' && x.op === '<<' && x.b.k === 'num' && x.b.v < 32n) { walk(x.a, c << x.b.v); return; }
    if (x.k === 'un' && x.op === '-') { walk(x.a, -c); return; }
    const key = JSON.stringify(x, big); const t = terms.get(key); if (t) t.c += c; else terms.set(key, { atom: x, c });
  };
  walk(e, 1n); if (!ok) return undefined;
  let out: Ex | undefined;
  for (const { atom, c } of terms.values()) {
    if (c === 0n) continue;
    const mag = c < 0n ? -c : c; const term: Ex = mag === 1n ? atom : { k: 'bin', op: '*', a: atom, b: num(mag) };
    out = !out ? (c < 0n ? { k: 'un', op: '-', a: term } : term) : { k: 'bin', op: c < 0n ? '-' : '+', a: out, b: term };
  }
  if (!out) return num(k);
  return k === 0n ? out : { k: 'bin', op: k < 0n ? '-' : '+', a: out, b: num(k < 0n ? -k : k) };
}
function negate(c: Ex): Ex {
  const inv: Record<string, string> = { '==': '!=', '!=': '==', '<': '>=', '>=': '<', '>': '<=', '<=': '>' };
  if (c.k === 'bin' && inv[c.op]) return { ...c, op: inv[c.op] };
  if (c.k === 'un' && c.op === '!') return c.a;
  if (c.k === 'bin' && (c.op === '&&' || c.op === '||')) return { k: 'bin', op: c.op === '&&' ? '||' : '&&', a: negate(c.a), b: negate(c.b) };
  return { k: 'un', op: '!', a: c };
}

// ── Registers ───────────────────────────────────────────────────────────────

const GPR: Record<string, [string, number]> = {};
for (const [f, e, w, l, h] of [['rax', 'eax', 'ax', 'al', 'ah'], ['rbx', 'ebx', 'bx', 'bl', 'bh'], ['rcx', 'ecx', 'cx', 'cl', 'ch'], ['rdx', 'edx', 'dx', 'dl', 'dh'], ['rsi', 'esi', 'si', 'sil', ''], ['rdi', 'edi', 'di', 'dil', ''], ['rbp', 'ebp', 'bp', 'bpl', ''], ['rsp', 'esp', 'sp', 'spl', '']]) {
  GPR[f] = [f, 8]; GPR[e] = [f, 4]; GPR[w] = [f, 2]; GPR[l] = [f, 1]; if (h) GPR[h] = [f, 1];
}
for (let i = 8; i < 16; i++) { GPR[`r${i}`] = [`r${i}`, 8]; GPR[`r${i}d`] = [`r${i}`, 4]; GPR[`r${i}w`] = [`r${i}`, 2]; GPR[`r${i}l`] = [`r${i}`, 1]; GPR[`r${i}b`] = [`r${i}`, 1]; }
const family = (name: string): [string, number] => GPR[name] ?? (/^[xyz]mm\d+$/.test(name) ? [name.replace(/^[yz]/, 'x'), 16] : [name, 8]);
const CALLER_SAVED_64 = ['rax', 'rcx', 'rdx', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11'];
const CALLER_SAVED_32 = ['rax', 'rcx', 'rdx'];
const SYSV_ARGS = ['rdi', 'rsi', 'rdx', 'rcx', 'r8', 'r9'];
const WIN64_ARGS = ['rcx', 'rdx', 'r8', 'r9'];
const CALLEE_SAVED = new Set(['rbx', 'rbp', 'rsi', 'rdi', 'r12', 'r13', 'r14', 'r15']);

// ── Lifting one block ───────────────────────────────────────────────────────

interface Lifted { argOut: Set<string>; stmts: St[]; end: End; uses: Set<string>; defs: Map<string, Ex>; defWidth: Map<string, number>; spOut: number | null; rbpOut: number | null }
interface Ctx {
  img: Image; an: Analysis; fn: Fn; bits: 32 | 64; win: boolean; nameAt: (a: number) => string | undefined;
  temps: Map<string, number>; locals: Map<number, number>; paramWidth: Map<string, number>; blockSet: Set<number>; params32: Set<number>; tempN: number; argRegs: string[]; estimate: boolean;
}

function strAt(ctx: Ctx, addr: number): string | undefined {
  const s = ctx.an.strings.find((x) => x.addr === addr); if (s) return s.text;
  const b = readAt(ctx.img, addr, 120); if (!b) return undefined; let t = '';
  for (const c of b) { if (c === 0) break; if ((c >= 0x20 && c < 0x7f) || c === 9 || c === 10 || c === 13) t += String.fromCharCode(c); else return undefined; }
  return t.length >= 2 && b[t.length] === 0 ? t : undefined;
}
/** A constant that is an address: the function, string, import or global it names. */
function symbolize(ctx: Ctx, v: bigint, sz: number): Ex {
  const a = Number(v); if (a < 0x1000 || !Number.isSafeInteger(a)) return num(v, sz);
  const nm = ctx.nameAt(a); if (nm) return { k: 'sym', name: cName(nm) };
  const sec = sectionAt(ctx.img, a); if (!sec) return num(v, sz);
  const s = strAt(ctx, a); if (s !== undefined && !sec.exec) return { k: 'sym', name: JSON.stringify(s) };
  return { k: 'sym', name: `&DAT_${a.toString(16).padStart(8, '0')}` };
}
const cName = (n: string) => n.replace(/^sym\.imp\./, '').replace(/^sym\./, '').replace(/[^A-Za-z0-9_]/g, '_');

function liftBlock(ctx: Ctx, b: Block, spIn: number | null, rbpIn: number | null, cases?: number[], argIn: Set<string> = new Set()): Lifted {
  const { Decoder, DecoderOptions, Instruction, OpKind, Register, Mnemonic, ConditionCode, FlowControl, MemorySize } = icedLib();
  const bytes = readAt(ctx.img, b.start, b.end - b.start) ?? new Uint8Array();
  const d = new Decoder(ctx.bits, bytes, DecoderOptions.None); d.ip = BigInt(b.start);
  const ins = new Instruction();
  const st = new Map<string, Ex>(); const uses = new Set<string>(); const defWidth = new Map<string, number>();
  const stmts: St[] = []; let sp = spIn; let rbp = rbpIn; let flags: { kind: 'cmp' | 'test' | 'res'; a: Ex; b?: Ex } | null = null;
  let curMn = '';
  const argWritten = new Set<string>(argIn); let pushes: Ex[] = []; let lastIndex: Ex | undefined; let end: End | undefined;
  const regName = (r: number) => (Register[r] as string).toLowerCase();
  const get = (fam: string): Ex => { if (st.has(fam)) return st.get(fam)!; uses.add(fam); return { k: 'reg', r: fam }; };
  const put = (fam: string, v: Ex, width: number) => { st.set(fam, size(v) > 40 ? temp(v) : v); defWidth.set(fam, width); if (ctx.argRegs.includes(fam)) argWritten.add(fam); };
  const temp = (v: Ex, prefix = 'v'): Ex => { const name = `${prefix}${++ctx.tempN}`; ctx.temps.set(name, 8); stmts.push({ k: 'set', dst: { k: 'var', name }, src: v }); return { k: 'var', name }; };
  /** Before a store or call, values that read memory are taken now (the memory may change). */
  const settle = () => { for (const [f, v] of st) if (hasLoadOrCall(v)) st.set(f, temp(v)); };
  const memSize = (ms: number): number => { const n = MemorySize[ms] as string; return /8$|Byte/.test(n) && !/128|Float|64|32|16/.test(n) ? 1 : /16$|Word/.test(n) && !/Dword|Qword|128/.test(n) ? 2 : /32$|Dword|Float32/.test(n) && !/128/.test(n) ? 4 : /64$|Qword|Float64/.test(n) && !/128/.test(n) ? 8 : /128|Packed|Xmm/.test(n) ? 16 : ctx.bits / 8; };
  const stackVar = (off: number, sz: number): Ex => {
    if (ctx.bits === 32 && off > 0) { ctx.params32.add(off); return { k: 'var', name: `param_${off / 4}` }; }
    if (off >= 0) return { k: 'var', name: `stack_arg_${off.toString(16)}` };
    if (!ctx.locals.has(off) || (ctx.locals.get(off)! < sz)) ctx.locals.set(off, sz);
    return { k: 'var', name: `local_${(-off).toString(16)}` };
  };
  /** The address a memory operand names: a stack slot (frame offset), a constant address, or an expression. */
  const memAddr = (): { stack?: number; abs?: number; e: Ex } => {
    const base = ins.memoryBase, idx = ins.memoryIndex; const disp = ins.memoryDisplacement; const bn = base === Register.None ? '' : regName(base);
    if (bn === 'rip' || bn === 'eip') return { abs: Number(BigInt.asUintN(ctx.bits, disp)), e: num(BigInt.asUintN(ctx.bits, disp)) };
    const dsp = Number(BigInt.asIntN(ctx.bits, disp));
    if (idx === Register.None) {
      if ((bn === 'rsp' || bn === 'esp') && sp !== null) return { stack: sp + dsp, e: num(0) };
      if ((bn === 'rbp' || bn === 'ebp') && rbp !== null && !st.has('rbp')) return { stack: rbp + dsp, e: num(0) };
      if (!bn) return { abs: Number(BigInt.asUintN(ctx.bits, disp)), e: num(BigInt.asUintN(ctx.bits, disp)) };
    }
    let e: Ex | undefined = bn ? get(family(bn)[0]) : undefined;
    // The switch value is the part of the address that is not the table: a scaled index stripped of its scale.
    const pick = (x: Ex | undefined) => { if (!x || x.k === 'sym' || x.k === 'num') return undefined; if (x.k === 'bin' && (x.op === '*' || x.op === '<<') && x.b.k === 'num') return x.a; return x; };
    if (idx !== Register.None) { lastIndex = pick(get(family(regName(idx))[0])) ?? pick(e) ?? lastIndex; }
    if (idx !== Register.None) { const iv = get(family(regName(idx))[0]); const sc = ins.memoryIndexScale; const term = sc > 1 ? bin('*', iv, num(sc)) : iv; e = e ? bin('+', e, term) : term; }
    if (dsp || !e) e = e ? bin('+', e, num(BigInt(dsp))) : num(BigInt.asUintN(ctx.bits, disp));
    return { e };
  };
  const readOp = (i: number): Ex => {
    const k = ins.opKind(i);
    if (k === OpKind.Register) { const [f, w] = family(regName(ins.opRegister(i))); if (!st.has(f) && ctx.argRegs.includes(f) && !ctx.paramWidth.has(f)) ctx.paramWidth.set(f, w); const v = get(f); return w < 8 && v.k === 'num' ? num(BigInt.asUintN(w * 8, v.v), w) : v; }
    if (k === OpKind.Memory) {
      const m = memAddr(); const sz = memSize(ins.memorySize);
      if (m.stack !== undefined) return stackVar(m.stack, sz);
      if (m.abs !== undefined) { const nm = ctx.nameAt(m.abs); return nm ? { k: 'sym', name: cName(nm) } : { k: 'sym', name: `DAT_${m.abs.toString(16).padStart(8, '0')}` }; }
      return { k: 'load', a: m.e, size: sz };
    }
    if (k === OpKind.NearBranch16 || k === OpKind.NearBranch32 || k === OpKind.NearBranch64) return symbolize(ctx, ins.nearBranchTarget, 8);
    const w = ins.opCount > 1 && ins.opKind(0) === OpKind.Register ? family(regName(ins.opRegister(0)))[1] : ctx.bits / 8;
    const v = BigInt.asUintN(64, ins.immediate(i));
    const addrLike = /^(mov|movabs|push|lea)$/.test(curMn) && (w >= 4 || ctx.bits === 32);
    return addrLike && Number(v) >= 0x1000 && sectionAt(ctx.img, Number(v)) ? symbolize(ctx, v, w) : num(signed(v, Math.max(w, 1)), w);
  };
  const writeOp = (i: number, v: Ex) => {
    const k = ins.opKind(i);
    if (k === OpKind.Register) {
      const [f, w] = family(regName(ins.opRegister(i)));
      if (f === 'rsp' || f === 'esp') { sp = null; return; }
      if (f === 'rbp' && v.k === 'reg' && v.r === 'rsp') { rbp = sp; st.delete('rbp'); return; }
      put(f, v, w); return;
    }
    if (k === OpKind.Memory) {
      const m = memAddr(); const sz = memSize(ins.memorySize);
      settle();
      if (m.stack !== undefined) { stmts.push({ k: 'set', dst: stackVar(m.stack, sz), src: v }); return; }
      if (m.abs !== undefined) { const nm = ctx.nameAt(m.abs); stmts.push({ k: 'set', dst: { k: 'sym', name: nm ? cName(nm) : `DAT_${m.abs.toString(16).padStart(8, '0')}` }, src: v }); return; }
      stmts.push({ k: 'set', dst: { k: 'load', a: m.e, size: sz }, src: v });
    }
  };
  const opWidth = (i: number) => (ins.opKind(i) === OpKind.Register ? family(regName(ins.opRegister(i)))[1] : memSize(ins.memorySize));
  const cond = (cc: string): Ex => {
    if (!flags) return { k: 'sym', name: `flag_${cc}` };
    const { kind, a } = flags; const b2 = flags.b ?? num(0);
    const OPS: Record<string, string> = { e: '==', ne: '!=', l: '<', ge: '>=', le: '<=', g: '>', b: '<', ae: '>=', be: '<=', a: '>' };
    if (kind === 'cmp') { if (OPS[cc]) return bin(OPS[cc], a, b2); if (cc === 's') return bin('<', bin('-', a, b2), num(0)); if (cc === 'ns') return bin('>=', bin('-', a, b2), num(0)); }
    if (kind === 'test') {
      const v = flags.b && !eq(a, flags.b) ? bin('&', a, flags.b) : a;
      const z: Record<string, string> = { e: '==', ne: '!=', s: '<', ns: '>=', le: '<=', g: '>', l: '<', ge: '>=' };
      if (z[cc]) return bin(z[cc], v, num(0)); if (cc === 'be') return bin('==', v, num(0)); if (cc === 'a') return bin('!=', v, num(0));
    }
    if (kind === 'res') { const z: Record<string, string> = { e: '==', ne: '!=', s: '<', ns: '>=', le: '<=', g: '>', l: '<', ge: '>=' }; if (z[cc]) return bin(z[cc], a, num(0)); }
    return { k: 'sym', name: `flag_${cc}` };
  };
  const doCall = (target: Ex, at?: number) => {
    settle();
    let args: Ex[] = [];
    if (ctx.bits === 64) { const regs = ctx.argRegs; let n = 0; while (n < regs.length && argWritten.has(regs[n])) n++;
      const known = !ctx.estimate && at !== undefined && ctx.an.functions.has(at) && !ctx.an.functions.get(at)!.isImport ? paramCount(ctx.an, at) : undefined; if (known !== undefined) n = known;
      else if (target.k === 'sym' && KNOWN_ARGS[target.name] !== undefined) n = Math.min(KNOWN_ARGS[target.name], regs.length); args = regs.slice(0, n).map((r) => get(r)); if (n === regs.length && !ctx.win) args.push(...[...pushes].reverse()); }
    else args = [...pushes].reverse();
    const callee = target.k === 'sym' ? target.name : undefined;
    const v = temp({ k: 'call', f: target, args }, 'r');
    for (const r of ctx.bits === 64 ? CALLER_SAVED_64 : CALLER_SAVED_32) st.set(r, { k: 'sym', name: `unaff_${r}` });
    st.set('rax', v); defWidth.delete('rax');
    // 32-bit Windows API functions remove their own arguments (stdcall).
    if (ctx.bits === 32 && sp !== null && ctx.win && callee && !/^fcn_/.test(callee)) sp += 4 * pushes.length;
    argWritten.clear(); pushes = [];
    flags = null;
  };

  try {
    while (d.canDecode) {
      d.decodeOut(ins);
      const mn = (Mnemonic[ins.mnemonic] as string).toLowerCase(); curMn = mn; const cc = ins.conditionCode ? (ConditionCode[ins.conditionCode] as string) : '';
      const flow = ins.flowControl;
      if (mn === 'nop' || mn === 'endbr64' || mn === 'endbr32' || mn === 'int3' || mn === 'pause' || mn === 'fnop') continue;
      switch (mn) {
        case 'mov': case 'movabs': case 'movaps': case 'movups': case 'movdqa': case 'movdqu': case 'movq': case 'movd': case 'movss': case 'movsd': case 'movapd': case 'movupd':
          if (ins.opCount === 2) writeOp(0, readOp(1)); else stmts.push({ k: 'note', text: d.ip.toString() }); break;
        case 'movzx': case 'movsx': case 'movsxd': case 'cvtsi2sd': case 'cvttsd2si': case 'cvtsi2ss': writeOp(0, readOp(1)); break;
        case 'lea': {
          const m = memAddr();
          const v: Ex = m.stack !== undefined ? { k: 'un', op: '&', a: stackVar(m.stack, 8) } : m.abs !== undefined ? symbolize(ctx, BigInt(m.abs), 8) : m.e;
          writeOp(0, v); break;
        }
        case 'xor': case 'pxor': case 'xorps': case 'xorpd':
          if (ins.opKind(0) === OpKind.Register && ins.opKind(1) === OpKind.Register && ins.opRegister(0) === ins.opRegister(1)) { writeOp(0, num(0, opWidth(0))); flags = null; break; }
        // falls through
        case 'add': case 'sub': case 'and': case 'or': case 'imul': case 'shl': case 'sal': case 'shr': case 'sar': case 'rol': case 'ror': case 'adc': case 'sbb':
        case 'addsd': case 'subsd': case 'mulsd': case 'divsd': case 'addss': case 'subss': case 'mulss': case 'divss': {
          const op = ({ add: '+', sub: '-', and: '&', or: '|', xor: '^', pxor: '^', xorps: '^', xorpd: '^', imul: '*', shl: '<<', sal: '<<', shr: '>>', sar: '>>', rol: ' rol ', ror: ' ror ', adc: '+', sbb: '-', addsd: '+', subsd: '-', mulsd: '*', divsd: '/', addss: '+', subss: '-', mulss: '*', divss: '/' } as Record<string, string>)[mn];
          if (mn === 'imul' && ins.opCount === 3) { const v = bin('*', readOp(1), readOp(2)); writeOp(0, v); flags = { kind: 'res', a: v }; break; }
          if (mn === 'imul' && ins.opCount === 1) { const v = bin('*', get('rax'), readOp(0)); put('rax', v, opWidth(0)); flags = { kind: 'res', a: v }; break; }
          if (ins.opKind(0) === OpKind.Register && (regName(ins.opRegister(0)) === 'rsp' || regName(ins.opRegister(0)) === 'esp') && ins.opCount === 2 && ins.opKind(1) !== OpKind.Register && ins.opKind(1) !== OpKind.Memory) {
            const v = Number(signed(BigInt.asUintN(64, ins.immediate(1)), 4)); if (sp !== null) sp = mn === 'sub' ? sp - v : mn === 'add' ? sp + v : null; flags = null; break;
          }
          if (mn === 'sub' && ins.opKind(0) === OpKind.Register && ins.opKind(1) === OpKind.Register && ins.opRegister(0) === ins.opRegister(1)) { writeOp(0, num(0, opWidth(0))); flags = null; break; }
          const a = readOp(0); const b2 = ins.opCount > 1 ? readOp(1) : num(1);
          const v = bin(op, a, b2); writeOp(0, v);
          flags = mn === 'sub' ? { kind: 'cmp', a, b: b2 } : mn === 'and' ? { kind: 'test', a, b: b2 } : { kind: 'res', a: v };
          break;
        }
        case 'inc': case 'dec': { const a = readOp(0); const v = bin(mn === 'inc' ? '+' : '-', a, num(1)); writeOp(0, v); flags = { kind: 'res', a: v }; break; }
        case 'neg': { const v: Ex = { k: 'un', op: '-', a: readOp(0) }; writeOp(0, v); flags = { kind: 'res', a: v }; break; }
        case 'not': writeOp(0, { k: 'un', op: '~', a: readOp(0) }); break;
        case 'cmp': case 'ucomisd': case 'comisd': case 'ucomiss': case 'comiss': flags = { kind: 'cmp', a: readOp(0), b: readOp(1) }; break;
        case 'test': flags = { kind: 'test', a: readOp(0), b: readOp(1) }; break;
        case 'cdqe': case 'cwde': case 'cbw': break;
        case 'cdq': case 'cqo': case 'cwd': put('rdx', { k: 'bin', op: '>>', a: get('rax'), b: num(mn === 'cqo' ? 63 : 31) }, 8); break;
        case 'idiv': case 'div': { const x = readOp(0); const a = get('rax'); put('rax', bin('/', a, x), opWidth(0)); put('rdx', bin('%', a, x), opWidth(0)); break; }
        case 'mul': { const v = bin('*', get('rax'), readOp(0)); put('rax', v, opWidth(0)); break; }
        case 'xchg': { const a = readOp(0), b2 = readOp(1); writeOp(0, b2); writeOp(1, a); break; }
        case 'push': {
          const v = readOp(0);
          if (sp !== null) sp -= ctx.bits / 8;
          // Saving a register the function must keep (prologue) is not an argument.
          if (!(v.k === 'reg' && (CALLEE_SAVED.has(v.r) || v.r === 'rbp'))) pushes.push(v);
          break;
        }
        case 'pop': {
          if (ins.opKind(0) === OpKind.Register) { const [f] = family(regName(ins.opRegister(0))); if (f === 'rbp') { rbp = null; } else if (CALLEE_SAVED.has(f)) { st.delete(f); } else put(f, { k: 'sym', name: 'stack_value' }, 8); }
          if (sp !== null) sp += ctx.bits / 8;
          break;
        }
        case 'leave': sp = rbp !== null ? rbp + ctx.bits / 8 : null; rbp = null; break;
        case 'call': {
          let target: Ex;
          if (ins.opKind(0) === OpKind.Memory) { const m = memAddr(); const imp = m.abs !== undefined ? ctx.an.importAt.get(m.abs) : undefined; target = imp ? { k: 'sym', name: cName(imp.name) } : m.abs !== undefined ? symbolize(ctx, BigInt(m.abs), 8) : { k: 'load', a: m.e, size: ctx.bits / 8 }; }
          else target = readOp(0);
          doCall(target, ins.opKind(0) === OpKind.NearBranch64 || ins.opKind(0) === OpKind.NearBranch32 ? Number(ins.nearBranchTarget) : undefined);
          if (target.k === 'sym' && NO_RETURN.test(target.name)) { end = { kind: 'stop', why: `${target.name} does not return` }; }
          break;
        }
        case 'ret': case 'retf': {
          const fam = ctx.bits === 64 ? 'rax' : 'rax';
          end = { kind: 'ret', e: st.has(fam) || uses.has(fam) ? get(fam) : { k: 'reg', r: fam } }; uses.add('rax?');
          break;
        }
        case 'jmp': {
          if (flow === FlowControl.UnconditionalBranch) {
            const to = Number(ins.nearBranchTarget);
            if (ctx.blockSet.has(to)) { end = { kind: 'jump', to }; break; }
            // A jump out of the function: a tail call.
            doCall(symbolize(ctx, BigInt(to), 8), to); end = { kind: 'ret', e: get('rax') }; break;
          }
          if (cases && cases.length) { end = { kind: 'switch', e: lastIndex ?? { k: 'sym', name: 'switch_index' }, cases }; break; }
          // A jump through an import slot or a function pointer at the end: a tail call.
          let target: Ex;
          if (ins.opKind(0) === OpKind.Memory) { const m = memAddr(); const imp = m.abs !== undefined ? ctx.an.importAt.get(m.abs) : undefined; target = imp ? { k: 'sym', name: cName(imp.name) } : { k: 'load', a: m.e, size: ctx.bits / 8 }; }
          else target = readOp(0);
          doCall(target); end = { kind: 'ret', e: get('rax') }; break;
        }
        case 'hlt': case 'ud2': end = { kind: 'stop', why: mn }; break;
        default:
          if (flow === FlowControl.ConditionalBranch && cc) { end = { kind: 'cond', c: cond(cc), taken: Number(ins.nearBranchTarget), fall: Number(ins.ip) + ins.length }; break; }
          if (mn.startsWith('set') && cc) { writeOp(0, { k: 'tern', c: cond(cc), a: num(1), b: num(0) }); break; }
          if (mn.startsWith('cmov') && cc) { writeOp(0, { k: 'tern', c: cond(cc), a: readOp(1), b: readOp(0) }); break; }
          if ((mn.startsWith('stos') || mn.startsWith('movs')) && (ins.hasRepPrefix || ins.hasRepePrefix)) {
            settle(); stmts.push({ k: 'expr', e: { k: 'call', f: { k: 'sym', name: mn.startsWith('stos') ? 'memset' : 'memcpy' }, args: mn.startsWith('stos') ? [get('rdi'), get('rax'), get('rcx')] : [get('rdi'), get('rsi'), get('rcx')] } }); break;
          }
          // Not translated: shown as the instruction itself; its destination becomes unknown.
          stmts.push({ k: 'note', text: `${mn}` });
          if (ins.opCount > 0 && ins.opKind(0) === OpKind.Register) { const [f, w] = family(regName(ins.opRegister(0))); if (f !== 'rsp') put(f, { k: 'sym', name: `${mn}(${f})` }, w); }
          flags = null;
      }
      if (end) break;
    }
  } finally { ins.free(); d.free(); }
  if (!end) end = b.edges.length ? { kind: 'jump', to: b.edges[0].to } : { kind: 'stop', why: 'end of code' };
  const defs = new Map<string, Ex>(); for (const [f, v] of st) if (!(v.k === 'reg' && v.r === f)) defs.set(f, v);
  return { argOut: argWritten, stmts, end, uses, defs, defWidth, spOut: sp, rbpOut: rbp };
}
/** How many arguments common library functions take (others: the registers set before the call). */
const KNOWN_ARGS: Record<string, number> = {
  __errno_location: 0, abort: 0, __stack_chk_fail: 0, getpid: 0, rand: 0, getchar: 0, GetLastError: 0, GetCurrentProcess: 0, GetCurrentThreadId: 0, GetTickCount: 0,
  malloc: 1, free: 1, strlen: 1, strdup: 1, puts: 1, exit: 1, _exit: 1, close: 1, fclose: 1, fileno: 1, isatty: 1, getenv: 1, atoi: 1, atol: 1, textdomain: 1, __fpending: 1, fflush: 1, time: 1, localtime: 1, gmtime: 1, closedir: 1, readdir: 1, opendir: 1, tolower: 1, toupper: 1, putchar: 1, ExitProcess: 1, CloseHandle: 1, LoadLibraryA: 1, LoadLibraryW: 1, Sleep: 1, srand: 1, strerror: 1, perror: 1, __cxa_atexit: 3,
  calloc: 2, realloc: 2, strcmp: 2, strcpy: 2, strcat: 2, strchr: 2, strrchr: 2, strstr: 2, fopen: 2, fputs: 2, setlocale: 2, bindtextdomain: 2, signal: 2, fputc: 2, putc: 2, stat: 2, lstat: 2, fstat: 2, kill: 2, GetProcAddress: 2, strtok: 2, dup2: 2, access: 2,
  memcpy: 3, memmove: 3, memset: 3, memcmp: 3, strncmp: 3, strncpy: 3, read: 3, write: 3, lseek: 3, ioctl: 3, dcgettext: 3, strtol: 3, strtoul: 3, strtoll: 3, strtoull: 3, memchr: 3, fgets: 3, open: 3, mbrtowc: 4, fwrite: 4, fread: 4, qsort: 4,
};
const NO_RETURN = /^(exit|_exit|_Exit|abort|__stack_chk_fail|__assert_fail|__cxa_throw|_Unwind_Resume|longjmp|siglongjmp|err|errx|ExitProcess|ExitThread|__fortify_fail|__chk_fail|quick_exit|pthread_exit|_invalid_parameter_noinfo_noreturn|RaiseFailFastException)$/;
function hasLoadOrCall(e: Ex): boolean {
  switch (e.k) { case 'load': case 'call': return true; case 'bin': return hasLoadOrCall(e.a) || hasLoadOrCall(e.b); case 'un': return hasLoadOrCall(e.a); case 'tern': return hasLoadOrCall(e.c) || hasLoadOrCall(e.a) || hasLoadOrCall(e.b); default: return false; }
}
function regsIn(e: Ex, out = new Set<string>()): Set<string> {
  switch (e.k) { case 'reg': out.add(e.r); break; case 'load': regsIn(e.a, out); break; case 'bin': regsIn(e.a, out); regsIn(e.b, out); break; case 'un': regsIn(e.a, out); break; case 'call': regsIn(e.f, out); e.args.forEach((x) => regsIn(x, out)); break; case 'tern': regsIn(e.c, out); regsIn(e.a, out); regsIn(e.b, out); break; }
  return out;
}

// ── The whole function ──────────────────────────────────────────────────────

export interface Decompiled { name: string; code: string; params: number; blocks: number; gotos: number; notes: string[] }

function liftAll(an: Analysis, fnAddr: number, nameAt: (a: number) => string | undefined, estimate: boolean) {
  const img = an.img; const fn = an.functions.get(fnAddr);
  if (!fn) throw new Error(`No function at 0x${fnAddr.toString(16)}.`);
  if (img.arch !== 'x86') throw new Error(`The built-in decompiler reads x86 and x86-64 code; this program is ${img.arch}. Use the disassembly or Ghidra.`);
  if (fn.isImport) throw new Error(`${fn.name} is an imported function (its code is in another library).`);
  const name = cName(nameAt(fn.addr) ?? fn.name);
  const ctx: Ctx = { img, an, fn, bits: img.bits, win: img.format === 'pe', nameAt, temps: new Map(), locals: new Map(), paramWidth: new Map(), blockSet: new Set(fn.blocks.map((b) => b.start)), params32: new Set(), tempN: 0, estimate, argRegs: img.bits === 64 ? (img.format === 'pe' ? WIN64_ARGS : SYSV_ARGS) : [] };
  // Blocks that start another function or an import stub are reached by a tail call, not part of this function.
  const own = fn.blocks.filter((b) => b.start === fn.addr || !(an.functions.has(b.start) || an.importAt.has(b.start)));
  const blocks = new Map(own.map((b) => [b.start, b])); const order = [...own].sort((a, b) => a.start - b.start);
  ctx.blockSet = new Set(blocks.keys());
  if (blocks.size > 3000) throw new Error(`${name} has ${blocks.size} blocks; the built-in decompiler stops at 3000. Use the disassembly or Ghidra.`);

  // Stack offsets flow from the entry block to the rest.
  const spIn = new Map<number, number | null>([[fn.addr, 0]]); const rbpIn = new Map<number, number | null>([[fn.addr, null]]); const argIn = new Map<number, Set<string>>();
  const lifted = new Map<number, Lifted>(); const queue = [fn.addr]; const seen = new Set<number>();
  while (queue.length) {
    const a = queue.shift()!; if (seen.has(a) || !blocks.has(a)) continue; seen.add(a);
    const b = blocks.get(a)!; const L = liftBlock(ctx, b, spIn.get(a) ?? null, rbpIn.get(a) ?? null, b.cases, argIn.get(a));
    lifted.set(a, L);
    for (const s of succOf(L.end, b)) { if (!spIn.has(s)) { spIn.set(s, L.spOut); rbpIn.set(s, L.rbpOut); argIn.set(s, new Set(L.argOut)); } else { const prev = argIn.get(s); if (prev) for (const r of [...prev]) if (!L.argOut.has(r)) prev.delete(r); } queue.push(s); }
  }
  for (const b of order) if (!lifted.has(b.start)) lifted.set(b.start, liftBlock(ctx, b, null, null, b.cases));

  // Register liveness: which values a block leaves for the blocks after it.
  const succ = new Map(order.map((b) => [b.start, succOf(lifted.get(b.start)!.end, b).filter((s) => blocks.has(s))]));
  const liveIn = new Map<number, Set<string>>(order.map((b) => [b.start, new Set<string>()]));
  const solve = (retUses: boolean) => {
    const condUses = (L: Lifted) => { const s = new Set<string>(); const e = L.end; if (e.kind === 'cond') regsIn(e.c, s); if (e.kind === 'switch') regsIn(e.e, s); if (retUses && e.kind === 'ret' && e.e) regsIn(e.e, s); return s; };
    for (const b of order) liveIn.set(b.start, new Set());
    let changed = true; let rounds = 0;
    while (changed && rounds++ < 200) {
      changed = false;
      for (const b of [...order].reverse()) {
        const L = lifted.get(b.start)!; const out = new Set<string>(); for (const s of succ.get(b.start)!) for (const r of liveIn.get(s)!) out.add(r);
        const inn = new Set<string>([...L.uses, ...condUses(L)]); for (const r of out) if (!L.defs.has(r)) inn.add(r);
        inn.delete('rax?');
        if (inn.size !== liveIn.get(b.start)!.size) { liveIn.set(b.start, inn); changed = true; }
      }
    }
  };
  solve(true);
  // A function that returns nothing (its return reads rax it never set): its returns read no register.
  const voidFn = liveIn.get(fn.addr)!.has('rax');
  if (voidFn) solve(false);
  const liveOut = (a: number) => { const out = new Set<string>(); for (const s of succ.get(a) ?? []) for (const r of liveIn.get(s)!) out.add(r); return out; };

  // Parameters: argument registers whose value the function reads before setting (64-bit); stack slots above the return address (32-bit).
  const entryLive = liveIn.get(fn.addr)!; let nParams = 0;
  if (img.bits === 64) ctx.argRegs.forEach((r, i) => { if (entryLive.has(r)) nParams = i + 1; });
  else nParams = ctx.params32.size ? Math.max(...ctx.params32) / 4 : 0;
  const paramName = new Map<string, string>(); if (img.bits === 64) ctx.argRegs.slice(0, nParams).forEach((r, i) => paramName.set(r, `param_${i + 1}`));
  const returnsValue = !voidFn && order.some((b) => lifted.get(b.start)!.end.kind === 'ret');
  const raxWidth = Math.max(4, ...[...lifted.values()].map((L) => L.defWidth.get('rax') ?? 0));
  return { img, fn, name, ctx, order, blocks, lifted, succ, liveIn, liveOut, nParams, paramName, returnsValue, raxWidth };
}

/** How many register parameters a function in this program takes (cached; used to give calls their arguments). */
const paramCache = new WeakMap<Analysis, Map<number, number | undefined>>();
function paramCount(an: Analysis, addr: number): number | undefined {
  let m = paramCache.get(an); if (!m) paramCache.set(an, (m = new Map()));
  if (m.has(addr)) return m.get(addr);
  m.set(addr, undefined); // while it is worked out (recursion)
  let n: number | undefined;
  try { const f = an.functions.get(addr); if (f && !f.isImport && f.blocks.length <= 400) n = liftAll(an, addr, () => undefined, true).nParams; } catch { n = undefined; }
  m.set(addr, n); return n;
}

export function decompileFunction(an: Analysis, fnAddr: number, nameAt: (a: number) => string | undefined): Decompiled {
  const { img, fn, name, ctx, order, blocks, lifted, succ, liveOut, nParams, paramName, returnsValue, raxWidth } = liftAll(an, fnAddr, nameAt, false);

  // Each block's statements, plus the values it hands on.
  const regVars = new Set<string>();
  const body = new Map<number, St[]>(); const ends = new Map<number, End>();
  for (const b of order) {
    const L = lifted.get(b.start)!; const out = liveOut(b.start); const stmts = [...L.stmts]; let end = L.end;
    const assigned: [string, Ex][] = [...L.defs].filter(([f, v]) => out.has(f) && f !== 'rsp' && !(v.k === 'sym' && /^unaff_|^stack_value/.test(v.name)));
    // Hand-on values are all computed from the registers as they were before any is set: they are set in an order
    // that keeps that true, and an old value still needed later is copied first.
    const setNow = new Set(assigned.map(([f]) => f));
    const newTemp = (src: Ex): Ex => { const t = `t${++ctx.tempN}`; ctx.temps.set(t, 8); stmts.push({ k: 'set', dst: { k: 'var', name: t }, src }); return { k: 'var', name: t }; };
    // The branch condition reads the old values: written with the new names where it matches them exactly, kept in a copy otherwise.
    const cond0 = end.kind === 'cond' ? end.c : end.kind === 'switch' ? end.e : undefined;
    let cond1: Ex | undefined;
    if (cond0) {
      let r = cond0; for (const [f, v] of assigned) if (!(v.k === 'reg' && v.r === f)) r = replace(r, v, { k: 'var', name: `@${f}` });
      const stale = [...regsIn(r)].some((x) => setNow.has(x) && !assigned.some(([f, v]) => f === x && v.k === 'reg' && v.r === x));
      if (stale) cond1 = assigned.length ? newTemp(cond0) : cond0;
      else { cond1 = r; for (const [f] of assigned) cond1 = replace(cond1, { k: 'var', name: `@${f}` }, { k: 'reg', r: f }); }
    }
    const left = assigned.map(([f, v]) => ({ f, v }));
    while (left.length) {
      let i = left.findIndex((x) => !left.some((y) => y !== x && regsIn(y.v).has(x.f)));
      if (i < 0) { // a cycle: keep the old value of the first one
        i = 0; const old = newTemp({ k: 'reg', r: left[0].f });
        for (const y of left) if (y !== left[0]) y.v = replace(y.v, { k: 'reg', r: left[0].f }, old);
      }
      const { f, v } = left.splice(i, 1)[0];
      if (!(v.k === 'reg' && v.r === f)) { regVars.add(f); stmts.push({ k: 'set', dst: { k: 'reg', r: f }, src: v }); }
    }
    if (cond1 && end.kind === 'cond') end = { ...end, c: cond1 }; else if (cond1 && end.kind === 'switch') end = { ...end, e: cond1 };
    body.set(b.start, stmts); ends.set(b.start, end);
  }

  // Blocks with nothing in them that only jump on are passed through.
  const fwd = new Map<number, number>();
  for (const b of order) { const e = ends.get(b.start)!; if (b.start !== fn.addr && !body.get(b.start)!.length && e.kind === 'jump' && e.to !== b.start) fwd.set(b.start, e.to); }
  const through = (t: number) => { let n = 0; while (fwd.has(t) && n++ < 50) t = fwd.get(t)!; return t; };
  if (fwd.size) {
    for (const b of order) {
      const e = ends.get(b.start)!;
      if (e.kind === 'cond') ends.set(b.start, { ...e, taken: through(e.taken), fall: through(e.fall) });
      else if (e.kind === 'jump') ends.set(b.start, { ...e, to: through(e.to) });
      else if (e.kind === 'switch') ends.set(b.start, { ...e, cases: e.cases.map(through) });
      succ.set(b.start, [...new Set(succ.get(b.start)!.map(through))]);
    }
    for (const a of fwd.keys()) { succ.delete(a); body.delete(a); ends.delete(a); }
  }
  const kept0 = order.filter((b) => !fwd.has(b.start));
  // Two tests in a row that share a target are one condition: `a && b`, `a || b`.
  const gone = new Set<number>();
  for (let changed2 = true, n2 = 0; changed2 && n2 < 1000; n2++) {
    changed2 = false;
    const preds = new Map<number, number[]>(); for (const b of kept0) if (!gone.has(b.start)) for (const t of succ.get(b.start) ?? []) { const l = preds.get(t) ?? []; l.push(b.start); preds.set(t, l); }
    for (const b of kept0) {
      if (gone.has(b.start)) continue; const A = ends.get(b.start)!; if (A.kind !== 'cond') continue;
      for (const [side, other] of [[A.fall, A.taken], [A.taken, A.fall]] as const) {
        const B = ends.get(side); if (!B || B.kind !== 'cond' || side === b.start || body.get(side)!.length || (preds.get(side) ?? []).length !== 1) continue;
        let c: Ex | undefined, T = 0, F = 0;
        const viaFall = side === A.fall; // A: if c1 → other, else → B
        if (viaFall && B.taken === other) { c = { k: 'bin', op: '||', a: A.c, b: B.c }; T = other; F = B.fall; }
        else if (viaFall && B.fall === other) { c = { k: 'bin', op: '||', a: A.c, b: negate(B.c) }; T = other; F = B.taken; }
        else if (!viaFall && B.fall === other) { c = { k: 'bin', op: '&&', a: A.c, b: B.c }; T = B.taken; F = other; }
        else if (!viaFall && B.taken === other) { c = { k: 'bin', op: '&&', a: A.c, b: negate(B.c) }; T = B.fall; F = other; }
        if (!c || T === F) continue;
        ends.set(b.start, { kind: 'cond', c, taken: T, fall: F }); succ.set(b.start, [T, F]); gone.add(side); succ.delete(side); changed2 = true; break;
      }
      if (changed2) break;
    }
  }
  const kept = kept0.filter((b) => !gone.has(b.start));
  // Structure the control flow.
  const S = new Structurer(fn.addr, kept.map((b) => b.start), succ, body, ends);
  const tree = returnsIntoBranches(inlineTemps(tidy(dropLabels(S.run(), S.labels))));
  // Output.
  const P = new Printer(paramName, img.bits, returnsValue); collectReads(tree, P.uses);
  const lines: string[] = [];
  const rets: Ex[] = []; const gather = (l: St[]) => { for (const x of l) { if (x.k === 'ret' && x.e) rets.push(x.e); else if (x.k === 'if') { gather(x.then); gather(x.else); } else if (x.k === 'loop') gather(x.body); else if (x.k === 'switch') x.cases.forEach((c) => gather(c.body)); } }; gather(tree);
  const allStrings = rets.length > 0 && rets.every((e) => e.k === 'sym' && e.name.startsWith('"'));
  const retType = !returnsValue ? 'void' : allStrings ? 'const char *' : raxWidth >= 8 ? 'long' : 'int';
  const params = img.bits === 64 ? ctx.argRegs.slice(0, nParams).map((r, i) => `${typeOf(ctx.paramWidth.get(r) ?? 8)} param_${i + 1}`) : Array.from({ length: nParams }, (_, i) => `int param_${i + 1}`);
  lines.push(`${retType} ${name}(${params.join(', ') || 'void'})`, '{');
  const decl: string[] = [];
  const used0 = new Set<string>(); collectNames(tree, used0);
  for (const [off, sz] of [...ctx.locals].sort((a, b) => a[0] - b[0]).filter(([o]) => used0.has(`local_${(-o).toString(16)}`))) decl.push(`  ${typeOf(sz)} local_${(-off).toString(16)};`);
  const used = new Set<string>(); collectNames(tree, used);
  for (const r of [...regVars].filter((r) => !paramName.has(r) && used.has(r)).sort()) decl.push(`  long ${P.regName(r)};`);
  for (const t of [...ctx.temps.keys()].filter((t) => P.uses.has(t))) decl.push(`  long ${t};`);
  lines.push(...decl); if (decl.length) lines.push('');
  const last = tree[tree.length - 1]; P.block(!returnsValue && last?.k === 'ret' ? tree.slice(0, -1) : tree, 1, lines, S.labels);
  lines.push('}');
  const notes: string[] = []; if (S.gotos) notes.push(`${S.gotos} jump(s) could not be structured and are shown as goto.`);
  return { name, code: lines.join('\n'), params: nParams, blocks: order.length, gotos: S.gotos, notes };
}

function succOf(e: End, b: Block): number[] {
  switch (e.kind) { case 'cond': return [e.taken, e.fall]; case 'jump': return [e.to]; case 'switch': return [...new Set(e.cases)]; default: return b.edges.length && e.kind !== 'ret' && e.kind !== 'stop' ? b.succ : []; }
}
function replace(e: Ex, from: Ex, to: Ex): Ex {
  if (eq(e, from)) return to;
  switch (e.k) {
    case 'load': return { ...e, a: replace(e.a, from, to) };
    case 'bin': return { ...e, a: replace(e.a, from, to), b: replace(e.b, from, to) };
    case 'un': return { ...e, a: replace(e.a, from, to) };
    case 'call': return { ...e, f: replace(e.f, from, to), args: e.args.map((x) => replace(x, from, to)) };
    case 'tern': return { ...e, c: replace(e.c, from, to), a: replace(e.a, from, to), b: replace(e.b, from, to) };
    default: return e;
  }
}
const typeOf = (sz: number) => (sz === 1 ? 'char' : sz === 2 ? 'short' : sz === 4 ? 'int' : sz === 16 ? 'double' : 'long');

// ── Structuring ─────────────────────────────────────────────────────────────

class Structurer {
  labels = new Set<number>(); gotos = 0;
  private emitted = new Set<number>();
  private ipdom = new Map<number, number | undefined>();
  private loops = new Map<number, { nodes: Set<number>; follow?: number }>();
  private rpo = new Map<number, number>();
  constructor(private entry: number, private nodes: number[], private succ: Map<number, number[]>, private body: Map<number, St[]>, private ends: Map<number, End>) {
    this.postDominators(); this.findLoops();
    const seen = new Set<number>(); const post: number[] = [];
    const stack: [number, number][] = [[entry, 0]]; seen.add(entry);
    while (stack.length) { const top = stack[stack.length - 1]; const ss = this.succ.get(top[0]) ?? []; if (top[1] < ss.length) { const n = ss[top[1]++]; if (!seen.has(n) && this.succ.has(n)) { seen.add(n); stack.push([n, 0]); } } else { post.push(top[0]); stack.pop(); } }
    post.reverse().forEach((n, i) => this.rpo.set(n, i));
  }
  private small(n: number) { const e = this.ends.get(n); return !!e && (e.kind === 'ret' || e.kind === 'stop') && (this.body.get(n)?.length ?? 99) <= 4; }
  /** Where two branches meet when they have no common post-dominator (one of them leaves the function): the first block both reach. */
  private meet(a: number, b: number, c: { header?: number; follow?: number; nodes?: Set<number> }): number | undefined {
    const reach = (s: number) => { const r = new Set<number>(); const st = [s]; while (st.length) { const x = st.pop()!; if (r.has(x) || x === c.header || x === c.follow || !this.succ.has(x) || (c.nodes && !c.nodes.has(x))) continue; r.add(x); st.push(...this.succ.get(x)!); } return r; };
    const ra = reach(a), rb = reach(b);
    const both = [...ra].filter((x) => rb.has(x) && !this.small(x) && !this.emitted.has(x));
    if (!both.length) return undefined;
    return both.sort((x, y) => (this.rpo.get(x) ?? 1e9) - (this.rpo.get(y) ?? 1e9))[0];
  }
  private postDominators() {
    const EXIT = -1; const all = [...this.nodes, EXIT]; const pdom = new Map<number, Set<number>>();
    for (const n of all) pdom.set(n, new Set(n === EXIT ? [EXIT] : all));
    let changed = true; let rounds = 0;
    while (changed && rounds++ < 500) {
      changed = false;
      for (const n of [...this.nodes].reverse()) {
        const ss = this.succ.get(n)!; const outs = ss.length ? ss : [EXIT];
        let inter = null as Set<number> | null;
        for (const s of outs) { const p = pdom.get(s) ?? new Set([EXIT]); inter = inter ? new Set([...inter].filter((x) => p.has(x))) : new Set(p); }
        inter!.add(n);
        if (inter!.size !== pdom.get(n)!.size) { pdom.set(n, inter!); changed = true; }
      }
    }
    for (const n of this.nodes) {
      const cand = [...pdom.get(n)!].filter((x) => x !== n && x !== EXIT);
      // The immediate one: post-dominated by all the others.
      const imm = cand.find((c) => cand.every((o) => o === c || pdom.get(c)!.has(o)));
      this.ipdom.set(n, imm);
    }
  }
  private findLoops() {
    // Dominators (entry first) to find back edges.
    const dom = new Map<number, Set<number>>(); const all = new Set(this.nodes);
    for (const n of this.nodes) dom.set(n, n === this.entry ? new Set([n]) : new Set(all));
    const preds = new Map<number, number[]>(this.nodes.map((n) => [n, []]));
    for (const n of this.nodes) for (const s of this.succ.get(n)!) preds.get(s)?.push(n);
    let changed = true; let rounds = 0;
    while (changed && rounds++ < 500) {
      changed = false;
      for (const n of this.nodes) {
        if (n === this.entry) continue; const ps = preds.get(n)!; if (!ps.length) continue;
        let inter = null as Set<number> | null; for (const p of ps) { const d = dom.get(p)!; inter = inter ? new Set([...inter].filter((x) => d.has(x))) : new Set(d); }
        inter!.add(n); if (inter!.size !== dom.get(n)!.size) { dom.set(n, inter!); changed = true; }
      }
    }
    for (const n of this.nodes) for (const h of this.succ.get(n)!) {
      if (!dom.get(n)?.has(h)) continue; // a back edge n → h
      const L = this.loops.get(h) ?? { nodes: new Set([h]) }; const stack = [n];
      while (stack.length) { const x = stack.pop()!; if (L.nodes.has(x)) continue; L.nodes.add(x); for (const p of preds.get(x) ?? []) stack.push(p); }
      this.loops.set(h, L);
    }
    for (const [h, L] of this.loops) {
      const exits = [...L.nodes].flatMap((x) => this.succ.get(x)!.filter((s) => !L.nodes.has(s)));
      const ip = this.ipdom.get(h); L.follow = ip !== undefined && !L.nodes.has(ip) ? ip : exits.sort((a, b) => a - b)[0];
    }
  }
  run(): St[] { return this.seq(this.entry, undefined, {}); }
  private jumpTo(t: number, stop: number | undefined, c: { header?: number; follow?: number }): St[] | null {
    if (t === c.header) return [{ k: 'continue' }];
    if (t === c.follow) return [{ k: 'break' }];
    if (t === stop) return [];
    return null;
  }
  private seq(start: number | undefined, stop: number | undefined, c: { header?: number; follow?: number; nodes?: Set<number> }): St[] {
    const out: St[] = []; let b = start;
    while (b !== undefined && b !== stop) {
      if (!this.body.has(b)) { this.labels.add(b); this.gotos++; out.push({ k: 'goto', label: b }); break; }
      if (this.emitted.has(b)) {
        // A short block that ends the function is written again rather than jumped to.
        const e = this.ends.get(b)!; if ((e.kind === 'ret' || e.kind === 'stop') && this.body.get(b)!.length <= 4) { out.push(...this.body.get(b)!, e.kind === 'ret' ? { k: 'ret', e: e.e } : { k: 'note', text: e.why }); break; }
        this.labels.add(b); this.gotos++;out.push({ k: 'goto', label: b }); break;
      }
      if (c.nodes && !c.nodes.has(b) && b !== c.follow) { this.labels.add(b); this.gotos++; out.push({ k: 'goto', label: b }); break; }
      const loop = this.loops.get(b);
      if (loop && c.header !== b) {
        const inner = { header: b, follow: loop.follow, nodes: loop.nodes };
        const bodyS = this.blockAndEnd(b, b, inner, true);
        out.push({ k: 'loop', body: bodyS });
        b = loop.follow; continue;
      }
      const r = this.blockAndEnd(b, stop, c, false);
      out.push(...r.filter((x) => x.k !== 'label' || true));
      const nx = (r as St[] & { next?: number }).next; b = nx;
      if (nx === undefined) break;
    }
    return out;
  }
  /** One block's statements and its ending; `next` (on the returned array) is where straight-line code continues. */
  private blockAndEnd(b: number, stop: number | undefined, c: { header?: number; follow?: number; nodes?: Set<number> }, isLoopHead: boolean): St[] & { next?: number } {
    this.emitted.add(b);
    const out: St[] & { next?: number } = [{ k: 'label', label: b }, ...this.body.get(b)!];
    const e = this.ends.get(b)!;
    const go = (t: number, merge: number | undefined): St[] => this.jumpTo(t, merge, c) ?? this.seq(t, merge ?? c.header, c);
    const finish = (next: number | undefined) => {
      if (isLoopHead) { if (next !== undefined) out.push(...(this.jumpTo(next, undefined, c) ?? this.seq(next, c.header, c))); return out; }
      if (next === undefined) return out;
      const j = this.jumpTo(next, stop, c); if (j) { out.push(...j); return out; }
      out.next = next; return out;
    };
    switch (e.kind) {
      case 'ret': out.push({ k: 'ret', e: e.e }); return out;
      case 'stop': out.push({ k: 'note', text: e.why }); return out;
      case 'jump': return finish(e.to);
      case 'cond': {
        let merge = this.ipdom.get(b); if (c.nodes && merge !== undefined && !c.nodes.has(merge) && merge !== c.follow) merge = undefined;
        if (merge === c.header || merge === c.follow) merge = undefined;
        if (merge === undefined) merge = this.meet(e.taken, e.fall, c);
        const thenS = e.taken === merge ? [] : go(e.taken, merge); const elseS = e.fall === merge ? [] : go(e.fall, merge);
        out.push(thenS.length || !elseS.length ? { k: 'if', c: e.c, then: thenS, else: elseS } : { k: 'if', c: negate(e.c), then: elseS, else: [] });
        return finish(merge);
      }
      case 'switch': {
        let merge = this.ipdom.get(b); if (c.nodes && merge !== undefined && !c.nodes.has(merge)) merge = undefined;
        const byTarget = new Map<number, number[]>(); e.cases.forEach((t, i) => { const l = byTarget.get(t) ?? []; l.push(i); byTarget.set(t, l); });
        const cases = [...byTarget].sort((x, y) => x[1][0] - y[1][0]).map(([t, vals]) => ({ vals, body: t === merge ? [{ k: 'break' } as St] : [...(this.jumpTo(t, merge, c) ?? this.seq(t, merge, c)), { k: 'break' } as St] }));
        out.push({ k: 'switch', e: e.e, cases });
        return finish(merge);
      }
    }
  }
}

/** Readability passes: while/do-while from loop shapes, empty branches, a trailing continue. */
/** True when a statement always leaves (every branch ends in return, break, continue or goto). */
function neverFalls(x: St): boolean {
  const ends = (l: St[]): boolean => { const t = l[l.length - 1]; return !!t && (t.k === 'ret' || t.k === 'goto' || t.k === 'break' || t.k === 'continue' || neverFalls(t)); };
  if (x.k === 'if') return x.else.length > 0 && ends(x.then) && ends(x.else);
  return false;
}
function tidy(list: St[]): St[] {
  const out: St[] = [];
  const cut = list.findIndex((x) => x.k === 'ret' || x.k === 'break' || x.k === 'continue' || x.k === 'goto' || neverFalls(x));
  if (cut >= 0 && cut < list.length - 1 && !list.slice(cut + 1).some((x) => x.k === 'label')) list = list.slice(0, cut + 1);
  for (let s of list) {
    if (s.k === 'if' && s.else.length && s.then.length && ['break', 'continue', 'ret', 'goto'].includes(s.then[s.then.length - 1].k) && !(s.else.length === 1 && s.else[0].k === 'switch')) {
      const t = tidy(s.then), e = tidy(s.else);
      if (!(e.length && ['ret'].includes(e[e.length - 1].k) && t[t.length - 1].k === 'ret')) { out.push({ k: 'if', c: s.c, then: t, else: [] }, ...e); continue; }
    }
    if (s.k === 'if') { s = { ...s, then: tidy(s.then), else: tidy(s.else) }; if (!s.then.length && s.else.length) s = { k: 'if', c: negate(s.c), then: s.else, else: [] }; if (!s.then.length && !s.else.length) continue; }
    if (s.k === 'switch') s = { ...s, cases: s.cases.map((x) => ({ ...x, body: tidy(x.body) })) };
    // if (i > N) D else switch (i) { 0…N }  →  switch (i) { …; default: D }
    if (s.k === 'if') {
      const sw = (l: St[]) => (l.length === 1 && l[0].k === 'switch' ? l[0] : undefined);
      const fold = (c: Ex, dflt: St[], w: Extract<St, { k: 'switch' }>) => {
        if (c.k !== 'bin' || (c.op !== '>' && c.op !== '>=') || c.b.k !== 'num' || !eq(c.a, w.e)) return undefined;
        const max = Math.max(...w.cases.flatMap((x) => x.vals.filter((v): v is number => typeof v === 'number')));
        if (Number(c.b.v) !== (c.op === '>' ? max : max + 1)) return undefined;
        const d = dflt.length && ['break', 'continue', 'ret', 'goto'].includes(dflt[dflt.length - 1].k) ? dflt : [...dflt, { k: 'break' } as St];
        return { ...w, cases: [...w.cases, { vals: ['default' as const], body: d }] } as St;
      };
      const a = sw(s.else) && fold(s.c, s.then, sw(s.else)!); const b = !a && sw(s.then) ? fold(negate(s.c), s.else, sw(s.then)!) : undefined;
      if (a || b) s = (a || b)!;
    }
    if (s.k === 'loop') {
      let body = tidy(s.body);
      while (body.length && body[body.length - 1].k === 'continue') body = body.slice(0, -1);
      { const L2 = body[body.length - 1], P2 = body[body.length - 2];
        if (L2?.k === 'break' && P2?.k === 'if' && !P2.else.length && P2.then.length === 1 && P2.then[0].k === 'continue') body = [...body.slice(0, -2), { k: 'if', c: negate(P2.c), then: [{ k: 'break' }], else: [] }]; }
      // while (c) { … }: the loop starts by leaving when !c.
      const firstReal = body.findIndex((x) => x.k !== 'label');
      let f = body[firstReal];
      const onlyLabelsBefore = body.slice(0, firstReal).every((x) => x.k === 'label');
      if (f && onlyLabelsBefore && f.k === 'if' && f.else.length === 1 && f.else[0].k === 'break' && f.then.length) {
        // if (c) { … } else break;  →  while (c) { … }
        let then = f.then; while (then.length && then[then.length - 1].k === 'continue') then = then.slice(0, -1);
        out.push({ k: 'loop', c: f.c, body: tidy([...body.slice(0, firstReal), ...then, ...body.slice(firstReal + 1)]) }); continue;
      }
      if (f && onlyLabelsBefore && f.k === 'if' && f.then.length === 1 && f.then[0].k === 'break' && f.else.length) {
        f = { k: 'if', c: f.c, then: f.then, else: [] }; body = [...body.slice(0, firstReal), f, ...(body[firstReal] as Extract<St, { k: 'if' }>).else, ...body.slice(firstReal + 1)];
      }
      if (f && f.k === 'if' && f.then.length === 1 && f.then[0].k === 'break' && !f.else.length && body.slice(0, firstReal).every((x) => x.k === 'label')) {
        s = { k: 'loop', c: negate(f.c), body: [...body.slice(0, firstReal), ...body.slice(firstReal + 1)] };
      } else {
        // do { … } while (c): the loop ends by going round again when c.
        const last = body[body.length - 1];
        if (last && last.k === 'if' && last.then.length === 1 && last.then[0].k === 'continue' && !last.else.length) s = { k: 'loop', c: last.c, post: true, body: [...body.slice(0, -1)] };
        else if (last && last.k === 'if' && last.then.length === 1 && last.then[0].k === 'break' && last.else.length === 0) s = { k: 'loop', c: negate(last.c), post: true, body: body.slice(0, -1) };
        else s = { k: 'loop', body };
      }
    }
    out.push(s);
  }
  return out;
}
function dropLabels(list: St[], keep: Set<number>): St[] {
  return list.filter((s) => s.k !== 'label' || keep.has(s.label)).map((s) => s.k === 'if' ? { ...s, then: dropLabels(s.then, keep), else: dropLabels(s.else, keep) } : s.k === 'loop' ? { ...s, body: dropLabels(s.body, keep) } : s.k === 'switch' ? { ...s, cases: s.cases.map((c) => ({ ...c, body: dropLabels(c.body, keep) })) } : s);
}
/** A temporary used once, by the very next statement, is written into it: `r1 = f(x); rax = r1;` → `rax = f(x);`. */
function inlineTemps(tree: St[]): St[] {
  const counts = new Map<string, number>(); countReads(tree, counts);
  // A copied block repeats its temporaries: one read per copy still counts as used once.
  const sets = new Map<string, number>(); const countSets = (l: St[]) => { for (const x of l) { if (x.k === 'set' && x.dst.k === 'var') sets.set(x.dst.name, (sets.get(x.dst.name) ?? 0) + 1); if (x.k === 'if') { countSets(x.then); countSets(x.else); } else if (x.k === 'loop') countSets(x.body); else if (x.k === 'switch') x.cases.forEach((c) => countSets(c.body)); } }; countSets(tree);
  for (const [n, k] of sets) if (k > 1 && counts.get(n) === k) counts.set(n, 1);
  const isTemp = (n: string) => /^[rvt]\d+$/.test(n);
  const walk = (list: St[]): St[] => {
    const out: St[] = [];
    for (let s of list) {
      if (s.k === 'if') s = { ...s, then: walk(s.then), else: walk(s.else) };
      else if (s.k === 'loop') s = { ...s, body: walk(s.body) };
      else if (s.k === 'switch') s = { ...s, cases: s.cases.map((c) => ({ ...c, body: walk(c.body) })) };
      const prev = out[out.length - 1];
      if (prev && prev.k === 'set' && prev.dst.k === 'var' && isTemp(prev.dst.name) && counts.get(prev.dst.name) === 1) {
        const v: Ex = prev.dst; const into = (e: Ex) => replace(e, v, prev.src);
        let done: St | undefined;
        if (s.k === 'set' && reads(s.src, prev.dst.name)) done = { ...s, src: into(s.src) };
        else if (s.k === 'set' && s.dst.k === 'load' && reads(s.dst.a, prev.dst.name)) done = { ...s, dst: into(s.dst) };
        else if (s.k === 'ret' && s.e && reads(s.e, prev.dst.name)) done = { ...s, e: into(s.e) };
        else if (s.k === 'expr' && reads(s.e, prev.dst.name)) done = { ...s, e: into(s.e) };
        else if (s.k === 'if' && reads(s.c, prev.dst.name)) done = { ...s, c: into(s.c) };
        else if (s.k === 'switch' && reads(s.e, prev.dst.name)) done = { ...s, e: into(s.e) };
        if (done) { out[out.length - 1] = done; continue; }
      }
      out.push(s);
    }
    return out;
  };
  return walk(tree);
}
function reads(e: Ex, name: string): boolean { const c = new Map<string, number>(); countEx(e, c); return c.has(name); }
function countEx(e: Ex | undefined, c: Map<string, number>) {
  if (!e) return; const add = (n: string) => c.set(n, (c.get(n) ?? 0) + 1);
  switch (e.k) { case 'reg': add(e.r); break; case 'var': add(e.name); break; case 'load': countEx(e.a, c); break; case 'bin': countEx(e.a, c); countEx(e.b, c); break; case 'un': countEx(e.a, c); break; case 'call': countEx(e.f, c); e.args.forEach((x) => countEx(x, c)); break; case 'tern': countEx(e.c, c); countEx(e.a, c); countEx(e.b, c); break; }
}
function countReads(list: St[], c: Map<string, number>) {
  for (const s of list) {
    if (s.k === 'set') { if (s.dst.k === 'load') countEx(s.dst.a, c); countEx(s.src, c); } else if (s.k === 'expr') countEx(s.e, c); else if (s.k === 'ret') countEx(s.e, c);
    else if (s.k === 'if') { countEx(s.c, c); countReads(s.then, c); countReads(s.else, c); } else if (s.k === 'loop') { countEx(s.c, c); countEx(s.c, c); countReads(s.body, c); }
    else if (s.k === 'switch') { countEx(s.e, c); s.cases.forEach((x) => countReads(x.body, c)); }
  }
}
/** `if (c) { rax = a; } else { rax = b; } return rax;` → each branch returns its own value. */
function returnsIntoBranches(list: St[]): St[] {
  const out: St[] = [];
  for (let i = 0; i < list.length; i++) {
    let s = list[i];
    if (s.k === 'if') s = { ...s, then: returnsIntoBranches(s.then), else: returnsIntoBranches(s.else) };
    else if (s.k === 'loop') s = { ...s, body: returnsIntoBranches(s.body) };
    else if (s.k === 'switch') s = { ...s, cases: s.cases.map((c) => ({ ...c, body: returnsIntoBranches(c.body) })) };
    const next = list[i + 1];
    if (s.k === 'switch' && next && next.k === 'ret' && next.e?.k === 'reg' && s.cases.some((c) => c.vals.includes('default')) && s.cases.every((c) => caseSets(c.body, (next.e as { r: string }).r))) {
      const r = next.e.r; out.push({ ...s, cases: s.cases.map((c) => ({ ...c, body: c.body[c.body.length - 1].k === 'ret' ? c.body : retFrom(c.body.slice(0, -1), r) })) }); i++; continue;
    }
    if (s.k === 'if' && next && next.k === 'ret' && next.e?.k === 'reg' && s.else.length && endsSetting(s.then, next.e.r) && endsSetting(s.else, next.e.r)) {
      out.push({ ...s, then: retFrom(s.then, next.e.r), else: retFrom(s.else, next.e.r) }); i++; continue;
    }
    out.push(s);
  }
  return out;
}
function caseSets(l: St[], r: string): boolean { const last = l[l.length - 1]; if (last?.k === 'ret') return true; return last?.k === 'break' && endsSetting(l.slice(0, -1), r); }
function endsSetting(l: St[], r: string): boolean {
  const last = l[l.length - 1]; if (!last) return false;
  if (last.k === 'ret') return true;
  if (last.k === 'set' && last.dst.k === 'reg' && last.dst.r === r) return true;
  if (last.k === 'if') return !!last.else.length && endsSetting(last.then, r) && endsSetting(last.else, r);
  if (last.k === 'switch') return last.cases.some((c) => c.vals.includes('default')) && last.cases.every((c) => caseSets(c.body, r));
  return false;
}
function retFrom(l: St[], r: string): St[] {
  const last = l[l.length - 1];
  if (last.k === 'ret') return l;
  if (last.k === 'set') return [...l.slice(0, -1), { k: 'ret', e: last.src }];
  if (last.k === 'if') return [...l.slice(0, -1), { ...last, then: retFrom(last.then, r), else: retFrom(last.else, r) }];
  if (last.k === 'switch') return [...l.slice(0, -1), { ...last, cases: last.cases.map((c) => ({ ...c, body: c.body[c.body.length - 1].k === 'ret' ? c.body : retFrom(c.body.slice(0, -1), r) })) }];
  return l;
}
function collectNames(list: St[], out: Set<string>) {
  const ex = (e?: Ex) => { if (!e) return; switch (e.k) { case 'reg': out.add(e.r); break; case 'var': out.add(e.name); break; case 'load': ex(e.a); break; case 'bin': ex(e.a); ex(e.b); break; case 'un': ex(e.a); break; case 'call': ex(e.f); e.args.forEach(ex); break; case 'tern': ex(e.c); ex(e.a); ex(e.b); break; } };
  for (const s of list) {
    if (s.k === 'set') { ex(s.dst); ex(s.src); } else if (s.k === 'expr') ex(s.e); else if (s.k === 'ret') ex(s.e);
    else if (s.k === 'if') { ex(s.c); collectNames(s.then, out); collectNames(s.else, out); } else if (s.k === 'loop') { ex(s.c); collectNames(s.body, out); }
    else if (s.k === 'switch') { ex(s.e); s.cases.forEach((c) => collectNames(c.body, out)); }
  }
}

// ── Printing ────────────────────────────────────────────────────────────────

const PREC: Record<string, number> = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '<=': 7, '>': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
class Printer {
  constructor(private params: Map<string, string>, private bits: number, private returnsValue: boolean) {}
  regName(r: string): string { if (this.params.has(r)) return this.params.get(r)!; if (this.bits === 32 && GPR[r]) return 'e' + r.slice(1); return r; }
  ex(e: Ex, outer = 0): string {
    switch (e.k) {
      case 'reg': return this.regName(e.r);
      case 'var': return e.name;
      case 'sym': return e.name;
      case 'num': { const v = signed(e.v, Math.max(1, Math.min(8, e.size))); const a = v < 0n ? -v : v; const t = a > 9n ? '0x' + a.toString(16) : a.toString(); return v < 0n ? '-' + t : t; }
      case 'load': {
        const a = e.a; const t = typeOf(e.size);
        if (a.k === 'bin' && a.op === '+' && a.b.k === 'num') { const idx = Number(signed(a.b.v, 8)); if (idx > 0 && idx % e.size === 0 && idx / e.size < 64 && e.size > 1) return `((${t} *)${this.ex(a.a, 11)})[${idx / e.size}]`; }
        return `*(${t} *)${this.ex(a, 11)}`;
      }
      case 'un': return `${e.op}${this.ex(e.a, 11)}`;
      case 'bin': { const p = PREC[e.op.trim()] ?? 9; const s = `${this.ex(e.a, p)} ${e.op.trim()} ${this.ex(e.b, p + 1)}`; return p < outer ? `(${s})` : s; }
      case 'call': return `${this.ex(e.f, 12)}(${e.args.map((x) => this.ex(x)).join(', ')})`;
      case 'tern': { const s = `${this.ex(e.c, 1)} ? ${this.ex(e.a, 1)} : ${this.ex(e.b, 1)}`; return outer > 0 ? `(${s})` : s; }
    }
  }
  block(list: St[], depth: number, out: string[], labels: Set<number>) {
    const pad = '  '.repeat(depth);
    for (const s of list) {
      switch (s.k) {
        case 'label': if (labels.has(s.label)) out.push(`${'  '.repeat(Math.max(0, depth - 1))}LAB_${s.label.toString(16).padStart(8, '0')}:`); break;
        case 'set':
          if (s.src.k === 'call' && s.dst.k === 'var' && /^r\d+$/.test(s.dst.name) && !this.usedLater(s.dst.name)) out.push(`${pad}${this.ex(s.src)};`);
          else if (!(s.dst.k === 'var' && /^[rv]\d+$/.test(s.dst.name) && !this.usedLater(s.dst.name))) out.push(`${pad}${this.ex(s.dst)} = ${this.ex(s.src)};`);
          break;
        case 'expr': out.push(`${pad}${this.ex(s.e)};`); break;
        case 'ret': out.push(this.returnsValue && s.e ? `${pad}return ${this.ex(s.e)};` : `${pad}return;`); break;
        case 'note': out.push(`${pad}/* ${s.text} */`); break;
        case 'break': out.push(`${pad}break;`); break;
        case 'continue': out.push(`${pad}continue;`); break;
        case 'goto': out.push(`${pad}goto LAB_${s.label.toString(16).padStart(8, '0')};`); break;
        case 'if':
          out.push(`${pad}if (${this.ex(s.c)}) {`); this.block(s.then, depth + 1, out, labels);
          if (s.else.length) {
            if (s.else.length === 1 && s.else[0].k === 'if') { out.push(`${pad}}`); const tail: string[] = []; this.block(s.else, depth, tail, labels); tail[0] = tail[0].replace(/^(\s*)if/, `${pad}else if`).replace(/^\s*else if/, `${pad}else if`); out[out.length - 1] = `${pad}}`; out.push(...tail.map((l, i) => (i === 0 ? l.replace(`${pad}else if`, `${pad}else if`) : l))); fixElse(out, pad); continue; }
            out.push(`${pad}} else {`); this.block(s.else, depth + 1, out, labels);
          }
          out.push(`${pad}}`); break;
        case 'loop':
          if (s.c && !s.post) { out.push(`${pad}while (${this.ex(s.c)}) {`); this.block(s.body, depth + 1, out, labels); out.push(`${pad}}`); }
          else if (s.c && s.post) { out.push(`${pad}do {`); this.block(s.body, depth + 1, out, labels); out.push(`${pad}} while (${this.ex(s.c)});`); }
          else { out.push(`${pad}while (true) {`); this.block(s.body, depth + 1, out, labels); out.push(`${pad}}`); }
          break;
        case 'switch':
          out.push(`${pad}switch (${this.ex(s.e)}) {`);
          for (const c of s.cases) { out.push(...c.vals.map((v) => (v === 'default' ? `${pad}default:` : `${pad}case ${v}:`))); this.block(c.body, depth + 1, out, labels); }
          out.push(`${pad}}`); break;
      }
    }
  }
  private usedLater(name: string): boolean { return this.uses.has(name); }
  uses = new Set<string>();
}
/** Names that are read somewhere (not only written). */
function collectReads(list: St[], out: Set<string>) {
  const ex = (e?: Ex) => { if (!e) return; switch (e.k) { case 'reg': out.add(e.r); break; case 'var': out.add(e.name); break; case 'load': ex(e.a); break; case 'bin': ex(e.a); ex(e.b); break; case 'un': ex(e.a); break; case 'call': ex(e.f); e.args.forEach(ex); break; case 'tern': ex(e.c); ex(e.a); ex(e.b); break; } };
  for (const s of list) {
    if (s.k === 'set') { if (s.dst.k === 'load') ex(s.dst.a); ex(s.src); } else if (s.k === 'expr') ex(s.e); else if (s.k === 'ret') ex(s.e);
    else if (s.k === 'if') { ex(s.c); collectReads(s.then, out); collectReads(s.else, out); } else if (s.k === 'loop') { ex(s.c); collectReads(s.body, out); }
    else if (s.k === 'switch') { ex(s.e); s.cases.forEach((c) => collectReads(c.body, out)); }
  }
}
function fixElse(out: string[], pad: string) {
  // "}" followed by "else if" on its own line → "} else if"
  for (let i = out.length - 1; i > 0; i--) if (out[i].startsWith(`${pad}else if`) && out[i - 1] === `${pad}}`) { out[i - 1] = `${pad}} ${out[i].slice(pad.length)}`; out.splice(i, 1); break; }
}
