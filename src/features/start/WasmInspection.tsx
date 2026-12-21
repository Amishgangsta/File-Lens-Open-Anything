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
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { inspectWasm, type WasmReport } from '../../core/wasm';
import { wasmEvidence } from './wasmEvidence';

const sev = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' } as const;

export function WasmInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: WasmReport }>({ loading: true });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let bytes: Uint8Array;
        if (file) bytes = new Uint8Array(await file.arrayBuffer());
        else {
          const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
          if (!read) throw new Error('The file is not available.');
          bytes = new Uint8Array(read.buffer);
        }
        const r = inspectWasm(bytes);
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(wasmEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the module…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{tr("WebAssembly module")}</h3>
      <p className="mt-1 text-xs text-slate-300">{r.functions.toLocaleString()}{" " + tr("functions (")}{(r.codeBytes / 1024).toFixed(0)}{" " + tr("KB code) ·") + " "}{r.imports.length}{" " + tr("imports ·") + " "}{r.exports.length}{" " + tr("exports ·") + " "}{r.dataSegments}{" " + tr("data segments (")}{(r.dataBytes / 1024).toFixed(0)}{" " + tr("KB)")}{r.memory ? ` · memory ${r.memory.min}${r.memory.max !== undefined ? `–${r.memory.max}` : '+'} pages${r.memory.imported ? ' (from the host)' : ''}` : ''}{r.startFunction ? " " + tr("· runs a start function on load") : ''}</p>
      <p className="mt-1 text-xs text-slate-400">{Object.entries(r.producers).map(([k, v]) => `${k}: ${v.join(', ')}`).join(' · ') || 'No producers section.'} · {r.hasDebugNames ? tr("has debug names") : tr("no debug names")}{r.customSections.length ? ` · custom sections: ${[...new Set(r.customSections)].join(', ')}` : ''}</p>
      <ul className="mt-3 space-y-2">{r.findings.map((f) => (
        <li key={f.id} className="rounded border border-slate-700/60 p-3 text-xs">
          <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev[f.severity]}`}>{f.severity}</span><span className="font-semibold text-slate-100">{f.title}</span></div>
          <p className="mt-1 text-slate-400">{f.detail}</p>
          {f.locations.length > 0 && <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{f.locations.join(' · ')}</p>}
        </li>))}</ul>
      <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
        <div className="rounded border border-slate-700/60 p-2"><p className="font-semibold text-slate-200">{tr("Imports (")}{r.imports.length})</p><ul className="mt-1 max-h-64 overflow-y-auto font-mono text-[10px] text-slate-400">{r.imports.map((i, k) => <li key={k}>{i.module}.{i.name} <span className="text-slate-600">{i.kind}</span></li>)}</ul></div>
        <div className="rounded border border-slate-700/60 p-2"><p className="font-semibold text-slate-200">{tr("Exports (")}{r.exports.length})</p><ul className="mt-1 max-h-64 overflow-y-auto font-mono text-[10px] text-slate-400">{r.exports.map((e, k) => <li key={k}>{e.name} <span className="text-slate-600">{e.kind}</span></li>)}</ul></div>
      </div>
    </Card>
  );
}
