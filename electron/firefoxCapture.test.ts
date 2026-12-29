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
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ nativeImage: {} }));
vi.mock('puppeteer-core', () => ({ default: {} }));
import { askedInOtherSite, firefoxConnectError, guessType, harFrom, originOfDocument } from './firefoxCapture';
import { THEIRS } from '../src/core/website';

describe('Firefox capture', () => {
  it('works out request kinds the way Chrome captures write them', () => {
    expect(guessType('https://a.test/', true)).toBe('Document');
    expect(guessType('https://a.test/app.js', false)).toBe('Script');
    expect(guessType('https://a.test/x', false, 'text/javascript')).toBe('Script');
    expect(guessType('https://a.test/s.css', false)).toBe('Stylesheet');
    expect(guessType('https://a.test/f.woff2', false)).toBe('Font');
    expect(guessType('https://a.test/p.png', false, 'image/png')).toBe('Image');
    expect(guessType('https://a.test/api/me', false, 'application/json')).toBe('Fetch');
    expect(guessType('https://a.test/stream', false, 'text/event-stream')).toBe('EventSource');
  });

  it('tells what a frame of another site asked for, before Firefox names what is in the frame', () => {
    type F = { url(): string; parentFrame(): F | null }; const frame = (parentFrame: F | null, url = 'about:blank'): F => ({ url: () => url, parentFrame: () => parentFrame });
    const whose = askedInOtherSite<F>(), theirs = (r: Parameters<typeof whose>[0]) => whose(r).theirs, req = (f: F | null, url: string, doc = false, ...chain: object[]) => ({ url: () => url, isNavigationRequest: () => doc, frame: () => f, redirectChain: () => chain });
    const main = frame(null), help = frame(main), advert = frame(main), inside = frame(advert), written = frame(main, 'about:srcdoc'), made = frame(main);
    expect(theirs(req(main, 'http://shop.test/', true))).toBe(false); expect(theirs(req(main, 'http://cdn.other.test/lib.js'))).toBe(false); expect(theirs(req(written, 'http://shop.test/w.js'))).toBe(false);
    expect(theirs(req(help, 'http://help.shop.test/', true))).toBe(false); expect(theirs(req(help, 'http://help.shop.test/h.js'))).toBe(false);
    // The page asked for the advert, which was sent on to another address. What is loaded in it, and in the site's own page within it, is the advert's.
    const first = req(advert, 'http://ads.test/go', true); expect(theirs(first)).toBe(false); expect(theirs(req(advert, 'http://ads.test/advert', true, first))).toBe(false);
    expect(theirs(req(advert, 'http://shop.test/lib.js'))).toBe(true); expect(theirs(req(inside, 'http://shop.test/', true))).toBe(true); expect(theirs(req(inside, 'http://shop.test/lib.js'))).toBe(true); expect(theirs(req(advert, 'http://ads.test/next', true))).toBe(true);
    theirs(req(made, 'data:text/html,x', true)); expect(theirs(req(made, 'http://shop.test/lib.js'))).toBe(true); expect(theirs(req(null, 'http://shop.test/lib.js'))).toBe(true); // nobody knows whose
  });

  it('names the frame that asked and what was in it, so that the frame itself can be asked for its origin once', async () => {
    type F = { name: string; url(): string; parentFrame(): F | null }; const frame = (name: string, parent: F | null): F => ({ name, url: () => 'about:blank', parentFrame: () => parent });
    const whose = askedInOtherSite<F>(), req = (f: F | null, url: string, doc = false) => ({ url: () => url, isNavigationRequest: () => doc, frame: () => f, redirectChain: () => [] }), main = frame('main', null), part = frame('part', main), inner = frame('inner', part);
    const asked: string[] = [], originOf = originOfDocument<F>(async (f) => { asked.push(f.name); if (f === inner) throw new Error('gone'); return f === part ? 'null' : 'http://shop.test'; }), of = (w: ReturnType<typeof whose>) => originOf(w.asker!, w.document);
    whose(req(main, 'http://shop.test/', true)); const put = whose(req(part, 'http://shop.test/part.html', true)); expect(put.asker?.name).toBe('main'); // the page put the frame there
    const one = whose(req(part, 'http://shop.test/a.js')), two = whose(req(part, 'http://shop.test/b.js')); expect([one.theirs, one.asker?.name, two.document === one.document]).toEqual([false, 'part', true]);
    expect([await of(one), await of(two), await of(put)]).toEqual(['null', 'null', 'http://shop.test']); expect(asked).toEqual(['part', 'main']);
    whose(req(part, 'http://shop.test/next.html', true)); const three = whose(req(part, 'http://shop.test/a.js')); expect(three.document).not.toBe(one.document); await of(three); expect(asked).toEqual(['part', 'main', 'part']); // something else is in it now
    whose(req(part, 'http://ads.test/', true), true); expect(whose(req(part, 'http://shop.test/c.js')).theirs).toBe(false); // that visit was held back
    expect(await of(whose(req(inner, 'http://shop.test/c.js')))).toBeUndefined(); expect(whose(req(null, 'http://shop.test/c.js'))).toMatchObject({ theirs: true, asker: null });
  });

  it('only notes in network.har what is not certainly the site\'s own, and keeps the site\'s request of the same address', async () => {
    const of = (more: object) => ({ r: { url: 'https://ads.test/ad.js?q=1', method: 'POST', type: 'Script', pageUrl: 'https://a.test/', status: 200, mimeType: 'text/javascript', ...more }, wall: 1, started: 0, done: 5, post: Promise.resolve('SECRET1'), body: Promise.resolve(Buffer.from('SECRET2')),
      res: { status: 200, statusText: 'OK', headers: { 'set-cookie': 'SECRET3', location: 'https://ads.test/SECRET4' }, remote: '10.0.0.1' }, req: { headers: () => ({ cookie: 'SECRET5', 'content-length': '7' }) } });
    for (const theirs of [of({ otherFrame: true }), of({ otherFrame: 'unknown' }), { ...of({}), own: Promise.resolve(false) }]) {
      const h = await harFrom([theirs], 't'), e = h.har.log.entries[0]; expect([h.bodies, h.theirs]).toEqual([0, 1]); expect(JSON.stringify(h.har)).not.toMatch(/SECRET|10\.0\.0\.1/);
      expect([e.request.headers, e.request.bodySize, e.response.headers, e.response.status, e.response.content]).toEqual([[], 7, [], 200, { size: 0, mimeType: 'text/javascript', comment: THEIRS }]);
    }
    const both = await harFrom([of({ otherFrame: true }), { ...of({}), own: Promise.resolve(true) }], 't'); expect(both.bodies).toBe(1); expect(JSON.stringify(both.har)).toContain('SECRET1');
  });

  it('keeps of another site\'s frame page only what was sent to ask for it', async () => {
    const rec = { r: { url: 'http://other.test/f.html', method: 'POST', type: 'Document', pageUrl: 'https://a.test/', status: 200, mimeType: 'text/html' }, wall: 1, started: 0, done: 5, asked: true, own: Promise.resolve(true), post: Promise.resolve('SENT'), body: Promise.resolve(Buffer.from('SECRET1')),
      res: { status: 200, statusText: 'OK', headers: { 'set-cookie': 'SECRET2' }, remote: '10.0.0.1' }, req: { headers: () => ({ accept: 'text/html', cookie: 'SECRET3' }) } };
    const h = await harFrom([rec], 't'), e = h.har.log.entries[0]; expect([h.bodies, h.theirs]).toEqual([0, 1]); expect(JSON.stringify(h.har)).not.toMatch(/SECRET|10\.0\.0\.1/);
    expect([e.request.headers.length, (e.request as { postData?: { text: string } }).postData?.text, e.response.headers, e.response.content.comment]).toEqual([1, 'SENT', [], THEIRS]);
  });

  it('blanks sign-in headers in network.har when scanning signed in', async () => {
    const rec = {
      r: { url: 'https://a.test/api/me', method: 'POST', type: 'Fetch', pageUrl: 'https://a.test/', mimeType: 'application/json' },
      wall: 1, started: 0, done: 5, post: Promise.resolve('{"q":1}'),
      res: { status: 200, statusText: 'OK', headers: { 'set-cookie': 'sid=SECRET1', 'content-type': 'application/json' } },
      body: Promise.resolve(Buffer.from('{"name":"x"}')),
      req: { headers: () => ({ cookie: 'sid=SECRET2', authorization: 'Bearer SECRET3', accept: '*/*' }) },
    };
    const blanked = JSON.stringify((await harFrom([rec], 't', true)).har);
    expect(blanked).not.toMatch(/SECRET/);
    expect(blanked).toContain('"accept"');
    const kept = await harFrom([rec], 't', false);
    expect(JSON.stringify(kept.har)).toContain('SECRET2');
    expect(kept.bodies).toBe(1);
  });
});

