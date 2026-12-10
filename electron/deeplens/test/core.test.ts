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
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCase, addTarget, evidence, timeline, checkIntegrity, targets, runRecipe } from '../core/case';
import { verifyCustody } from '../core/custody';
import { findRecipe } from '../core/recipes';
import { readZip } from '../plugins/zip-entries';
import { registerBuiltins } from '../plugins/index';

registerBuiltins();
const tmp = () => mkdtempSync(join(tmpdir(), 'deeplens-'));

/** Build a small ZIP with Python's zipfile (independent of our reader). */
function makeZip(path: string, files: Record<string, string>, when = '(2025, 5, 22, 20, 4, 30)') {
  const py = `import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1],'w')\nfor n,c in json.loads(sys.argv[2]).items():\n  i=zipfile.ZipInfo(n,date_time=${when}); z.writestr(i,c)\nz.close()`;
  execFileSync('python3', ['-I', '-c', py, path, JSON.stringify(files)]);
}

test('intake copies read-only, hashes match, custody chain verifies', async () => {
  const dir = tmp(), src = join(tmp(), 'note.txt');
  writeFileSync(src, 'hello');
  createCase(dir, 't');
  const r = await addTarget(dir, src);
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0].ref.sha256, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  assert.equal(statSync(r.added[0].casePath).mode & 0o222, 0, 'case copy must be read-only');
  assert.equal((await addTarget(dir, src)).added.length, 0, 'same file twice is skipped');
  const v = await checkIntegrity(dir);
  assert.ok(v.custody.ok && v.files.every((f) => f.ok));
});

test('custody log: a changed line is caught', async () => {
  const dir = tmp(), src = join(tmp(), 'a.bin');
  writeFileSync(src, 'x');
  createCase(dir, 't');
  await addTarget(dir, src);
  const log = join(dir, 'custody.jsonl');
  const lines = readFileSync(log, 'utf8').split('\n');
  lines[1] = lines[1].replace('"intake"', '"intake-edited"');
  writeFileSync(log, lines.join('\n'));
  const v = verifyCustody(log);
  assert.equal(v.ok, false);
  assert.match(v.problem!, /line 2/);
});

test('changed case copy is caught by integrity check', async () => {
  const dir = tmp(), src = join(tmp(), 'b.bin');
  writeFileSync(src, 'original');
  createCase(dir, 't');
  const { added } = await addTarget(dir, src);
  chmodSync(added[0].casePath, 0o644);
  writeFileSync(added[0].casePath, 'tampered');
  const v = await checkIntegrity(dir);
  assert.equal(v.files[0].ok, false);
});

test('zip reader matches Python zipfile, flags files that should not ship, adds timeline', async () => {
  const dir = tmp(), z = join(tmp(), 'app.whl');
  makeZip(z, { 'pkg/__init__.py': '', 'pkg/.env': 'KEY=1', 'pkg-1.0.dist-info/WHEEL': 'x', 'signing.jks': 'k' });
  assert.deepEqual(readZip(z).entries.map((e) => e.name).sort(), ['pkg-1.0.dist-info/WHEEL', 'pkg/.env', 'pkg/__init__.py', 'signing.jks']);
  createCase(dir, 't');
  await addTarget(dir, z);
  const ev = evidence(dir);
  assert.ok(ev.some((e) => e.operation === 'package-kind' && e.observation.startsWith('Python wheel')));
  const bad = ev.filter((e) => e.operation === 'should-not-ship').map((e) => e.observation).join('\n');
  assert.match(bad, /pkg\/\.env/);
  assert.match(bad, /signing\.jks/);
  assert.ok(timeline(dir).some((e) => e.when === '2025-05-22T20:04:30.000Z'));
});

test('fixed 1980 entry times are reported as meaningless, not put on the timeline', async () => {
  const dir = tmp(), z = join(tmp(), 'repro.zip');
  makeZip(z, { 'a.txt': '1', 'b.txt': '2' }, '(1980, 1, 1, 0, 0, 0)');
  createCase(dir, 't');
  await addTarget(dir, z);
  assert.ok(evidence(dir).some((e) => e.operation === 'entry-times'));
  assert.ok(!timeline(dir).some((e) => e.plugin === 'zip-entries'));
});

test('recipe re-run gives the same evidence ids (repeatable)', async () => {
  const dir = tmp(), z = join(tmp(), 'r.zip');
  makeZip(z, { 'x.py': 'print(1)' });
  createCase(dir, 't');
  await addTarget(dir, z);
  const before = evidence(dir).length;
  const recipe = findRecipe('release-check')!;
  await runRecipe(dir, recipe, targets(dir)[0].ref.sha256.slice(0, 8));
  assert.equal(evidence(dir).length, before);
});
