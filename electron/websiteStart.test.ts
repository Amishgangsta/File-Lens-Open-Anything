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
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ windows: 0, destroyed: 0, sessions: 0, tabs: 0 }));
vi.mock('electron', () => {
  class BrowserWindow {
    webContents = { setFrameRate() {}, on() {}, setWindowOpenHandler() {}, setAudioMuted() {}, loadURL: async () => { throw new Error('no graphics'); }, debugger: { on() {}, attach() {}, detach() {}, sendCommand: async () => ({}) } };
    constructor() { seen.windows++; }
    destroy() { seen.destroyed++; }
  }
  return { BrowserWindow, nativeImage: {}, session: { fromPartition: () => { seen.sessions++; return { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {}, clearStorageData: async () => {}, webRequest: { onBeforeRequest() {}, onSendHeaders() {}, onCompleted() {}, onBeforeRedirect() {}, onErrorOccurred() {} } }; } } };
});
vi.mock('puppeteer-core', () => ({ default: { connect: async () => ({ connected: true, on() {}, createBrowserContext: async () => { seen.tabs++; throw new Error('no tab'); }, defaultBrowserContext: () => ({ newPage: async () => ({ setViewport: async () => { throw new Error('no size'); }, close: async () => {} }) }) }) } }));

const root = mkdtempSync(join(tmpdir(), 'fl-scan-'));
afterEach(() => { Object.assign(seen, { windows: 0, destroyed: 0, sessions: 0, tabs: 0 }); rmSync(root, { recursive: true, force: true }); mkdirSync(root); });
const url = 'https://shop.example/', wish = { url, maxPages: 3, maxDepth: 1, outRoot: root, skipScanned: true };
const scannedBefore = () => { const old = join(root, 'shop.example-2026-12-01'); mkdirSync(old); writeFileSync(join(old, 'capture.json'), JSON.stringify({ startUrl: url, network: { file: 'network.har' }, pages: [{ url }] })); };

describe('a website scan that does not start', () => {
  it('leaves no hidden window and no empty folder when every page was already scanned', async () => {
    scannedBefore();
    const { captureWebsite } = await import('./website');
    await expect(captureWebsite(wish, () => {})).rejects.toThrow(/has already been scanned/);
    expect(seen).toMatchObject({ windows: 0, sessions: 0 }); expect(readdirSync(root)).toEqual(['shop.example-2026-12-01']);
  });
  it('takes its window and its folder away again when the browser cannot start', async () => {
    const { captureWebsite } = await import('./website');
    await expect(captureWebsite({ ...wish, skipScanned: false }, () => {})).rejects.toThrow('no graphics');
    expect(seen).toMatchObject({ windows: 1, destroyed: 1 }); expect(readdirSync(root)).toEqual([]);
  });
  it('does the same in Firefox', async () => {
    scannedBefore();
    const { captureWebsiteFirefox, useMyFirefox } = await import('./firefoxCapture'); await useMyFirefox();
    await expect(captureWebsiteFirefox(wish, () => {})).rejects.toThrow(/has already been scanned/); expect(seen.tabs).toBe(0);
    await expect(captureWebsiteFirefox({ ...wish, skipScanned: false }, () => {})).rejects.toThrow('no tab');
    expect(readdirSync(root)).toEqual(['shop.example-2026-12-01']);
  });
  it('leaves a folder alone that was there before it, also an empty one with the very name it wanted', async () => {
    const at = new Date('2026-12-28T10:00:00.000Z'); vi.useFakeTimers({ now: at, toFake: ['Date'] });
    try {
      const { captureWebsite } = await import('./website'), { captureWebsiteFirefox, useMyFirefox } = await import('./firefoxCapture'); await useMyFirefox();
      const names = ['shop.example-2026-12-28T10-00-00-000Z', 'shop.example-2026-12-28T10-00-00-000Z-firefox']; for (const n of names) mkdirSync(join(root, n));
      await expect(captureWebsite({ ...wish, skipScanned: false }, () => {})).rejects.toThrow('no graphics'); expect(readdirSync(root).sort()).toEqual(names);
      await expect(captureWebsiteFirefox({ ...wish, skipScanned: false, signedIn: true }, () => {})).rejects.toThrow('no size'); expect(readdirSync(root).sort()).toEqual(names);
    } finally { vi.useRealTimers(); }
  });
  it('never takes away a folder with something in it', async () => {
    const { removeIfEmpty } = await import('./website'); scannedBefore();
    removeIfEmpty(join(root, 'shop.example-2026-12-01')); expect(readdirSync(join(root, 'shop.example-2026-12-01'))).toEqual(['capture.json']);
  });
});
