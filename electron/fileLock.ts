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
 * One writer at a time for a small file that the desktop app, the command line and AI tools share. Who wants to change it takes the lock,
 * reads what is there, changes it and writes it back, which takes a few thousandths of a second. The lock is a file beside it that only
 * one of them can create, and it says which program did. It is never taken from a program that still runs, however long that one is held
 * up: it would go on later and write its old copy over the new one. The lock of a program that was ended is taken away.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readlinkSync, renameSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, utimes } from 'node:fs/promises';
import { hostname } from 'node:os';
import { dirname } from 'node:path';

const PATIENCE = 15_000;
const peek = (f: string) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const code = (err: unknown) => (err as NodeJS.ErrnoException).code ?? '';
/** Windows says this about a file that somebody has open at the moment. */
const busy = (err: unknown) => process.platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes(code(err));

/** When the program with this number was started ('' when it has ended), or null when that can't be found out (only Linux tells). */
function started(pid: number): string | null {
  const line = peek(`/proc/${pid}/stat`), f = line.slice(line.lastIndexOf(')') + 2).split(' ');
  if (f.length > 19) return 'ZX'.includes(f[0]) ? '' : f[19];
  try { process.kill(pid, 0); return null; } catch (err) { return code(err) === 'ESRCH' ? '' : null; }
}
/** The same, asked of the system in ms, which takes a moment; null when it doesn't say. */
export async function bornAt(pid: number): Promise<number | null> {
  const [what, args] = process.platform === 'win32'
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[DateTimeOffset]::new((Get-Process -Id ${pid}).StartTime).ToUnixTimeMilliseconds()`]]
    : ['ps', ['-o', 'lstart=', '-p', String(pid)]];
  const said = await new Promise<string>((ok) => { execFile(what, args, { timeout: 5000, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } }, (_err, text) => ok(String(text ?? '').trim())); });
  const at = /^\d+$/.test(said) ? Number(said) : Date.parse(said); return Number.isFinite(at) ? at : null;
}
/** This computer since it was switched on, and the group of programs that can see each other (a sandbox has its own). */
const HERE = `${peek('/proc/sys/kernel/random/boot_id').trim()} ${(() => { try { return readlinkSync('/proc/self/ns/pid'); } catch { return process.platform; } })()} ${hostname()}`;
const ME = { pid: process.pid, started: started(process.pid), born: Math.round(performance.timeOrigin), here: HERE };
type Lock = typeof ME & { id: string };

/** What the system said in the last seconds. */
const asked = new Map<string, { at: number; other: boolean }>();
/** Does another program have this number by now? Only when that is certain: whoever still runs keeps its lock, also when it is held up. */
async function numberOfAnother(by: Partial<Lock>): Promise<boolean> {
  const who = `${by.pid} ${by.born}`, before = asked.get(who); if (before && performance.now() - before.at < 5000) return before.other;
  const at = by.born ? await bornAt(by.pid!) : null, other = at !== null && Math.abs(at - by.born!) > 10_000;
  asked.set(who, { at: performance.now(), other }); return other;
}

/** What is in the locks of others, and since when we have seen it. */
const seen = new Map<string, { what: string; since: number }>();
/** The lock when the program that made it has ended, otherwise null. One that can't be asked for (another computer or sandbox, half written) has, when nothing moves for a minute. */
async function leftBehind(lock: string): Promise<Partial<Lock> | null> {
  let text: string, at: number; try { text = await readFile(lock, 'utf8'); at = (await stat(lock)).mtimeMs; } catch { return null; }
  let by: Partial<Lock> = {}; try { by = JSON.parse(text) as Partial<Lock>; } catch { /* half written */ }
  const what = `${at} ${text}`, before = seen.get(lock), since = before?.what === what ? before.since : performance.now(), held = performance.now() - since; seen.set(lock, { what, since });
  if (by.here === HERE && typeof by.pid === 'number') {
    const s = started(by.pid); if (s === '') return by;
    if (s !== null && by.started) return s === by.started ? null : by;
    return held > 2000 && await numberOfAnother(by) ? by : null;
  }
  return held > 5000 && Math.abs(Date.now() - at) > 60_000 ? by : null; // our own time stands still while the computer sleeps
}

/** Write a new file; `flush`: so that it is there even when the power fails right after. */
async function writeDown(f: string, text: string, flush: boolean) {
  const h = await open(f, 'wx');
  try { await h.writeFile(text); if (flush) await h.sync(); await h.close(); } catch (err) { await h.close().catch(() => {}); await rm(f, { force: true }); throw err; }
}
const isOurs = async (lock: string, id: string) => { try { return (JSON.parse(await readFile(lock, 'utf8')) as Partial<Lock>).id === id; } catch { return false; } };
const letGo = async (lock: string, id: string) => { if (await isOurs(lock, id)) await rm(lock, { force: true }); };
/** What is to come in place of `file`, written by who has the lock with this id. Without it that one can't finish any more. */
const next = (file: string, id: string) => `${file}.${id}.tmp`;

/** The id of our lock when we have it now, or null when it is taken. */
async function take(file: string, lock = `${file}.lock`): Promise<string | null> {
  const id = randomUUID();
  try { await writeDown(lock, JSON.stringify({ ...ME, id }), false); return id; } catch (err) { if (code(err) !== 'EEXIST' && !busy(err)) throw err; }
  if (!await leftBehind(lock)) return null;
  // Taking away a lock needs a lock too: two at once could take away the new one of somebody else.
  const right = `${lock}.clear`, mine = await take(file, right); if (!mine) return null;
  try { const by = await leftBehind(lock); if (by) for (const f of [...(by.id ? [next(file, by.id)] : []), lock]) await rm(f, { force: true }); } finally { await letGo(right, mine); }
  return null;
}

async function change(file: string, work: () => string | null): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  for (const lock = `${file}.lock`, until = performance.now() + PATIENCE; ;) {
    const id = await take(file);
    if (id) {
      const text = next(file, id);
      try {
        const now = work(); if (now === null) return;
        await writeDown(text, now, true);
        if (await isOurs(lock, id)) { await rename(text, file); return; }
      } catch (err) { if (!busy(err) && !(code(err) === 'ENOENT' && !await isOurs(lock, id))) throw err; } finally { await rm(text, { force: true }); await letGo(lock, id); }
    }
    if (performance.now() > until) throw new Error(`Another program is busy with ${file} and doesn't finish, so nothing was written. Try again.`);
    await new Promise((r) => setTimeout(r, 2 + Math.random() * 10));
  }
}

