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
import { checkWithCapture, checkWithGraph, claimCheck, ledgerCoverage, ledgerFromCapture, ledgerFromGraph, type Ledger } from './ledger';
import type { JsGraph } from './jsapp';
import type { WebsiteCapture } from './website';

const page = (url: string, o: Partial<WebsiteCapture['pages'][number]> = {}) => ({ url, requestedUrl: url, depth: 0, title: 'Shop', headings: [], navLinks: [{ text: 'Cart', href: 'https://shop.example/cart' }], links: [], forms: [{ action: 'https://shop.example/search', method: 'get', inputs: [{ type: 'text', name: 'q' }] }], buttons: ['Buy'], images: 0, imagesWithoutAlt: 0, text: '', colours: {}, fonts: {}, inlineScripts: 0, inlineScriptBytes: 0, headers: {}, screenshots: [], runtime: { listeners: [], tools: [{ name: 'open_cart', inputs: ['highlight'], required: [], readOnly: true, how: 'js' }], toolsFrom: '', notes: [] }, ...o });
const cap = (pages: ReturnType<typeof page>[], reqs: { url: string; type: string; method?: string }[] = [], at = '2026-12-07T10:00:00Z'): WebsiteCapture => ({ startUrl: 'https://shop.example/', startedAt: at, finishedAt: at, options: { maxPages: 5, maxDepth: 1 }, pages, requests: reqs.map((r) => ({ method: r.method ?? 'GET', type: r.type, url: r.url, pageUrl: 'https://shop.example/' })), scripts: [], cookies: [], folder: '/x', notVisited: [], fonts: [{ family: 'Inter', weight: '400', style: 'normal', url: '', file: '' }] });
const original = cap([page('https://shop.example/'), page('https://shop.example/about', { title: 'About', buttons: [], forms: [], runtime: undefined })], [{ url: 'https://shop.example/api/orders/42', type: 'Fetch' }, { url: 'https://shop.example/api/orders/43', type: 'Fetch' }, { url: 'https://ads.example/pixel', type: 'Fetch' }, { url: 'https://shop.example/app.js', type: 'Script' }]);
const ledger = (): Ledger => ({ kind: 'filelens-ledger', version: 1, name: 't', created: '', source: { kind: 'website capture', ref: '/orig/capture.json', label: 'orig' }, expectations: ledgerFromCapture(original), checks: [] });

