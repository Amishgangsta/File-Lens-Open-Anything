import { describe, expect, it } from 'vitest';
import { analyzeWebsite, crawlableLink, siteOf, sourceMapComment, summariseHosts, trackerFor, scanScriptSecrets, type WebsiteCapture } from './website';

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
    expect(f[0].severity).toBe('high');
    const hosts = summariseHosts(c);
    expect(hosts[0]).toMatchObject({ host: 'shop.example.co.uk', firstParty: true });
    expect(hosts.find((h) => h.host === 'www.googletagmanager.com')?.tracker).toBe('Google Tag Manager');
  });
  it('flags a site without HTTPS', () => {
    const c = capture({ startUrl: 'http://plain.example/', pages: [page('http://plain.example/')] });
    expect(analyzeWebsite(c)[0]).toMatchObject({ id: 'no-https', severity: 'high' });
  });
});
