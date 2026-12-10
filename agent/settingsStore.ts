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
/**
 * File Lens settings from the tools and command line: the same file the desktop app uses
 * (<config>/filelens/filelens-settings.json, or "File Lens" for the installed app). Saved image/3D keys are never
 * shown, only whether each is saved. The builder's AI model and spending limit per build are set here too.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

export function settingsPath(): string {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  const c = [join(base, 'filelens', 'filelens-settings.json'), join(base, 'File Lens', 'filelens-settings.json')];
  return c.find((f) => existsSync(f)) ?? c[existsSync(join(base, 'File Lens')) && !existsSync(join(base, 'filelens')) ? 1 : 0];
}
type Raw = Record<string, unknown>;
const read = (): Raw => { try { return JSON.parse(readFileSync(settingsPath(), 'utf8')) as Raw; } catch { return {}; } };
const save = (s: Raw) => { const f = settingsPath(); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(s, null, 2)); };

/** The AI models the builder (Claude Code) can use. */
export const AI_MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', note: 'most capable; best for whole rebuilds' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', note: 'fast and capable; a good default' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', note: 'fastest and cheapest; small changes' },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', note: 'writing-focused' },
];
const cleared = (v: unknown) => v === null || v === 'null' || v === '';
interface Key { about: string; check: (v: unknown) => unknown }
const KEYS: Record<string, Key> = {
  jadxPath: { about: 'jadx program to use (full path), or null for the one that comes with File Lens.', check: (v) => { if (cleared(v)) return null; const p = String(v); if (!isAbsolute(p) || !existsSync(p)) throw new Error(`${p}: give the full path of an existing jadx.`); return p; } },
  readMode: { about: 'deep (every tool, reading inside targets) or clean (only what can be seen from outside).', check: (v) => { if (v !== 'deep' && v !== 'clean') throw new Error('readMode is deep or clean.'); return v; } },
  builderModel: { about: 'AI model the builder uses when a build does not choose one.', check: (v) => { if (cleared(v)) return null; if (!AI_MODELS.some((m) => m.id === v)) throw new Error(`Unknown model ${String(v)} (${AI_MODELS.map((m) => m.id).join(', ')}).`); return v; } },
  builderBudgetUsd: { about: 'Most a build may spend on the AI, in US dollars, when a build does not say.', check: (v) => { if (cleared(v)) return null; const n = Number(v); if (!Number.isFinite(n) || n <= 0 || n > 1000) throw new Error('builderBudgetUsd is a number from 0.01 to 1000.'); return n; } },
};
export function settingsShow() {
  const s = read(); const keys = (s.assetKeys ?? {}) as Record<string, unknown>;
  return { file: settingsPath(), settings: Object.fromEntries(Object.entries(KEYS).map(([k, d]) => [k, { value: s[k] ?? (k === 'readMode' ? 'deep' : null), about: d.about }])), pictureKeysSaved: { fal: !!keys.fal, openai: !!keys.openai, meshy: !!keys.meshy } };
}
export function settingsSet(key: string, value: unknown) {
  const d = KEYS[key]; if (!d) throw new Error(`Unknown setting ${key} (${Object.keys(KEYS).join(', ')}). Picture and 3D keys are set in the app, where they are encrypted.`);
  const v = d.check(value); const s = read();
  const next: Raw = Object.fromEntries(Object.entries(s).filter(([k]) => k !== key)); if (v !== null) next[key] = v;
  save(next); return settingsShow();
}
export function aiModels() { const chosen = (read().builderModel as string | undefined) ?? null; return { chosen, default: 'the Claude Code default', models: AI_MODELS.map((m) => ({ ...m, chosen: m.id === chosen })) }; }
export function aiModelOptions() { const s = read(); return { model: s.builderModel ?? null, budgetUsdPerBuild: s.builderBudgetUsd ?? null }; }
