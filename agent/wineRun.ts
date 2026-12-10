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
 * Windows programs under Wine, in the same sandbox as Linux programs. A Wine folder (prefix) is made once,
 * inside the sandbox without network, as a template; every run gets real copies of its small, changing parts
 * (registry files, user folders, Program Files), and the sandbox mounts the template's C:\windows (1.3 GB)
 * read-only, so nothing is copied and no run can change it.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const isWindowsExe = (path: string) => { try { const b = readFileSync(path).subarray(0, 0x200); if (b[0] !== 0x4d || b[1] !== 0x5a) return false; const pe = b.readUInt32LE(0x3c); return pe + 4 <= b.length && b.toString('latin1', pe, pe + 4) === 'PE\0\0'; } catch { return false; } };
export const wineBinary = () => ['/usr/bin/wine', '/usr/local/bin/wine', '/opt/wine-stable/bin/wine'].find(existsSync);
export const defaultTemplateDir = () => join(homedir(), '.config', 'filelens', 'wine-template');
// winedbg.exe=d: Wine's crash debugger is never started (a crash in one of Wine's own helpers on a busy machine made it
// hang the run until its time limit); the crash is still printed to the transcript.
export const WINE_ENV = { WINEPREFIX: '/home/sandbox/.wine', WINEDEBUG: '-all', WINEDLLOVERRIDES: 'mscoree,mshtml=;winedbg.exe=d' };
const envArgs = () => Object.entries(WINE_ENV).flatMap(([k, v]) => ['--setenv', k, v]);

function wineVersion(): string { return spawnSync(wineBinary() ?? 'wine', ['--version'], { encoding: 'utf8' }).stdout?.trim() ?? ''; }

/** The template prefix (made the first time, ~15 s; again when Wine changes or the template was touched). */
/**
 * Wine starts its debugger (winedbg) when a Windows program, or one of Wine's own helpers, crashes; in the sandbox
 * that can hang a run until its time limit. With no debugger set, a crash just ends that program (Wine still prints
 * "Unhandled page fault ..." to the transcript, so the crash is reported).
 */
const NO_CRASH_DEBUGGER = 'wine reg add "HKLM\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AeDebug" /v Debugger /t REG_SZ /d "" /f >/dev/null && wine reg add "HKLM\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AeDebug" /v Auto /t REG_SZ /d 0 /f >/dev/null';
/** Bumped when the template's recipe changes, so older templates are made again. */
const TEMPLATE_RECIPE = 3;
export function ensureWineTemplate(dir = defaultTemplateDir()): { dir: string; prefix: string; builtAt: number; version: string; made: boolean } {
  const wine = wineBinary(); if (!wine) throw new Error('Wine is not installed (on Linux: sudo apt install wine).');
  const version = wineVersion(); const stamp = join(dir, 'template.json');
  try { const s = JSON.parse(readFileSync(stamp, 'utf8')) as { version: string; builtAt: number; recipe?: number }; if (s.version === version && s.recipe === TEMPLATE_RECIPE && existsSync(join(dir, 'home', '.wine', 'system.reg'))) return { dir, prefix: join(dir, 'home', '.wine'), builtAt: s.builtAt, version, made: false }; } catch { /* make it */ }
  if (existsSync(dir)) { makeWritable(dir); rmSync(dir, { recursive: true, force: true }); }
  const home = join(dir, 'home'), tmp = join(dir, 'tmp'); mkdirSync(home, { recursive: true }); mkdirSync(tmp, { recursive: true });
  const r = spawnSync('/usr/bin/bwrap', ['--ro-bind', '/', '/', '--tmpfs', '/home', '--tmpfs', '/run', '--bind', home, '/home/sandbox', '--bind', tmp, '/tmp', '--dev', '/dev', '--proc', '/proc',
    '--setenv', 'HOME', '/home/sandbox', ...envArgs(), '--unsetenv', 'DISPLAY', '--unsetenv', 'WAYLAND_DISPLAY', '--unsetenv', 'DBUS_SESSION_BUS_ADDRESS', '--chdir', '/home/sandbox', '--unshare-all', '--die-with-parent',
    // made, crash debugger switched off, then started once more the way runs start it, so a run's own start changes nothing in it
    '/bin/sh', '-c', `wineboot -i && wineserver -w && ${NO_CRASH_DEBUGGER} && wineserver -w && wine cmd /c exit; wineserver -w; wine cmd /c exit; wineserver -w`], { encoding: 'utf8', timeout: 300_000 });
  if (r.status !== 0 || !existsSync(join(home, '.wine', 'system.reg'))) throw new Error(`Making the Wine folder failed: ${(r.stderr || r.error?.message || '').trim().split('\n').slice(-3).join(' ')}`);
  rmSync(tmp, { recursive: true, force: true });
  // C:\windows is shared with the runs (mounted read-only in their sandbox); read-only on disk too
  const ro = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) ro(p); else if (e.isFile()) chmodSync(p, statSync(p).mode & ~0o222); } };
  ro(join(home, '.wine', 'drive_c', 'windows'));
  const builtAt = Date.now(); writeFileSync(stamp, JSON.stringify({ version, builtAt, recipe: TEMPLATE_RECIPE, note: 'Wine folder File Lens copies for each Windows program run. Safe to delete; it is made again.' }, null, 1));
  return { dir, prefix: join(home, '.wine'), builtAt, version, made: true };
}
function makeWritable(d: string) { try { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { chmodSync(p, 0o755); makeWritable(p); } else if (e.isFile()) chmodSync(p, statSync(p).mode | 0o200); } } catch { /* best effort */ } }

/** A run's own prefix in <home>/.wine: real copies of everything except C:\windows, which the sandbox mounts
 *  read-only from the template (bwrap arguments returned), so a run can never change the template. */
export function preparePrefix(home: string, t = ensureWineTemplate()): { prefix: string; bind: string[] } {
  const dest = join(home, '.wine');
  const copy = (src: string, dst: string) => {
    const st = lstatSync(src);
    if (st.isSymbolicLink()) symlinkSync(readlinkSync(src), dst);
    else if (st.isDirectory()) { mkdirSync(dst); for (const n of readdirSync(src)) copy(join(src, n), join(dst, n)); }
    else if (st.isFile()) copyFileSync(src, dst);
  };
  mkdirSync(join(dest, 'drive_c', 'windows'), { recursive: true });
  for (const n of readdirSync(t.prefix)) {
    if (n !== 'drive_c') { copy(join(t.prefix, n), join(dest, n)); continue; }
    for (const m of readdirSync(join(t.prefix, n))) if (m !== 'windows') copy(join(t.prefix, n, m), join(dest, n, m));
  }
  return { prefix: dest, bind: ['--ro-bind', join(t.prefix, 'drive_c', 'windows'), `${WINE_ENV.WINEPREFIX}/drive_c/windows`] };
}
