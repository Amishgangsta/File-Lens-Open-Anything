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
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A real file or folder for a test. The samples are not part of the repo: set FILELENS_SAMPLES to a folder that holds
 * them. Tests whose sample is missing are skipped. Links are followed, so a test that copies a sample never works on the original.
 */
export function sample(name: string): string {
  const path = join(process.env.FILELENS_SAMPLES || '/no-samples-folder', name);
  return existsSync(path) ? realpathSync(path) : path;
}
