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
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { gitignoreRules, ignored, importSourceFolder } from './sourceImport';

const root = mkdtempSync(join(tmpdir(), 'fl-src-'));
const put = (rel: string, text: string) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('.gitignore rules', () => {
  const r = gitignoreRules('*.log\n!keep.log\n/build\ncache/\ndocs/**/*.tmp\n# comment\n');
  it('matches as git does', () => {
    expect(ignored(r, 'a.log', false)).toBe(true); expect(ignored(r, 'x/y/a.log', false)).toBe(true);
    expect(ignored(r, 'keep.log', false)).toBe(false);
    expect(ignored(r, 'build', true)).toBe(true); expect(ignored(r, 'src/build', true)).toBe(false);
    expect(ignored(r, 'cache', true)).toBe(true); expect(ignored(r, 'cache', false)).toBe(false); expect(ignored(r, 'a/cache', true)).toBe(true);
    expect(ignored(r, 'docs/a/b/c.tmp', false)).toBe(true); expect(ignored(r, 'docs/c.tmp', false)).toBe(true); expect(ignored(r, 'c.tmp', false)).toBe(false);
  });
});

describe('reading a source folder', () => {
  it('lists files with language, lines and hash, honouring nested .gitignore and keeping committed files', () => {
    put('.gitignore', 'dist/\n*.log\n'); put('src/.gitignore', 'gen.ts\n');
    put('src/main.ts', 'export const a: number = 1;\nconsole.log(a);\n'); put('src/gen.ts', 'x'); put('dist/out.js', 'x'); put('notes.log', 'x'); put('old.log', 'kept');
    put('.env', 'SECRET=1'); put('node_modules/p/index.js', 'x'); put('package.json', '{}');
    const r = importSourceFolder(root, { tracked: new Set(['old.log']) });
    expect(r.files.map((f) => f.path).sort()).toEqual(['.gitignore', 'old.log', 'package.json', 'src/.gitignore', 'src/main.ts'].filter((p) => !p.includes('.gitignore')).sort());
    const m = r.files.find((f) => f.path === 'src/main.ts')!; expect(m.language).toBe('TypeScript'); expect(m.lines).toBe(2); expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.manifests).toEqual(['package.json']); expect(r.ignoreFiles).toEqual(['.gitignore', 'src/.gitignore']);
  });
});
