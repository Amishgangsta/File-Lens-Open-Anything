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
import { instructionWidth } from './dalvikInsn';
export type DexDisassembleContext = {
  view: DataView;
  strings: string[];
  types: string[];
  methodIds: Array<{ classIdx: number; protoIdx: number; nameIdx: number }>;
  fieldIds: Array<{ classIdx: number; typeIdx: number; nameIdx: number }>;
  protos: Array<{ returnTypeIdx: number; parametersOff: number }>;
};

function v(n: number): string { return `v${n}`; }
function p(n: number): string { return `p${n}`; }
function s16(n: number): number { return n >= 0x8000 ? n - 0x10000 : n; }
function s8(n: number): number { return n >= 0x80 ? n - 0x100 : n; }
function s4(n: number): number { return n >= 8 ? n - 16 : n; }
function hex(n: number): string { return `0x${(n >>> 0).toString(16)}`; }
function shex(n: number): string { return n < 0 ? `-0x${(-n).toString(16)}` : hex(n); }

function escapedString(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';
}

function protoSig(ctx: DexDisassembleContext, protoIdx: number): string {
  const proto = ctx.protos[protoIdx];
  if (!proto) return '(?)V';
  const ret = ctx.types[proto.returnTypeIdx] ?? 'V';
  if (proto.parametersOff === 0) return `()${ret}`;
  const { view } = ctx;
  if (proto.parametersOff + 4 > view.byteLength) return `(?)${ret}`;
  const count = view.getUint32(proto.parametersOff, true);
  const params: string[] = [];
  for (let i = 0; i < count; i++) {
    const off = proto.parametersOff + 4 + i * 2;
    if (off + 2 > view.byteLength) break;
    params.push(ctx.types[view.getUint16(off, true)] ?? '?');
  }
  return `(${params.join('')})${ret}`;
}

function methodRef(ctx: DexDisassembleContext, idx: number): string {
  const m = ctx.methodIds[idx];
  if (!m) return `method@${idx}`;
  return `${ctx.types[m.classIdx] ?? '?'}->${ctx.strings[m.nameIdx] ?? '?'}${protoSig(ctx, m.protoIdx)}`;
}

function fieldRef(ctx: DexDisassembleContext, idx: number): string {
  const f = ctx.fieldIds[idx];
  if (!f) return `field@${idx}`;
  return `${ctx.types[f.classIdx] ?? '?'}->${ctx.strings[f.nameIdx] ?? '?'}:${ctx.types[f.typeIdx] ?? '?'}`;
}

function typeRef(ctx: DexDisassembleContext, idx: number): string {
  return ctx.types[idx] ?? `type@${idx}`;
}

function stringRef(ctx: DexDisassembleContext, idx: number): string {
  const s = ctx.strings[idx];
  return s !== undefined ? escapedString(s) : `string@${idx}`;
}

// Produces a register list string like "{v1, v2, v3}" from a 35c encoding
function regList(regs: number[], count: number): string {
  return `{${regs.slice(0, count).map(v).join(', ')}}`;
}

