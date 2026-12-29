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
import { insideOtherSite, ON_ITS_WAY, requestList, whoseRequest, type Ended, type Frame, type Whose } from './requestList';

const S = 'http://127.0.0.1:8080', P = `${S}/`, OURS: Whose = { otherFrame: false, told: true, top: true };
/** In a frame of another site: a process of its own, of which the browser's events tell nothing. */
const THEIRS: Whose = { otherFrame: true, told: false };
/**
 * A page as the browser and the session told about it (Electron 42, written down on 2026-12-28 next to the server's own list): the browser never says when
 * /a.css, /a.js and /i.png began. With an answer after 40 ms it tells about them by their answer, with one at once only about the script.
 */
const SERVER = ['/', '/a.css', '/a.js', '/i.png', '/late.css', '/d.json'], KIND: Record<string, [string, string, string]> = { '/': ['Document', 'mainFrame', 'text/html'], '/a.css': ['Stylesheet', 'stylesheet', 'text/css'], '/late.css': ['Stylesheet', 'stylesheet', 'text/css'], '/a.js': ['Script', 'script', 'text/javascript'], '/i.png': ['Image', 'image', 'image/png'], '/d.json': ['Fetch', 'xhr', 'application/json'] };
const EARLY = ['/a.css', '/a.js', '/i.png'];
function page(told: (path: string) => boolean = () => true) {
  let time = 1000, n = 0, at = P, opened = 0, top = 'page 0'; const l = requestList(() => at, () => time), later = (ms: number) => { time += ms; };
  /** The browser's number of the document that is open. */ const doc = () => `doc ${opened}`;
  const starts = (id: string, path: string, more: object = {}) => l.onMessage('Network.requestWillBeSent', { requestId: id, type: KIND[path]?.[0], loaderId: doc(), request: { url: S + path, method: 'GET' }, ...more });
  const answer = (id: string, path: string, more: object = {}) => l.onMessage('Network.responseReceived', { requestId: id, type: KIND[path]?.[0], loaderId: doc(), hasExtraInfo: true, response: { url: S + path, status: 200, mimeType: KIND[path]?.[2], headers: { 'Content-Type': KIND[path]?.[2], 'X-Of': path } }, ...more });
  const kind = (path: string) => ({ url: S + path, method: 'GET', resourceType: KIND[path]?.[1] ?? 'other' });
  const begins = (id: number, path: string, whose = OURS, more: Partial<Ended> = {}) => l.onBegun({ id, ...kind(path), ...more }, { page: top, ...whose });
  const ends = (id: number, path: string, whose = OURS, more: Partial<Ended> = {}, failed?: string) => l.onEnded({ id, ...kind(path), statusCode: 200, responseHeaders: { 'Content-Type': [`${KIND[path]?.[2] ?? 'text/plain'}; charset=utf-8`], 'Content-Length': ['12'] }, ...more }, { page: top, ...whose }, failed);
  /** Seen by the session from its beginning to its end, which take 4 ms. */
  const session = (path: string, whose = OURS, more: Partial<Ended> = {}, failed?: string) => { const id = ++n; begins(id, path, whose, more); time += 4; ends(id, path, whose, more, failed); };
  /** Opens a page: its document is asked for by the page that is still there, and from then on both the browser and the session have a new name for it. */
  const visit = (path = '/') => { at = S + path; const id = ++n; opened++; starts(doc(), path, { type: 'Document' }); begins(id, path, OURS, { resourceType: 'mainFrame' }); top = `page ${opened}`; time += 4; ends(id, path, OURS, { resourceType: 'mainFrame' }); answer(doc(), path, { type: 'Document' }); };
  const load = () => { for (const path of SERVER) { if (path === '/') { later(5); visit(); later(1); l.onMessage('Network.loadingFinished', { requestId: doc(), encodedDataLength: 180 }); continue; } const id = `r${++n}`; later(5); if (!EARLY.includes(path)) starts(id, path); session(path); later(1); if (!EARLY.includes(path) || told(path)) { answer(id, path); l.onMessage('Network.loadingFinished', { requestId: id, encodedDataLength: 180 }); } } };
  return { l, load, later, starts, answer, begins, ends, session, visit, doc, /** Only File Lens knows that it opens another page. */ move: (path: string) => { at = S + path; }, rows: () => l.list.map((r) => `${new URL(r.url).pathname} ${r.type}`) };
}
const right = SERVER.map((p) => `${p} ${KIND[p][0]}`);

