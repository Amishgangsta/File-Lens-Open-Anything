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
import { describe, expect, it } from 'vitest';
import { colourToRgba, compareTextLines, sameColour, textLinesMarkdown, type TextLine } from './textLines';
import { comparePixels, pixelScore, type RawImage } from './pixelDiff';
import { fontFacesFromCss } from './fonts';
import { compareLayouts } from './layoutDiff';
import type { LayoutElement, LayoutSpec } from './layoutSpec';

const line = (text: string, y: number, extra: Partial<TextLine> = {}): TextLine => ({ text, x: 100, y, w: text.length * 8, h: 20, size: '16px', weight: '400', family: 'Inter', style: 'normal', color: 'rgba(255, 255, 255, 1)', spacing: 'normal', ...extra });

describe('colours by how they are drawn', () => {
  it('reads oklab, oklch, hex and rgb alike', () => {
    expect(colourToRgba('oklab(0.999994 0.0000455677 0.0000200868 / 0.6)')).toBe('rgba(255, 255, 255, 0.6)');
    expect(colourToRgba('oklch(1 0 0)')).toBe('rgba(255, 255, 255, 1)');
    expect(colourToRgba('oklab(0 0 0 / 0.6)')).toBe('rgba(0, 0, 0, 0.6)');
    expect(colourToRgba('#f2a516')).toBe('rgba(242, 165, 22, 1)');
    expect(colourToRgba('rgb(12 12 14 / 50%)')).toBe('rgba(12, 12, 14, 0.5)');
    expect(sameColour('oklab(0.999994 0.0000455677 0.0000200868 / 0.6)', 'rgba(255, 255, 255, 0.6)')).toBe(true);
    expect(sameColour('rgb(0, 0, 0)', 'rgb(12, 12, 14)')).toBe(false);
  });
});

describe('text, line by line', () => {
  const original = [line('BRAND', 20, { size: '30px', family: 'Earlgos' }), line('You can make short clips and pictures, edit images, write from notes, and apply', 100), line('simple colour edits and effects.', 124), line('FAQ', 200)];

  it('an identical copy scores 100', () => {
    const c = compareTextLines(original, original.map((l) => ({ ...l })));
    expect(c).toMatchObject({ total: 4, identical: 4, score: 100, differences: [] });
  });

  it('finds wrong type, different line breaks, missing and wrong words — with fixes', () => {
    const copy = [
      line('BRAND', 20, { size: '30px', weight: '600', family: 'Arial', w: 52 }),
      line('You can make short clips and pictures, edit images, write from notes, and apply simple colour edits and effects.', 100),
      line('Questions', 200),
    ];
    const c = compareTextLines(original, copy);
    expect(c.identical).toBe(0);
    const kinds = c.differences.map((d) => d.kind);
    expect(kinds).toContain('type');
    expect(kinds).toContain('breaks');
    expect(kinds).toContain('words');
    const type = c.differences.find((d) => d.kind === 'type')!;
    expect(type.fix).toMatch(/font-weight 400 \(now 600\)/);
    expect(type.fix).toMatch(/font "Earlgos" \(now "Arial"\)/);
    const breaks = c.differences.find((d) => d.kind === 'breaks')!;
    expect(breaks.originalLines).toHaveLength(2);
    expect(breaks.copyLines).toHaveLength(1);
    expect(textLinesMarkdown(c)).toMatch(/0 of 4 lines/);
  });

  it('a moved line says which way; colour notation alone is not a difference', () => {
    const copy = original.map((l) => ({ ...l, color: 'oklab(0.999994 0.0000455677 0.0000200868 / 1)' }));
    copy[3] = { ...copy[3], y: 230 };
    const c = compareTextLines(original, copy);
    expect(c.identical).toBe(3);
    expect(c.differences[0]).toMatchObject({ kind: 'moved' });
    expect(c.differences[0].fix).toMatch(/move 30px up/);
  });

  it('missing and extra lines', () => {
    const c = compareTextLines(original, [original[0], original[1], original[2], line('Extra words here', 300), line('More extra', 330)]);
    expect(c.differences.map((d) => d.kind).sort()).toEqual(['extra', 'words']);
    const m = compareTextLines(original, [original[0], original[3]]);
    expect(m.differences.map((d) => d.kind)).toEqual(['missing', 'missing']);
  });
});

