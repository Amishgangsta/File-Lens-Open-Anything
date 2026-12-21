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
export const languages = { en: 'English', de: 'Deutsch', es: 'Español', "pt-BR": "Português (Brasil)", "fr": "Français", "it": "Italiano", "pl": "Polski", "zh-CN": "简体中文", "ja": "日本語", "ru": "Русский" } as const;
export type Language = keyof typeof languages;
export function supported(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(languages, value);
}
export function detectLanguage(locale: string): Language {
  const base = locale.toLowerCase().split(/[-_.]/)[0];
  if (base === 'pt') return 'pt-BR';
  if (base === 'zh') return /(^|[-_])(hant|tw|hk|mo)($|[-_.])/i.test(locale) ? 'en' : 'zh-CN';
  return supported(base) ? base : 'en';
}
export function languagePrompt(language?: Language): string {
  if (!supported(language)) return '';
  return '\nWrite the explanation in ' + ({ en: 'English', de: 'German', es: 'Spanish', 'pt-BR': 'Brazilian Portuguese', fr: 'French', it: 'Italian', pl: 'Polish', 'zh-CN': 'Simplified Chinese', ja: 'Japanese', ru: 'Russian' })[language] +
    '. Preserve literal quotes, evidence IDs, code, file paths, URLs, commands and any required protocol words (APPROVED or OBJECTIONS) exactly.';
}

const dialogs = {
  "Open APK File": {
    "de": "APK-Datei öffnen",
    "es": "Abrir archivo APK",
    "pt-BR": "Abrir arquivo APK",
    "fr": "Ouvrir un fichier APK",
    "it": "Apri file APK",
    "pl": "Otwórz plik APK",
    "zh-CN": "打开 APK 文件",
    "ja": "APK ファイルを開く",
    "ru": "Открыть файл APK"
  },
  "Open a file to inspect": {
    "de": "Datei zur Untersuchung öffnen",
    "es": "Abrir un archivo para examinarlo",
    "pt-BR": "Abrir arquivo para análise",
    "fr": "Ouvrir un fichier à examiner",
    "it": "Apri file da esaminare",
    "pl": "Otwórz plik do analizy",
    "zh-CN": "打开要检查的文件",
    "ja": "調査するファイルを開く",
    "ru": "Открыть файл для анализа"
  },
  "Open a folder to inspect": {
    "de": "Ordner zur Untersuchung öffnen",
    "es": "Abrir una carpeta para examinarla",
    "pt-BR": "Abrir pasta para análise",
    "fr": "Ouvrir un dossier à examiner",
    "it": "Apri cartella da esaminare",
    "pl": "Otwórz folder do analizy",
    "zh-CN": "打开要检查的文件夹",
    "ja": "調査するフォルダーを開く",
    "ru": "Открыть папку для анализа"
  },
  "Files for the application report": {
    "de": "Dateien für den Anwendungsbericht",
    "es": "Archivos para el informe de aplicación",
    "pt-BR": "Arquivos do relatório do aplicativo",
    "fr": "Fichiers du rapport d’application",
    "it": "File per il rapporto sull’applicazione",
    "pl": "Pliki do raportu aplikacji",
    "zh-CN": "应用报告文件",
    "ja": "アプリケーションレポート用ファイル",
    "ru": "Файлы для отчёта о приложении"
  }
};
export function dialogTitle(language: unknown, key: keyof typeof dialogs) {
  return supported(language) && language !== "en" ? dialogs[key][language] : key;
}
