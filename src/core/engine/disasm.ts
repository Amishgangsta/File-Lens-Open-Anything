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
 * File Lens's built-in instruction decoder: x86 and x86-64 through iced-x86, ARM, ARM64, MIPS, PowerPC and RISC-V
 * through Capstone, both compiled into File Lens (WebAssembly), so no outside program is needed. Every instruction
 * also gets its kind of control flow (next, jump, conditional jump, call, return, indirect) and the address it goes
 * to or reads, which the analysis uses to find functions, blocks and references.
 */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Arch } from './loader';

export type Flow = 'next' | 'jump' | 'cond' | 'call' | 'ret' | 'ijump' | 'icall' | 'stop';
export interface Insn {
  addr: number; size: number; bytes: Uint8Array; mnemonic: string; text: string; flow: Flow;
  /** Where a direct jump or call goes. */
  target?: number;
  /** A memory address the instruction reads or names (RIP-relative data, an import slot, an address constant). */
  ref?: number;
  /** MIPS: the next instruction still runs before the jump (delay slot). */
  delaySlot?: boolean;
  /** x86 indirect jump through a table: jmp [index*scale + table]. */
  table?: { addr: number; scale: number };
  /** A switch's case addresses (filled in by the analysis). */
  cases?: number[];
}
export interface DecodeMode { arch: Arch; bits: 32 | 64; bigEndian: boolean; thumb?: boolean }

// ── Loading the libraries (bundled or not, installed or from the source tree) ──

const req = createRequire(import.meta.url);
function loadLib(name: string): unknown {
  try { return req(name); } catch { /* not beside this file: look beside the agent and inside the installed app */ }
  const here = typeof process !== 'undefined' && process.argv[1] ? dirname(process.argv[1]) : process.cwd();
  for (const root of [join(here, '..', 'node_modules'), join(here, '..', 'app.asar', 'node_modules'), join(here, '..', '..', 'node_modules'), join(process.cwd(), 'node_modules')]) {
    const p = join(root, name);
    if (existsSync(p)) return createRequire(join(root, 'x.js'))(name);
  }
  throw new Error(`The built-in engine's ${name} library is missing from this install.`);
}
type Iced = typeof import('iced-x86');
let iced: Iced | undefined;
export const icedLib = (): Iced => (iced ??= loadLib('iced-x86') as Iced);
type Cs = { Capstone: new (arch: number, mode: number) => { disasm(b: Uint8Array | number[], addr: number, max?: number): { address: number; size: number; mnemonic: string; op_str: string; bytes: number[] }[]; close(): void }; [k: string]: unknown };
let cs: Cs | undefined; let csLoading: Promise<Cs> | undefined;
/** Capstone starts asynchronously (WebAssembly); call once before decoding non-x86 code. */
export async function engineReady(arch: Arch): Promise<void> {
  if (arch === 'x86') { icedLib(); return; }
  if (cs) return;
  csLoading ??= (loadLib('@alexaltea/capstone-js') as () => Promise<Cs>)();
  cs = await csLoading;
}

// ── Decoding ─────────────────────────────────────────────────────────────────

/**
 * Decodes instructions from `bytes` (located at `addr`) until `stopAtFlow` ends a run of code (a jump, return…),
 * `max` instructions, or the bytes run out. Invalid bytes end the run with a 'stop'.
 */
export function decode(mode: DecodeMode, bytes: Uint8Array, addr: number, max = 4096, stopAtFlow = true): Insn[] {
  return mode.arch === 'x86' ? decodeX86(mode, bytes, addr, max, stopAtFlow) : decodeCapstone(mode, bytes, addr, max, stopAtFlow);
}
const ends = (f: Flow) => f === 'jump' || f === 'ret' || f === 'ijump' || f === 'stop';

