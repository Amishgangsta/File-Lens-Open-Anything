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
 * A case is a folder:
 *   case.json        name, created, version
 *   targets.json     every target with its intake hashes
 *   evidence.jsonl   evidence records (one per line, de-duplicated by id)
 *   custody.jsonl    hash-chained custody log
 *   files/<sha256>/  read-only copy of each target (plug-ins read this, never the original)
 *   work/<sha256>/   files plug-ins derive (decompiled source etc.)
 *   reports/         exported reports
 */
import { mkdirSync, existsSync, readFileSync, writeFileSync, copyFileSync, chmodSync, renameSync, statSync, readdirSync, appendFileSync, openSync, readSync, closeSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { hashFile, type Hashes } from './hash';
import { appendCustody, verifyCustody } from './custody';
import { DEEP_LENS_VERSION, type Evidence, type TargetRef } from './evidence';
import { allPlugins, getPlugin, type Plugin, type PluginTarget } from './plugins';
import type { Recipe } from './recipes';

export type CaseInfo = { name: string; created: string; version: string };
export type TargetRecord = { ref: TargetRef; originalPath: string; casePath: string; intake: Hashes; addedAt: string };
export type PluginRun = { plugin: string; target: string; summary: string; skipped?: string; evidence: number; error?: string };

const p = (dir: string, ...rest: string[]) => join(dir, ...rest);

export function createCase(dir: string, name: string): CaseInfo {
  if (existsSync(p(dir, 'case.json'))) throw new Error(`a case already exists in ${dir}`);
  mkdirSync(p(dir, 'files'), { recursive: true });
  mkdirSync(p(dir, 'work'), { recursive: true });
  mkdirSync(p(dir, 'reports'), { recursive: true });
  const info: CaseInfo = { name, created: new Date().toISOString(), version: DEEP_LENS_VERSION };
  writeFileSync(p(dir, 'case.json'), JSON.stringify(info, null, 2));
  writeFileSync(p(dir, 'targets.json'), '[]');
  writeFileSync(p(dir, 'evidence.jsonl'), '');
  appendCustody(p(dir, 'custody.jsonl'), 'case-created', { name });
  return info;
}

export function openCase(dir: string): CaseInfo {
  if (!existsSync(p(dir, 'case.json'))) throw new Error(`no case in ${dir} (create one with: deeplens new ${dir})`);
  return JSON.parse(readFileSync(p(dir, 'case.json'), 'utf8'));
}

export function targets(dir: string): TargetRecord[] {
  return JSON.parse(readFileSync(p(dir, 'targets.json'), 'utf8'));
}

export function evidence(dir: string): Evidence[] {
  return readFileSync(p(dir, 'evidence.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function addEvidence(dir: string, recs: Evidence[]): number {
  const have = new Set(evidence(dir).map((e) => e.id));
  const fresh = recs.filter((e) => !have.has(e.id) && (have.add(e.id), true));
  if (fresh.length) appendFileSync(p(dir, 'evidence.jsonl'), fresh.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return fresh.length;
}

function readHead(path: string, n = 4096): Buffer {
  const fd = openSync(path, 'r');
  try { const b = Buffer.alloc(n); const got = readSync(fd, b, 0, n, 0); return b.subarray(0, got); }
  finally { closeSync(fd); }
}

function pluginTarget(t: TargetRecord): PluginTarget {
  return { ref: t.ref, casePath: t.casePath, head: readHead(t.casePath) };
}

/** Files under a path (a single file, or every regular file in a folder, sorted). */
function listFiles(path: string): string[] {
  const st = statSync(path);
  if (st.isFile()) return [path];
  if (!st.isDirectory()) throw new Error(`${path} is not a regular file or folder`);
  return readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((d) => d.isDirectory() ? listFiles(join(path, d.name)) : d.isFile() ? [join(path, d.name)] : []);
}

/** Copy a file into the case read-only, verify the copy, log it, then run every automatic plug-in. */
export async function addTarget(dir: string, source: string): Promise<{ added: TargetRecord[]; runs: PluginRun[] }> {
  openCase(dir);
  const list = targets(dir);
  const added: TargetRecord[] = [];
  const runs: PluginRun[] = [];
  for (const file of listFiles(resolve(source))) {
    const before = await hashFile(file);
    if (list.some((t) => t.ref.sha256 === before.sha256)) {
      appendCustody(p(dir, 'custody.jsonl'), 'intake-skipped', { path: file, sha256: before.sha256, reason: 'already in case' });
      continue;
    }
    const folder = p(dir, 'files', before.sha256);
    mkdirSync(folder, { recursive: true });
    const casePath = join(folder, basename(file));
    copyFileSync(file, casePath);
    chmodSync(casePath, 0o444);
    const copy = await hashFile(casePath);
    if (copy.sha256 !== before.sha256) {
      appendCustody(p(dir, 'custody.jsonl'), 'intake-failed', { path: file, original: before.sha256, copy: copy.sha256 });
      throw new Error(`copy of ${file} does not match the original (file changed while copying?)`);
    }
    const rec: TargetRecord = {
      ref: { name: basename(file), kind: 'file', sha256: before.sha256, size: before.size, path: file },
      originalPath: file, casePath, intake: before, addedAt: new Date().toISOString(),
    };
    list.push(rec);
    writeFileSync(p(dir, 'targets.json'), JSON.stringify(list, null, 2));
    appendCustody(p(dir, 'custody.jsonl'), 'intake', { path: file, sha256: before.sha256, sha1: before.sha1, md5: before.md5, size: before.size, copy: casePath, copyVerified: true });
    added.push(rec);
    const pt = pluginTarget(rec);
    for (const plugin of allPlugins().filter((x) => x.auto && x.handles(pt))) runs.push(await runPlugin(dir, plugin, rec, {}));
  }
  return { added, runs };
}

/**
 * Register an image Deep Lens itself just wrote inside the case (no second copy): it is moved into
 * files/<sha256>/, made read-only, logged with where it came from, and the automatic plug-ins run.
 */
export async function addImageFile(dir: string, imagePath: string, origin: Record<string, unknown>): Promise<{ added: TargetRecord[]; runs: PluginRun[] }> {
  openCase(dir);
  const list = targets(dir);
  const h = await hashFile(imagePath);
  const folder = p(dir, 'files', h.sha256);
  mkdirSync(folder, { recursive: true });
  const casePath = join(folder, basename(imagePath));
  renameSync(imagePath, casePath);
  chmodSync(casePath, 0o444);
  const rec: TargetRecord = {
    ref: { name: basename(imagePath), kind: 'file', sha256: h.sha256, size: h.size, path: String(origin.device ?? imagePath) },
    originalPath: String(origin.device ?? imagePath), casePath, intake: h, addedAt: new Date().toISOString(),
  };
  list.push(rec);
  writeFileSync(p(dir, 'targets.json'), JSON.stringify(list, null, 2));
  appendCustody(p(dir, 'custody.jsonl'), 'intake-image', { ...origin, sha256: h.sha256, sha1: h.sha1, md5: h.md5, size: h.size, image: casePath });
  const runs: PluginRun[] = [];
  const pt = pluginTarget(rec);
  for (const plugin of allPlugins().filter((x) => x.auto && x.handles(pt))) runs.push(await runPlugin(dir, plugin, rec, {}));
  return { added: [rec], runs };
}

async function runPlugin(dir: string, plugin: Plugin, t: TargetRecord, settings: Record<string, unknown>): Promise<PluginRun> {
  const workDir = p(dir, 'work', t.ref.sha256, plugin.id);
  mkdirSync(workDir, { recursive: true });
  try {
    const r = await plugin.run(pluginTarget(t), { settings, workDir });
    const n = addEvidence(dir, r.evidence);
    appendCustody(p(dir, 'custody.jsonl'), 'plugin-run', { plugin: plugin.id, version: plugin.version, target: t.ref.sha256, settings, evidence: r.evidence.length, newEvidence: n, skipped: r.skipped });
    return { plugin: plugin.id, target: t.ref.name, summary: r.summary, skipped: r.skipped, evidence: r.evidence.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendCustody(p(dir, 'custody.jsonl'), 'plugin-error', { plugin: plugin.id, version: plugin.version, target: t.ref.sha256, error: msg });
    return { plugin: plugin.id, target: t.ref.name, summary: '', evidence: 0, error: msg };
  }
}

export function findTarget(dir: string, ref: string): TargetRecord {
  const hits = targets(dir).filter((t) => t.ref.sha256.startsWith(ref) || t.ref.name.startsWith(ref));
  if (hits.length !== 1) throw new Error(hits.length ? `"${ref}" matches ${hits.length} targets; use more of the SHA-256` : `no target "${ref}" in case`);
  return hits[0];
}

export async function runRecipe(dir: string, recipe: Recipe, ref: string, overrides: Record<string, Record<string, unknown>> = {}): Promise<PluginRun[]> {
  const t = findTarget(dir, ref);
  appendCustody(p(dir, 'custody.jsonl'), 'recipe-start', { recipe: recipe.name, target: t.ref.sha256, steps: recipe.steps.map((s) => s.plugin), overrides });
  const runs: PluginRun[] = [];
  for (const step of recipe.steps) {
    const plugin = getPlugin(step.plugin);
    if (!plugin) { runs.push({ plugin: step.plugin, target: t.ref.name, summary: '', evidence: 0, error: 'no such plug-in' }); continue; }
    if (!plugin.handles(pluginTarget(t))) { runs.push({ plugin: plugin.id, target: t.ref.name, summary: '', evidence: 0, skipped: 'does not handle this kind of file' }); continue; }
    runs.push(await runPlugin(dir, plugin, t, { ...(step.settings ?? {}), ...(overrides[plugin.id] ?? {}) }));
  }
  appendCustody(p(dir, 'custody.jsonl'), 'recipe-end', { recipe: recipe.name, target: t.ref.sha256 });
  return runs;
}

export type IntegrityResult = { custody: ReturnType<typeof verifyCustody>; files: { name: string; sha256: string; ok: boolean; now: string }[] };

/** Re-hash every case copy against its intake hash and verify the custody chain. Logged. */
export async function checkIntegrity(dir: string): Promise<IntegrityResult> {
  const files = [];
  for (const t of targets(dir)) {
    const now = existsSync(t.casePath) ? (await hashFile(t.casePath)).sha256 : 'missing';
    files.push({ name: t.ref.name, sha256: t.ref.sha256, ok: now === t.ref.sha256, now });
  }
  const custody = verifyCustody(p(dir, 'custody.jsonl'));
  appendCustody(p(dir, 'custody.jsonl'), 'integrity-check', { files: files.length, filesOk: files.every((f) => f.ok), custodyOk: custody.ok, problem: custody.problem });
  return { custody, files };
}

/** Timeline: every record that carries `when`, oldest first. */
export function timeline(dir: string): Evidence[] {
  return evidence(dir).filter((e) => e.when).sort((a, b) => a.when!.localeCompare(b.when!) || a.id.localeCompare(b.id));
}
