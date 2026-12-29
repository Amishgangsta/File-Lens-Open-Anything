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
import { analyzeWebsite, crawlableLink, gaps, siteOf, stepsInto, undelivered, type MissedStep, sourceMapComment, summariseHosts, trackerFor, scanScriptSecrets, type WebsiteCapture } from './website';

const page = (url: string, extra: Partial<WebsiteCapture['pages'][number]> = {}) => ({
  url, requestedUrl: url, depth: 0, status: 200, title: 't', headings: [], navLinks: [], links: [], forms: [], buttons: [], images: 0, imagesWithoutAlt: 0,
  text: '', colours: {}, fonts: {}, inlineScripts: 0, inlineScriptBytes: 0, headers: {}, screenshots: [], ...extra,
});

function capture(over: Partial<WebsiteCapture> = {}): WebsiteCapture {
  return { startUrl: 'https://shop.example.co.uk/', startedAt: '', finishedAt: '', options: { maxPages: 5, maxDepth: 1 }, pages: [page('https://shop.example.co.uk/')], requests: [], scripts: [], cookies: [], folder: '/tmp/x', notVisited: [], ...over };
}

describe('website helpers', () => {
  it('groups hosts into sites, including two-part country domains', () => {
    expect(siteOf('www.shop.example.co.uk')).toBe('example.co.uk');
    expect(siteOf('cdn.example.com')).toBe('example.com');
    expect(siteOf('127.0.0.1')).toBe('127.0.0.1');
    // A country's own endings, and providers who give names to their customers: each of these is somebody else's site.
    for (const [host, site] of [['www.city.kawasaki.jp', 'city.kawasaki.jp'], ['a.shop.com.br', 'shop.com.br'], ['a.me.uk', 'a.me.uk'], ['one.github.io', 'one.github.io'], ['deep.one.github.io', 'one.github.io'], ['two.github.io', 'two.github.io'], ['x.pages.dev', 'x.pages.dev'], ['Shop.Example.COM.', 'example.com'], ['localhost', 'localhost'], ['nas', 'nas'], ['[::1]', '[::1]'], ['github.io', 'github.io']]) expect(siteOf(host), host).toBe(site);
  });
  it('only crawls same-host pages and skips files and sign-out links', () => {
    const base = 'https://a.com/x';
    expect(crawlableLink('/about#team', base, 'a.com')).toBe('https://a.com/about');
    expect(crawlableLink('#/rooms', base, 'a.com')).toBe('https://a.com/x#/rooms');
    expect(crawlableLink('/app#!/me', base, 'a.com')).toBe('https://a.com/app#!/me');
    expect(crawlableLink('https://b.com/', base, 'a.com')).toBeNull();
    expect(crawlableLink('/report.pdf', base, 'a.com')).toBeNull();
    expect(crawlableLink('/logout', base, 'a.com')).toBeNull();
    expect(crawlableLink('mailto:x@a.com', base, 'a.com')).toBeNull();
  });
  it('recognises trackers and finds source-map comments', () => {
    expect(trackerFor('www.googletagmanager.com')?.name).toBe('Google Tag Manager');
    expect(trackerFor('static.hotjar.com')?.category).toBe('session replay');
    expect(trackerFor('example.com')).toBeUndefined();
    expect(sourceMapComment('var a=1;\n//# sourceMappingURL=app.js.map\n')).toBe('app.js.map');
    expect(sourceMapComment('var a=1;')).toBeUndefined();
  });
  it('finds keys in scripts but not empty password fields', () => {
    expect(scanScriptSecrets('const k="AIzaSyA1234567890abcdefghijklmnopqrstuvw";').map((s) => s.label)).toEqual(['Firebase API key']);
    expect(scanScriptSecrets('password: ""')).toEqual([]);
    // jQuery 1.8.2, as served by ajax.googleapis.com, seen on python.org: code, not a credential
    expect(scanScriptSecrets('password:bd("password"),image:bd("image"),submit:be("submit")')).toEqual([]);
    expect(scanScriptSecrets('input.type="password";var secret = "hiddenField";')).toEqual([]);
    expect(scanScriptSecrets('const api_key = "9f8e7d6c5b4a3210ffee";').map((x) => x.label)).toEqual(['Possible hardcoded credential']);
  });
});

