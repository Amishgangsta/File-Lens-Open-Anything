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
 * Every evidence record File Lens hands out (tools, command line, desktop app), kept per target in
 * ~/.config/filelens/evidence/<sha256>.jsonl (one record per line, each id once). Browse and search it, export
 * records to one file with a fingerprint, import such a file elsewhere (each record's id is checked against its
 * contents, so an edited record is refused), and compare two exports.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fnv1a64, type Evidence } from '../src/core/evidence';

export const evidenceDir = () => join(homedir(), '.config', 'filelens', 'evidence');
const fileOf = (sha: string) => { if (!/^[0-9a-f]{16,64}$/.test(sha)) throw new Error('A target is known by its SHA-256.'); return join(evidenceDir(), `${sha}.jsonl`); };
const cache = new Map<string, Set<string>>();
function idsIn(sha: string): Set<string> {
  let s = cache.get(sha); if (s) return s; s = new Set();
  try { for (const l of readFileSync(fileOf(sha), 'utf8').split('\n')) if (l) { try { s.add((JSON.parse(l) as Evidence).id); } catch { /* a broken line */ } } } catch { /* none yet */ }
  cache.set(sha, s); return s;
}
/** Keep records (each id once per target). Returns how many were new. */
export function keepEvidence(list: unknown): number {
  if (!Array.isArray(list)) return 0; let added = 0;
  for (const e of list as Evidence[]) {
    if (!e || typeof e.id !== 'string' || !e.target?.sha256 || !/^[0-9a-f]{16,64}$/.test(e.target.sha256)) continue;
    const ids = idsIn(e.target.sha256); if (ids.has(e.id)) continue;
    mkdirSync(evidenceDir(), { recursive: true }); appendFileSync(fileOf(e.target.sha256), JSON.stringify(e) + '\n'); ids.add(e.id); added++;
  }
  return added;
}
export function readEvidence(sha: string): Evidence[] {
  try { const seen = new Set<string>(); return readFileSync(fileOf(sha), 'utf8').split('\n').flatMap((l) => { if (!l) return []; try { const e = JSON.parse(l) as Evidence; if (seen.has(e.id)) return []; seen.add(e.id); return [e]; } catch { return []; } }); } catch { return []; }
}
/** Targets with kept evidence. */
export function evidenceTargets() {
  const d = evidenceDir(); if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => f.endsWith('.jsonl')).map((f) => { const all = readEvidence(f.slice(0, -6)); const last = all[all.length - 1];
    return { sha256: f.slice(0, -6), name: last?.target.name ?? '?', path: last?.target.path, records: all.length, last: all.reduce((m, e) => (e.at > m ? e.at : m), '') }; }).sort((a, b) => b.last.localeCompare(a.last));
}
/** Find a record by id in every target. */
export function findEvidence(id: string): Evidence | null {
  for (const t of evidenceTargets()) { const e = readEvidence(t.sha256).find((x) => x.id === id); if (e) return e; } return null;
}
/**
 * A record's id is made from its target, operation, observation, source and the version of File Lens that wrote it. That version
 * stands in the record (`tool`), so records of every version are checked with their own, and a changed `tool` changes the id too.
 */
export function idMatches(e: Evidence): boolean {
  const version = /^File Lens (\d+\.\d+\.\d+(?:[-+][\w.+-]+)?)$/.exec(String(e?.tool))?.[1];
  return !!version && !!e.target && e.id === 'ev_' + fnv1a64(JSON.stringify([e.target.sha256, e.operation, e.observation, e.source, version])).slice(0, 12);
}
export interface EvidenceExport { kind: 'filelens-evidence'; version: 1; fileLens: string; exported: string; records: Evidence[]; sha256: string }
const digest = (records: Evidence[]) => createHash('sha256').update(JSON.stringify(records)).digest('hex');
export function exportEvidence(records: Evidence[], out: string, fileLens: string): { file: string; records: number; sha256: string } {
  const x: EvidenceExport = { kind: 'filelens-evidence', version: 1, fileLens, exported: new Date().toISOString(), records, sha256: digest(records) };
  writeFileSync(out, JSON.stringify(x, null, 1)); return { file: out, records: records.length, sha256: x.sha256 };
}
/** Read an export, check it: the fingerprint over all records, and each record's id against its contents. */
export function readExport(file: string) {
  const x = JSON.parse(readFileSync(file, 'utf8')) as EvidenceExport;
  if (x.kind !== 'filelens-evidence' || !Array.isArray(x.records)) throw new Error(`${file} is not a File Lens evidence export.`);
  const fits = digest(x.records) === x.sha256, changedRecords = x.records.filter((e) => !idMatches(e)).map((e) => String(e?.id));
  const which = `${changedRecords.length} record(s) do not match their ids (${changedRecords.slice(0, 5).join(', ')})`;
  // The fingerprint covers the records, not the lines above them (when, by which version). Does it still fit, then a wrong record was wrong when it was made.
  const problem = fits ? changedRecords.length ? `${which}, but the fingerprint over all records fits: they were like that when it was made` : null
    : changedRecords.length ? `the file was changed after export and ${which}`
      : 'the file was changed after export: every record matches its id, but records were added, left out or moved, or something beside them (a time, a name) was changed';
  return { exp: x, intact: !problem, problem, changedRecords };
}
/** Import an export: refused if anything in it was changed; records already here are skipped. */
export function importEvidence(file: string) {
  const r = readExport(file);
  if (r.problem) throw new Error(`Not imported: ${r.problem}.`);
  return { file, records: r.exp.records.length, added: keepEvidence(r.exp.records), exported: r.exp.exported, fromFileLens: r.exp.fileLens };
}
/** Two exports (or kept sets): only in A, only in B, in both; and observations that changed for the same operation and place. */
export function compareEvidence(a: Evidence[], b: Evidence[]) {
  const ia = new Set(a.map((e) => e.id)), ib = new Set(b.map((e) => e.id));
  const onlyA = a.filter((e) => !ib.has(e.id)), onlyB = b.filter((e) => !ia.has(e.id));
  const key = (e: Evidence) => `${e.target.name}|${e.operation}|${e.source}`;
  const ka = new Map(onlyA.map((e) => [key(e), e]));
  const changed: { id?: string; operation: string; source: string; before: string; after: string; edited?: boolean }[] = onlyB.filter((e) => ka.has(key(e))).map((e) => ({ operation: e.operation, source: e.source, before: ka.get(key(e))!.observation, after: e.observation }));
  const ch = new Set(changed.map((c) => `${c.operation}|${c.source}`));
  // The same id with other contents: one of them was edited (an id is made from the contents).
  const bm = new Map(b.map((e) => [e.id, e])); const body = (e: Evidence) => JSON.stringify([e.operation, e.observation, e.source, e.target.sha256]);
  const edited = a.filter((e) => bm.has(e.id) && body(e) !== body(bm.get(e.id)!)).map((e) => ({ id: e.id, operation: e.operation, source: e.source, before: e.observation, after: bm.get(e.id)!.observation, edited: true }));
  changed.push(...edited);
  return { same: a.filter((e) => ib.has(e.id)).length - edited.length, onlyA: onlyA.filter((e) => !ch.has(`${e.operation}|${e.source}`)), onlyB: onlyB.filter((e) => !ch.has(`${e.operation}|${e.source}`)), changed };
}
