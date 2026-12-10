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
 * Picture and 3D provider keys from the tools. The app keeps keys encrypted with the system keychain; outside the
 * app they go in the private file ~/.config/filelens/keys.env (readable only by you), which the generator already
 * reads, as do the environment variables FAL_KEY, OPENAI_API_KEY, MESHY_API_KEY, OPENROUTER_API_KEY and XAI_API_KEY. Keys are never shown back,
 * only where each one is.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { settingsPath } from './settingsStore';

export const PROVIDERS = { fal: 'FAL_KEY', openai: 'OPENAI_API_KEY', meshy: 'MESHY_API_KEY', openrouter: 'OPENROUTER_API_KEY', xai: 'XAI_API_KEY' } as const;
type Provider = keyof typeof PROVIDERS;
const envFile = () => join(homedir(), '.config', 'filelens', 'keys.env');
function readEnvFile(): [string, string][] {
  if (!existsSync(envFile())) return [];
  return readFileSync(envFile(), 'utf8').split('\n').flatMap((l) => { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l); return m ? [[m[1], m[2].replace(/^["']|["']$/g, '')] as [string, string]] : []; });
}
function writeEnvFile(rows: [string, string][]) {
  mkdirSync(dirname(envFile()), { recursive: true, mode: 0o700 });
  writeFileSync(envFile(), rows.map(([k, v]) => `${k}=${v}`).join('\n') + (rows.length ? '\n' : ''), { mode: 0o600 }); chmodSync(envFile(), 0o600);
}
const check = (p: string): Provider => { if (!(p in PROVIDERS)) throw new Error(`Provider is fal, openai, meshy, openrouter or xai (not ${p}).`); return p as Provider; };
function inApp(): Record<string, boolean> { try { const s = JSON.parse(readFileSync(settingsPath(), 'utf8')) as { assetKeys?: Record<string, unknown> }; return Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, !!s.assetKeys?.[p]])); } catch { return {}; } }

/** Where each provider's key is: in the app (encrypted), in keys.env, in the environment, or nowhere. */
export function keyStatus() {
  const file = new Map(readEnvFile()); const app = inApp();
  return { file: envFile(), providers: (Object.keys(PROVIDERS) as Provider[]).map((p) => {
    const where = [app[p] ? 'app (encrypted)' : '', file.get(PROVIDERS[p]) ? 'keys.env' : '', process.env[PROVIDERS[p]] ? `environment (${PROVIDERS[p]})` : ''].filter(Boolean);
    return { provider: p, hasKey: where.length > 0, where }; }) };
}
/** Save a key in keys.env (readable only by you). */
export function keySet(provider: string, key: string) {
  const p = check(provider); const k = String(key ?? '').trim();
  if (k.length < 8 || /\s/.test(k)) throw new Error('That does not look like a key (no spaces, at least 8 characters).');
  writeEnvFile([...readEnvFile().filter(([n]) => n !== PROVIDERS[p]), [PROVIDERS[p], k]]); return keyStatus();
}
/** Remove a key from keys.env and from the app's saved keys (the environment is left alone: unset it yourself). */
export function keyRemove(provider: string) {
  const p = check(provider); writeEnvFile(readEnvFile().filter(([n]) => n !== PROVIDERS[p]));
  try { const s = JSON.parse(readFileSync(settingsPath(), 'utf8')) as { assetKeys?: Record<string, unknown> };
    if (s.assetKeys?.[p]) { s.assetKeys = Object.fromEntries(Object.entries(s.assetKeys).filter(([k]) => k !== p)); writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); } } catch { /* no app settings */ }
  const st = keyStatus(); const left = st.providers.find((x) => x.provider === p)!;
  return { ...st, note: left.hasKey ? `Still set in the ${left.where.join(', ')}.` : `${p} key removed.` };
}
