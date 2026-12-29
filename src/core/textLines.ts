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
/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * Every line of text on a page as the browser draws it: the words on the line (after text-transform),
 * where the line sits, and its font, size, weight, colour and spacing. Comparing the original's lines
 * with a copy's finds wrong words, wrong line breaks, moved lines and wrong type, line by line.
 */

export type TextLine = {
  text: string;
  x: number; y: number; w: number; h: number;
  size: string; weight: string;
  /** The font that actually draws the line: the first family of the stack this browser has (installed or loaded). */
  family: string;
  /** The family the page asked for first (may not be available here). */
  declared?: string;
  style: string;
  /** Drawn colour as rgba(r, g, b, a), whatever notation the page used. */
  color: string;
  spacing: string;
  /** The words as written in the page when styling changes their capitals (text-transform). */
  source?: string;
  /** True when the line is inside a box that clips it away (closed menus, folded answers). */
  hidden?: boolean;
};

/**
 * Runs inside the page (serialised with toString; uses nothing from outside). Lines are grouped from
 * the positions of the words, so a line is what the reader sees on one row of one text run.
 */
export function measureTextLines(maxLines = 3000): TextLine[] {
  const out: TextLine[] = [];
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const rgbaCache = new Map<string, string>();
  // The drawn colour, whatever notation (oklab, hsl, color-mix…) the page wrote it in.
  const rgba = (c: string) => {
    const hit = rgbaCache.get(c); if (hit) return hit;
    let v = c;
    if (ctx) {
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      v = `rgba(${d[0]}, ${d[1]}, ${d[2]}, ${Math.round((d[3] / 255) * 100) / 100})`;
    }
    rgbaCache.set(c, v); return v;
  };
  // Which family of a font stack this browser really draws with: a family is there when text set in it
  // measures differently from the generic fonts it would otherwise fall back to.
  const GENERIC = ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'math', 'emoji'];
  const has = new Map<string, boolean>();
  const probe = 'mmmmmmmmmlliWW@#0123 AQYgqy';
  const available = (fam: string) => {
    const key = fam.toLowerCase();
    if (GENERIC.includes(key)) return true;
    const hit = has.get(key); if (hit !== undefined) return hit;
    let yes = false;
    try { document.fonts.forEach((f) => { if (f.status === 'loaded' && f.family.replace(/["']/g, '').toLowerCase() === key) yes = true; }); } catch { /* no font list */ }
    if (!yes && ctx) {
      for (const base of ['monospace', 'serif', 'sans-serif']) {
        ctx.font = `72px ${base}`; const w0 = ctx.measureText(probe).width;
        ctx.font = `72px "${fam}", ${base}`; if (Math.abs(ctx.measureText(probe).width - w0) > 0.1) { yes = true; break; }
      }
    }
    has.set(key, yes); return yes;
  };
  const drawnFamily = (stack: string) => {
    const fams = stack.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    return fams.find((f) => available(f)) ?? fams[fams.length - 1] ?? '';
  };
  const transform = (t: string, tt: string) => (tt === 'uppercase' ? t.toUpperCase() : tt === 'lowercase' ? t.toLowerCase() : tt === 'capitalize' ? t.replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase()) : t);
  const clippedAway = (el: Element, r: DOMRect) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const b = p.getBoundingClientRect();
      if (r.bottom <= b.top + 1 || r.top >= b.bottom - 1 || r.right <= b.left + 1 || r.left >= b.right - 1) return true;
    }
    return false;
  };
  const sx = window.scrollX, sy = window.scrollY;
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const rg = document.createRange();
  for (let n = tw.nextNode(); n && out.length < maxLines; n = tw.nextNode()) {
    const raw = n.textContent ?? '';
    if (!raw.trim()) continue;
    const el = n.parentElement;
    if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    let op = 1;
    for (let p: Element | null = el; p; p = p.parentElement) op *= Number(getComputedStyle(p).opacity);
    if (op <= 0.01) continue;
    type Row = { y: number; x: number; x2: number; top: number; bottom: number; words: string[] };
    const rows: Row[] = [];
    for (const m of raw.matchAll(/\S+/g)) {
      rg.setStart(n, m.index!); rg.setEnd(n, m.index! + m[0].length);
      const b = rg.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      let row = rows.find((q) => Math.abs(q.top - b.top) < b.height / 2);
      if (!row) rows.push(row = { y: b.top, x: b.left, x2: b.right, top: b.top, bottom: b.bottom, words: [] });
      row.words.push(m[0]);
      row.x = Math.min(row.x, b.left); row.x2 = Math.max(row.x2, b.right); row.bottom = Math.max(row.bottom, b.bottom);
    }
    const r = el.getBoundingClientRect();
    const hidden = clippedAway(el, r);
    for (const row of rows) {
      out.push({
        text: transform(row.words.join(' '), cs.textTransform),
        ...(cs.textTransform !== 'none' ? { source: row.words.join(' ') } : {}),
        x: Math.round(row.x + sx), y: Math.round(row.top + sy), w: Math.round(row.x2 - row.x), h: Math.round(row.bottom - row.top),
        size: cs.fontSize, weight: cs.fontWeight, family: drawnFamily(cs.fontFamily), declared: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), style: cs.fontStyle,
        color: rgba(cs.color), spacing: cs.letterSpacing,
        ...(hidden ? { hidden: true } : {}),
      });
    }
  }
  return out;
}

export const TEXT_LINES_SCRIPT = `(${measureTextLines.toString()})()`;

export type TextLineDifference = {
  kind: 'missing' | 'extra' | 'breaks' | 'moved' | 'type' | 'words';
  original?: TextLine; copy?: TextLine;
  /** For line-break differences: how the original and the copy break the same words. */
  originalLines?: string[]; copyLines?: string[];
  fix: string;
};
export type TextLineComparison = { total: number; identical: number; score: number; differences: TextLineDifference[] };

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const alpha = (c: string) => Number(/,\s*([\d.]+)\)$/.exec(c)?.[1] ?? 1);
const rgb = (c: string) => (/(\d+),\s*(\d+),\s*(\d+)/.exec(c) ?? []).slice(1, 4).map(Number);
/** Colours drawn the same (within 3 of 255 per channel and 0.03 alpha). */
export function sameColour(a: string, b: string): boolean {
  if (a === b) return true;
  a = colourToRgba(a); b = colourToRgba(b);
  if (a === b) return true;
  const A = rgb(a), B = rgb(b);
  if (A.length < 3 || B.length < 3) return false;
  return A.every((v, i) => Math.abs(v - B[i]) <= 3) && Math.abs(alpha(a) - alpha(b)) <= 0.03;
}

