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
 * Element-by-element comparison of two measured layouts (the original page and a rebuilt screen
 * at the same viewport width): which boxes moved, changed size, font, colour or corners, and
 * which are missing or extra. Gives a builder exact instructions ("move up 585px").
 */
import type { LayoutElement, LayoutSpec } from './layoutSpec';
import { sameColour } from './textLines';

export type LayoutDifference = {
  what: string;
  original: Box; copy?: Box;
  /** Plain instructions, e.g. "move 585px up; make 100px wider". */
  fix: string;
  /** How far off, in pixels (position and size combined), for ordering. */
  off: number;
  kind: 'moved' | 'resized' | 'style' | 'missing';
};
type Box = { x: number; y: number; w: number; h: number };
/**
 * within: elements whose position and size are within the tolerance (style not counted).
 * styleDifferences: elements in place whose drawn style differs (font, colour, corners).
 */
export type LayoutComparison = { compared: number; matched: number; within: number; styleDifferences: number; tolerance: number; score: number; closeness: number; differences: LayoutDifference[]; extra: { what: string; box: Box }[] };

/** Two style values that draw the same: colours in any notation, fully rounded corners however written. */
function sameStyle(k: string, va: string, vb: string | undefined, a: LayoutElement, b: LayoutElement): boolean {
  if (vb === undefined) return false;
  if (va === vb) return true;
  if (k === 'color' || k === 'background-color') return sameColour(va, vb);
  if (k === 'border-radius') {
    const one = (v: string) => /^[\d.e+-]+px$/i.test(v.trim());
    const full = (v: string, e: LayoutElement) => one(v) && parseFloat(v) >= Math.min(e.w, e.h) / 2;
    if (full(va, a) && full(vb, b)) return true;
    return one(va) && one(vb) && Math.abs(parseFloat(va) - parseFloat(vb)) <= 1;
  }
  if (k === 'font-size' || k === 'line-height') return Math.abs(parseFloat(va) - parseFloat(vb)) <= 0.5;
  return false;
}

const COMPARED: LayoutElement['kind'][] = ['text', 'control', 'media', 'icon', 'box'];
const family = (k: LayoutElement['kind']) => (k === 'icon' ? 'media' : k);

export function describe(e: LayoutElement): string {
  const size = `${Math.round(e.w)}×${Math.round(e.h)}`;
  const font = e.style['font-size'] ? ` ${e.style['font-size']}${e.style['font-weight'] && e.style['font-weight'] !== '400' ? ` ${e.style['font-weight']}` : ''}` : '';
  switch (e.kind) {
    case 'media': return `picture frame ${size}${e.style['border-radius'] ? ` (corners ${e.style['border-radius']})` : ''}`;
    case 'icon': return `icon ${size}`;
    case 'control': return `${e.tag === 'textarea' || e.tag === 'input' ? 'text box' : e.tag === 'select' ? 'menu' : 'button'} ${size}${font}`;
    case 'text': return `text "${e.chars ?? 0} characters, ${e.lines ?? 1} line(s)" ${size}${font}`;
    default: return `box ${size}${e.style['background-color'] ? ` filled ${e.style['background-color']}` : ''}`;
  }
}

