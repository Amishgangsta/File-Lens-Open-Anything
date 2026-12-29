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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { harRecorder, THEIRS } from './harRecorder';

type Rec = ReturnType<typeof harRecorder>;
const SITE = 'https://site.test/', ELSE = 'https://else.test/';
const yes = () => true, no = () => false;

/** A browser that answers every body read, and tells which ones were asked. */
function browser(maxTotal?: number) {
  const asked: string[] = [];
  const har = harRecorder((async (_m: string, p: { requestId: string }) => { asked.push(p.requestId); return { body: `answer ${p.requestId}`, base64Encoded: false }; }) as Parameters<typeof harRecorder>[0], { maxTotal });
  return { har, asked };
}
const send = (har: Pick<Rec, 'onMessage'>, id: string, url: string, own?: () => boolean | 'asked' | undefined, more: object = {}) =>
  har.onMessage('Network.requestWillBeSent', { requestId: id, timestamp: 1, wallTime: Number(id.replace(/\D/g, '')) || 1, type: 'Fetch', request: { url, method: 'POST', headers: { Cookie: 'c=secret', 'Content-Type': 'text/plain' }, postData: `sent ${id}` }, ...more }, own);
const answer = (har: Pick<Rec, 'onMessage'>, id: string, url: string, own?: () => boolean | 'asked' | undefined) =>
  har.onMessage('Network.responseReceived', { requestId: id, timestamp: 2, response: { url, status: 200, statusText: 'OK', mimeType: 'text/plain', headers: { 'set-cookie': 's=secret' }, remoteIPAddress: '127.0.0.1' } }, own);
const done = (har: Pick<Rec, 'onMessage'>, id: string, own?: () => boolean | 'asked' | undefined, size = 10) =>
  har.onMessage('Network.loadingFinished', { requestId: id, timestamp: 3, encodedDataLength: size }, own);
const load = (har: Pick<Rec, 'onMessage'>, id: string, url: string, own?: () => boolean | 'asked' | undefined, size?: number) => { send(har, id, url, own); answer(har, id, url, own); done(har, id, own, size); };
const again = () => vi.fn(async () => ({ status: 200, statusText: 'OK', headers: {}, mime: 'text/plain', body: Buffer.from('again') }));
const finish = async (har: Rec, refetch?: ReturnType<typeof again>) => { const p = har.finish('v', refetch); await vi.advanceTimersByTimeAsync(5000); return p; };

const kept = (e: any, id: string) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(e.request.postData.text).toBe(`sent ${id}`); expect(e.response.content.text).toBe(`answer ${id}`);
  expect(e.request.headers.length).toBeGreaterThan(0); expect(e.response.headers.length).toBeGreaterThan(0);
};
const nothing = (e: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(e.request.postData).toBeUndefined(); expect(e.response.content.text).toBeUndefined();
  expect([e.request.headers, e.response.headers, e.request.cookies, e.response.cookies]).toEqual([[], [], [], []]);
  expect(e.response.redirectURL).toBe(''); expect(e.serverIPAddress).toBeUndefined();
  expect(e.response.content.comment).toBe(THEIRS); expect(JSON.stringify(e)).not.toMatch(/secret|sent |answer /);
};

