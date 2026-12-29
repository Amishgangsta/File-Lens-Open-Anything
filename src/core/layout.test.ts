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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { layoutRules, layoutSummary, type LayoutSpec } from './layoutSpec';
import { compareLayouts, differencesMarkdown } from './layoutDiff';

// Measured by File Lens's website capture from testdata/layout/test-page.html (1366×900).
const original = JSON.parse(readFileSync(join(__dirname, 'testdata', 'layout', 'test-page.desktop.layout.json'), 'utf8')) as LayoutSpec;

describe('layout measurements', () => {
  it('measured the test page exactly (values set in its CSS)', () => {
    const byTag = (t: string) => original.elements.find((e) => e.tag === t)!;
    expect(original.elements.find((e) => e.kind === 'media')).toMatchObject({ x: 100, y: 100, w: 400, h: 300, style: { 'border-radius': '12px', 'background-image': 'image' } });
    expect(byTag('h1')).toMatchObject({ x: 560, y: 120, w: 500, h: 48, kind: 'text', chars: 17, lines: 1, style: { 'font-size': '40px', 'font-weight': '700', 'line-height': '48px' } });
    expect(byTag('button')).toMatchObject({ x: 560, y: 200, w: 180, h: 44, kind: 'control', style: { 'border-radius': '22px', 'background-color': 'rgb(214, 255, 58)' } });
    expect(original.elements.some((e) => e.style.position === 'fixed' || e.position === 'fixed')).toBe(false); // the cookie box was hidden
    expect(JSON.stringify(original)).not.toContain('Hello there');
  });

  it('measures moving things where they come to rest and skips what cannot be seen', () => {
    // Measured from testdata/layout/test-page-motion.html 300ms into its animations, after settling them.
    const motion = JSON.parse(readFileSync(join(__dirname, 'testdata', 'layout', 'test-page-motion.desktop.layout.json'), 'utf8')) as LayoutSpec;
    const at = (x: number) => motion.elements.find((e) => e.x === x);
    expect(at(100)).toMatchObject({ y: 100, w: 300, h: 60, kind: 'text' }); // fade-in: end state, not 77px low and faint
    expect(at(100)!.style.opacity).toBeUndefined();
    expect(at(500)).toMatchObject({ y: 100, w: 40, h: 40 }); // endless spinner: at rest, not rotated
    expect(at(500)!.style.transform).toBeUndefined();
    expect(at(1000)).toMatchObject({ y: 100, w: 200, h: 40 }); // transition: where it ends
    // Inside a see-through parent, clipped away, screen-reader only, off the page, corners only: not measured.
    expect(motion.elements).toHaveLength(3);
  });

  it('reads the rules the layout follows (observations only)', () => {
    // Measured from testdata/layout/test-page-rules.html, whose CSS sets these values.
    const rules = layoutRules(JSON.parse(readFileSync(join(__dirname, 'testdata', 'layout', 'test-page-rules.desktop.layout.json'), 'utf8')) as LayoutSpec).join('\n');
    expect(rules).toContain('Layout changes at window widths: 600px, 900px');
    expect(rules).toContain('Centred content widths: 1200px');
    expect(rules).toContain('grid, 3 columns (368px 368px 368px), gap 24px');
    expect(rules).toContain('row, space-between, items center, gap 24px');
    expect(rules).toMatch(/Text sizes \(type scale\): 16px \(×3\), 20px\/700 \(×3\)/);
    expect(rules).toContain('Corner radii: 8px (×3), 16px (×3)');
    expect(rules).toMatch(/Spacing steps \(gaps and padding\): 16px \(×7\), 24px \(×4\)/);
    expect(rules).toContain('animation of div 368×232 (×3): 600ms after 100ms, ease-out');
    expect(rules).toContain('transition of background-color (×3): 200ms, ease-in-out');
  });

  it('summarises frames and text boxes for the builder', () => {
    const md = layoutSummary(original, 'Test page');
    expect(md).toContain('| 100 | 100 | 400 | 300 | 12px |');
    expect(md).toMatch(/\| 560 \| 120 \| 500 \| 48 \| text \| Arial \| 40px \| 700 \| 48px \|/);
  });
});

describe('layout comparison', () => {
  it('finds nothing to fix in an identical copy', () => {
    const c = compareLayouts(original, original);
    expect(c.differences).toEqual([]);
    expect(c.score).toBe(100);
  });

  it('says exactly how far each element is off', () => {
    const copy = structuredClone(original);
    const el = (t: string) => copy.elements.find((e) => e.tag === t)!;
    el('button').y += 585; // the prompt-box kind of mistake
    const pic = copy.elements.find((e) => e.kind === 'media')!; pic.w = 360; pic.h = 240;
    el('h1').style['font-size'] = '32px';
    const c = compareLayouts(original, copy);
    const fix = Object.fromEntries(c.differences.map((d) => [d.what.split(' ')[0], d.fix]));
    expect(fix.button).toBe('move 585px up');
    expect(fix.picture).toBe('make 40px wider; make 60px taller');
    expect(fix.text).toBe('set font-size 40px (now 32px)');
    expect(c.differences[0].what).toMatch(/^button/); // furthest off first
    expect(differencesMarkdown('Test page', c)).toContain('| 1 | button 180×44 16px | 560, 200, 180×44 | 560, 785, 180×44 | move 585px up |');
  });

  it('reports elements missing from the copy', () => {
    const copy = structuredClone(original);
    copy.elements = copy.elements.filter((e) => e.kind !== 'media');
    const c = compareLayouts(original, copy);
    expect(c.differences.find((d) => d.kind === 'missing')).toMatchObject({ what: 'picture frame 400×300 (corners 12px)', fix: 'add it at x 100, y 100, 400×300' });
  });
});

describe('moving rows', () => {
  it('describes a row that moves by itself for the builder', async () => {
    const { movingRowText } = await import('./layoutSpec');
    expect(movingRowText({ x: 0, y: 2900, w: 1366, h: 420, items: 7, mechanism: 'scrolls', direction: 'left', stepPx: 310, everyMs: 3200, stepMs: 450, backToStart: true, stops: [293, 448], restPositions: [0, 293, 448], steps: 3, watchedMs: 8000 }))
      .toBe('the row at x 0, y 2900 (1366×420, 7 items) scrolls itself sideways (its scroll position changes) by 310px every 3200ms, each move taking about 450ms, content moving left, and returns to the start after the last step; it can rest with the first card moved left by 0px, 293px, 448px (seen resting at 293px, 448px) (watched 8s, 3 moves)');
  });
});
