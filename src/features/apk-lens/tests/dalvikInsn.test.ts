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
import { describe, expect, it } from 'vitest';
import { instructionWidth, scanInstructions } from '../lib/dalvikInsn';

describe('dalvikInsn', () => {
  it('gives each format its width in code units', () => {
    const w = (op: number) => instructionWidth(new Uint16Array([op, 0, 0, 0, 0]), 0);
    expect(w(0x0e)).toBe(1); // return-void 10x
    expect(w(0x1a)).toBe(2); // const-string 21c
    expect(w(0x1b)).toBe(3); // const-string/jumbo 31c
    expect(w(0x18)).toBe(5); // const-wide 51l
    expect(w(0x6e)).toBe(3); // invoke-virtual 35c
    expect(w(0x74)).toBe(3); // invoke-virtual/range 3rc
    expect(w(0xfa)).toBe(4); // invoke-polymorphic 45cc
  });

  it('sizes switch and array payloads', () => {
    // packed-switch-payload with 3 targets: 4 + 3*2 units
    expect(instructionWidth(new Uint16Array([0x0100, 3, 0, 0]), 0)).toBe(10);
    // sparse-switch-payload with 2 entries: 2 + 2*4 units
    expect(instructionWidth(new Uint16Array([0x0200, 2]), 0)).toBe(10);
    // fill-array-data-payload: 5 elements of 4 bytes = 20 bytes = 10 units, plus 4
    expect(instructionWidth(new Uint16Array([0x0300, 4, 5, 0]), 0)).toBe(14);
  });

  it('skips over payload data instead of decoding it as instructions', () => {
    const insns = new Uint16Array([
      0x0300, 1, 2, 0, 0x6e6e,  // fill-array-data-payload: 2 one-byte elements (bytes 0x6e 0x6e)
      0x2071, 0x0007, 0x0000,   // invoke-static {}, method@7
      0x000e,
    ]);
    const scan = scanInstructions(insns);
    expect(scan.complete).toBe(true);
    expect(scan.invokes).toEqual([{ pc: 5, opcode: 0x71, index: 7 }]);
  });

  it('stops and reports incomplete on a truncated instruction', () => {
    const scan = scanInstructions(new Uint16Array([0x106e, 0x0001])); // invoke needs 3 units
    expect(scan.complete).toBe(false);
  });
});