describe('the recording keeps only what is the site\'s own', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('keeps identical request IDs in separate windows apart and never retries a press with scan cookies', async () => {
    const { har, asked } = browser();
    const tab = har.channel(async () => { throw new Error('gone'); });
    send(har, '1', SITE, yes);
    send(tab, '1', SITE + 'pressed', yes, { request: { method: 'GET', url: SITE + 'pressed' } });
    answer(tab, '1', SITE + 'pressed', yes); done(tab, '1', yes);
    answer(har, '1', SITE, yes); done(har, '1', yes);
    const refetch = again(), result = await finish(har, refetch);
    expect(asked).toEqual(['1']); expect(refetch).not.toHaveBeenCalled();
    expect(result.entries).toBe(2); expect(result.bodies).toBe(1);
    kept(result.har.log.entries[0], '1');
  });
  it('still recovers a scan resource when only a disposable tab reported the same address', async () => {
    const { har } = browser(), refetch = again(), url = SITE + 'page.css';
    har.pageLoaded([url]);
    const tab = har.channel(async () => { throw new Error('gone'); });
    send(tab, '1', url, yes, { request: { method: 'GET', url } });
    answer(tab, '1', url, yes); done(tab, '1', yes);
    const result = await finish(har, refetch);
    expect(refetch.mock.calls).toEqual([[url]]);
    expect(result.refetched).toBe(1); expect(result.bodies).toBe(1);
  });
  it('keeps sent data and answer of the site\'s own', async () => {
    const { har, asked } = browser(); load(har, '1', SITE, yes);
    const got = await finish(har);
    kept(got.har.log.entries[0], '1'); expect(asked).toEqual(['1']); expect(got.theirs).toBe(0);
  });

  it('only notes that a foreign one happened, and never reads or downloads it', async () => {
    const { har, asked } = browser(), refetch = again(); load(har, '1', ELSE, no);
    const got = await finish(har, refetch), e = got.har.log.entries[0];
    nothing(e); expect(asked).toEqual([]); expect(refetch).not.toHaveBeenCalled();
    expect([e.request.method, e.request.url, e._resourceType, e.response.status, e.response.content.mimeType, e.response.bodySize, e.request.bodySize]).toEqual(['POST', ELSE, 'fetch', 200, 'text/plain', 10, 6]);
    expect(e.time).toBe(2000); expect([got.bodies, got.notSaved, got.theirs]).toEqual([0, 0, 1]);
  });

  it('keeps nothing when nobody says whose it is', async () => {
    const { har, asked } = browser(), refetch = again(); load(har, '1', SITE);
    nothing((await finish(har, refetch)).har.log.entries[0]); expect(asked).toEqual([]); expect(refetch).not.toHaveBeenCalled();
  });

  it('waits for a late decision without reading anything before it', async () => {
    const { har, asked } = browser(); const is: { a?: boolean; b?: boolean } = {};
    load(har, '1', SITE, () => is.a); load(har, '2', ELSE, () => is.b);
    await vi.advanceTimersByTimeAsync(500); expect(asked).toEqual([]);
    is.a = true; is.b = false; await vi.advanceTimersByTimeAsync(100); expect(asked).toEqual(['1']);
    const [own, other] = (await finish(har)).har.log.entries; kept(own, '1'); nothing(other);
  });

  it('gives up asking after three seconds: the site\'s own GET is downloaded again, a foreign one not', async () => {
    const { har, asked } = browser(), refetch = again(); const is: { a?: boolean; b?: boolean } = {};
    for (const [id, url, own] of [['1', SITE, () => is.a], ['2', ELSE, () => is.b]] as const) { send(har, id, url, own, { request: { url, method: 'GET', headers: {} } }); answer(har, id, url, own); done(har, id, own); }
    await vi.advanceTimersByTimeAsync(4000); is.a = true; is.b = false;
    const [own, other] = (await finish(har, refetch)).har.log.entries;
    expect(asked).toEqual([]); expect(refetch.mock.calls).toEqual([[SITE]]);
    expect(Buffer.from(own.response.content.text, 'base64').toString()).toBe('again'); nothing(other);
  });

  it('keeps nothing of one that is never decided', async () => {
    const { har, asked } = browser(), refetch = again(); load(har, '1', SITE, () => undefined);
    nothing((await finish(har, refetch)).har.log.entries[0]); expect(asked).toEqual([]); expect(refetch).not.toHaveBeenCalled();
  });

  it('judges each hop of a redirect from the site to elsewhere and back on its own', async () => {
    const { har, asked } = browser();
    const on = (to: string) => ({ redirectResponse: { status: 307, statusText: '', headers: { location: to, 'set-cookie': 's=secret' } } });
    send(har, '1', SITE, yes); send(har, '1', ELSE, no, on(ELSE)); send(har, '1', `${SITE}back`, yes, on(`${SITE}back`));
    answer(har, '1', `${SITE}back`, yes); done(har, '1', yes);
    const [first, away, back] = (await finish(har)).har.log.entries;
    expect(first.response.redirectURL).toBe(ELSE); expect(first.request.postData.text).toBe('sent 1');
    nothing(away); expect(away.response.status).toBe(307); kept(back, '1'); expect(asked).toEqual(['1']);
  });

  it('counts the same address by both each for itself', async () => {
    const { har } = browser(); load(har, '1', SITE, yes); load(har, '2', SITE, no);
    const [own, other] = (await finish(har)).har.log.entries; kept(own, '1'); nothing(other);
  });

  it('does not let what others load use up the limit', async () => {
    const { har, asked } = browser(100);
    for (let i = 1; i <= 20; i++) load(har, String(i), ELSE, no, 90);
    load(har, '21', SITE, yes, 90);
    const got = await finish(har);
    expect(asked).toEqual(['21']); kept(got.har.log.entries[20], '21'); expect(got.notSaved).toBe(0);
  });

  it('counts a late own one against the limit', async () => {
    const { har, asked } = browser(100); const is: { a?: boolean } = {};
    load(har, '1', SITE, () => is.a, 101); is.a = true;
    expect((await finish(har)).notSaved).toBe(1); expect(asked).toEqual([]);
  });

  it('downloads a file the page listed although another asked for the same address', async () => {
    const { har } = browser(), refetch = again(); load(har, '1', SITE, no); har.pageLoaded([SITE]);
    const got = await finish(har, refetch);
    expect(refetch.mock.calls).toEqual([[SITE]]); expect(got.entries).toBe(2); expect(got.har.log.entries.filter((e: any) => e.response.content.text)).toHaveLength(1); // eslint-disable-line @typescript-eslint/no-explicit-any
  });

  it('never downloads the page of a frame again, also when the browser told only that the site asked for it', async () => {
    const { har } = browser(), refetch = again();
    send(har, '1', ELSE, yes, { type: 'Document' }); har.pageLoaded([ELSE]);
    const got = await finish(har, refetch), e = got.har.log.entries[0];
    expect(refetch).not.toHaveBeenCalled(); expect(e.request.postData.text).toBe('sent 1'); expect(e.response.content.text).toBeUndefined();
  });

  it('keeps what the site sent for another\'s page in a frame, and nothing of the answer', async () => {
    const { har, asked } = browser(), refetch = again(); load(har, '1', ELSE, () => 'asked'); har.pageLoaded([ELSE]);
    const got = await finish(har, refetch), e = got.har.log.entries[0];
    expect([e.request.postData.text, e.request.headers, e.request.bodySize]).toEqual(['sent 1', [{ name: 'Content-Type', value: 'text/plain' }], 6]);
    expect([e.response.status, e.response.headers, e.response.content.text, e.response.content.comment, e.serverIPAddress]).toEqual([200, [], undefined, THEIRS, undefined]);
    expect(asked).toEqual([]); expect(refetch).not.toHaveBeenCalled(); expect([got.entries, got.theirs, got.notSaved]).toEqual([1, 1, 0]);
  });
});
