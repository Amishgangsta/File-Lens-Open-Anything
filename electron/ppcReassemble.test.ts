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
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { rebuildDol, rebuildRel } from './ppcReassemble';

const haveTools = spawnSync('powerpc-linux-gnu-as', ['--version']).status === 0;

/** A tiny GameCube program: one code section (a call, a loop, a return, a Gekko paired-single load) and one data section. */
function tinyDol(): Uint8Array {
  const d = new Uint8Array(0x100 + 0x40 + 0x10);
  const w32 = (o: number, v: number) => { d[o] = v >>> 24; d[o + 1] = (v >>> 16) & 255; d[o + 2] = (v >>> 8) & 255; d[o + 3] = v & 255; };
  w32(0x00, 0x100); w32(0x48, 0x80003100); w32(0x90, 0x40);       // text0
  w32(0x1c, 0x140); w32(0x64, 0x80004000); w32(0xac, 0x10);       // data0
  w32(0xe0, 0x80003100);
  const code = [0x9421fff0, 0x7c0802a6, 0x48000011, 0x3863ffff, 0x2c030000, 0x4082fff8, 0xe0230000, 0x7c0803a6, 0x38210010, 0x4e800020, 0x60000000, 0x60000000, 0x4e800020, 0x00000000, 0x00000000, 0x4e800020];
  code.forEach((v, i) => w32(0x100 + i * 4, v));
  for (let i = 0; i < 16; i++) d[0x140 + i] = i * 7;
  return d;
}

describe.skipIf(!haveTools)('X-ray: GameCube program rebuilt from assembly source', () => {
  it('assembles back to the same bytes, with labels at branch targets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-ppc-'));
    const dol = tinyDol();
    const r = await rebuildDol(dol, dir, 'test program');
    expect(r).toMatchObject({ assembled: true, identical: true, differingWords: 0, sections: 2 });
    expect(r.labels).toBeGreaterThanOrEqual(2);
    expect(new Uint8Array(readFileSync(join(dir, 'rebuilt.dol')))).toEqual(dol);
    const src = readFileSync(join(dir, 'main.s'), 'utf8');
    expect(src).toMatch(/bl L_80003118/);
    expect(src).toMatch(/psq_l/);
  }, 60000);

  it('a program module (.rel) is rebuilt identical: header, code with labels, data and relocation table', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-rel-'));
    const rel = new Uint8Array(0x80 + 0x20 + 0x10);
    const w32 = (o: number, v: number) => { rel[o] = v >>> 24; rel[o + 1] = (v >>> 16) & 255; rel[o + 2] = (v >>> 8) & 255; rel[o + 3] = v & 255; };
    w32(0x00, 7); w32(0x0c, 3); w32(0x10, 0x40); w32(0x1c, 3);             // id, 3 sections, section table at 0x40, version 3
    w32(0x40, 0); w32(0x44, 0); w32(0x48, 0x80 | 1); w32(0x4c, 0x20); w32(0x50, 0xa0); w32(0x54, 0x10); // empty, code (exec), data
    [0x9421fff0, 0x48000009, 0x4e800020, 0x60000000, 0x38210010, 0x4bfffff8, 0x4e800020, 0x00000000].forEach((v, i) => w32(0x80 + i * 4, v));
    for (let i = 0; i < 16; i++) rel[0xa0 + i] = 255 - i;
    const r = await rebuildRel(rel, dir, 'Test.rel');
    expect(r).toMatchObject({ identical: true, differingBytes: 0, codeSections: 1 });
    expect(readFileSync(join(dir, 'Test.s'), 'utf8')).toMatch(/L_0000008C:/);
  }, 60000);
});
