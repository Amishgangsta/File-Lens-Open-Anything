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
import { appReportMarkdown, buildAppReport, harRequests, readCss, readHtml, readRecorder, requestType, stepsFromTrace, type AppInput } from './appReport';

const T0 = Date.parse('2026-12-18T10:00:00Z');
const har = JSON.stringify({ log: { version: '1.2', pages: [{ id: 'p1', title: 'https://shop.test/', startedDateTime: new Date(T0).toISOString() }], entries: [
  { pageref: 'p1', startedDateTime: new Date(T0).toISOString(), request: { method: 'GET', url: 'https://shop.test/' }, response: { status: 200, content: { mimeType: 'text/html', text: '<html>…</html>' } }, _resourceType: 'document' },
  { pageref: 'p1', startedDateTime: new Date(T0 + 200).toISOString(), request: { method: 'GET', url: 'https://shop.test/site.css' }, response: { status: 200, content: { mimeType: 'text/css' } } },
  { pageref: 'p1', startedDateTime: new Date(T0 + 300).toISOString(), request: { method: 'GET', url: 'https://cdn.ads.test/pixel.gif' }, response: { status: 200, content: { mimeType: 'image/gif' } } },
  { startedDateTime: new Date(T0 + 5000).toISOString(), request: { method: 'POST', url: 'https://shop.test/api/cart/12345' }, response: { status: 200, content: { mimeType: 'application/json', text: '{"ok":true}' } }, _resourceType: 'fetch' },
  { startedDateTime: new Date(T0 + 9000).toISOString(), request: { method: 'POST', url: 'https://shop.test/login' }, response: { status: 302, content: { mimeType: 'text/html' } } },
] } });
const html = `<html><head><title>Shop</title><link rel="stylesheet" href="/site.css"></head><body><h1>Welcome</h1>
<form action="/login" method="post"><input name="email"><input name="password" type="password"><button>Sign in</button></form>
<div class="card big"><button class="add">Add to cart</button></div><script src="/app.js"></script></body></html>`;
const css = `.card{color:#ff0000} .big{font-family:"Geist", sans-serif} .unused{margin:0} @media (max-width: 600px){.card{padding:0}} .x{background:url(/img/bg.png)}`;

function input(extra: Partial<AppInput> = {}): AppInput {
  const { requests } = harRequests(har, 'network.har');
  return { name: 'shop.test', requests, steps: [], shots: [], html: [{ name: 'index.html', url: 'https://shop.test/', facts: readHtml(html) }], css: [{ name: 'site.css', facts: readCss(css) }], ...extra };
}

describe('application report', () => {
  it('reads HTML and CSS facts', () => {
    const h = readHtml(html);
    expect(h.title).toBe('Shop'); expect(h.headings).toEqual(['Welcome']); expect(h.styles).toEqual(['/site.css']);
    expect(h.forms).toEqual([{ action: '/login', method: 'POST', fields: ['email', 'password'] }]);
    expect(h.buttons).toEqual(['Sign in', 'Add to cart']); expect(h.classes).toEqual(['card', 'big', 'add']);
    const c = readCss(css);
    expect(c.classes).toEqual(['card', 'big', 'unused', 'x']); expect(c.fonts).toEqual(['Geist']); expect(c.colours).toEqual(['#ff0000']);
    expect(c.media).toEqual(['(max-width: 600px)']); expect(c.assets).toEqual(['/img/bg.png']);
  });

  it('drops HAR bodies and labels request kinds', () => {
    const { requests } = harRequests(har, 'network.har');
    expect(requests).toHaveLength(5); expect(JSON.stringify(requests)).not.toContain('{"ok":true}');
    expect(requests.map(requestType)).toEqual(['page', 'style', 'image', 'api', 'api']);
  });

  it('ties a screen to its HTML, style sheet, requests, form and screenshot', () => {
    const r = buildAppReport(input({ shots: [{ name: 'home.png', url: 'https://shop.test/', source: 'files' }] }));
    expect(r.screens).toHaveLength(1);
    const s = r.screens[0];
    expect(s.title).toBe('Shop'); expect(s.css.map((c) => [c.name, c.matched])).toEqual([['site.css', true]]);
    expect(s.usedCssClasses).toBe(2); expect(s.unusedCssClasses).toBe(2);
    expect(s.formTargets[0].request).toBe('POST https://shop.test/login (302)');
    expect(s.shots.map((x) => x.name)).toEqual(['home.png']);
    expect(s.requests.total).toBe(5);
    expect(r.hosts.find((h) => h.host === 'cdn.ads.test')?.firstParty).toBe(false);
    expect(r.api.map((a) => a.key)).toEqual(['POST shop.test/api/cart/:id', 'POST shop.test/login']);
  });

  it('ties timed steps to the requests they set off', () => {
    const trace = stepsFromTrace([
      { title: 'page.goto', params: JSON.stringify({ url: 'https://shop.test/' }), start: T0 - 10, end: T0 + 400 },
      { title: 'locator.click', params: JSON.stringify({ selector: 'text=Add to cart' }), start: T0 + 4900, end: T0 + 5100 },
      { title: 'locator.fill', params: JSON.stringify({ selector: '#email', value: 'a@b.c' }), start: T0 + 8000, end: T0 + 8100 },
    ]);
    const r = buildAppReport(input({ steps: trace }));
    expect(r.timeline.map((x) => x.requests.length)).toEqual([3, 1, 1]);
    expect(r.api.find((a) => a.key === 'POST shop.test/api/cart/:id')?.steps).toEqual([2]);
    const md = appReportMarkdown(r);
    expect(md).toContain('2. Pressed text=Add to cart (on https://shop.test/)');
    expect(md).toContain('3. Typed into #email (5 characters)'); expect(md).not.toContain('a@b.c');
  });

  it('reads Chrome Recorder steps and says they have no times', () => {
    const rec = JSON.stringify({ title: 'buy', steps: [
      { type: 'setViewport', width: 1000, height: 800 }, { type: 'navigate', url: 'https://shop.test/', assertedEvents: [{ type: 'navigation', url: 'https://shop.test/', title: 'Shop' }] },
      { type: 'click', selectors: [['aria/Add to cart'], ['.add']] }, { type: 'change', value: 'me@x.y', selectors: [['#email']] }, { type: 'keyDown', key: 'Enter' }, { type: 'keyUp', key: 'Enter' },
    ] });
    const steps = readRecorder(rec);
    expect(steps.map((s) => `${s.kind}:${s.target}`)).toEqual(['navigate:https://shop.test/', 'click:Add to cart', 'type:#email', 'key:Enter']);
    const r = buildAppReport(input({ steps }));
    expect(r.timeline[0].requests.map((q) => q.url)).toEqual(['https://shop.test/']);
    expect(r.notes.join(' ')).toContain('no times');
  });
});
