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
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { gdbSessions, parseMiLine } from './gdbSession';

const hasGdb = (() => { try { execFileSync('gdb', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const PROG = `${homedir()}/test-programs/crash/crashme-x64`;

describe('GDB machine-interface parsing', () => {
  it('reads results, stops, notices and streams', () => {
    expect(parseMiLine('12^done,bkpt={number="1",type="breakpoint",addr="0x0000555555555360",func="level4",times="0"}')).toMatchObject({ kind: 'result', token: 12, class: 'done', data: { bkpt: { number: '1', func: 'level4' } } });
    expect(parseMiLine('*stopped,reason="signal-received",signal-name="SIGSEGV",frame={addr="0x1",func="f",args=[{name="p",value="0x10"}]}')).toMatchObject({ kind: 'exec', class: 'stopped', data: { reason: 'signal-received', frame: { func: 'f', args: [{ name: 'p', value: '0x10' }] } } });
    expect(parseMiLine('~"Breakpoint 1 at 0x1360: file a.c, line 8.\\n"')).toEqual({ kind: 'console', text: 'Breakpoint 1 at 0x1360: file a.c, line 8.\n' });
    expect(parseMiLine('^done,register-names=["rax","rbx"]')?.data).toEqual({ 'register-names': ['rax', 'rbx'] });
    expect(parseMiLine('hello from the program')).toEqual({ kind: 'program', text: 'hello from the program' });
    expect(parseMiLine('(gdb) ')).toBeUndefined();
  });
});

describe.skipIf(!hasGdb || !existsSync(PROG))('GDB sessions (runs ~/test-programs/crash/crashme-x64, File Lens\'s own test program)', () => {
  it('stops at a function and at a Code-view address, steps, reads registers, and ends cleanly', async () => {
    const s = await gdbSessions.begin(PROG, ['16'], 'main', ['level3']);
    try {
      expect(s.status.stop?.frame?.function).toBe('main');
      await s.command('continue');
      expect(s.status.stop?.frame?.function).toBe('level3');
      expect((await s.backtrace()).map((f) => f.function)).toEqual(['level3', 'level2', 'level1', 'main']);
      await s.breakAt(0x1360); // level4, as the Code view shows it
      await s.command('continue');
      expect(s.status.stop?.frame).toMatchObject({ function: 'level4', fileAddress: '0x1360' });
      expect((await s.registers()).find((r) => r.name === 'rdi')?.value).toBe('0x10');
      await s.command('continue');
      expect(s.status.stop).toMatchObject({ reason: 'signal-received', signal: 'SIGSEGV' });
      await s.command('continue');
      expect(s.status).toMatchObject({ state: 'exited', stop: { reason: 'killed by a signal', signal: 'SIGSEGV' } });
    } finally { await s.end(); }
    expect(gdbSessions.all()).toHaveLength(0);
  }, 60000);

  it('captures program output and the exit code', async () => {
    const s = await gdbSessions.begin('/usr/bin/echo', ['hello from echo'], 'run');
    try { expect(s.status.stop).toMatchObject({ reason: 'exited normally', exitCode: 0 }); expect(s.status.programOutput).toContain('hello from echo'); }
    finally { await s.end(); }
  }, 30000);
});
