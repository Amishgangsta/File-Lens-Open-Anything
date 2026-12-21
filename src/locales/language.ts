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
export const languages = { en: 'English', de: 'Deutsch', es: 'Español' } as const;
export type Language = keyof typeof languages;
export function supported(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(languages, value);
}
export function detectLanguage(locale: string): Language {
  const base = locale.toLowerCase().split(/[-_.]/)[0];
  return supported(base) ? base : 'en';
}
export function languagePrompt(language?: Language): string {
  if (!supported(language)) return '';
  return '\nWrite the explanation in ' + ({ en: 'English', de: 'German', es: 'Spanish' })[language] +
    '. Preserve literal quotes, evidence IDs, code, file paths, URLs, commands and any required protocol words (APPROVED or OBJECTIONS) exactly.';
}
