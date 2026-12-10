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
 * Release vs source: compares what shipped with your Git repository (settings.repo: a local folder
 * or a git URL; settings.ref: tag/branch/commit).
 *  - Python wheel: each packaged .py against the repo file with the same path → same / changed /
 *    only in the release; and .py files in the repo's package folders that did not ship.
 *  - Android: top-level classes jadx recovered under the app's package against classes declared in
 *    the repo's Kotlin/Java source (needs android-decompile first). Approximate, marked derived.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, relative, sep, dirname, basename } from 'node:path';
import { which, runTool } from '../core/tools';
import { listFilesRec } from '../core/tools';
import { readManifest } from './android-manifest';
import { makeEvidence, type Evidence } from '../core/evidence';
import type { Plugin, PluginContext } from '../core/plugins';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const list = (xs: string[], n = 15) => xs.slice(0, n).join(', ') + (xs.length > n ? `, … (${xs.length} in all)` : '');

async function getRepo(ctx: PluginContext): Promise<{ dir: string; label: string; commit?: string }> {
  const repo = String(ctx.settings.repo ?? '');
  if (!repo) throw new Error('needs settings.repo (a local folder or a git URL), e.g. --set source-compare.repo=https://github.com/you/app.git');
  const git = which('git');
  const ref = ctx.settings.ref ? String(ctx.settings.ref) : undefined;
  let dir = repo;
  if (!existsSync(repo)) {
    if (!git) throw new Error('git not installed');
    dir = join(ctx.workDir, 'repo');
    rmSync(dir, { recursive: true, force: true });
    const r = await runTool(git, ['clone', '--quiet', ...(ref ? [] : ['--depth', '1']), repo, dir], { timeoutMs: 15 * 60000 });
    if (r.code !== 0) throw new Error(`git clone failed: ${r.stderr.trim().slice(0, 300)}`);
    if (ref) { const c = await runTool(git, ['checkout', '--quiet', ref], { cwd: dir }); if (c.code !== 0) throw new Error(`git checkout ${ref} failed: ${c.stderr.trim()}`); }
  }
  const commit = git && existsSync(join(dir, '.git')) ? (await runTool(git, ['rev-parse', 'HEAD'], { cwd: dir })).stdout.trim() : undefined;
  return { dir, label: `${repo}${ref ? ` @ ${ref}` : ''}`, commit };
}

const SKIP_DIRS = /(^|[\\/])(\.git|node_modules|build|\.gradle|\.venv|venv|__pycache__|dist)([\\/]|$)/;

