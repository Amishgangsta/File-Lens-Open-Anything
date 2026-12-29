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
/**
 * Records what a website capture's browser sent and got back as a HAR file (network.har in the capture folder):
 * requests with headers and form data, answers with headers and bodies (read from Chromium right after each load),
 * redirects as their own entries. File Lens's stand-in plays it back offline; any HAR reader opens it.
 *
 * Contents are read and kept only of requests that are certainly the site's own. Of every other one the HAR notes
 * that it happened (address, method, kind, status, times, sizes, kind of content) and why nothing else is there.
 */
import { THEIRS } from '../src/core/website';
/** Why there is no answer: File Lens did not let it out while it pressed a control. */
export const HELD = 'held back by File Lens';
/** What the entry says when nothing of it was kept, the same in both browsers. Its text lives where the window's code can read it too. */
export { THEIRS };
type P = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Cdp = <T = unknown>(method: string, params?: object, ms?: number) => Promise<T>;
/** true: the site's own. 'asked': the site asked, the answer is another's (another site's page in a frame). false: neither. Undefined: not known yet. */
type Own = () => boolean | 'asked' | undefined;
interface Rec { disposable?: boolean; id: string; started: number; wall: number; method: string; url: string; reqHeaders: P; postData?: string; type: string; res?: P; done?: number; failed?: string; body?: Promise<{ body: string; base64Encoded: boolean } | undefined>; size?: number; sent?: number; own?: Own }

const MAX_BODY = 50 * 1024 * 1024;
/** While it is not known whether a finished load is the site's own: ask again this often, this many times. */
const ASK_MS = 100, ASKS = 30;
const harHeaders = (h: P | undefined) => Object.entries(h ?? {}).flatMap(([name, v]) => String(v).split('\n').map((value) => ({ name, value })));
const query = (url: string) => { try { return [...new URL(url).searchParams].map(([name, value]) => ({ name, value })); } catch { return []; } };

