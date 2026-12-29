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
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const running = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/**
 * A new folder in `dir` for one run of another program: run-<the number of this File Lens>-…, removed by the caller when it is done. First those are
 * removed that a File Lens left behind that was ended in the middle.
 */
export function runFolder(dir: string): string {
  mkdirSync(dir, { recursive: true });
  for (const n of readdirSync(dir)) { const by = /^run-(\d+)-/.exec(n); if (by && !running(Number(by[1]))) rmSync(join(dir, n), { recursive: true, force: true }); }
  return mkdtempSync(join(dir, `run-${process.pid}-`));
}
