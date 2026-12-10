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
});
