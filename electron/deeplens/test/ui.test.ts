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
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEEP_LENS_REFUSED, startUi } from '../ui/server';
import { registerBuiltins } from '../plugins/index';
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
