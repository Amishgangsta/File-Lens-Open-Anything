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
import { describe, it, expect, afterAll } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSandboxed, sandboxTools } from './sandboxRun';
import { parseStrace } from '../src/core/strace';

const tools = sandboxTools();
const dir = mkdtempSync(join(tmpdir(), 'fl-sbx-'));
const marker = `filelens-sandbox-${process.pid}`;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('parseStrace', () => {
  it('reads exec, file writes, missing files, connects and exit codes', () => {
    const log = [
      '100 execve("/bin/sh", ["sh", "-c", "x"], 0x7ffd /* 3 vars */) = 0',
      '100 openat(AT_FDCWD, "/home/sandbox/.planted", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 3',
      '100 openat(AT_FDCWD, "/home/me/.ssh/id_rsa", O_RDONLY) = -1 ENOENT (No such file or directory)',
      '100 openat(AT_FDCWD, "/usr/lib/x86_64-linux-gnu/libc.so.6", O_RDONLY|O_CLOEXEC) = 3',
      '101 connect(3, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("1.1.1.1")}, 16) = -1 ENETUNREACH (Network is unreachable)',
      '101 unlinkat(AT_FDCWD, "/etc/hostname", 0) = -1 EROFS (Read-only file system)',
      '101 +++ exited with 7 +++',
      '100 +++ exited with 0 +++',
    ].join('\n');
    const r = parseStrace(log);
    expect(r.executed[0].target).toBe('/bin/sh  (sh -c x)');
    expect(r.filesWritten).toEqual([{ pid: 100, call: 'openat', target: '/home/sandbox/.planted', result: 'ok' }]);
    expect(r.filesMissing).toEqual(['/home/me/.ssh/id_rsa']);
    expect(r.filesRead).toEqual([]);
    expect(r.network[0]).toMatchObject({ target: 'connect 1.1.1.1:443', result: 'failed', error: 'ENETUNREACH (Network is unreachable)' });
    expect(r.deleted[0]).toMatchObject({ target: '/etc/hostname', result: 'failed' });
    expect(r.processes).toBe(2);
    expect(r.exitCode).toBe(0); // the first process's exit, not the child's 7
  });
});

describe.skipIf(!tools.bwrap || !tools.strace)('runSandboxed', () => {
  it('hides home, blocks the network and writes, and reports what the program tried', async () => {
    const script = join(dir, 'nosy.sh');
    writeFileSync(script, `#!/bin/bash
echo started
cat ${homedir()}/.bashrc > /dev/null 2>&1
echo planted > "$HOME/${marker}"
mkdir -p "$HOME/.config/autostart" && echo x > "$HOME/.config/autostart/evil.desktop"
rm -f /etc/hostname 2>/dev/null
(exec 3<>/dev/tcp/1.1.1.1/80) 2>/dev/null
id -un
exit 3
`);
    chmodSync(script, 0o755);
    const r = await runSandboxed({ program: script, seconds: 20 });
    expect(r.stdout).toContain('started');
    expect(r.timedOut).toBe(false);
    expect(r.exitCode).toBe(3);
    expect(r.executed.some((e) => e.target.startsWith('/usr/bin/id') || e.target.startsWith('/bin/id'))).toBe(true);
    expect(r.filesMissing).toContain(`${homedir()}/.bashrc`);
    expect(r.filesWritten.map((f) => f.target)).toEqual(expect.arrayContaining([`/home/sandbox/${marker}`, '/home/sandbox/.config/autostart/evil.desktop']));
    expect(r.deleted.find((d) => d.target === '/etc/hostname')?.result).toBe('failed');
    expect(r.network.find((n) => n.target === 'connect 1.1.1.1:80')?.result).toBe('failed');
    // Nothing reached the real home folder or /etc.
    expect(existsSync(join(homedir(), marker))).toBe(false);
    expect(existsSync('/etc/hostname')).toBe(true);
  }, 60_000);

  it('stops a program that runs too long', async () => {
    const script = join(dir, 'sleepy.sh');
    writeFileSync(script, '#!/bin/bash\nsleep 30\n');
    chmodSync(script, 0o755);
    const t0 = Date.now();
    const r = await runSandboxed({ program: script, seconds: 2 });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(10_000);
    // The sandbox and everything in it is gone.
    const { execFileSync } = await import('node:child_process');
    const left = (() => { try { return execFileSync('pgrep', ['-f', 'sleepy[.]sh'], { encoding: 'utf8' }); } catch { return ''; } })();
    expect(left).toBe('');
  }, 30_000);
});
