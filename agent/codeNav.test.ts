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
import { codeAddressInfo, codeBytes, codeBytesFind, codeCursor, codeGoto, codeRizin } from './engine';

const rizin = ['/usr/bin/rizin', '/usr/local/bin/rizin'].some((p) => existsSync(p));
const dir = mkdtempSync(join(tmpdir(), 'fl-nav-')); const exe = join(dir, 'nav.exe'); writeFileSync(exe, makeTestExe());
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(!rizin)('getting around a program', () => {
  it('goes to places, back and forward, and knows file offsets', async () => {
    const a = (await codeGoto(exe, 'entry0', { around: 2 })).report;
    expect(a).toMatchObject({ address: '0x401000', section: '.text', fileOffset: '0x200', inFunction: { name: 'entry0', plus: 0 } });
    expect(a.code.some((l) => l.startsWith('▶ 0x401000'))).toBe(true);
    const b = (await codeGoto(exe, 'offset:0x20c')).report; expect([b.address, b.inFunction?.plus, b.back]).toEqual(['0x40100c', 0xc, 1]);
    expect((await codeCursor(exe, 'back')).report.address).toBe('0x401000');
    expect((await codeCursor(exe, 'forward')).report.address).toBe('0x40100c');
    await expect(codeCursor(exe, 'forward')).rejects.toThrow(/Nothing to go forward/);
    expect((await codeAddressInfo(exe, '0x401264')).report).toMatchObject({ fileOffset: '0x464', section: '.text' });
  });
  it('reads and finds bytes, and runs only reading rizin commands', async () => {
    const r = (await codeBytes(exe, '0x401264', { length: 22 })).report;
    expect(r.asData.text).toBe('Software\\FileLensTest'); expect(r.dump[0]).toContain('Software');
    expect((await codeBytesFind(exe, { text: 'FileLensTest' })).report.hits.map((h) => h.address)).toEqual(['0x40126d']);
    const w = (await codeBytesFind(exe, { hex: '6a ?? 68' })).report; expect(w.hits[0]).toMatchObject({ address: '0x40100a', inFunction: 'entry0+0xa' });
    await expect(codeBytesFind(exe, { hex: 'zz' })).rejects.toThrow(/hex/);
    expect((await codeRizin(exe, 'afi @ entry0')).report.output).toContain('name: entry0');
    for (const bad of ['!id', 'pd 1;!id', 'wx 90 @ 0x401000', 'o /etc/passwd', 'px 4 > /tmp/x', 'e io.cache=true', 'pd 1 | sh', '`!id`']) await expect(codeRizin(exe, bad), bad).rejects.toThrow(/not allowed/);
  });
});
