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
 * The builder from the tools: start a rebuild (or a round of improvements), see how it is going, stop it, read its
 * activity, leave notes for the next round (and take them back), and check the build (install, build, features).
 * Starting runs the AI chosen for building, so it needs confirmed: true. A build started from the tool server keeps running while
 * the agent looks in; from the command line, start waits until the build ends.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { startBuild, type BuilderEvent, type BuildRequest, type BuildStack, type RunningBuild } from '../electron/builder';
import { checkBuild } from '../electron/rebuildCheck';
import { projectAdd } from '../electron/projects';
import { aiChoice, cleanRoomOn, extraSlot } from './settingsStore';
import type { HarnessId } from './ai/harness';

const STACKS: BuildStack[] = ['web', 'apple', 'rust', 'godot', 'unity', 'unreal'];
interface Live { build: RunningBuild; startedAt: string; plan: { text: string; state: string }[]; recent: string[]; result?: Extract<BuilderEvent, { type: 'result' }>; exit?: { code: number | null; signal: string | null }; error?: string; done: Promise<void> }
const live = new Map<string, Live>();
const dirOf = (p: string) => { if (!isAbsolute(p)) throw new Error('Give the full path of the build folder.'); return resolve(p); };

interface Note { id: string; text: string; at: string; used?: string }
const notesFile = (d: string) => join(d, '.filelens-notes.json');
const readNotes = (d: string): Note[] => { try { return JSON.parse(readFileSync(notesFile(d), 'utf8')) as Note[]; } catch { return []; } };
const writeNotes = (d: string, n: Note[]) => writeFileSync(notesFile(d), JSON.stringify(n, null, 1));