describe('the requests of a page', () => {
  it('are all there, with their kind and in their order, from a server that answers at once and from one that does not', () => {
    for (const [name, told] of [['40 ms', () => true], ['at once', (p: string) => p === '/a.js']] as const) {
      const p = page(told); p.load(); p.later(1000); const more = p.l.fillIn();
      expect(p.rows(), name).toEqual(right); expect(more.map((r) => new URL(r.url).pathname), name).toEqual(name === '40 ms' ? [] : ['/a.css', '/i.png']);
      expect(p.l.list.find((r) => r.url === `${S}/a.css`), name).toMatchObject({ method: 'GET', status: 200, mimeType: 'text/css', pageUrl: P, bytes: name === '40 ms' ? 180 : 12 });
      expect(p.l.list.some((r) => r.otherFrame), name).toBe(false);
      expect(p.l.fillIn(), name).toEqual([]); expect(p.l.list, name).toHaveLength(6); // asked again, nothing is put in twice
    }
  });
  it('wait for an answer that is still on its way, and one that comes much later is not a second request', () => {
    const p = page(); p.session('/a.css'); expect(p.l.fillIn()).toEqual([]); p.answer('x', '/a.css'); p.later(1000); expect(p.l.fillIn()).toEqual([]);
    p.visit(); p.session('/i.png'); p.later(1000); expect(p.l.fillIn()).toHaveLength(1); p.answer('y', '/i.png'); p.l.onMessage('Network.loadingFinished', { requestId: 'y', encodedDataLength: 99 });
    expect(p.rows()).toEqual(['/a.css Stylesheet', '/ Document', '/i.png Image']); expect(p.l.list[2]).toMatchObject({ bytes: 99 }); expect(p.l.headersOf('y')).toMatchObject({ 'x-of': '/i.png' });
  });
  it('get their kind from the answer when it was unknown at the start', () => {
    const p = page(), ask = (id: string, type: string | undefined, answered: string | undefined, mimeType: string) => { p.l.onMessage('Network.requestWillBeSent', { requestId: id, type, request: { url: `${S}/${id}`, method: 'GET' } }); p.l.onMessage('Network.responseReceived', { requestId: id, type: answered, response: { url: `${S}/${id}`, status: 200, mimeType, headers: {} } }); return p.l.list.at(-1)!.type; };
    expect(ask('1', 'Other', 'Stylesheet', 'text/css')).toBe('Stylesheet'); expect(ask('2', undefined, undefined, 'text/css')).toBe('Stylesheet'); expect(ask('3', 'Other', 'Other', 'text/css')).toBe('Stylesheet');
    expect(ask('4', 'Fetch', 'Other', 'text/css')).toBe('Fetch'); expect(ask('5', 'Other', 'Other', 'text/plain')).toBe('Other');
  });
  it('say where a request went and what went wrong, and leave out what never left the browser', () => {
    const p = page(); p.session('/old.png', OURS, { statusCode: 301, resourceType: 'image' }); p.session('/gone.woff2', OURS, { statusCode: 0, resourceType: 'font', responseHeaders: undefined }, 'net::ERR_CONNECTION_REFUSED');
    p.l.onEnded({ id: 99, url: 'data:text/html,hello', method: 'GET', resourceType: 'mainFrame', statusCode: 200 }, OURS); p.later(1000); p.l.fillIn();
    expect(p.l.list).toEqual([expect.objectContaining({ url: `${S}/old.png`, type: 'Image', status: 301 }), expect.objectContaining({ url: `${S}/gone.woff2`, type: 'Font', failed: 'net::ERR_CONNECTION_REFUSED' })]); expect(p.l.list[1].status).toBeUndefined();
  });
  it('leave out that the browser looks for a web font in its own cache first: that is neither a request nor a failure', () => {
    const p = page(), font = { url: `${S}/own.woff2`, resourceType: 'font' }; p.starts('f', '/own.woff2', { type: 'Font' }); p.later(6); p.session('/own.woff2', OURS, { ...font, statusCode: undefined, responseHeaders: undefined }, 'net::ERR_CACHE_MISS'); p.later(12);
    p.session('/own.woff2', OURS, font); p.answer('f', '/own.woff2', { type: 'Font' }); p.later(1000); expect(p.l.fillIn()).toEqual([]); expect(p.l.list).toEqual([expect.objectContaining({ url: `${S}/own.woff2`, type: 'Font', status: 200 })]); expect(p.l.list[0].failed).toBeUndefined();
  });
  it('keep every step of a request that is sent on: the session gives each step the same number', () => {
    const p = page(); p.starts('1', '/moved'); p.begins(7, '/moved'); p.ends(7, '/moved', OURS, { statusCode: 302 }); p.starts('1', '/new.js', { redirectResponse: { status: 302 } }); p.begins(7, '/new.js'); p.ends(7, '/new.js'); p.answer('1', '/new.js'); p.later(1000);
    expect(p.l.fillIn()).toEqual([]); expect(p.l.list.map((r) => [new URL(r.url).pathname, r.status])).toEqual([['/moved', 302], ['/new.js', 200]]);
  });
});