describe('why "Use my Firefox" failed', () => {
  it('says when another program already controls Firefox', () => {
    const e = firefoxConnectError(new Error('Protocol error (session.new): session not created Maximum number of active sessions'));
    expect(e.problem).toBe('busy'); expect(e.message).toMatch(/already controlling Firefox/); expect(e.message).not.toMatch(/control switch/);
  });
  it('says when the control switch is missing, also for a connection event that is not an Error', () => {
    for (const err of [new Error('connect ECONNREFUSED 127.0.0.1:9222'), { type: 'error', message: 'connect ECONNREFUSED 127.0.0.1:9222' }]) {
      const e = firefoxConnectError(err); expect(e.problem).toBe('no-switch'); expect(e.message).toMatch(/control switch/); expect(e.message).toMatch(/9222/);
    }
  });
  it('shows any other reason as it is, and does not tell the person to restart Firefox', () => {
    const e = firefoxConnectError(new TypeError('d.mask is not a function'));
    expect(e.problem).toBe('other'); expect(e.message).toContain('d.mask is not a function'); expect(e.message).not.toMatch(/close Firefox/);
  });
});

describe('the packaged app', () => {
  it('is built so that ws uses its own code instead of helper packages that are not there', () => {
    const config = readFileSync(new URL('../vite.electron.config.ts', import.meta.url), 'utf8');
    expect(config).toContain(`'process.env.WS_NO_BUFFER_UTIL': '"1"'`); expect(config).toContain(`'process.env.WS_NO_UTF_8_VALIDATE': '"1"'`);
  });
});
