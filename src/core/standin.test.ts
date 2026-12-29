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
import { apiSurface, readWebRecording, type WebEntry } from './netrec';
import { harRequests } from './appReport';
import { THEIRS } from './website';
import { answerHeaders, buildStandin, findAnswer, requestTarget, rewriteOrigins } from './standin';

const enc = new TextEncoder();
let n = 0;
const e = (method: string, url: string, status: number, body?: string, mime = 'text/html', resHeaders: [string, string][] = [], extra: Partial<WebEntry> = {}): WebEntry => {
  const u = new URL(url);
  return { n: ++n, source: 't', method, url, scheme: u.protocol.slice(0, -1), host: u.host, path: u.pathname, query: [], status, reqHeaders: [], resHeaders: [['Content-Type', mime], ...resHeaders], resBody: body === undefined ? undefined : { size: body.length, mime, text: body }, ...extra };
};
const entries = [
  e('GET', 'https://shop.example/', 200, '<a href="https://shop.example/about">x</a><script src="//cdn.example/app.js"></script>', 'text/html', [['Content-Encoding', 'gzip'], ['Content-Security-Policy', "default-src 'self'"], ['Set-Cookie', 'sid=1; Domain=shop.example; Secure; HttpOnly; SameSite=None']], { resourceType: 'Document' }),
  e('GET', 'https://cdn.example/app.js', 200, 'fetch("https:\\/\\/shop.example\\/api\\/v1\\/items?page=1"); new WebSocket("wss://shop.example/live")', 'application/javascript'),
  e('GET', 'https://shop.example/api/v1/items?page=1&size=10', 200, '{"page":1}', 'application/json'),
  e('GET', 'https://shop.example/api/v1/items?page=2&size=10', 200, '{"page":2}', 'application/json'),
  e('GET', 'https://shop.example/api/v1/items/42', 200, '{"id":42}', 'application/json'),
  e('GET', 'https://shop.example/poll', 200, '{"n":1}', 'application/json'),
  e('GET', 'https://shop.example/poll', 200, '{"n":2}', 'application/json'),
  e('POST', 'https://shop.example/api/v1/cart', 201, '{"ok":true}', 'application/json'),
  e('GET', 'https://shop.example/old', 301, undefined, 'text/html', [['Location', 'https://shop.example/']]),
  e('GET', 'https://shop.example/docs/', 200, 'docs', 'text/html'),
  e('GET', 'https://shop.example/big.png', 200, undefined, 'image/png', [], { resBody: { size: 9, mime: 'image/png', note: 'the body was not saved in the recording' } }),
  e('GET', 'https://shop.example/broken', 0, undefined, 'text/html', [], { status: undefined, error: 'net::ERR_FAILED' }),
  e('GET', 'wss://shop.example/live', 101, undefined, 'text/plain', [], { messages: [{ dir: 'received', text: 'hi', size: 2 }] }),
];
const bodyOf = (x: WebEntry) => (x.resBody?.text !== undefined && !x.resBody.note ? enc.encode(x.resBody.text) : undefined);
const { file, bodies } = buildStandin(entries, 'test', bodyOf);

