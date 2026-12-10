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
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { buildStandinFolder, showStandins, startStandin, stopStandins } from './standin';

const dir = mkdtempSync(join(tmpdir(), 'fl-standin-'));
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const ent = (method: string, url: string, status: number, mime: string, text?: string, extra: Record<string, unknown> = {}) => ({ startedDateTime: '2026-12-07T10:00:00.000Z', time: 5, request: { method, url, httpVersion: 'HTTP/2', headers: [], queryString: [], cookies: [], headersSize: -1, bodySize: 0 }, response: { status, statusText: status === 200 ? 'OK' : '', httpVersion: 'HTTP/2', headers: [{ name: 'content-type', value: mime }, ...((extra.headers as unknown[]) ?? [])], cookies: [], content: { size: text?.length ?? 0, mimeType: mime, ...(text !== undefined ? { text, ...(extra.encoding ? { encoding: extra.encoding } : {}) } : {}) }, redirectURL: '', headersSize: -1, bodySize: -1 }, cache: {}, timings: { send: 0, wait: 5, receive: 0 }, _resourceType: extra.type ?? 'fetch' });
const har = { log: { version: '1.2', creator: { name: 'test', version: '1' }, pages: [], entries: [
  ent('GET', 'https://shop.example/', 200, 'text/html', '<h1>Shop</h1><img src="https://shop.example/logo.png"><script src="https://cdn.example/app.js"></script>', { type: 'document', headers: [{ name: 'content-encoding', value: 'br' }] }),
  ent('GET', 'https://shop.example/logo.png', 200, 'image/png', png.toString('base64'), { encoding: 'base64', type: 'image' }),
  ent('GET', 'https://cdn.example/app.js', 200, 'application/javascript', 'fetch("https://shop.example/api/orders/9")', { type: 'script' }),
  ent('GET', 'https://shop.example/api/orders/9', 200, 'application/json', '{"id":9}'),
  ent('GET', 'https://shop.example/gz', 200, 'text/plain', gzipSync('zipped').toString('base64'), { encoding: 'base64', headers: [{ name: 'content-encoding', value: 'gzip' }] }),
] } };
writeFileSync(join(dir, 'site.har'), JSON.stringify(har));
afterAll(async () => { await stopStandins(); });

describe('stand-in server', () => {
  it('builds a folder from a HAR', async () => {
    const b = await buildStandinFolder(join(dir, 'site.har'), { out: join(dir, 'standin') });
    expect(b).toMatchObject({ mainOrigin: 'https://shop.example', answers: 5, withoutBody: 0, skipped: 0 });
  });
  it('answers from the recording, rewrites addresses, logs misses, stops', async () => {
    const s = await startStandin(join(dir, 'standin'));
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const page = await fetch(`${s.url}/`); expect(page.status).toBe(200); expect(page.headers.get('content-encoding')).toBeNull();
    expect(await page.text()).toBe(`<h1>Shop</h1><img src="${s.url}/logo.png"><script src="${s.url}/__origin/cdn.example/app.js"></script>`);
    expect(Buffer.from(await (await fetch(`${s.url}/logo.png`)).arrayBuffer()).equals(png)).toBe(true);
    expect(await (await fetch(`${s.url}/__origin/cdn.example/app.js`)).text()).toBe(`fetch("${s.url}/api/orders/9")`);
    const t = await fetch(`${s.url}/api/orders/12`, { headers: { origin: 'http://localhost:3000' } });
    expect(t.status).toBe(200); expect(t.headers.get('x-filelens-standin')).toMatch(/^path template/); expect(t.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    expect(await (await fetch(`${s.url}/gz`)).text()).toBe('zipped');
    const miss = await fetch(`${s.url}/api/missing`, { method: 'POST', body: 'x' }); expect(miss.status).toBe(404); await miss.text();
    const pre = await fetch(`${s.url}/api/missing`, { method: 'OPTIONS', headers: { origin: 'http://localhost:3000', 'access-control-request-method': 'POST' } }); expect(pre.status).toBe(204);
    const [show] = showStandins({ id: s.id });
    expect(show).toMatchObject({ answered: 6, unanswered: 1, missing: [{ request: 'POST /api/missing', count: 1 }] });
    expect(show.requests[0].how).toBe('preflight');
    expect(await stopStandins(s.id)).toEqual([{ id: s.id, url: s.url, answered: 6, unanswered: 1 }]);
    await expect(fetch(`${s.url}/`)).rejects.toThrow();
  });
  it('explains an old capture without network.har', async () => {
    const cap = join(dir, 'old-capture'); (await import('node:fs')).mkdirSync(cap); writeFileSync(join(cap, 'capture.json'), '{}');
    await expect(buildStandinFolder(cap)).rejects.toThrow(/before captures saved the network answers/);
  });
});
