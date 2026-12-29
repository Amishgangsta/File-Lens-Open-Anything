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
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiChoice, aiModelSet, changeSettings, cleanRoomOn, extraSlot, readModeIn, settingsSet, settingsShow } from './settingsStore';

const cfg = mkdtempSync(join(tmpdir(), 'fl-set-')), dir = join(cfg, 'filelens'), file = join(dir, 'filelens-settings.json'); const was = process.env.XDG_CONFIG_HOME;
const inFile = () => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
beforeAll(() => { process.env.XDG_CONFIG_HOME = cfg; mkdirSync(dir); writeFileSync(file, JSON.stringify({ assetKeys: { fal: 'c2VjcmV0' }, jadxPath: null })); });
afterAll(() => { if (was === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was; rmSync(cfg, { recursive: true, force: true }); });

describe('settings from the tools', () => {
  it('shows settings without keys, checks values, and keeps what it does not know', async () => {
    const s = settingsShow(); expect(s.pictureKeysSaved).toEqual({ fal: true, openai: false, meshy: false, openrouter: false, xai: false }); expect(JSON.stringify(s)).not.toContain('c2VjcmV0');
    expect(s.settings.readMode.value).toBe('deep');
    await expect(settingsSet('readMode', 'loud')).rejects.toThrow(/deep or clean/);
    await expect(settingsSet('assetKeys', 'x')).rejects.toThrow(/set in the app/);
    await expect(settingsSet('aiBuildWith', 'gpt-9')).rejects.toThrow(/Unknown AI/);
    await expect(settingsSet('builderBudgetUsd', '7')).rejects.toThrow(/Unknown setting/);
    expect(aiChoice('inspect')).toEqual({ harness: 'claude' });
    await aiModelSet('inspect', 'codex', 'gpt-x'); await aiModelSet('build', 'grok', null);
    expect(aiChoice('inspect')).toEqual({ harness: 'codex', model: 'gpt-x' }); expect(aiChoice('build')).toEqual({ harness: 'grok' });
    await expect(aiModelSet('teardown', 'codex')).rejects.toThrow(/inspect .* or build/);
    expect(extraSlot(undefined, {}).baseUrl).toBe('https://openrouter.ai/api');
    expect(extraSlot(undefined, { OPENROUTER_API_KEY: 'k1' }).key).toBe('k1');
    await settingsSet('aiExtraAddress', 'https://api.example.com/anthropic'); expect(extraSlot(undefined, { OPENROUTER_API_KEY: 'k1' }).key).toBeUndefined();
    expect(extraSlot('from-app', {}).key).toBe('from-app');
    await expect(settingsSet('aiExtraAddress', 'not a url')).rejects.toThrow(/http/);
    expect(inFile().assetKeys).toEqual({ fal: 'c2VjcmV0' });
  });

  it('loses no setting, and not the switch, when many are changed at the same moment', async () => {
    writeFileSync(file, '{"kept":1}');
    await Promise.all([settingsSet('aiInspectWith', 'codex'), changeSettings(file, (s) => ({ ...s, readMode: 'clean' })), ...Array.from({ length: 20 }, (_, i) => changeSettings(file, (s) => ({ ...s, [`n${i}`]: i }))), settingsSet('aiExtraName', 'Mine')]);
    expect(inFile()).toEqual({ kept: 1, aiInspectWith: 'codex', readMode: 'clean', aiExtraName: 'Mine', ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`n${i}`, i])) });
  });

  it('is switched to Clean room by anyone and back to Deep only by the person', async () => {
    writeFileSync(file, '{"aiExtraName":"kept"}'); expect(cleanRoomOn()).toBe(false);
    await settingsSet('readMode', 'deep'); expect(inFile()).toEqual({ aiExtraName: 'kept' }); // it is on already
    await settingsSet('readMode', 'clean'); expect(cleanRoomOn()).toBe(true); expect(settingsShow().settings.readMode.value).toBe('clean');
    await expect(settingsSet('readMode', 'deep')).rejects.toThrow(/Only the person/); await expect(settingsSet('readMode', null)).rejects.toThrow(/deep or clean/); expect(cleanRoomOn()).toBe(true);
    await changeSettings(file, (s) => ({ ...s, readMode: 'deep' })); expect(cleanRoomOn()).toBe(false); // what the window does with the switch
  });

  it('counts as Clean room when the settings cannot be read, and leaves them alone until the person starts new ones', async () => {
    for (const damaged of ['', '{"readMode":"de', '[]', 'null', '"deep"']) {
      writeFileSync(file, damaged); expect(cleanRoomOn(), damaged).toBe(true); expect(settingsShow().settings.readMode.value).toBe('clean');
      await expect(settingsSet('aiExtraName', 'x')).rejects.toThrow(/can't be read, so nothing was changed/); expect(readFileSync(file, 'utf8')).toBe(damaged);
    }
    writeFileSync(file, '{"readMode":"stricter"}'); expect(cleanRoomOn()).toBe(true); // from a newer version
    writeFileSync(file, '{"assetKeys":{"fal":"abc"'); await changeSettings(file, (s) => ({ ...s, readMode: 'deep' }), true); expect(inFile()).toEqual({ readMode: 'deep' }); expect(cleanRoomOn()).toBe(false);
    const kept = readdirSync(dir).filter((n) => n.includes('.damaged-')); expect(kept).toHaveLength(1); expect(readFileSync(join(dir, kept[0]), 'utf8')).toBe('{"assetKeys":{"fal":"abc"');
    rmSync(file); expect(readModeIn(file)).toBe('deep');
  });
});
