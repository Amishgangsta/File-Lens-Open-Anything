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
 * Build projects: the folders the builder made (each has REQUEST.json). File Lens keeps a list of them in
 * ~/.config/filelens/projects.json (added when a build starts, or by hand), so they can be listed, looked at,
 * renamed, copied, opened, and taken off the list or moved to the bin.
 */
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { cleanRoomOn } from '../agent/settingsStore';

interface Entry { dir: string; label?: string; added: string }
const listFile = () => join(homedir(), '.config', 'filelens', 'projects.json');
const load = (): Entry[] => { try { return (JSON.parse(readFileSync(listFile(), 'utf8')) as { projects: Entry[] }).projects ?? []; } catch { return []; } };
const store = (l: Entry[]) => { mkdirSync(dirname(listFile()), { recursive: true }); writeFileSync(listFile(), JSON.stringify({ projects: l }, null, 1)); };
const isBuild = (d: string) => existsSync(join(d, 'REQUEST.json'));
function request(d: string): Record<string, unknown> { try { return JSON.parse(readFileSync(join(d, 'REQUEST.json'), 'utf8')) as Record<string, unknown>; } catch { return {}; } }
/** A build folder holds the brief, the app and the builder's log. Only one that was in Clean room from the first day has nothing from inside the original. */
export const buildFromOutside = (d: string) => request(d).cleanRoom === true;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.godot', 'Library']);
function size(d: string): { files: number; bytes: number } {
  let files = 0, bytes = 0; const walk = (p: string, depth: number) => { if (depth > 12 || files > 50_000) return; for (const n of readdirSync(p)) { if (SKIP.has(n)) continue; const f = join(p, n); let s; try { s = statSync(f); } catch { continue; } if (s.isDirectory()) walk(f, depth + 1); else { files++; bytes += s.size; } } };
  try { walk(d, 0); } catch { /* gone */ } return { files, bytes };
}
/** The last build check (CHECK.json) and how many captures the checks took (check/). */
function checks(d: string) {
  let last: { at: string; layoutMatch: number | null; features: unknown } | null = null;
  try { const c = JSON.parse(readFileSync(join(d, 'CHECK.json'), 'utf8')) as { checkedAt: string; layout?: { average?: number }; featureCounts?: unknown }; last = { at: c.checkedAt, layoutMatch: c.layout?.average ?? null, features: c.featureCounts ?? null }; } catch { /* never checked */ }
  let runs = 0; try { runs = readdirSync(join(d, 'check')).filter((n) => existsSync(join(d, 'check', n, 'capture.json'))).length; } catch { /* none */ }
  return { last, runs };
}
/** Find a project by its folder, its label or its app name. */
function find(ref: string): Entry {
  const l = load(); const r = isAbsolute(ref) ? resolve(ref) : ref;
  const e = l.find((x) => x.dir === r) ?? l.find((x) => x.label === ref) ?? l.find((x) => String(request(x.dir).appName ?? '') === ref);
  if (!e) throw new Error(`No project ${ref} (see filelens_projects; add a build folder with filelens_project_add).`); return e;
}

/** Put a build folder on the list (done by the app when a build starts). */
export function projectAdd(dir: string, label?: string) {
  const d = resolve(dir); if (!isAbsolute(dir) || !isBuild(d)) throw new Error(`${dir}: give the full path of a build folder made by File Lens (it has REQUEST.json).`);
  const l = load(); const e = l.find((x) => x.dir === d);
  if (e) { if (label) e.label = label; } else l.push({ dir: d, label, added: new Date().toISOString() });
  store(l); return projectShow(d);
}
export function projectsList() {
  return load().map((e) => { const r = request(e.dir); const c = checks(e.dir);
    return { name: e.label ?? String(r.appName ?? basename(e.dir)), dir: e.dir, exists: isBuild(e.dir), appName: r.appName ?? null, stack: r.stack ?? null, sourceKind: r.sourceKind ?? null, started: r.startedAt ?? null, lastCheck: c.last?.at ?? null, layoutMatch: c.last?.layoutMatch ?? null }; })
    .sort((a, b) => String(b.started ?? '').localeCompare(String(a.started ?? '')));
}
export function projectShow(ref: string) {
  const e = find(ref); const r = request(e.dir); const log = join(e.dir, 'build-activity.log');
  const tail = cleanRoomOn() && !buildFromOutside(e.dir) ? ['Not shown: Clean room is on, and this build was worked on in Deep.'] : existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n').slice(-15) : [];
  return { name: e.label ?? String(r.appName ?? basename(e.dir)), dir: e.dir, exists: isBuild(e.dir), request: { appName: r.appName, stack: r.stack, sourceKind: r.sourceKind, fidelity: r.fidelity, model: r.model, maxBudgetUsd: r.maxBudgetUsd, startedAt: r.startedAt, notes: r.notes }, size: size(e.dir), checks: checks(e.dir), hasBrief: existsSync(join(e.dir, 'BRIEF.md')), recentActivity: tail };
}
/** A new name on the list (the folder and the build are not changed). */
export function projectRename(ref: string, label: string) {
  const name = label.trim(); if (!name || name.length > 80) throw new Error('Give a name of 1 to 80 characters.');
  const l = load(); const e = l.find((x) => x.dir === find(ref).dir)!; e.label = name; store(l); return projectShow(e.dir);
}
/** Copy a project to a new folder (without node_modules, build output and .git) and put the copy on the list. */
export function projectDuplicate(ref: string, to: string) {
  const e = find(ref); const dest = resolve(to);
  if (!isAbsolute(to)) throw new Error('Give the full path of the new folder.'); if (existsSync(dest)) throw new Error(`${dest} already exists.`);
  if (dest.startsWith(e.dir + '/')) throw new Error('The copy cannot go inside the project.');
  cpSync(e.dir, dest, { recursive: true, filter: (src) => !SKIP.has(basename(src)) || src === e.dir });
  return projectAdd(dest, `${e.label ?? String(request(e.dir).appName ?? basename(e.dir))} (copy)`);
}
/** Take a project off the list; with moveToBin, its folder also goes to the bin (it can be restored from there). */
export function projectForget(ref: string, o: { moveToBin?: boolean; confirmed?: boolean } = {}) {
  const e = find(ref);
  if (o.moveToBin) {
    if (!o.confirmed) throw new Error(`Moving ${e.dir} to the bin needs confirmed: true.`);
    if (!isBuild(e.dir)) throw new Error(`${e.dir} is not a build folder any more; only taking it off the list.`);
    execFileSync('gio', ['trash', e.dir], { timeout: 60_000 });
  }
  store(load().filter((x) => x.dir !== e.dir));
  return { name: e.label ?? basename(e.dir), dir: e.dir, offTheList: true, movedToBin: !!o.moveToBin };
}
/** Open the project's folder in the file manager. */
export function projectOpenFolder(ref: string) {
  const e = find(ref); if (!existsSync(e.dir)) throw new Error(`${e.dir} is gone.`);
  spawn('xdg-open', [e.dir], { detached: true, stdio: 'ignore' }).unref(); return { opened: e.dir };
}
