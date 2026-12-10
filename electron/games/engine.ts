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
 * Game Enhancement: the controls core (dead zone, response curve, gain, digital hysteresis), the picture fit and
 * the edge-aware Scale2x reference. No game files, emulators or assets. Ported from Game Enhancement's engine.py.
 */

export interface ControlsSettings { deadzone?: number; exponent?: number; gain?: number }

export class Controls {
  readonly deadzone: number;
  readonly exponent: number;
  readonly gain: number;

  constructor({ deadzone = 0.15, exponent = 1.5, gain = 1 }: ControlsSettings = {}) {
    if (!(deadzone >= 0 && deadzone < 1 && exponent > 0 && exponent <= 5 && gain > 0 && gain <= 4)) throw new Error('invalid controller profile');
    this.deadzone = deadzone; this.exponent = exponent; this.gain = gain;
  }

  /** A stick position (-1..1 each way) after the dead zone, curve and gain; the direction is kept. */
  stick(x: number, y: number): [number, number] {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('nonfinite input');
    const r = Math.hypot(x, y);
    if (r <= this.deadzone) return [0, 0];
    const m = Math.min(1, this.gain * ((Math.min(r, 1) - this.deadzone) / (1 - this.deadzone)) ** this.exponent);
    return [x / r * m, y / r * m];
  }

  /** The stick as a direction pad, with separate press and release points so it does not flicker at the edge. */
  digital(x: number, y: number, previous: [number, number] = [0, 0], press = 0.55, release = 0.35): [number, number] {
    if (!(release >= 0 && release < press && press <= 1)) throw new Error('invalid thresholds');
    const axis = (v: number, p: number) => (v >= press || (p === 1 && v > release) ? 1 : v <= -press || (p === -1 && v < -release) ? -1 : 0);
    const [sx, sy] = this.stick(x, y);
    return [axis(sx, previous[0]), axis(sy, previous[1])];
  }
}

/** Where a picture of size source goes on a screen of size target, keeping its shape: [x, y, width, height]. */
export function viewport(source: [number, number], target: [number, number]): [number, number, number, number] {
  const [sw, sh] = source; const [tw, th] = target;
  if (Math.min(sw, sh, tw, th) <= 0) throw new Error('invalid size');
  const scale = Math.min(tw / sw, th / sh);
  const w = Math.round(sw * scale); const h = Math.round(sh * scale);
  return [Math.floor((tw - w) / 2), Math.floor((th - h) / 2), w, h];
}

/** Edge-aware Scale2x on a rectangular array of pixel values; only existing values are used (palette kept). */
export function scale2x<T>(rows: T[][]): T[][] {
  if (!rows.length || !rows[0].length || rows.some((r) => r.length !== rows[0].length)) throw new Error('invalid image');
  const h = rows.length; const w = rows[0].length; const out: T[][] = [];
  for (let y = 0; y < h; y++) {
    const a: T[] = []; const b: T[] = [];
    for (let x = 0; x < w; x++) {
      const e = rows[y][x]; const n = rows[Math.max(0, y - 1)][x]; const s = rows[Math.min(h - 1, y + 1)][x];
      const l = rows[y][Math.max(0, x - 1)]; const r = rows[y][Math.min(w - 1, x + 1)];
      if (n !== s && l !== r) { a.push(l === n ? l : e, n === r ? r : e); b.push(l === s ? l : e, s === r ? r : e); }
      else { a.push(e, e); b.push(e, e); }
    }
    out.push(a, b);
  }
  return out;
}
