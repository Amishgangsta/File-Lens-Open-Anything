import { app, safeStorage } from 'electron';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';

export type AppSettings = {
  jadxPath: string | null;
  /** Image/3D provider keys, encrypted with the system keychain (Electron safeStorage), base64. */
  assetKeys?: Partial<Record<AssetProvider, string>>;
  /** deep (default): every tool, reading inside targets. clean: only what can be seen from outside. */
  readMode?: 'deep' | 'clean';
  /** The builder's AI model and most it may spend per build, when a build does not say (set from the tools too). */
  builderModel?: string;
  builderBudgetUsd?: number;
};
export type AssetProvider = 'fal' | 'openai' | 'meshy' | 'openrouter' | 'xai';

const defaults: AppSettings = { jadxPath: null };

function settingsFile(): string {
  return join(app.getPath('userData'), 'filelens-settings.json');
}

export function readSettings(): AppSettings {
  try {
    return { ...defaults, ...JSON.parse(readFileSync(settingsFile(), 'utf-8')) as Partial<AppSettings> };
  } catch {
    return { ...defaults };
  }
}

export function writeSettings(patch: Partial<AppSettings>): AppSettings {
  const next = { ...readSettings(), ...patch };
  const file = settingsFile();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2));
  return next;
}

/** Which provider keys are saved (never the keys themselves). */
export function assetKeyStatus(): Record<AssetProvider, boolean> {
  const k = readSettings().assetKeys ?? {};
  return { fal: !!k.fal, openai: !!k.openai, meshy: !!k.meshy, openrouter: !!k.openrouter, xai: !!k.xai };
}

export function setAssetKey(provider: AssetProvider, key: string | null): Record<AssetProvider, boolean> {
  const s = readSettings();
  const keys = { ...(s.assetKeys ?? {}) };
  if (key) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no keychain File Lens can use to protect the key.');
    keys[provider] = safeStorage.encryptString(key.trim()).toString('base64');
  } else delete keys[provider];
  writeSettings({ assetKeys: keys });
  return assetKeyStatus();
}

/** The saved keys, decrypted, for one build. */
export function assetKeys(): Partial<Record<AssetProvider, string>> {
  const out: Partial<Record<AssetProvider, string>> = {};
  for (const [p, v] of Object.entries(readSettings().assetKeys ?? {})) {
    try { out[p as AssetProvider] = safeStorage.decryptString(Buffer.from(v as string, 'base64')); } catch { /* unreadable on this system */ }
  }
  return out;
}
