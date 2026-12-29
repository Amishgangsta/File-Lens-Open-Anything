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
import { compareCaptures, pageKey } from './captureCompare';
import type { CapturedPage, WebsiteCapture } from './website';

const page = (url: string, o: Partial<CapturedPage> = {}): CapturedPage => ({ url, requestedUrl: url, depth: 0, status: 200, title: 'Shop', headings: [{ level: 1, text: 'Shop' }], navLinks: [{ text: 'Home', href: `${new URL(url).origin}/` }], links: [], forms: [], buttons: ['Buy'], images: 2, imagesWithoutAlt: 0, text: 'Shop\nBuy now\nCheap', colours: { text: 'rgb(0, 0, 0)' }, fonts: { body: 'Inter' }, inlineScripts: 0, inlineScriptBytes: 0, headers: { 'Content-Type': 'text/html', Date: 'Mon' }, screenshots: [], ...o });
const capture = (origin: string, pages: CapturedPage[], o: Partial<WebsiteCapture> = {}): WebsiteCapture => ({ startUrl: `${origin}/`, startedAt: '2026-12-05T00:00:00Z', finishedAt: '', options: { maxPages: 5, maxDepth: 1 }, pages, requests: [], scripts: [], cookies: [], folder: '/x', notVisited: [], ...o });

