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
 * View in PlainSight: opens the selected file in PlainSight (a separate program that explains C++, JavaScript, JSON and HAR
 * in everyday English beside the source). Shown only when PlainSight is installed on this computer.
 */
import { spawn } from 'node:child_process';
import { accessSync, closeSync, constants, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';

import { PLAINSIGHT_TYPES } from '../src/core/plainSightTypes';
export { PLAINSIGHT_TYPES };

const APPIMAGE = /^PlainSight-(\d+(?:\.\d+)*)-x86_64\.AppImage$/;
const readVersion = (file: string) => { try { return /^\d+(?:\.\d+)*$/.exec(readFileSync(file, 'utf8').trim())?.[0] ?? ''; } catch { return ''; } };
/**
 * The version of a PlainSight that can start: a source copy (its Python beside it), the installed package (its reader beside
 * it) or an AppImage. '' when it does not say, null when it is none of these. Links are followed, as the launcher does.
 */
function versionAt(p: string): string | null {
  try {
    const real = realpathSync(p); if (!statSync(real).isFile()) return null; const dir = dirname(real);
    accessSync(real, constants.X_OK); // one that may not be started does not count
    if (existsSync(join(dir, '.venv', 'bin', 'python'))) return readVersion(join(dir, 'VERSION'));
    const installed = join(dir, 'resources', 'reader', 'VERSION'); if (existsSync(installed)) return readVersion(installed);
    return APPIMAGE.exec(basename(real))?.[1] ?? null;
  } catch { return null; }
}
export const plainsightVersion = (p: string): string | null => versionAt(p) || null;
const parts = (v: string) => v.split('.').map(Number);
/** Whether version `v` is `least` or newer, number by number: 1.10 is newer than 1.4. */
export function atLeast(v: string, least: string): boolean {
  const x = parts(v), y = parts(least);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d > 0; }
  return true;
}
const images = (folder: string) => { try { return readdirSync(folder).filter((n) => APPIMAGE.test(n)).map((n) => join(folder, n)); } catch { return []; } };

/**
 * The newest PlainSight on this computer, however it was installed. PLAINSIGHT_BIN, when set, is used as it is. AppImages are
 * taken only from folders where a person keeps programs, never from Downloads or the desktop: a file there may be the very
 * thing that is being examined, and its name alone says nothing.
 */
export function plainsightPath(env = process.env, home = homedir()): string | null {
  if (env.PLAINSIGHT_BIN && versionAt(env.PLAINSIGHT_BIN) !== null) return env.PLAINSIGHT_BIN;
  const list = [
    ...(env.PATH ?? '').split(delimiter).filter(Boolean).map((d) => join(d, 'plainsight')),
    join(home, 'PlainSight', 'plainsight'), join(home, 'R-programs', 'PlainSight', 'plainsight'), join(home, 'work', 'R-programs', 'PlainSight', 'plainsight'),
    ...['Applications', 'AppImages', join('.local', 'bin')].flatMap((d) => images(join(home, d)))];
  let best: { path: string; version: string } | null = null;
  for (const path of list) {
    const version = versionAt(path); if (version === null) continue;
    if (!best || !atLeast(best.version || '0', version || '0')) best = { path, version };
  }
  return best?.path ?? null;
}

/** Whether two paths are the same file, also through links. */
const sameFile = (x: string, y: string) => { try { const a = statSync(x), b = statSync(y); return a.dev === b.dev && a.ino === b.ino; } catch { return false; } };
/** The file being examined must never be the program that gets started. */
export function refuseItself(bin: string, file: string): void {
  if (sameFile(bin, file)) throw new Error('This file is the PlainSight that File Lens would start, so File Lens does not open it with itself.');
}
/**
 * Opens PlainSight on one file; PlainSight runs as its own program. Waits briefly so that a PlainSight that stops at
 * once (no Chrome, a file it cannot read) is reported instead of looking as if it opened.
 */
export async function viewInPlainSight(file: string, waitMs = 2000): Promise<{ opened: string; with: string }> {
  if (process.platform !== 'linux') throw new Error('PlainSight runs on Linux.');
  const bin = plainsightPath(); if (!bin) throw new Error('PlainSight is not installed on this computer.');
  if (!isAbsolute(file)) throw new Error('The file is not available.');
  const abs = resolve(file);
  if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error('The file is not available.');
  refuseItself(bin, abs);
  if (!PLAINSIGHT_TYPES.test(abs)) throw new Error('PlainSight reads C++, JavaScript, JSON and HAR files.');
  // PlainSight's messages go to a small file (not a pipe), so PlainSight keeps running after File Lens closes.
  const dir = mkdtempSync(join(tmpdir(), 'filelens-plainsight-')); const log = join(dir, 'stderr.txt'); const fd = openSync(log, 'w');
  const p = spawn(bin, [abs], { detached: true, stdio: ['ignore', 'ignore', fd] }); closeSync(fd);
  const early = await new Promise<string | null>((ok) => {
    const t = setTimeout(() => ok(null), waitMs);
    p.once('error', (e) => { clearTimeout(t); ok(e.message); });
    p.once('exit', (code) => { clearTimeout(t); ok(code === 0 ? null : `PlainSight stopped${code !== null ? ` (code ${code})` : ''}.`); });
  });
  p.unref();
  let err = ''; if (early) { try { err = readFileSync(log, 'utf8'); } catch { /* none */ } }
  // Removed either way: on Linux a running PlainSight keeps writing to its open file after the name is gone.
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* left */ }
  if (early) {
    const last = err.trim().split('\n').pop()?.replace(/^.*?error:\s*/, '') ?? '';
    throw new Error(last ? `PlainSight could not open the file: ${last}` : early);
  }
  return { opened: abs, with: bin };
}
