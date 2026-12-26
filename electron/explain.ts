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
 * "Explain this": reads one program or web recording, writes the plain answers about it (src/core/explain.ts) into a folder of
 * File Lens's own, and opens them in PlainSight. The original is only read, never run or changed. A program's code is
 * recovered in the background and put beside the answers when all of it is ready.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { basename, extname, isAbsolute, join, resolve } from 'node:path';

import { verifyAuthenticode } from '../src/core/authenticode';
import { inspectElf } from '../src/core/elf';
import { explainLinux, explainRecording, explainWindows, type Answers, type ExplainFile } from '../src/core/explain';
import { readWebRecording } from '../src/core/netrec';
import { inspectPe } from '../src/core/pe';
import { PLAINSIGHT_TYPES, atLeast, plainsightPath, plainsightVersion, refuseItself, viewInPlainSight } from './plainsight';

export const NEEDS_PLAINSIGHT = '1.4';
const ENDING = '.answers.json';
/** The File Lens agent, which recovers the code in a process of its own. */
export interface AgentCommand { command: string; args: string[]; env?: Record<string, string> }
export interface ExplainOptions { root: string; version: string; agent: AgentCommand }

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const write = (file: string, text: string | Uint8Array) => { writeFileSync(`${file}.new`, text, { mode: 0o600 }); renameSync(`${file}.new`, file); };

/** The answers about one file, from its bytes. `code` says whether its code can be recovered. */
export async function answersFor(file: string, bytes: Uint8Array): Promise<{ answers: Answers; code: boolean }> {
  const f: ExplainFile = { name: basename(file), path: file, size: bytes.length, sha256: sha256(bytes), madeBy: 'File Lens' };
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return { answers: explainLinux(f, inspectElf(bytes), bytes), code: true };
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
    const r = inspectPe(bytes);
    return { answers: explainWindows(f, r, await verifyAuthenticode(bytes, r.signatureLayout)), code: !r.dotnet };
  }
  return { answers: explainRecording(f, await readWebRecording(bytes, f.name)), code: false };
}

/** What a folder of answers is about: the original's place, size, time and fingerprint when it was read. */
interface Source { path: string; size: number; mtimeMs: number; sha256: string }
const SOURCE = '.source.json';
/** Whether the original is still there with the same content. It is read again only when its size is right and its time is not. */
function unchanged(s: Source): boolean {
  try {
    const now = statSync(s.path); if (!now.isFile() || now.size !== s.size) return false;
    return now.mtimeMs === s.mtimeMs || sha256(readFileSync(s.path)) === s.sha256;
  } catch { return false; }
}
/** Removes answers, code and copies whose original was deleted or replaced, so that no copy of a deleted recording stays behind. */
export function tidy(root: string): void {
  if (!existsSync(root)) return;
  for (const d of readdirSync(root)) {
    if (!/^[0-9a-f]{16}$/.test(d)) continue;
    const folder = join(root, d); let s: Source | null = null;
    try { s = JSON.parse(readFileSync(join(folder, SOURCE), 'utf8')) as Source; } catch { /* unfinished: goes too */ }
    if (s && unchanged(s)) continue;
    drop(folder);
  }
}
/** Removes one folder of answers, and stops the work on it. */
function drop(folder: string): void {
  const p = running.get(folder); if (p) { running.delete(folder); p.kill(); }
  rmSync(folder, { recursive: true, force: true });
}

const running = new Map<string, ChildProcess>();
const setState = (folder: string, state: string, version: string) => write(join(folder, '.code.json'), JSON.stringify({ state, version }));
const readState = (folder: string) => { try { return JSON.parse(readFileSync(join(folder, '.code.json'), 'utf8')) as { state?: string; version?: string }; } catch { return {}; } };

/**
 * The name a file gets in its folder of answers. Names that start with a dot are File Lens's own notes, and PlainSight does not
 * list them or other answers. A very long name is cut before its ending, so that ".answers.json" still fits in the 255 bytes
 * a name may have.
 */
