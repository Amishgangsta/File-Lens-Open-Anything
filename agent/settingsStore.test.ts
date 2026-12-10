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
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiChoice, aiModelSet, extraSlot, settingsSet, settingsShow } from './settingsStore';

const cfg = mkdtempSync(join(tmpdir(), 'fl-set-')); const was = process.env.XDG_CONFIG_HOME;
beforeAll(() => { process.env.XDG_CONFIG_HOME = cfg; mkdirSync(join(cfg, 'filelens')); writeFileSync(join(cfg, 'filelens', 'filelens-settings.json'), JSON.stringify({ assetKeys: { fal: 'c2VjcmV0' }, jadxPath: null })); });
afterAll(() => { if (was === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was; rmSync(cfg, { recursive: true, force: true }); });

describe('settings from the tools', () => {
  it('shows settings without keys, checks values, and keeps what it does not know', () => {
    const s = settingsShow(); expect(s.pictureKeysSaved).toEqual({ fal: true, openai: false, meshy: false, openrouter: false, xai: false }); expect(JSON.stringify(s)).not.toContain('c2VjcmV0');
    expect(s.settings.readMode.value).toBe('deep');
    expect(() => settingsSet('readMode', 'loud')).toThrow(/deep or clean/);
    expect(() => settingsSet('assetKeys', 'x')).toThrow(/set in the app/);
    expect(() => settingsSet('aiBuildWith', 'gpt-9')).toThrow(/Unknown AI/);
    expect(() => settingsSet('builderBudgetUsd', '7')).toThrow(/Unknown setting/);
    expect(aiChoice('inspect')).toEqual({ harness: 'claude' });
    aiModelSet('inspect', 'codex', 'gpt-x'); aiModelSet('build', 'grok', null);
    expect(aiChoice('inspect')).toEqual({ harness: 'codex', model: 'gpt-x' }); expect(aiChoice('build')).toEqual({ harness: 'grok' });
    expect(() => aiModelSet('teardown', 'codex')).toThrow(/inspect .* or build/);
    expect(extraSlot(undefined, {}).baseUrl).toBe('https://openrouter.ai/api');
    expect(extraSlot(undefined, { OPENROUTER_API_KEY: 'k1' }).key).toBe('k1');
    settingsSet('aiExtraAddress', 'https://api.example.com/anthropic'); expect(extraSlot(undefined, { OPENROUTER_API_KEY: 'k1' }).key).toBeUndefined();
    expect(extraSlot('from-app', {}).key).toBe('from-app');
    expect(() => settingsSet('aiExtraAddress', 'not a url')).toThrow(/http/);
    expect(JSON.parse(readFileSync(join(cfg, 'filelens', 'filelens-settings.json'), 'utf8')).assetKeys).toEqual({ fal: 'c2VjcmV0' });
  });
});
