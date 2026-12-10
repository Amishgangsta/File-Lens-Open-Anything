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
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fridaTools } from '../electron/fridaGadget';
import { elfLinkBase, fridaPcSessions } from './fridaPc';
import { parseFridaHooks } from './engine';

const PROG = `${homedir()}/test-programs/frida/fridame`; // File Lens's own test program (fridame.c next to it)
const CRASH = `${homedir()}/test-programs/crash/crashme-x64`;
const DIR = join(__dirname, '..', 'electron', 'frida');
const python = existsSync(PROG) ? (await fridaTools()).python : null;

describe('Frida PC helpers', () => {
  it('reads hooks and the link base', () => {
    expect(parseFridaHooks(['secret_check=1', '0x1309', 'strcmp=-1'])).toEqual([{ where: 'secret_check', replaceReturn: 1 }, { where: '0x1309' }, { where: 'strcmp', replaceReturn: -1 }]);
    expect(parseFridaHooks('a, b=0x10')).toEqual([{ where: 'a' }, { where: 'b', replaceReturn: 16 }]);
    expect(elfLinkBase('/usr/bin/true')).toBe(0); // PIE
  });
});

describe.skipIf(!python)('Frida on PC programs (runs File Lens\'s own test programs)', () => {
  it('traces files, network, commands, code loading and environment, with Code-view callers; a hook changes a result', async () => {
    const s = fridaPcSessions.create(python!, DIR);
    await s.spawnProgram(PROG, ['7'], { hooks: [{ where: 'secret_check', replaceReturn: 1 }] });
    await s.waitEnd(15000);
    const st = await s.end();
    const ev = (api: string) => st.events.find((e) => e.api === api);
    expect(ev('getenv')?.detail).toBe('HOME'); expect(ev('getenv')?.stack[0].codeView).toBe('0x1355');
    expect(ev('fopen')).toBeDefined();
    expect(st.events.find((e) => e.detail === '/proc/self/status')?.count).toBe(3);
    expect(ev('connect')?.detail).toBe('127.0.0.1:9'); expect(ev('connect')?.stack[0].codeView).toBe('0x1404');
    expect(ev('dlopen')?.detail).toBe('libm.so.6');
    expect(ev('system')?.detail).toBe('/bin/true');
    expect(st.hooks).toEqual([expect.objectContaining({ where: 'secret_check', codeView: '0x1309', changesReturn: true })]);
    expect(ev('secret_check')?.detail).toMatch(/^\(0x7, .*\) → 0x0 changed to 0x1$/);
    expect(st.output).toContain('ACCESS GRANTED');
    expect(st.exitCode).toBe(0);
    expect(fridaPcSessions.all()).toHaveLength(0);
  }, 60000);

  it('without the change the program refuses (exit 3); a hook by Code-view address works; scripts send messages', async () => {
    const s = fridaPcSessions.create(python!, DIR);
    await s.spawnProgram(PROG, ['7'], { watch: false, hooks: [{ where: '0x1309' }] });
    await s.loadScript('send({ main: Process.mainModule.name })');
    await s.waitEnd(15000);
    const st = await s.end();
    expect(st.output).toContain('access denied');
    expect(st.exitCode).toBe(3);
    expect(st.events.map((e) => e.api)).toEqual(['0x1309']);
    expect(st.scriptMessages).toContainEqual({ script: 's1', payload: { main: 'fridame' } });
  }, 60000);

  it.skipIf(!existsSync(CRASH))('reports a crashing program', async () => {
    const s = fridaPcSessions.create(python!, DIR);
    await s.spawnProgram(CRASH, ['16'], { watch: false });
    await s.waitEnd(15000);
    const st = await s.end();
    expect(st.state).toBe('ended');
    expect(st.crash).toMatch(/^access-violation \(write at 0x10\) at level4 \(Code view 0x1385\)$/);
    expect(st.crashStack?.slice(0, 4)).toEqual(['level4 (Code view 0x1385)', 'level3 (Code view 0x13ca)', 'level2 (Code view 0x140d)', 'level1 (Code view 0x142e)']);
  }, 60000);
});