/** Longest common subsequence of two string lists, as index pairs. */
function lcs(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length, m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  return pairs;
}

const at = (l: TextLine) => `x ${l.x}, y ${l.y}`;
const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Line-by-line comparison. A line is identical when its words, place (within tolerance px), font
 * size, weight, family, style, colour and letter spacing all match. Lines that hold the same words
 * broken differently are reported as line-break differences.
 */
export function compareTextLines(original: TextLine[], copy: TextLine[], tolerance = 3): TextLineComparison {
  const A = original.map((l) => norm(l.text)), B = copy.map((l) => norm(l.text));
  const pairs = lcs(A, B);
  const differences: TextLineDifference[] = [];
  let identical = 0;
  // Unmatched runs between matched pairs: either the same words broken differently, or missing/extra/wrong words.
  const gaps: Array<{ a: [number, number]; b: [number, number] }> = [];
  let pi = 0, pj = 0;
  for (const [i, j] of [...pairs, [A.length, B.length] as [number, number]]) {
    if (i > pi || j > pj) gaps.push({ a: [pi, i], b: [pj, j] });
    pi = i + 1; pj = j + 1;
  }
  for (const [i, j] of pairs) {
    const a = original[i], b = copy[j];
    const fixes: string[] = [];
    const dx = b.x - a.x, dy = b.y - a.y;
    const placed = Math.abs(dx) <= tolerance && Math.abs(dy) <= tolerance && Math.abs(b.w - a.w) <= tolerance + 2;
    const typeFix: string[] = [];
    if (a.size !== b.size) typeFix.push(`font-size ${a.size} (now ${b.size})`);
    if (a.weight !== b.weight) typeFix.push(`font-weight ${a.weight} (now ${b.weight})`);
    // Different names can be the same font file loaded under another name: then the line measures the same.
    if (a.family.toLowerCase() !== b.family.toLowerCase() && Math.abs(a.w - b.w) > 1) typeFix.push(`font "${a.family}"${a.declared && a.declared !== a.family ? ` (the page asks for "${a.declared}"; this browser draws "${a.family}")` : ''} (now "${b.family}")`);
    if (a.style !== b.style) typeFix.push(`font-style ${a.style} (now ${b.style})`);
    if (!sameColour(a.color, b.color)) typeFix.push(`color ${a.color} (now ${b.color})`);
    if (a.spacing !== b.spacing) typeFix.push(`letter-spacing ${a.spacing} (now ${b.spacing})`);
    const srcA = a.source ?? a.text, srcB = b.source ?? b.text;
    if (srcA !== srcB) typeFix.push(`the words as written in the page "${short(srcA, 60)}" (now "${short(srcB, 60)}"; ${a.source ? 'the original shows them in capitals by styling' : 'the original writes them this way'})`);
    if (placed && !typeFix.length) { identical++; continue; }
    if (!placed) fixes.push(`${Math.abs(dy) > tolerance ? `move ${Math.abs(dy)}px ${dy > 0 ? 'up' : 'down'}` : ''}${Math.abs(dy) > tolerance && Math.abs(dx) > tolerance ? ', ' : ''}${Math.abs(dx) > tolerance ? `move ${Math.abs(dx)}px ${dx > 0 ? 'left' : 'right'}` : ''}${Math.abs(b.w - a.w) > tolerance + 2 ? `${Math.abs(dx) > tolerance || Math.abs(dy) > tolerance ? ', ' : ''}line is ${b.w}px wide, should be ${a.w}px` : ''}`);
    if (typeFix.length) fixes.push(`set ${typeFix.join(', ')}`);
    differences.push({ kind: typeFix.length ? 'type' : 'moved', original: a, copy: b, fix: `"${short(a.text)}" at ${at(a)}: ${fixes.join('; ')}` });
  }
  const joined = (ls: TextLine[]) => norm(ls.map((l) => l.text).join(' '));
  for (const g of gaps) {
    const oa = original.slice(g.a[0], g.a[1]), cb = copy.slice(g.b[0], g.b[1]);
    let i = 0, j = 0;
    while (i < oa.length && j < cb.length) {
      // The same words broken over a different number of lines (up to 8 lines either side)?
      let hit: [number, number] | null = null;
      for (let k = 1; k <= Math.min(8, oa.length - i) && !hit; k++) {
        const ow = joined(oa.slice(i, i + k));
        for (let l = 1; l <= Math.min(8, cb.length - j); l++) { if (k + l > 2 && ow === joined(cb.slice(j, j + l))) { hit = [k, l]; break; } }
      }
      if (hit) {
        const o = oa.slice(i, i + hit[0]), c = cb.slice(j, j + hit[1]);
        differences.push({ kind: 'breaks', original: o[0], copy: c[0], originalLines: o.map((l) => l.text), copyLines: c.map((l) => l.text),
          fix: `line breaks differ at ${at(o[0])}: the original has ${o.length} line(s) ${o.map((l) => `"${short(l.text, 50)}"`).join(' / ')}; the copy has ${c.length}: ${c.map((l) => `"${short(l.text, 50)}"`).join(' / ')}` });
        i += hit[0]; j += hit[1];
        continue;
      }
      const a = oa[i], b = cb[j];
      differences.push({ kind: 'words', original: a, copy: b, fix: `wrong words at ${at(a)}: should read "${short(a.text, 90)}", the copy has "${short(b.text, 90)}"` });
      i++; j++;
    }
    for (; i < oa.length; i++) differences.push({ kind: 'missing', original: oa[i], fix: `missing line "${short(oa[i].text, 90)}" at ${at(oa[i])} (${oa[i].size} ${oa[i].weight} ${oa[i].family})` });
    for (; j < cb.length; j++) differences.push({ kind: 'extra', copy: cb[j], fix: `extra line "${short(cb[j].text, 90)}" at x ${cb[j].x}, y ${cb[j].y}: the original has no such line` });
  }
  differences.sort((p, q) => (p.original?.y ?? p.copy?.y ?? 0) - (q.original?.y ?? q.copy?.y ?? 0));
  return { total: original.length, identical, score: original.length ? Math.round((identical / original.length) * 1000) / 10 : 100, differences };
}