function overlap(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

/** How alike two elements are (0–1): same kind is required; overlap, size and distance count. */
function likeness(a: LayoutElement, b: LayoutElement, page: { w: number; h: number }): number {
  if (family(a.kind) !== family(b.kind)) return 0;
  const sizeSim = (Math.min(a.w, b.w) / Math.max(a.w, b.w)) * (Math.min(a.h, b.h) / Math.max(a.h, b.h));
  const dist = Math.hypot((a.x + a.w / 2) - (b.x + b.w / 2), (a.y + a.h / 2) - (b.y + b.h / 2)) / Math.hypot(page.w, page.h);
  const tagBonus = a.tag === b.tag ? 0.1 : 0;
  const textBonus = a.kind === 'text' && a.chars && b.chars ? 0.1 * (Math.min(a.chars, b.chars) / Math.max(a.chars, b.chars)) : 0;
  return 0.4 * overlap(a, b) + 0.35 * sizeSim + 0.25 * (1 - Math.min(1, dist * 2)) + tagBonus + textBonus;
}

const r = Math.round;
function moveText(dx: number, dy: number): string[] {
  const out: string[] = [];
  if (Math.abs(dy) >= 1) out.push(`move ${r(Math.abs(dy))}px ${dy > 0 ? 'down' : 'up'}`);
  if (Math.abs(dx) >= 1) out.push(`move ${r(Math.abs(dx))}px ${dx > 0 ? 'right' : 'left'}`);
  return out;
}

/**
 * Compares the original's measured layout with the copy's. tolerance: pixels a box may be off
 * and still count as in place.
 */
export function compareLayouts(original: LayoutSpec, copy: LayoutSpec, tolerance = 4): LayoutComparison {
  const keep = (s: LayoutSpec) => s.elements.filter((e) => COMPARED.includes(e.kind) && e.w >= 6 && e.h >= 6 && !(e.kind === 'box' && e.w >= s.viewport.width * 0.95 && e.h >= s.viewport.height * 0.9));
  const A = keep(original), B = keep(copy);
  const page = { w: original.viewport.width, h: Math.max(original.scrollHeight, copy.scrollHeight) };
  // Greedy matching on the best pairs first.
  const pairs: { a: number; b: number; s: number }[] = [];
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
    const s = likeness(A[i], B[j], page);
    if (s > 0.35) pairs.push({ a: i, b: j, s });
  }
  pairs.sort((p, q) => q.s - p.s);
  const usedA = new Set<number>(), usedB = new Set<number>();
  const match = new Map<number, number>();
  for (const p of pairs) { if (usedA.has(p.a) || usedB.has(p.b)) continue; usedA.add(p.a); usedB.add(p.b); match.set(p.a, p.b); }

  const differences: LayoutDifference[] = [];
  let within = 0, styleDifferences = 0;
  // Graded closeness: 1 when in place, falling to 0 at 100px total off (missing counts 0).
  let closeSum = 0;
  A.forEach((a, i) => {
    const box = { x: r(a.x), y: r(a.y), w: r(a.w), h: r(a.h) };
    const j = match.get(i);
    if (j === undefined) {
      differences.push({ what: describe(a), original: box, fix: `add it at x ${box.x}, y ${box.y}, ${box.w}×${box.h}`, off: a.w + a.h, kind: 'missing' });
      return;
    }
    const b = B[j];
    const cbox = { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) };
    const dx = a.x - b.x, dy = a.y - b.y, dw = a.w - b.w, dh = a.h - b.h;
    const fix = moveText(dx, dy);
    if (Math.abs(dw) > tolerance) fix.push(`make ${r(Math.abs(dw))}px ${dw > 0 ? 'wider' : 'narrower'}`);
    if (Math.abs(dh) > tolerance) fix.push(`make ${r(Math.abs(dh))}px ${dh > 0 ? 'taller' : 'shorter'}`);
    const placed = Math.abs(dx) <= tolerance && Math.abs(dy) <= tolerance && Math.abs(dw) <= tolerance && Math.abs(dh) <= tolerance;
    closeSum += Math.max(0, 1 - (Math.abs(dx) + Math.abs(dy) + Math.abs(dw) + Math.abs(dh)) / 100);
    const styleFix: string[] = [];
    for (const k of ['font-size', 'font-weight', 'line-height', 'border-radius', 'color', 'background-color'] as const) {
      const va = a.style[k], vb = b.style[k];
      if (va && !sameStyle(k, va, vb, a, b)) styleFix.push(`${k} ${va}${vb ? ` (now ${vb})` : ''}`);
    }
    if (placed) within++;
    if (placed && styleFix.length) styleDifferences++;
    if (placed && !styleFix.length) return;
    const off = Math.abs(dx) + Math.abs(dy) + Math.abs(dw) + Math.abs(dh);
    differences.push({
      what: describe(a), original: box, copy: cbox,
      fix: [...(placed ? [] : fix), ...(styleFix.length ? [`set ${styleFix.join(', ')}`] : [])].join('; '),
      off: placed ? styleFix.length : off,
      kind: placed ? 'style' : Math.abs(dx) > tolerance || Math.abs(dy) > tolerance ? 'moved' : 'resized',
    });
  });
  const extra = B.filter((_, j) => !usedB.has(j) && B[j].kind !== 'box').map((b) => ({ what: describe(b), box: { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) } }));
  // Biggest elements that are furthest off first: they are what people notice.
  differences.sort((p, q) => q.off * Math.sqrt(q.original.w * q.original.h) - p.off * Math.sqrt(p.original.w * p.original.h));
  return { compared: A.length, matched: match.size, within, styleDifferences, tolerance, score: A.length ? Math.round((within / A.length) * 1000) / 10 : 0, closeness: A.length ? Math.round((closeSum / A.length) * 1000) / 10 : 0, differences, extra };
}