const OP: Record<number, string> = {
  0x00: 'nop', 0x01: 'move', 0x02: 'move/from16', 0x03: 'move/16',
  0x04: 'move-wide', 0x05: 'move-wide/from16', 0x06: 'move-wide/16',
  0x07: 'move-object', 0x08: 'move-object/from16', 0x09: 'move-object/16',
  0x0a: 'move-result', 0x0b: 'move-result-wide', 0x0c: 'move-result-object',
  0x0d: 'move-exception',
  0x0e: 'return-void', 0x0f: 'return', 0x10: 'return-wide', 0x11: 'return-object',
  0x12: 'const/4', 0x13: 'const/16', 0x14: 'const', 0x15: 'const/high16',
  0x16: 'const-wide/16', 0x17: 'const-wide/32', 0x18: 'const-wide', 0x19: 'const-wide/high16',
  0x1a: 'const-string', 0x1b: 'const-string/jumbo', 0x1c: 'const-class',
  0x1d: 'monitor-enter', 0x1e: 'monitor-exit',
  0x1f: 'check-cast', 0x20: 'instance-of', 0x21: 'array-length',
  0x22: 'new-instance', 0x23: 'new-array',
  0x24: 'filled-new-array', 0x25: 'filled-new-array/range',
  0x26: 'fill-array-data', 0x27: 'throw',
  0x28: 'goto', 0x29: 'goto/16', 0x2a: 'goto/32',
  0x2b: 'packed-switch', 0x2c: 'sparse-switch',
  0x2d: 'cmpl-float', 0x2e: 'cmpg-float', 0x2f: 'cmpl-double', 0x30: 'cmpg-double', 0x31: 'cmp-long',
  0x32: 'if-eq', 0x33: 'if-ne', 0x34: 'if-lt', 0x35: 'if-ge', 0x36: 'if-gt', 0x37: 'if-le',
  0x38: 'if-eqz', 0x39: 'if-nez', 0x3a: 'if-ltz', 0x3b: 'if-gez', 0x3c: 'if-gtz', 0x3d: 'if-lez',
  0x44: 'aget', 0x45: 'aget-wide', 0x46: 'aget-object', 0x47: 'aget-boolean',
  0x48: 'aget-byte', 0x49: 'aget-char', 0x4a: 'aget-short',
  0x4b: 'aput', 0x4c: 'aput-wide', 0x4d: 'aput-object', 0x4e: 'aput-boolean',
  0x4f: 'aput-byte', 0x50: 'aput-char', 0x51: 'aput-short',
  0x52: 'iget', 0x53: 'iget-wide', 0x54: 'iget-object', 0x55: 'iget-boolean',
  0x56: 'iget-byte', 0x57: 'iget-char', 0x58: 'iget-short',
  0x59: 'iput', 0x5a: 'iput-wide', 0x5b: 'iput-object', 0x5c: 'iput-boolean',
  0x5d: 'iput-byte', 0x5e: 'iput-char', 0x5f: 'iput-short',
  0x60: 'sget', 0x61: 'sget-wide', 0x62: 'sget-object', 0x63: 'sget-boolean',
  0x64: 'sget-byte', 0x65: 'sget-char', 0x66: 'sget-short',
  0x67: 'sput', 0x68: 'sput-wide', 0x69: 'sput-object', 0x6a: 'sput-boolean',
  0x6b: 'sput-byte', 0x6c: 'sput-char', 0x6d: 'sput-short',
  0x6e: 'invoke-virtual', 0x6f: 'invoke-super', 0x70: 'invoke-direct',
  0x71: 'invoke-static', 0x72: 'invoke-interface',
  0x74: 'invoke-virtual/range', 0x75: 'invoke-super/range', 0x76: 'invoke-direct/range',
  0x77: 'invoke-static/range', 0x78: 'invoke-interface/range',
  0x7b: 'neg-int', 0x7c: 'not-int', 0x7d: 'neg-long', 0x7e: 'not-long',
  0x7f: 'neg-float', 0x80: 'neg-double',
  0x81: 'int-to-long', 0x82: 'int-to-float', 0x83: 'int-to-double',
  0x84: 'long-to-int', 0x85: 'long-to-float', 0x86: 'long-to-double',
  0x87: 'float-to-int', 0x88: 'float-to-long', 0x89: 'float-to-double',
  0x8a: 'double-to-int', 0x8b: 'double-to-long', 0x8c: 'double-to-float',
  0x8d: 'int-to-byte', 0x8e: 'int-to-char', 0x8f: 'int-to-short',
  0x90: 'add-int', 0x91: 'sub-int', 0x92: 'mul-int', 0x93: 'div-int',
  0x94: 'rem-int', 0x95: 'and-int', 0x96: 'or-int', 0x97: 'xor-int',
  0x98: 'shl-int', 0x99: 'shr-int', 0x9a: 'ushr-int',
  0x9b: 'add-long', 0x9c: 'sub-long', 0x9d: 'mul-long', 0x9e: 'div-long',
  0x9f: 'rem-long', 0xa0: 'and-long', 0xa1: 'or-long', 0xa2: 'xor-long',
  0xa3: 'shl-long', 0xa4: 'shr-long', 0xa5: 'ushr-long',
  0xa6: 'add-float', 0xa7: 'sub-float', 0xa8: 'mul-float', 0xa9: 'div-float', 0xaa: 'rem-float',
  0xab: 'add-double', 0xac: 'sub-double', 0xad: 'mul-double', 0xae: 'div-double', 0xaf: 'rem-double',
  0xb0: 'add-int/2addr', 0xb1: 'sub-int/2addr', 0xb2: 'mul-int/2addr', 0xb3: 'div-int/2addr',
  0xb4: 'rem-int/2addr', 0xb5: 'and-int/2addr', 0xb6: 'or-int/2addr', 0xb7: 'xor-int/2addr',
  0xb8: 'shl-int/2addr', 0xb9: 'shr-int/2addr', 0xba: 'ushr-int/2addr',
  0xbb: 'add-long/2addr', 0xbc: 'sub-long/2addr', 0xbd: 'mul-long/2addr', 0xbe: 'div-long/2addr',
  0xbf: 'rem-long/2addr', 0xc0: 'and-long/2addr', 0xc1: 'or-long/2addr', 0xc2: 'xor-long/2addr',
  0xc3: 'shl-long/2addr', 0xc4: 'shr-long/2addr', 0xc5: 'ushr-long/2addr',
  0xc6: 'add-float/2addr', 0xc7: 'sub-float/2addr', 0xc8: 'mul-float/2addr',
  0xc9: 'div-float/2addr', 0xca: 'rem-float/2addr',
  0xcb: 'add-double/2addr', 0xcc: 'sub-double/2addr', 0xcd: 'mul-double/2addr',
  0xce: 'div-double/2addr', 0xcf: 'rem-double/2addr',
  0xd0: 'add-int/lit16', 0xd1: 'rsub-int', 0xd2: 'mul-int/lit16', 0xd3: 'div-int/lit16',
  0xd4: 'rem-int/lit16', 0xd5: 'and-int/lit16', 0xd6: 'or-int/lit16', 0xd7: 'xor-int/lit16',
  0xd8: 'add-int/lit8', 0xd9: 'rsub-int/lit8', 0xda: 'mul-int/lit8', 0xdb: 'div-int/lit8',
  0xdc: 'rem-int/lit8', 0xdd: 'and-int/lit8', 0xde: 'or-int/lit8', 0xdf: 'xor-int/lit8',
  0xe0: 'shl-int/lit8', 0xe1: 'shr-int/lit8', 0xe2: 'ushr-int/lit8',
};