const waiting = new Map<string, Promise<void>>();
/**
 * Change `file` as the only one. `work` reads it and returns its new contents, or null when it can stay as it is; it may be called again.
 * The changes of this program are made in the order they came in.
 */
export function changeFile(file: string, work: () => string | null): Promise<void> {
  const before = waiting.get(file), start = () => change(file, work), run = before ? before.then(start, start) : start(), done = () => { if (waiting.get(file) === run) waiting.delete(file); };
  waiting.set(file, run); run.then(done, done); return run;
}
/**
 * Something with `what` (a folder, say) that takes longer, and that only one File Lens may do at a time. While another one is at it, `giveUp` is
 * asked again and again; as soon as it gives a reason, that is thrown. `work` can ask whether it still has the lock before it changes anything.
 */
export async function alone<T>(what: string, work: (ours: () => Promise<boolean>) => Promise<T> | T, giveUp: (waited: number) => string | null): Promise<T> {
  await mkdir(dirname(what), { recursive: true });
  for (const since = performance.now(); ;) {
    const id = await take(what);
    if (id) {
      // Whoever can't ask for this program (it runs on another computer) sees by the time that it is still there.
      const lock = `${what}.lock`, alive = setInterval(() => { const now = new Date(); void utimes(lock, now, now).catch(() => {}); }, 20_000); alive.unref();
      try { return await work(() => isOurs(lock, id)); } finally { clearInterval(alive); await letGo(lock, id); }
    }
    const why = giveUp(performance.now() - since); if (why) throw new Error(why);
    await new Promise((r) => setTimeout(r, 50));
  }
}
/** Puts the folder `fresh` where `place` is. What was there goes to `aside`, and comes back when that doesn't work out. If even that fails it is still in `aside`, so that must be a lasting place. */
export function putInPlace(fresh: string, place: string, aside: string): void {
  const had = existsSync(place); if (had) renameSync(place, aside);
  try { renameSync(fresh, place); } catch (err) { if (had) renameSync(aside, place); throw err; }
}
/** The changes this program is still writing, or null. It shouldn't be closed before they are done. */
export const stillWriting = (): Promise<unknown> | null => (waiting.size ? Promise.allSettled([...waiting.values()]) : null);