describe('the same address asked for again', () => {
  it('counts each time, also when the browser told about one of the two only', () => {
    const p = page(() => false); p.load(); for (const path of EARLY) { p.session(path); p.answer(`again${path}`, path); } p.later(1000); p.l.fillIn();
    expect(p.rows().filter((r) => r === '/a.css Stylesheet')).toHaveLength(2); expect(p.l.list).toHaveLength(9);
  });
  it('is kept with the page and the moment it belongs to', () => {
    // Page one asks for /i.png at once (never told) and again later (told). Page two asks once (told).
    const p = page(); p.visit(); p.session('/i.png'); p.later(700); p.starts('a', '/i.png'); p.session('/i.png'); p.answer('a', '/i.png', { response: { url: `${S}/i.png`, status: 200, mimeType: 'image/png', headers: { 'X-Of': 'second' } } }); p.later(500); p.l.fillIn();
    p.visit('/two'); p.starts('b', '/i.png'); p.session('/i.png'); p.answer('b', '/i.png'); p.later(500); expect(p.l.fillIn()).toEqual([]);
    expect(p.l.list.filter((r) => r.type === 'Image').map((r) => [r.pageUrl, r._headers?.['x-of'] ?? 'session', r._at])).toEqual([[P, 'session', 1004], [P, 'second', 1708], [`${S}/two`, '/i.png', 2216]]);
  });
  it('belongs to the page that asked, however quickly the next one is opened', () => {
    // The first page asks for the library and is left before the answer is there; the next one asks for the same at once. The browser tells only of the second, by its answer.
    const p = page(); p.visit('/one'); p.begins(70, '/a.js'); p.later(3); p.visit('/two'); p.ends(70, '/a.js', OURS, { statusCode: 0, responseHeaders: undefined }, 'net::ERR_ABORTED'); p.begins(71, '/a.js'); p.later(40); p.ends(71, '/a.js'); p.answer('b', '/a.js'); p.later(1000); p.l.fillIn();
    expect(p.l.list.filter((r) => r.type === 'Script').map((r) => [r.pageUrl, r.status, r.failed])).toEqual([[`${S}/one`, undefined, 'net::ERR_ABORTED'], [`${S}/two`, 200, undefined]]);
  });
  it('belongs to its own visit when the same page is opened again, and what a page sends while it is left is still its own', () => {
    const p = page(() => false); p.load(); p.load(); p.load(); p.later(2000); p.l.fillIn(); expect(p.l.list).toHaveLength(18); expect(p.rows().filter((r) => r === '/a.css Stylesheet')).toHaveLength(3);
    const old = { ...OURS, page: 'page 3' }; p.visit('/two'); p.session('/left', old, { method: 'POST', resourceType: 'ping' }); p.session('/i.png'); p.later(1000); p.l.fillIn();
    expect(p.l.list.slice(-3).map((r) => [new URL(r.url).pathname, r.pageUrl])).toEqual([['/two', `${S}/two`], ['/left', P], ['/i.png', `${S}/two`]]);
  });
  it('gets a late answer only from its own visit', () => {
    // Told by the session alone in both visits. Much later the browser tells the answer of the first one.
    const p = page(); p.visit('/one'); const first = p.doc(); p.session('/i.png'); p.later(1000); p.l.fillIn(); p.visit('/two'); p.session('/i.png'); p.later(1000); p.l.fillIn();
    p.answer('late', '/i.png', { loaderId: first, response: { url: `${S}/i.png`, status: 200, mimeType: 'image/png', headers: { 'X-Of': 'late' } } }); expect(p.l.fillIn()).toEqual([]);
    expect(p.l.list.filter((r) => r.type === 'Image').map((r) => [r.pageUrl, r._headers?.['x-of'] ?? 'session'])).toEqual([[`${S}/one`, 'late'], [`${S}/two`, 'session']]);
  });
  it('does not hide what the page asked for behind a frame of another site that wants the same file', () => {
    // The page's own is told about; the advert's is not, and began between the page's beginning and the answer.
    const p = page(); p.begins(1, '/a.js'); p.later(2); p.begins(2, '/a.js', THEIRS); p.later(2); p.ends(1, '/a.js'); p.later(3); p.answer('x', '/a.js'); p.later(9); p.ends(2, '/a.js', THEIRS); p.later(1000); p.l.fillIn();
    expect(p.l.list.map((r) => [r._begun, !!r.otherFrame])).toEqual([[false, false], [undefined, true]]);
  });
  it('is only counted in a flood, and quickly: nobody can say which is which', () => {
    const p = page(); for (let i = 0; i < 4000; i++) { if (i >= 100) p.starts(`${i}`, '/d.json'); p.begins(i, '/d.json'); p.ends(i, '/d.json'); if (i >= 100) p.answer(`${i}`, '/d.json'); p.later(1); }
    p.later(1000); const at = performance.now(), more = p.l.fillIn(); expect(more).toHaveLength(100); expect(p.l.list).toHaveLength(4000); expect(more.every((r) => r._at < 1100)).toBe(true); expect(performance.now() - at).toBeLessThan(1000);
  });
});

