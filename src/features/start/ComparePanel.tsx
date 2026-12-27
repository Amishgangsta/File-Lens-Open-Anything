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
import { useHolo } from '../../workshop/holo';
import type { HoloData } from '../../workshop/model';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { makeEvidence } from '../../core/evidence';
import type { compareFunctionSets } from '../../core/fnCompare';
import type { compareGraphs } from '../../core/jsapp';
import type { Comparison } from '../../../agent/compare';

const btn = 'rounded border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-40';

/** Compares the open target with another version picked from disk. */
export function ComparePanel({ target, onAddEvidence }: { target: TargetRef; onAddEvidence: (e: Evidence[]) => void }) {
  const api = window.electron;
  const [app, setApp] = useState<{ running: boolean; error?: string; r?: ReturnType<typeof compareGraphs> }>({ running: false });
  const [fn, setFn] = useState<{ running: boolean; error?: string; r?: ReturnType<typeof compareFunctionSets> }>({ running: false });
  const [state, setState] = useState<{ running: boolean; other?: string; error?: string; c?: Comparison; asNewer: boolean }>({ running: false, asNewer: false });
  const done = state.c;
  useHolo('compare', useMemo<HoloData | null>(() => (done?.diffs.length ? { kind: 'compare', older: done.a.name, newer: done.b.name, parts: done.diffs.map((d) => ({ id: d.facet, name: d.facet, added: d.added.length, removed: d.removed.length, same: d.unchanged })) } : null), [done]));
  if (!api || !target.path || target.kind === 'website') return null;
  const run = async (folder: boolean) => {
    const other = folder ? await api.targetPickFolder() : await api.targetPickFile();
    if (!other) return;
    setState({ running: true, other, asNewer: state.asNewer }); setFn({ running: false });
    // The open target is the older version unless "this is the newer version" is ticked.
    const [a, b] = state.asNewer ? [other, target.path!] : [target.path!, other];
    const r = await api.compareRun(a, b);
    setState(r.ok ? { running: false, other, c: r.result, asNewer: state.asNewer } : { running: false, other, error: r.error, asNewer: state.asNewer });
    if (r.ok) onAddEvidence(r.result.evidence);
  };
  const c = state.c;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-100">{tr("Compare with another version")}</h3>
        <button className={btn} disabled={state.running} onClick={() => run(target.kind === 'folder')}>{state.running ? tr("Comparing…") : target.kind === 'folder' ? tr("Pick the other folder…") : tr("Pick the other file…")}</button>
        <label className="flex items-center gap-1 text-xs text-slate-400"><input type="checkbox" checked={state.asNewer} onChange={(e) => setState({ ...state, asNewer: e.target.checked })} />{" " + tr("this is the newer version")}</label>
      </div>
      {state.error && <p className="mt-2 text-xs text-red-300">{state.error}</p>}
      {c && (
        <div className="mt-3 space-y-3 text-xs text-slate-300">
          <p><span className="text-slate-400">{tr("Older:")}</span> {c.a.name} <span className="font-mono text-[10px] text-slate-500">{c.a.sha256.slice(0, 16)}</span> → <span className="text-slate-400">{tr("newer:")}</span> {c.b.name} <span className="font-mono text-[10px] text-slate-500">{c.b.sha256.slice(0, 16)}</span></p>
          {c.identical && <p className="text-emerald-300">{tr("The two are byte-for-byte identical.")}</p>}
          {!c.sameKind && <p className="text-amber-300">{tr("They are different kinds (")}{c.a.label}{" " + tr("and") + " "}{c.b.label}{tr("), so only shared parts are compared.")}</p>}
          {c.facts.length > 0 && (
            <table className="w-full text-left"><thead className="text-slate-500"><tr><th className="py-1">{tr("Changed")}</th><th>{tr("Older")}</th><th>{tr("Newer")}</th></tr></thead>
              <tbody>{c.facts.map((f) => <tr key={f.label} className="border-t border-slate-800"><td className="py-1 pr-2 text-slate-400">{f.label}</td><td className="break-all pr-2">{f.a}</td><td className="break-all">{f.b}</td></tr>)}</tbody></table>
          )}
          <ul className="space-y-1">{c.diffs.map((d) => (
            <li key={d.facet}>
              <details open={d.added.length + d.removed.length > 0 && d.added.length + d.removed.length < 40}>
                <summary className="cursor-pointer"><span className="text-slate-100">{d.facet}</span> <span className="text-emerald-300">+{d.added.length}</span> <span className="text-red-300">−{d.removed.length}</span> <span className="text-slate-500">({d.unchanged}{" " + tr("unchanged)")}</span></summary>
                <ul className="ml-4 max-h-64 overflow-y-auto font-mono text-[10px]">
                  {d.added.slice(0, 500).map((x) => <li key={`+${x}`} className="text-emerald-300">+ {x}</li>)}
                  {d.removed.slice(0, 500).map((x) => <li key={`-${x}`} className="text-red-300">− {x}</li>)}
                </ul>
              </details>
            </li>
          ))}</ul>
          {!c.identical && target.kind !== 'folder' && (
            <div className="rounded border border-slate-800 p-3">
              <div className="flex flex-wrap items-center gap-2"><span className="text-slate-100">{tr("Function by function")}</span>
                <button className={btn} disabled={fn.running} onClick={async () => { const [a, b] = state.asNewer ? [state.other!, target.path!] : [target.path!, state.other!]; setFn({ running: true }); const r = await api.compareFunctions(a, b); setFn(r.ok ? { running: false, r: r.result } : { running: false, error: r.error }); if (r.ok) onAddEvidence([makeEvidence(target, 'derived', `Compared with ${c.a.name === target.name ? c.b.name : c.a.name} function by function: ${r.result.summary}`, 'rizin, addresses masked')]); }}>{fn.running ? tr("Reading both builds…") : tr("Compare the code")}</button>
                <span className="text-slate-500">{tr("Pairs each function of the older build with one of the newer (by name, identical code, then similar code). Programs only; big ones take a few minutes.")}</span></div>
              {fn.error && <p className="mt-2 text-red-300">{fn.error}</p>}
              {fn.r && <div className="mt-2 space-y-1">
                <p className="text-slate-100">{fn.r.summary}</p>{fn.r.notes.map((nn) => <p key={nn} className="text-amber-300">{nn}</p>)}
                <ul className="max-h-96 overflow-y-auto font-mono text-[10px]">{fn.r.pairs.filter((p) => p.status !== 'same').slice(0, 400).map((p, i) => {
                  const nm = p.old && p.new && p.old.name !== p.new.name ? `${p.old.name} → ${p.new.name}` : (p.new ?? p.old)!.name;
                  const col = p.status === 'added' ? 'text-emerald-300' : p.status === 'removed' ? 'text-red-300' : p.status === 'changed' ? 'text-amber-300' : 'text-slate-400';
                  return <li key={i}><details><summary className={`cursor-pointer ${col}`}>{p.status.padEnd(10)} {nm}{p.status === 'changed' && p.diff ? `  (${Math.round((p.similarity ?? 0) * 100)}% alike, ${p.diff.sizeChange >= 0 ? '+' : ''}${p.diff.sizeChange} bytes${p.numbersOnly ? ', numbers only' : ''})` : ''}</summary>
                    {p.diff && <div className="ml-4">{p.diff.removed.map((l, k) => <div key={`r${k}`} className="text-red-300">− {l}</div>)}{p.diff.added.map((l, k) => <div key={`a${k}`} className="text-emerald-300">+ {l}</div>)}{p.diff.callsAdded.length > 0 && <div className="text-slate-300">{tr("calls now:") + " "}{p.diff.callsAdded.join(', ')}</div>}{p.diff.callsRemoved.length > 0 && <div className="text-slate-300">{tr("no longer calls:") + " "}{p.diff.callsRemoved.join(', ')}</div>}</div>}
                  </details></li>; })}</ul>
                <p className="text-slate-500">{fn.r.totals.same + fn.r.totals.renamedOrMoved}{" " + tr("unchanged function(s) not listed.")}</p>
              </div>}
            </div>
          )}
          <div className="rounded border border-slate-700/60 p-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button className={btn} disabled={app.running} onClick={async () => { const [a, b] = state.asNewer ? [state.other!, target.path!] : [target.path!, state.other!]; setApp({ running: true }); const r = await api.compareApps(a, b); setApp(r.ok ? { running: false, r: r.result } : { running: false, error: r.error }); if (r.ok) onAddEvidence([makeEvidence(target, 'derived', `Compared with ${c.a.name === target.name ? c.b.name : c.a.name} as JavaScript apps: ${r.result.summary}`, 'File Lens app graph compare')]); }}>{app.running ? tr("Reading both apps…") : tr("Compare as apps")}</button>
              <span className="text-slate-500">{tr("JavaScript apps (a script, folder, ZIP or app.asar): files moved or renamed, functions added, removed or changed, addresses, routes, settings, libraries.")}</span>
            </div>
            {app.error && <p className="mt-2 text-red-300">{app.error}</p>}
            {app.r && <div className="mt-2 space-y-1 font-mono text-[10px]">
              <p className="font-sans text-xs text-slate-100">{app.r.summary}</p>
              {app.r.moved.map((m) => <div key={'m' + m.from} className="text-slate-300">{tr("moved") + " "}{m.from} → {m.to}</div>)}
              {app.r.renamed.map((m) => <div key={'r' + m.from} className="text-slate-300">{tr("renamed") + " "}{m.from} → {m.to} ({Math.round(m.alike * 100)}{tr("% alike)")}</div>)}
              {app.r.files.added.slice(0, 100).map((f) => <div key={'a' + f} className="text-emerald-300">+ {f}</div>)}
              {app.r.files.removed.slice(0, 100).map((f) => <div key={'d' + f} className="text-red-300">− {f}</div>)}
              <div className="max-h-96 overflow-y-auto">{app.r.functionChanges.slice(0, 200).map((f) => <details key={f.file}><summary className="cursor-pointer text-amber-300">{f.file}: {f.changed.length}{" " + tr("changed,") + " "}{f.added.length}{" " + tr("new,") + " "}{f.removed.length}{" " + tr("gone")}</summary>
                <div className="ml-4">{f.added.map((n) => <div key={'+' + n} className="text-emerald-300">+ {n}</div>)}{f.removed.map((n) => <div key={'-' + n} className="text-red-300">− {n}</div>)}{f.changed.map((x) => <div key={'~' + x.name} className="text-amber-200">~ {x.name}: {x.how.join('; ')}</div>)}</div></details>)}</div>
              {([['Addresses it calls', app.r.endpoints], ['Routes', app.r.routes], ['Build-time settings', app.r.env], ['AI agent tools', app.r.webmcp]] as const).map(([l, v]) => (v.added.length + v.removed.length > 0) && <div key={l}><span className="font-sans text-slate-300">{l}:</span>{v.added.slice(0, 40).map((x) => <div key={'+' + x} className="text-emerald-300">+ {x}</div>)}{v.removed.slice(0, 40).map((x) => <div key={'-' + x} className="text-red-300">− {x}</div>)}</div>)}
              {app.r.libraries.map((l) => <div key={l.name} className="text-slate-300">{tr("library") + " "}{l.name}: {l.from ?? '(none)'} → {l.to ?? '(none)'}</div>)}
            </div>}
          </div>
          <p className="text-[10px] text-slate-500">{tr("Changes were added to the evidence list.")}</p>
        </div>
      )}
    </Card>
  );
}
