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
 * Notebooks on disk (~/.config/filelens/notebooks/<kind>.<sha256>.json), one per target, shared by the desktop app
 * and the command line / AI tools. Every change is made to what is on disk at that moment (one writer at a time), so
 * nobody writes over what somebody else wrote. A file that can't be read is never written over either.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, watch } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { emptyNotebook, goOnFrom, isEmpty, startOver, type Notebook } from '../src/core/notebook';
import { mergeNotebooks, sameContents } from '../src/core/notebookMerge';
import { changeFile } from './fileLock';

export const notebooksDir = () => join(homedir(), '.config', 'filelens', 'notebooks');
const fileFor = (key: string) => {
  const m = /^filelens\.notebook\.([a-z-]+)\.([0-9a-f]{64})$/.exec(key); if (!m) throw new Error('Not a notebook key.');
  return join(notebooksDir(), `${m[1]}.${m[2]}.json`);
};
/** A notebook that is there but makes no sense. */
export class DamagedNotebook extends Error {}
const list = (x: unknown, ids: boolean) => Array.isArray(x) && x.every((e) => e && typeof e === 'object' && (!ids || typeof (e as { id?: unknown }).id === 'string'));
/** The notebook on disk, or null when there is none yet. One that is there but can't be read is an error, also when it is empty. */
export function readNotebook(key: string): Notebook | null {
  const f = fileFor(key); let text: string;
  try { text = readFileSync(f, 'utf8'); } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null; throw new Error(`The notebook can't be read, so nothing is written to it: ${(err as Error).message}`); }
  let n: Notebook | undefined; try { n = JSON.parse(text) as Notebook; } catch { /* damaged */ }
  if (Number(n?.version) > 1) throw new Error(`The notebook was written by a newer File Lens, so nothing is written to it: ${f}`);
  if (n?.version === 1 && n.targetKey === key && typeof n.brief === 'string' && list(n.findings, true) && list(n.questions, true) && list(n.ideas ?? [], true) && list(n.plan ?? [], true) && list(n.journal ?? [], false)) return n;
  throw new DamagedNotebook(`The notebook is damaged, so nothing is written to it: ${f}`);
}
export const notebookOrEmpty = (key: string) => readNotebook(key) ?? emptyNotebook(key);

/** Change a notebook: `change` gets what is on disk now (null: none yet). It may be called twice. Returns the notebook as it is then. */
export async function changeNotebook(key: string, change: (there: Notebook | null) => Notebook): Promise<Notebook> {
  let result!: Notebook;
  await changeFile(fileFor(key), () => { const there = readNotebook(key); result = change(there); return there && sameContents(there, result) ? null : JSON.stringify(result, null, 1); });
  return result;
}
/** What a window changed since `base` (what it last had from the disk) goes into the notebook, together with what others wrote meanwhile. */
export const addToNotebook = (base: Notebook, mine: Notebook): Promise<Notebook> => changeNotebook(mine.targetKey, (there) => (there ? mergeNotebooks(base, mine, there) : mine));
/** Start a notebook over. The old file, whatever is in it, is kept beside the new one. */
export async function resetNotebook(key: string, target: Notebook['target']): Promise<{ kept: string | null; notebook: Notebook }> {
  const f = fileFor(key), keep = beside(key, 'reset'); let notebook!: Notebook, kept: string | null = null;
  await changeFile(f, () => { if (existsSync(f)) { copyFileSync(f, keep); kept = keep; } notebook = startOver(key, target, kept ?? undefined); return JSON.stringify(notebook, null, 1); });
  return { kept, notebook };
}
const beside = (key: string, why: string) => join(notebooksDir(), `${why}-${Date.now()}-${key.split('.').slice(2).join('.')}.json.old`);
/** Put a damaged notebook aside, so that there can be a new one. Returns where it is, or null when there is no damaged one. */
export async function setAside(key: string): Promise<string | null> {
  const f = fileFor(key); let kept: string | null = null;
  await changeFile(f, () => { try { readNotebook(key); } catch (err) { if (!(err instanceof DamagedNotebook)) throw err; const keep = beside(key, 'damaged'); renameSync(f, keep); kept = keep; } return null; });
  return kept;
}
/** Tells which notebook was written, whoever did it (an empty key: any of them). */
export function watchNotebooks(written: (key: string) => void): () => void {
  mkdirSync(notebooksDir(), { recursive: true });
  const w = watch(notebooksDir(), (_event, name) => { const m = /^([a-z-]+)\.([0-9a-f]{64})\.json$/.exec(name ?? ''); if (m || !name) written(m ? `filelens.notebook.${m[1]}.${m[2]}` : ''); });
  w.on('error', () => w.close()); return () => w.close();
}
export type NotebookListed = { key: string; target: string; path?: string; kind?: string; findings: number; openQuestions: number; testing: number; lastChange: string; problem?: string };
/** Every notebook, newest change first; one that can't be read is in it with the reason. */
export function listNotebooks(): NotebookListed[] {
  const d = notebooksDir(); if (!existsSync(d)) return [];
  return readdirSync(d).flatMap((f): NotebookListed[] => {
    const m = /^([a-z-]+)\.([0-9a-f]{64})\.json$/.exec(f); if (!m) return []; const key = `filelens.notebook.${m[1]}.${m[2]}`;
    try { const n = notebookOrEmpty(key); return [{ key, target: n.target?.name ?? f, path: n.target?.path, kind: n.target?.kind, findings: n.findings.length, openQuestions: n.questions.filter((q) => q.status === 'open').length, testing: (n.ideas ?? []).filter((i) => i.status === 'testing').length, lastChange: n.journal?.[n.journal.length - 1]?.at ?? '' }]; }
    catch (err) { return [{ key, target: f, findings: 0, openQuestions: 0, testing: 0, lastChange: '', problem: (err as Error).message }]; }
  }).sort((a, b) => b.lastChange.localeCompare(a.lastChange));
}

const address = (url?: string) => { try { const u = new URL(url ?? ''); u.hash = ''; return u.href; } catch { return null; } };
/** Notebooks of the same website address with something in them, newest change first. Only offered, never put together by themselves: one address can show different people different pages. */
export function earlierNotebooks(key: string, url: string): NotebookListed[] {
  const here = address(url); if (!here || !key.startsWith('filelens.notebook.website.')) return [];
  return listNotebooks().filter((n) => n.key !== key && n.kind === 'website' && !n.problem && address(n.path) === here && !isEmpty(notebookOrEmpty(n.key)));
}
/** Goes on with one of them in this website's own notebook, as long as that one is empty. The earlier one stays as it is. */
export async function goOnWith(key: string, earlier: string, target: NonNullable<Notebook['target']>): Promise<Notebook> {
  if (!earlierNotebooks(key, target.path ?? '').some((n) => n.key === earlier)) throw new Error('There is no such earlier notebook of this address.');
  return changeNotebook(key, (there) => goOnFrom(notebookOrEmpty(earlier), there ?? emptyNotebook(key), target));
}
