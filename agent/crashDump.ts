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
/** Crash dumps read with the program's and libraries' files on disk (Node side: agent and the app's main process). */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readCoreDump, type CoreDump } from '../src/core/coreDump';

/** Reads files the dump names (libraries, debug files). Only regular files up to 1 GiB are read. */
export function readCoreDumpFromDisk(path: string, maxFrames = 64): CoreDump {
  const readFile = (p: string) => { try { if (!existsSync(p)) return undefined; const s = statSync(p); if (!s.isFile() || s.size > 1 << 30) return undefined; return new Uint8Array(readFileSync(p)); } catch { return undefined; } };
  return readCoreDump(new Uint8Array(readFileSync(path)), { readFile, maxFrames, debugDirs: [join(homedir(), '.cache', 'debuginfod_client')] });
}
