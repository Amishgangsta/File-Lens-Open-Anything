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
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { compare, diffFacets, type Facets } from './compare';

const require = createRequire(import.meta.url);
const asar = require('@electron/asar') as { createPackage: (src: string, dest: string) => Promise<void> };
const tmp = mkdtempSync(join(tmpdir(), 'fl-compare-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('diffFacets', () => {
  it('lists changed facts and added/removed items per part', () => {
    const f = (sha: string, facts: Record<string, string>, perms: string[]): Facets => ({ kind: 'apk', label: 'APK', name: sha, sha256: sha.repeat(64).slice(0, 64), facts, sets: { Permissions: perms } });
    const c = diffFacets(f('a', { Version: '1.0', Package: 'x' }, ['CAMERA', 'INTERNET']), f('b', { Version: '1.1', Package: 'x' }, ['INTERNET', 'READ_CONTACTS']));
    expect(c.facts).toEqual([{ label: 'Version', a: '1.0', b: '1.1' }]);
    expect(c.diffs).toEqual([{ facet: 'Permissions', added: ['READ_CONTACTS'], removed: ['CAMERA'], unchanged: 1 }]);
    expect(c.evidence[0].observation).toContain('added READ_CONTACTS');
  });
});

describe('real and built pairs', () => {
  it.skipIf(!existsSync('/usr/bin/dir'))('ls and dir differ only in build id', async () => {
    const c = await compare('/usr/bin/ls', '/usr/bin/dir');
    expect(c.sameKind).toBe(true);
    expect(c.identical).toBe(false);
    expect(c.facts.map((f) => f.label)).toEqual(['Build id']);
    expect(c.diffs.every((d) => !d.added.length && !d.removed.length)).toBe(true);
  }, 60_000);

  it('two versions of an Electron app: new IPC channel, Node integration turned on, version bump', async () => {
    const make = async (v: string, main: string) => {
      const src = join(tmp, `src-${v}`), app = join(tmp, `app-${v}`);
      mkdirSync(src, { recursive: true }); mkdirSync(join(app, 'resources'), { recursive: true });
      writeFileSync(join(src, 'package.json'), JSON.stringify({ name: 'demo', version: v, main: 'main.js' }));
      writeFileSync(join(src, 'main.js'), main);
      await asar.createPackage(src, join(app, 'resources', 'app.asar'));
      return app;
    };
    const v1 = await make('1.0.0', "ipcMain.handle('open', () => {}); app.on('ready', () => { session.setPermissionRequestHandler(() => {}); });");
    const v2 = await make('2.0.0', "ipcMain.handle('open', () => {}); ipcMain.handle('run-command', () => {}); new BrowserWindow({ webPreferences: { nodeIntegration: true } }); session.setPermissionRequestHandler(() => {});");
    const c = await compare(v1, v2);
    expect(c.facts.find((f) => f.label === 'App version')).toEqual({ label: 'App version', a: '1.0.0', b: '2.0.0' });
    expect(c.diffs.find((d) => d.facet === 'IPC channels')).toMatchObject({ added: ['run-command'], removed: [], unchanged: 1 });
    expect(c.diffs.find((d) => d.facet === 'Findings')?.added).toContain('Web pages can use Node.js (nodeIntegration: true)');
  });
});
