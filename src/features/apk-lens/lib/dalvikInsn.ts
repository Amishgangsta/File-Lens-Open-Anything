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
 * Dalvik instruction widths and a linear code scanner.
 *
 * Every instruction is 1–5 16-bit code units long, decided by its opcode's format
 * (Android "Dalvik bytecode" and "Dalvik executable instruction formats" specs). Switch
 * and array-data payloads sit inside the instruction stream as pseudo-instructions that
 * start with opcode 0x00 and an ident in the high byte, and have their own lengths.
 *
 * Stepping by the real width matters: stepping by one code unit lands inside operands,
 * so a register or index byte that happens to equal 0x1a or 0x6e would be read as a
 * const-string or an invoke that does not exist.
 */

/** Width in code units for each opcode, from its instruction format. */
export const OPCODE_WIDTH: Uint8Array = (() => {
  const w = new Uint8Array(256).fill(1); // 10x / 11x / 12x / 11n / 10t and unused opcodes
  const set = (from: number, to: number, width: number) => { for (let o = from; o <= to; o++) w[o] = width; };
  set(0x02, 0x02, 2); set(0x03, 0x03, 3);        // move/from16 22x, move/16 32x
  set(0x05, 0x05, 2); set(0x06, 0x06, 3);        // move-wide/from16, move-wide/16
  set(0x08, 0x08, 2); set(0x09, 0x09, 3);        // move-object/from16, move-object/16
  set(0x13, 0x13, 2); set(0x14, 0x14, 3);        // const/16 21s, const 31i
  set(0x15, 0x15, 2); set(0x16, 0x16, 2);        // const/high16 21h, const-wide/16 21s
  set(0x17, 0x17, 3); set(0x18, 0x18, 5);        // const-wide/32 31i, const-wide 51l
  set(0x19, 0x19, 2);                            // const-wide/high16 21h
  set(0x1a, 0x1a, 2); set(0x1b, 0x1b, 3);        // const-string 21c, const-string/jumbo 31c
  set(0x1c, 0x1c, 2); set(0x1f, 0x20, 2);        // const-class, check-cast 21c, instance-of 22c
  set(0x22, 0x23, 2);                            // new-instance 21c, new-array 22c
  set(0x24, 0x26, 3);                            // filled-new-array 35c, /range 3rc, fill-array-data 31t
  set(0x29, 0x29, 2); set(0x2a, 0x2c, 3);        // goto/16 20t, goto/32 30t, packed/sparse-switch 31t
  set(0x2d, 0x31, 2);                            // cmp* 23x
  set(0x32, 0x3d, 2);                            // if-* 22t, if-*z 21t
  set(0x44, 0x51, 2);                            // aget/aput 23x
  set(0x52, 0x5f, 2);                            // iget/iput 22c
  set(0x60, 0x6d, 2);                            // sget/sput 21c
  set(0x6e, 0x72, 3);                            // invoke-* 35c
  set(0x74, 0x78, 3);                            // invoke-*/range 3rc
  set(0x90, 0xaf, 2);                            // binop 23x
  set(0xd0, 0xe2, 2);                            // binop/lit16 22s, binop/lit8 22b
  set(0xfa, 0xfb, 4);                            // invoke-polymorphic 45cc, /range 4rcc
  set(0xfc, 0xfd, 3);                            // invoke-custom 35c, /range 3rc
  set(0xfe, 0xff, 2);                            // const-method-handle, const-method-type 21c
  return w;
})();

export const INVOKE_KINDS: Record<number, string> = {
  0x6e: 'invoke-virtual', 0x6f: 'invoke-super', 0x70: 'invoke-direct', 0x71: 'invoke-static',
  0x72: 'invoke-interface', 0x74: 'invoke-virtual/range', 0x75: 'invoke-super/range',
  0x76: 'invoke-direct/range', 0x77: 'invoke-static/range', 0x78: 'invoke-interface/range',
  0xfa: 'invoke-polymorphic', 0xfb: 'invoke-polymorphic/range',
};

/**
 * Length in code units of the instruction (or payload) starting at `insns[pos]`.
 * Returns 0 when a payload header is truncated, so callers stop instead of guessing.
 */
export function instructionWidth(insns: Uint16Array, pos: number): number {
  const cu0 = insns[pos];
  const opcode = cu0 & 0xff;
  if (opcode === 0x00) {
    const ident = cu0;
    if (ident === 0x0100) {
      // packed-switch-payload: ident, size(u16), first_key(i32), targets[size](i32)
      if (pos + 1 >= insns.length) return 0;
      return 4 + insns[pos + 1] * 2;
    }
    if (ident === 0x0200) {
      // sparse-switch-payload: ident, size(u16), keys[size](i32), targets[size](i32)
      if (pos + 1 >= insns.length) return 0;
      return 2 + insns[pos + 1] * 4;
    }
    if (ident === 0x0300) {
      // fill-array-data-payload: ident, element_width(u16), size(u32), data (padded to code units)
      if (pos + 3 >= insns.length) return 0;
      const elementWidth = insns[pos + 1];
      const size = insns[pos + 2] + insns[pos + 3] * 0x10000;
      return 4 + Math.ceil((elementWidth * size) / 2);
    }
  }
  return OPCODE_WIDTH[opcode];
}

export type ScannedInstruction = {
  /** Offset of the instruction from the start of the method's code, in 16-bit code units. */
  pc: number;
  opcode: number;
  /** For invokes: the method_ids index. For const-string(/jumbo): the string_ids index. */
  index: number;
};

export type CodeScanResult = {
  invokes: ScannedInstruction[];
  constStrings: ScannedInstruction[];
  /** False when the scan stopped early on a truncated or malformed instruction. */
  complete: boolean;
};

/** Reads one code_item's instruction array, or null when it is out of bounds or implausible. */
export function readCodeItemInsns(view: DataView, codeItemOff: number, maxUnits = 1 << 20): Uint16Array | null {
  if (codeItemOff <= 0 || codeItemOff + 16 > view.byteLength) return null;
  const insnsSize = view.getUint32(codeItemOff + 12, true);
  const base = codeItemOff + 16;
  if (insnsSize === 0 || insnsSize > maxUnits || base + insnsSize * 2 > view.byteLength) return null;
  const out = new Uint16Array(insnsSize);
  for (let i = 0; i < insnsSize; i++) out[i] = view.getUint16(base + i * 2, true);
  return out;
}

/** Linear sweep over a method's instructions, collecting invokes and string loads. */
export function scanInstructions(insns: Uint16Array): CodeScanResult {
  const invokes: ScannedInstruction[] = [];
  const constStrings: ScannedInstruction[] = [];
  let pos = 0;
  while (pos < insns.length) {
    const width = instructionWidth(insns, pos);
    if (width === 0 || pos + width > insns.length) return { invokes, constStrings, complete: false };
    const opcode = insns[pos] & 0xff;
    if (opcode in INVOKE_KINDS) {
      invokes.push({ pc: pos, opcode, index: insns[pos + 1] });
    } else if (opcode === 0x1a) {
      constStrings.push({ pc: pos, opcode, index: insns[pos + 1] });
    } else if (opcode === 0x1b) {
      constStrings.push({ pc: pos, opcode, index: insns[pos + 1] + insns[pos + 2] * 0x10000 });
    }
    pos += width;
  }
  return { invokes, constStrings, complete: true };
}
