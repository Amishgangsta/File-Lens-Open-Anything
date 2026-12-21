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
import type { CheckResult, FeatureRow } from '../../../electron/rebuildCheck';
import type { MatchRoundsResult, RoundRecord } from '../../../electron/matchRounds';

const mins = (ms: number) => `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

function RoundsTable({ rounds }: { rounds: RoundRecord[] }) {
  if (!rounds.length) return null;
  return (
    <table className="mt-2 w-full text-[11px]"><thead><tr className="text-left text-slate-400">{['Round', 'Before', 'After', 'Kept', 'Builder', 'Check', 'Tokens in', 'Tokens out', 'Note'].map((h) => <th key={h} className="border-b border-slate-700 px-1.5 py-1 font-semibold">{h}</th>)}</tr></thead>
      <tbody>{rounds.map((x) => (
        <tr key={x.round} className="text-slate-300"><td className="px-1.5 py-1">{x.round}</td><td className="px-1.5">{x.before}%</td><td className="px-1.5">{x.after === null ? '—' : `${x.after}%`}</td><td className="px-1.5">{x.kept ? tr("yes") : tr("no")}</td><td className="px-1.5">{mins(x.durationMs)}</td><td className="px-1.5">{x.checkMs ? mins(x.checkMs) : '—'}</td><td className="px-1.5">{k(x.inputTokens)}</td><td className="px-1.5">{k(x.outputTokens)}</td><td className="px-1.5 text-slate-400">{x.note}</td></tr>
      ))}</tbody></table>
  );
}

export type OriginalPage = { title: string; desktop?: string; phone?: string };

const btn = 'rounded bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40';
const statusStyle: Record<FeatureRow['status'], string> = { built: 'text-emerald-300', 'stand-in': 'text-amber-300', 'not built': 'text-red-300', other: 'text-slate-300' };

/** Check step and results screen: builds the rebuilt app, screenshots it, and puts it next to the original. */
export function RebuildCheck({ initialFolder, original }: { initialFolder?: string; original?: OriginalPage[] }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [folder, setFolder] = useState(initialFolder ?? '');
  // A new build folder from the build panel replaces the one here (the panel itself is never reset, so running rounds keep their results).
  useEffect(() => { if (initialFolder) setFolder(initialFolder); }, [initialFolder]);
  const [stage, setStage] = useState('');
  const [state, setState] = useState<{ running: boolean; error?: string; r?: CheckResult }>({ running: false });
  const [view, setView] = useState<'desktop' | 'phone'>('desktop');
  const [filter, setFilter] = useState<FeatureRow['status'] | 'all'>('all');

  useEffect(() => api?.onRebuildProgress((p) => setStage(p.stage)), [api]);
  const [target, setTarget] = useState(90);
  const [maxRounds, setMaxRounds] = useState(3);
  const [match, setMatch] = useState<{ running: boolean; text?: string; rounds: RoundRecord[]; result?: MatchRoundsResult; error?: string }>({ running: false, rounds: [] });
  useEffect(() => api?.onRebuildRounds((p) => setMatch((m) => ({ ...m, text: p.text, rounds: p.rounds }))), [api]);
  const runRounds = async () => {
    setMatch({ running: true, rounds: [], text: 'Starting' });
    setStage('');
    const r = await api!.rebuildMatchRounds(folder, { target, maxRounds });
    if (r.ok) { setMatch({ running: false, rounds: r.result.rounds, result: r.result }); if (r.check) setState({ running: false, r: r.check }); }
    else setMatch({ running: false, rounds: [], error: r.error });
  };

  if (!api) return null;

  const run = async () => {
    setState({ running: true });
    setStage('Starting');
    const r = await api.rebuildCheck(folder);
    setState(r.ok ? { running: false, r: r.result } : { running: false, error: r.error });
  };

  const r = state.r;
  const rebuilt = r?.capture?.pages.filter((p) => !p.error) ?? [];
  const rows = Math.max(original?.length ?? 0, rebuilt.length);
  const shot = (shots: { view: string; dataUrl?: string }[] | undefined) => shots?.find((s) => s.view === view)?.dataUrl;

  return (
    <div className="mt-4 rounded border border-slate-700/60 p-3 text-xs text-slate-300">
      <p className="font-semibold text-slate-100">{tr("Check a build")}</p>
      <p className="mt-1 text-slate-400">{tr("Builds the app in the folder, opens it in a hidden browser on this computer, takes screenshots, and lists what the builder says it built.")}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={tr("Build folder")} className="min-w-[320px] flex-1 rounded bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-100" />
        <button className={btn} disabled={state.running} onClick={async () => { const f = await api.builderChooseFolder(); if (f) setFolder(f); }}>{tr("Choose…")}</button>
        <button className={btn} disabled={state.running || match.running || !folder.trim()} onClick={run}>{state.running ? tr("Checking…") : tr("Check this build")}</button>
      </div>
      <div className="mt-3 rounded bg-slate-900/60 p-2">
        <p className="font-semibold text-slate-100">{tr("Match the original")}</p>
        <p className="mt-0.5 text-slate-400">{tr("Checks the copy, then improves it in a few rounds. Stops when it is close enough, when a round gains less than 1 point, or at the round limit. A round that makes it worse is undone. Time and tokens are shown for every round.")}</p>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label>{tr("Stop at layout accuracy")}<input type="number" min={10} max={100} value={target} disabled={match.running} onChange={(e) => setTarget(Number(e.target.value))} className="ml-2 w-16 rounded bg-slate-900 px-2 py-1" />%</label>
          <label>{tr("Rounds at most")}<input type="number" min={1} max={10} value={maxRounds} disabled={match.running} onChange={(e) => setMaxRounds(Number(e.target.value))} className="ml-2 w-14 rounded bg-slate-900 px-2 py-1" /></label>
          {!match.running
            ? <button className="rounded bg-cyan-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40" disabled={state.running || !folder.trim()} onClick={runRounds}>{tr("Match the original")}</button>
            : <button className="rounded bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-500" onClick={() => api.rebuildMatchStop()}>{tr("Stop")}</button>}
        </div>
        {match.running && <p className="mt-2 text-amber-300">{match.text}{stage ? ` — ${stage}` : ''}…</p>}
        {match.error && <p className="mt-2 text-red-300">{match.error}</p>}
        {match.result && (
          <p className="mt-2 text-slate-200">{tr("Layout accuracy") + " "}{match.result.start ?? '?'}% → <span className="font-semibold text-emerald-300">{match.result.final ?? '?'}%</span>{" " + tr("in") + " "}{mins(match.result.totalMs)}, {k(match.result.inputTokens)}{" " + tr("tokens in /") + " "}{k(match.result.outputTokens)}{" " + tr("out")}{match.result.costUsd ? ` (about $${match.result.costUsd})` : ''}. {match.result.stoppedBecause}{" " + tr("Details: MATCH-ROUNDS.md.")}</p>
        )}
        <RoundsTable rounds={match.rounds} />
      </div>
      {state.running && <p className="mt-2 text-amber-300">{stage}…</p>}
      {state.error && <p className="mt-2 text-red-300">{state.error}</p>}

      {r && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-2 md:grid-cols-3">
            <div className="rounded bg-slate-900 p-2">
              <p className="text-slate-400">{tr("Build")}</p>
              <p className={r.build?.ok ? 'text-emerald-300' : 'text-red-300'}>{r.build ? (r.build.ok ? `Builds (${r.build.seconds} s)` : `Build failed (exit ${r.build.code})`) : tr("Not built")}</p>
              {r.install && <p className={r.install.ok ? 'text-slate-400' : 'text-red-300'}>{tr("Packages installed:") + " "}{r.install.ok ? `yes (${r.install.seconds} s)` : tr("failed")}</p>}
            </div>
            <div className="rounded bg-slate-900 p-2">
              <p className="text-slate-400">{tr("Features (from FEATURES.md)")}</p>
              <p><span className="text-emerald-300">{r.featureCounts.built}{" " + tr("built")}</span> · <span className="text-amber-300">{r.featureCounts['stand-in']}{" " + tr("stand-in")}</span> · <span className="text-red-300">{r.featureCounts['not built']}{" " + tr("not built")}</span>{r.featureCounts.other ? ` · ${r.featureCounts.other} other` : ''}</p>
            </div>
            <div className="rounded bg-slate-900 p-2">
              <p className="text-slate-400">{tr("Screens captured")}</p>
              <p>{rebuilt.length}{" " + tr("from the rebuild")}{original?.length ? ` · ${original.length} from the original` : ''}</p>
            </div>
          </div>
          {r.problems.length > 0 && <ul className="list-disc pl-5 text-red-300">{r.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
          {r.build && !r.build.ok && <pre className="max-h-48 overflow-auto rounded bg-slate-950 p-2 text-[10px] text-slate-400">{r.build.tail}</pre>}

          {r.layout && (
            <div>
              <p className="font-semibold text-slate-200">{tr("Layout accuracy:") + " "}{r.layout.average}{tr("% (average over") + " "}{r.layout.pages.length}{" " + tr("page views; 100% = every measured element within 4px)")}</p>
              <p className="mt-1 text-[10px] text-slate-500">{tr("Each original page is measured element by element against the copy's most similar screen; an element is in place when it is within 4px in position and size. The full list with fixes is in LAYOUT-DIFF.md in the build folder; \"Match the original\" works from it.")}</p>
              <div className="mt-2 space-y-2">
                {r.layout.pages.map((p) => (
                  <details key={`${p.original}`} className="rounded border border-slate-700/60 p-2">
                    <summary className="cursor-pointer"><span className={p.closeness >= 90 ? 'text-emerald-300' : p.closeness >= 60 ? 'text-amber-300' : 'text-red-300'}>{p.closeness}%</span> {p.original} ↔ <span className="font-mono">{(p.copyUrl ?? '').replace(/^https?:\/\/[^/]+/, '') || '/'}</span>{" " + tr("· paired by") + " "}{p.pairedBy} · {p.within}{" " + tr("of") + " "}{p.compared}{" " + tr("in place ·") + " "}{p.differences.length}{" " + tr("to fix")}{p.extraCount ? ` · ${p.extraCount} extra` : ''}</summary>
                    <table className="mt-2 w-full font-mono text-[10px]"><tbody>
                      {p.differences.slice(0, 25).map((d, i) => (
                        <tr key={i} className="border-t border-slate-800"><td className="pr-2 text-slate-300">{d.what}</td><td className="pr-2 text-slate-500">{d.original.x}, {d.original.y} · {d.original.w}×{d.original.h}</td><td className="pr-2 text-slate-500">{d.copy ? `${d.copy.x}, ${d.copy.y} · ${d.copy.w}×${d.copy.h}` : tr("missing")}</td><td className="text-amber-300">{d.fix}</td></tr>
                      ))}
                    </tbody></table>
                  </details>
                ))}
              </div>
            </div>
          )}

          {rows > 0 && (
            <div>
              <div className="flex items-center gap-2">
                <p className="font-semibold text-slate-200">{tr("Side by side")}</p>
                {(['desktop', 'phone'] as const).map((v) => <button key={v} onClick={() => setView(v)} className={`rounded px-2 py-0.5 ${view === v ? 'bg-cyan-700 text-white' : 'bg-slate-800'}`}>{v}</button>)}
              </div>
              <p className="mt-1 text-[10px] text-slate-500">{tr("Pages are paired in the order they were visited; the rebuild's pages may not line up one to one with the original's.")}</p>
              <div className="mt-2 space-y-3">
                {Array.from({ length: rows }, (_, i) => (
                  <div key={i} className="grid gap-2 md:grid-cols-2">
                    {original && (
                      <figure className="rounded border border-slate-800 p-1">
                        <figcaption className="mb-1 truncate text-slate-400">{tr("Original:") + " "}{original[i]?.title ?? '—'}</figcaption>
                        {original[i] && (view === 'desktop' ? original[i].desktop : original[i].phone) ? <img src={view === 'desktop' ? original[i].desktop : original[i].phone} alt={`original page ${i + 1}`} className="max-h-[480px] w-full object-contain object-top" /> : <p className="text-slate-600">{tr("no picture")}</p>}
                      </figure>
                    )}
                    <figure className="rounded border border-slate-800 p-1">
                      <figcaption className="mb-1 truncate text-slate-400">{tr("Rebuild:") + " "}{rebuilt[i] ? `${rebuilt[i].title || '(no title)'} · ${new URL(rebuilt[i].url).pathname}${new URL(rebuilt[i].url).hash}` : '—'}</figcaption>
                      {shot(rebuilt[i]?.screenshots) ? <img src={shot(rebuilt[i]?.screenshots)} alt={`rebuild page ${i + 1}`} className="max-h-[480px] w-full object-contain object-top" /> : <p className="text-slate-600">{tr("no picture")}</p>}
                    </figure>
                  </div>
                ))}
              </div>
            </div>
          )}

          {r.features.length > 0 && (
            <div>
              <div className="flex items-center gap-2">
                <p className="font-semibold text-slate-200">{tr("Features")}</p>
                <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="rounded bg-slate-900 px-1 py-0.5">
                  <option value="all">{tr("All (")}{r.features.length})</option><option value="built">{tr("Built")}</option><option value="stand-in">{tr("Stand-in")}</option><option value="not built">{tr("Not built")}</option>
                </select>
              </div>
              <table className="mt-1 w-full text-left">
                <thead className="text-slate-500"><tr><th className="py-1">{tr("Feature")}</th><th>{tr("Status")}</th><th>{tr("Where")}</th></tr></thead>
                <tbody>{r.features.filter((f) => filter === 'all' || f.status === filter).map((f, i) => (
                  <tr key={i} className="border-t border-slate-800"><td className="py-1 pr-2">{f.feature}</td><td className={`pr-2 ${statusStyle[f.status]}`}>{f.statusText}</td><td className="break-all font-mono text-[10px] text-slate-500">{f.where}</td></tr>
                ))}</tbody>
              </table>
              <p className="mt-1 text-[10px] text-slate-500">{tr("Statuses are the builder's own claims in FEATURES.md; the screenshots above are File Lens's own view of the result.")}</p>
            </div>
          )}
          <p className="text-[10px] text-slate-500">{tr("Saved as CHECK.json in the build folder.")}</p>
        </div>
      )}
    </div>
  );
}