describe('rebuild ledger', () => {
  it('lists what a rebuild of a site must match', () => {
    const e = ledgerFromCapture(original);
    expect(e.map((x) => `${x.layer}: ${x.what}`)).toEqual(['page: / "Shop"', 'form: form GET /search with q', 'button: button "Buy"', 'menu link: "Cart" → /cart', 'ai agent tool: open_cart(highlight)', 'page: /about "About"', 'api call: GET /api/orders/{n}', 'font: Inter 400 normal']);
    expect(e.every((x) => x.status === 'open' && x.needs)).toBe(true);
  });
  it('ticks off what a capture of the rebuild proves, fails the rest, and the latest check counts', () => {
    const l = ledger();
    const rebuilt = cap([page('http://localhost:3000/', { buttons: ['Buy', 'Extra'] })], [{ url: 'http://localhost:3000/api/orders/7', type: 'XHR' }]);
    rebuilt.startUrl = 'http://localhost:3000/';
    expect(checkWithCapture(l, rebuilt, { path: '/rebuild/capture.json', sha256: 'aa' })).toEqual({ proven: 7, failed: 1 });
    expect(l.expectations.find((x) => x.layer === 'page' && x.where === '/about')).toMatchObject({ status: 'failed' });
    expect(ledgerCoverage(l)).toMatchObject({ inScope: 8, proven: 7, percent: 87.5 });
    const worse = cap([page('http://localhost:3000/', { buttons: [] })]); worse.startUrl = 'http://localhost:3000/';
    checkWithCapture(l, worse, { path: '/rebuild2/capture.json', sha256: 'bb' });
    expect(l.expectations.find((x) => x.layer === 'button')).toMatchObject({ status: 'failed' });
  });
  it('asks a rebuild only for what the site itself does, not for what adverts in its frames do', () => {
    const c = cap([page('https://shop.example/')], [{ url: 'https://shop.example/api/count', type: 'Fetch' }]); c.requests = c.requests.map((r) => ({ ...r, otherFrame: true }));
    expect(ledgerFromCapture(c).some((e) => e.layer === 'api call')).toBe(false);
  });
  it('leaves an item as it was when the capture of the rebuild could not measure it', () => {
    const l = ledger(), rebuilt = cap([page('http://localhost:3000/', { runtime: undefined, missed: [{ step: 'while it ran', why: 'timed out' }] })]); rebuilt.startUrl = 'http://localhost:3000/'; rebuilt.fonts = []; rebuilt.missed = [{ step: 'fonts', why: 'timed out' }];
    expect(checkWithCapture(l, rebuilt, { path: '/rebuild/capture.json' })).toMatchObject({ unknown: 2 }); const of = (layer: string) => l.expectations.find((e) => e.layer === layer);
    for (const layer of ['ai agent tool', 'font']) expect(of(layer)).toMatchObject({ status: 'open', note: expect.stringMatching(/^Not measured in the capture/) });
    expect(l.checks[0]).toMatchObject({ unknown: 2 });
    // measured and not there: that is missing
    const seen = cap([page('http://localhost:3000/', { runtime: { listeners: [], tools: [], toolsFrom: 'File Lens recorder', notes: [] } })]); seen.startUrl = 'http://localhost:3000/'; seen.fonts = [];
    checkWithCapture(l, seen, { path: '/rebuild2/capture.json' }); for (const layer of ['ai agent tool', 'font']) expect(of(layer)).toMatchObject({ status: 'failed' });
  });
  it('builds from code and checks rebuilt code', () => {
    const g = { endpoints: [{ url: '${base}/api/items/${id}', via: 'fetch', file: 'a.js', line: 3 }], routes: ['/cart'], env: ['API_URL'], webmcp: [] } as unknown as JsGraph;
    const l: Ledger = { kind: 'filelens-ledger', version: 1, name: 'c', created: '', source: { kind: 'javascript app', ref: '/a', label: 'a' }, expectations: ledgerFromGraph(g), checks: [] };
    expect(checkWithGraph(l, { ...g, env: [] } as unknown as JsGraph, { path: '/b', sha256: 'x' })).toEqual({ proven: 2, failed: 1 });
  });
  it('claim check: done only with every item proven and every proof intact', () => {
    const l = ledger(); const rebuilt = cap([page('http://localhost:3000/'), page('http://localhost:3000/about', { title: 'About', buttons: [], forms: [], runtime: undefined })], [{ url: 'http://localhost:3000/api/orders/1', type: 'Fetch' }]); rebuilt.startUrl = 'http://localhost:3000/';
    checkWithCapture(l, rebuilt, { path: '/rebuild/capture.json', sha256: 'aa' });
    expect(claimCheck(l, () => 'aa')).toMatchObject({ done: true, coverage: 100 });
    expect(claimCheck(l, () => 'changed').problems[0].problem).toMatch(/changed since it was recorded/);
    expect(claimCheck(l, () => undefined).problems[0].problem).toMatch(/proof is gone/);
    l.expectations[0].proof = [{ kind: 'note', ref: '', detail: 'trust me', at: '' }];
    const r = claimCheck(l, () => 'aa'); expect(r.done).toBe(false); expect(r.problems).toHaveLength(1); expect(r.problems[0].problem).toMatch(/note only/);
    l.expectations[0].status = 'out of scope'; expect(claimCheck(l, () => 'aa').done).toBe(true);
  });
});
