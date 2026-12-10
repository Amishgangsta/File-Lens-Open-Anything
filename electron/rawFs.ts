/**
 * The file system without Electron's asar handling. Inside Electron, `fs` treats every .asar
 * file as a folder; File Lens must see such files as they are on disk (bytes, size, hash).
 * In plain Node (the command line and MCP server) this is the normal `fs`.
 */
import { createRequire } from 'node:module';
import type * as FS from 'node:fs';

const require = createRequire(import.meta.url);
const fs: typeof FS = process.versions.electron ? require('original-fs') : require('node:fs');

export const { closeSync, createReadStream, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } = fs;
