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
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseApk } from '../features/apk-lens/lib/parseApk';
import { address, captureResult, explainLayer, explainWebItem, fill, scanLabel, webLayout } from './inspection';
import type { CapturedPage, WebsiteCapture } from '../core/website';

describe('inspection events and labels', () => {
  it('uses only observed paths and waits for the decoder', async () => {
    const zip = new JSZip();
    zip.file('classes17.dex', 'bad code');
    zip.file('classes23.dex', 'bad code');
    const file = new File([await zip.generateAsync({type: 'arraybuffer'})], 'sample.apk');
    const seen: string[] = [];
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { reached = resolve; });
    const pending = parseApk(file, async step => {
      if (step.kind !== 'code') return;
      seen.push(step.path!);
      if (seen.length === 1) { reached(); await gate; }
    });
    await started;
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(seen).toEqual(['classes17.dex']);
    release();
    const report = await pending;
    expect(seen).toEqual(['classes17.dex', 'classes23.dex']);
    expect(report.dex.decodedFiles.every(d => d.status !== 'decoded')).toBe(true);
    expect(explainLayer(seen[0])).toContain('number 17');
    expect(explainLayer('assets/')).not.toContain('DEX');
    expect(explainLayer('unknown.bin')).not.toContain('decoded');
  });
  it('never adds a missing capture file or query string', () => {
    const capture: WebsiteCapture = {
      startUrl: 'https://example.test/', startedAt: '', finishedAt: '', options: {maxPages: 1, maxDepth: 0},
      pages: [], requests: [], cookies: [], folder: '', notVisited: [],
      scripts: [{file:'scripts/shop.js', url: 'https://example.test/shop.js', bytes: 2, secrets: []}]
    };
    const urls = ['https://example.test/store?private=yes#cart'];
    const view = webLayout(capture, urls);
    if (view?.kind !== 'parts') throw Error('Missing web layout');
    expect(view.web).toBe(true);
    expect(view.parts.map(p => p.name)).toEqual(['example.test/store', 'scripts/shop.js']);
    capture.network = { file:'requests.har', entries:3, bodies:2, notSaved:1 };
    const next = webLayout(capture, urls);
    expect(next?.kind === 'parts' && next.parts[0].name).toBe('requests.har');
    expect(explainLayer('requests.har')).toContain('HTTP Archive');
  });
  it('says whether something is a page, a saved file or only an address that was asked for', () => {
    expect(address('https://user:password@example.test/a?t=abc#frag')).toBe('example.test/a');
    expect(explainWebItem('page:example.test/store', 'example.test/store')).toMatch(/^A page File Lens found/);
    expect(explainWebItem('request:example.test/app.js', 'example.test/app.js')).toMatch(/does not mean the answer was saved.*JavaScript/);
    expect(explainWebItem('file:scripts/shop.js', 'scripts/shop.js')).toMatch(/^JavaScript/);
  });
  it('counts the page a scan is on as it stands, never as finished', () => {
    const at = (stage: string, done: number, total: number, page: string | undefined = 'https://example.test/') => scanLabel(stage, { stage, page, done, total });
    expect([at('Loading', 0, 1), at('Picture: tablet', 0, 3), at('Page done', 1, 3), at('Loading', 1, 3), at('Page failed', 3, 3)]).toEqual(['Loading · page 1 of 1', 'Picture: tablet · page 1 of 3', 'Page done · page 1 of 3', 'Loading · page 2 of 3', 'Page failed · page 3 of 3']);
    expect(scanLabel('Reading fonts', { stage: 'Reading fonts', done: 3, total: 3 })).toBe('Reading fonts'); // no page any more
  });
  it('says in the result what is missing, and reports nothing when no page worked', () => {
    const page = (more: Partial<CapturedPage> = {}) => ({ url: 'https://example.test/', screenshots: [], ...more }) as unknown as CapturedPage, of = (...pages: CapturedPage[]) => { const { state, label, reason } = captureResult({ pages } as unknown as WebsiteCapture); return [state, label, reason]; };
    expect(of(page())).toEqual(['ready', 'Report ready · 1 page', undefined]);
    expect(of(page(), page({ tabletError: 'timed out' }), page({ error: 'refused' }))).toEqual(['ready', 'Report ready · 2 pages · 1 could not be inspected · partial results: 1', undefined]);
    // one number for every step that gave no full result: on the pages that worked, and in the scan as a whole
    const missed: CapturedPage['missed'] = [{ step: 'layout', view: 'phone', why: 'x' }, { step: 'controls', why: 'x' }];
    expect(captureResult({ pages: [page({ missed, tabletError: 'timed out' }), page({ error: 'refused', missed })], missed: [{ step: 'fonts', why: 'x' }] } as unknown as WebsiteCapture).label).toBe('Report ready · 1 page · 1 could not be inspected · partial results: 4');
    expect(of(page({ error: 'refused' }), page({ error: 'later' }))).toEqual(['failed', 'No page could be inspected', 'refused']); expect(of()).toEqual(['failed', 'No page could be inspected', undefined]);
  });
  it('puts numbers and names into a sentence and leaves the rest alone', () => {
    expect(fill('{n} of {all}: {name} {other}', { n: 1234, all: 5, name: 'a.js' })).toBe(`${(1234).toLocaleString()} of 5: a.js {other}`);
    expect(fill('{page}', { page: '{n}' })).toBe('{n}');
  });
});
