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
 */
type P = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Cdp = <T = unknown>(method: string, params?: object, ms?: number) => Promise<T>;
interface Rec { id: string; started: number; wall: number; method: string; url: string; reqHeaders: P; postData?: string; type: string; res?: P; done?: number; failed?: string; body?: Promise<{ body: string; base64Encoded: boolean } | undefined> }

const MAX_BODY = 50 * 1024 * 1024;
const harHeaders = (h: P | undefined) => Object.entries(h ?? {}).flatMap(([name, v]) => String(v).split('\n').map((value) => ({ name, value })));
const query = (url: string) => { try { return [...new URL(url).searchParams].map(([name, value]) => ({ name, value })); } catch { return []; } };

export function harRecorder(cdp: Cdp, o: { maxTotal?: number } = {}) {
  const recs: Rec[] = [], byId = new Map<string, Rec>(); const loadedByPage = new Set<string>();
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
  return {
    onMessage(method: string, params: P) {
      if (method === 'Network.requestWillBeSent') {
        const url = String(params.request?.url ?? ''); if (!/^https?:/i.test(url)) return;
        // Chromium reuses the request ID. Complete the prior hop in place so finish() emits it once.
        const prev = byId.get(params.requestId);
        if (prev && params.redirectResponse) { prev.done = params.timestamp; prev.res = params.redirectResponse; }
        const r: Rec = { id: params.requestId, started: params.timestamp, wall: params.wallTime ?? Date.now() / 1000, method: params.request.method, url, reqHeaders: params.request.headers ?? {}, postData: params.request.postData, type: params.type ?? 'Other' };
        byId.set(params.requestId, r); recs.push(r);
      } else if (method === 'Network.responseReceived') {
        // Chromium sometimes reports a file (preloaded scripts and styles) only by its answer.
        let r = byId.get(params.requestId); const url = String(params.response?.url ?? '');
        if (!r && /^https?:/i.test(url)) { r = { id: params.requestId, started: params.timestamp, wall: Date.now() / 1000, method: 'GET', url, reqHeaders: params.response.requestHeaders ?? {}, type: params.type ?? 'Other' }; byId.set(params.requestId, r); recs.push(r); }
        if (r) r.res = params.response;
      } else if (method === 'Network.loadingFinished') {
        const r = byId.get(params.requestId); if (!r) return; r.done = params.timestamp;
        const size = Number(params.encodedDataLength ?? 0);
        planned += size; if (planned > maxTotal || size > MAX_BODY) { skipped++; return; }
        r.body = cdp<{ body: string; base64Encoded: boolean }>('Network.getResponseBody', { requestId: params.requestId }, 15000).catch(() => undefined);
      } else if (method === 'Network.loadingFailed') {
        const r = byId.get(params.requestId); if (r) { r.failed = params.errorText; r.done = params.timestamp; }
      }
    },
    /** Files a page says it loaded (its own list); any the browser did not report are fetched again in finish. */
    pageLoaded(urls: string[]) { for (const u of urls) if (/^https?:/i.test(u)) loadedByPage.add(u.split('#')[0]); },
    /** The HAR, after every body read has finished. `refetch` downloads a file again through the capture's session. */
    async finish(creator: string, refetch?: (url: string) => Promise<{ status: number; statusText: string; headers: P; mime: string; body: Buffer } | undefined>): Promise<{ har: P; entries: number; bodies: number; notSaved: number; refetched: number }> {
      const entries: P[] = []; let bodies = 0, notSaved = skipped, refetched = 0;
      const have = new Set(recs.filter((r) => r.res || r.failed).map((r) => r.url));
      if (refetch) for (const url of [...loadedByPage].filter((u) => !have.has(u)).slice(0, 500)) {
        const got = await refetch(url).catch(() => undefined); if (!got) continue;
        total += got.body.length; const ok = total <= maxTotal; if (ok) { bodies++; refetched++; } else notSaved++;
        const r: Rec = { id: `refetch-${refetched}`, started: 0, wall: Date.now() / 1000, method: 'GET', url, reqHeaders: {}, type: 'Other' };
        const e = entry(r, { status: got.status, statusText: got.statusText, headers: got.headers, mimeType: got.mime }, ok ? { text: got.body.toString('base64'), encoding: 'base64', size: got.body.length } : undefined, ok ? 'downloaded again: the browser did not report this file' : 'not saved: the capture reached its size limit');
        e._refetched = true; entries.push(e);
      }
      for (const r of recs) {
        const b = r.body ? await r.body : undefined; let body: { text: string; encoding?: string; size: number } | undefined; let note: string | undefined;
        if (b) { const size = b.base64Encoded ? Math.floor(b.body.length * 3 / 4) : Buffer.byteLength(b.body); total += size; if (total <= maxTotal) { body = { text: b.body, encoding: b.base64Encoded ? 'base64' : undefined, size }; bodies++; } else { note = 'not saved: the capture reached its size limit'; notSaved++; } }
        else if (r.res && r.done && !r.failed && r.method === 'GET' && r.res.status >= 200 && r.res.status < 300 && refetch) {
          const got = await refetch(r.url).catch(() => undefined);
          if (got && got.status === r.res.status) { total += got.body.length; if (total <= maxTotal) { body = { text: got.body.toString('base64'), encoding: 'base64', size: got.body.length }; bodies++; refetched++; note = 'downloaded again: the browser did not keep this body'; } else { note = 'not saved: the capture reached its size limit'; notSaved++; } }
          else note = 'the browser did not keep this body';
        } else if (r.res && r.done && !r.failed) note = 'the browser did not keep this body';
        entries.push(entry(r, r.res, body, note));
      }
      entries.sort((a, b) => String(a.startedDateTime).localeCompare(String(b.startedDateTime)));
      return { har: { log: { version: '1.2', creator: { name: 'File Lens website capture', version: creator }, pages: [], entries } }, entries: entries.length, bodies, notSaved, refetched };
    },
  };
}
