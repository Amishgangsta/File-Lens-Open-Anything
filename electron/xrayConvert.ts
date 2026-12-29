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
 * X-ray conversions: game files to formats any computer opens. Sound (DSP-ADPCM: Nintendo .dsp and
 * Retro Studios RS03) to WAV, decoded by File Lens; video (THP) to MP4 with ffmpeg when it is installed.
 * Reads the extracted files and writes into a separate folder; the extracted files are not changed.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { decodeGcSound, toWav } from '../src/core/gcAudio';

export type ConvertProgress = { done: number; total: number; file: string };
export type ConvertResult = { dir: string; converted: Array<{ from: string; to: string; kind: 'sound' | 'video' }>; skipped: Array<{ file: string; why: string }>; ffmpeg: boolean };

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else out.push(p); }
  return out;
}

/** ffmpeg's version line, or null when it is not installed. */
export function ffmpegVersion(): Promise<string | null> {
  return new Promise((ok) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-version'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d.toString(); });
    p.on('error', () => ok(null));
    p.on('close', (c) => ok(c === 0 ? (/ffmpeg version (\S+)/.exec(out)?.[1] ?? 'found') : null));
  });
}
const hasFfmpeg = async () => !!(await ffmpegVersion());

function ffmpegToMp4(src: string, dst: string): Promise<void> {
  return new Promise((ok, fail) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-c:a', 'aac', dst], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d.toString()).slice(-2000); });
    p.on('error', fail);
    p.on('close', (c) => (c === 0 ? ok() : fail(new Error(err.trim() || `ffmpeg stopped with code ${c}`))));
  });
}

/** Where converted files go: a folder next to the extracted files. */
export function convertFolder(extracted: string): string {
  return extracted.replace(/ \(X-ray files\)$/, '') + ' (X-ray converted)';
}

export async function convertExtracted(extracted: string, progress?: (p: ConvertProgress) => void): Promise<ConvertResult> {
  if (!existsSync(extracted) || !statSync(extracted).isDirectory()) throw new Error('Extract the disc\'s files first.');
  const out = convertFolder(extracted);
  const files = walk(extracted).filter((f) => /\.(dsp|thp)$/i.test(f));
  const ffmpeg = await hasFfmpeg();
  const result: ConvertResult = { dir: out, converted: [], skipped: [], ffmpeg };
  for (let i = 0; i < files.length; i++) {
    const src = files[i];
    const rel = relative(extracted, src);
    progress?.({ done: i, total: files.length, file: rel });
    try {
      if (/\.dsp$/i.test(src)) {
        const sound = decodeGcSound(new Uint8Array(await readFile(src)));
        if (!sound) { result.skipped.push({ file: rel, why: 'not a sound format File Lens decodes yet' }); continue; }
        const dst = join(out, rel.replace(/\.dsp$/i, '.wav'));
        mkdirSync(dirname(dst), { recursive: true });
        await writeFile(dst, toWav(sound));
        result.converted.push({ from: rel, to: relative(out, dst), kind: 'sound' });
      } else {
        if (!ffmpeg) { result.skipped.push({ file: rel, why: 'video needs ffmpeg (not found on this computer)' }); continue; }
        const dst = join(out, rel.replace(/\.thp$/i, '.mp4'));
        mkdirSync(dirname(dst), { recursive: true });
        await ffmpegToMp4(src, dst);
        result.converted.push({ from: rel, to: relative(out, dst), kind: 'video' });
      }
    } catch (e) { result.skipped.push({ file: rel, why: e instanceof Error ? e.message : String(e) }); }
  }
  progress?.({ done: files.length, total: files.length, file: basename(out) });
  return result;
}