describe('an answer without a beginning, for what is in the list already', () => {
  /** Seen by the session alone and put into the list; then, `after` ms later, the browser tells an answer for the address. */
  const late = (p: ReturnType<typeof page>, status = 200, more: object = {}, id = 'late') => p.answer(id, '/i.png', { response: { url: `${S}/i.png`, status, mimeType: 'image/png', headers: {}, ...more } });
  const filled = (p: ReturnType<typeof page>, whose = OURS, after = 1000) => { p.session('/i.png', whose); p.later(after); p.l.fillIn(); };
  const images = (p: ReturnType<typeof page>) => p.l.list.filter((r) => r.type === 'Image').map((r) => r.status);
  const opened = () => { const p = page(); p.visit(); return p; };
  it('is not joined with it when nobody knows the visit of the answer', () => {
    const p = page(); filled(p, OURS, 3_600_000); late(p, 500); expect(images(p)).toEqual([200, 500]);
    const q = page(); filled(q); late(q); expect(images(q)).toEqual([200, 200]);
  });
  it('is not joined with it when nobody knows the visit of the row', () => {
    const p = opened(); filled(p, { otherFrame: 'unknown', told: true, page: undefined }); late(p); expect(images(p)).toEqual([200, 200]);
  });
  it('is not joined when it may as well be a row of a visit nobody knows, however long ago that one ended', () => {
    const unknown: Whose = { otherFrame: 'unknown', told: true, page: undefined };
    const p = opened(); filled(p, unknown); filled(p); late(p); expect(images(p)).toEqual([200, 200, 200]);
    const q = opened(); filled(q, unknown, 6000); filled(q); late(q); expect(images(q)).toEqual([200, 200, 200]);
  });
  it('is not joined when it may as well be the late answer of one that ended long ago', () => {
    const p = opened(); filled(p, OURS, 100_000); filled(p); late(p); expect(images(p)).toEqual([200, 200, 200]);
  });
  it('is not joined any more once an answer that could have been its own took a waiting request', () => {
    const p = opened(); filled(p, OURS, 400); p.later(3000); p.session('/i.png'); late(p, 200, {}, 'of A'); p.l.fillIn(); late(p, 200, {}, 'of B'); expect(images(p)).toEqual([200, 200, 200]);
  });
  it('is not joined with it when it comes too late', () => {
    const p = opened(); filled(p, OURS, 5001); late(p); expect(images(p)).toEqual([200, 200]);
    const q = opened(); filled(q, OURS, 5000); late(q); expect(images(q)).toEqual([200]);
  });
  it('is not joined with one of two that fit', () => {
    const p = opened(); filled(p); filled(p); late(p); expect(images(p)).toEqual([200, 200, 200]);
  });
  it('is not joined with one the session saw another status of', () => {
    const p = opened(); filled(p); late(p, 500); expect(images(p)).toEqual([200, 500]);
  });
  it('is not joined with it when it came out of a service worker', () => {
    const p = opened(); filled(p); late(p, 200, { fromServiceWorker: true }); expect(images(p)).toEqual([200, 200]);
  });
});

describe('a row of a visit nobody knows', () => {
  const ask = (p: ReturnType<typeof page>) => { p.starts('x', '/i.png', { loaderId: 'somebody' }); p.answer('x', '/i.png', { loaderId: 'somebody' }); };
  const images = (p: ReturnType<typeof page>) => p.l.list.filter((r) => r.type === 'Image').map((r) => [r.pageUrl.replace(S, ''), !!r._begun]);
  /** Asked for in a frame of the page: what the page itself asked for is never in question for a row of another document. */ const framed: Whose = { otherFrame: false, told: true };
  const two = (p: ReturnType<typeof page>, first = 0) => { p.visit('/one'); p.session('/i.png', framed); p.later(first); p.l.fillIn(); p.visit('/two'); p.session('/i.png', framed); };
  it('takes no request when two visits could be meant, and all are counted', () => {
    const p = page(); two(p); ask(p); p.later(1000); p.l.fillIn(); expect(images(p)).toEqual([['/one', false], ['/two', false], ['/two', true]]);
  });
  it('takes none either when one of them is in the list already, or later when one is left', () => {
    const p = page(); two(p, 1000); ask(p); p.later(1000); p.l.fillIn(); expect(images(p)).toEqual([['/one', false], ['/two', false], ['/two', true]]);
    const q = page(); q.visit('/one'); q.session('/i.png', framed); q.later(200); q.visit('/two'); q.session('/i.png', framed); ask(q); q.later(150); q.l.fillIn(); q.later(1000); q.l.fillIn(); expect(images(q)).toHaveLength(3);
  });
});

describe('a waiting request', () => {
  const answer = (p: ReturnType<typeof page>, status = 200) => p.answer('x', '/i.png', { response: { url: `${S}/i.png`, status, mimeType: 'image/png', headers: {} } });
  const images = (p: ReturnType<typeof page>) => p.l.list.filter((r) => r.type === 'Image').map((r) => r.status);
  it('that began after an answer is not the one that was answered', () => {
    const p = page(); p.visit(); p.session('/i.png'); p.later(1000); p.l.fillIn(); p.later(6000); answer(p); p.later(1000); p.session('/i.png', OURS, { statusCode: 404 }); p.later(1000); p.l.fillIn(); expect(images(p)).toEqual([200, 200, 404]);
  });
  it('with another status is not the one that was answered', () => {
    const p = page(); p.visit('/one'); p.session('/i.png', { otherFrame: 'unknown', told: true, page: undefined }); p.session('/i.png', OURS, { statusCode: 500 }); answer(p); p.later(1000); p.l.fillIn(); expect(images(p).sort()).toEqual([200, 500]);
  });
});

describe('the last look at the list', () => {
  it('has what ended a moment ago and what has no answer yet, and closes the list', () => {
    const p = page(() => false); p.load(); p.begins(50, '/slow'); expect(p.l.fillIn()).toEqual([]); // all of it could still be on its way
    expect(p.l.fillIn(true).map((r) => new URL(r.url).pathname)).toEqual([...EARLY, '/slow']); expect(p.rows()).toEqual([...right, '/slow Other']); expect(p.l.list.at(-1)!.status).toBeUndefined();
    p.starts('after', '/d.json'); p.answer('after', '/d.json'); p.session('/i.png'); p.answer('late', '/a.css'); p.later(ON_ITS_WAY); expect(p.l.fillIn(true)).toEqual([]); expect(p.l.list).toHaveLength(7);
  });
});

