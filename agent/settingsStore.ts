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
/**
 * File Lens settings from the tools and command line: the same file the desktop app uses
 * (<config>/filelens/filelens-settings.json, or "File Lens" for the installed app). Saved image/3D keys are never
 * shown, only whether each is saved. The AI for tearing down and for building (and the extra slot) are chosen here too.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { HARNESSES, OPENROUTER, harnessStatus, type AiChoice, type AiRole, type ExtraSlot, type HarnessId } from './ai/harness';

export function settingsPath(): string {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  const c = [join(base, 'filelens', 'filelens-settings.json'), join(base, 'File Lens', 'filelens-settings.json')];
  return c.find((f) => existsSync(f)) ?? c[existsSync(join(base, 'File Lens')) && !existsSync(join(base, 'filelens')) ? 1 : 0];
}
type Raw = Record<string, unknown>;
const read = (): Raw => { try { return JSON.parse(readFileSync(settingsPath(), 'utf8')) as Raw; } catch { return {}; } };
const save = (s: Raw) => { const f = settingsPath(); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(s, null, 2)); };

const cleared = (v: unknown) => v === null || v === 'null' || v === '';
const HARNESS_IDS = HARNESSES.map((h) => h.id) as string[];
const harnessKey = (role: string): Key => ({ about: `The AI that ${role}: ${HARNESS_IDS.join(', ')} (extra = the extra slot).`, check: (v) => { if (cleared(v)) return null; const id = String(v).trim().toLowerCase(); if (!HARNESS_IDS.includes(id)) throw new Error(`Unknown AI ${String(v)} (${HARNESS_IDS.join(', ')}).`); return id; } });
const textKey = (about: string, max = 200): Key => ({ about, check: (v) => { if (cleared(v)) return null; const t = String(v).trim(); if (t.length > max) throw new Error(`Too long (${max} characters at most).`); return t; } });
interface Key { about: string; check: (v: unknown) => unknown }
const KEYS: Record<string, Key> = {
  jadxPath: { about: 'jadx program to use (full path), or null for the one that comes with File Lens.', check: (v) => { if (cleared(v)) return null; const p = String(v); if (!isAbsolute(p) || !existsSync(p)) throw new Error(`${p}: give the full path of an existing jadx.`); return p; } },
  readMode: { about: 'deep (every tool, reading inside targets) or clean (only what can be seen from outside).', check: (v) => { if (v !== 'deep' && v !== 'clean') throw new Error('readMode is deep or clean.'); return v; } },
  aiInspectWith: harnessKey('tears a target down and inspects it'),
  aiInspectModel: textKey('Model for tearing down and inspecting (empty = that AI\'s own default).'),
  aiBuildWith: harnessKey('puts it back together (the builder)'),
  aiBuildModel: textKey('Model for building (empty = that AI\'s own default).'),
  aiExtraName: textKey('Name shown for the extra slot (e.g. OpenRouter).', 60),
  aiExtraAddress: { about: `Address of the extra slot, a service that speaks the Anthropic API (default ${OPENROUTER}).`, check: (v) => { if (cleared(v)) return null; const u = String(v).trim(); if (!/^https?:\/\/[^\s]+$/.test(u)) throw new Error('Give the address as http(s)://…'); return u; } },
  aiExtraModel: textKey('Default model for the extra slot (e.g. anthropic/claude-opus-5-5).'),
};
export function settingsShow() {
  const s = read(); const keys = (s.assetKeys ?? {}) as Record<string, unknown>;
  return { file: settingsPath(), settings: Object.fromEntries(Object.entries(KEYS).map(([k, d]) => [k, { value: s[k] ?? (k === 'readMode' ? 'deep' : null), about: d.about }])), pictureKeysSaved: { fal: !!keys.fal, openai: !!keys.openai, meshy: !!keys.meshy, openrouter: !!keys.openrouter, xai: !!keys.xai }, extraSlotKeySaved: !!s.aiExtraKey };
}
export function settingsSet(key: string, value: unknown) {
  const d = KEYS[key]; if (!d) throw new Error(`Unknown setting ${key} (${Object.keys(KEYS).join(', ')}). Picture and 3D keys are set in the app, where they are encrypted.`);
  const v = d.check(value); const s = read();
  const next: Raw = Object.fromEntries(Object.entries(s).filter(([k]) => k !== key)); if (v !== null) next[key] = v;
  save(next); return settingsShow();
}
/** The AI chosen for a role (tear down / inspect, or build). An older builderModel setting still counts for building. */
export function aiChoice(role: AiRole): AiChoice {
  const s = read(); const harness = (s[role === 'inspect' ? 'aiInspectWith' : 'aiBuildWith'] as HarnessId | undefined) ?? 'claude';
  const model = (s[role === 'inspect' ? 'aiInspectModel' : 'aiBuildModel'] as string | undefined) ?? (role === 'build' && harness === 'claude' ? s.builderModel as string | undefined : undefined);
  return { harness, ...(model ? { model } : {}) };
}
/** The extra slot. Its key comes from the app (encrypted, passed in), FILELENS_AI_EXTRA_KEY, or OPENROUTER_API_KEY for OpenRouter (environment or ~/.config/filelens/keys.env). */
export function extraSlot(key?: string, env: NodeJS.ProcessEnv = process.env): ExtraSlot {
  const s = read(); const baseUrl = (s.aiExtraAddress as string | undefined) ?? OPENROUTER;
  const file: Record<string, string> = {}; const p = join(homedir(), '.config', 'filelens', 'keys.env');
  if (existsSync(p)) for (const line of readFileSync(p, 'utf8').split('\n')) { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m) file[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
  const get = (k: string) => env[k] || file[k] || undefined;
  const k = key || get('FILELENS_AI_EXTRA_KEY') || (/openrouter\.ai/.test(baseUrl) ? get('OPENROUTER_API_KEY') : undefined);
  return { name: (s.aiExtraName as string | undefined) ?? (/openrouter\.ai/.test(baseUrl) ? 'OpenRouter' : 'Extra'), baseUrl, ...(s.aiExtraModel ? { model: s.aiExtraModel as string } : {}), ...(k ? { key: k } : {}) };
}
/** Every AI File Lens can use (installed? signed in?) and the two choices. */
export function aiModels(key?: string) {
  const extra = extraSlot(key);
  return { inspect: aiChoice('inspect'), build: aiChoice('build'), extra: { name: extra.name, address: extra.baseUrl, model: extra.model ?? null, keySaved: !!extra.key }, ais: harnessStatus(process.env, extra) };
}
/** Choose the AI (and model) for a role. */
export function aiModelSet(role: string, harness: string, model?: string | null) {
  if (role !== 'inspect' && role !== 'build') throw new Error('role is inspect (tear down and inspect) or build (put it back together).');
  settingsSet(role === 'inspect' ? 'aiInspectWith' : 'aiBuildWith', harness);
  settingsSet(role === 'inspect' ? 'aiInspectModel' : 'aiBuildModel', model ?? null);
  if (role === 'build') { const s = read(); if ('builderModel' in s || 'builderBudgetUsd' in s) { delete s.builderModel; delete s.builderBudgetUsd; save(s); } }
  return aiModels();
}
