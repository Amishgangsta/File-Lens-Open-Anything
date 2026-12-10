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
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCase, addTarget, evidence, runRecipe } from '../core/case';
import { findRecipe } from '../core/recipes';
import { scanText, mask } from '../plugins/secrets-scan';
import { registerBuiltins } from '../plugins/index';

registerBuiltins();
const tmp = () => mkdtempSync(join(tmpdir(), 'deeplens-p1-'));

function wheel(path: string, files: Record<string, string>) {
  const py = 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1],"w")\nfor n,c in json.loads(sys.argv[2]).items(): z.writestr(n,c)\nz.close()';
  execFileSync('python3', ['-I', '-c', py, path, JSON.stringify(files)]);
}

test('secrets: known key shapes found, values masked, placeholders ignored', () => {
  const fake = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  const hits = scanText(`aws = "${fake}"\npassword = "changeme-placeholder"\napi_key: "s3cr3t-value-123456"\n-----BEGIN RSA PRIVATE KEY-----`, 'x');
  const ids = hits.map((h) => h.rule.id).sort();
  assert.deepEqual(ids, ['assignment', 'aws', 'private-key']);
  assert.equal(mask(fake), 'AKIA…OP (20 chars)');
});

test('an Anthropic key is reported once, not also as OpenAI-style', () => {
  const hits = scanText('k = "sk-ant-' + 'x'.repeat(40) + '"', 'x');
  assert.deepEqual(hits.map((h) => h.rule.id), ['anthropic']);
});

test('release-check on a wheel: package details, secret found in shipped file, release vs source differences', async () => {
  const dir = tmp(), w = join(tmp(), 'demo-1.0-py3-none-any.whl'), repo = tmp();
  wheel(w, {
    'demo/__init__.py': 'VERSION = "1.0"\n',
    'demo/cli.py': 'TOKEN = "' + 'ghp_' + 'a'.repeat(36) + '"\n',
    'demo/extra.py': 'print("not in source")\n',
    'demo-1.0.dist-info/METADATA': 'Metadata-Version: 2.1\nName: demo\nVersion: 1.0\nRequires-Dist: httpx>=0.28\n\nlong description',
    'demo-1.0.dist-info/entry_points.txt': '[console_scripts]\ndemo = demo.cli:main\n',
  });
  mkdirSync(join(repo, 'src', 'demo'), { recursive: true });
  writeFileSync(join(repo, 'src', 'demo', '__init__.py'), 'VERSION = "1.0"\n');
  writeFileSync(join(repo, 'src', 'demo', 'cli.py'), 'TOKEN = os.environ["TOKEN"]\n');
  writeFileSync(join(repo, 'src', 'demo', 'unused.py'), '');
  createCase(dir, 't');
  await addTarget(dir, w);
  await runRecipe(dir, findRecipe('release-check')!, 'demo', { 'source-compare': { repo } });
  const obs = evidence(dir).map((e) => `${e.plugin}|${e.observation}`).join('\n');
  assert.match(obs, /python-package\|demo 1\.0/);
  assert.match(obs, /Installs command "demo"/);
  assert.match(obs, /secrets-scan\|GitHub token: ghp_…aa \(40 chars\)/);
  assert.match(obs, /1 shipped files identical, 1 different, 1 only in the release, 1 in source package folders but not shipped/);
  assert.match(obs, /differs from source: demo\/cli\.py/);
  assert.match(obs, /only in the release.*\n?.*demo\/extra\.py|not found in source: demo\/extra\.py/);
  assert.doesNotMatch(obs, /a{36}/, 'full secret must never be stored');
});
