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
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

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

export function loadCodeNotes(sha256: string, path = ''): CodeNotes {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('A program is known by its SHA-256.');
  try { const n = JSON.parse(readFileSync(file(sha256), 'utf8')) as CodeNotes; if (n.kind === 'filelens-code-notes') return { ...n, file: n.file || path }; } catch { /* none yet */ }
  return { kind: 'filelens-code-notes', version: 1, sha256, file: path, updated: now(), names: {}, comments: {}, inline: {}, bookmarks: {} };
}
function save(n: CodeNotes) {
  mkdirSync(codeNotesDir(), { recursive: true }); n.updated = now();
  const f = file(n.sha256), tmp = `${f}.tmp`; writeFileSync(tmp, JSON.stringify(n, null, 1)); renameSync(tmp, f); return n;
}
/** A name rizin and readers can use: starts with a letter or _, no spaces, at most 200 characters. */
export function checkName(name: string): string {
  const t = name.trim();
  // Only these characters: rizin reads @ ~ > < $ ; | as commands, so a name can never run anything.
  if (!/^[A-Za-z_][\w.:-]{0,199}$/.test(t)) throw new Error(`"${name}" can't be a name: start with a letter or _, then letters, digits, _ . : - (no spaces).`);
  return t;
}
/** Set (or with an empty name, take back) names. Each name must be unique among your names. */
export function setNames(sha256: string, path: string, list: { addr: number; name: string; was?: string }[]) {
  const n = loadCodeNotes(sha256, path); const changed: { address: string; name: string | null; was?: string }[] = [];
  for (const x of list) {
    const k = key(x.addr);
    if (!x.name.trim()) { if (n.names[k]) { changed.push({ address: k, name: null, was: n.names[k].was }); delete n.names[k]; } continue; }
    const name = checkName(x.name); const clash = Object.entries(n.names).find(([a, v]) => a !== k && v.name === name);
    if (clash) throw new Error(`The name ${name} is already used at ${clash[0]}.`);
    n.names[k] = { name, was: n.names[k]?.was ?? x.was, at: now() }; changed.push({ address: k, name, was: n.names[k].was });
  }
  save(n); return { changed, notes: n };
}
export function setComment(sha256: string, path: string, addr: number, text: string, inline = false) {
  const n = loadCodeNotes(sha256, path); const box = inline ? n.inline : n.comments; const k = key(addr);
  if (text.trim()) box[k] = { text: text.trim().slice(0, 4000), at: now() }; else delete box[k];
  save(n); return { address: k, inline, text: text.trim() || null };
}
export function setBookmark(sha256: string, path: string, addr: number, label: string | null) {
  const n = loadCodeNotes(sha256, path); const k = key(addr);
  if (label === null) delete n.bookmarks[k]; else n.bookmarks[k] = { label: label.trim().slice(0, 200) || k, at: now() };
  save(n); return { address: k, label: label === null ? null : n.bookmarks[k].label };
}
/** Every program that has notes. */
export function listCodeNotes() {
  const d = codeNotesDir(); if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => /^[0-9a-f]{64}\.json$/.test(f)).map((f) => { try { const n = JSON.parse(readFileSync(join(d, f), 'utf8')) as CodeNotes; return { sha256: n.sha256, file: n.file, updated: n.updated, names: Object.keys(n.names).length, comments: Object.keys(n.comments).length + Object.keys(n.inline).length, bookmarks: Object.keys(n.bookmarks).length }; } catch { return null; } }).filter((x) => x !== null);
}
/** Rizin commands that give rizin the same names (so its listings show them): one per name. */
export function rizinNameCommands(n: CodeNotes, isFunction: (addr: number) => boolean): string[] {
  return Object.entries(n.names).map(([a, v]) => (isFunction(parseInt(a, 16)) ? `afn ${v.name} @ ${a}` : `f ${v.name} @ ${a}`));
}
