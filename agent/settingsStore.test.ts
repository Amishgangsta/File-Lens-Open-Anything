// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// Free to use, copy, change and share, including commercially,
// as long as this copyright notice and the MIT license are kept.
// See the LICENSE file.
// ============================================================
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiModelOptions, aiModels, settingsSet, settingsShow } from './settingsStore';

const cfg = mkdtempSync(join(tmpdir(), 'fl-set-')); const was = process.env.XDG_CONFIG_HOME;
beforeAll(() => { process.env.XDG_CONFIG_HOME = cfg; mkdirSync(join(cfg, 'filelens')); writeFileSync(join(cfg, 'filelens', 'filelens-settings.json'), JSON.stringify({ assetKeys: { fal: 'c2VjcmV0' }, jadxPath: null })); });
afterAll(() => { if (was === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was; rmSync(cfg, { recursive: true, force: true }); });

describe('settings from the tools', () => {
  it('shows settings without keys, checks values, and keeps what it does not know', () => {
    const s = settingsShow(); expect(s.pictureKeysSaved).toEqual({ fal: true, openai: false, meshy: false }); expect(JSON.stringify(s)).not.toContain('c2VjcmV0');
    expect(s.settings.readMode.value).toBe('deep');
    expect(() => settingsSet('readMode', 'loud')).toThrow(/deep or clean/);
    expect(() => settingsSet('assetKeys', 'x')).toThrow(/set in the app/);
    expect(() => settingsSet('builderModel', 'gpt-9')).toThrow(/Unknown model/);
    expect(() => settingsSet('builderBudgetUsd', '-1')).toThrow(/0.01 to 1000/);
    settingsSet('builderModel', 'claude-sonnet-5-5'); settingsSet('builderBudgetUsd', '7.5');
    expect(aiModels().chosen).toBe('claude-sonnet-5-5'); expect(aiModelOptions()).toEqual({ model: 'claude-sonnet-5-5', budgetUsdPerBuild: 7.5 });
    settingsSet('builderBudgetUsd', null); expect(aiModelOptions().budgetUsdPerBuild).toBeNull();
    expect(JSON.parse(readFileSync(join(cfg, 'filelens', 'filelens-settings.json'), 'utf8')).assetKeys).toEqual({ fal: 'c2VjcmV0' });
  });
});
