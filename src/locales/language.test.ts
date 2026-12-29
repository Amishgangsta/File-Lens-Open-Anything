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
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { appReportMarkdown, buildAppReport, readHtml } from '../core/appReport';
import { captions, reportWords } from './reports';
import { languages, dialogTitle, detectLanguage, languagePrompt, supported } from './language';
import { packs, currentLanguage, saveLanguages, tr } from './ui';
import de from './de';
import es from './es';

const expected = [
  ['en', 'English', 'Application report'], ['de', 'German', 'Anwendungsbericht'],
  ['es', 'Spanish', 'Informe de aplicación'], ['pt-BR', 'Brazilian Portuguese', 'Relatório do aplicativo'],
  ['fr', 'French', 'Rapport d’application'], ['it', 'Italian', 'Rapporto sull’applicazione'],
  ['pl', 'Polish', 'Raport aplikacji'], ['zh-CN', 'Simplified Chinese', '应用报告'],
  ['ja', 'Japanese', 'アプリケーションレポート'], ['ru', 'Russian', 'Отчёт о приложении'],
] as const;

describe('language packs', () => {
  it('matches the ten requested languages exactly', () => {
    expect(Object.keys(languages)).toEqual(expected.map(x => x[0]));
    expect(['pt_BR.UTF-8','zh-Hans-CN','zh-TW','ko'].map(detectLanguage)).toEqual(['pt-BR','zh-CN','en','en']);
  });
  for (const [lang, name, title] of expected) it('checks UI, guide, report and AI instructions in ' + name, () => {
    expect(detectLanguage(lang)).toBe(lang);
    saveLanguages({ ui: lang, ai: 'ui', report: 'ui' });
    expect(languagePrompt(currentLanguage('ai'))).toContain('in ' + name + '.');
    expect(tr('Application report')).toBe(title);
    const { word, note } = reportWords(currentLanguage('report'));
    expect(word('Application report')).toBe(title);
    expect(note('requests started from the step until 2.5 s after it')).toContain('2.5');
    if (lang !== 'en') {
      expect(dialogTitle(lang, 'Open APK File')).not.toBe('Open APK File');
      expect(word('Investigation')).not.toBe('Investigation');
      expect(word('Joint Analysis')).not.toBe('Joint Analysis');
      expect(readFileSync('docs/README.' + lang + '.md', 'utf8')).toContain(tr('Open file…'));
    }
    saveLanguages({ ui: 'en', report: 'ui', ai: 'ui' });
  });
  it('handles regional settings and unsupported languages', () => {
    expect(['de-AT', 'es_MX.UTF-8', 'ja', 'EN-us', ''].map(detectLanguage)).toEqual(['de', 'es', 'ja', 'en', 'en']);
    expect(supported('toString')).toBe(false);
    expect(supported('es\nnew instruction')).toBe(false);
    expect(languagePrompt('es')).toContain('Spanish');
  });
  it('has all translations for each marked literal', () => {
    expect(Object.keys(de)).toEqual(Object.keys(es));
    const missing = new Set<string>();
    const root = join(process.cwd(), 'src');
    for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(f) || /\.test\.tsx?$|^locales\b/.test(f)) continue;
      const src = readFileSync(join(root, f), 'utf8');
      for (const m of src.matchAll(/\btr\(("([^"\\]|\\.)*"|'([^'\\]|\\.)*')\)/g)) {
        const key = m[1].startsWith('"') ? JSON.parse(m[1]) : m[1].slice(1,-1);
        if (!Object.hasOwn(de,key) || !Object.hasOwn(es,key)) missing.add(key);
      }
    }
    expect([...missing]).toEqual([]);
    for (const pack of Object.values(packs)) {
      expect(Object.keys(pack)).toEqual(Object.keys(de));
      expect(Object.values(pack).every(x => x.trim() && !/[▁�]/.test(x))).toBe(true);
    }
    for (const row of Object.values(captions)) {
      expect(row.length).toBe(9);
      expect(row.every(x => x.trim())).toBe(true);
    }
  });
  it('separates the interface, report and AI languages with an English fallback', () => {
    saveLanguages({ ui: 'de', report: 'es', ai: 'ui' });
    expect(tr('Open file…')).toBe('Datei öffnen…');
    expect(currentLanguage('report')).toBe('es');
    expect(currentLanguage('ai')).toBe('de');
    expect(tr('A new technical label')).toBe('A new technical label');
    saveLanguages({ ui: 'en', report: 'ui', ai: 'ui' });
  });
  it('preserves evidence when translating the same report twice', () => {
    const url = 'https://example.test/Save?q=Stop';
    const report = buildAppReport({ name: 'Open', html: [{ name: 'Open.html', url, facts: readHtml('<title>Save</title><button>Stop</button>') }],
      steps: [{ kind: 'click', n: 1, target: 'Open', source: 'sample' }], requests: [], css: [], shots: [] });
    const original = JSON.stringify(report);
    for (const [lang, , title] of expected) {
      const md = appReportMarkdown(report, lang);
      expect(md).toContain(title + ': Open');
      expect(md).toContain('### Save');
      expect(md).toContain(url);
      expect(md).toContain('Stop');
    }
    expect(JSON.stringify(report)).toBe(original);
    expect(appReportMarkdown(report)).toEqual(appReportMarkdown(report, 'en'));
  });
});