export function harRecorder(cdp: Cdp, o: { maxTotal?: number } = {}) {
  const recs: Rec[] = []; const loadedByPage = new Set<string>();
  let total = 0, planned = 0, skipped = 0; const maxTotal = o.maxTotal ?? 300 * 1024 * 1024;
  const entry = (r: Rec, res: P | undefined, body?: { text: string; encoding?: string; size: number }, note?: string): P => {
    const status = res?.status ?? 0;
    return {
      startedDateTime: new Date(r.wall * 1000).toISOString(), time: r.done && res ? Math.max(0, (r.done - r.started) * 1000) : -1,
      request: { method: r.method, url: r.url, httpVersion: res?.protocol ?? 'HTTP/1.1', headers: harHeaders(r.reqHeaders), queryString: query(r.url), cookies: [], headersSize: -1, bodySize: r.postData ? r.postData.length : 0,
        ...(r.postData !== undefined ? { postData: { mimeType: String(r.reqHeaders['Content-Type'] ?? r.reqHeaders['content-type'] ?? ''), text: r.postData } } : {}) },
      response: { status, statusText: res?.statusText ?? '', httpVersion: res?.protocol ?? 'HTTP/1.1', headers: harHeaders(res?.headers), cookies: [], redirectURL: String(res?.headers?.location ?? res?.headers?.Location ?? ''), headersSize: -1, bodySize: body?.size ?? -1,
        content: { size: body?.size ?? 0, mimeType: res?.mimeType ?? '', ...(body ? { text: body.text, ...(body.encoding ? { encoding: body.encoding } : {}) } : {}), ...(note ? { comment: note } : {}) } },
      cache: {}, timings: { send: 0, wait: r.done && res ? Math.max(0, (r.done - r.started) * 1000) : -1, receive: 0 }, serverIPAddress: res?.remoteIPAddress, _resourceType: r.type.toLowerCase(),
      ...(r.failed ? { _error: r.failed } : {}),
    };
  };
  /** An answer that is not certainly the site's own: that it came, and nothing of it. What was sent stays only if the site asked. */
  const bare = (r: Rec, asked: boolean): P => {
    // A cookie belongs to the site it goes to, also when the site's page asked for it.
    const mine = Object.fromEntries(Object.entries(r.reqHeaders).filter(([name]) => name.toLowerCase() !== 'cookie'));
    const e = entry(asked ? { ...r, reqHeaders: mine } : { ...r, reqHeaders: {}, postData: undefined }, r.res && { status: r.res.status, statusText: r.res.statusText, protocol: r.res.protocol, mimeType: r.res.mimeType }, undefined, THEIRS);
    delete e.serverIPAddress; if (!asked) e.request.bodySize = r.sent ?? 0; e.response.bodySize = r.size ?? -1;
    return e;
  };
  /** Reads an answer from the browser, but only once it is known to be the site's own; only that counts for the limits. */
  const read = async (r: Rec, size: number, source: Cdp) => {
    for (let i = 0; i < ASKS && r.own && r.own() === undefined; i++) await new Promise((done) => setTimeout(done, ASK_MS));
    if (r.own?.() !== true) return undefined;
    planned += size; if (planned > maxTotal || size > MAX_BODY) { skipped++; return undefined; }
    return source<{ body: string; base64Encoded: boolean }>('Network.getResponseBody', { requestId: r.id }, 15000).catch(() => undefined);
  };
  // Request IDs and response bodies belong to one debugger. The output and size limits span all windows.
  const channel = (source: Cdp) => {
    const byId = new Map<string, Rec>();
    const disposable = source !== cdp;
    /** `own`: asked again and again until it knows whether this request is the site's own. */
    function onMessage(method: string, params: P, own?: Own) {
      if (method === 'Network.requestWillBeSent') {
        const url = String(params.request?.url ?? ''); if (!/^https?:/i.test(url)) return;
        // Chromium reuses the request ID. Complete the prior hop in place so finish() emits it once.
        const prev = byId.get(params.requestId);
        if (prev && params.redirectResponse) { prev.done = params.timestamp; prev.res = params.redirectResponse; }
        const r: Rec = { disposable, id: params.requestId, started: params.timestamp, wall: params.wallTime ?? Date.now() / 1000, method: params.request.method, url, reqHeaders: params.request.headers ?? {}, postData: params.request.postData, type: params.type ?? 'Other', sent: params.request.postData?.length, own };
        // What was sent is not held on to once it is known to be someone else's.
        if (own?.() === false) delete r.postData;
        byId.set(params.requestId, r); recs.push(r);
      } else if (method === 'Network.responseReceived') {
        // Chromium sometimes reports a file (preloaded scripts and styles) only by its answer.
        let r = byId.get(params.requestId); const url = String(params.response?.url ?? '');
        if (!r && /^https?:/i.test(url)) { r = { disposable, id: params.requestId, started: params.timestamp, wall: Date.now() / 1000, method: 'GET', url, reqHeaders: params.response.requestHeaders ?? {}, type: params.type ?? 'Other', own }; byId.set(params.requestId, r); recs.push(r); }
        if (r) { r.own ??= own; r.res = params.response; if (params.type && params.type !== 'Other') r.type = params.type; }
      } else if (method === 'Network.loadingFinished') {
        const r = byId.get(params.requestId); if (!r) return; r.done = params.timestamp;
        r.own ??= own; r.size = Number(params.encodedDataLength ?? 0);
        if (r.own?.() === false) delete r.postData;
        r.body = read(r, r.size, source);
      } else if (method === 'Network.loadingFailed') {
        const r = byId.get(params.requestId); if (r) { r.failed = params.errorText === 'net::ERR_BLOCKED_BY_CLIENT' ? HELD : params.errorText; r.done = params.timestamp; }
      }
    }
    return { onMessage, drain: () => Promise.all(Array.from(byId.values(), (r) => r.body)) };
  };
  return {
    ...channel(cdp), channel,
    /** Files a page says it loaded (its own list); any the browser did not report are fetched again in finish. */
    pageLoaded(urls: string[]) { for (const u of urls) if (/^https?:/i.test(u)) loadedByPage.add(u.split('#')[0]); },
    /** The HAR, after every body read has finished. `refetch` downloads a file again through the capture's session. */
    async finish(creator: string, refetch?: (url: string) => Promise<{ status: number; statusText: string; headers: P; mime: string; body: Buffer } | undefined>): Promise<{ har: P; entries: number; bodies: number; notSaved: number; refetched: number; theirs: number }> {
      const entries: P[] = []; let bodies = 0, notSaved = 0, refetched = 0, theirs = 0;
      // Another's request for the same address says nothing about whether the site's own file was seen. A page shown
      // in a frame is never downloaded again, though the page lists it: from another site it belongs to that site.
      // Only the scan supplies loadedByPage. A matching URL in the temporary profile cannot account for its missing response.
      const have = new Set(recs.filter((r) => !r.disposable && (r.type === 'Document' || r.own?.() === 'asked' || ((r.res || r.failed) && r.own?.() === true))).map((r) => r.url.split('#')[0]));
      if (refetch) for (const url of [...loadedByPage].filter((u) => !have.has(u)).slice(0, 500)) {
        const got = await refetch(url).catch(() => undefined); if (!got) continue;
        total += got.body.length; const ok = total <= maxTotal; if (ok) { bodies++; refetched++; } else notSaved++;
        const r: Rec = { id: `refetch-${refetched}`, started: 0, wall: Date.now() / 1000, method: 'GET', url, reqHeaders: {}, type: 'Other' };
        const e = entry(r, { status: got.status, statusText: got.statusText, headers: got.headers, mimeType: got.mime }, ok ? { text: got.body.toString('base64'), encoding: 'base64', size: got.body.length } : undefined, ok ? 'downloaded again: the browser did not report this file' : 'not saved: the capture reached its size limit');
        e._refetched = true; entries.push(e);
      }
      for (const r of recs) {
        const b = r.body ? await r.body : undefined;
        const whose = r.own?.();
        if (whose !== true) { if (whose !== 'asked') delete r.postData; theirs++; entries.push(bare(r, whose === 'asked')); continue; }
        let body: { text: string; encoding?: string; size: number } | undefined; let note: string | undefined;
        if (b) { const size = b.base64Encoded ? Math.floor(b.body.length * 3 / 4) : Buffer.byteLength(b.body); total += size; if (total <= maxTotal) { body = { text: b.body, encoding: b.base64Encoded ? 'base64' : undefined, size }; bodies++; } else { note = 'not saved: the capture reached its size limit'; notSaved++; } }
        else if (r.res && r.done && !r.failed && r.method === 'GET' && r.res.status >= 200 && r.res.status < 300 && !r.disposable && refetch) {
          const got = await refetch(r.url).catch(() => undefined);
          if (got && got.status === r.res.status) { total += got.body.length; if (total <= maxTotal) { body = { text: got.body.toString('base64'), encoding: 'base64', size: got.body.length }; bodies++; refetched++; note = 'downloaded again: the browser did not keep this body'; } else { note = 'not saved: the capture reached its size limit'; notSaved++; } }
          else note = 'the browser did not keep this body';
        } else if (r.res && r.done && !r.failed) note = 'the browser did not keep this body';
        entries.push(entry(r, r.res, body, note));
      }
      entries.sort((a, b) => String(a.startedDateTime).localeCompare(String(b.startedDateTime)));
      notSaved += skipped; // counted here: reads that waited for their answer are done only now
      return { har: { log: { version: '1.2', creator: { name: 'File Lens website capture', version: creator }, pages: [], entries } }, entries: entries.length, bodies, notSaved, refetched, theirs };
    },
  };
}