export interface StartOptions { projectDir: string; brief?: string; briefFile?: string; appName?: string; stack?: string; sourceKind?: string; ai?: string; model?: string; refine?: boolean; confirmed?: boolean; wait?: boolean; command?: string }
/** Start a new build (brief and app name) or a round of improvements on an earlier one (refine: true). */
export async function rebuildStart(o: StartOptions) {
  if (!o.confirmed) throw new Error('A build starts the AI chosen for building: call again with confirmed: true.');
  const dir = dirOf(o.projectDir); if (live.has(dir)) throw new Error(`A build is already running in ${dir}.`);
  const saved = o.refine ? (() => { try { return JSON.parse(readFileSync(join(dir, 'REQUEST.json'), 'utf8')) as Partial<BuildRequest>; } catch { throw new Error(`${dir} has no REQUEST.json from an earlier build to improve.`); } })() : {};
  let brief = o.brief ?? ''; if (o.briefFile) { if (!isAbsolute(o.briefFile) || !existsSync(o.briefFile)) throw new Error(`${o.briefFile}: give the full path of the brief.`); brief = readFileSync(o.briefFile, 'utf8'); }
  if (!o.refine && brief.trim().length < 40) throw new Error('Give a brief (brief or briefFile): what the app is and does, at least a few sentences.');
  const stack = (o.stack ?? saved.stack ?? 'web') as BuildStack; if (!STACKS.includes(stack)) throw new Error(`stack is one of ${STACKS.join(', ')}.`);
  const appName = String(o.appName ?? saved.appName ?? '').trim(); if (!appName) throw new Error('Give the app\'s name (appName).');
  const notes = readNotes(dir).filter((n) => !n.used); const chosen = aiChoice('build');
  const harness = (o.ai ?? saved.ai?.harness ?? chosen.harness) as HarnessId; const model = o.model ?? (o.ai ? undefined : saved.ai?.model ?? saved.model ?? chosen.model);
  const req: BuildRequest = { projectDir: dir, appName, stack, briefMarkdown: o.refine ? '' : brief, refine: !!o.refine, sourceKind: o.sourceKind ?? saved.sourceKind, fidelity: saved.fidelity === 'own' ? 'own' : 'close', cleanRoom: cleanRoomOn(),
    notes: notes.length ? notes.map((n) => n.text).join('\n').slice(0, 2000) : undefined, ai: { harness, ...(model ? { model } : {}) }, extra: harness === 'extra' ? extraSlot() : undefined };
  if (!o.refine) mkdirSync(dir, { recursive: true });
  let resolveDone!: () => void; const done = new Promise<void>((r) => { resolveDone = r; });
  const l: Live = { build: undefined as unknown as RunningBuild, startedAt: new Date().toISOString(), plan: [], recent: [], done };
  const push = (t: string) => { l.recent.push(t.slice(0, 300)); if (l.recent.length > 40) l.recent.shift(); };
  l.build = startBuild(req, (e) => {
    if (e.type === 'activity') push(e.text); else if (e.type === 'tool') push(`${e.name} ${e.detail}`); else if (e.type === 'plan') l.plan = e.steps;
    else if (e.type === 'result') l.result = e; else if (e.type === 'error') { l.error = e.message; push(`error: ${e.message}`); }
    else if (e.type === 'exit') { l.exit = { code: e.code, signal: e.signal }; live.delete(dir); resolveDone(); }
  }, o.command);
  live.set(dir, l);
  if (notes.length) writeNotes(dir, readNotes(dir).map((n) => (n.used ? n : { ...n, used: l.startedAt })));
  try { projectAdd(dir); } catch { /* REQUEST.json comes a moment later on a new build */ }
  if (o.wait) { await done; try { projectAdd(dir); } catch { /* not a build */ } return { ...statusOf(dir, l), finished: true, notesGiven: notes.length }; }
  return { ...statusOf(dir, l), started: true, notesGiven: notes.length };
}
function statusOf(dir: string, l?: Live) {
  const log = join(dir, 'build-activity.log');
  const tail = existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n').slice(-10) : [];
  return { projectDir: dir, running: !!l && !l.exit, startedAt: l?.startedAt ?? null, plan: l?.plan ?? [], recent: l?.recent.slice(-10) ?? tail,
    result: l?.result ? { ok: l.result.ok, text: l.result.text.slice(0, 1000), costUsd: l.result.costUsd, turns: l.result.turns, minutes: l.result.durationMs ? Math.round(l.result.durationMs / 6000) / 10 : undefined } : null,
    exit: l?.exit ?? null, error: l?.error ?? null, notes: readNotes(dir) };
}
export function rebuildStatus(project: string) { const d = dirOf(project); return statusOf(d, live.get(d)); }
export function rebuildStop(project: string) {
  const d = dirOf(project); const l = live.get(d); if (!l) throw new Error(`No build is running in ${d} (from this tool server).`);
  l.build.stop(); return { projectDir: d, stopping: true };
}
/** The builder's activity log, last lines. */
export function rebuildActivity(project: string, lines = 60) {
  const d = dirOf(project); const f = join(d, 'build-activity.log'); if (!existsSync(f)) throw new Error(`${d} has no build activity yet.`);
  const all = readFileSync(f, 'utf8').trimEnd().split('\n'); return { projectDir: d, total: all.length, lines: all.slice(-Math.min(2000, Math.max(1, lines))) };
}
/** A note for the builder's next round (given to it as "The person also asked"). */
export function rebuildNote(project: string, text: string) {
  const d = dirOf(project); if (!existsSync(join(d, 'REQUEST.json'))) throw new Error(`${d} is not a build folder.`);
  const t = text.trim(); if (!t || t.length > 1000) throw new Error('A note is 1 to 1000 characters.');
  const n = readNotes(d); const id = `n${n.length + 1}`; n.push({ id, text: t, at: new Date().toISOString() }); writeNotes(d, n); return { projectDir: d, notes: n };
}
export function rebuildNoteWithdraw(project: string, id: string) {
  const d = dirOf(project); const n = readNotes(d); const x = n.find((y) => y.id === id); if (!x) throw new Error(`No note ${id}.`);
  if (x.used) throw new Error(`Note ${id} was already given to the build started ${x.used}.`);
  writeNotes(d, n.filter((y) => y.id !== id)); return { projectDir: d, notes: readNotes(d) };
}
/** Install, build and read FEATURES.md (the app's look is compared from the desktop app, which can take screenshots). */
export async function rebuildCheck(project: string, progress?: (s: string) => void) {
  const d = dirOf(project); if (live.has(d)) throw new Error('A build is still running here. Wait for it to finish.');
  const r = await checkBuild(d, { onProgress: progress });
  return { projectDir: d, checkedAt: r.checkedAt, features: r.featureCounts, install: r.install ? { ok: r.install.ok, seconds: r.install.seconds } : null, build: r.build ? { ok: r.build.ok, seconds: r.build.seconds } : null, outputDir: r.outputDir ?? null, problems: r.problems, note: 'Look and layout are compared in the desktop app (Check a build), which takes screenshots.' };
}
