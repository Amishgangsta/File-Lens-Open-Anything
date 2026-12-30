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
import { test, vi } from 'vitest';

// Drive images, unpacking and virus scans are slow when the whole suite runs at once.
vi.setConfig({ testTimeout: 300_000 });
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEEP_LENS_REFUSED, startUi } from '../ui/server';
import { registerBuiltins } from '../plugins/index';
import { createCase } from '../core/case';
registerBuiltins();

test('desktop app: needs its key, refuses path tricks, creates a case', async () => {
  const { link, close } = await startUi({ root: mkdtempSync(join(tmpdir(), 'dl-ui-')), open: false });
  const u = new URL(link), key = u.searchParams.get('key')!, base = `${u.origin}/api`;
  assert.equal((await fetch(`${base}/cases`)).status, 403);
  const h = { 'x-deeplens-key': key, 'content-type': 'application/json' };
  const bad = await fetch(`${base}/case?case=..%2F..%2Fetc`, { headers: h });
  assert.equal(bad.status, 400);
  const made = await fetch(`${base}/new`, { method: 'POST', headers: h, body: JSON.stringify({ case: 'demo', title: 'Demo' }) });
  assert.equal((await made.json()).name, 'Demo');
  const cases = await (await fetch(`${base}/cases`, { headers: h })).json();
  assert.equal(cases[0].dir, 'demo');
  const page = await (await fetch(link)).text();
  assert.match(page, /Deep <b>Lens<\/b>/);
  assert.ok(!page.includes('__KEY__'));
  close();
});

test('in Clean room it answers nothing but its page, also when it is already open, and goes on in Deep', async () => {
  const was = process.env.XDG_CONFIG_HOME, cfg = mkdtempSync(join(tmpdir(), 'dl-clean-')), mode = (m: string) => writeFileSync(join(cfg, 'filelens', 'filelens-settings.json'), JSON.stringify({ readMode: m }));
  process.env.XDG_CONFIG_HOME = cfg; mkdirSync(join(cfg, 'filelens')); mode('deep');
  const { link, close } = await startUi({ root: mkdtempSync(join(tmpdir(), 'dl-ui3-')), open: false });
  try {
    const base = link.split('/?')[0] + '/api', h = { 'x-deeplens-key': new URL(link).searchParams.get('key')! }, get = (p: string) => fetch(`${base}/${p}`, { headers: h });
    assert.equal((await get('cases')).status, 200); mode('clean');
    for (const p of ['cases', 'meta', 'case?case=x', 'jobs', 'drives', 'nothing-of-the-kind']) { const r = await get(p); assert.equal(r.status, 403, p); assert.equal((await r.json()).error, DEEP_LENS_REFUSED); }
    assert.equal((await fetch(link)).status, 200);
    mode('deep'); assert.equal((await get('cases')).status, 200);
  } finally { close(); if (was === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was; }
});

test('desktop app drive copying: lists drives, refuses the system drive, non-drives and requests without the key', async () => {
  const { link, close } = await startUi({ root: mkdtempSync(join(tmpdir(), 'dl-ui2-')), open: false });
  try {
    const base = link.split('/?')[0] + '/api', key = new URL(link).searchParams.get('key')!;
    const h = { 'x-deeplens-key': key, 'content-type': 'application/json' };
    await fetch(`${base}/new`, { method: 'POST', headers: h, body: JSON.stringify({ case: 'd', title: 'D' }) });
    assert.equal((await fetch(`${base}/drives`)).status, 403, 'no key, no drive list');
    const d = await (await fetch(`${base}/drives`, { headers: h })).json();
    assert.ok(Array.isArray(d.drives) && typeof d.free === 'number');
    const sys = d.drives.find((x: { system: boolean }) => x.system);
    if (sys) {
      const r = await fetch(`${base}/image`, { method: 'POST', headers: h, body: JSON.stringify({ case: 'd', device: sys.path }) });
      assert.equal(r.status, 400); assert.match((await r.json()).error, /running system/);
    }
    const r2 = await fetch(`${base}/image`, { method: 'POST', headers: h, body: JSON.stringify({ case: 'd', device: '/etc/passwd' }) });
    assert.match((await r2.json()).error, /not an attached drive/);
    const r3 = await fetch(`${base}/image`, { method: 'POST', body: JSON.stringify({ case: 'd', device: '/dev/sda' }) });
    assert.equal(r3.status, 403, 'no key, no copying');
    assert.deepEqual(await (await fetch(`${base}/jobs`, { headers: h })).json(), []);
  } finally { close(); }
});

test('Deep Lens saves new studies under Documents and respects explicit case folders', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dl-home-'));
  vi.stubEnv(process.platform === 'win32' ? 'USERPROFILE' : 'HOME', home);
  try {
    const custom = join(home, 'Chosen cases');
    const expected = join(home, 'Documents', 'DeepLens-cases');
    for (const root of [custom, undefined]) {
      const ui = await startUi({ root, open: false });
      try {
        const url = new URL(ui.link);
        const headers = { 'x-deeplens-key': url.searchParams.get('key')!, 'content-type': 'application/json' };
        const meta = await (await fetch(url.origin + '/api/meta', { headers })).json();
        assert.equal(meta.root, root ?? expected);
        const made = await fetch(url.origin + '/api/new', { method: 'POST', headers, body: JSON.stringify({ case: 'Example' }) });
        assert.equal(made.status, 200);
        assert.ok(existsSync(join(root ?? expected, 'Example', 'case.json')));
        if (root) assert.ok(!existsSync(expected));
        assert.ok(!existsSync(join(home, 'DeepLens-cases')));
      } finally { ui.close(); }
    }
  } finally { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); }
});

