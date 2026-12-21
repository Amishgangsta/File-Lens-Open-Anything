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
import { useMemo, useState } from 'react';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { DotnetReport } from '../../core/dotnet';

const btn = 'rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40';

/** .NET details: references, native calls, resources, types, and C# source through ILSpy. */
export function DotnetPanel({ target, m, onAddEvidence }: { target: TargetRef; m: DotnetReport; onAddEvidence: (e: Evidence[]) => void }) {
  const [q, setQ] = useState('');
  const [src, setSrc] = useState<{ type: string; loading: boolean; code?: string; error?: string; cached?: boolean } | null>(null);
  const types = useMemo(() => m.types.filter((t) => !q || t.fullName.toLowerCase().includes(q.toLowerCase())), [m.types, q]);
  const api = window.electron;
  const open = async (fullName: string) => {
    if (!api || !target.path) { setSrc({ type: fullName, loading: false, error: 'C# source needs the desktop app and a file opened from disk.' }); return; }
    setSrc({ type: fullName, loading: true });
    const r = await api.dotnetDecompile(target.path, target.sha256, fullName);
    setSrc(r.ok ? { type: r.result.type, loading: false, code: r.result.code, cached: r.result.cached } : { type: fullName, loading: false, error: r.error });
  };
  return (
    <div className="mt-3 space-y-3 text-xs text-slate-300">
      <p>{m.assembly ? `${m.assembly.name} ${m.assembly.version} (${m.assembly.culture}${m.assembly.publicKey ? ', strong-named' : ''})` : tr("No assembly manifest")}{" " + tr("· runtime") + " "}{m.runtime} · {m.types.length.toLocaleString()}{" " + tr("types ·") + " "}{m.methodCount.toLocaleString()}{" " + tr("methods ·") + " "}{m.userStringCount.toLocaleString()}{" " + tr("text strings")}</p>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded border border-slate-700/60 p-2"><p className="font-semibold text-slate-200">{tr("References (")}{m.references.length})</p><ul className="mt-1 max-h-40 overflow-y-auto font-mono text-[10px]">{m.references.map((r) => <li key={r.name}>{r.name} {r.version}</li>)}</ul></div>
        <div className="rounded border border-slate-700/60 p-2"><p className="font-semibold text-slate-200">{tr("Native calls (P/Invoke,") + " "}{m.pinvoke.length})</p><ul className="mt-1 max-h-40 overflow-y-auto font-mono text-[10px]">{m.pinvoke.map((p, i) => <li key={i}>{p.library}!{p.function} <span className="text-slate-500">← {p.type}.{p.method}</span></li>)}</ul></div>
        <div className="rounded border border-slate-700/60 p-2"><p className="font-semibold text-slate-200">{tr("Embedded resources (")}{m.resources.length})</p><ul className="mt-1 max-h-40 overflow-y-auto font-mono text-[10px]">{m.resources.map((r) => <li key={r}>{r}</li>)}</ul></div>
      </div>
      <div className="grid gap-3 lg:grid-cols-[340px_1fr]">
        <div className="rounded border border-slate-700/60 p-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search types")} className="w-full rounded bg-slate-900 px-2 py-1 text-xs text-slate-100" />
          <p className="mt-1 text-[10px] text-slate-500">{types.length.toLocaleString()}{" " + tr("types")}{types.length > 500 ? " " + tr("(showing 500)") : ''}</p>
          <ul className="mt-1 max-h-[480px] overflow-y-auto font-mono text-[10px]">{types.slice(0, 500).map((t) => (
            <li key={t.fullName}><button className={`w-full truncate rounded px-1 text-left hover:bg-slate-800 ${src?.type === t.fullName.split('+')[0] ? 'text-cyan-200' : ''}`} title={t.fullName} onClick={() => open(t.fullName)}>
              <span className="text-slate-500">{t.kind[0]}</span> {t.fullName} <span className="text-slate-600">{t.methods}m</span>
            </button></li>
          ))}</ul>
        </div>
        <div className="min-w-0 rounded border border-slate-700/60 p-2">
          {!src && <p className="text-slate-400">{tr("Pick a type to see its C# source (ILSpy, about 10 seconds the first time).")}</p>}
          {src?.loading && <p className="text-amber-300">{tr("ILSpy is decompiling") + " "}{src.type}…</p>}
          {src?.error && <p className="text-red-300">{src.error}</p>}
          {src?.code && (
            <>
              <div className="flex items-center justify-between"><p className="font-mono text-slate-100">{src.type}{src.cached ? <span className="text-slate-500">{" " + tr("(saved)")}</span> : null}</p>
                <button className={btn} onClick={() => onAddEvidence([makeEvidence(target, 'dotnet-decompile', `C# source of ${src.type} (${src.code!.split('\n').length} lines) from ILSpy`, `ilspycmd -t ${src.type}`, 'derived')])}>{tr("Add to evidence")}</button></div>
              <pre className="mt-1 max-h-[480px] overflow-auto rounded bg-slate-950 p-2 text-[11px] leading-4 text-slate-200">{src.code}</pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
