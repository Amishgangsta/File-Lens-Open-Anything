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
/** What each plate gives the 3D workshop to draw. A panel calls useHolo(plate, data); in the Normal look nobody listens. */
import type { Activity } from './inspection';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { studyFile, type HoloData, type Reader } from './model';

export type Study = NonNullable<Awaited<ReturnType<typeof studyFile>>> & { size: number; read: Reader };
export type Holo = { data: HoloData; activity?: Activity; pick?: (id: string) => void; study?: Study };

let holos: Record<string, Holo> = {};
let quiet = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useHolos = () => useSyncExternalStore(subscribe, () => holos);
/** True while a game runs: the workshop stands still so the game gets the graphics chip. */
export const useQuiet = () => useSyncExternalStore(subscribe, () => quiet);
export function setQuiet(v: boolean) { if (quiet !== v) { quiet = v; changed(); } }

/** Shows data as this plate's hologram while the panel is there. Keep `data` the same object until it really changes. */
export function useHolo(plate: string, data: HoloData | null | undefined, pick?: (id: string) => void, study?: Study | null, activity?: Activity) {
  const latest = useRef(pick);
  useEffect(() => { latest.current = pick; });
  useEffect(() => {
    if (!data) return;
    const mine: Holo = { data, activity, pick: (id) => latest.current?.(id), study: study ?? undefined };
    holos = { ...holos, [plate]: mine }; changed();
    return () => { if (holos[plate] === mine) { const next = { ...holos }; delete next[plate]; holos = next; changed(); } };
  }, [plate, data, study, activity]);
}

export type StudySource = { key: string; path?: string; stamp?: string; file?: File; dol?: boolean };
const kept = new Map<string, Study>();
/** Reads the layout; gives nothing as soon as `going` says no (Clean room, another study, the Normal look). */
export async function readStudy(s: StudySource, going: () => boolean): Promise<Study | null> {
  const api = window.electron; const { path, file } = s;
  // Every read must find the same file: the one that was opened, or else the one the first read here found.
  const first = path && api ? await api.targetReadRange(path, 0, 1, s.stamp) : null; const stamp = s.stamp ?? first?.stamp;
  const read: Reader = path && api ? async (a, n) => { const r = await api.targetReadRange(path, a, n, stamp); return r ? new Uint8Array(r.bytes) : null; }
    : async (a, n) => (file ? new Uint8Array(await file.slice(a, a + n).arrayBuffer()) : null);
  const size = file?.size ?? first?.size;
  if (!size) return null;
  const r = await studyFile(size, async (a, n) => { if (!going()) throw new Error('No longer wanted.'); return read(a, n); }, { dol: s.dol });
  // Another file may have taken this one's place while it was read: then the layout is not this file's.
  if (r && going() && !(await read(0, 1))) return null;
  return r && going() ? { ...r, size, read } : null;
}
/** The bytes under the pointer, with the file (its reader) and the place they came from. */
export type Shown = { read?: Reader; at: number; text: string };
/** Their text, or nothing while they still belong to another file or another place. */
export const shownFor = (s: Shown, read: Reader | undefined, at: number) => (s.read === read && s.at === at ? s.text : '');

/** One job at a time. Whatever is asked for meanwhile waits, and of that only the newest is done: a lens that wanders on faster than
    the file answers still gets its bytes, and the place where it comes to rest is always read. */
export function inTurn<T>(work: (job: T) => Promise<void>) {
  let waiting: T[] = [], busy = false;
  return async (job: T) => {
    waiting = [job]; if (busy) return; busy = true;
    try { while (waiting.length) { const now = waiting[0]; waiting = []; await work(now); } } finally { busy = false; }
  };
}
/** The open file's real layout. Only read in 3D and never in Clean room, which promises not to look inside. */
export function useStudy(source: StudySource | null, enabled: boolean): Study | null {
  const [got, setGot] = useState<{ key: string; study: Study } | null>(null);
  const key = source?.key; const latest = useRef(source);
  useEffect(() => { latest.current = source; });
  useEffect(() => {
    if (!enabled || !key) return;
    let alive = true;
    void (async () => {
      const study = kept.get(key) ?? (await readStudy({ ...latest.current!, key }, () => alive).catch(() => null));
      if (!study || !alive) return;
      if (!latest.current?.file) kept.set(key, study); // a file held in memory is read again instead of being kept
      if (kept.size > 3) kept.delete(kept.keys().next().value!);
      setGot({ key, study });
    })();
    return () => { alive = false; };
  }, [key, enabled]);
  return enabled && got && got.key === key ? got.study : null;
}
