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
 * Game Enhancement: one game being played. Writes the emulator settings, starts the emulator, reads the
 * controller while it runs for the spare buttons (PS = back to File Lens, touchpad = look, Share = save,
 * L3+R3 = load) and ends when the emulator closes. Ported from Game Enhancement's menu.py play loop.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createReadStream, readdirSync, readFileSync, type ReadStream } from 'node:fs';
import { homedir } from 'node:os';
import { apply, plan, type LaunchPlan, type PlayMode } from './backends';
import { choose, connected, type Pad } from './controllers';
import { findGame, loadLevels } from './catalog';
import { PS, SpareButtons, type Job } from './hotbuttons';

const EV_KEY = 1;
const EVENT_SIZE = 24;                                  // struct input_event on 64-bit Linux

/** Button presses in a block of raw evdev bytes: [code, down]. Repeats (value 2) are left out. */
export function keyEvents(buf: Buffer): [number, boolean][] {
  const out: [number, boolean][] = [];
  for (let o = 0; o + EVENT_SIZE <= buf.length; o += EVENT_SIZE) {
    const type = buf.readUInt16LE(o + 16); const code = buf.readUInt16LE(o + 18); const value = buf.readInt32LE(o + 20);
    if (type === EV_KEY && value !== 2) out.push([code, value === 1]);
  }
  return out;
}

/** Every process started (directly or not) by pid, read from /proc. */
export function descendants(pid: number): number[] {
  const parent = new Map<number, number>();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try { const s = readFileSync(`/proc/${d}/stat`, 'utf8'); parent.set(Number(d), Number(s.slice(s.lastIndexOf(')') + 2).split(' ')[1])); } catch { /* gone */ }
  }
  const out: number[] = []; const todo = [pid];
  while (todo.length) { const p = todo.pop()!; for (const [c, pp] of parent) if (pp === p) { out.push(c); todo.push(c); } }
  return out;
}

export interface PlayStatus { game: string; title: string; mode: PlayMode; picture: string; emulator: string; controller: string; running: boolean; jobs: { at: string; job: Exclude<Job, null> | 'back' }[]; exitCode?: number | null }

let current: { child: ChildProcess; streams: ReadStream[]; status: PlayStatus } | null = null;

export function playing(): PlayStatus | null { return current?.status ?? null; }

/** Close the emulator (and everything it started); the game's own save files are written by the emulator itself. */
export function stopGame(): boolean {
  if (!current) return false;
  const pid = current.child.pid;
  if (pid) for (const p of [...descendants(pid), pid].reverse()) { try { process.kill(p, 'SIGTERM'); } catch { /* already gone */ } }
  return true;
}

export interface PlayOptions { mode?: PlayMode; onEnd?: (s: PlayStatus) => void; home?: string }

/** The plan for a game on this computer (nothing written or started). */
export function playPlan(id: string, mode: PlayMode = 'enhanced', home = homedir()): LaunchPlan & { title: string; controller: string } {
  const { catalog, entry } = findGame(id, home);
  const pads = connected(); const pad = choose(pads);
  const p = plan(entry, catalog.games_dir, pad, loadLevels(home), mode, home);
  return { ...p, title: entry.title, controller: pad ? pad.label : pads.length > 1 ? `${pads.length} controllers connected (the first one is used)` : 'keyboard' };
}

export function startGame(id: string, opts: PlayOptions = {}): PlayStatus {
  if (current) throw new Error(`${current.status.title} is already running; close it first`);
  const mode = opts.mode ?? 'enhanced';
  const p = playPlan(id, mode, opts.home);
  apply(p);
  const child = spawn(p.command[0], p.command.slice(1), { stdio: 'ignore' });
  const status: PlayStatus = { game: id, title: p.title, mode, picture: p.picture, emulator: p.emulator, controller: p.controller, running: true, jobs: [] };
  const spare = new SpareButtons(p.system, p.level);
  if (mode === 'original') spare.enhanced = false;
  const streams: ReadStream[] = [];
  const pads: Pad[] = connected();
  const pad = pads[0];
  const listen = (dev: string | null) => {
    if (!dev) return;
    try {
      const s = createReadStream(dev);
      s.on('data', (b) => {
        for (const [code, down] of keyEvents(b as Buffer)) {
          if (code === PS && down) { status.jobs.push({ at: new Date().toISOString(), job: 'back' }); stopGame(); continue; }
          const job = spare.button(code, down);
          if (job) status.jobs.push({ at: new Date().toISOString(), job });
        }
      });
      s.on('error', () => { /* no permission to read the controller: spare buttons off, the game still plays */ });
      streams.push(s);
    } catch { /* same */ }
  };
  if (pad) { listen(pad.event); listen(pad.touchpad); }
  current = { child, streams, status };
  child.on('exit', (code) => {
    status.running = false; status.exitCode = code;
    for (const s of streams) s.destroy();
    current = null;
    opts.onEnd?.(status);
  });
  child.on('error', () => { status.running = false; for (const s of streams) s.destroy(); current = null; opts.onEnd?.(status); });
  return status;
}