export function nameHere(original: string): string {
  let name = original.replace(/^\.+/, '') || 'file'; if (name.toLowerCase().endsWith(ENDING)) name += '.har';
  const end = extname(name).length <= 20 ? extname(name) : ''; const stem = [...name.slice(0, name.length - end.length)];
  while (Buffer.byteLength(stem.join('') + end) > 200) stem.pop();
  return stem.join('') + end;
}
/** Whether the code in a folder was recovered from the file with this fingerprint: every "SHA-256" line of its index must say so. */
function codeOf(folder: string, sha: string): boolean {
  try {
    const said = [...readFileSync(join(folder, 'index.md'), 'utf8').matchAll(/^SHA-256 ([0-9a-f]{64})\b/gim)].map((m) => m[1].toLowerCase());
    return said.length > 0 && said.every((x) => x === sha) && readdirSync(folder).some((n) => n.endsWith('.c'));
  } catch { return false; }
}
/** Recovers the code of a program into <folder>/code, which appears only when it is complete. */
function recoverCode(folder: string, file: string, sha: string, o: ExplainOptions): void {
  if (running.has(folder)) return;
  const code = join(folder, 'code'), part = join(folder, '.code-part'); const had = readState(folder);
  if (had.state === 'ready' && had.version === o.version && codeOf(code, sha)) return;
  rmSync(part, { recursive: true, force: true }); setState(folder, 'working', o.version);
  const p = spawn(o.agent.command, [...o.agent.args, 'decompile-folder', file, part], { env: { ...process.env, ...o.agent.env }, stdio: 'ignore' });
  running.set(folder, p);
  try { if (p.pid) setPriority(p.pid, 19); } catch { /* runs at normal priority */ }
  const end = (ok: boolean) => {
    if (running.get(folder) !== p) return;
    running.delete(folder);
    try {
      // The agent reads the program itself and writes down its fingerprint: code of a file that was replaced meanwhile does not count.
      const good = ok && codeOf(part, sha);
      if (good) { rmSync(code, { recursive: true, force: true }); renameSync(part, code); } else rmSync(part, { recursive: true, force: true });
      setState(folder, good ? 'ready' : 'failed', o.version);
    } catch { /* the folder is gone */ }
  };
  p.once('error', () => end(false)); p.once('exit', (n) => end(n === 0));
}

/** File Lens is closing: the code that is not ready yet is given up, and PlainSight is told so. */
export function stopRecovering(): void {
  for (const [folder, p] of [...running]) {
    running.delete(folder); p.kill();
    try { rmSync(join(folder, '.code-part'), { recursive: true, force: true }); setState(folder, 'stopped', ''); } catch { /* the folder is gone */ }
  }
}
export const recovering = () => running.size;

export function explainStatus(): { installed: boolean; version: string | null; enough: boolean } {
  const bin = process.platform === 'linux' ? plainsightPath() : null; const version = bin ? plainsightVersion(bin) : null;
  return { installed: !!bin, version, enough: !!version && atLeast(version, NEEDS_PLAINSIGHT) };
}

/** Writes the answers about a file and opens them in PlainSight. */
export async function explainThis(file: string, o: ExplainOptions, waitMs?: number): Promise<{ answers: string; with: string }> {
  const s = explainStatus();
  if (!s.installed) throw new Error('PlainSight is not installed on this computer.');
  if (!s.enough) throw new Error(`"Explain this" needs PlainSight ${NEEDS_PLAINSIGHT} or newer. This computer has ${s.version ?? 'an older one'}.`);
  if (!isAbsolute(file)) throw new Error('The file is not available.');
  const abs = resolve(file);
  if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error('The file is not available.');
  const bin = plainsightPath(); if (bin) refuseItself(bin, abs);
  tidy(o.root);
  // Read once: the answers and the copy beside them come from the same bytes, whatever happens to the file meanwhile.
  const { size, mtimeMs } = statSync(abs); const bytes = new Uint8Array(readFileSync(abs));
  const { answers, code } = await answersFor(abs, bytes);
  const folder = join(o.root, answers.sha256.slice(0, 16)); const first = !existsSync(folder); mkdirSync(folder, { recursive: true, mode: 0o700 });
  const name = nameHere(basename(abs));
  const out = join(folder, name + ENDING);
  // The same file may have been explained under another name: what was written under that name goes.
  for (const d of readdirSync(folder, { withFileTypes: true })) if (d.isFile() && !d.name.startsWith('.') && ![name, name + ENDING].includes(d.name)) rmSync(join(folder, d.name), { force: true });
  write(join(folder, SOURCE), JSON.stringify({ path: abs, size, mtimeMs, sha256: answers.sha256 } satisfies Source)); write(out, JSON.stringify(answers));
  // The recording is put beside its answers, so PlainSight can show all of it.
  if (answers.kind === 'recording') { if (PLAINSIGHT_TYPES.test(name)) write(join(folder, name), bytes); }
  else if (code) recoverCode(folder, abs, answers.sha256, o);
  try { const opened = await viewInPlainSight(out, waitMs); return { answers: out, with: opened.with }; } catch (e) { if (first) drop(folder); throw e; }
}