// Dalvik methods realistically top out well under 64K code units; cap prevents OOM
// if codeItemOff points at garbage data in a corrupt or mis-parsed DEX.
const MAX_INSNS = 65535;
const MAX_LINES = 2000;

export function disassembleCodeItem(ctx: DexDisassembleContext, codeItemOff: number): string[] {
  const { view } = ctx;
  if (codeItemOff === 0 || codeItemOff + 16 > view.byteLength) return [];

  const insnsSize = view.getUint32(codeItemOff + 12, true);
  const insnsBase = codeItemOff + 16;
  if (insnsSize === 0 || insnsSize > MAX_INSNS || insnsBase + insnsSize * 2 > view.byteLength) return [];

  // Read all code units as u16 array
  const insns: number[] = [];
  for (let i = 0; i < insnsSize; i++) {
    insns.push(view.getUint16(insnsBase + i * 2, true));
  }

  const lines: string[] = [];
  let pos = 0;

  function emit(offset: number, mnemonic: string, operands: string) {
    lines.push(`    ${(offset * 2).toString(16).padStart(4, '0')}: ${mnemonic}${operands ? ' ' + operands : ''}`);
  }

  function u32pair(lo: number, hi: number): number {
    return ((hi & 0xffff) * 0x10000 + (lo & 0xffff)) >>> 0;
  }

  while (pos < insns.length && lines.length < MAX_LINES) {
    const start = pos;
    const cu0 = insns[pos];
    const opcode = cu0 & 0xff;
    const vAA = (cu0 >> 8) & 0xff;
    const name = OP[opcode];

    // ── Data tables after the code (switch and array payloads), not instructions ──
    if (cu0 === 0x0100 || cu0 === 0x0200 || cu0 === 0x0300) {
      const width = instructionWidth(Uint16Array.from(insns), pos);
      const count = insns[pos + 1] ?? 0;
      if (cu0 === 0x0100) emit(start, 'packed-switch-payload', `first key ${shex(((insns[pos + 2] ?? 0) | ((insns[pos + 3] ?? 0) << 16)))}, ${count} target(s)`);
      else if (cu0 === 0x0200) emit(start, 'sparse-switch-payload', `${count} key(s)`);
      else emit(start, 'array-data-payload', `${(insns[pos + 2] ?? 0) + (insns[pos + 3] ?? 0) * 0x10000} element(s) of ${count} byte(s)`);
      if (width <= 0) break;
      pos += width;
      continue;
    }

    // ── Format 10x: op  (no operands) ──────────────────────────────────────
    if (opcode === 0x00 || opcode === 0x0e) {
      emit(start, name, '');
      pos += 1;
      continue;
    }

    // ── Format 10t: goto +AA (signed 8-bit offset in code units) ──────────
    if (opcode === 0x28) {
      const offset = s8(vAA);
      emit(start, 'goto', shex(offset * 2));
      pos += 1;
      continue;
    }

    // ── Format 11x: op vAA ──────────────────────────────────────────────────
    if ([0x0a, 0x0b, 0x0c, 0x0d, 0x0f, 0x10, 0x11, 0x1d, 0x1e, 0x27].includes(opcode)) {
      emit(start, name, v(vAA));
      pos += 1;
      continue;
    }

    // ── Format 12x: op vA, vB ───────────────────────────────────────────────
    // unary ops (0x7b-0x8f), 2addr binary ops (0xb0-0xcf), move variants
    const is12x = (opcode >= 0x7b && opcode <= 0x8f) ||
                  (opcode >= 0xb0 && opcode <= 0xcf) ||
                  opcode === 0x01 || opcode === 0x04 || opcode === 0x07 || opcode === 0x21;
    if (is12x) {
      const vA = (cu0 >> 8) & 0xf;
      const vB = (cu0 >> 12) & 0xf;
      emit(start, name, `${v(vA)}, ${v(vB)}`);
      pos += 1;
      continue;
    }

    // ── Format 11n: const/4 vA, #+B ────────────────────────────────────────
    if (opcode === 0x12) {
      const vA = (cu0 >> 8) & 0xf;
      const lit = s4((cu0 >> 12) & 0xf);
      emit(start, 'const/4', `${v(vA)}, ${shex(lit)}`);
      pos += 1;
      continue;
    }

    // ── 2-code-unit formats ─────────────────────────────────────────────────
    if (pos + 1 >= insns.length) break;
    const cu1 = insns[pos + 1];

    // Format 22x: op vAA, vBBBB (move/from16, move-wide/from16, move-object/from16)
    if (opcode === 0x02 || opcode === 0x05 || opcode === 0x08) {
      emit(start, name, `${v(vAA)}, ${v(cu1)}`);
      pos += 2; continue;
    }

    // Format 20t: goto/16 +AAAA
    if (opcode === 0x29) {
      emit(start, 'goto/16', shex(s16(cu1) * 2));
      pos += 2; continue;
    }

    // Format 21s: op vAA, #+BBBB (const/16, const-wide/16)
    if (opcode === 0x13 || opcode === 0x16) {
      emit(start, name, `${v(vAA)}, ${shex(s16(cu1))}`);
      pos += 2; continue;
    }

    // Format 21h: op vAA, #+BBBB0000 (const/high16, const-wide/high16)
    if (opcode === 0x15) {
      emit(start, 'const/high16', `${v(vAA)}, ${shex(s16(cu1) << 16)}`);
      pos += 2; continue;
    }
    if (opcode === 0x19) {
      emit(start, 'const-wide/high16', `${v(vAA)}, ${shex(s16(cu1))}0000000000000`);
      pos += 2; continue;
    }

    // Format 21c: op vAA, ref@BBBB (string, type, field refs — 1 code unit ref)
    if (opcode === 0x1a) { emit(start, 'const-string', `${v(vAA)}, ${stringRef(ctx, cu1)}`); pos += 2; continue; }
    if (opcode === 0x1c) { emit(start, 'const-class', `${v(vAA)}, ${typeRef(ctx, cu1)}`); pos += 2; continue; }
    if (opcode === 0x1f) { emit(start, 'check-cast', `${v(vAA)}, ${typeRef(ctx, cu1)}`); pos += 2; continue; }
    if (opcode === 0x22) { emit(start, 'new-instance', `${v(vAA)}, ${typeRef(ctx, cu1)}`); pos += 2; continue; }
    // sget/sput: vAA, field@BBBB
    if (opcode >= 0x60 && opcode <= 0x6d) {
      emit(start, name, `${v(vAA)}, ${fieldRef(ctx, cu1)}`);
      pos += 2; continue;
    }

    // Format 21t: if-*z vAA, +BBBB
    if (opcode >= 0x38 && opcode <= 0x3d) {
      emit(start, name, `${v(vAA)}, ${shex(s16(cu1) * 2)}`);
      pos += 2; continue;
    }

    // Format 22c: op vA, vB, ref@CCCC
    if (opcode === 0x20 || opcode === 0x23 || (opcode >= 0x52 && opcode <= 0x5f)) {
      const vA = (cu0 >> 8) & 0xf;
      const vB = (cu0 >> 12) & 0xf;
      const ref = opcode === 0x20 ? typeRef(ctx, cu1)
                : opcode === 0x23 ? typeRef(ctx, cu1)
                : fieldRef(ctx, cu1);
      emit(start, name, `${v(vA)}, ${v(vB)}, ${ref}`);
      pos += 2; continue;
    }

    // Format 22t: if-* vA, vB, +CCCC
    if (opcode >= 0x32 && opcode <= 0x37) {
      const vA = (cu0 >> 8) & 0xf;
      const vB = (cu0 >> 12) & 0xf;
      emit(start, name, `${v(vA)}, ${v(vB)}, ${shex(s16(cu1) * 2)}`);
      pos += 2; continue;
    }

    // Format 23x: op vAA, vBB, vCC (cmp*, aget/aput)
    if ((opcode >= 0x2d && opcode <= 0x31) || (opcode >= 0x44 && opcode <= 0x51)) {
      const vBB = cu1 & 0xff;
      const vCC = (cu1 >> 8) & 0xff;
      emit(start, name, `${v(vAA)}, ${v(vBB)}, ${v(vCC)}`);
      pos += 2; continue;
    }

    // Format 22s: op vA, vB, #+CCCC (binary lit16 ops, 0xd0-0xd7)
    if (opcode >= 0xd0 && opcode <= 0xd7) {
      const vA = (cu0 >> 8) & 0xf;
      const vB = (cu0 >> 12) & 0xf;
      emit(start, name, `${v(vA)}, ${v(vB)}, ${shex(s16(cu1))}`);
      pos += 2; continue;
    }

    // Format 22b: op vAA, vBB, #+CC (binary lit8 ops, 0xd8-0xe2)
    if (opcode >= 0xd8 && opcode <= 0xe2) {
      const vBB = cu1 & 0xff;
      const lit = s8((cu1 >> 8) & 0xff);
      emit(start, name, `${v(vAA)}, ${v(vBB)}, ${shex(lit)}`);
      pos += 2; continue;
    }

    // Format binary 23x ops: 0x90-0xaf (add-int, etc. — 3-register form)
    if (opcode >= 0x90 && opcode <= 0xaf) {
      const vBB = cu1 & 0xff;
      const vCC = (cu1 >> 8) & 0xff;
      emit(start, name, `${v(vAA)}, ${v(vBB)}, ${v(vCC)}`);
      pos += 2; continue;
    }

    // ── 3-code-unit formats ─────────────────────────────────────────────────
    if (pos + 2 >= insns.length) { pos += 2; continue; }
    const cu2 = insns[pos + 2];

    // Format 32x: move/16 vAAAA, vBBBB
    if (opcode === 0x03 || opcode === 0x06 || opcode === 0x09) {
      emit(start, name, `${v(cu1)}, ${v(cu2)}`);
      pos += 3; continue;
    }

    // Format 30t: goto/32 +AAAAAAAA
    if (opcode === 0x2a) {
      const off32 = u32pair(cu1, cu2) | 0; // signed int
      emit(start, 'goto/32', shex(off32 * 2));
      pos += 3; continue;
    }

    // Format 31i: const vAA, #+BBBBBBBB
    if (opcode === 0x14) {
      const lit = u32pair(cu1, cu2) | 0;
      emit(start, 'const', `${v(vAA)}, ${shex(lit)}`);
      pos += 3; continue;
    }

    // Format 31i: const-wide/32 vAA, #+BBBBBBBB
    if (opcode === 0x17) {
      const lit = u32pair(cu1, cu2) | 0;
      emit(start, 'const-wide/32', `${v(vAA)}, ${shex(lit)}`);
      pos += 3; continue;
    }

    // Format 31c: const-string/jumbo vAA, string@BBBBBBBB
    if (opcode === 0x1b) {
      const idx = u32pair(cu1, cu2);
      emit(start, 'const-string/jumbo', `${v(vAA)}, ${stringRef(ctx, idx)}`);
      pos += 3; continue;
    }

    // Format 31t: fill-array-data / packed-switch / sparse-switch vAA, +BBBBBBBB
    if (opcode === 0x26 || opcode === 0x2b || opcode === 0x2c) {
      const off32 = u32pair(cu1, cu2) | 0;
      emit(start, name, `${v(vAA)}, ${shex(off32 * 2)}`);
      pos += 3; continue;
    }

    // Format 35c: op {vC..vG}, thing@BBBB
    // A|G|op BBBB F|E|D|C
    if ((opcode >= 0x6e && opcode <= 0x72) || opcode === 0x24) {
      const A = (vAA >> 4) & 0xf; // arg count
      const G = vAA & 0xf;
      const refIdx = cu1;
      const C = cu2 & 0xf;
      const D = (cu2 >> 4) & 0xf;
      const E = (cu2 >> 8) & 0xf;
      const F = (cu2 >> 12) & 0xf;
      const allRegs = [C, D, E, F, G];
      const regsStr = regList(allRegs, A);
      const ref = opcode === 0x24 ? typeRef(ctx, refIdx) : methodRef(ctx, refIdx);
      emit(start, name, `${regsStr}, ${ref}`);
      pos += 3; continue;
    }

    // Format 3rc: op {vCCCC..vNNNN}, thing@BBBB
    // AA|op BBBB CCCC
    if ((opcode >= 0x74 && opcode <= 0x78) || opcode === 0x25) {
      const count = vAA;
      const refIdx = cu1;
      const firstReg = cu2;
      const lastReg = firstReg + count - 1;
      const regsStr = count === 0 ? '{}' : `{${v(firstReg)} .. ${v(lastReg)}}`;
      const ref = opcode === 0x25 ? typeRef(ctx, refIdx) : methodRef(ctx, refIdx);
      emit(start, name, `${regsStr}, ${ref}`);
      pos += 3; continue;
    }

    // ── 5-code-unit: const-wide ─────────────────────────────────────────────
    if (opcode === 0x18) {
      if (pos + 4 < insns.length) {
        const lo = u32pair(insns[pos + 1], insns[pos + 2]);
        const hi = u32pair(insns[pos + 3], insns[pos + 4]);
        emit(start, 'const-wide', `${v(vAA)}, ${hex(hi)}${lo.toString(16).padStart(8, '0')}`);
        pos += 5;
      } else {
        pos += 5;
      }
      continue;
    }

    // ── Unknown / unimplemented opcode ──────────────────────────────────────
    emit(start, `# unknown-op`, hex(opcode));
    pos += 1;
  }

  // Suppress the p() import warning — it's available for future use with debug info
  void p;

  return lines;
}
