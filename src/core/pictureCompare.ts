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
 * Two pictures (screenshots) compared pixel by pixel: exactly how many pixels changed, by how much in each colour,
 * where (boxes around the changed areas), whether the lower part of the page only moved up or down, and a
 * difference picture (unchanged parts faded, changes in red, area only one picture has in magenta).
 */
import type { Picture } from './png';

export interface Box { x: number; y: number; width: number; height: number; pixels: number }
export interface PictureCompare {
  sizeA: [number, number]; sizeB: [number, number]; sameSize: boolean; identical: boolean;
  /** Pixels in the area both pictures have, and how many differ there by more than the tolerance. */
  compared: number; changed: number; changedRatio: number;
  /** Area only one picture has (different sizes); counted as changed in changedRatioAll. */
  extra: number; changedRatioAll: number;
  /** Mean and largest difference per channel (0–255) over the compared area. */
  meanDelta: { r: number; g: number; b: number; a: number }; maxDelta: { r: number; g: number; b: number; a: number };
  tolerance: number; changedBox?: Box; regions: Box[];
  /** Rows from this point down are the same as in the other picture, moved by dy pixels (content added or removed above). */
  shift?: { fromY: number; dy: number; rowsMatched: number };
}

export function comparePictures(A: Picture, B: Picture, o: { tolerance?: number; maxRegions?: number } = {}): { report: PictureCompare; diff: Picture } {
  const tol = o.tolerance ?? 0, W = Math.min(A.width, B.width), Hh = Math.min(A.height, B.height);
  const OW = Math.max(A.width, B.width), OH = Math.max(A.height, B.height);
  const diff = new Uint8Array(OW * OH * 4); const sum = [0, 0, 0, 0], max = [0, 0, 0, 0]; let changed = 0;
  const BS = 8, gw = Math.ceil(OW / BS), gh = Math.ceil(OH / BS), grid = new Uint32Array(gw * gh);
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const a = (y * A.width + x) * 4, b = (y * B.width + x) * 4, q = (y * OW + x) * 4; let big = 0;
    for (let k = 0; k < 4; k++) { const d = Math.abs(A.rgba[a + k] - B.rgba[b + k]); sum[k] += d; if (d > max[k]) max[k] = d; if (d > big) big = d; }
    if (big > tol) {
      changed++; grid[((y / BS) | 0) * gw + ((x / BS) | 0)]++; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
      diff[q] = 255; diff[q + 1] = 0; diff[q + 2] = 0; diff[q + 3] = 255;
    } else { const g = (A.rgba[a] * 0.3 + A.rgba[a + 1] * 0.59 + A.rgba[a + 2] * 0.11) | 0; const v = 200 + ((g * 55) / 255 | 0); diff[q] = v; diff[q + 1] = v; diff[q + 2] = v; diff[q + 3] = 255; }
  }
  let extra = 0;
  for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) if (x >= W || y >= Hh) { const q = (y * OW + x) * 4; diff[q] = 255; diff[q + 1] = 0; diff[q + 2] = 255; diff[q + 3] = 255; extra++; grid[((y / BS) | 0) * gw + ((x / BS) | 0)]++; }
  // changed areas: neighbouring 8×8 blocks with changes, joined
  const seen = new Uint8Array(gw * gh), regions: Box[] = [];
  for (let i = 0; i < grid.length; i++) {
    if (!grid[i] || seen[i]) continue;
    let bx0 = gw, by0 = gh, bx1 = -1, by1 = -1, px = 0; const stack = [i]; seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!, gx = j % gw, gy = (j / gw) | 0; px += grid[j];
      if (gx < bx0) bx0 = gx; if (gy < by0) by0 = gy; if (gx > bx1) bx1 = gx; if (gy > by1) by1 = gy;
      for (let ny = gy - 1; ny <= gy + 1; ny++) for (let nx = gx - 1; nx <= gx + 1; nx++) { if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue; const n = ny * gw + nx; if (grid[n] && !seen[n]) { seen[n] = 1; stack.push(n); } }
    }
    regions.push({ x: bx0 * BS, y: by0 * BS, width: Math.min(OW, (bx1 + 1) * BS) - bx0 * BS, height: Math.min(OH, (by1 + 1) * BS) - by0 * BS, pixels: px });
  }
  regions.sort((a, b) => b.pixels - a.pixels);
  const compared = W * Hh, n = Math.max(1, compared), r2 = (v: number) => Math.round(v * 100) / 100;
  const report: PictureCompare = {
    sizeA: [A.width, A.height], sizeB: [B.width, B.height], sameSize: A.width === B.width && A.height === B.height, identical: changed === 0 && extra === 0,
    compared, changed, changedRatio: changed / n, extra, changedRatioAll: (changed + extra) / Math.max(1, OW * OH),
    meanDelta: { r: r2(sum[0] / n), g: r2(sum[1] / n), b: r2(sum[2] / n), a: r2(sum[3] / n) }, maxDelta: { r: max[0], g: max[1], b: max[2], a: max[3] },
    tolerance: tol, changedBox: x1 >= 0 ? { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1, pixels: changed } : undefined,
    regions: regions.slice(0, o.maxRegions ?? 40), shift: findShift(A, B),
  };
  return { report, diff: { width: OW, height: OH, rgba: diff } };
}

/** The lower part of B equals the lower part of A moved by dy rows (whole rows compared, same width only). */
function findShift(A: Picture, B: Picture): PictureCompare['shift'] {
  if (A.width !== B.width) return undefined;
  const rowKey = (P: Picture, y: number) => { let h = 2166136261; const s = y * P.width * 4; for (let i = 0; i < P.width * 4; i++) h = Math.imul(h ^ P.rgba[s + i], 16777619); return h >>> 0; };
  const ka = Array.from({ length: A.height }, (_, y) => rowKey(A, y)), kb = Array.from({ length: B.height }, (_, y) => rowKey(B, y));
  let first = 0; while (first < Math.min(ka.length, kb.length) && ka[first] === kb[first]) first++;
  if (first >= Math.min(ka.length, kb.length)) return undefined;
  // the bottom rows matched from the end, then the offset that lines them up
  let ea = ka.length - 1, eb = kb.length - 1; while (ea >= first && eb >= first && ka[ea] === kb[eb]) { ea--; eb--; }
  const rows = ka.length - 1 - ea, dy = kb.length - ka.length;
  if (dy === 0 || rows < 8) return undefined;
  const distinct = new Set(ka.slice(ea + 1)).size; if (distinct < 4) return undefined; // a plain background is not a match
  return { fromY: ea + 1, dy, rowsMatched: rows };
}
