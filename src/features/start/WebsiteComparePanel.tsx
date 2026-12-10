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
/** Website plate tab: compare this capture with another saved one (two times, or a test copy and the live site). */
import { useEffect, useState } from 'react';
import type { Change } from '../../core/captureCompare';
import type { Evidence, TargetRef } from '../../core/evidence';
import { makeEvidence } from '../../core/evidence';

type Result = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['websiteCompare']>>, { ok: true }>['result']>;
type Saved = { name: string; startUrl: string; startedAt: string; pages: number; folder: string };

const btn = 'rounded border border-slate-600 px-3 py-1 text-slate-200 hover:bg-slate-800 disabled:opacity-50';
function ChangeRow({ c }: { c: Change }) {
  return (
    <div className="mt-1">
      <div className="text-slate-300">{c.what}{c.before !== undefined && <span className="text-slate-400">: <span className="text-rose-300">{c.before || '(empty)'}</span> → <span className="text-emerald-300">{c.after || '(empty)'}</span></span>}</div>
      {(c.added ?? []).slice(0, 25).map((s) => <div key={`+${s}`} className="pl-3 font-mono text-emerald-300">+ {s}</div>)}
      {(c.removed ?? []).slice(0, 25).map((s) => <div key={`-${s}`} className="pl-3 font-mono text-rose-300">− {s}</div>)}
    </div>
  );
}
function List({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return <div className="mt-2"><p className="text-slate-500">{label} ({items.length})</p>{items.slice(0, 40).map((s) => <div key={s} className="font-mono">{s}</div>)}</div>;
}

export function WebsiteComparePanel({ folder, target, onAddEvidence }: { folder: string; target: TargetRef; onAddEvidence?: (e: Evidence[]) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [saved, setSaved] = useState<Saved[]>([]); const [other, setOther] = useState(''); const [tolerance, setTolerance] = useState(0);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [r, setR] = useState<Result | null>(null);
  useEffect(() => { void api?.websiteCaptures().then((x) => { if (x.ok) { const list = x.result.filter((c) => c.folder !== folder); setSaved(list); setOther((o) => o || list[0]?.folder || ''); } }); }, [api, folder]);
  if (!api) return null;
  const run = async () => { setBusy(true); setErr(''); const x = await api.websiteCompare(other, folder, tolerance); setBusy(false); if (x.ok) setR(x.result); else setErr(x.error); };
  const evidence = (x: Result) => [...x.summary.map((s) => makeEvidence(target, 'derived', `Compared with the capture of ${x.a.startUrl} (${x.a.startedAt}): ${s}`, 'website capture compare')),
    ...x.screenshots.filter((s) => !s.report.identical).map((s) => makeEvidence(target, 'observed', `${s.page} ${s.view} ${s.kind}: ${s.report.changed + s.report.extra} pixels differ (${(s.report.changedRatioAll * 100).toFixed(2)}%)`, 'website capture compare; pixels'))];
  return (
    <div className="mt-3 text-xs text-slate-300">
      <p className="text-slate-400">Compares another saved capture (A) with this one (B): pages matched by path, so a test copy and the live site can be compared; what each page shows and did while it ran; requests, scripts, cookies, web fonts; and every screenshot pixel by pixel, with a difference picture (changes red, area only one has magenta).</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col">Compare with (A)
          <select className="mt-1 rounded border border-slate-700 bg-slate-900 px-2 py-1" value={other} onChange={(e) => setOther(e.target.value)}>
            {saved.map((c) => <option key={c.folder} value={c.folder}>{c.startUrl} · {c.startedAt.replace('T', ' ').slice(0, 19)} · {c.pages} page(s)</option>)}
          </select></label>
        <label className="flex flex-col">Ignore colour differences up to<input type="number" min={0} max={255} className="mt-1 w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1" value={tolerance} onChange={(e) => setTolerance(Number(e.target.value) || 0)} /></label>
        <button className={btn} disabled={busy || !other} onClick={run}>{busy ? 'Comparing…' : 'Compare'}</button>
        {!saved.length && <span className="text-slate-500">No other saved capture yet.</span>}
      </div>
      {err && <p className="mt-2 text-rose-300">{err}</p>}
      {r && (
        <div className="mt-4">
          {r.summary.map((s) => <p key={s} className="text-slate-200">{s}</p>)}
          {onAddEvidence && <button className={`${btn} mt-2`} onClick={() => onAddEvidence(evidence(r))}>Add to evidence</button>}
          <List label="Pages only in A" items={r.pages.onlyA} /><List label="Pages only in B" items={r.pages.onlyB} />
          {r.pages.changed.map((p) => <div key={p.path} className="mt-3 rounded border border-slate-800 p-2"><p className="font-semibold text-slate-100">Page {p.path}</p>{p.changes.map((c, i) => <ChangeRow key={i} c={c} />)}</div>)}
          <List label="New hosts" items={r.requests.hostsAdded} /><List label="Hosts gone" items={r.requests.hostsRemoved} />
          <List label="New requests" items={r.requests.added} /><List label="Requests gone" items={r.requests.removed} /><List label="Failing now" items={r.requests.failedNow} />
          {[...r.requests.statusChanged, ...r.requests.sizeChanged].map((c, i) => <ChangeRow key={`q${i}`} c={c} />)}
          <List label="New scripts" items={r.scripts.added} /><List label="Scripts gone" items={r.scripts.removed} />
          {[...r.scripts.contentChanged, ...r.scripts.sourceMaps, ...r.scripts.newSecrets].map((c, i) => <ChangeRow key={`s${i}`} c={c} />)}
          <List label="New cookies" items={r.cookies.added} /><List label="Cookies gone" items={r.cookies.removed} />{r.cookies.changed.map((c, i) => <ChangeRow key={`c${i}`} c={c} />)}
          <List label="New web fonts" items={r.fonts.added} /><List label="Web fonts gone" items={r.fonts.removed} />
          {r.screenshots.length > 0 && <p className="mt-3 text-slate-500">Screenshots</p>}
          {r.screenshots.map((s) => <div key={s.page + s.view + s.kind} className="font-mono">{s.page} {s.view} {s.kind}: {s.report.identical ? 'identical' : `${(s.report.changed + s.report.extra).toLocaleString()} px differ (${(s.report.changedRatioAll * 100).toFixed(2)}%), ${s.report.regions.length} area(s)${s.report.shift ? `, content from y=${s.report.shift.fromY} moved ${s.report.shift.dy} px` : ''}`}</div>)}
          <div className="mt-2 flex flex-wrap gap-3">{r.pictures.map((p) => <figure key={p.page + p.view + p.kind}><img src={p.dataUrl} alt={`difference ${p.page} ${p.view}`} className={`rounded border border-slate-700 object-cover object-top ${p.view === 'desktop' ? 'h-64 w-[26rem]' : 'h-64 w-32'}`} /><figcaption className="text-slate-500">{p.page} {p.view} {p.kind === 'screenshot' ? '' : '(plain)'}</figcaption></figure>)}</div>
          {r.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
          <p className="mt-2 text-slate-500">Saved in {r.folder}</p>
        </div>
      )}
    </div>
  );
}
