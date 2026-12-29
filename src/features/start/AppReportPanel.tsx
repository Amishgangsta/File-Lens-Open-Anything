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
/** Application report: a saved website scan and/or HAR, HTML, CSS, screenshots and recorded steps, tied into one report. */
import { currentLanguage, tr } from '../../locales/ui';
import { useEffect, useState } from 'react';
import { FromInside } from '../../app/CleanRoom';
import { reportWords } from '../../locales/reports';
import { requestType, route, stepText, type AppReport } from '../../core/appReport';

type Built = { report: AppReport; folder: string; markdown: string; previews: Record<string, string>; clean: boolean };
type Saved = { name: string; startUrl: string; startedAt: string; pages: number; folder: string };
const btn = 'rounded border border-slate-600 px-3 py-1 text-xs text-slate-200 hover:border-cyan-500 disabled:opacity-40';
const uniq = <T,>(xs: T[]) => [...new Set(xs)];

export function AppReportPanel() {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [saved, setSaved] = useState<Saved[]>([]); const [scan, setScan] = useState('');
  const [files, setFiles] = useState<string[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [built, setBuilt] = useState<Built | null>(null); const [tab, setTab] = useState<'screens' | 'steps' | 'api' | 'hosts' | 'text'>('screens');
  useEffect(() => { void api?.websiteCaptures().then((r) => { if (r.ok) setSaved(r.result); }); }, [api]);
  const { count, note } = reportWords(currentLanguage());
  if (!api) return <p className="text-xs text-slate-500">{tr("The application report needs the File Lens desktop app.")}</p>;

  const build = async () => {
    setBusy(true); setErr(''); setBuilt(null);
    try { const r = await api.appReportBuild(scan || null, files, currentLanguage('report')); if (r.ok) { setBuilt(r.result); setTab('screens'); } else setErr(r.error); } finally { setBusy(false); }
  };
  const r = built?.report;
  return (
    <div className="space-y-3 text-xs text-slate-300">
      <p className="text-slate-400">{tr("Ties together what was recorded of a web application: a saved File Lens website scan, HAR files (from Chrome, Firefox or other tools), saved HTML pages, CSS files, screenshots, and recorded user steps (Chrome Recorder JSON or a Playwright trace .zip). Each page becomes a screen with its HTML, styles, screenshots and requests; each step is tied to the requests it set off when the recording has times. Typed text is never shown, only its length.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">{tr("Saved scan")}<select className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-slate-100" value={scan} onChange={(e) => setScan(e.target.value)}>
            <option value="">{tr("(none)")}</option>
            {saved.map((s) => <option key={s.folder} value={s.folder}>{s.name} · {s.pages}{" " + tr("pages")}</option>)}
          </select></label>
        <button className={btn} onClick={async () => { const add = await api.appReportPick(); setFiles((f) => uniq([...f, ...add])); }}>{tr("Add files…")}</button>
        <button className={btn} disabled={busy || (!scan && !files.length)} onClick={() => void build()}>{busy ? tr("Building…") : tr("Build report")}</button>
        {built && <button className={btn} onClick={() => void api.appReportShow(built.folder)}>{tr("Open report folder")}</button>}
      </div>
      {files.length > 0 && <div className="rounded border border-slate-700 p-2">{files.map((f) => <div key={f} className="flex items-center gap-2 font-mono text-[11px]"><span className="flex-1 break-all">{f}</span><button className="text-slate-500 hover:text-red-300" onClick={() => setFiles((x) => x.filter((y) => y !== f))}>{tr("remove")}</button></div>)}</div>}
      {busy && <p className="text-slate-400">{tr("Reading the files and tying them together (a large HAR can take a minute)…")}</p>}
      {err && <p className="rounded bg-red-950/40 px-3 py-2 text-red-300">{err}</p>}
      {r && built && <FromInside outside={built.clean}>
        <p className="text-slate-100">{r.name}: {count(r.totals.screens, 'screen')} · {count(r.totals.steps, 'step')} · {count(r.totals.requests, 'request')}{" " + tr("to") + " "}{count(r.totals.hosts, 'host')} · {count(r.api.length, 'back-end call')} · {count(r.totals.shots, 'screenshot')} · {r.totals.html}{" " + tr("HTML ·") + " "}{r.totals.css} CSS</p>
        <p className="text-[11px] text-slate-500">{tr("Saved in") + " "}{built.folder}{" " + tr("(REPORT.md and report.json)")}</p>
        {r.notes.length > 0 && <div className="rounded border border-amber-700/50 bg-amber-950/20 p-2">{r.notes.map((n) => <p key={n} className="text-amber-200">{note(n)}</p>)}</div>}
        <div className="flex gap-1">{([['screens', 'Screens'], ['steps', 'What the user did'], ['api', 'Back-end calls'], ['hosts', 'Hosts'], ['text', 'Report text']] as const).map(([k, l]) =>
          <button key={k} className={`${btn} ${tab === k ? 'border-cyan-500 text-cyan-200' : ''}`} onClick={() => setTab(k)}>{tr(l)}</button>)}</div>

        {tab === 'screens' && <div className="space-y-3">{r.screens.map((s) => { const shot = s.shots.find((x) => !x.view || x.view === 'desktop') ?? s.shots[0]; const pic = shot?.file ? built.previews[shot.file] : undefined; const calls = uniq(s.requests.api.map(route)); return (
          <div key={s.key} className="flex gap-3 rounded border border-slate-700 p-3">
            {pic ? <img src={pic} alt={`Screenshot of ${s.title || s.url}`} className="h-44 w-auto max-w-[220px] flex-none rounded border border-slate-700 object-cover object-top" /> : <div className="flex h-44 w-[160px] flex-none items-center justify-center rounded border border-dashed border-slate-700 text-slate-600">{tr("no screenshot")}</div>}
            <div className="min-w-0 flex-1 space-y-1">
              <h4 className="text-sm text-slate-100">{s.title || s.url}</h4>
              <p className="break-all font-mono text-[11px] text-slate-500">{s.url}{" " + tr("· from") + " "}{s.sources.join(', ')}</p>
              {s.html?.headings.length ? <p><span className="text-slate-500">{tr("Headings:")}</span> {s.html.headings.slice(0, 6).join(' · ')}</p> : null}
              {s.html?.buttons.length ? <p><span className="text-slate-500">{tr("Buttons:")}</span> {s.html.buttons.slice(0, 14).join(', ')}</p> : null}
              {s.formTargets.map((f) => <p key={f.form}><span className="text-slate-500">{tr("Form:")}</span> {f.form} → {f.request ? <span className="text-emerald-300">{f.request}</span> : <span className="text-slate-500">{tr("not seen being sent")}</span>}</p>)}
              {s.css.map((c) => <p key={c.name}><span className="text-slate-500">{tr("Style sheet:")}</span> {c.name}{c.matched ? '' : " " + tr("(shared classes)")} · {count(c.facts.rules, 'rule')}{c.facts.fonts.length ? ` · fonts ${c.facts.fonts.slice(0, 3).join(', ')}` : ''}{c.facts.media.length ? ` · ${c.facts.media.length} screen-size rules` : ''}</p>)}
              {s.usedCssClasses !== undefined && <p><span className="text-slate-500">{tr("Classes:")}</span> {s.usedCssClasses}{" " + tr("on this screen styled;") + " "}{count(s.unusedCssClasses ?? 0, 'styled class', 'styled classes')}{" " + tr("not used here")}</p>}
              {s.requests.total > 0 && <p><span className="text-slate-500">{tr("Loads:")}</span> {count(s.requests.total, 'request')} ({Object.entries(s.requests.byType).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ')}{tr(") from") + " "}{count(s.requests.hosts.length, 'host')}</p>}
              {calls.length > 0 && <p><span className="text-slate-500">{tr("Back-end calls:")}</span> <span className="font-mono text-[11px]">{calls.slice(0, 10).join(' · ')}{calls.length > 10 ? ` · and ${calls.length - 10} more` : ''}</span></p>}
              {s.steps.length > 0 && <p><span className="text-slate-500">{tr("Steps here:")}</span> {s.steps.length} ({s.steps.slice(0, 12).join(', ')}{s.steps.length > 12 ? ', …' : ''})</p>}
            </div>
          </div>); })}</div>}

        {tab === 'steps' && (r.timeline.length ? <ol className="space-y-2">{r.timeline.map((x) => { const calls = uniq(x.requests.filter((q) => requestType(q) === 'api').map(route)); const pic = x.shot?.file ? built.previews[x.shot.file] : undefined; return (
          <li key={x.step.n} className="rounded border border-slate-800 p-2">
            <p className="text-slate-100">{x.step.n}. {stepText(x.step, currentLanguage())}</p>
            <p className="text-[11px] text-slate-500">{x.screen ?? 'screen unknown'} · {x.step.source}</p>
            {x.requests.length > 0 && <p>{tr("Set off") + " "}{count(x.requests.length, 'request')}{calls.length ? ':' : ''} <span className="font-mono text-[11px] text-amber-200">{calls.slice(0, 8).join(' · ')}</span> <span className="text-[11px] text-slate-500">({note(x.basis)})</span></p>}
            {pic && <img src={pic} alt={`Screenshot after step ${x.step.n}`} className="mt-1 h-32 rounded border border-slate-700" />}
          </li>); })}</ol> : <p className="text-slate-500">{tr("No recorded steps were given.")}</p>)}

        {tab === 'api' && <table className="w-full text-left"><thead className="text-slate-500"><tr><th className="py-1 font-normal">{tr("Call")}</th><th className="font-normal">{tr("Times")}</th><th className="font-normal">{tr("Screens")}</th><th className="font-normal">{tr("Steps")}</th></tr></thead>
          <tbody>{r.api.slice(0, 300).map((a) => <tr key={a.key} className="border-t border-slate-800"><td className="break-all py-1 font-mono text-[11px]">{a.key}</td><td>{a.count}</td><td>{a.screens.length}</td><td>{a.steps.slice(0, 10).join(', ') || '—'}</td></tr>)}</tbody></table>}

        {tab === 'hosts' && <table className="w-full text-left"><tbody>{r.hosts.slice(0, 200).map((h) => <tr key={h.host} className="border-t border-slate-800"><td className="py-1 font-mono text-[11px]">{h.host}</td><td>{count(h.requests, 'request')}</td><td className={h.firstParty ? 'text-slate-500' : 'text-amber-300'}>{h.firstParty ? tr("the site itself") : tr("external")}</td></tr>)}</tbody></table>}

        {tab === 'text' && <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 text-[11px] text-slate-300">{built.markdown}</pre>}
      </FromInside>}
    </div>
  );
}
