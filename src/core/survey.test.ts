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
import { groupPages, languageOf, linksInHtml, outlineSimilarity, parseSitemap, sitemapsInRobots, surveyEstimate, surveyMarkdown, surveyUrls } from './survey';

const S = 'https://example.ai/';
const urls = [S, `${S}chat`, `${S}upgrade`, `${S}videos`, ...Array.from({ length: 10 }, (_, i) => `${S}videos/v${i}`), `${S}fr/videos/v1`, `${S}de/videos/v2`, `${S}ja/video/x1`, `${S}ja/video/x2`, `${S}profile/settings`, 'https://other.com/a', `${S}chat/`];

describe('survey', () => {
  it('reads sitemaps, sitemap indexes and robots.txt', () => {
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://e.ai/s1.xml</loc></sitemap></sitemapindex>')).toEqual({ pages: [], sitemaps: ['https://e.ai/s1.xml'] });
    expect(parseSitemap('<urlset><url><loc> https://e.ai/a?x=1&amp;y=2 </loc></url></urlset>').pages).toEqual(['https://e.ai/a?x=1&y=2']);
    expect(sitemapsInRobots('User-agent: *\nSitemap: https://e.ai/sitemap.xml\n')).toEqual(['https://e.ai/sitemap.xml']);
  });
  it('finds same-site links only', () => {
    expect(linksInHtml('<a href="/a">a</a><a href="https://www.example.ai/b#x">b</a><a href="https://other.com/c">c</a><a href="/p.pdf">p</a>', S)).toEqual([`${S}a`, 'https://www.example.ai/b']);
  });
  it('knows language prefixes', () => {
    expect(languageOf('/fr/videos')).toBe('fr'); expect(languageOf('/pt-br/x')).toBe('pt-br'); expect(languageOf('/ai/x')).toBeUndefined(); expect(languageOf('/videos')).toBeUndefined();
  });
  it('groups pages by design, folds translations in, and recommends visits', () => {
    const g = groupPages(urls, S);
    expect(g.total).toBe(19);
    expect(g.languages).toMatchObject({ main: 15, fr: 1, de: 1, ja: 2 });
    const by = Object.fromEntries(g.rows.map((r) => [r.section, r]));
    expect(by['/videos/…']).toMatchObject({ kind: 'group', pages: 10, languages: ['de', 'fr'], recommended: true });
    expect(by['/videos/…'].examples).toEqual([`${S}videos/v0`, `${S}videos/v5`, `${S}videos/v9`]);
    expect(by['/video/…']).toMatchObject({ translationsOnly: true, recommended: false, pages: 2 });
    expect(by['/profile/…']).toMatchObject({ signIn: true, recommended: false, kind: 'one-off' });
    expect(by['/chat']).toMatchObject({ kind: 'one-off', pages: 1 });
    expect(g.rows[0].section).toBe('/');
    const u = surveyUrls(g.rows);
    expect(u).toContain(S); expect(u).not.toContain(`${S}ja/video/x1`);
    expect(surveyEstimate(g.rows)).toEqual({ visits: u.length, minutes: Math.ceil((u.length * 100) / 60), bytes: undefined });
    const md = surveyMarkdown({ startUrl: S, level: 1, at: 'now', sitemaps: [], totalPages: g.total, languages: g.languages, rows: g.rows, notes: [] });
    expect(md).toContain('the most in-depth knowledge base available at this time');
    expect(md).toContain('translations only');
  });
  it('compares page outlines', () => {
    expect(outlineSimilarity(['0:header:2', '0:main:3', '1:h1:0'], ['0:header:2', '0:main:3', '1:h1:0'])).toBe(1);
    expect(outlineSimilarity(['0:header:2', '0:main:3'], ['0:form:1', '0:footer:4'])).toBe(0);
  });
});