describe('what the browser reads for its own inspector', () => {
  // Switched on after the page has loaded, it reads the document again out of the cache, and the style sheets, some of them from the server. Told by the answer only.
  const again = (p: ReturnType<typeof page>, path: string, type: string) => { p.begins(80, path, OURS, { resourceType: type === 'Other' ? 'other' : 'stylesheet' }); const mine = p.answer(`i${path}`, path, { type, hasExtraInfo: false }); p.l.onMessage('Network.loadingFinished', { requestId: `i${path}`, encodedDataLength: 0 }); p.ends(80, path); return mine; };
  it('is not a request of the page', () => {
    const p = page(); p.load(); p.later(1000); p.l.inspecting = true;
    expect(again(p, '/', 'Other')).toBe(true); expect(again(p, '/a.css', 'Stylesheet')).toBe(true); p.l.inspecting = false; p.later(1000); expect(p.l.fillIn()).toEqual([]); expect(p.rows()).toEqual(right);
  });
  it('is not confused with what the page itself asks for at that moment, or gets out of the cache at another', () => {
    const p = page(); p.load(); p.later(1000); p.l.inspecting = true;
    expect(again(p, '/site.webmanifest', 'Other')).toBe(false); // nobody had asked for that one before
    p.starts('f', '/'); p.begins(81, '/', OURS, { resourceType: 'xhr' }); expect(p.answer('f', '/', { type: 'Fetch' })).toBe(false); p.ends(81, '/');
    p.l.inspecting = false; expect(again(p, '/', 'Other')).toBe(false); p.later(1000); p.l.fillIn();
    expect(p.rows()).toEqual([...right, '/site.webmanifest Other', '/ Fetch', '/ Other']);
  });
});