describe('analyzeWebsite', () => {
  it('reports HTTPS, mixed content, secrets, source maps, forms, headers, cookies and trackers', () => {
    const c = capture({
      pages: [page('https://shop.example.co.uk/', {
        headers: { server: 'nginx/1.18.0', 'x-frame-options': 'DENY' },
        forms: [{ action: 'http://shop.example.co.uk/login', method: 'post', inputs: [{ type: 'email', name: 'e' }, { type: 'password', name: 'p' }] }],
      })],
      requests: [
        { url: 'https://shop.example.co.uk/app.js', method: 'GET', type: 'Script', status: 200, pageUrl: 'https://shop.example.co.uk/' },
        { url: 'http://cdn.other.com/lib.js', method: 'GET', type: 'Script', status: 200, pageUrl: 'https://shop.example.co.uk/' },
        { url: 'https://www.googletagmanager.com/gtm.js', method: 'GET', type: 'Script', status: 200, pageUrl: 'https://shop.example.co.uk/' },
        { url: 'https://player.example.org/play.js', method: 'GET', type: 'Script', status: 200, pageUrl: 'https://shop.example.co.uk/', otherFrame: true },
      ],
      scripts: [{ url: 'https://shop.example.co.uk/app.js', bytes: 100, sourceMapUrl: 'https://shop.example.co.uk/app.js.map', sourceMap: { status: 200, sources: 40, hasSourcesContent: true }, secrets: [{ label: 'Firebase API key', severity: 'high', match: 'AIzaSy…', index: 5 }] }],
      cookies: [
        { name: 'session_id', domain: 'shop.example.co.uk', path: '/', secure: false, httpOnly: false, sameSite: 'lax', session: true },
        { name: '_fbp', domain: '.facebook.com', path: '/', secure: true, httpOnly: false, sameSite: 'no_restriction', session: false },
      ],
    });
    const f = analyzeWebsite(c);
    const ids = f.map((x) => x.id);
    expect(ids).not.toContain('no-https');
    expect(f.find((x) => x.id === 'mixed-content')).toMatchObject({ severity: 'high' });
    expect(f.find((x) => x.title.includes('Firebase'))).toMatchObject({ severity: 'high' });
    expect(f.find((x) => x.id === 'source-maps')).toMatchObject({ severity: 'medium' });
    expect(f.find((x) => x.title === 'Password form sends over plain HTTP')).toMatchObject({ severity: 'high' });
    expect(f.find((x) => x.id === 'security-headers')?.detail).toContain('content-security-policy');
    expect(f.find((x) => x.id === 'version-disclosure')?.locations).toEqual(['server: nginx/1.18.0']);
    expect(f.find((x) => x.id === 'cookies-not-secure')?.locations).toEqual(['session_id (shop.example.co.uk)']);
    expect(f.find((x) => x.id === 'cookies-not-httponly')?.locations).toEqual(['session_id (shop.example.co.uk)']);
    expect(f.find((x) => x.id === 'third-party-cookies')?.locations).toEqual(['_fbp (.facebook.com)']);
    expect(f.find((x) => x.id === 'trackers')?.locations[0]).toContain('Google Tag Manager');
    // "full access to the page" isn't true of what runs in a frame of another site
    expect(f.find((x) => x.id === 'third-party-scripts')?.locations).toEqual(['cdn.other.com', 'www.googletagmanager.com']);
    expect(f[0].severity).toBe('high');
    const hosts = summariseHosts(c);
    expect(hosts[0]).toMatchObject({ host: 'shop.example.co.uk', firstParty: true });
    expect(hosts.find((h) => h.host === 'www.googletagmanager.com')?.tracker).toBe('Google Tag Manager');
  });
  it('never takes what could not be read for nothing found', () => {
    const c = capture({ scripts: [{ url: 'https://shop.example.co.uk/app.js', bytes: 0, secrets: [], unread: 'no answer within 20 s' }] }), f = analyzeWebsite(c);
    expect(f.find((x) => x.id === 'scripts-unread')).toMatchObject({ severity: 'info', locations: ['https://shop.example.co.uk/app.js: no answer within 20 s'] });
    // without the page's headers nobody knows which are missing
    expect(f.map((x) => x.id)).toContain('headers-unread'); expect(f.map((x) => x.id)).not.toContain('security-headers');
    expect(analyzeWebsite(capture({ pages: [page('https://shop.example.co.uk/', { headers: { server: 'x' } })] })).map((x) => x.id)).toEqual(['security-headers']);
  });
  it('writes down what a step did not give, and why, and goes on', async () => {
    const missed: MissedStep[] = [], page1 = stepsInto(missed, 'phone'), all = stepsInto(missed);
    expect(await page1('layout', async () => { throw new Error('The page did not answer within 15 s.'); })).toBeUndefined();
    expect(await page1('text lines', () => 3)).toBe(3); expect(await all('fonts', () => { throw 'no'; })).toBeUndefined();
    expect(missed).toEqual([{ step: 'layout', view: 'phone', why: 'The page did not answer within 15 s.' }, { step: 'fonts', why: 'no' }]);
    const at = 'https://shop.example.co.uk/a?b=1';
    expect(gaps({ pages: [page(at, { missed: [missed[0]], tabletError: 'timed out' }), page(at, { error: 'refused', missed })], missed: [missed[1]] }))
      .toEqual(['page /a?b=1, layout (phone): The page did not answer within 15 s.', 'page /a?b=1, tablet picture: timed out', 'the whole scan, fonts: no']);
  });
  it('knows what was asked for and never came', () => {
    const row = (url: string, more: object) => ({ url, method: 'GET', type: 'Font', pageUrl: '', ...more }), all = [row('a', { status: 404 }), row('b', { failed: 'net::ERR' }), row('c', { status: 503 }), row('c', { status: 200 }), row('d', {})];
    expect(['a', 'b', 'c', 'd', 'e'].map((u) => undelivered(u, all))).toEqual([true, true, false, false, false]);
  });
  it('flags a site without HTTPS', () => {
    const c = capture({ startUrl: 'http://plain.example/', pages: [page('http://plain.example/')] });
    expect(analyzeWebsite(c)[0]).toMatchObject({ id: 'no-https', severity: 'high' });
  });
});
