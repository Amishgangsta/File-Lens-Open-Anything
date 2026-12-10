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
 * Unpacks one compressed stream for the kernel and firmware readers (Node side: agent and Electron main).
 * gzip and zstd use Node's zlib; xz, lzma and bzip2 use the installed xz/bzip2 tools, fed the data on stdin (they
 * only decompress, nothing is run). Trailing bytes after the stream (common in kernel and firmware images) are allowed.
 */
import { execFileSync } from 'node:child_process';
import { constants, gunzipSync, inflateRawSync, zstdDecompressSync } from 'node:zlib';
import type { Compression } from '../src/core/kernelImage';
import { lz4Legacy } from '../src/core/kernelImage';

const MAX = 1024 * 1024 * 1024;

function zstd(data: Uint8Array): Uint8Array {
  // A single frame may be followed by other bytes (the kernel appends its size); find the frame end by trying shorter inputs is slow,
  // so first try the whole buffer, then without the last 4 bytes.
  try { return new Uint8Array(zstdDecompressSync(data, { maxOutputLength: MAX })); }
  catch (e) { if (data.length > 4) { try { return new Uint8Array(zstdDecompressSync(data.subarray(0, data.length - 4), { maxOutputLength: MAX })); } catch { /* fall through */ } } throw e; }
}

function gzip(data: Uint8Array): Uint8Array {
  try { return new Uint8Array(gunzipSync(data, { maxOutputLength: MAX, finishFlush: constants.Z_SYNC_FLUSH })); }
  catch {
    // raw deflate after the gzip header (tolerates damaged trailers)
    let o = 10; const flg = data[3];
    if (flg & 4) o += 2 + (data[10] | (data[11] << 8));
    if (flg & 8) { while (o < data.length && data[o]) o++; o++; }
    if (flg & 16) { while (o < data.length && data[o]) o++; o++; }
    if (flg & 2) o += 2;
    return new Uint8Array(inflateRawSync(data.subarray(o), { maxOutputLength: MAX, finishFlush: constants.Z_SYNC_FLUSH }));
  }
}

const tool = (cmd: string, args: string[], data: Uint8Array) => {
  try { return new Uint8Array(execFileSync(cmd, args, { input: data, maxBuffer: MAX, stdio: ['pipe', 'pipe', 'ignore'] })); }
  catch (e) { const out = (e as { stdout?: Buffer }).stdout; return out && out.length ? new Uint8Array(out) : undefined; }
};

export async function nodeUnpack(method: Compression, data: Uint8Array): Promise<Uint8Array | undefined> {
  switch (method) {
    case 'gzip': return gzip(data);
    case 'zstd': return zstd(data);
    case 'lz4': return lz4Legacy(data);
    case 'xz': return tool('xz', ['-dc', '--single-stream'], data);
    case 'lzma': return tool('xz', ['--format=lzma', '-dc'], data);
    case 'bzip2': return tool('bzip2', ['-dc'], data);
    default: return undefined;
  }
}
