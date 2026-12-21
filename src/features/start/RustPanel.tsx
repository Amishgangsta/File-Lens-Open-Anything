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
import type { RustReport } from '../../core/rust';

/** The Rust tab on Windows and Linux program screens: compiler, crates with versions, own code. */
export function RustPanel({ r }: { r: RustReport }) {
  return (
    <div className="mt-3 space-y-3 text-xs text-slate-300">
      <p>{tr("Compiler:") + " "}<span className="font-mono text-slate-100">{tr("rustc") + " "}{r.rustcVersion ?? 'version not recorded'}</span>{r.rustcCommits.length > 0 && <span className="font-mono text-slate-500">{" " + tr("· commit") + " "}{r.rustcCommits.join(', ')}</span>}{" " + tr("· symbols") + " "}{r.symbols.v0.toLocaleString()} v0, {r.symbols.legacy.toLocaleString()}{" " + tr("legacy")}</p>
      {r.auditable && (
        <div className="rounded border border-slate-700/60 p-3">
          <p className="font-semibold text-slate-200">{tr("Dependency list embedded by cargo-auditable (")}{r.auditable.packages.length}{" " + tr("packages)")}</p>
          <ul className="mt-1 max-h-64 overflow-y-auto font-mono text-[11px]">{r.auditable.packages.map((p, i) => <li key={i}>{p.name} {p.version} <span className="text-slate-500">({p.kind}, {p.source}{p.root ? tr(", the program itself") : ''})</span></li>)}</ul>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded border border-slate-700/60 p-3">
          <p className="font-semibold text-slate-200">{tr("Crates from build paths (")}{r.crates.length})</p>
          <ul className="mt-1 max-h-72 overflow-y-auto font-mono text-[11px]">{r.crates.map((c, i) => <li key={i}>{c.name} {c.version} <span className="text-slate-500">({c.source})</span></li>)}</ul>
        </div>
        <div className="rounded border border-slate-700/60 p-3">
          <p className="font-semibold text-slate-200">{tr("The program's own code:") + " "}{r.workspaceCrates.length ? `crates ${r.workspaceCrates.join(', ')}` : tr("no workspace crates named")}, {r.ownSourceFiles.length}{" " + tr("source files")}</p>
          <ul className="mt-1 max-h-72 overflow-y-auto break-all font-mono text-[11px] text-slate-400">{r.ownSourceFiles.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </div>
      </div>
      {r.notes.map((n, i) => <p key={i} className="text-slate-500">{n}</p>)}
    </div>
  );
}
