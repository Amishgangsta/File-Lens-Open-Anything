// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// Free to use, copy, change and share, including commercially,
// as long as this copyright notice and the MIT license are kept.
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
