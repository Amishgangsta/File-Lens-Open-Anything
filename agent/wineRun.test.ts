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
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { makeTestExe, TEST_EXE } from '../src/core/testWinExe';
import { recordRun } from './recordedRun';
import { ensureWineTemplate, isWindowsExe, wineBinary } from './wineRun';

const have = !!wineBinary() && existsSync('/usr/bin/bwrap') && existsSync('/usr/bin/strace');
const dir = mkdtempSync(join(tmpdir(), 'fl-wine-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(!have)('Windows programs under Wine, in the sandbox', () => {
  it('runs File Lens\'s own test program: output, exit code, the file in C:\\, the registry value, the DLLs', async () => {
    const exe = join(dir, 'fl-test.exe'); writeFileSync(exe, makeTestExe()); expect(isWindowsExe(exe)).toBe(true);
    const r = await recordRun(exe, { seconds: 60, runsDir: join(dir, 'runs') });
    expect(r.transcript).toContain(TEST_EXE.output.trim());
    expect([r.exitCode, r.timedOut]).toEqual([TEST_EXE.exitCode, false]);
    expect(r.files.find((f) => f.path === TEST_EXE.file)).toMatchObject({ change: 'created', size: TEST_EXE.fileText.length });
    expect(readFileSync(join(r.dir, r.files.find((f) => f.path === TEST_EXE.file)!.kept!), 'utf8')).toBe(TEST_EXE.fileText);
    // exactly what the program did: Wine's own start-up (services, fonts, temp files) is left out
    expect(r.windows!.registry).toEqual([{ key: `HKEY_CURRENT_USER\\${TEST_EXE.key}`, change: 'key added' }, { key: `HKEY_CURRENT_USER\\${TEST_EXE.key}`, change: 'value added', value: TEST_EXE.value, after: TEST_EXE.data }]);
    expect(r.files.map((f) => f.path)).toEqual([TEST_EXE.file]);
    expect(r.activity.executed).toHaveLength(1); expect(r.activity.network).toEqual([]);
    expect(r.windows!.dlls).toEqual(expect.arrayContaining(['kernel32.dll', 'advapi32.dll', 'ntdll.dll']));
    expect(r.windows!.dlls.some((d) => /^(services|winedevice|plugplay|svchost)/.test(d))).toBe(false);
    expect(r.sandbox[0]).toMatch(/^Windows program under wine-/);
    const t = ensureWineTemplate(); expect(readFileSync(join(t.prefix, 'user.reg'), 'utf8')).not.toContain('FileLensTest'); // the template is untouched
  }, 180_000);

  it('cannot write into C:\\windows (mounted read-only from the template)', async () => {
    const exe = join(dir, 'fl-test-win.exe'); writeFileSync(exe, makeTestExe({ file: 'C:\\windows\\filelens-evil.txt' }));
    const r = await recordRun(exe, { seconds: 60, runsDir: join(dir, 'runs') });
    expect(r.exitCode).toBe(TEST_EXE.exitCode);
    expect(r.files.some((f) => /filelens-evil/.test(f.path))).toBe(false);
    expect(existsSync(join(ensureWineTemplate().prefix, 'drive_c', 'windows', 'filelens-evil.txt'))).toBe(false);
    expect(r.activity.filesWritten.some((e) => /filelens-evil\.txt/.test(e.target) && e.result === 'failed')).toBe(true);
  }, 180_000);
});
