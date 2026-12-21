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
import { goPackageOf, type GoBinary } from '../../core/goBinary';

const KIND = { own: 'the program\'s own code', dependency: 'dependency', standard: 'Go standard library', generated: 'made by the compiler' } as const;

/** The Go tab on Windows and Linux program screens: version, modules, build settings, packages and functions. */
export function GoPanel({ r }: { r: GoBinary }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | keyof typeof KIND>('own');
  const pkgs = useMemo(() => r.packages.filter((p) => kind === 'all' || p.kind === kind), [r, kind]);
  const fns = useMemo(() => {
    const names = new Set(pkgs.map((p) => p.name)), lq = q.toLowerCase();
    const out: GoBinary['functions'] = [];
    for (const f of r.functions) {
      if (lq && !f.name.toLowerCase().includes(lq)) continue;
      if (kind !== 'all' && !names.has(goPackageOf(f.name))) continue;
      out.push(f); if (out.length >= 2000) break;
    }
    return out;
  }, [r, q, kind, pkgs]);
  const count = (k: keyof typeof KIND) => r.packages.filter((p) => p.kind === k).reduce((n, p) => n + p.functions, 0);
  return (
    <div className="mt-3 space-y-3 text-xs text-slate-300">
      <p>{tr("Go") + " "}<span className="font-mono text-slate-100">{r.goVersion ?? 'version not recorded'}</span> · {r.format} {r.bits}{tr("-bit") + " "}{r.machine}{r.path && <> · <span className="font-mono">{r.path}</span></>}
        {r.table && <>{" " + tr("· function table: Go") + " "}{r.table.version}{tr("+ layout,") + " "}{r.table.functions.toLocaleString()}{" " + tr("functions,") + " "}{r.table.files.toLocaleString()}{" " + tr("source files")}</>}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded border border-slate-700/60 p-3">
          <p className="font-semibold text-slate-200">{tr("Modules (")}{r.main ? 1 + r.deps.length : r.deps.length})</p>
          {!r.main && r.deps.length === 0 && <p className="mt-1 text-slate-500">{tr("No module list: built without Go modules (before Go 1.11 style, or GOPATH).")}</p>}
          <ul className="mt-1 max-h-64 overflow-y-auto font-mono text-[11px]">
            {r.main && <li className="text-slate-100">{r.main.path} {r.main.version} <span className="text-slate-500">{tr("(main module)")}</span></li>}
            {r.deps.map((d, i) => <li key={i} title={d.sum}>{d.path} {d.version}{d.replacedBy && <span className="text-amber-300"> ⇒ {d.replacedBy.path} {d.replacedBy.version}</span>}</li>)}
          </ul>
        </div>
        <div className="rounded border border-slate-700/60 p-3">
          <p className="font-semibold text-slate-200">{tr("Build settings (")}{r.settings.length})</p>
          <ul className="mt-1 max-h-64 overflow-y-auto break-all font-mono text-[11px]">{r.settings.map((s, i) => <li key={i}>{s.key}={s.value}</li>)}</ul>
        </div>
      </div>
      <div className="rounded border border-slate-700/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-slate-200">{tr("Functions")}</p>
          {(['own', 'dependency', 'standard', 'generated', 'all'] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded px-2 py-0.5 ${kind === k ? 'bg-sky-700 text-white' : 'bg-slate-800 text-slate-300'}`}>
              {k === 'all' ? `All (${r.functions.length.toLocaleString()})` : `${KIND[k]} (${count(k).toLocaleString()})`}
            </button>
          ))}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search function names")} className="ml-auto w-56 rounded bg-slate-900 px-2 py-1 text-slate-100" />
        </div>
        <div className="mt-2 grid gap-3 md:grid-cols-[1fr_2fr]">
          <ul className="max-h-80 overflow-y-auto whitespace-nowrap font-mono text-[11px]">{pkgs.slice(0, 1000).map((p, i) => <li key={i}><span className="inline-block w-12 text-right text-slate-500">{p.functions}</span> {p.name}</li>)}</ul>
          <ul className="max-h-80 overflow-y-auto whitespace-nowrap font-mono text-[11px]">{fns.map((f, i) => <li key={i}><span className="text-slate-500">0x{f.entry.toString(16)}</span> {f.name}</li>)}{fns.length >= 2000 && <li className="text-slate-500">{tr("First 2,000 shown; search to narrow.")}</li>}</ul>
        </div>
      </div>
      <details className="rounded border border-slate-700/60 p-3">
        <summary className="cursor-pointer font-semibold text-slate-200">{tr("Source files named in the program (")}{r.files.length.toLocaleString()})</summary>
        <ul className="mt-1 max-h-72 overflow-y-auto break-all font-mono text-[11px] text-slate-400">{r.files.slice(0, 5000).map((f, i) => <li key={i}>{f}</li>)}</ul>
      </details>
    </div>
  );
}