describe('pixels', () => {
  const img = (w: number, h: number, paint?: (x: number, y: number) => number): RawImage => {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = paint ? paint(x, y) : 0; data.set([v, v, v, 255], (y * w + x) * 4); }
    return { width: w, height: h, data };
  };
  it('counts differing pixels and finds the band where they are', () => {
    const a = img(100, 1000);
    const b = img(100, 1000, (_x, y) => (y >= 400 && y < 450 ? 200 : 3));
    const c = comparePixels(a, b);
    expect(c.percent).toBe(5);
    expect(c.score).toBe(50);
    expect(c.bands[0]).toMatchObject({ y0: 400, y1: 600, percent: 25 });
    expect(comparePixels(a, img(100, 1000)).percent).toBe(0);
  });
  it('a taller copy counts the extra rows as different', () => {
    expect(comparePixels(img(10, 100), img(10, 110)).percent).toBeCloseTo(9.09, 1);
    expect(pixelScore(0.13)).toBe(98.7);
  });
});

describe('fonts', () => {
  it('reads @font-face family, weight, style and file addresses', () => {
    const css = `@font-face{font-family:"Earlgos";src:url(/fonts/earlgos.otf) format("opentype");font-weight:400;font-display:swap}
      @font-face { font-family: Inter; font-style: italic; font-weight: 100 900; src: url('https://cdn.example/inter.woff2') format('woff2'), url(data:font/woff2;base64,AAAA) }`;
    expect(fontFacesFromCss(css, 'https://site.example/assets/app.css')).toEqual([
      { family: 'Earlgos', weight: '400', style: 'normal', urls: ['https://site.example/fonts/earlgos.otf'] },
      { family: 'Inter', weight: '100 900', style: 'italic', urls: ['https://cdn.example/inter.woff2'] },
    ]);
  });
});

describe('boxes: in place means position and size; style is counted apart', () => {
  const el = (i: number, extra: Partial<LayoutElement>): LayoutElement => ({ i, parent: -1, tag: 'div', kind: 'box', x: 10, y: 10 + i * 100, w: 200, h: 56, style: {}, ...extra });
  const spec = (els: LayoutElement[]): LayoutSpec => ({ url: 'x', viewport: { width: 1366, height: 900 }, scrollHeight: 2000, fonts: [], elements: els, truncated: false });
  it('fully rounded corners and colour notation draw the same', () => {
    const o = spec([el(0, { style: { 'border-radius': '3.35544e+07px', 'background-color': 'oklab(0.999994 0.0000455678 0.0000200868 / 0.6)' } }), el(1, { style: { 'background-color': 'rgb(255, 0, 0)' } })]);
    const c = spec([el(0, { style: { 'border-radius': '9999px', 'background-color': 'rgba(255, 255, 255, 0.6)' } }), el(1, { style: { 'background-color': 'rgb(0, 0, 255)' } })]);
    const r = compareLayouts(o, c);
    expect(r.within).toBe(2);
    expect(r.styleDifferences).toBe(1);
    expect(r.differences).toHaveLength(1);
    expect(r.differences[0].fix).toMatch(/background-color rgb\(255, 0, 0\)/);
  });
});

describe('words as written in the page', () => {
  it('a copy that shows the same capitals but writes the words differently is reported', () => {
    const o = [line('AI PHOTO AND VIDEO STUDIO', 10, { source: 'AI photo and video studio' })];
    const same = compareTextLines(o, [line('AI PHOTO AND VIDEO STUDIO', 10, { source: 'AI photo and video studio' })]);
    expect(same.identical).toBe(1);
    const c = compareTextLines(o, [line('AI PHOTO AND VIDEO STUDIO', 10, { source: 'AI Photo and Video Studio' })]);
    expect(c.identical).toBe(0);
    expect(c.differences[0].fix).toMatch(/written in the page "AI photo and video studio" \(now "AI Photo and Video Studio"/);
  });
});
