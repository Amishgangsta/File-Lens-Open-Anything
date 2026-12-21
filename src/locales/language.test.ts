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
import { detectLanguage, languagePrompt, supported } from './language';
import { currentLanguage, saveLanguages, tr } from './ui';
import de from './de';
import es from './es';

describe('language packs', () => {
  it('handles regional settings and unsupported languages', () => {
    expect(['de-AT', 'es_MX.UTF-8', 'ja', 'EN-us', ''].map(detectLanguage)).toEqual(['de', 'es', 'en', 'en', 'en']);
    expect(supported('toString')).toBe(false);
    expect(supported('es\nnew instruction')).toBe(false);
    expect(languagePrompt('es')).toContain('Spanish');
  });
  it('has both translations for each marked literal', () => {
    expect(Object.keys(de)).toEqual(Object.keys(es));
    const missing = new Set<string>();
    const root = join(process.cwd(), 'src');
    for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!f.endsWith('.tsx')) continue;
      const src = readFileSync(join(root, f), 'utf8');
      for (const m of src.matchAll(/\btr\(("([^"\\]|\\.)*"|'([^'\\]|\\.)*')\)/g)) {
        const key = m[1].startsWith('"') ? JSON.parse(m[1]) : m[1].slice(1,-1);
        if (!Object.hasOwn(de,key) || !Object.hasOwn(es,key)) missing.add(key);
      }
    }
    expect([...missing]).toEqual([]);
    for (const pack of [de, es]) expect(Object.values(pack).every(x => x.trim())).toBe(true);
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
    for (const [lang, title] of [['de', 'Anwendungsbericht'], ['es', 'Informe de aplicación']] as const) {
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
