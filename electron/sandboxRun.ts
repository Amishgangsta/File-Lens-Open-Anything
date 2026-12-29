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
/**
 * Runs a Linux program inside a bubblewrap sandbox under strace and reports what it did.
 * The sandbox sees the system read-only; home folders, removable media and /run are replaced
 * by empty temporary folders, so personal files are invisible; the network is cut off unless
 * the person allows it; and the program is stopped after a time limit. This still runs the
 * program, so it is only done when the person explicitly asks.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { parseStrace, type RuntimeReport } from '../src/core/strace';

export type SandboxRequest = { program: string; args?: string[]; seconds?: number; allowNetwork?: boolean };
export type SandboxResult = RuntimeReport & {
  program: string;
  args: string[];
  seconds: number;
  allowNetwork: boolean;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  sandbox: string[];
};

const TRACE = 'execve,execveat,open,openat,openat2,creat,unlink,unlinkat,rename,renameat,renameat2,rmdir,connect,bind,sendto';

export function sandboxTools(): { bwrap: boolean; strace: boolean } {
  return { bwrap: existsSync('/usr/bin/bwrap'), strace: existsSync('/usr/bin/strace') };
}

/** The bubblewrap arguments: what the program can and cannot see. */
export function sandboxArgs(appDir: string, outDir: string, allowNetwork: boolean): string[] {
  return [
    '--ro-bind', '/', '/',
    '--tmpfs', '/home', '--tmpfs', '/root', '--tmpfs', '/media', '--tmpfs', '/mnt', '--tmpfs', '/run', '--tmpfs', '/tmp', '--tmpfs', '/var/tmp',
    '--dev', '/dev', '--proc', '/proc',
    '--ro-bind', appDir, '/tmp/app',
    '--bind', outDir, '/tmp/out',
    '--dir', '/home/sandbox', '--setenv', 'HOME', '/home/sandbox', '--setenv', 'USER', 'sandbox', '--unsetenv', 'DISPLAY', '--unsetenv', 'WAYLAND_DISPLAY', '--unsetenv', 'DBUS_SESSION_BUS_ADDRESS',
    '--chdir', '/home/sandbox',
    '--unshare-all', ...(allowNetwork ? ['--share-net'] : []),
    '--die-with-parent', '--new-session',
  ];
}

export function runSandboxed(req: SandboxRequest): Promise<SandboxResult> {
  const program = req.program;
  if (!existsSync(program) || !statSync(program).isFile()) return Promise.reject(new Error('The program file was not found.'));
  if (!existsSync('/usr/bin/bwrap') || !existsSync('/usr/bin/strace')) return Promise.reject(new Error('Running in the sandbox needs bubblewrap (bwrap) and strace.'));
  const seconds = Math.max(1, Math.min(120, Math.floor(req.seconds ?? 15)));
  const args = (req.args ?? []).map(String).slice(0, 50);
  const allowNetwork = req.allowNetwork === true;
  const out = mkdtempSync(join(tmpdir(), 'fl-run-'));
  const sandbox = sandboxArgs(dirname(program), out, allowNetwork);
  const inside = `/tmp/app/${basename(program)}`;
  return new Promise((resolve, reject) => {
    const p = spawn('/usr/bin/bwrap', [...sandbox, '/usr/bin/strace', '-f', '-q', '-s', '512', '-e', `trace=${TRACE}`, '-o', '/tmp/out/trace', inside, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' }, detached: true,
    });
    let stdout = '', stderr = '', timedOut = false;
    p.stdout.on('data', (d: Buffer) => { stdout = (stdout + d.toString()).slice(0, 64 * 1024); });
    p.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(0, 64 * 1024); });
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-p.pid!, 'SIGKILL'); } catch { p.kill('SIGKILL'); } }, seconds * 1000);
    p.on('error', (e) => { clearTimeout(timer); rmSync(out, { recursive: true, force: true }); reject(e); });
    p.on('close', () => {
      clearTimeout(timer);
      let log = '';
      try { log = readFileSync(join(out, 'trace'), 'utf8'); } catch { /* no trace */ }
      rmSync(out, { recursive: true, force: true });
      const report = parseStrace(log);
      resolve({ ...report, program, args, seconds, allowNetwork, timedOut, stdout, stderr, sandbox: ['system read-only', 'home folders hidden', allowNetwork ? 'network allowed' : 'no network', `time limit ${seconds} s`] });
    });
  });
}