/** The differences as Markdown instructions for the builder (and for people). */
export function differencesMarkdown(title: string, c: LayoutComparison, limit = 60): string {
  const lines = [`### Boxes (position, size and style of every element)`, '', `${c.within} of ${c.compared} measured elements are in place (position and size within ${c.tolerance}px): ${c.score}%. ${c.styleDifferences} of those differ in style (font, color, or corners). Layout accuracy ${c.closeness}% (100% = every element in place). ${c.differences.length} differ, ${c.extra.length} extra in the copy.`, ''];
  void title;
  if (c.differences.length) {
    lines.push('| # | Element | Original (x, y, w×h) | Copy | Fix |', '|---|---|---|---|---|');
    c.differences.slice(0, limit).forEach((d, i) => lines.push(`| ${i + 1} | ${d.what} | ${d.original.x}, ${d.original.y}, ${d.original.w}×${d.original.h} | ${d.copy ? `${d.copy.x}, ${d.copy.y}, ${d.copy.w}×${d.copy.h}` : 'missing'} | ${d.fix} |`));
    if (c.differences.length > limit) lines.push('', `…and ${c.differences.length - limit} more.`);
  }
  if (c.extra.length) lines.push('', `Extra in the copy (not in the original): ${c.extra.slice(0, 15).map((e) => `${e.what} at ${e.box.x}, ${e.box.y}`).join('; ')}${c.extra.length > 15 ? ' …' : ''}`);
  return lines.join('\n');
}

/** A coarse map of where text, pictures and controls sit, to pair a copy's screens with the original's pages. */
export function layoutSignature(spec: LayoutSpec, gw = 24, gh = 40): Float64Array {
  const out = new Float64Array(gw * gh * 3);
  const H = Math.max(spec.viewport.height, Math.min(spec.scrollHeight, spec.viewport.height * 4));
  for (const e of spec.elements) {
    const ch = e.kind === 'text' ? 0 : e.kind === 'media' || e.kind === 'icon' ? 1 : e.kind === 'control' ? 2 : -1;
    if (ch < 0) continue;
    const x0 = Math.max(0, Math.floor((e.x / spec.viewport.width) * gw)), x1 = Math.min(gw - 1, Math.floor(((e.x + e.w) / spec.viewport.width) * gw));
    const y0 = Math.max(0, Math.floor((e.y / H) * gh)), y1 = Math.min(gh - 1, Math.floor(((e.y + e.h) / H) * gh));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out[(y * gw + x) * 3 + ch] += 1;
  }
  return out;
}

/** 0–1: how alike two signatures are (cosine). */
export function signatureLikeness(a: Float64Array, b: Float64Array): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/**
 * The builder's page map from FEATURES.md: rows whose first cells name an original address
 * ("/ai/image") and the copy's route ("#/ai/image"). Returns original path -> copy route.
 */
export function routeMap(featuresMd: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of featuresMd.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    const orig = /`?(\/[\w\-./]*)(?:\?[^`\s|]*)?`?/.exec(cells[0])?.[1];
    const copy = /`?#?(\/[\w\-./:]*)`?/.exec(cells[1])?.[1];
    if (orig && copy && !out.has(orig)) out.set(orig.replace(/\/$/, '') || '/', copy.replace(/\/$/, '') || '/');
  }
  return out;
}
