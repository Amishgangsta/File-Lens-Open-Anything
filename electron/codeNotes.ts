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
 * Your names, comments and bookmarks for a program's code, kept per file (by its SHA-256) in
 * ~/.config/filelens/code-notes/<sha256>.json, shared by the desktop app and the command line / AI tools. A name
 * replaces the function's or address's name everywhere File Lens shows it (and in rizin's own listings); comments
 * sit above an instruction or at the end of its line; bookmarks are places to come back to.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { changeFile } from './fileLock';

export interface CodeNotes {
  kind: 'filelens-code-notes'; version: 1; sha256: string; file: string; updated: string;
  /** address (0x… hex) → your name, and the name it had before */
  names: Record<string, { name: string; was?: string; at: string }>;
  comments: Record<string, { text: string; at: string }>;
  inline: Record<string, { text: string; at: string }>;
  bookmarks: Record<string, { label: string; at: string }>;
}
export const codeNotesDir = () => join(homedir(), '.config', 'filelens', 'code-notes');
const key = (addr: number) => '0x' + addr.toString(16);
const file = (sha: string) => join(codeNotesDir(), `${sha}.json`);
const now = () => new Date().toISOString();

const box = (x: unknown, field: string) => !!x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((v) => typeof (v as Record<string, unknown> | null)?.[field] === 'string');
/** What is kept for a program (nothing yet: empty). A file that is there but can't be read is an error. */
function readCodeNotes(sha256: string, path: string): CodeNotes {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('A program is known by its SHA-256.');
  const f = file(sha256); let text: string, n: CodeNotes | undefined;
  try { text = readFileSync(f, 'utf8'); } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`Your names and comments for this program can't be read, so nothing is written to them: ${(err as Error).message}`);
    return { kind: 'filelens-code-notes', version: 1, sha256, file: path, updated: now(), names: {}, comments: {}, inline: {}, bookmarks: {} };
  }
  try { n = JSON.parse(text) as CodeNotes; } catch { /* damaged */ }
  if (n?.kind === 'filelens-code-notes' && n.version === 1 && n.sha256 === sha256 && box(n.names, 'name') && box(n.comments, 'text') && box(n.inline, 'text') && box(n.bookmarks, 'label')) return { ...n, file: n.file || path };
  throw new Error(`Your names and comments for this program ${Number(n?.version) > 1 ? 'were written by a newer File Lens' : 'are damaged'}, so nothing is written to them: ${f}`);
}
/** For showing the code: when the notes can't be read there are none, and `problem` says why. */
export function loadCodeNotes(sha256: string, path = ''): CodeNotes & { problem?: string } {
  try { return readCodeNotes(sha256, path); } catch (err) {
    return { kind: 'filelens-code-notes', version: 1, sha256, file: path, updated: now(), names: {}, comments: {}, inline: {}, bookmarks: {}, problem: (err as Error).message };
  }
}
/** Too long is said, not cut off. */
const upTo = (max: number, what: string, text: string) => { const t = text.trim(); if (t.length > max) throw new Error(`${what} can have ${max.toLocaleString()} characters; this one has ${t.length.toLocaleString()}. Nothing was changed.`); return t; };
/** Change them as they are on disk at that moment. `edit` may be called again. */
async function change<T>(sha256: string, path: string, edit: (n: CodeNotes) => T): Promise<{ notes: CodeNotes; result: T }> {
  let out!: { notes: CodeNotes; result: T };
  readCodeNotes(sha256, path); // says at once what is wrong
  await changeFile(file(sha256), () => { const notes = readCodeNotes(sha256, path); out = { notes, result: edit(notes) }; notes.updated = now(); return JSON.stringify(notes, null, 1); });
  return out;
}
/** A name rizin and readers can use: starts with a letter or _, no spaces, at most 200 characters. */
export function checkName(name: string): string {
  const t = name.trim();
  // Only these characters: rizin reads @ ~ > < $ ; | as commands, so a name can never run anything.
  if (!/^[A-Za-z_][\w.:-]{0,199}$/.test(t)) throw new Error(`"${name}" can't be a name: start with a letter or _, then letters, digits, _ . : - (no spaces).`);
  return t;
}
/** Set (or with an empty name, take back) names. Each name must be unique among your names. */
export async function setNames(sha256: string, path: string, list: { addr: number; name: string; was?: string }[]) {
  const { notes, result } = await change(sha256, path, (n) => {
    const changed: { address: string; name: string | null; was?: string }[] = [];
    for (const x of list) {
      const k = key(x.addr);
      if (!x.name.trim()) { if (n.names[k]) { changed.push({ address: k, name: null, was: n.names[k].was }); delete n.names[k]; } continue; }
      const name = checkName(x.name); const clash = Object.entries(n.names).find(([a, v]) => a !== k && v.name === name);
      if (clash) throw new Error(`The name ${name} is already used at ${clash[0]}.`);
      n.names[k] = { name, was: n.names[k]?.was ?? x.was, at: now() }; changed.push({ address: k, name, was: n.names[k].was });
    }
    return changed;
  });
  return { changed: result, notes };
}
export async function setComment(sha256: string, path: string, addr: number, text: string, inline = false) {
  const k = key(addr), t = upTo(4000, 'A comment', text), { notes } = await change(sha256, path, (n) => { const at = inline ? n.inline : n.comments; if (t) at[k] = { text: t, at: now() }; else delete at[k]; });
  return { address: k, inline, text: t || null, notes };
}
export async function setBookmark(sha256: string, path: string, addr: number, label: string | null) {
  const k = key(addr), t = upTo(200, 'The name of a bookmark', label ?? ''), { notes } = await change(sha256, path, (n) => { if (label === null) delete n.bookmarks[k]; else n.bookmarks[k] = { label: t || k, at: now() }; });
  return { address: k, label: label === null ? null : notes.bookmarks[k].label, notes };
}
/** Every program that has notes; one whose notes can't be read is in it with the reason. */
export function listCodeNotes() {
  const d = codeNotesDir(); if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => /^[0-9a-f]{64}\.json$/.test(f)).map((f) => { const n = loadCodeNotes(f.slice(0, 64)); return { sha256: n.sha256, file: n.file, updated: n.updated, names: Object.keys(n.names).length, comments: Object.keys(n.comments).length + Object.keys(n.inline).length, bookmarks: Object.keys(n.bookmarks).length, ...(n.problem ? { problem: n.problem } : {}) }; });
}
/** Rizin commands that give rizin the same names (so its listings show them): one per name. */
export function rizinNameCommands(n: CodeNotes, isFunction: (addr: number) => boolean): string[] {
  return Object.entries(n.names).map(([a, v]) => (isFunction(parseInt(a, 16)) ? `afn ${v.name} @ ${a}` : `f ${v.name} @ ${a}`));
}
