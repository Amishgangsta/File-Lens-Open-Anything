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
 * LZMA decoding (the "LZMA1" stream inside .lzma files and Unity bundles), written from the format's published
 * description. props: the 5-byte header (lc/lp/pb byte + dictionary size); the stream follows it.
 */

class Range {
  range = 0xffffffff; code = 0; p: number;
  constructor(private b: Uint8Array, at: number) {
    this.p = at + 1;                                  // first byte is always 0
    for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | this.b[this.p++]) >>> 0;
  }
  private norm() { if (this.range < 0x1000000) { this.range = (this.range << 8) >>> 0; this.code = ((this.code << 8) | this.next()) >>> 0; } }
  /** A whole stream is read a few bytes beyond its end at most. One that is cut off would go on as zeros, for as long as the size it claims. */
  private next(): number { if (this.p >= this.b.length + 8) throw new Error('LZMA data is damaged (it ends too early).'); return this.b[this.p++] ?? 0; }
  bit(probs: Uint16Array, i: number): number {
    const pr = probs[i], bound = ((this.range >>> 11) * pr) >>> 0;
    let r: number;
    if (this.code < bound) { this.range = bound; probs[i] = pr + ((2048 - pr) >>> 5); r = 0; }
    else { this.range = (this.range - bound) >>> 0; this.code = (this.code - bound) >>> 0; probs[i] = pr - (pr >>> 5); r = 1; }
    this.norm();
    return r;
  }
  direct(n: number): number {
    let res = 0;
    for (let i = 0; i < n; i++) {
      this.range = this.range >>> 1;
      let b = 0;
      if (this.code >= this.range) { this.code = (this.code - this.range) >>> 0; b = 1; }
      res = ((res << 1) | b) >>> 0;
      this.norm();
    }
    return res;
  }
  tree(probs: Uint16Array, base: number, bits: number): number { let m = 1; for (let i = 0; i < bits; i++) m = (m << 1) | this.bit(probs, base + m); return m - (1 << bits); }
  reverse(probs: Uint16Array, base: number, bits: number): number { let m = 1, r = 0; for (let i = 0; i < bits; i++) { const b = this.bit(probs, base + m); m = (m << 1) | b; r |= b << i; } return r; }
}

class Len {
  p = new Uint16Array(2 + 16 * 8 + 16 * 8 + 256).fill(1024);
  get(rc: Range, posState: number): number {
    if (!rc.bit(this.p, 0)) return rc.tree(this.p, 2 + posState * 8, 3);
    if (!rc.bit(this.p, 1)) return 8 + rc.tree(this.p, 2 + 128 + posState * 8, 3);
    return 16 + rc.tree(this.p, 2 + 256, 8);
  }
}

/** One byte of LZMA stands for about 7,100 bytes at most. */
export const LZMA_MOST = 8000;
/** Decodes an LZMA stream whose output size is known, into `out` when there is a place for it. src[at..at+5) are the props, the stream starts at at+5. */
export function lzmaDecode(src: Uint8Array, outSize: number, at = 0, out: Uint8Array = new Uint8Array(outSize)): Uint8Array {
  let d = src[at];
  if (d >= 9 * 5 * 5) throw new Error('LZMA data is damaged (bad properties).');
  const lc = d % 9; d = Math.floor(d / 9); const lp = d % 5, pb = Math.floor(d / 5);
  const rc = new Range(src, at + 5);
  const lit = new Uint16Array(0x300 << (lc + lp)).fill(1024);
  const isMatch = new Uint16Array(192).fill(1024), isRep = new Uint16Array(12).fill(1024), isRepG0 = new Uint16Array(12).fill(1024),
    isRepG1 = new Uint16Array(12).fill(1024), isRepG2 = new Uint16Array(12).fill(1024), isRep0Long = new Uint16Array(192).fill(1024);
  const posSlot = new Uint16Array(4 * 64).fill(1024), posDec = new Uint16Array(115).fill(1024), align = new Uint16Array(16).fill(1024);
  const len = new Len(), repLen = new Len();
  let state = 0, rep0 = 0, rep1 = 0, rep2 = 0, rep3 = 0, pos = 0;
  const pbMask = (1 << pb) - 1, lpMask = (1 << lp) - 1;
  while (pos < outSize) {
    const ps = pos & pbMask;
    if (!rc.bit(isMatch, (state << 4) + ps)) {
      const prev = pos > 0 ? out[pos - 1] : 0;
      const base = 0x300 * (((pos & lpMask) << lc) + (prev >> (8 - lc)));
      let sym = 1;
      if (state >= 7) {
        let match = out[pos - rep0 - 1];
        while (sym < 0x100) {
          const mb = (match >> 7) & 1; match <<= 1;
          const b = rc.bit(lit, base + ((1 + mb) << 8) + sym);
          sym = (sym << 1) | b;
          if (mb !== b) { while (sym < 0x100) sym = (sym << 1) | rc.bit(lit, base + sym); break; }
        }
      } else while (sym < 0x100) sym = (sym << 1) | rc.bit(lit, base + sym);
      out[pos++] = sym & 0xff;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    let n: number;
    if (rc.bit(isRep, state)) {
      if (pos === 0) throw new Error('LZMA data is damaged.');
      if (!rc.bit(isRepG0, state)) {
        if (!rc.bit(isRep0Long, (state << 4) + ps)) { state = state < 7 ? 9 : 11; out[pos] = out[pos - rep0 - 1]; pos++; continue; }
      } else {
        let dist: number;
        if (!rc.bit(isRepG1, state)) dist = rep1;
        else { if (!rc.bit(isRepG2, state)) dist = rep2; else { dist = rep3; rep3 = rep2; } rep2 = rep1; }
        rep1 = rep0; rep0 = dist;
      }
      n = repLen.get(rc, ps);
      state = state < 7 ? 8 : 11;
    } else {
      rep3 = rep2; rep2 = rep1; rep1 = rep0;
      n = len.get(rc, ps);
      state = state < 7 ? 7 : 10;
      const slot = rc.tree(posSlot, (n < 3 ? n : 3) * 64, 6);
      if (slot < 4) rep0 = slot;
      else {
        const direct = (slot >> 1) - 1;
        let dist = ((2 | (slot & 1)) << direct) >>> 0;
        if (slot < 14) dist += rc.reverse(posDec, dist - slot, direct);
        else dist = (dist + ((rc.direct(direct - 4) << 4) >>> 0) + rc.reverse(align, 0, 4)) >>> 0;
        if (dist === 0xffffffff) break;               // end marker
        rep0 = dist;
      }
      if (rep0 >= pos) throw new Error('LZMA data is damaged (distance too far).');
    }
    n += 2;
    for (let i = 0; i < n && pos < outSize; i++, pos++) out[pos] = out[pos - rep0 - 1];
  }
  if (pos !== outSize) throw new Error(`LZMA gave ${pos} bytes, expected ${outSize}.`);
  return out;
}