export function textLinesMarkdown(c: TextLineComparison, limit = 80): string {
  const lines = [`### Text, line by line`, '', `${c.identical} of ${c.total} lines of the original are identical in the copy (same words, line breaks, place within 3px, font, size, weight, colour, letter spacing): ${c.score}%.`, ''];
  for (const d of c.differences.slice(0, limit)) lines.push(`- ${d.fix}`);
  if (c.differences.length > limit) lines.push(`- …and ${c.differences.length - limit} more.`);
  return lines.join('\n');
}

/**
 * Any CSS colour the browser reports (rgb/rgba, oklab, oklch, hex) as rgba(r, g, b, a), so colours written
 * in different notations compare by how they are drawn. Unknown notations come back unchanged.
 */
export function colourToRgba(c: string): string {
  const s = c.trim();
  const num = (v: string, pct = 1) => (v.endsWith('%') ? (parseFloat(v) / 100) * pct : parseFloat(v));
  const alphaOf = (v?: string) => (v === undefined ? 1 : num(v, 1));
  const out = (r: number, g: number, b: number, a: number) => `rgba(${Math.round(Math.max(0, Math.min(255, r)))}, ${Math.round(Math.max(0, Math.min(255, g)))}, ${Math.round(Math.max(0, Math.min(255, b)))}, ${Math.round(Math.max(0, Math.min(1, a)) * 100) / 100})`;
  let m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) return out(+m[1], +m[2], +m[3], alphaOf(m[4]));
  m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    const h = m[1].length <= 4 ? [...m[1]].map((x) => x + x).join('') : m[1];
    return out(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1);
  }
  const lab = (L: number, A: number, B: number, a: number) => {
    const l_ = L + 0.3963377774 * A + 0.2158037573 * B, m_ = L - 0.1055613458 * A - 0.0638541728 * B, s_ = L - 0.0894841775 * A - 1.291485548 * B;
    const l = l_ ** 3, mm = m_ ** 3, ss = s_ ** 3;
    const lin = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * ss, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * ss, -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * ss];
    const g = lin.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055) * 255);
    return out(g[0], g[1], g[2], a);
  };
  m = /^oklab\(\s*([-\d.e]+%?)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) return lab(num(m[1], 1), +m[2], +m[3], alphaOf(m[4]));
  m = /^oklch\(\s*([-\d.e]+%?)\s+([-\d.e]+)\s+([-\d.e]+)(?:deg)?(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) { const C = +m[2], H = (+m[3] * Math.PI) / 180; return lab(num(m[1], 1), C * Math.cos(H), C * Math.sin(H), alphaOf(m[4])); }
  return s;
}
