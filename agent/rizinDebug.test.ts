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
import { rizinDebugSessions } from './rizinDebug';

const hasRizin = (() => { try { execFileSync('rizin', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const PROG = `${homedir()}/test-programs/crash/crashme-x64`;

describe.skipIf(!hasRizin || !existsSync(PROG))('Rizin debugger sessions (runs ~/test-programs/crash/crashme-x64, File Lens\'s own test program)', () => {
  it('stops at main, a name and a Code-view address; steps; runs to the crash; the crash ends the program', async () => {
    const s = await rizinDebugSessions.begin(PROG, ['16'], 'main', ['level3']);
    try {
      expect(s.status.stop).toMatchObject({ fileAddress: '0x1170', function: 'main' });
      expect(s.status.breakpoints.map((b) => b.where)).toEqual(['level3']); // the stop at main was only for starting
      await s.action('continue');
      expect(s.status.stop).toMatchObject({ reason: 'breakpoint-hit', function: 'level3', fileAddress: '0x13b0' });
      expect((await s.backtrace()).slice(0, 4).map((f) => f.fileAddress)).toEqual(['0x13b0', '0x140d', '0x142e', '0x120b']);
      await s.breakAt(0x1360);
      await s.action('continue');
      expect(s.status.stop).toMatchObject({ function: 'level4', fileAddress: '0x1360' });
      expect((await s.registers()).find((r) => r.name === 'rdi')?.value).toMatch(/^0x0*10$/);
      await s.action('stepi');
      expect(s.status.stop?.fileAddress).toBe('0x1362');
      expect((await s.disassemble(1))[0].fileAddress).toBe('0x1362');
      await s.action('finish'); // level4 crashes before it returns
      expect(s.status.stop).toMatchObject({ reason: 'signal-received', signal: 'SIGSEGV', fileAddress: '0x1385' });
      await s.action('continue');
      expect(s.status).toMatchObject({ state: 'exited', stop: { reason: 'killed by a signal', signal: 'SIGSEGV' } });
    } finally { await s.end(); }
    expect(rizinDebugSessions.all()).toHaveLength(0);
  }, 90000);

  it('captures program output and the exit code', async () => {
    const s = await rizinDebugSessions.begin('/usr/bin/echo', ['hello from echo'], 'run');
    try { expect(s.status.stop).toMatchObject({ reason: 'exited normally', exitCode: 0 }); expect(s.status.programOutput).toBe('hello from echo\n'); }
    finally { await s.end(); }
    const f = await rizinDebugSessions.begin('/usr/bin/false', [], 'run');
    try { expect(f.status.stop).toMatchObject({ reason: 'exited normally', exitCode: 1 }); } finally { await f.end(); }
  }, 60000);
});
