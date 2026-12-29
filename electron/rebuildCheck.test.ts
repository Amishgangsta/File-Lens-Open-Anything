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
import { describe, it, expect, afterAll } from 'vitest';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { checkBuild, parseFeatures, serveStatic } from './rebuildCheck';
import { sample } from '../src/core/testSamples';

const STUDIO = sample('studio-73');
const tmp = mkdtempSync(join(tmpdir(), 'fl-check-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const get = (url: string) => new Promise<{ status: number; body: string }>((ok, fail) => {
  request(url, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => ok({ status: res.statusCode ?? 0, body: b })); }).on('error', fail).end();
});

describe('parseFeatures', () => {
  it('reads status columns in any table and classifies them', () => {
    const rows = parseFeatures('| Feature | Status | Where |\n|---|---|---|\n| Chat | **Built** | src/chat.tsx |\n| Payments | Stand-in | src/pay.tsx |\n| Calls | Not built | — |\n\ntext\n\n| Screen | State |\n|--|--|\n| Home | done |');
    expect(rows.map((r) => [r.feature, r.status])).toEqual([['Chat', 'built'], ['Payments', 'stand-in'], ['Calls', 'not built'], ['Home', 'built']]);
    expect(rows[0].where).toBe('src/chat.tsx');
  });

  // 91 rows say exactly "Built", plus one "Built (local only)"; 29 say "Stand-in", plus one "Stand-in / Built".
  it.skipIf(!existsSync(join(STUDIO, 'FEATURES.md')))('classifies all 141 rows of the Studio 73 build', () => {
    const rows = parseFeatures(readFileSync(join(STUDIO, 'FEATURES.md'), 'utf8'));
    const n = (s: string) => rows.filter((r) => r.status === s).length;
    expect([n('built'), n('stand-in'), n('not built'), n('other')]).toEqual([92, 30, 19, 0]);
  });
});

describe('serveStatic', () => {
  it('serves files, falls back to index.html, and refuses paths outside the folder', async () => {
    const root = join(tmp, 'site');
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'index.html'), '<h1>home</h1>');
    writeFileSync(join(root, 'assets', 'a.js'), 'x=1');
    writeFileSync(join(tmp, 'secret.txt'), 'secret');
    const { server, url } = await serveStatic(root);
    try {
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      expect((await get(url + 'assets/a.js')).body).toBe('x=1');
      expect((await get(url + 'some/route')).body).toBe('<h1>home</h1>');
      const escape = await get(url + '..%2Fsecret.txt');
      expect(escape.body).not.toBe('secret');
    } finally { server.close(); }
  });
});

describe.skipIf(!existsSync(join(STUDIO, 'app', 'node_modules')))('checkBuild on a copy of Studio 73', () => {
  it('builds it, finds dist/index.html, counts features and writes CHECK.json', async () => {
    const copy = join(tmp, 'studio-73');
    cpSync(STUDIO, copy, { recursive: true });
    rmSync(join(copy, 'app', 'dist'), { recursive: true, force: true });
    const stages: string[] = [];
    const r = await checkBuild(copy, { onProgress: (s) => stages.push(s) });
    expect(r.build?.ok).toBe(true);
    expect(r.install).toBeUndefined();
    expect(r.outputDir).toBe(join(copy, 'app', 'dist'));
    expect(r.featureCounts).toEqual({ built: 92, 'stand-in': 30, 'not built': 19, other: 0 });
    expect(r.problems).toEqual([]);
    expect(JSON.parse(readFileSync(join(copy, 'CHECK.json'), 'utf8')).build.ok).toBe(true);
    expect(stages).toEqual(['Building (npm run build)']);
  }, 300_000);
});

describe('layout comparison in the build check', () => {
  it('pairs the original page with the copy screen and writes exact fixes', async () => {
    const { compareWithOriginal } = await import('./rebuildCheck');
    const { mkdtempSync, mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'fl-layout-'));
    const orig = JSON.parse(readFileSync(join(__dirname, '..', 'src', 'core', 'testdata', 'layout', 'test-page.desktop.layout.json'), 'utf8'));
    mkdirSync(join(dir, 'reference'));
    writeFileSync(join(dir, 'reference', 'page-1-desktop.layout.json'), JSON.stringify(orig));
    const copy = structuredClone(orig);
    copy.elements.find((e: { tag: string }) => e.tag === 'button').y += 585;
    writeFileSync(join(dir, 'copy.layout.json'), JSON.stringify(copy));
    const capture = { pages: [{ url: 'http://127.0.0.1:5000/#/', screenshots: [{ view: 'desktop', width: 1366, height: 900, file: join(dir, 'copy.png'), layoutFile: join(dir, 'copy.layout.json') }] }] };
    const r = compareWithOriginal(dir, capture as never)!;
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0]).toMatchObject({ original: 'page-1-desktop', view: 'desktop', copyUrl: 'http://127.0.0.1:5000/#/' });
    expect(r.pages[0].differences[0].fix).toBe('move 585px up');
    expect(r.markdown).toContain('move 585px up');
  });
  it('says what could not be compared instead of finding no fault in it', async () => {
    const { compareWithOriginal } = await import('./rebuildCheck'), dir = mkdtempSync(join(tmp, 'gaps-')), at = (n: string) => join(dir, n);
    const orig = JSON.parse(readFileSync(join(__dirname, '..', 'src', 'core', 'testdata', 'layout', 'test-page.desktop.layout.json'), 'utf8'));
    const row = { x: 0, y: 100, w: 800, h: 200, mechanism: 'scrolls', direction: 'left', stepPx: 200, stepMs: 300, everyMs: 2000, backToStart: true };
    mkdirSync(at('reference')); writeFileSync(at('reference/page-1-desktop.layout.json'), JSON.stringify({ ...orig, movingRows: [row], textLines: [{ text: 'Hello', x: 0, y: 0, w: 10, h: 10 }] })); writeFileSync(at('reference/page-1-desktop.plain.png'), 'x');
    writeFileSync(at('copy.layout.json'), JSON.stringify({ ...orig, movingRows: undefined, textLines: undefined, missed: ['movingRows', 'textLines'] }));
    const capture = { pages: [{ url: 'http://127.0.0.1:5000/#/', screenshots: [{ view: 'desktop', width: 1366, height: 900, file: at('copy.png'), layoutFile: at('copy.layout.json') }] }] };
    const r = compareWithOriginal(dir, capture as never, { load: () => null, sideBySide: () => false })!;
    expect(r.pages[0].movement).toBeUndefined(); expect(r.markdown).toContain('- Not compared: it could not be measured on the copy.'); expect(r.markdown).not.toContain('The copy has no row there that moves by itself');
    expect(r.markdown).toContain('- Not compared: the lines of text could not be measured on the copy.'); expect(r.markdown).toContain('- Not compared: there is no usable picture without images of the copy.');
  });
});
