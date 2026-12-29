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
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keysFromEnvironment } from '../electron/assetGen';
import { keyRemove, keySet, keyStatus } from './assetKeys';

const home = mkdtempSync(join(tmpdir(), 'fl-keys-')); const was = { HOME: process.env.HOME, XDG: process.env.XDG_CONFIG_HOME, MESHY: process.env.MESHY_API_KEY };
beforeAll(() => {
  process.env.HOME = home; process.env.XDG_CONFIG_HOME = join(home, '.config'); delete process.env.MESHY_API_KEY;
  mkdirSync(join(home, '.config', 'filelens'), { recursive: true }); writeFileSync(join(home, '.config', 'filelens', 'filelens-settings.json'), JSON.stringify({ assetKeys: { openai: 'ZW5j' }, readMode: 'deep' }));
});
afterAll(() => { process.env.HOME = was.HOME; if (was.XDG === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was.XDG; if (was.MESHY !== undefined) process.env.MESHY_API_KEY = was.MESHY; rmSync(home, { recursive: true, force: true }); });

describe('provider keys from the tools', () => {
  it('saves privately, never shows keys, and removes from the file and the app', async () => {
    expect(keyStatus().providers.map((p) => [p.provider, p.where])).toEqual([['fal', []], ['openai', ['app (encrypted)']], ['meshy', []], ['openrouter', []], ['xai', []]]);
    expect(() => keySet('fal', 'short')).toThrow(/does not look like a key/); expect(() => keySet('dalle', 'abcdefghij')).toThrow(/fal, openai, meshy, openrouter or xai/);
    const st = keySet('fal', 'fal-abc123456789'); expect(JSON.stringify(st)).not.toContain('fal-abc123456789');
    const f = join(home, '.config', 'filelens', 'keys.env'); expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(keysFromEnvironment({}).fal).toBe('fal-abc123456789');
    keySet('fal', 'fal-zzz987654321'); expect(readFileSync(f, 'utf8').match(/FAL_KEY/g)?.length).toBe(1);
    expect((await keyRemove('fal')).note).toBe('fal key removed.'); expect(keysFromEnvironment({}).fal).toBeUndefined();
    await keyRemove('openai'); const s = JSON.parse(readFileSync(join(home, '.config', 'filelens', 'filelens-settings.json'), 'utf8'));
    expect(s.assetKeys).toEqual({}); expect(s.readMode).toBe('deep');
  });
});
