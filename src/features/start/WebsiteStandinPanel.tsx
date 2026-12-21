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
/** Website plate tab: run this capture offline. A stand-in on this computer answers from the capture's saved network
 * answers; the copy opens in a File Lens window that can only reach the stand-in. Every request is listed live. */
import { tr } from '../../locales/ui';
import { useEffect, useState } from 'react';
import type { Evidence, TargetRef } from '../../core/evidence';
import { makeEvidence } from '../../core/evidence';

type Started = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['standinStart']>>, { ok: true }>['result']>;
type Shown = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['standinShow']>>, { ok: true }>['result']>;
const btn = 'rounded border border-slate-600 px-3 py-1 text-slate-200 hover:bg-slate-800 disabled:opacity-50';
const running = new Map<string, Started>(); // per capture folder, kept while File Lens is open

export function WebsiteStandinPanel({ folder, hasNetwork, clean, target, onAddEvidence }: { folder: string; hasNetwork: boolean; clean?: boolean; target: TargetRef; onAddEvidence?: (e: Evidence[]) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [s, setS] = useState<Started | null>(running.get(folder) ?? null); const [v, setV] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => {
    if (!api || !s) return; let live = true;
    const tick = async () => { const x = await api.standinShow(s.id); if (!live) return; if (x.ok) setV(x.result); else { running.delete(folder); setS(null); setV(null); } };
    void tick(); const t = setInterval(tick, 1500); return () => { live = false; clearInterval(t); };
  }, [api, s, folder]);
  if (!api) return null;
  const start = async () => { setBusy(true); setErr(''); const x = await api.standinStart(folder); setBusy(false); if (!x.ok) { setErr(x.error); return; } running.set(folder, x.result); setS(x.result); void api.standinOpen(x.result.id); };
  const stop = async () => { if (!s) return; await api.standinStop(s.id); running.delete(folder); setS(null); setV(null); };
  const evidence = (): Evidence[] => !s || !v ? [] : [
    makeEvidence(target, 'runtime', `Offline copy at ${s.url}: ${v.answered} request(s) answered from the capture, ${v.unanswered} not in it, ${v.blocked.length} internet address(es) blocked`, 'File Lens stand-in'),
    ...v.missing.slice(0, 40).map((m) => makeEvidence(target, 'runtime', `Not in the capture (asked ${m.count}×): ${m.request}`, 'File Lens stand-in')),
    ...v.blocked.slice(0, 40).map((b) => makeEvidence(target, 'runtime', `Copy tried to reach the internet (blocked): ${b}`, 'File Lens stand-in')),
  ];
  return (
    <div className="mt-3 text-xs text-slate-300">
      <p className="text-slate-400">{tr("Runs this capture with no internet: a small web server on this computer (127.0.0.1) answers every request from the answers the capture saved, with the site's addresses pointed at it. The copy opens in a File Lens window that can only reach that server. Below: what it answered, what the copy asked for that the capture doesn't have, and what it tried to fetch from the internet (blocked). A rebuilt front end can be pointed at the same address.")}</p>
      {!hasNetwork && <p className="mt-2 text-amber-300">{clean ? tr("This capture was made in Clean room, so the site's answers were not saved. Capture it again with Clean room off to run it offline.") : tr("This capture was made before captures saved the network answers. Capture the site again to run it offline.")}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {!s ? <button className={btn} disabled={busy || !hasNetwork} onClick={start}>{busy ? tr("Starting…") : tr("Run offline")}</button>
          : <><span className="font-mono text-emerald-300">{s.url}</span><button className={btn} onClick={() => void api.standinOpen(s.id)}>{tr("Open the copy")}</button><button className={btn} onClick={stop}>{tr("Stop")}</button>
            {onAddEvidence && v && <button className={btn} onClick={() => onAddEvidence(evidence())}>{tr("Add to evidence")}</button>}</>}
      </div>
      {err && <p className="mt-2 text-rose-300">{err}</p>}
      {s && <p className="mt-2 text-slate-400">{s.answers}{" " + tr("saved answers on") + " "}{s.routes}{" " + tr("routes from") + " "}{s.origins.length}{" " + tr("site(s)")}{s.withoutBody ? `; ${s.withoutBody} saved without body` : ''}{s.skipped ? `; ${s.skipped} not playable` : ''}. {s.origins.length > 1 && `Other sites are under ${s.url}/__origin/<host>/.`}</p>}
      {v && (
        <div className="mt-3 grid gap-4 lg:grid-cols-3">
          <div><p className="text-slate-200">{tr("Answered:") + " "}{v.answered}</p>
            {v.requests.filter((l) => l.how !== 'no answer').slice(0, 120).map((l) => <div key={l.n} className="font-mono"><span className={l.status < 400 ? 'text-emerald-300' : 'text-amber-300'}>{l.status}</span> {l.method} {l.path.slice(0, 80)} <span className="text-slate-500">{l.how === 'exact' ? '' : `(${l.how})`}</span></div>)}</div>
          <div><p className="text-slate-200">{tr("Not in the capture:") + " "}{v.unanswered}</p>
            {v.missing.map((m) => <div key={m.request} className="font-mono text-amber-300">×{m.count} {m.request.slice(0, 90)}</div>)}</div>
          <div><p className="text-slate-200">{tr("Blocked (internet):") + " "}{v.blocked.length}</p>
            {v.blocked.slice(0, 120).map((b) => <div key={b} className="break-all font-mono text-rose-300">{b.slice(0, 140)}</div>)}</div>
        </div>
      )}
    </div>
  );
}
