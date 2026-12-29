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
 * Rebuild ledgers on disk (~/.config/filelens/ledgers/<name>/ledger.json): build one from a website capture or a
 * JavaScript app, check a rebuild against it (a capture of the rebuilt site, or the rebuilt code), mark items by
 * hand with a reason or an evidence file, and run the claim check.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { buildGraph } from '../src/core/jsapp';
import { checkWithCapture, checkWithGraph, claimCheck, ledgerCoverage, ledgerFromCapture, ledgerFromGraph, type Ledger, type Status } from '../src/core/ledger';
import { collectJs } from './jsfiles';
import { capturesDir, loadCapture } from './webCompare';

export const ledgersDir = () => join(homedir(), '.config', 'filelens', 'ledgers');
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
/** A file's SHA-256; for a folder, of its file list with each file's SHA-256 (so any change shows). */
export function fingerprint(p: string): string | undefined {
  if (!existsSync(p)) return undefined; const st = statSync(p); if (st.isFile()) return sha(p);
  const h = createHash('sha256'); const walk = (d: string, depth: number) => { if (depth > 20) return; for (const n of readdirSync(d).sort()) { if (n === 'node_modules' || n === '.git' || n === 'standin') continue; const f = join(d, n); const s = statSync(f); if (s.isDirectory()) walk(f, depth + 1); else if (s.size < 200_000_000) h.update(`${f.slice(p.length)}\0${sha(f)}\n`); } };
  walk(p, 0); return h.digest('hex');
}
const isCapture = (ref: string) => existsSync(join(ref, 'capture.json')) || ref.endsWith('capture.json') || (!isAbsolute(ref) && existsSync(join(capturesDir(), ref, 'capture.json')));
const captureFile = (ref: string) => { const c = loadCapture(ref); return { c, file: join(c.folder, 'capture.json') }; };

export function ledgerPath(ref: string) {
  const cands = [ref, join(ref, 'ledger.json'), join(ledgersDir(), ref, 'ledger.json')]; const f = cands.find((x) => x.endsWith('ledger.json') && existsSync(x));
  if (!f) throw new Error(`No rebuild ledger ${ref} (give its name from filelens_ledgers, its folder or ledger.json).`); return f;
}
export const loadLedger = (ref: string) => JSON.parse(readFileSync(ledgerPath(ref), 'utf8')) as Ledger;
const save = (l: Ledger) => { const d = join(ledgersDir(), l.name); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'ledger.json'), JSON.stringify(l, null, 1)); return join(d, 'ledger.json'); };