function decodeX86(mode: DecodeMode, bytes: Uint8Array, addr: number, max: number, stopAtFlow: boolean): Insn[] {
  const { Decoder, DecoderOptions, Formatter, FormatterSyntax, Instruction, FlowControl, OpKind, Register, Code } = icedLib();
  const d = new Decoder(mode.bits, bytes, DecoderOptions.None); d.ip = BigInt(addr);
  const f = new Formatter(FormatterSyntax.Intel); f.hexPrefix = '0x'; f.hexSuffix = ''; f.uppercaseHex = false; f.branchLeadingZeros = false; f.leadingZeros = false; f.showBranchSize = false;
  const ins = new Instruction(); const out: Insn[] = [];
  try {
    while (d.canDecode && out.length < max) {
      d.decodeOut(ins);
      const a = Number(ins.ip); const size = ins.length;
      if (ins.code === Code.INVALID) { out.push({ addr: a, size: Math.max(1, size), bytes: bytes.subarray(a - addr, a - addr + Math.max(1, size)), mnemonic: '(bad)', text: '(bad)', flow: 'stop' }); break; }
      let flow: Flow;
      switch (ins.flowControl) {
        case FlowControl.UnconditionalBranch: flow = 'jump'; break;
        case FlowControl.ConditionalBranch: flow = 'cond'; break;
        case FlowControl.IndirectBranch: flow = 'ijump'; break;
        case FlowControl.Return: flow = 'ret'; break;
        case FlowControl.Call: flow = 'call'; break;
        case FlowControl.IndirectCall: flow = 'icall'; break;
        case FlowControl.Exception: flow = 'stop'; break;
        default: flow = 'next';
      }
      const text = f.format(ins); const mnemonic = text.split(' ').find((w) => !/^(notrack|bnd|lock|xacquire|xrelease)$/.test(w)) ?? text;
      if (mnemonic === 'hlt' || mnemonic === 'ud2' || (mnemonic === 'int3' && flow !== 'stop')) flow = 'stop';
      const x: Insn = { addr: a, size, bytes: bytes.subarray(a - addr, a - addr + size), mnemonic, text, flow };
      if ((flow === 'jump' || flow === 'cond' || flow === 'call') && ins.opCount > 0) {
        const k = ins.opKind(0);
        if (k === OpKind.NearBranch16 || k === OpKind.NearBranch32 || k === OpKind.NearBranch64) x.target = Number(ins.nearBranchTarget);
      }
      for (let i = 0; i < ins.opCount; i++) {
        const k = ins.opKind(i);
        // RIP/EIP-relative and absolute memory: iced gives the final address as the displacement.
        if (k === OpKind.Memory && ins.memoryIndex === Register.None && (ins.memoryBase === Register.None || ins.memoryBase === Register.RIP || ins.memoryBase === Register.EIP)) { x.ref = Number(BigInt.asUintN(mode.bits, ins.memoryDisplacement)); break; }
        if (k === OpKind.Memory && ins.memoryIndex !== Register.None && ins.memoryBase === Register.None && ins.memoryDisplacement >= 0x1000n) { x.table = { addr: Number(BigInt.asUintN(mode.bits, ins.memoryDisplacement)), scale: ins.memoryIndexScale }; break; }
        if (k === OpKind.Immediate32 || k === OpKind.Immediate64 || k === OpKind.Immediate32to64) { const v = Number(BigInt.asUintN(mode.bits, ins.immediate(i))); if (v >= 0x1000) { x.ref = v; break; } }
      }
      out.push(x);
      if (stopAtFlow && ends(flow)) break;
    }
  } finally { ins.free(); f.free(); d.free(); }
  return out;
}

const csHandles = new Map<string, InstanceType<Cs['Capstone']>>();
function csFor(mode: DecodeMode) {
  if (!cs) throw new Error('The built-in engine is still starting (call engineReady first).');
  const key = `${mode.arch}:${mode.bits}:${mode.bigEndian}:${!!mode.thumb}`; let h = csHandles.get(key);
  if (!h) {
    const C = cs as Record<string, number>; const be = mode.bigEndian ? C.MODE_BIG_ENDIAN : C.MODE_LITTLE_ENDIAN;
    const [arch, m] = ({
      arm: [C.ARCH_ARM, (mode.thumb ? C.MODE_THUMB : C.MODE_ARM) | be],
      arm64: [C.ARCH_ARM64, be],
      mips: [C.ARCH_MIPS, (mode.bits === 64 ? C.MODE_MIPS64 : C.MODE_MIPS32) | be],
      ppc: [C.ARCH_PPC, (mode.bits === 64 ? C.MODE_64 : C.MODE_32) | be],
      riscv: [C.ARCH_RISCV, (mode.bits === 64 ? C.MODE_RISCV64 : C.MODE_RISCV32) | C.MODE_RISCVC],
    } as Record<string, [number, number]>)[mode.arch];
    h = new cs.Capstone(arch, m); csHandles.set(key, h);
  }
  return h;
}

