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
 * Screenshot reading and side-by-side crops for the build check, with Electron's nativeImage
 * (no extra image library).
 */
import { nativeImage } from 'electron';
import { writeFileSync } from 'node:fs';
import type { ImageTools } from './rebuildCheck';
import type { PixelBand, RawImage } from '../src/core/pixelDiff';

function load(file: string): RawImage | null {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  // toBitmap is BGRA on the platforms Electron supports; both images are read the same way.
  return { width, height, data: img.toBitmap(), bgra: true };
}

/** Original | copy, the band plus 80px above and below, with a 12px grey gap. */
function sideBySide(a: string, b: string, band: PixelBand, out: string): boolean {
  const A = load(a), B = load(b);
  if (!A || !B) return false;
  const y0 = Math.max(0, band.y0 - 80);
  const y1 = Math.min(Math.max(A.height, B.height), band.y1 + 80);
  const h = y1 - y0, gap = 12, w = A.width + gap + B.width;
  const buf = Buffer.alloc(w * h * 4, 0x60);
  for (let y = 0; y < h; y++) {
    for (const [img, x0] of [[A, 0], [B, A.width + gap]] as const) {
      const sy = y0 + y;
      if (sy >= img.height) continue;
      const src = Buffer.from(img.data.buffer, img.data.byteOffset + sy * img.width * 4, img.width * 4);
      src.copy(buf, (y * w + x0) * 4);
    }
  }
  writeFileSync(out, nativeImage.createFromBitmap(buf, { width: w, height: h }).toPNG());
  return true;
}

export const electronImageTools: ImageTools = { load, sideBySide };