test('same-named previous and new studies stay separate, even after restart', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dl-both-'));
  vi.stubEnv(process.platform === 'win32' ? 'USERPROFILE' : 'HOME', home);
  try {
    const old = join(home, 'DeepLens-cases', 'demo');
    createCase(old, 'Earlier study');
    const custody = readFileSync(join(old, 'custody.jsonl'));
    const current = join(home, 'Documents', 'DeepLens-cases');
    for (const phase of ['create', 'restart', 'custom']) {
      const ui = await startUi({ open: false, root: phase === 'custom' ? current : undefined });
      try {
        const url = new URL(ui.link);
        const headers = { 'x-deeplens-key': url.searchParams.get('key')!, 'content-type': 'application/json' };
        const get = (path: string) => fetch(url.origin + '/api/' + path, { headers });
        const make = (id: string) => fetch(url.origin + '/api/new', { headers, method: 'POST', body: JSON.stringify({ case: id, title: 'New study' }) });
        if (phase === 'create') {
          assert.deepEqual((await (await get('cases')).json()).map((c: { dir: string }) => c.dir), ['previous:demo']);
          assert.equal((await make('demo')).status, 200);
        }
        const list = await (await get('cases')).json();
        assert.equal(list.length, phase === 'custom' ? 1 : 2);
        assert.equal((await (await get('case?case=demo')).json()).info.name, 'New study');
        const earlier = await get('case?case=previous%3Ademo');
        if (phase === 'custom') assert.equal(earlier.status, 400);
        else {
          assert.equal(list[1].previous, true);
          assert.equal((await earlier.json()).info.name, 'Earlier study');
          assert.match(await (await fetch(ui.link)).text(), /Previous folder/);
        }
        assert.equal((await make('previous:other')).status, 400);
        assert.equal((await get('case?case=previous%3A..%2Fdemo')).status, 400);
      } finally { ui.close(); }
    }
    assert.deepEqual(readFileSync(join(old, 'custody.jsonl')), custody);
    assert.ok(!existsSync(join(home, 'DeepLens-cases', 'other')));
  } finally { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); }
});
