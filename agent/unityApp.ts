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
 * Unity games inside an Android app file (.apk). The reader in unity.ts opens ordinary files, so the parts it needs are
 * unpacked into a temporary folder, read there, and the folder is removed again. An app file that is damaged, or made
 * to write somewhere else or to fill the disk, is refused.
 */
import { closeSync, createReadStream, createWriteStream, mkdirSync, mkdtempSync, openSync, readSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { crc32, createInflateRaw } from 'node:zlib';
import { readZip, type ZipEntry } from '../electron/deeplens/plugins/zip-entries';
import * as unity from './unity';

const DATA = 'assets/bin/Data/', MOST = 8e9, STEP = 1 << 20;
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const mb = (n: number) => `${Math.ceil(n / 1e6).toLocaleString('en-US')} MB`;

function bytesAt(path: string, at: number, length: number): Buffer {
  const b = Buffer.alloc(length), fd = openSync(path, 'r');
  try { return b.subarray(0, readSync(fd, b, 0, length, at)); } finally { closeSync(fd); }
}

/** What is stored in an Android app file; null for anything else (a folder, a file of a game on disk). */
function storedIn(path: string): ZipEntry[] | null {
  if (!statSync(path).isFile()) return null;
  const isApp = /\.apk$/i.test(path);
  try {
    if (bytesAt(path, 0, 4).toString('latin1') !== 'PK\x03\x04') throw new Error('it does not begin like an app file');
    const { entries, whole } = readZip(path, 64 << 20);   // 64 MB is a list of half a million files
    if (!whole) throw new Error('its list of files is cut off');
    return isApp || entries.some((e) => e.name === 'AndroidManifest.xml') ? entries : null;
  } catch (e) {
    if (isApp) throw new Error(`${basename(path)} is damaged: ${why(e)}.`, { cause: e });
    return null;
  }
}

/** Writes one stored file below `folder`: only under its own name, and only when it is whole. */
async function unpack(app: string, e: ZipEntry, folder: string) {
  if (/[\\:\0]/.test(e.name) || e.name.split('/').some((p) => !p || p === '.' || p === '..')) throw new Error(`${basename(app)} was refused: it wants to write outside its own folder (${e.name}).`);
  if (e.method !== 0 && e.method !== 8) throw new Error(`${basename(app)}: ${e.name} is packed in a way (${e.method}) that Android apps don't use.`);
  const to = join(folder, e.name), damaged = () => new Error(`${basename(app)} is damaged: ${e.name} does not match its length and checksum.`);
  // Its own header has to say the same as the archive's list.
  const name = Buffer.byteLength(e.name), head = bytesAt(app, e.offset, 30 + name);
  if (head.length !== 30 + name || head.readUInt32LE(0) !== 0x04034b50 || head.readUInt16LE(8) !== e.method || head.readUInt16LE(26) !== name || head.subarray(30).toString('utf8') !== e.name) throw damaged();
  mkdirSync(dirname(to), { recursive: true });
  let size = 0, sum = 0;
  if (!e.compressed) writeFileSync(to, '', { flag: 'wx' });
  else {
    const start = e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    const from = createReadStream(app, { start, end: start + e.compressed - 1, highWaterMark: STEP });
    const check = async function* (parts: AsyncIterable<Buffer>) { for await (const p of parts) { if ((size += p.length) > e.size) return; sum = crc32(p, sum); yield p; } };
    const out = createWriteStream(to, { flags: 'wx' });
    try { await (e.method ? pipeline(from, createInflateRaw({ chunkSize: STEP }), check, out) : pipeline(from, check, out)); }
    catch (err) { if ((err as NodeJS.ErrnoException).syscall) throw err; throw damaged(); }   // the disk's own trouble is said as it is
  }
  if (size !== e.size || sum !== e.crc) throw damaged();
}

/** The answer names the app file, not the temporary folder, which is gone by then. */
function renamed<T>(x: T, from: string, to: string): T {
  if (typeof x === 'string') return x.replaceAll(from, to) as T;
  if (Array.isArray(x)) return x.map((y) => renamed(y, from, to)) as T;
  return x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, renamed(v, from, to)])) as T : x;
}

/** Reads a Unity game: a folder or a file in it as it is, an Android app from a folder of its Unity parts. */
async function inGame<T>(path: string, read: (game: string, fromApp: boolean) => T | Promise<T>): Promise<T> {
  const app = resolve(path), stored = storedIn(app);
  if (!stored) return read(path, false);
  const names = new Set(stored.map((e) => e.name)), program = unity.ANDROID_PROGRAMS.find((p) => names.has(p));
  const parts = stored.filter((e) => !e.name.endsWith('/') && (e.name.startsWith(DATA) || e.name === 'AndroidManifest.xml' || e.name === program));
  if (!parts.some((e) => e.name.startsWith(DATA))) throw new Error(`No Unity game data found in ${path} (an app made with Unity keeps it in ${DATA}).`);
  if (new Set(parts.map((e) => e.name)).size !== parts.length) throw new Error(`${basename(app)} was refused: it holds two files with the same name.`);
  const need = parts.reduce((n, e) => n + e.size, 0);
  if (need > MOST) throw new Error(`${basename(app)} was refused: its Unity parts would take ${mb(need)} unpacked, and File Lens stops at ${mb(MOST)}.`);
  const folder = mkdtempSync(join(tmpdir(), 'fl-unity-'));
  try {
    const disk = statfsSync(folder), free = disk.bavail * disk.bsize;
    if (need > free) throw new Error(`Not enough room in ${tmpdir()}: the Unity parts of ${basename(app)} need ${mb(need)}, and only ${Math.floor(free / 1e6).toLocaleString('en-US')} MB are free.`);
    for (const e of parts) await unpack(app, e, folder);
    return renamed(await read(folder, true), folder, app);
  } catch (e) {
    throw new Error(renamed(why(e), folder, app), { cause: e });
  } finally {
    unity.forget();
    rmSync(folder, { recursive: true, force: true });
  }
}

const NO_PROGRAM = 'The compiled program (libil2cpp.so) is not in this app file, so the methods have no addresses. An app from the Play Store often keeps it in a second file, such as split_config.arm64_v8a.apk.';
export const unityReport = (path: string) => inGame(path, async (game, fromApp) => {
  const r = await unity.unityReport(game);
  return fromApp && 'types' in r.code && !r.program && !r.il2cppError ? { ...r, il2cppError: NO_PROGRAM } : r;
});
export const unityClasses = (path: string, query?: string, ownOnly?: boolean, limit?: number) => inGame(path, (game) => unity.unityClasses(game, query, ownOnly, limit));
export const unityClassSource = (path: string, assembly: string, typeName: string) => inGame(path, (game) => unity.unityClassSource(game, assembly, typeName));
export const unityObjects = (path: string, query?: string, kind?: string, limit?: number) => inGame(path, (game) => unity.unityObjects(game, query, kind, limit));
export const unityExport = (path: string, outDir: string, opts?: { query?: string; kind?: string; limit?: number }) => inGame(path, (game) => unity.unityExport(game, outDir, opts));
