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
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { exportBundle, verifyBundle } from './envBundle';

const dir = mkdtempSync(join(tmpdir(), 'fl-bundle-'));
const ent = (url: string, mime: string, text: string, type = 'fetch') => ({ startedDateTime: '2026-12-07T10:00:00.000Z', time: 5, request: { method: 'GET', url, httpVersion: 'HTTP/1.1', headers: [], queryString: [], cookies: [], headersSize: -1, bodySize: 0 }, response: { status: 200, statusText: 'OK', httpVersion: 'HTTP/1.1', headers: [{ name: 'content-type', value: mime }], cookies: [], content: { size: text.length, mimeType: mime, text }, redirectURL: '', headersSize: -1, bodySize: -1 }, cache: {}, timings: { send: 0, wait: 5, receive: 0 }, _resourceType: type });
const cap = join(dir, 'shop-capture'); mkdirSync(cap);
writeFileSync(join(cap, 'network.har'), JSON.stringify({ log: { version: '1.2', creator: { name: 't', version: '1' }, pages: [], entries: [
  ent('https://shop.example/', 'text/html', '<h1>Shop</h1><script src="https://cdn.example/app.js"></script>', 'document'),
  ent('https://cdn.example/app.js', 'application/javascript', 'fetch("https://shop.example/api/orders/9")', 'script'),
  ent('https://shop.example/api/orders/9', 'application/json', '{"id":9}'),
] } }));
writeFileSync(join(cap, 'capture.json'), JSON.stringify({ startUrl: 'https://shop.example/', startedAt: '2026-12-07T10:00:00Z', finishedAt: '2026-12-07T10:00:05Z', options: { maxPages: 1, maxDepth: 0 }, pages: [{ url: 'https://shop.example/', title: 'Shop', forms: [], buttons: [], navLinks: [] }], requests: [], scripts: [], cookies: [], notVisited: [] }));
writeFileSync(join(cap, 'page-01-desktop.png'), 'png');
const freePort = () => new Promise<number>((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
const hasPython = (() => { try { return execFileSync('python3', ['--version']).length > 0; } catch { return false; } })();

describe('environment bundles', () => {
  let folder = '', zip = '';
  it('exports capture, stand-in, tasks, manifest, run.py and a ZIP', async () => {
    const r = await exportBundle(cap, { out: join(dir, 'out'), name: 'shop' }); folder = r.folder; zip = r.zip!;
    expect(r).toMatchObject({ site: 'https://shop.example/', ledgers: [] });
    const v = await verifyBundle(folder); expect(v.ok).toBe(true);
    expect(v.manifest.files.map((f) => f.path)).toEqual(expect.arrayContaining(['run.py', 'README.txt', 'tasks.json', 'capture/capture.json', 'capture/network.har', 'capture/page-01-desktop.png', 'standin/standin.json']));
    const z = await JSZip.loadAsync((await import('node:fs')).readFileSync(zip)); expect(Object.keys(z.files)).toContain('shop/run.py');
    expect((await verifyBundle(zip)).ok).toBe(true);
  });
  it.runIf(hasPython)('run.py plays the site with Python alone, rewriting addresses like File Lens', async () => {
    const port = await freePort(); const p = spawn('python3', [join(folder, 'run.py'), '--port', String(port)], { stdio: 'ignore' });
    try {
      const base = `http://127.0.0.1:${port}`; let page = '';
      for (let i = 0; i < 50 && !page; i++) { try { page = await (await fetch(`${base}/`)).text(); } catch { await new Promise((r) => setTimeout(r, 100)); } }
      expect(page).toBe(`<h1>Shop</h1><script src="${base}/__origin/cdn.example/app.js"></script>`);
      expect(await (await fetch(`${base}/__origin/cdn.example/app.js`)).text()).toBe(`fetch("${base}/api/orders/9")`);
      const t = await fetch(`${base}/api/orders/12`); expect(t.headers.get('x-filelens-standin')).toMatch(/^path template/); expect(await t.json()).toEqual({ id: 9 });
      expect((await fetch(`${base}/nope`)).status).toBe(404);
    } finally { p.kill(); }
  });
  it('finds missing, changed and smuggled files', async () => {
    appendFileSync(join(folder, 'standin', 'standin.json'), ' '); rmSync(join(folder, 'tasks.json'));
    const v = await verifyBundle(folder); expect(v).toMatchObject({ ok: false, missing: ['tasks.json'], changed: ['standin/standin.json'] });
    const z = new JSZip(); z.file('MANIFEST.json', '{}'); z.file('../evil.txt', 'x'); writeFileSync(join(dir, 'evil.zip'), await z.generateAsync({ type: 'nodebuffer' }));
    await expect(verifyBundle(join(dir, 'evil.zip'))).rejects.toThrow();
  });
});
