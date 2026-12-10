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
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { makeTestExe } from '../src/core/testWinExe';
import { closeAll, codeGoto, identify, sessionShow, targetClose, targetOpen, targetSelect, targetsList } from './engine';

const rizin = ['/usr/bin/rizin', '/usr/local/bin/rizin'].some((p) => existsSync(p));
const dir = mkdtempSync(join(tmpdir(), 'fl-tg-')); const a = join(dir, 'a.exe'), b = join(dir, 'b.txt');
writeFileSync(a, makeTestExe()); writeFileSync(b, 'hello');
afterAll(() => { closeAll(); rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!rizin)('several targets open at once', () => {
  it('opens, lists, switches, uses ids for paths, and closes', async () => {
    const t1 = (await targetOpen(a, { code: true })).report; expect(t1).toMatchObject({ id: 't1', active: true }); expect(t1.functions).toBeGreaterThan(0);
    const t2 = (await targetOpen(b)).report; expect(t2.id).toBe('t2');
    expect((await targetOpen(a)).report.id).toBe('t1');
    const l = (await targetsList()).report; expect(l.active).toBe('t1'); expect(l.targets.map((t) => [t.id, t.codeAnalysed])).toEqual([['t1', true], ['t2', false]]);
    targetSelect('t2'); expect((await identify('active')).ref.name).toBe('b.txt');
    expect((await codeGoto('t1', 'entry0')).report.address).toBe('0x401000');
    expect((await sessionShow()).report).toMatchObject({ targets: 2, active: expect.objectContaining({ id: 't2' }) });
    expect(targetClose().report).toMatchObject({ closed: 't2', active: 't1' });
    expect(() => targetSelect('t9')).toThrow(/No open target/);
    await expect(identify('t2')).rejects.toThrow(/No open target t2/);
  });
});