export const sourceCompare: Plugin = {
  id: 'source-compare',
  name: 'Release vs source',
  version: '0.1.0',
  describes: 'Compares what actually shipped with your source code in Git: files or classes that are in the release but not in the source (or the other way round), and files that differ.',
  auto: false,
  handles: (t) => /\.(whl|apk)$/i.test(t.ref.name),
  async run(t, ctx) {
    if (!ctx.settings.repo) return { evidence: [], summary: '', skipped: 'no repo given (add --set source-compare.repo=<folder or git URL>)' };
    const repo = await getRepo(ctx);
    const ev: Evidence[] = [];
    const mk = (e: Parameters<typeof makeEvidence>[2]) => makeEvidence(t.ref, 'source-compare', e);
    const srcLabel = `${repo.label}${repo.commit ? ` (commit ${repo.commit.slice(0, 12)})` : ''}`;
    const repoFiles = listFilesRec(repo.dir).filter((f) => !SKIP_DIRS.test(relative(repo.dir, f)));
    const caseWork = dirname(ctx.workDir);

    if (/\.whl$/i.test(t.ref.name)) {
      const pkgRoot = join(caseWork, 'python-package', 'source');
      if (!existsSync(pkgRoot)) throw new Error('run python-package first (it unpacks the wheel)');
      const shipped = listFilesRec(pkgRoot).filter((f) => !relative(pkgRoot, f).split(sep)[0].endsWith('.dist-info'));
      const byTail = new Map<string, string[]>();
      for (const f of repoFiles) { const k = basename(f); byTail.set(k, [...(byTail.get(k) ?? []), f]); }
      const same: string[] = [], changed: string[] = [], only: string[] = [], matched = new Set<string>();
      for (const f of shipped) {
        const rel = relative(pkgRoot, f).split(sep).join('/');
        const cand = (byTail.get(basename(f)) ?? []).filter((r) => relative(repo.dir, r).split(sep).join('/').endsWith(rel));
        if (!cand.length) { only.push(rel); continue; }
        matched.add(cand[0]);
        (sha(readFileSync(f)) === sha(readFileSync(cand[0])) ? same : changed).push(rel);
      }
      const pkgDirs = new Set([...matched].map((m) => relative(repo.dir, m).split(sep).slice(0, -1).join('/')));
      const notShipped = repoFiles.filter((r) => !/\.(pyc|pyo)$/.test(r) && !matched.has(r) && pkgDirs.has(relative(repo.dir, r).split(sep).slice(0, -1).join('/'))).map((r) => relative(repo.dir, r));
      ev.push(mk({ operation: 'compare-summary', observation: `Against ${srcLabel}: ${same.length} shipped files identical, ${changed.length} different, ${only.length} only in the release, ${notShipped.length} in source package folders but not shipped`, source: srcLabel }));
      if (changed.length) ev.push(mk({ operation: 'differs-from-source', observation: `Shipped file differs from source: ${list(changed)}`, source: srcLabel }));
      if (only.length) ev.push(mk({ operation: 'only-in-release', observation: `In the release but not found in source: ${list(only)}`, source: srcLabel }));
      if (notShipped.length) ev.push(mk({ operation: 'not-shipped', observation: `In source package folders but not in the release: ${list(notShipped)}`, source: srcLabel, confidence: 'derived' }));
      return { evidence: ev, summary: `${same.length} same, ${changed.length} changed, ${only.length} release-only` };
    }

    // Android
    const out = join(caseWork, 'android-decompile', 'out', 'sources');
    if (!existsSync(out)) throw new Error('run android-decompile first');
    const pkg = readManifest(t.casePath).pkg;
    const pkgPath = pkg.split('.').join(sep);
    const releaseFiles = listFilesRec(join(out, pkgPath)).filter((f) => f.endsWith('.java')).map((f) => relative(out, f).replace(/\.java$/, '').split(sep).join('.'));
    // R8 moves nested pieces (lambdas, Companion, sealed subclasses) into their own files named Outer$Inner: count them toward Outer.
    const releaseClasses = new Set(releaseFiles.map((c) => c.split('$')[0]));
    const nestedPieces = releaseFiles.filter((c) => c.includes('$')).length;
    const sourceClasses = new Set<string>();
    const isTest = (f: string) => /(^|[\\/])(test|androidTest|testDebug|testRelease)([\\/])/.test(relative(repo.dir, f)) || /Tests?\.(kt|java)$/.test(f);
    const testFiles = repoFiles.filter((x) => /\.(kt|java)$/.test(x) && isTest(x)).length;
    for (const f of repoFiles.filter((x) => /\.(kt|java)$/.test(x) && !isTest(x))) {
      const text = readFileSync(f, 'utf8');
      const p = /^\s*package\s+([\w.]+)/m.exec(text)?.[1];
      if (!p || !(p === pkg || p.startsWith(pkg + '.'))) continue;
      for (const m of text.matchAll(/^(?:(?:public|internal|private|abstract|open|final|sealed|data|enum|annotation|inline|value|fun)\s+)*(?:class|interface|object|enum class)\s+(\w+)/gm)) sourceClasses.add(`${p}.${m[1]}`);
      if (f.endsWith('.kt') && /^fun\s|^(?:private |internal )?(?:val|var|fun)\s/m.test(text)) sourceClasses.add(`${p}.${basename(f, '.kt')}Kt`);
    }
    const generated = /(\.R$|\.BuildConfig$|ComposableSingletons|_Factory$|_Impl$|_HiltModules|Hilt_|\$\$|\.databinding\.|Lambda)/;
    const onlyRelease = [...releaseClasses].filter((c) => !sourceClasses.has(c) && !generated.test(c)).sort();
    const onlySource = [...sourceClasses].filter((c) => !releaseClasses.has(c)).sort();
    const both = [...releaseClasses].filter((c) => sourceClasses.has(c)).length;
    ev.push(mk({ operation: 'compare-summary', observation: `Against ${srcLabel}, app package ${pkg}: ${both} classes in both, ${onlyRelease.length} only in the release (generated classes not counted), ${onlySource.length} only in source (usually removed or merged by R8). ${nestedPieces} nested pieces counted under their parent class; ${testFiles} test files in source left out (tests do not ship)`, source: srcLabel, confidence: 'derived' }));
    if (onlyRelease.length) ev.push(mk({ operation: 'only-in-release', observation: `Classes in the release with no matching source declaration: ${list(onlyRelease)}`, source: srcLabel, confidence: 'derived' }));
    if (onlySource.length) ev.push(mk({ operation: 'not-shipped', observation: `Source classes not found as top-level classes in the release: ${list(onlySource)}`, source: srcLabel, confidence: 'derived' }));
    return { evidence: ev, summary: `${both} matched, ${onlyRelease.length} release-only, ${onlySource.length} source-only` };
  },
};
