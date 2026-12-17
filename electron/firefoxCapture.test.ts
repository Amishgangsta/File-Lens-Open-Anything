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
import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ nativeImage: {} }));
vi.mock('puppeteer-core', () => ({ default: {} }));
import { guessType, harFrom } from './firefoxCapture';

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
