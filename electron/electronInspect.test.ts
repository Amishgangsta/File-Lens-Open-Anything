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
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { inspectElectronApp } from './electronInspect';
import { sample } from '../src/core/testSamples';

const require = createRequire(import.meta.url);
const asar = require('@electron/asar') as { createPackage: (src: string, dest: string) => Promise<void>; listPackage: (p: string, o?: unknown) => string[] };
const REA = sample('rea-desktop');
const tmp = mkdtempSync(join(tmpdir(), 'fl-electron-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('a small Electron app packed with @electron/asar', () => {
  it('reads package.json, finds risky settings, IPC channels and remote pages; skips node_modules', async () => {
    const src = join(tmp, 'src');
    mkdirSync(join(src, 'node_modules', 'lib'), { recursive: true });
    writeFileSync(join(src, 'package.json'), JSON.stringify({ name: 'demo', productName: 'Demo App', version: '1.2.3', main: 'main.js', dependencies: { lib: '1.0.0' } }));
    writeFileSync(join(src, 'main.js'), `const { app, BrowserWindow, ipcMain, shell } = require('electron');
      const w = new BrowserWindow({ webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false } });
      w.loadURL('https://example.com/app');
      ipcMain.handle('files:read', () => {}); ipcMain.on('open-link', (e, u) => shell.openExternal(u));`);
    writeFileSync(join(src, 'node_modules', 'lib', 'index.js'), 'module.exports = { webSecurity: false };');
    writeFileSync(join(src, 'renderer.js.map'), '{}');
    writeFileSync(join(src, 'config.js'), 'module.exports = { stripe: "sk_live_' + 'a'.repeat(24) + '", demo: { apiKey: "example-api-key-123" } };');
    const app = join(tmp, 'app');
    mkdirSync(join(app, 'resources'), { recursive: true });
    await asar.createPackage(src, join(app, 'resources', 'app.asar'));
    const r = inspectElectronApp(app);
    expect(r.packageJson).toMatchObject({ name: 'demo', productName: 'Demo App', version: '1.2.3', main: 'main.js', dependencies: ['lib'] });
    expect(r.files).toBe(5);
    const ids = r.findings.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(['node-integration', 'no-context-isolation', 'no-sandbox', 'remote-content', 'open-external', 'no-permission-handler', 'source-maps']));
    expect(ids).not.toContain('no-web-security'); // only in node_modules
    expect(r.code.ipcChannels).toEqual(['files:read', 'open-link']);
    expect(r.findings.find((f) => f.id === 'secrets')).toMatchObject({ severity: 'high' });
    expect(r.findings.find((f) => f.id === 'secrets')?.locations.join(' ')).toContain('sk_live_');
    expect(r.findings.find((f) => f.id === 'secrets-placeholder')?.locations.join(' ')).toContain('example-api-key');
    expect(r.code.remoteUrls).toEqual(['https://example.com/app']);
    expect(r.warnings.join(' ')).toContain('Electron program file was not found');
  });

  it('reads a bare app.asar file too', () => {
    const r = inspectElectronApp(join(tmp, 'app', 'resources', 'app.asar'));
    expect(r.packageJson?.name).toBe('demo');
  });
});

describe.skipIf(!existsSync(join(REA, 'resources', 'app.asar')))('a real installed Electron app', () => {
  it('matches @electron/asar\'s file list and @electron/fuses\' fuse states', () => {
    const r = inspectElectronApp(REA);
    const listed = asar.listPackage(join(REA, 'resources', 'app.asar'), { isPack: false });
    // listPackage lists folders and files; ours counts them separately.
    expect(r.files + r.folders).toBe(listed.length);
    expect(r.binary).toBe(join(REA, 'rea-agents'));
    expect(statSync(r.binary!).size).toBeGreaterThan(40 * 1024 * 1024);
    expect(r.fuses?.version).toBe(1);
    const state = Object.fromEntries(r.fuses!.fuses.map((f) => [f.name, f.state]));
    expect(state).toMatchObject({
      RunAsNode: 'enabled', EnableCookieEncryption: 'disabled', EnableNodeOptionsEnvironmentVariable: 'enabled', EnableNodeCliInspectArguments: 'enabled',
      EnableEmbeddedAsarIntegrityValidation: 'disabled', OnlyLoadAppFromAsar: 'disabled', LoadBrowserProcessSpecificV8Snapshot: 'disabled', GrantFileProtocolExtraPrivileges: 'enabled',
    });
    expect(r.electronVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(r.findings.map((f) => f.id)).toEqual(expect.arrayContaining(['fuse-run-as-node', 'fuse-integrity', 'secrets-placeholder']));
    // Its 14 credential-like values are all test fixtures ("local-fixture-key" in scripts/verify-*.mjs).
    expect(r.findings.find((f) => f.id === 'secrets')).toBeUndefined();
  });
});