/** Build a ledger from a website capture (name or folder) or a JavaScript app (script, folder, ZIP or app.asar). */
export async function buildLedger(source: string, o: { name?: string } = {}) {
  let l: Ledger;
  if (isCapture(source)) { const { c, file } = captureFile(source); l = { kind: 'filelens-ledger', version: 1, name: '', created: new Date().toISOString(), source: { kind: 'website capture', ref: file, sha256: sha(file), label: `${c.startUrl} (${c.startedAt})` }, expectations: ledgerFromCapture(c), checks: [] }; }
  else { if (!isAbsolute(source) || !existsSync(source)) throw new Error(`${source}: give a website capture (name or folder) or the full path of a JavaScript app.`); const files = await collectJs(source);
    // What a checklist leaves out counts as done when the rebuild is checked, so it is made from the whole app or not at all.
    if (files.unread) throw new Error(`${source}: ${files.unread.slice(0, 3).join(' ')} No checklist was made.`);
    if (!files.scripts.length) throw new Error(`${source}: no JavaScript found.`);
    l = { kind: 'filelens-ledger', version: 1, name: '', created: new Date().toISOString(), source: { kind: 'javascript app', ref: source, sha256: fingerprint(source), label: basename(source) }, expectations: ledgerFromGraph(buildGraph(files.scripts)), checks: [] }; }
  if (!l.expectations.length) throw new Error('Nothing to put in a ledger: no pages, forms, buttons, links, API calls, tools or fonts (capture), or no endpoints, routes, settings or tools (code).');
  const base = (o.name ?? `${l.source.label.replace(/^https?:\/\//, '').replace(/ \(.*$/, '')}-${l.created.slice(0, 10)}`).replace(/[^\w.-]+/g, '_').slice(0, 80) || 'ledger';
  let name = base, i = 2; while (existsSync(join(ledgersDir(), name))) name = `${base}-${i++}`; l.name = name;
  return { file: save(l), ledger: l, coverage: ledgerCoverage(l) };
}
/** Check a rebuild: a capture of the rebuilt site (name or folder) or the rebuilt code (full path). */
export async function checkLedger(ref: string, rebuild: string) {
  const l = loadLedger(ref); let r: { proven: number; failed: number }, unread: string[] | undefined;
  if (isCapture(rebuild)) { const { c, file } = captureFile(rebuild); if (file === l.source.ref) throw new Error('That is the capture the ledger was made from; capture the rebuild and check that.'); r = checkWithCapture(l, c, { path: file, sha256: sha(file) }); }
  else { if (!isAbsolute(rebuild) || !existsSync(rebuild)) throw new Error(`${rebuild}: give a capture of the rebuild or the full path of its code.`); if (rebuild === l.source.ref) throw new Error('That is the original the ledger was made from.'); const files = await collectJs(rebuild); unread = files.unread; r = checkWithGraph(l, buildGraph(files.scripts), { path: rebuild, sha256: fingerprint(rebuild) }); }
  return { file: save(l), ...r, coverage: ledgerCoverage(l), ...(unread ? { notRead: unread } : {}) };
}
/** Mark items by hand: out of scope (with a reason), open again, or proven by an evidence file (its fingerprint is kept). */
export function markLedger(ref: string, ids: string[], status: Status, o: { reason?: string; evidence?: string } = {}) {
  const l = loadLedger(ref); const changed: string[] = [];
  if (status === 'proven' && !o.evidence) throw new Error('Proven needs proof: give an evidence file (a capture, a report, a screenshot…). A reason alone is not proof.');
  if (o.evidence && (!isAbsolute(o.evidence) || !existsSync(o.evidence))) throw new Error(`${o.evidence}: give the full path of an existing file.`);
  for (const id of ids) {
    const e = l.expectations.find((x) => x.id === id); if (!e) throw new Error(`No item ${id} in ${l.name}.`);
    e.status = status; e.note = o.reason;
    if (o.evidence) e.proof.push({ kind: 'evidence', ref: o.evidence, sha256: fingerprint(o.evidence), detail: o.reason ?? `evidence file ${basename(o.evidence)}`, at: new Date().toISOString() });
    else if (o.reason) e.proof.push({ kind: 'note', ref: '', detail: `${status}: ${o.reason}`, at: new Date().toISOString() });
    changed.push(id);
  }
  return { file: save(l), changed, coverage: ledgerCoverage(l) };
}
export const ledgerClaim = (ref: string) => { const l = loadLedger(ref); return { name: l.name, source: l.source.label, ...claimCheck(l, fingerprint) }; };
export const ledgerShow = (ref: string) => { const l = loadLedger(ref); return { name: l.name, file: ledgerPath(ref), source: l.source, checks: l.checks, coverage: ledgerCoverage(l), expectations: l.expectations }; };
export function listLedgers() {
  const d = ledgersDir(); if (!existsSync(d)) return [];
  return readdirSync(d).filter((n) => existsSync(join(d, n, 'ledger.json'))).map((n) => { try { const l = JSON.parse(readFileSync(join(d, n, 'ledger.json'), 'utf8')) as Ledger; const c = ledgerCoverage(l); return { name: n, source: l.source.label, sourceRef: l.source.ref, created: l.created, items: c.inScope, proven: c.proven, percent: c.percent }; } catch { return { name: n, source: '?', sourceRef: '', created: '', items: 0, proven: 0, percent: 0 }; } }).sort((a, b) => b.created.localeCompare(a.created));
}
export const ledgerFolder = (ref: string) => dirname(ledgerPath(ref));
