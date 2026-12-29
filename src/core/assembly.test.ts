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
import { buildAssembly, pageSections, reusableParts } from './assembly';
import { briefToMarkdown, buildWebsiteBrief } from './brief';
import type { LayoutSpec } from './layoutSpec';
import type { WebsiteCapture } from './website';

// Measured by File Lens from testdata/layout/test-page-rules.html (1366 wide): a 66px top bar and a grid of 3 cards.
const spec = JSON.parse(readFileSync(join(__dirname, 'testdata', 'layout', 'test-page-rules.desktop.layout.json'), 'utf8')) as LayoutSpec;
const page = (url: string, title: string) => ({ url, requestedUrl: url, depth: 0, title, headings: [{ level: 1, text: 'Cards' }], navLinks: [{ text: 'One', href: 'https://x.test/one' }], links: [], forms: [{ action: 'https://x.test/s', method: 'get', inputs: [{ type: 'search', name: 'q' }] }], buttons: ['Start'], images: 0, imagesWithoutAlt: 0, text: '', colours: {}, fonts: {}, inlineScripts: 0, inlineScriptBytes: 0, headers: {}, screenshots: [] });
const capture = { startUrl: 'https://x.test/', startedAt: '', finishedAt: '', options: { maxPages: 2, maxDepth: 1 }, pages: [page('https://x.test/', 'Home'), page('https://x.test/one', 'One')], requests: [{ url: 'https://fonts.googleapis.com/css2', method: 'GET', type: 'Stylesheet', pageUrl: 'https://x.test/' }, { url: 'https://www.google-analytics.com/g/collect', method: 'POST', type: 'Ping', pageUrl: 'https://x.test/' }], scripts: [], cookies: [], folder: '', notVisited: [] } as unknown as WebsiteCapture;

describe('how it is put together', () => {
  it('splits a page into its sections top to bottom', () => {
    const s = pageSections(spec);
    expect(s.map((x) => x.role)).toEqual(['Header (top bar)', 'Row of 3 matching cards']);
    expect(s[0]).toMatchObject({ y: 0, h: 66, background: 'rgb(250, 250, 250)' });
    expect(s[1].contents).toContain('laid out as a grid of 3 columns');
  });

  it('finds the parts the site reuses', () => {
    const parts = reusableParts([{ desktop: spec }, { desktop: spec }]);
    expect(parts[0]).toMatchObject({ name: 'Card', size: '368×232', uses: 6, pages: [1, 2] });
    expect(parts[0].look).toContain('corners 16px');
    expect(parts.find((p) => p.name === 'Button (filled)')).toMatchObject({ size: '34px tall', uses: 6 });
  });

  it('writes the whole account, with a build order, and the brief carries it', () => {
    const md = buildAssembly({ ...capture }, [{ desktop: spec }, { desktop: spec }]);
    expect(md).toContain('## The frame every page shares');
    expect(md).toContain('Header (top bar), 66px tall, rgb(250, 250, 250): on 2 of 2 pages');
    expect(md).toContain('Search (page 1)');
    expect(md).toContain('fonts.googleapis.com: web fonts');
    expect(md).toMatch(/google-analytics\.com: .* leave out/);
    expect(md.match(/div 368×232 \(600ms/g)?.length).toBe(1); // seen on both pages, listed once
    expect(md).toContain('Make it change at the same window widths (600, 900px)');
    expect(md).not.toContain('desktop and phone');
    const brief = briefToMarkdown(buildWebsiteBrief({ ...capture, assembly: md }));
    expect(brief).toContain('## How it is put together (follow this)');
    expect(brief).toContain('### The frame every page shares');
  });

  it('says behind the label which of several alike was pressed', () => {
    const read = (near: string) => ({ label: 'Read more', near, kind: 'button', result: 'opened', appeared: ['More'], disappeared: [] });
    const md = buildAssembly({ ...capture, pages: [{ ...capture.pages[0], interactions: [read('Winter coats'), read('2/3')] }] } as WebsiteCapture, [{ desktop: spec }]);
    expect(md).toContain('- Page 1: **Read more** (Winter coats) (button) — opened'); expect(md).toContain('- Page 1: **Read more** (2/3) (button) — opened');
  });

  it('says what was not measured instead of that there is nothing', () => {
    const quiet = { ...capture.pages[0], navLinks: [], forms: [], title: 'Quiet' }, still = { ...spec, motion: undefined, movingRows: undefined }, of = (missed: object | undefined, layout: LayoutSpec) => buildAssembly({ ...capture, pages: [{ ...quiet, ...missed }] } as WebsiteCapture, [{ desktop: layout }]);
    const seen = of({}, still); expect(seen).toContain('- Nothing interactive was seen beyond links.'); expect(seen).toContain('- Motion: none seen'); expect(seen).not.toContain('could not measure');
    const missed = { missed: [{ step: 'controls', why: '12 of 30 were pressed: the time for one page (90 s) was over.' }, { step: 'movement', view: 'desktop', why: 'timed out' }] };
    const not = of(missed, { ...still, missed: ['motion', 'movingRows'] });
    expect(not).not.toContain('Nothing interactive'); expect(not).toContain('- Not every control was pressed on page 1: what the others do is not known.'); expect(not).toContain('- Movement could not be read on page 1: there may be more than is listed here.');
    expect(not).toContain('- Motion: not measured, so there may be some.'); expect(not).toContain('- Rows that move by themselves: not measured, so there may be some.'); expect(not).not.toContain('Motion: none seen');
    expect(not).toMatch(/## What the scan could not measure\n\nOf these nothing is known\. .*\n\n- page \/, controls: 12 of 30 were pressed/);
    expect(buildWebsiteBrief({ ...capture, pages: [{ ...quiet, ...missed }] } as WebsiteCapture).unknowns.at(-1)).toMatch(/^What the scan could not measure: page \/, controls: 12 of 30/);
  });
});
