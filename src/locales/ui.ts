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
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { detectLanguage, supported, type Language } from './language';
import de from './de';
import es from './es';
import pb from './pt-BR';
import fr from './fr';
import it from './it';
import pl from './pl';
import zh from './zh-CN';
import ja from './ja';
import ru from './ru';
export const packs = { de, es, 'pt-BR': pb, 'fr': fr, 'it': it, 'pl': pl, 'zh-CN': zh, 'ja': ja, 'ru': ru };

export type Preferences = { ui: Language | 'auto'; report: Language | 'ui'; ai: Language | 'ui' };
const storageKey = 'filelens-languages';
function readPreferences(): Preferences {
  let p: Partial<Preferences> = {};
  try { if (typeof window !== 'undefined') p = JSON.parse(window.localStorage.getItem(storageKey) || '{}') ?? {}; } catch { /* storage unavailable */ }
  return { ui: supported(p.ui) ? p.ui : 'auto', report: supported(p.report) ? p.report : 'ui', ai: supported(p.ai) ? p.ai : 'ui' };
}
let prefs = readPreferences();
export function preferences() { return { ...prefs }; }
export function currentLanguage(kind: keyof Preferences = 'ui'): Language {
  const preferred = prefs[kind];
  if (supported(preferred)) return preferred;
  return prefs.ui === 'auto' ? detectLanguage(globalThis.navigator?.language || 'en') : prefs.ui;
}
export const ui = createInstance();
void ui.use(initReactI18next).init({
  lng: currentLanguage(), fallbackLng: 'en', initAsync: false, keySeparator: false, nsSeparator: false,
  resources: { en: { translation: {} }, ...Object.fromEntries(Object.entries(packs).map(([lang, translation]) => [lang, { translation }])) },
  interpolation: { escapeValue: false }, returnEmptyString: false,
});
function applyLanguage() {
  const lang = currentLanguage();
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.title = 'File Lens: ' + ui.t('Open Anything', { lng: lang, defaultValue: 'Open Anything' });
  }
  if (lang !== ui.language) void ui.changeLanguage(lang);
}
applyLanguage();
if (typeof window !== 'undefined') window.addEventListener('languagechange', applyLanguage);
export function saveLanguages(value: Preferences) {
  prefs = { ...value };
  applyLanguage();
  try { window.localStorage.setItem(storageKey, JSON.stringify(prefs)); return true; } catch { return false; }
}
// Only app-authored labels enter this lookup. Raw data is always rendered separately.
export function translated(label: string, lang: Language): string {
  if (lang === 'en' || !Object.hasOwn(de, label)) return label;
  return ui.t(label, { lng: lang, defaultValue: label, skipInterpolation: true });
}
export function tr(label: string): string {
  return translated(label, currentLanguage());
}