describe('frames of other sites', () => {
  const top: Frame = { url: 'https://www.shop.example/', origin: 'https://www.shop.example', parent: null }, f = (url: string, origin?: string, parent: Frame = top): Frame => ({ url, origin, parent });
  it('are known by where they are and by all the frames around them', () => {
    const advert = f('https://ads.example.net/1', 'https://ads.example.net');
    for (const [name, frame, theirs] of [['the page', top, false], ['a part of the site', f('https://help.shop.example/x', 'https://help.shop.example'), false], ['an empty frame', f('about:blank', 'https://www.shop.example'), false], ['one written by the page', f('about:srcdoc'), false],
      ['an advert', advert, true], ['one without a named origin', f('https://ads.example.net/1'), true], ['the site in an advert', f('https://www.shop.example/a', 'https://www.shop.example', advert), true], ['an empty frame in an advert', f('about:blank', undefined, advert), true],
      ['the site in a sandbox', f('https://www.shop.example/a', 'null'), true], ['a page made of an address', f('data:text/html,x', 'null'), true], ['nobody knows', undefined, true], ['nobody knows', null, true]] as const) expect(insideOtherSite(frame), name).toBe(theirs);
  });
  it('were put there by the page: their own address is something the page asks for', () => {
    const advert = f('https://ads.example.net/1', 'https://ads.example.net');
    expect(insideOtherSite(f('', 'https://www.shop.example'), true)).toBe(false); expect(insideOtherSite(f('', 'null'), true)).toBe(false); // new; the second in a sandbox
    expect(insideOtherSite(advert, true)).toBe(true); expect(insideOtherSite(f('', 'https://ads.example.net', advert), true)).toBe(true); // an advert that goes on to another, and a frame in it
  });
  it('are told apart by the process they run in too, which the browser chooses with a better list of sites', () => {
    type Live = { processId: number; routingId: number; url: string; origin: string; parent: Live | null }; const live = (processId: number, url: string, parent: Live | null = null): Live => ({ processId, routingId: 7, url, origin: new URL(url).origin, parent });
    const main = live(5, 'https://one.github.io/'), who = (frame: Live | null | undefined, resourceType = 'script') => whoseRequest({ resourceType, frame }, 5);
    const page = '5:7', nobody = { otherFrame: 'unknown', told: true };
    expect(who(main)).toEqual({ ...OURS, page }); expect(who(live(5, 'https://one.github.io/in', main))).toEqual({ otherFrame: false, told: true, page }); expect(who(live(6, 'https://two.github.io/', main))).toEqual({ ...THEIRS, page });
    expect(who(live(5, 'https://one.github.io/in', live(6, 'https://ads.example.net/', main)))).toEqual({ ...THEIRS, page }); // back in the page's own process, but inside the advert
    expect(who(live(5, 'https://ads.example.net/', main))).toEqual({ otherFrame: true, told: true, page }); // a browser that does not keep sites apart
    expect(who(undefined)).toEqual(nobody); expect(who({ get parent(): null { throw new Error('Render frame was disposed'); } } as unknown as Live)).toEqual(nobody); // a worker, and a frame that is gone
    expect(who(live(4, 'https://before.example/'), 'mainFrame')).toEqual({ ...OURS, page: '4:7' }); // the page itself, still in the process of the last one
  });
  it('have what they load listed and marked, also what came out of the memory', () => {
    const p = page(); p.starts('d', '/'); p.begins(1, '/'); p.ends(1, '/'); p.answer('d', '/'); p.session('/ad.js', THEIRS, { url: 'https://ads.example/ad.js', resourceType: 'script' });
    // Out of the memory, so the session has no word on it: one for the page, one for a frame whose other requests are marked, one for a frame nobody knows.
    p.starts('m1', '/a.js'); p.l.onMessage('Network.requestServedFromCache', { requestId: 'm1' }); p.answer('m1', '/a.js');
    p.starts('t', '/late.css', { loaderId: 'advert' }); p.begins(2, '/late.css', { otherFrame: true, told: true }); p.ends(2, '/late.css'); p.starts('m2', '/a.js', { loaderId: 'advert' }); p.l.onMessage('Network.requestServedFromCache', { requestId: 'm2' });
    p.starts('m3', '/i.png', { loaderId: 'somebody' }); p.l.onMessage('Network.requestServedFromCache', { requestId: 'm3' }); p.starts('m4', '', { loaderId: 'somebody', request: { url: 'data:image/png,x', method: 'GET' } }); p.later(1000); p.l.fillIn();
    expect(p.l.list.map((r) => [r.url.replace(S, ''), r.otherFrame ?? false])).toEqual([['/', false], ['https://ads.example/ad.js', true], ['/a.js', false], ['/late.css', true], ['/a.js', true], ['/i.png', 'unknown'], ['data:image/png,x', 'unknown']]);
  });
  it('stay unknown when nobody can say which frame it was, also when the page or another frame wanted the same file', () => {
    const p = page(), frame = { otherFrame: false, told: true } as Whose; p.visit(); p.session('/a.js'); p.starts('x', '/a.js', { loaderId: 'somebody' }); p.answer('x', '/a.js', { loaderId: 'somebody' }); p.later(1000); p.l.fillIn();
    expect(p.l.list.slice(1).map((r) => [r.otherFrame, r._begun])).toEqual([[undefined, undefined], ['unknown', true]]); // the page's own is there as the session saw it; the other one is not taken for it
    // A worker asks: the session has no frame for it.
    p.session('/d.json', { otherFrame: 'unknown', told: true, page: undefined }); p.later(1000); expect(p.l.fillIn().map((r) => r.otherFrame)).toEqual(['unknown']);
    // One frame of the site and one of another want the same at the same moment. The browser tells of both, but not which is which.
    p.session('/i.png', frame); p.session('/i.png', { otherFrame: true, told: true }); for (const by of ['one', 'two']) { p.starts(by, '/i.png', { loaderId: by }); p.answer(by, '/i.png', { loaderId: by }); } p.later(1000); p.l.fillIn();
    expect(p.l.list.filter((r) => r.type === 'Image').map((r) => r.otherFrame)).toEqual(['unknown', 'unknown']);
    p.session('/late.css', frame); p.starts('three', '/late.css', { loaderId: 'three' }); p.answer('three', '/late.css', { loaderId: 'three' }); p.later(1000); expect(p.l.fillIn()).toEqual([]); expect(p.l.list.at(-1)!.otherFrame).toBeUndefined(); // only one frame asked: that one
  });
  it('are told apart from the page also when both ask at once: each has its own document', () => {
    const p = page(), theirs = { otherFrame: true, told: true } as Whose; p.visit(); p.starts('ad', '/ad.html', { loaderId: 'ad', type: 'Document' }); p.session('/ad.html', { otherFrame: false, told: true }, { resourceType: 'subFrame' }); p.answer('ad', '/ad.html', { loaderId: 'ad', type: 'Document' });
    p.session('/a.js', theirs); p.later(1); p.session('/a.js'); p.starts('1', '/a.js'); p.later(1); p.starts('2', '/a.js', { loaderId: 'ad' }); p.answer('1', '/a.js'); p.answer('2', '/a.js', { loaderId: 'ad' }); p.later(1000); expect(p.l.fillIn()).toEqual([]);
    expect(p.l.list.filter((r) => r.type === 'Script').map((r) => [r._by, r.otherFrame])).toEqual([['doc 1', undefined], ['ad', true]]);
  });
  it('are not taken for a page that comes from a service worker altogether, of which the session has no word: it is in the window itself', () => {
    const p = page(), worker = (path: string, type: string) => ({ response: { url: S + path, status: 200, mimeType: 'text/plain', headers: {}, fromServiceWorker: true }, type });
    p.starts('doc 1', '/', { type: 'Document', loaderId: 'doc 1', frameId: 'window' }); p.begins(1, '/', OURS, { resourceType: 'mainFrame' }); p.ends(1, '/', OURS, { resourceType: 'mainFrame' }); p.answer('doc 1', '/', { type: 'Document', loaderId: 'doc 1', frameId: 'window' });
    for (const [doc, frameId] of [['second', 'window'], ['advert', 'a frame']]) { p.starts(doc, '/', { type: 'Document', loaderId: doc, frameId }); p.answer(doc, '/', { loaderId: doc, ...worker('/', 'Document') }); p.starts(`${doc} s`, '/a.js', { loaderId: doc, frameId }); p.answer(`${doc} s`, '/a.js', { loaderId: doc, ...worker('/a.js', 'Script') }); }
    p.later(1000); p.l.fillIn(); expect(p.l.list.map((r) => [new URL(r.url).pathname, r.otherFrame])).toEqual([['/', undefined], ['/', undefined], ['/a.js', undefined], ['/', 'unknown'], ['/a.js', 'unknown']]);
  });
  it('do not keep a page that a service worker brought from being a visit of its own', () => {
    // The session never saw its document asked for; the first thing it does see comes from a page with a new name.
    const p = page(), next = { ...OURS, page: 'page 9' }; p.visit('/one'); p.session('/a.js'); p.answer('1', '/a.js'); p.later(100);
    p.move('/two'); p.starts('home', '/two', { requestId: 'home', loaderId: 'home', type: 'Document' }); p.answer('home', '/two', { loaderId: 'home', type: 'Document', response: { url: `${S}/two`, status: 200, mimeType: 'text/html', headers: {}, fromServiceWorker: true } });
    p.session('/a.js', next); p.answer('2', '/a.js', { loaderId: 'home' }); p.session('/i.png', next); p.answer('3', '/i.png', { loaderId: 'home' }); p.later(1000); expect(p.l.fillIn()).toEqual([]);
    expect(p.l.list.map((r) => [new URL(r.url).pathname, r.pageUrl.replace(S, ''), r.otherFrame])).toEqual([['/one', '/one', undefined], ['/a.js', '/one', undefined], ['/two', '/two', undefined], ['/a.js', '/two', undefined], ['/i.png', '/two', undefined]]);
  });
});

