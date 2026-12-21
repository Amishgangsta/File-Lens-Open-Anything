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
/** JavaScript app tab "Watch it run": attach to the running program's inspector on this computer, watch it for a set
 * time without changing it, and match what ran with the file open in File Lens. */
import { tr } from '../../locales/ui';
import { useState } from 'react';
import type { Evidence, TargetRef } from '../../core/evidence';
import { makeEvidence } from '../../core/evidence';

type Targets = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['jsRuntimes']>>, { ok: true }>['result']>;
type Watched = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['jsWatch']>>, { ok: true }>['result']>;
const btn = 'rounded border border-slate-600 px-3 py-1 text-slate-200 hover:bg-slate-800 disabled:opacity-50';
const input = 'mt-1 rounded border border-slate-700 bg-slate-900 px-2 py-1';

export function JsWatchPanel({ appPath, target, onAddEvidence }: { appPath?: string; target: TargetRef; onAddEvidence?: (e: Evidence[]) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [endpoint, setEndpoint] = useState('9229'); const [targets, setTargets] = useState<Targets | null>(null); const [pick, setPick] = useState('');
  const [seconds, setSeconds] = useState(10); const [coverage, setCoverage] = useState(true);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [r, setR] = useState<Watched | null>(null);
  if (!api) return null;
  const find = async () => { setBusy('find'); setErr(''); const x = await api.jsRuntimes(endpoint); setBusy(''); if (!x.ok) { setErr(x.error); setTargets(null); return; } setTargets(x.result); setPick(x.result.targets.find((t) => t.type === 'page' || t.type === 'node')?.id ?? x.result.targets[0]?.id ?? ''); };
  const watch = async () => { setBusy('watch'); setErr(''); setR(null); const x = await api.jsWatch(endpoint, pick, seconds, coverage, appPath); setBusy(''); if (x.ok) setR(x.result); else setErr(x.error); };
  const evidence = (x: Watched): Evidence[] => [
    ...x.summary.map((s) => makeEvidence(target, 'runtime', s, `JavaScript watch (${x.watch.endpoint})`)),
    ...(x.match ? [makeEvidence(target, 'derived', `This file against what ran: ${x.match.totals.sameCode} same code, ${x.match.totals.differentCode} different code, ${x.match.totals.notLoaded} not loaded; ${x.match.totals.onlyAtRuntime} script(s) only seen running`, 'JavaScript watch match')] : []),
    ...(x.endpoints ? [makeEvidence(target, 'derived', `Addresses in the code: ${x.endpoints.totals.confirmed} seen in use, ${x.endpoints.totals.staticOnly} not seen; ${x.endpoints.totals.observedOnly} request kind(s) not in the code`, 'JavaScript watch endpoints')] : []),
    ...x.watch.exceptions.slice(0, 20).map((e) => makeEvidence(target, 'runtime', `Error at ${(e.at / 1000).toFixed(1)} s: ${e.text.split('\n')[0].slice(0, 200)}`, 'JavaScript watch')),
  ];
  const w = r?.watch; const own = w ? w.scripts.filter((s) => s.url && !/^(node:|internal\/|wasm:|chrome-extension:|extensions::)/.test(s.url)) : [];
  return (
    <div className="mt-3 text-xs text-slate-300">
      <p className="text-slate-400">{tr("Watches the program while it runs, without changing it: nothing is evaluated, paused or clicked. Start the program with") + " "}<span className="font-mono">{tr("--inspect=127.0.0.1:9229")}</span>{" " + tr("(Node, Electron) or the browser with") + " "}<span className="font-mono">{tr("--remote-debugging-port=9222")}</span>{tr(", then find it here. Only programs on this computer can be watched.")}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col">{tr("Inspector port")}<input className={`${input} w-40`} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} /></label>
        <button className={btn} disabled={!!busy} onClick={find}>{busy === 'find' ? tr("Looking…") : tr("Find")}</button>
        {targets && <label className="flex flex-col">{tr("What to watch")}<select className={input} value={pick} onChange={(e) => setPick(e.target.value)}>{targets.targets.map((t) => <option key={t.id} value={t.id}>{t.type} · {t.title || t.url}</option>)}</select></label>}
        {targets && <label className="flex flex-col">{tr("Seconds")}<input type="number" min={1} max={600} className={`${input} w-20`} value={seconds} onChange={(e) => setSeconds(Number(e.target.value) || 10)} /></label>}
        {targets && <label className="flex items-center gap-1"><input type="checkbox" checked={coverage} onChange={(e) => setCoverage(e.target.checked)} />{tr("which functions ran")}</label>}
        {targets && <button className={btn} disabled={!!busy || !pick} onClick={watch}>{busy === 'watch' ? `Watching ${seconds} s…` : tr("Watch")}</button>}
      </div>
      {targets?.product && <p className="mt-1 text-slate-500">{targets.endpoint} · {targets.product}</p>}
      {err && <p className="mt-2 text-rose-300">{err}</p>}
      {r && w && (
        <div className="mt-4 space-y-3">
          {r.summary.map((s) => <p key={s} className="text-slate-200">{s}</p>)}
          {onAddEvidence && <button className={btn} onClick={() => onAddEvidence(evidence(r))}>{tr("Add to evidence")}</button>}
          {r.match && <div><p className="text-slate-200">{tr("This file against what ran:") + " "}{r.match.totals.sameCode}{" " + tr("same code ·") + " "}{r.match.totals.differentCode}{" " + tr("different code ·") + " "}{r.match.totals.notLoaded}{" " + tr("not loaded ·") + " "}{r.match.totals.onlyAtRuntime}{" " + tr("only seen running")}</p>
            {r.match.rows.map((x) => <div key={x.file} className="font-mono"><span className={x.status === 'same code' ? 'text-emerald-300' : x.status === 'different code' ? 'text-amber-300' : 'text-slate-500'}>{x.status}</span> {x.file}{x.runtimeUrl ? <span className="text-slate-500"> ← {x.runtimeUrl}</span> : null}</div>)}
            {r.match.onlyAtRuntime.slice(0, 40).map((x) => <div key={x.url + x.length} className="font-mono text-sky-300">{tr("only running") + " "}{x.url} ({x.length.toLocaleString()}{" " + tr("chars)")}</div>)}</div>}
          {r.endpoints && <div><p className="text-slate-200">{tr("Addresses in the code:") + " "}{r.endpoints.totals.confirmed}{" " + tr("seen in use ·") + " "}{r.endpoints.totals.staticOnly}{" " + tr("not seen ·") + " "}{r.endpoints.totals.observedOnly}{" " + tr("request kind(s) not in the code")}</p>
            {r.endpoints.confirmed.map((c) => <div key={c.static} className="font-mono text-emerald-300">{tr("seen") + " "}{c.static}</div>)}{r.endpoints.staticOnly.map((c) => <div key={c.static} className="font-mono text-slate-500">{tr("not seen") + " "}{c.static}</div>)}{r.endpoints.observedOnly.map((o) => <div key={o.request} className="font-mono text-amber-300">{tr("not in code ×")}{o.count} {o.request}</div>)}</div>}
          {w.exceptions.length > 0 && <div><p className="text-slate-200">{tr("Errors (")}{w.exceptions.length})</p>{w.exceptions.slice(0, 40).map((e, i) => <div key={i} className="font-mono text-rose-300">{(e.at / 1000).toFixed(1)} s {e.text.split('\n')[0]}{e.where ? <span className="text-slate-500"> ({e.where})</span> : null}</div>)}</div>}
          <div><p className="text-slate-200">{tr("Log (")}{w.console.filter((c) => c.at >= 0).length}{w.earlierConsole ? `, +${w.earlierConsole} from before` : ''})</p><div className="max-h-48 overflow-auto font-mono">{w.console.filter((c) => c.at >= 0).slice(0, 300).map((c, i) => <div key={i}><span className="text-slate-500">{(c.at / 1000).toFixed(1)} s {c.type}</span> {c.text}</div>)}</div></div>
          <div><p className="text-slate-200">{tr("Requests (")}{w.requests.length})</p><div className="max-h-48 overflow-auto font-mono">{w.requests.slice(0, 300).map((q, i) => <div key={i}><span className={q.status && q.status < 400 ? 'text-emerald-300' : 'text-amber-300'}>{q.status ?? q.failed ?? '…'}</span> {q.method} {q.url}</div>)}</div>
            {w.websockets.map((s) => <div key={s.url} className="font-mono">{tr("WebSocket") + " "}{s.url}: {s.sent}{" " + tr("sent,") + " "}{s.received}{" " + tr("received")}</div>)}</div>
          <div><p className="text-slate-200">{tr("Scripts it loaded (")}{own.length}{" " + tr("of its own)")}</p>{own.slice(0, 200).map((s) => { const c = w.coverage?.find((x) => x.url === s.url); return <div key={s.scriptId} className="font-mono">{s.url} <span className="text-slate-500">{s.length.toLocaleString()}{" " + tr("chars")}{s.sha256 ? ` · ${s.sha256.slice(0, 12)}…` : ''}{c ? ` · ran ${c.ran} of ${c.functions} functions` : ''}</span></div>; })}</div>
          {w.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
          {w.folder && <p className="text-slate-500">{tr("Saved in") + " "}{w.folder}{" " + tr("(its scripts open with File Lens's JavaScript tools)")}</p>}
        </div>
      )}
    </div>
  );
}
