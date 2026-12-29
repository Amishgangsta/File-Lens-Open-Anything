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
import { fromOutside, identifyFile, identifyFolder, identifyWebsite, NOT_LOOKED_AT } from '../../core/triage';
import { openBrowserFile, seenAgain, type OpenedTarget } from './targetLoaders';

const head = new Uint8Array([0x50, 0x4b, 3, 4]), app = { name: 'game.apk', size: 1234, head };
const seen = (over: Partial<OpenedTarget> = {}): OpenedTarget => ({ ref: { name: 'game.apk', kind: 'file', sha256: 'a'.repeat(64), path: '/x/game.apk' }, triage: identifyFile({ ...app, zipEntries: ['AndroidManifest.xml', 'classes.dex', 'lib/arm64-v8a/a.so'] }), evidence: [], stamp: '1', ...over });
const outside = (over: Partial<OpenedTarget> = {}) => seen({ triage: fromOutside(identifyFile(app), 'file'), clean: true, ...over });

describe('what Clean room says about a target', () => {
  it('says that the inside of a file was not looked at, never that there is nothing', () => {
    const t = fromOutside(identifyFile(app), 'file'); expect(t.kind).toBe('apk'); expect(t.facts.map((f) => f.label)).toEqual(['Size', 'Inside']); expect(t.facts[1]).toEqual(NOT_LOOKED_AT); expect(t.inspector).toBeNull(); expect(t.nextSteps).toEqual([]);
    expect(fromOutside(t, 'file')).toEqual(t); // twice is the same
    expect(fromOutside(identifyFile({ name: 'none', size: 0, head: new Uint8Array() }), 'file').kind).toBe('empty');
  });
  it('keeps the names in a folder and what a website answers', () => {
    const f = identifyFolder({ name: 'game', entries: ['Game_Data/', 'Game_Data/globalgamemanagers', 'Game.exe'] }); expect(fromOutside(f, 'folder').facts).toEqual(f.facts); expect(fromOutside(f, 'folder').kind).toBe(f.kind);
    const w = { requestedUrl: 'https://example.test', finalUrl: 'https://example.test/', status: 200, headers: { server: 'nginx' }, redirects: [], elapsedMs: 5 };
    const deep = identifyWebsite({ ...w, html: '<title>Shop</title><script src="https://cdn.test/react.js"></script>' }), clean = identifyWebsite({ ...w, clean: true }); expect(deep.facts.some((x) => x.label === 'Script tags')).toBe(true);
    for (const t of [clean, fromOutside(deep, 'website')]) { const l = t.facts.map((x) => x.label); expect(l).toContain('Server'); expect(l).toContain('Inside'); for (const no of ['Title', 'Script tags', 'Scripts from other sites', 'Technology hints']) expect(l).not.toContain(no); }
  });
  it('makes no evidence of what was not looked at', async () => {
    const f = new File([head], 'game.apk'), clean = await openBrowserFile(f, true); expect(clean.clean).toBe(true); expect(clean.triage.facts).toContainEqual(NOT_LOOKED_AT); expect(clean.evidence.map((e) => e.observation).join()).not.toMatch(/looked|Archive|DEX/);
    expect((await openBrowserFile(f)).triage.facts.map((x) => x.label)).not.toContain('Inside');
  });
});

describe('the open target after the switch was turned', () => {
  it('fills in what Clean room did not look at', () => { const deep = seen(); expect(seenAgain(outside(), deep)).toBe(deep); });
  it('takes what Deep showed out of sight and brings the very same back', () => {
    const deep = seen(), clean = seenAgain(deep, outside()); expect(clean.triage.facts).toContainEqual(NOT_LOOKED_AT); expect(clean.inside).toBe(deep);
    const again = seenAgain(clean, outside()); expect(again.inside).toBe(deep); expect(again.inside?.inside).toBeUndefined();
    expect(seenAgain(again, seen())).toBe(deep); // nothing has to be read again, what was typed stays
  });
  it('takes the new look when the file was written meanwhile, and stays with the open one when there is another file in its place', () => {
    const clean = seenAgain(seen(), outside()), written = seen({ stamp: '2' }); expect(seenAgain(clean, written)).toBe(written);
    const other = outside({ ref: { ...seen().ref, sha256: 'b'.repeat(64) } }); const open = seen(); expect(seenAgain(open, other)).toBe(open);
  });
});
