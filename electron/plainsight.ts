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
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';

import { PLAINSIGHT_TYPES } from '../src/core/plainSightTypes';
export { PLAINSIGHT_TYPES };

// The launcher finds its own folder through symlinks (readlink -f), so the check does too.
const ready = (p: string) => { try { const real = realpathSync(p); return statSync(real).isFile() && existsSync(join(dirname(real), '.venv', 'bin', 'python')); } catch { return false; } };

/** The PlainSight launcher: PLAINSIGHT_BIN, then `plainsight` on PATH, then the usual install folders. */
export function plainsightPath(env = process.env, home = homedir()): string | null {
  const list = [env.PLAINSIGHT_BIN ?? '',
    ...(env.PATH ?? '').split(delimiter).filter(Boolean).map((d) => join(d, 'plainsight')),
    join(home, 'PlainSight', 'plainsight'), join(home, 'R-programs', 'PlainSight', 'plainsight'), join(home, 'work', 'R-programs', 'PlainSight', 'plainsight')];
  for (const p of list) if (p && ready(p)) return p;
  return null;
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
