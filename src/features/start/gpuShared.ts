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
import type { Compression } from '../../core/kernelImage';
import type { ZstdDecompress } from '../../core/gpu';

/** zstd through the main process (the renderer has none). */
export const appZstd: ZstdDecompress | undefined = typeof window !== 'undefined' && window.electron
  ? async (d) => { const out = await window.electron!.zstdDecompress(d); if (!out) throw new Error('zstd data could not be unpacked'); return out; }
  : undefined;

/** Unpacking through the desktop app (gzip/zstd in Node, xz/lzma/bzip2 with the installed tools), for kernels and firmware. */
export const appUnpack = async (method: Compression, data: Uint8Array) => (window.electron?.unpack ? (await window.electron.unpack(method, data)) ?? undefined : undefined);

/** Section names that hold GPU code in Linux (ELF) and Windows (PE) programs. */
export const GPU_SECTIONS = ['.nv_fatbin', '__nv_relfatbin', '.hip_fatbin', '.nv_fatb', '__nv_rel', '.hip_fat'];