describe('whose a request is, for keeping its contents', () => {
  /** The window with its document, and frames in it as the browser tells of them. */
  function site() {
    const p = page(); let n = 0;
    const frame = (id: string, url: string | undefined, parent = 'window') => { p.l.onMessage('Page.frameAttached', { frameId: id, parentFrameId: parent }); if (url !== undefined) p.l.onMessage('Page.frameNavigated', { frame: { id, parentId: parent, loaderId: `of ${id}`, url } }); };
    /** A request of the document in frame `id`, whose address is `documentURL`. */
    const asks = (id: string, documentURL: string, url = `${S}/x`, more: object = {}) => { const r = `r${++n}`; p.l.onMessage('Network.requestWillBeSent', { requestId: r, loaderId: `of ${id}`, frameId: id, documentURL, type: 'Fetch', request: { url, method: 'GET' }, ...more }); return p.l.own(p.l.rowOf(r)); };
    const opens = (id: string, url: string) => { p.l.onMessage('Network.requestWillBeSent', { requestId: `of ${id}`, loaderId: `of ${id}`, frameId: id, documentURL: url, type: 'Document', request: { url, method: 'GET' } }); return p.l.own(p.l.rowOf(`of ${id}`)); };
    opens('window', P);
    return { p, frame, asks, opens };
  }
  const DATA = 'data:text/html,x';
  it('is said at once by the document the browser names: the page, a frame of the site and a frame written by it, never a data: frame or what is in one', () => {
    const t = site(); t.frame('same', `${S}/f`); t.frame('data', DATA); t.frame('written', undefined); t.frame('in data', `${S}/f`, 'data'); t.frame('blank in data', undefined, 'data'); t.frame('srcdoc', 'about:srcdoc');
    expect([t.asks('window', P), t.asks('same', `${S}/f`), t.asks('written', P), t.asks('srcdoc', 'about:srcdoc')]).toEqual([true, true, true, true]);
    expect([t.asks('data', DATA), t.asks('in data', `${S}/f`), t.asks('blank in data', 'about:blank')]).toEqual([false, false, false]);
    expect(t.p.l.own(t.p.l.rowOf('nothing'))).toBe(false);
  });
  it('counts each for itself when the site and another one ask for the same address', () => {
    const t = site(); t.frame('data', DATA); expect([t.asks('window', P), t.asks('data', DATA), t.asks('window', P)]).toEqual([true, false, true]);
  });
  it('takes a frame document only from an address of the site, each step of a redirect by its own', () => {
    const t = site(); t.frame('f', undefined); expect(t.opens('f', `${S}/moved`)).toBe(true); const first = t.p.l.rowOf('of f');
    t.p.l.onMessage('Network.requestWillBeSent', { requestId: 'of f', loaderId: 'of f', frameId: 'f', documentURL: 'http://ads.test/', type: 'Document', redirectResponse: { status: 302 }, request: { url: 'http://ads.test/', method: 'GET' } });
    expect(t.p.l.own(t.p.l.rowOf('of f'))).toBe('asked'); expect(t.p.l.own(first)).toBe(true);
    t.frame('data', DATA); t.frame('in', undefined, 'data'); expect(t.opens('in', `${S}/f`)).toBe(false);
    t.frame('left', DATA); expect(t.opens('left', `${S}/next`)).toBe(false);
  });
  it('goes by the document also for what is told by its answer alone or comes from memory or a service worker', () => {
    const t = site(); t.frame('data', DATA); t.p.answer('a', '/a.js', { loaderId: 'of window', frameId: 'window' }); t.p.answer('b', '/a.js', { loaderId: 'of data', frameId: 'data', response: { url: `${S}/a.js`, status: 200, fromServiceWorker: true } });
    expect([t.p.l.own(t.p.l.rowOf('a')), t.p.l.own(t.p.l.rowOf('b'))]).toEqual([true, false]);
  });
  it('takes a frame that was never said to have come to an address for one written by a script, with the address of the frame around it', () => {
    const t = site(); t.frame('written', undefined); t.frame('data', DATA); t.frame('in data', undefined, 'data'); t.p.answer('a', '/a.js', { loaderId: 'w', frameId: 'written' }); t.p.answer('b', '/a.js', { loaderId: 'd', frameId: 'in data' });
    expect([t.p.l.own(t.p.l.rowOf('a')), t.p.l.own(t.p.l.rowOf('b'))]).toEqual([true, false]);
  });
  it('is not certain of a document nothing is known of: not decided, and after the end no', () => {
    const t = site(); t.p.answer('a', '/a.js', { loaderId: 'lost', frameId: 'lost' }); expect(t.p.l.own(t.p.l.rowOf('a'))).toBeUndefined(); t.p.l.fillIn(true); expect(t.p.l.own(t.p.l.rowOf('a'))).toBe(false);
    expect(t.asks('nowhere', P)).toBe(false); expect(t.asks('window', P)).toBe(true);
  });
  it('takes what the list has decided at the end, for what the browser says no word of', () => {
    const p = page(); p.visit(); for (const [id, n, whose] of [['w', 90, { otherFrame: false, told: true }], ['d', 91, { otherFrame: true, told: true }]] as const) { p.l.onMessage('Network.requestWillBeSent', { requestId: id, type: 'Fetch', request: { url: `${S}/${id}`, method: 'GET' } }); p.begins(n, `/${id}`, whose); p.ends(n, `/${id}`, whose); }
    expect(p.l.own(p.l.rowOf('w'))).toBeUndefined(); p.later(500); p.l.fillIn(true); expect([p.l.own(p.l.rowOf('w')), p.l.own(p.l.rowOf('d'))]).toEqual([true, false]);
  });
  it('takes none of those at an address that another one asked for too', () => {
    const p = page(); p.visit(); p.l.onMessage('Network.requestWillBeSent', { requestId: 'w', loaderId: '', type: 'Fetch', request: { url: `${S}/x`, method: 'GET' } }); p.begins(95, '/x'); p.ends(95, '/x'); p.begins(96, '/x', { otherFrame: 'unknown', told: true }); p.ends(96, '/x', { otherFrame: 'unknown', told: true });
    p.later(500); p.l.fillIn(true); expect(p.l.own(p.l.rowOf('w'))).toBe(false);
  });
  it('says \'asked\' for a form of the page into a frame at another site: what was sent is the site\'s, the answer is not', () => {
    const t = site(); t.frame('bank', undefined); expect(t.opens('bank', 'http://bank.test/pay')).toBe('asked');
  });
  it('takes a preflight with the request it goes ahead of, and a worker\'s script with the frame it is in', () => {
    const t = site(); t.frame('data', DATA); const tell = (requestId: string, more: object) => { t.p.l.onMessage('Network.requestWillBeSent', { requestId, request: { url: `${S}/x`, method: 'OPTIONS' }, type: 'Other', ...more }); return t.p.l.own(t.p.l.rowOf(requestId)); };
    t.asks('window', P); t.asks('data', DATA); const [mine, theirs] = t.p.l.list.slice(-2).map((_, i) => `r${i + 1}`);
    expect([tell('p1', { initiator: { type: 'preflight', requestId: mine } }), tell('p2', { initiator: { type: 'preflight', requestId: theirs } })]).toEqual([true, false]);
    t.frame('same', `${S}/f`); expect([tell('w1', { frameId: 'same', loaderId: '', documentURL: `${S}/w.js` }), tell('w2', { frameId: 'data', loaderId: '', documentURL: `${S}/w.js` })]).toEqual([true, false]);
  });
  it('lists what the browser says another one asked for as that, also when the session never saw it', () => {
    const t = site(); t.frame('data', DATA); t.asks('data', DATA); t.p.answer('a', '/a.js', { loaderId: 'of data', frameId: 'data' }); t.p.l.fillIn(true);
    expect(t.p.l.list.filter((r) => r.type !== 'Document').map((r) => r.otherFrame)).toEqual([true, true]);
  });
  it('lists a request of a frame without an address once over several visits: its visit is that of the window it came under', () => {
    const p = page(), DATA: Whose = { otherFrame: true, told: true };
    for (const k of [1, 2, 3]) {
      p.visit(); const win = p.doc(); p.l.onMessage('Page.frameNavigated', { frame: { id: 'window', loaderId: win, url: P } });
      p.l.onMessage('Page.frameAttached', { frameId: `f${k}`, parentFrameId: 'window' }); p.l.onMessage('Page.frameNavigated', { frame: { id: `f${k}`, parentId: 'window', loaderId: `d${k}`, url: 'data:text/html,x' } });
      p.starts(`r${k}`, '/x', { loaderId: `d${k}`, frameId: `f${k}` }); p.session('/x', DATA); p.answer(`r${k}`, '/x', { loaderId: `d${k}`, frameId: `f${k}` }); p.later(1000); p.l.fillIn();
    }
    p.l.fillIn(true); const x = p.l.list.filter((r) => r.url === `${S}/x`); expect(x.map((r) => [r.otherFrame, r.pageUrl])).toEqual([[true, P], [true, P], [true, P]]);
  });
  it('lists a request of a frame written by a script once, though the session takes it for the window\'s own', () => {
    const p = page(); p.visit(); p.l.onMessage('Page.frameNavigated', { frame: { id: 'window', loaderId: p.doc(), url: P } }); p.l.onMessage('Page.frameAttached', { frameId: 'w', parentFrameId: 'window' });
    p.starts('r', '/x', { loaderId: 'written', frameId: 'w', documentURL: P }); p.session('/x'); p.answer('r', '/x', { loaderId: 'written', frameId: 'w' }); p.later(1000); p.l.fillIn(true);
    expect(p.l.list.filter((r) => r.url === `${S}/x`)).toHaveLength(1);
  });
  it('says it for what only the session saw', () => {
    const p = page(); p.visit(); p.session('/a.css'); p.session('/d.json', { otherFrame: true, told: true }); p.later(1000); const [a, b] = p.l.fillIn(); expect([p.l.own(a), p.l.own(b)]).toEqual([true, false]);
  });
});
