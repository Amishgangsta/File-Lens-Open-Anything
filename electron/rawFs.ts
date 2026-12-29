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
 * The file system without Electron's asar handling. Inside Electron, `fs` treats every .asar
 * file as a folder; File Lens must see such files as they are on disk (bytes, size, hash).
 * In plain Node (the command line and MCP server) this is the normal `fs`.
 */
import { createRequire } from 'node:module';
import type * as FS from 'node:fs';

const require = createRequire(import.meta.url);
const fs: typeof FS = process.versions.electron ? require('original-fs') : require('node:fs');

export const { closeSync, createReadStream, createWriteStream, existsSync, fstatSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statfsSync, statSync, symlinkSync } = fs;
