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
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectAdd, projectDuplicate, projectForget, projectRename, projectShow, projectsList } from './projects';

const home = mkdtempSync(join(tmpdir(), 'fl-proj-')); const realHome = process.env.HOME; const b = join(home, 'shop-build');
beforeAll(() => {
  process.env.HOME = home; mkdirSync(join(b, 'src'), { recursive: true }); mkdirSync(join(b, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(b, 'REQUEST.json'), JSON.stringify({ appName: 'Shop', stack: 'web', sourceKind: 'website', startedAt: '2026-12-07T10:00:00Z', model: 'claude-sonnet-5-5' }));
  writeFileSync(join(b, 'src', 'App.tsx'), 'export default 1;'); writeFileSync(join(b, 'node_modules', 'x', 'big.js'), 'x'.repeat(1000));
  writeFileSync(join(b, 'CHECK.json'), JSON.stringify({ checkedAt: '2026-12-07T11:00:00Z', layout: { average: 91.5 }, featureCounts: { done: 3 } }));
  writeFileSync(join(b, 'build-activity.log'), 'wrote src/App.tsx\nran npm run build\n');
});
afterAll(() => { process.env.HOME = realHome; rmSync(home, { recursive: true, force: true }); });

describe('build projects', () => {
  it('adds, lists, shows, renames, copies and takes off the list', () => {
    expect(() => projectAdd(join(home, 'nope'))).toThrow(/REQUEST.json/);
    projectAdd(b); projectAdd(b);
    expect(projectsList()).toEqual([expect.objectContaining({ name: 'Shop', stack: 'web', exists: true, layoutMatch: 91.5 })]);
    const s = projectShow('Shop'); expect(s.size.files).toBe(4); expect(s.checks.last?.layoutMatch).toBe(91.5); expect(s.recentActivity.at(-1)).toBe('ran npm run build');
    // The builder's log can hold what was read inside; in Clean room it is shown only of a build that never was in Deep.
    const was = process.env.XDG_CONFIG_HOME, settings = join(home, 'config', 'filelens'); mkdirSync(settings, { recursive: true }); writeFileSync(join(settings, 'filelens-settings.json'), '{"readMode":"clean"}'); process.env.XDG_CONFIG_HOME = join(home, 'config');
    try { expect(projectShow('Shop').recentActivity).toEqual([expect.stringMatching(/^Not shown: Clean room/)]); } finally { if (was === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was; }
    expect(projectRename(b, 'Shop rebuild').name).toBe('Shop rebuild'); expect(projectShow('Shop rebuild').dir).toBe(b);
    const c = projectDuplicate('Shop rebuild', join(home, 'shop-try')); expect(c.name).toBe('Shop rebuild (copy)');
    expect(existsSync(join(home, 'shop-try', 'src', 'App.tsx'))).toBe(true); expect(existsSync(join(home, 'shop-try', 'node_modules'))).toBe(false);
    expect(() => projectDuplicate(b, join(b, 'inner'))).toThrow(/already exists|inside/);
    expect(() => projectForget('Shop rebuild (copy)', { moveToBin: true })).toThrow(/confirmed/);
    expect(projectForget('Shop rebuild (copy)')).toMatchObject({ offTheList: true, movedToBin: false });
    expect(existsSync(join(home, 'shop-try'))).toBe(true); expect(projectsList().map((p) => p.name)).toEqual(['Shop rebuild']);
    expect(() => projectShow('Nothing')).toThrow(/No project/);
  });
});
