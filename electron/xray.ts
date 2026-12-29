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
 * X-ray: File Lens's game disc reader (main-process side). Reads a GameCube/Wii disc image or a
 * GameCube program with small reads at known places, and copies files off a disc in chunks, so a
 * disc of any size is handled without loading it whole.
 */
import { closeSync, fstatSync, mkdirSync, openSync, readSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, join, normalize, resolve, sep } from 'node:path';
import { parseDol, readDisc, type DiscFile, type DiscReport, type DolInfo } from '../src/core/gamecube';
import { isPspDisc, readPspDisc, type PspDisc } from '../src/core/psp';

export type XrayResult = { kind: 'disc'; report: DiscReport } | { kind: 'dol'; program: DolInfo; size: number } | { kind: 'psp'; disc: PspDisc; size: number };

function withFile<T>(path: string, fn: (read: (o: number, n: number) => Uint8Array, size: number, fd: number) => T): T {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const read = (o: number, n: number) => {
      const len = Math.max(0, Math.min(n, size - o));
      const b = Buffer.alloc(len);
      let got = 0;
      while (got < len) { const r = readSync(fd, b, got, len - got, o + got); if (!r) break; got += r; }
      return new Uint8Array(b.buffer, b.byteOffset, got);
    };
    return fn(read, size, fd);
  } finally { closeSync(fd); }
}

export function xrayRead(path: string): XrayResult {
  return withFile(path, (read, size) => {
    if (isPspDisc(read(0, 0x8800))) return { kind: 'psp', disc: readPspDisc(read, size), size };
    const report = readDisc(read, size);
    if (report) return { kind: 'disc', report };
    const program = parseDol(read(0, 0x100));
    if (program) return { kind: 'dol', program, size };
    throw new Error('X-ray reads GameCube, Wii and PSP disc images and GameCube programs (.dol); this file is none of these.');
  });
}

/** Where a disc's files go by default: a folder next to the disc. */
export function defaultExtractFolder(discPath: string): string {
  return join(dirname(discPath), `${basename(discPath).replace(/\.(nkit\.)?(iso|gcm)$/i, '')} (X-ray files)`);
}

/** A disc path made safe to write under `root` (no "..", no absolute paths). */
export function safeTarget(root: string, discFilePath: string): string {
  const parts = discFilePath.split('/').filter((p) => p && p !== '.' && p !== '..').map((p) => p.replace(/[\0]/g, '_'));
  const out = normalize(join(root, ...parts));
  if (!resolve(out).startsWith(resolve(root) + sep)) throw new Error(`Refused a file path that leaves the folder: ${discFilePath}`);
  return out;
}

export type ExtractProgress = { done: number; total: number; bytes: number; file: string };

/**
 * Copies files off a GameCube disc into `outDir`, keeping the disc's folders. `which`: 'all', 'program'
 * (the main program as main.dol), or a list of disc paths. Reads and writes asynchronously in 8 MB
 * chunks, so the app stays responsive and progress is reported as it goes.
 */
export async function xrayExtract(discPath: string, which: 'all' | 'program' | string[], outDir: string, progress?: (p: ExtractProgress) => void): Promise<{ dir: string; files: number; bytes: number; written: string[] }> {
  const { report, size } = withFile(discPath, (read, sz) => ({ report: readDisc(read, sz), size: sz }));
  if (!report || report.header.console !== 'GameCube') throw new Error('Files can be copied off GameCube discs (Wii game data is encrypted).');
  let list: Array<DiscFile & { as?: string }>;
  if (which === 'program') {
    if (!report.program) throw new Error('The disc\'s main program could not be read.');
    list = [{ path: 'main.dol', offset: report.program.offset, size: report.program.fileSize, as: 'main.dol' }];
  } else if (which === 'all') list = report.files;
  else { const want = new Set(which); list = report.files.filter((f) => want.has(f.path)); }
  mkdirSync(outDir, { recursive: true });
  const src = await open(discPath, 'r');
  const chunk = Buffer.alloc(8 * 1024 * 1024);
  let bytes = 0;
  const written: string[] = [];
  try {
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (f.offset + f.size > size) throw new Error(`${f.path} lies beyond the end of the image.`);
      const target = safeTarget(outDir, f.as ?? f.path);
      mkdirSync(dirname(target), { recursive: true });
      const out = await open(target, 'w');
      try {
        for (let left = f.size, at = f.offset; left > 0;) {
          const { bytesRead } = await src.read(chunk, 0, Math.min(chunk.length, left), at);
          if (!bytesRead) throw new Error(`Could not read ${f.path} from the disc.`);
          await out.write(chunk, 0, bytesRead);
          left -= bytesRead; at += bytesRead; bytes += bytesRead;
        }
      } finally { await out.close(); }
      written.push(target);
      progress?.({ done: i + 1, total: list.length, bytes, file: f.path });
    }
  } finally { await src.close(); }
  return { dir: outDir, files: list.length, bytes, written };
}
