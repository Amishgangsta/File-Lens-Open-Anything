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
/** Website plate tab "Rebuild checklist": everything a rebuild of this site must match, ticked off only with proof
 * from a capture of the rebuild; coverage by kind; and the claim check that refuses "done" without sound proof. */
import { tr } from '../../locales/ui';
import { useEffect, useState } from 'react';
import type { Evidence, TargetRef } from '../../core/evidence';
import { makeEvidence } from '../../core/evidence';

type Shown = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['ledgerBuild']>>, { ok: true }>['result']>;
type Claim = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['ledgerClaim']>>, { ok: true }>['result']>;
type Saved = { name: string; startUrl: string; startedAt: string; pages: number; folder: string };
const btn = 'rounded border border-slate-600 px-3 py-1 text-slate-200 hover:bg-slate-800 disabled:opacity-50';
const colour: Record<string, string> = { proven: 'text-emerald-300', failed: 'text-rose-300', open: 'text-slate-400', 'out of scope': 'text-slate-600' };

export function WebsiteLedgerPanel({ folder, target, onAddEvidence }: { folder: string; target: TargetRef; onAddEvidence?: (e: Evidence[]) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [l, setL] = useState<Shown | null>(null); const [saved, setSaved] = useState<Saved[]>([]); const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [claim, setClaim] = useState<Claim | null>(null); const [bundle, setBundle] = useState('');
  useEffect(() => {
    void api?.ledgerForCapture(folder).then((x) => { if (x.ok) setL(x.result); });
    void api?.websiteCaptures().then((x) => { if (x.ok) { const list = x.result.filter((c) => c.folder !== folder); setSaved(list); setOther((o) => o || list[0]?.folder || ''); } });
  }, [api, folder]);
  if (!api) return null;
  const run = async <T,>(f: () => Promise<{ ok: true; result: T } | { ok: false; error: string }>, then: (r: T) => void) => { setBusy(true); setErr(''); const x = await f(); setBusy(false); if (x.ok) then(x.result); else setErr(x.error); };
  const c = l?.coverage;
  return (
    <div className="mt-3 text-xs text-slate-300">
      <p className="text-slate-400">{tr("Lists everything a rebuild of this site must match: pages, forms, buttons, menu links, the site's own API calls, tools offered to AI agents and web fonts. Capture the rebuild, then check it here: an item is ticked only with proof (that capture and its fingerprint). The claim check says \"done\" only when every item is proven and every proof is still intact.")}</p>
      {!l && <button className={`${btn} mt-3`} disabled={busy} onClick={() => run(() => api.ledgerBuild(folder), setL)}>{tr("Make the checklist")}</button>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button className={btn} disabled={busy} onClick={() => run(() => api.bundleExport(folder), (r) => setBundle(`Saved: ${r.zip ?? r.folder} (${r.files} files, ${r.tasks} rebuild task(s)). Unzip it anywhere and run "python3 run.py" to play the site offline; File Lens on another machine can import it.`))}>{tr("Save as a bundle (to redo it elsewhere)")}</button>
        {bundle && <span className="text-emerald-300">{bundle}</span>}
      </div>
      {err && <p className="mt-2 text-rose-300">{err}</p>}
      {l && c && (
        <div className="mt-3 space-y-3">
          <p className="text-slate-200"><span className="text-lg text-amber-300">{c.percent}%</span>{" " + tr("proven:") + " "}{c.proven}{" " + tr("of") + " "}{c.inScope}{" " + tr("items (")}{c.failed}{" " + tr("failed,") + " "}{c.open}{" " + tr("open")}{c.outOfScope ? `, ${c.outOfScope} out of scope` : ''})</p>
          <div className="flex flex-wrap gap-4">{c.layers.map((x) => <span key={x.layer}>{x.layer}: <span className={x.proven === x.total ? 'text-emerald-300' : 'text-amber-300'}>{x.proven}/{x.total}</span></span>)}</div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col">{tr("Capture of the rebuild")}<select className="mt-1 rounded border border-slate-700 bg-slate-900 px-2 py-1" value={other} onChange={(e) => setOther(e.target.value)}>{saved.map((s) => <option key={s.folder} value={s.folder}>{s.startUrl} · {s.startedAt.replace('T', ' ').slice(0, 19)} · {s.pages}{" " + tr("page(s)")}</option>)}</select></label>
            <button className={btn} disabled={busy || !other} onClick={() => run(() => api.ledgerCheck(l.name, other), (r) => { setL(r); setClaim(null); })}>{busy ? tr("Checking…") : tr("Check the rebuild")}</button>
            <button className={btn} disabled={busy} onClick={() => run(() => api.ledgerClaim(l.name), setClaim)}>{tr("Is it done? (claim check)")}</button>
            {onAddEvidence && <button className={btn} onClick={() => onAddEvidence([makeEvidence(target, 'derived', `Rebuild checklist ${l.name}: ${c.percent}% proven (${c.proven} of ${c.inScope}; ${c.failed} failed, ${c.open} open)${claim ? `; claim check: ${claim.verdict}` : ''}`, 'rebuild ledger')])}>{tr("Add to evidence")}</button>}
          </div>
          {claim && <div className={`rounded border p-2 ${claim.done ? 'border-emerald-700 text-emerald-300' : 'border-rose-800 text-rose-300'}`}><p>{claim.verdict}</p>{claim.problems.slice(0, 40).map((p) => <p key={p.id} className="text-slate-300">{p.id}: {p.what} — {p.problem}</p>)}</div>}
          {l.checks.length > 0 && <p className="text-slate-500">{tr("Checks:") + " "}{l.checks.map((k) => `${k.at.replace('T', ' ').slice(0, 16)} against ${k.against} (${k.proven} proven, ${k.failed} not found${k.unknown ? `, ${k.unknown} not measured` : ''})`).join(' · ')}</p>}
          <table className="w-full"><tbody>{l.expectations.map((e) => <tr key={e.id} className="border-t border-slate-800 align-top"><td className={`pr-3 ${colour[e.status]}`}>{e.status}</td><td className="pr-3 text-slate-500">{e.layer}</td><td className="pr-3">{e.what}{e.where && e.layer !== 'page' ? <span className="text-slate-500">{" " + tr("on") + " "}{e.where}</span> : null}</td><td className="text-slate-500">{e.status === 'proven' ? e.proof[e.proof.length - 1]?.detail : e.note ?? `needs ${e.needs}`}</td></tr>)}</tbody></table>
          <p className="text-slate-500">{tr("Saved in") + " "}{l.file}{tr(". Items can also be marked by hand (out of scope with a reason, or proven with an evidence file) with filelens_ledger_mark.")}</p>
        </div>
      )}
    </div>
  );
}
