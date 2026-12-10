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
 * Read a reference source folder (a project's own code) into a source inventory: every file with SHA-256, language,
 * size and lines, honouring .gitignore files (and skipping .git and hidden files), totals by language, and for
 * JavaScript/TypeScript the functions, imports and addresses it uses. Nothing is run or built.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

const LANG: Record<string, string> = { '.ts': 'TypeScript', '.tsx': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript', '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.py': 'Python', '.rs': 'Rust', '.go': 'Go', '.c': 'C', '.h': 'C/C++ header', '.cc': 'C++', '.cpp': 'C++', '.cxx': 'C++', '.hpp': 'C/C++ header', '.cs': 'C#', '.java': 'Java', '.kt': 'Kotlin', '.swift': 'Swift',
  '.m': 'Objective-C', '.mm': 'Objective-C++', '.rb': 'Ruby', '.php': 'PHP', '.lua': 'Lua', '.gd': 'GDScript', '.dart': 'Dart', '.sh': 'Shell', '.bash': 'Shell', '.ps1': 'PowerShell', '.sql': 'SQL',
  '.html': 'HTML', '.htm': 'HTML', '.css': 'CSS', '.scss': 'CSS', '.less': 'CSS', '.vue': 'Vue', '.svelte': 'Svelte', '.json': 'JSON', '.yaml': 'YAML', '.yml': 'YAML', '.toml': 'TOML', '.xml': 'XML',
  '.md': 'Markdown', '.txt': 'Text', '.shader': 'Shader', '.hlsl': 'Shader', '.glsl': 'Shader', '.wgsl': 'Shader', '.cmake': 'CMake', '.gradle': 'Gradle', '.proto': 'Protobuf' };
const BY_NAME: Record<string, string> = { Makefile: 'Make', 'CMakeLists.txt': 'CMake', Dockerfile: 'Docker', 'Cargo.toml': 'TOML', 'package.json': 'JSON' };

/** One .gitignore rule, turned into a test on a path relative to the folder holding the .gitignore. */
interface Rule { base: string; re: RegExp; negate: boolean; dirOnly: boolean }
export function gitignoreRules(text: string, base = ''): Rule[] {
  const out: Rule[] = [];
  for (let line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue; line = line.replace(/(?<!\\)\s+$/, '');
    const negate = line.startsWith('!'); if (negate) line = line.slice(1);
    const dirOnly = line.endsWith('/'); if (dirOnly) line = line.slice(0, -1);
    const anchored = line.includes('/'); if (line.startsWith('/')) line = line.slice(1);
    let re = ''; for (let i = 0; i < line.length; i++) { const c = line[i];
      if (c === '*' && line[i + 1] === '*') { if (line[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i++; } }
      else if (c === '*') re += '[^/]*'; else if (c === '?') re += '[^/]'; else if (c === '[') { const j = line.indexOf(']', i); if (j > i) { re += line.slice(i, j + 1).replace('[!', '[^'); i = j; } else re += '\\['; }
      else if (c === '\\' && i + 1 < line.length) { re += line[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
      else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    out.push({ base, re: new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}(?:/.*)?$`), negate, dirOnly });
  }
  return out;
}
/** Whether a path (relative to the root, with /) is ignored; the last matching rule wins, as in git. */
export function ignored(rules: Rule[], rel: string, isDir: boolean): boolean {
  let r = false;
  for (const x of rules) { if (x.base && !rel.startsWith(`${x.base}/`)) continue; const p = x.base ? rel.slice(x.base.length + 1) : rel;
    if (x.dirOnly && !isDir) continue; if (x.re.test(p)) r = !x.negate; }
  return r;
}

export function importSourceFolder(dir: string, o: { maxFiles?: number; hash?: boolean; tracked?: Set<string> } = {}) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`${dir} is not a folder.`);
  const maxFiles = Math.min(200_000, Math.max(100, o.maxFiles ?? 50_000));
  const files: { path: string; language: string; bytes: number; lines: number | null; sha256: string | null }[] = [];
  let skippedIgnored = 0, skippedHidden = 0, cut = false; const ignoreFiles: string[] = [];
  const trackedDirs = new Set<string>(); for (const t of o.tracked ?? []) { const parts = t.split('/'); for (let i = 1; i < parts.length; i++) trackedDirs.add(parts.slice(0, i).join('/')); }
  const walk = (d: string, rules: Rule[]) => {
    if (cut) return; const relD = relative(dir, d).split(sep).join('/');
    const gi = join(d, '.gitignore'); if (existsSync(gi)) { rules = [...rules, ...gitignoreRules(readFileSync(gi, 'utf8'), relD)]; ignoreFiles.push(relD ? `${relD}/.gitignore` : '.gitignore'); }
    let names; try { names = readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); } catch { return; }
    for (const n of names) {
      if (n.name.startsWith('.')) { skippedHidden++; continue; }
      const full = join(d, n.name), rel = relD ? `${relD}/${n.name}` : n.name;
      if (n.isSymbolicLink()) continue;
      // Files committed to git stay even when .gitignore matches them (as git ls-files shows them).
      const kept = o.tracked && (o.tracked.has(rel) || (n.isDirectory() && trackedDirs.has(rel)));
      if (!kept && ignored(rules, rel, n.isDirectory())) { skippedIgnored++; continue; }
      if (n.isDirectory()) { if (n.name === 'node_modules') { skippedIgnored++; continue; } walk(full, rules); continue; }
      if (!n.isFile()) continue;
      if (files.length >= maxFiles) { cut = true; return; }
      const st = statSync(full); const ext = extname(n.name).toLowerCase(); const language = BY_NAME[n.name] ?? LANG[ext] ?? (ext ? ext.slice(1) : 'other');
      let lines: number | null = null, sha: string | null = null;
      if (st.size <= 20_000_000) { const b = readFileSync(full); if (o.hash !== false) sha = createHash('sha256').update(b).digest('hex'); if (!b.subarray(0, 8000).includes(0)) { lines = 0; for (const c of b) if (c === 10) lines++; if (b.length && b[b.length - 1] !== 10) lines++; } }
      files.push({ path: rel, language, bytes: st.size, lines, sha256: sha });
    }
  };
  walk(dir, []);
  const byLang = new Map<string, { files: number; lines: number; bytes: number }>();
  for (const f of files) { const x = byLang.get(f.language) ?? { files: 0, lines: 0, bytes: 0 }; x.files++; x.lines += f.lines ?? 0; x.bytes += f.bytes; byLang.set(f.language, x); }
  const languages = [...byLang].map(([language, x]) => ({ language, ...x })).sort((a, b) => b.lines - a.lines);
  const manifests = files.filter((f) => /(^|\/)(package\.json|Cargo\.toml|go\.mod|pyproject\.toml|requirements\.txt|pom\.xml|build\.gradle(\.kts)?|CMakeLists\.txt|Makefile|[^/]+\.csproj|[^/]+\.sln|project\.godot|[^/]+\.uproject|ProjectSettings\/ProjectVersion\.txt)$/.test(f.path)).map((f) => f.path);
  return { folder: dir, files, languages, manifests, ignoreFiles, skippedIgnored, skippedHidden, cut,
    totals: { files: files.length, lines: files.reduce((a, f) => a + (f.lines ?? 0), 0), bytes: files.reduce((a, f) => a + f.bytes, 0) } };
}