describe('comparing two website captures', () => {
  it('matches pages by path and lists exactly what changed', () => {
    expect([pageKey('https://a.test/shop/?x=1#top'), pageKey('https://a.test')]).toEqual(['/shop?x=1', '/']);
    const A = capture('https://a.test', [page('https://a.test/', { runtime: { listeners: [], tools: [], toolsFrom: 'none', notes: [] } }), page('https://a.test/about'), page('https://a.test/old')], {
      requests: [{ url: 'https://a.test/app.js?v=1', method: 'GET', type: 'Script', status: 200, bytes: 1000, pageUrl: '' }, { url: 'https://a.test/api/items', method: 'GET', type: 'Fetch', status: 200, bytes: 50, pageUrl: '' }],
      scripts: [{ url: 'https://a.test/app.js', bytes: 1000, sha256: 'aaa', secrets: [] }],
      cookies: [{ name: 'sid', domain: 'a.test', path: '/', secure: false, httpOnly: true, sameSite: 'Lax', session: true }],
    });
    const B = capture('https://a.test', [
      page('https://a.test/', { title: 'Shop!', buttons: ['Buy', 'Sell'], text: 'Shop\nBuy now\nFree shipping', headers: { 'content-type': 'text/html', date: 'Tue', 'Content-Security-Policy': "default-src 'self'" },
        runtime: { listeners: [{ type: 'click', target: 'button#buy', count: 1, passive: false, capture: false }], tools: [{ name: 'add_to_cart', inputs: ['id'], required: ['id'], readOnly: false, how: 'registerTool' }], toolsFrom: '', notes: [] } }),
      page('https://a.test/about'), page('https://a.test/new')], {
      requests: [{ url: 'https://a.test/app.js?v=2', method: 'GET', type: 'Script', status: 200, bytes: 4000, pageUrl: '' }, { url: 'https://a.test/api/items', method: 'GET', type: 'Fetch', status: 500, bytes: 50, pageUrl: '' }, { url: 'https://tracker.example/t.gif', method: 'GET', type: 'Image', status: 200, pageUrl: '' }],
      scripts: [{ url: 'https://a.test/app.js', bytes: 4000, sha256: 'bbb', secrets: [{ label: 'AWS key', severity: 'high', match: 'AKIA…', index: 1 }], sourceMap: { status: 200, sources: 3, hasSourcesContent: true } }],
      cookies: [{ name: 'sid', domain: 'a.test', path: '/', secure: true, httpOnly: true, sameSite: 'Strict', session: true }, { name: '_ga', domain: 'a.test', path: '/', secure: false, httpOnly: false, sameSite: '', session: false }],
    });
    const r = compareCaptures(A, B);
    expect(r.pages).toMatchObject({ onlyA: ['/old'], onlyB: ['/new'], same: ['/about'] });
    expect(r.pages.changed[0].changes).toEqual([
      { what: 'title', before: 'Shop', after: 'Shop!' },
      { what: 'buttons', added: ['Sell'], removed: [] },
      { what: 'text (1 line(s) new, 1 gone; 3 → 3 lines)', added: ['Free shipping'], removed: ['Cheap'] },
      { what: 'header: content-security-policy', before: '(none)', after: "default-src 'self'" },
      { what: 'event listeners', added: ['click on button#buy'], removed: [] },
      { what: 'tools offered to AI agents (WebMCP)', added: ['add_to_cart(id)'], removed: [] }]);
    expect(r.requests).toMatchObject({ hostsAdded: ['tracker.example'], added: ['tracker.example/t.gif'], removed: [], statusChanged: [{ what: 'a.test/api/items', before: '200', after: '500' }], sizeChanged: [{ what: 'a.test/app.js', before: '1000 B', after: '4000 B' }] });
    expect(r.scripts.contentChanged).toHaveLength(1); expect(r.scripts.sourceMaps[0].after).toBe('source map readable (3 files, with source)'); expect(r.scripts.newSecrets[0].added).toEqual(['AWS key: AKIA…']);
    expect(r.cookies).toEqual({ added: ['_ga @ a.test/'], removed: [], changed: [{ what: 'sid @ a.test/', before: 'not Secure, HttpOnly, SameSite=Lax, session', after: 'Secure, HttpOnly, SameSite=Strict, session' }] });
    expect(r.summary[0]).toBe('Pages: 1 the same, 1 changed, 1 only in A, 1 only in B.');
  });
  it('does not call something changed, new or gone that one of the two scans could not see', () => {
    const runtime = { listeners: [{ type: 'click', target: 'a', count: 1, passive: false, capture: false }], tools: [], toolsFrom: 'none', notes: [] }, script = { url: 'https://a.test/app.js', bytes: 9, sha256: 'aaa', secrets: [{ label: 'AWS key', severity: 'high' as const, match: 'AKIA…', index: 1 }] };
    const A = capture('https://a.test', [page('https://a.test/', { missed: [{ step: 'while it ran', why: 'The page did not answer within 10 s.' }] }), page('https://a.test/b', { error: 'Timed out loading the page.', title: '', headings: [] })], { scripts: [{ ...script, bytes: 0, sha256: undefined, secrets: [], unread: 'no answer' }], missed: [{ step: 'fonts', why: 'Not read: x.' }] });
    const B = capture('https://a.test', [page('https://a.test/', { runtime }), page('https://a.test/b')], { scripts: [script], requests: [{ url: 'https://ads.test/x.js', method: 'GET', type: 'Script', status: 200, pageUrl: '', otherFrame: true }] });
    const r = compareCaptures(A, B);
    expect(r.pages).toMatchObject({ same: ['/'], changed: [], notCompared: ['/b'] }); expect(r.scripts).toEqual({ added: [], removed: [], contentChanged: [], sourceMaps: [], newSecrets: [], notCompared: ['a.test/app.js'] });
    expect(r.requests.added).toEqual([]); // an advert's own
    expect(r.summary[0]).toBe('Pages: 1 the same, 0 changed, 0 only in A, 0 only in B. 1 not compared, because one of the scans could not read them: /b.');
    expect(r.summary[2]).toBe('Scripts: 0 new, 0 gone, 0 changed. 1 not compared, because one of the scans could not read them.');
    expect(r.summary.at(-1)).toBe('Scan A could not measure everything, so what seems new or gone there may not be: page /, while it ran: The page did not answer within 10 s. | the whole scan, fonts: Not read: x.');
  });
  it('does not take what Clean room leaves out for a difference', () => {
    const inside = { scripts: [{ url: 'https://a.test/app.js', bytes: 9, sha256: 'aaa', secrets: [{ label: 'AWS key', severity: 'high' as const, match: 'AKIA…', index: 1 }] }], fonts: [{ family: 'Inter', weight: '400', style: 'normal', url: 'x', file: 'y' }] };
    const r = compareCaptures(capture('https://a.test', [page('https://a.test/', { inlineScripts: undefined, inlineScriptBytes: undefined })], { clean: true }), capture('https://a.test', [page('https://a.test/', { inlineScripts: 3 })], inside));
    expect(r.pages.same).toEqual(['/']); expect(r.scripts.added).toEqual([]); expect(r.scripts.newSecrets).toEqual([]); expect(r.fonts).toEqual({ added: [], removed: [] });
    expect(r.summary[2]).toMatch(/not compared: one of the two scans was made in Clean room/);
  });
  it('compares a test copy with the live site as the same site', () => {
    const A = capture('http://127.0.0.1:8765', [page('http://127.0.0.1:8765/')], { requests: [{ url: 'http://127.0.0.1:8765/app.js', method: 'GET', type: 'Script', status: 200, pageUrl: '' }] });
    const B = capture('https://shop.example', [page('https://shop.example/')], { requests: [{ url: 'https://shop.example/app.js', method: 'GET', type: 'Script', status: 200, pageUrl: '' }] });
    const r = compareCaptures(A, B);
    expect(r.pages.same).toEqual(['/']); expect([r.requests.added, r.requests.removed]).toEqual([[], []]);
    expect(r.summary[0]).toMatch(/shop\.example compared as if it were 127\.0\.0\.1:8765/);
  });
});
