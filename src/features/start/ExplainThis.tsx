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
import { tr } from '../../locales/ui';
import { useEffect, useState } from 'react';

/** "Explain this": one page of plain answers about a program or web recording, shown by PlainSight when it is installed. */
export function ExplainThis({ path }: { path?: string }) {
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    let live = true;
    if (path && window.electron?.explainStatus) void window.electron.explainStatus().then((r) => { if (live) setInstalled(!!r.result?.installed); }).catch(() => undefined);
    return () => { live = false; };
  }, [path]);
  if (!path || !installed) return null;
  const open = async () => {
    setBusy(true); setNote(tr("Reading the file…"));
    try {
      const r = await window.electron!.explainOpen(path);
      setNote(r.ok ? tr("Opened in PlainSight.") : r.error ?? tr("PlainSight could not be opened."));
    } catch (e) { setNote((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')); }
    setBusy(false);
  };
  return (
    <div className="mt-3 flex items-center gap-3">
      <button className="rounded bg-cyan-600 px-3 py-1 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50" disabled={busy} title={tr("What this file is, what it can do and what could not be checked, each with its proof")} onClick={() => void open()}>{tr("Explain this")}</button>
      <span className="text-xs text-slate-400">{note || tr("Opens one page of plain answers in PlainSight. Nothing is run.")}</span>
    </div>
  );
}
