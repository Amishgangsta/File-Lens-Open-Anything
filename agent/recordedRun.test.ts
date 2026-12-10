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
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compareRuns, keyBytes, lineDiff, listRuns, loadRun, recordRun } from './recordedRun';

const ASKME = `${homedir()}/test-programs/runs/askme`; // File Lens's own test program (askme.c next to it)
const ok = existsSync('/usr/bin/bwrap') && existsSync('/usr/bin/strace') && existsSync(ASKME);
const runsDir = mkdtempSync(join(tmpdir(), 'fl-runs-test-'));
afterAll(() => rmSync(runsDir, { recursive: true, force: true }));

describe('recorded run helpers', () => {
  it('turns key names into terminal bytes', () => {
    expect(keyBytes('enter')).toBe('\r'); expect(keyBytes('ctrl-c')).toBe('\x03'); expect(keyBytes('Up')).toBe('\x1b[A'); expect(keyBytes('ctrl+d')).toBe('\x04');
    expect(() => keyBytes('hyper')).toThrow(/Unknown key/);
  });
  it('diffs lines', () => {
    expect(lineDiff(['a', 'b', 'c'], ['a', 'x', 'c']).filter((d) => d.op !== ' ')).toEqual([{ op: '+', line: 'x' }, { op: '-', line: 'b' }]);
  });
});

describe.skipIf(!ok)('recorded runs (run File Lens\'s own test program in the sandbox)', () => {
  it('answers questions, records screen, exit, files and activity; Ctrl+C reaches only the program; two runs compare', async () => {
    const a = await recordRun(ASKME, { runsDir, name: 'quit', steps: [{ wait_for: 'Name\\?' }, { send: 'Randy' }, { key: 'enter' }, { wait_for: 'Choice\\?' }, { send: '2\r' }] });
    expect(a.steps.every((s) => s.result.ok)).toBe(true);
    expect(a.exitCode).toBe(0);
    expect(a.screen).toEqual(['AskMe 1.0  terminal 100x30, tty yes', 'Name? Randy', 'Hello, Randy!', 'Menu: [1] count  [2] quit', 'Choice? 2', 'bye Randy']);
    expect(a.files).toEqual([expect.objectContaining({ path: '/home/sandbox/notes.txt', change: 'created', size: 11, kept: 'files/home/notes.txt' })]);
    expect(readFileSync(join(a.dir, 'files/home/notes.txt'), 'utf8')).toBe('name=Randy\n');
    expect(a.activity.executed.map((e) => e.target)).toEqual(['/run/fl-app/askme']);
    expect(a.activity.deleted.map((e) => e.target)).toContain('/tmp/askme.lock');
    const cast = readFileSync(join(a.dir, 'recording.cast'), 'utf8').trim().split('\n');
    expect(JSON.parse(cast[0])).toMatchObject({ version: 2, width: 100, height: 30 });

    const b = await recordRun(ASKME, { runsDir, name: 'count', steps: [{ wait_for: 'Name\\?' }, { send: 'Bob\r' }, { wait_for: 'Choice\\?' }, { send: '1\r' }, { wait_for: 'counting 5' }, { resize: [60, 8] }, { key: 'ctrl-c' }, { wait_for: 'interrupted' }] });
    expect(b.exitCode).toBe(130); expect(b.signal).toBeNull();
    expect(b.screen.at(-1)).toBe('interrupted');
    expect(b.cols).toBe(100); // the size it started with; the recording holds the resize
    expect(listRuns(runsDir).map((r) => r.id)).toEqual([b.id, a.id]);
    const c = compareRuns(loadRun(a.id, runsDir), loadRun(b.id, runsDir));
    expect(c.same).toBe(false);
    expect(c.differences[0]).toBe('Exit: exit code 0 → exit code 130');
    expect(c.files.differentContent).toEqual(['created /home/sandbox/notes.txt']);
    expect(compareRuns(a, a).same).toBe(true);
  }, 90000);

  it('Ctrl+C ends a program without a handler; signal steps; the time limit', async () => {
    const cat = await recordRun('/usr/bin/cat', { runsDir, steps: [{ send: 'echo me\r' }, { wait_for: 'echo me\\n.*echo me' }, { key: 'ctrl-c' }] });
    expect(cat.signal).toBe('SIGINT');
    const term = await recordRun('/usr/bin/sleep', { runsDir, args: ['30'], steps: [{ wait_ms: 300 }, { signal: 'SIGTERM' }] });
    expect(term.signal).toBe('SIGTERM'); expect(term.timedOut).toBe(false);
    const slow = await recordRun('/usr/bin/sleep', { runsDir, args: ['30'], seconds: 1 });
    expect(slow.timedOut).toBe(true);
  }, 90000);
});