describe('stand-in', () => {
  it('builds answers, routes and notes', () => {
    expect(file.mainOrigin).toBe('https://shop.example');
    expect(file.origins).toEqual(['https://shop.example', 'https://cdn.example']);
    expect(file.answers).toHaveLength(11);
    expect(file.skipped.map((s) => s.why)).toEqual(['failed when recorded: net::ERR_FAILED', 'WebSocket (messages are listed in the recording, not played back)']);
    expect(file.answers.find((a) => a.path === '/big.png')?.noBody).toMatch(/not saved/);
    expect(file.answers.find((a) => a.path === '/old')?.noBody).toBeUndefined();
    expect(bodies.filter(Boolean)).toHaveLength(9);
    expect(file.routes.find((r) => r.template === '/api/v1/items/{n}')?.answers).toBe(1);
  });
  it('matches exact, closest query, repeats in order, other site, template, page fallback, none', () => {
    const seen = new Map<string, number>();
    expect(findAnswer(file, 'GET', '/api/v1/items?size=10&page=2', seen)).toMatchObject({ how: 'exact', answer: { query: 'page=2&size=10' } });
    expect(findAnswer(file, 'GET', '/api/v1/items?page=2', seen)).toMatchObject({ how: 'closest query', answer: { query: 'page=2&size=10' } });
    expect(findAnswer(file, 'GET', '/poll', seen)?.answer.entry).toBe(entries[5].n);
    expect(findAnswer(file, 'GET', '/poll', seen)?.answer.entry).toBe(entries[6].n);
    expect(findAnswer(file, 'GET', '/poll', seen)?.answer.entry).toBe(entries[6].n);
    expect(findAnswer(file, 'GET', '/app.js', seen)).toMatchObject({ how: 'other origin' });
    expect(findAnswer(file, 'GET', '/__origin/cdn.example/app.js', seen)).toMatchObject({ how: 'exact', answer: { origin: 'https://cdn.example' } });
    expect(findAnswer(file, 'GET', '/api/v1/items/7', seen)).toMatchObject({ how: 'path template', answer: { path: '/api/v1/items/42' } });
    expect(findAnswer(file, 'HEAD', '/docs/index.html', seen)).toMatchObject({ how: 'page fallback' });
    expect(findAnswer(file, 'POST', '/api/v1/cart', seen)?.answer.status).toBe(201);
    expect(findAnswer(file, 'DELETE', '/api/v1/cart', seen)).toBeNull();
    expect(requestTarget(file, '/__origin/cdn.example/x?b=2&a=1')).toEqual({ origin: 'https://cdn.example', path: '/x', query: 'a=1&b=2' });
  });
  it('rewrites recorded addresses (plain, JSON-escaped, //, wss) to the stand-in', () => {
    const base = 'http://127.0.0.1:5000';
    expect(rewriteOrigins(new TextDecoder().decode(bodies[0]), file, base)).toBe('<a href="http://127.0.0.1:5000/about">x</a><script src="http://127.0.0.1:5000/__origin/cdn.example/app.js"></script>');
    expect(rewriteOrigins(new TextDecoder().decode(bodies[1]), file, base)).toBe('fetch("http:\\/\\/127.0.0.1:5000\\/api\\/v1\\/items?page=1"); new WebSocket("ws://127.0.0.1:5000/live")');
    expect(rewriteOrigins('https://shop.example.evil.com/ https://shop.examplex/', file, base)).toBe('https://shop.example.evil.com/ https://shop.examplex/');
  });
  it('drops transport and HTTPS-only headers, fixes cookies and redirects', () => {
    const h = answerHeaders(file.answers[0], file, 'http://127.0.0.1:5000', true);
    expect(h.map(([k]) => k.toLowerCase())).toEqual(['content-type', 'set-cookie']);
    expect(h[1][1]).toBe('sid=1; HttpOnly');
    expect(answerHeaders(file.answers.find((a) => a.path === '/old')!, file, 'http://127.0.0.1:5000', true)).toContainEqual(['Location', 'http://127.0.0.1:5000/']);
  });
});

describe('what a capture only noted (not the site\'s own)', () => {
  const har = (url: string, content: object, type = 'document') => ({ startedDateTime: '2026-01-01T00:00:00Z', _resourceType: type, request: { method: 'GET', url, headers: [] }, response: { status: 200, headers: [], content } });
  const text = JSON.stringify({ log: { entries: [har('https://ads.example/api/x', { size: 0, mimeType: 'text/html', comment: THEIRS }), har('https://shop.example/', { size: 2, mimeType: 'text/html', text: 'hi' }), har('https://shop.example/a.js', { size: 0, mimeType: 'text/javascript', comment: THEIRS }, 'script'), har('https://shop.example/a.js', { size: 1, mimeType: 'text/javascript', text: 'a' }, 'script')] } });
  it('is not played back, not counted as the site\'s API and not made a screen', async () => {
    const rec = await readWebRecording(new TextEncoder().encode(text), 'network.har');
    expect(rec.entries[0].resBody?.note).toBe(THEIRS);
    const { file } = buildStandin(rec.entries, 't', (x) => x.resBody?.bytes ?? (x.resBody?.text === undefined ? undefined : new TextEncoder().encode(x.resBody.text)));
    expect(file.answers.map((a) => [a.entry, a.bodyBytes])).toEqual([[2, 2], [4, 1]]);
    expect(file.mainOrigin).toBe('https://shop.example');
    expect(file.skipped.map((x) => x.why)).toEqual([THEIRS, THEIRS]);
    expect(findAnswer(file, 'GET', '/__origin/ads.example/api/x')).toBeNull();
    expect(apiSurface(rec.entries).flatMap((r) => r.origin)).not.toContain('https://ads.example');
    expect(harRequests(text, 'network.har').requests.map((r) => r.url)).toEqual(['https://shop.example/', 'https://shop.example/a.js']);
  });
});
