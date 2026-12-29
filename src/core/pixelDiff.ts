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
 * Pixel comparison of two full-page screenshots taken the same way (same width, pictures hidden,
 * motion stopped): how much of the page differs, and in which horizontal bands, so the worst
 * regions can be shown to people and to the builder.
 */

export type RawImage = { width: number; height: number; /** 4 bytes per pixel; channel order given by `bgra`. */ data: Uint8Array | Buffer; bgra?: boolean };
export type PixelBand = { y0: number; y1: number; percent: number };
export type PixelComparison = {
  width: number; height: number;
  /** Share of pixels that differ visibly (any channel more than `threshold` apart), in percent. */
  percent: number;
  /** 100 − 10 × percent, at least 0: 1% of pixels different gives 90. */
  score: number;
  /** Bands (default 200px tall) where more than 1% of pixels differ, worst first. */
  bands: PixelBand[];
  /** Page heights differ: the shorter height was compared. */
  heights: [number, number];
};

export function pixelScore(percent: number): number {
  return Math.max(0, Math.round((100 - 10 * percent) * 10) / 10);
}

export function comparePixels(a: RawImage, b: RawImage, threshold = 24, bandHeight = 200): PixelComparison {
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  let diff = 0;
  const bandDiff = new Array(Math.ceil(h / bandHeight)).fill(0);
  for (let y = 0; y < h; y++) {
    let rowDiff = 0;
    const ra = y * a.width * 4, rb = y * b.width * 4;
    for (let x = 0; x < w; x++) {
      const i = ra + x * 4, j = rb + x * 4;
      if (Math.abs(a.data[i] - b.data[j]) > threshold || Math.abs(a.data[i + 1] - b.data[j + 1]) > threshold || Math.abs(a.data[i + 2] - b.data[j + 2]) > threshold) rowDiff++;
    }
    diff += rowDiff;
    bandDiff[Math.floor(y / bandHeight)] += rowDiff;
  }
  // Rows only one image has (different page heights) count as different.
  const extraRows = Math.max(a.height, b.height) - h;
  const total = w * (h + extraRows);
  const percent = total ? Math.round(((diff + extraRows * w) / total) * 10000) / 100 : 0;
  const bands = bandDiff.map((d, k) => {
    const y0 = k * bandHeight, y1 = Math.min(h, y0 + bandHeight);
    return { y0, y1, percent: Math.round((d / (w * (y1 - y0))) * 1000) / 10 };
  }).filter((b) => b.percent > 1).sort((p, q) => q.percent - p.percent);
  return { width: w, height: h, percent, score: pixelScore(percent), bands, heights: [a.height, b.height] };
}

export function pixelsMarkdown(c: PixelComparison, crops: Array<{ band: PixelBand; file: string }> = []): string {
  const lines = ['### Pixels (pictures hidden on both)', '',
    `${c.percent}% of pixels differ visibly (score ${c.score}).${c.heights[0] !== c.heights[1] ? ` Page heights differ: original ${c.heights[0]}px, copy ${c.heights[1]}px.` : ''}`];
  if (c.bands.length) {
    lines.push('', 'Regions that differ most (y from the top of the page):');
    for (const b of c.bands.slice(0, 12)) {
      const crop = crops.find((x) => x.band === b);
      lines.push(`- y ${b.y0}–${b.y1}: ${b.percent}% of pixels differ${crop ? ` — side by side (original | copy): \`${crop.file}\`` : ''}`);
    }
  }
  return lines.join('\n');
}
