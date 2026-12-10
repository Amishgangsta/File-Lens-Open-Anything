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
 * and the command line / AI tools. Writes go through a temporary file, so a notebook is never half written.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { emptyNotebook, type Notebook } from '../src/core/notebook';

export const notebooksDir = () => join(homedir(), '.config', 'filelens', 'notebooks');
const fileFor = (key: string) => {
  const m = /^filelens\.notebook\.([a-z-]+)\.([0-9a-f]{64})$/.exec(key); if (!m) throw new Error('Not a notebook key.');
  return join(notebooksDir(), `${m[1]}.${m[2]}.json`);
};
export function readNotebook(key: string): Notebook | null {
  try { const n = JSON.parse(readFileSync(fileFor(key), 'utf8')) as Notebook; return n.version === 1 && n.targetKey === key ? n : null; } catch { return null; }
}
export const notebookOrEmpty = (key: string) => readNotebook(key) ?? emptyNotebook(key);
export function writeNotebook(n: Notebook) {
  const f = fileFor(n.targetKey); mkdirSync(notebooksDir(), { recursive: true });
  writeFileSync(`${f}.tmp`, JSON.stringify(n, null, 1)); renameSync(`${f}.tmp`, f); return f;
}
/** Every notebook, newest change first. */
export function listNotebooks() {
  const d = notebooksDir(); if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => f.endsWith('.json')).flatMap((f) => { try { const n = JSON.parse(readFileSync(join(d, f), 'utf8')) as Notebook;
    return [{ key: n.targetKey, target: n.target?.name ?? f, path: n.target?.path, kind: n.target?.kind, findings: n.findings.length, openQuestions: n.questions.filter((q) => q.status === 'open').length, testing: (n.ideas ?? []).filter((i) => i.status === 'testing').length, lastChange: n.journal?.[n.journal.length - 1]?.at ?? '' }]; } catch { return []; } })
    .sort((a, b) => b.lastChange.localeCompare(a.lastChange));
}
