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
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TargetRef } from '../../core/evidence';
import { dropUnsaved, keepUnsaved, loadNotebook, loadUnsaved, saveNotebook, type Notebook } from '../../core/notebook';
import { NotebookKeeper, type NotebookDisk } from '../../core/notebookKeeper';

/** Why the notebook can't be read or saved; `damaged` when the file on disk makes no sense. */
export type NotebookProblem = Error & { damaged?: boolean };
const result = <T,>(r: { ok: true; result: T } | { ok: false; error: string; damaged?: boolean }) => { if (!r.ok) throw Object.assign(new Error(r.error), { damaged: r.damaged }); return r.result; };

/**
 * The notebook of the open target. On the desktop it lives on disk, shared with the command line and AI tools; what they write shows up
 * by itself. In the browser it is kept in the browser's own storage.
 */
export function useNotebook(ref: TargetRef) {
  const [notebook, setNotebook] = useState<Notebook>(() => loadNotebook(ref));
  const [problem, setProblem] = useState<NotebookProblem | null>(null);
  const [kept, setKept] = useState(true);
  const keeper = useRef<NotebookKeeper | null>(null);
  const { name, path, kind, sha256 } = ref;
  useEffect(() => {
    const api = window.electron, here = loadNotebook({ kind, sha256 } as TargetRef), key = here.targetKey, id = crypto.randomUUID();
    const disk: NotebookDisk = api
      ? { load: async (key) => result(await api.notebookLoad(key)), save: async (base, mine) => result(await api.notebookSave(base, mine)) }
      : { load: async () => null, save: async (_base, mine) => mine };
    const k = new NotebookKeeper(here, disk, { show: setNotebook, problem: setProblem, arrived: (u) => dropUnsaved(key, u.id, u.record),
      keep: (n, before) => { if (api && before) { setKept(keepUnsaved({ id, before, mine: n })); return; } saveNotebook(n); dropUnsaved(key, id); setKept(true); } }, api ? loadUnsaved(key) : []);
    keeper.current = k; const look = () => { void k.look(); }, flush = () => k.flush(); let off = () => {};
    if (api) { look(); off = api.onNotebookWritten((written) => { if (!written || written === key) look(); }); window.addEventListener('focus', look); window.addEventListener('beforeunload', flush); window.addEventListener('pagehide', flush); }
    return () => { off(); window.removeEventListener('focus', look); window.removeEventListener('beforeunload', flush); window.removeEventListener('pagehide', flush); k.close(); keeper.current = null; };
  }, [kind, sha256]);
  /** Change the notebook as it is at this moment, which may be newer than what is on the screen. */
  const update = useCallback((change: (n: Notebook) => Notebook) => {
    const k = keeper.current; k?.change({ ...change(k.now), target: { name, path, kind } });
  }, [name, path, kind]);
  /** Put a damaged notebook aside. What this window has goes into the new one. */
  const setAside = useCallback(async () => {
    const k = keeper.current; if (!k) return;
    try { result(await window.electron!.notebookSetAside(k.now.targetKey)); await k.look(); } catch (err) { setProblem(err as Error); }
  }, []);
  return { notebook, update, problem, /** What isn't on the disk yet would be there after closing the window. */ kept, setAside };
}
