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
import { describe, expect, it } from 'vitest';
import { buildGraph } from '../src/core/jsapp';
import { followFeature } from './featureFollow';

const app = [
  { path: 'main.js', text: "const { app, BrowserWindow, ipcMain } = require('electron');\nfunction writeNote(t) {\n  return fetch('https://api.example.com/notes', { method: 'POST', body: t });\n}\nipcMain.handle('save-note', async (e, t) => {\n  return writeNote(t);\n});\napp.whenReady().then(() => new BrowserWindow());\n" },
  { path: 'preload.js', text: "const { contextBridge, ipcRenderer } = require('electron');\ncontextBridge.exposeInMainWorld('api', {\n  save: (t) => ipcRenderer.invoke('save-note', t),\n});\n" },
  { path: 'page.js', text: "function onSaveClick() {\n  window.api.save(document.title);\n}\ndocument.querySelector('#b').textContent = 'Save note';\ndocument.querySelector('#b').onclick = onSaveClick;\n" },
  // A bundled main where the bundler renamed ipcMain.
  { path: 'bundle.js', text: "import { ipcMain as le } from 'electron';\nle.handle('load-note', async () => { return 1; });\n" },
];
const g = buildGraph(app);

describe('follow a feature through a JavaScript app', () => {
  it('goes from the page across the preload and IPC to the main process and the address it talks to', () => {
    const r = followFeature(app, g, { value: 'save' , kind: 'function' }, { depth: 4 });
    const names = r.steps.map((s) => s.function);
    expect(names).toEqual(expect.arrayContaining(['save', 'onSaveClick', 'writeNote']));
    expect(r.ipc.find((c) => c.channel === 'save-note')?.handledIn[0]).toMatch(/main\.js:5/);
    expect(r.endpoints.map((e) => e.url)).toContain('https://api.example.com/notes');
    expect(r.steps.find((s) => s.function === 'writeNote')?.side).toBe('main');
    expect(r.bridges[0].what).toMatch(/window\.api/);
  });
  it('works out what the seed is, and sees renamed ipcMain', () => {
    expect(followFeature(app, g, { value: 'save-note' }).kind).toBe('channel');
    const r = followFeature(app, g, { value: 'load-note' }); expect(r.kind).toBe('channel'); expect(r.ipc[0].handledIn[0]).toMatch(/bundle\.js:2/);
    expect(followFeature(app, g, { value: 'nothing like this' }).summary).toMatch(/not found/);
  });
});