const ARM_COND = '(?:eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le)';
const reArmCond = new RegExp(`^b${ARM_COND}(?:\\.w|\\.n)?$`);
/** Kind of control flow for one Capstone instruction, from its mnemonic and operands. */
export function classify(arch: Arch, mnemonic: string, ops: string): { flow: Flow; target?: number; delaySlot?: boolean } {
  const m = mnemonic.toLowerCase().replace(/^c\./, ''); const o = ops.toLowerCase();
  const imm = (() => { const all = o.match(/(?:#|\b)(-?0x[0-9a-f]+|-?\d+)\b(?!.*(?:#|\b)(?:-?0x[0-9a-f]+|-?\d+)\b)/); if (!all) return undefined; const v = Number(all[1]); return Number.isFinite(v) && v >= 0 ? v : undefined; })();
  switch (arch) {
    case 'arm64':
      if (m === 'b') return { flow: 'jump', target: imm };
      if (/^b\./.test(m) || /^(cbz|cbnz|tbz|tbnz)$/.test(m)) return { flow: 'cond', target: imm };
      if (m === 'bl') return { flow: 'call', target: imm };
      if (/^blr/.test(m)) return { flow: 'icall' };
      if (/^br/.test(m)) return { flow: 'ijump' };
      if (/^(ret|retaa|retab|eret)$/.test(m)) return { flow: 'ret' };
      if (/^(brk|udf|hlt)$/.test(m)) return { flow: 'stop' };
      return { flow: 'next' };
    case 'arm':
      if (m === 'b' || m === 'b.w' || m === 'b.n') return { flow: 'jump', target: imm };
      if (reArmCond.test(m) || /^(cbz|cbnz)$/.test(m)) return { flow: 'cond', target: imm };
      if (m === 'bl' || (m === 'blx' && imm !== undefined)) return { flow: 'call', target: imm };
      if (m === 'blx') return { flow: 'icall' };
      if (m === 'bx') return { flow: o.trim() === 'lr' ? 'ret' : 'ijump' };
      if (/^(pop|ldm|ldmia|ldmfd)(\.w)?$/.test(m) && /\bpc\b/.test(o)) return { flow: 'ret' };
      if (/^(ldr|mov)(\.w)?$/.test(m) && /^pc,/.test(o)) return { flow: o === 'pc, lr' ? 'ret' : 'ijump' };
      if (/^(udf|bkpt)$/.test(m)) return { flow: 'stop' };
      return { flow: 'next' };
    case 'mips':
      if (m === 'j' || m === 'b') return { flow: 'jump', target: imm, delaySlot: true };
      if (m === 'jal' || m === 'bal') return { flow: 'call', target: imm, delaySlot: true };
      if (m === 'jalr') return { flow: 'icall', delaySlot: true };
      if (m === 'jr') return { flow: /\$?ra$/.test(o.trim()) ? 'ret' : 'ijump', delaySlot: true };
      if (/^b(eq|ne|eqz|nez|lez|gtz|ltz|gez|eql|nel|lezl|gtzl|ltzl|gezl|c1t|c1f|ltzal|gezal)$/.test(m)) return { flow: 'cond', target: imm, delaySlot: true };
      if (m === 'break' || m === 'sdbbp') return { flow: 'stop' };
      return { flow: 'next' };
    case 'ppc':
      if (m === 'b' || m === 'ba') return { flow: 'jump', target: imm };
      if (m === 'bl' || m === 'bla') return { flow: 'call', target: imm };
      if (m === 'blr') return { flow: 'ret' };
      if (m === 'bctr') return { flow: 'ijump' };
      if (m === 'bctrl' || m === 'blrl') return { flow: 'icall' };
      if (/^b.*(lr|ctr)l?[+-]?$/.test(m)) return { flow: 'next' }; // conditional return / indirect: falls through when not taken
      if (/^b[a-z]+[+-]?$/.test(m) && !/l$/.test(m.replace(/[+-]$/, ''))) return { flow: 'cond', target: imm };
      if (m === 'trap') return { flow: 'stop' };
      return { flow: 'next' };
    case 'riscv':
      if (m === 'j') return { flow: 'jump', target: imm };
      if (m === 'jal') return /^(zero|x0),/.test(o) ? { flow: 'jump', target: imm } : { flow: 'call', target: imm };
      if (m === 'ret' || (m === 'jr' && /^(ra|x1)$/.test(o.trim()))) return { flow: 'ret' };
      if (m === 'jr') return { flow: 'ijump' };
      if (m === 'jalr') return /^(zero|x0)\b/.test(o) ? (/\bra\b|\bx1\b/.test(o) ? { flow: 'ret' } : { flow: 'ijump' }) : { flow: 'icall' };
      if (/^b(eq|ne|lt|ge|ltu|geu|eqz|nez|lez|gez|ltz|gtz|gt|le|gtu|leu)$/.test(m)) return { flow: 'cond', target: imm };
      if (m === 'ebreak' || m === 'unimp') return { flow: 'stop' };
      return { flow: 'next' };
    default: return { flow: 'next' };
  }
}

function decodeCapstone(mode: DecodeMode, bytes: Uint8Array, addr: number, max: number, stopAtFlow: boolean): Insn[] {
  const h = csFor(mode), thumb = mode.arch === 'arm' && !!mode.thumb; const out: Insn[] = []; let off = 0; let pendingDelay = false;
  // The analysis asks for one short stretch at a time. Reading 256 instructions ahead for each made a big library take minutes.
  let ahead = stopAtFlow ? 16 : 256;
  while (off < bytes.length && out.length < max) {
    // Decode a run at a time; Capstone stops at the first byte it cannot read.
    let got: ReturnType<typeof h.disasm> = [];
    try { got = h.disasm(bytes.subarray(off, Math.min(bytes.length, off + 2048)), addr + off, Math.min(ahead, max - out.length)); } catch { got = []; }
    ahead = Math.min(256, ahead * 2);
    // Thumb: "it" makes up to four instructions after it conditional. Capstone forgets that between two runs, so such a group is read in one.
    if (thumb) for (let i = got.length - 1; i > 0 && i >= got.length - 4; i--) if (/^it[te]{0,3}$/.test(got[i].mnemonic)) { if (i + got[i].mnemonic.length > got.length) got = got.slice(0, i); break; }
    if (!got.length) { const step = thumb ? 2 : mode.arch === 'riscv' ? 2 : 4; out.push({ addr: addr + off, size: step, bytes: bytes.subarray(off, off + step), mnemonic: '(bad)', text: '(bad)', flow: 'stop' }); break; }
    for (const g of got) {
      const c = classify(mode.arch, g.mnemonic, g.op_str);
      const a = Number(g.address); const rel = a - addr;
      const x: Insn = { addr: a, size: g.size, bytes: bytes.subarray(rel, rel + g.size), mnemonic: g.mnemonic, text: g.op_str ? `${g.mnemonic} ${g.op_str}` : g.mnemonic, flow: c.flow, ...(c.target !== undefined ? { target: c.target } : {}), ...(c.delaySlot ? { delaySlot: true } : {}) };
      const lit = /\[pc, #(-?0x[0-9a-f]+|-?\d+)\]/.exec(g.op_str);
      if (lit && mode.arch === 'arm') x.ref = ((a + (mode.thumb ? 4 : 8)) & ~3) + Number(lit[1]);
      else if (mode.arch === 'arm64' && /^(adr|adrp)$/.test(g.mnemonic)) { const v = /#(0x[0-9a-f]+)/.exec(g.op_str); if (v) x.ref = Number(v[1]); }
      out.push(x); off = rel + g.size;
      if (pendingDelay) { pendingDelay = false; if (stopAtFlow) return out; }
      if (stopAtFlow && ends(x.flow)) { if (x.delaySlot) { pendingDelay = true; continue; } return out; }
    }
  }
  return out;
}
