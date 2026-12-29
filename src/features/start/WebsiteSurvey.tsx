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
import { useEffect, useMemo, useRef, useState } from 'react';
import { SURVEY_LEVELS, surveyEstimate, surveyMarkdown, scriptsHidden, surveyUrls, withoutScripts, type Survey, type SurveyLevel } from '../../core/survey';
import { useCleanRoom } from '../../app/CleanRoom';
import { MarkdownView } from '../../components/MarkdownView';

const btn = 'rounded border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-40';
const primary = 'rounded bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40';
const size = (n?: number) => (n === undefined ? '' : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(1)} MB`);

/** The survey: pick a depth, see every kind of page the site has in a table, tick what the full inspection visits. */
export function WebsiteSurvey({ url, busy, onScan }: { url: string; busy: boolean; onScan: (urls: string[]) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [level, setLevel] = useState<SurveyLevel>(2);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [made, setSurvey] = useState<Survey | null>(null), clean = useCleanRoom();
  const survey = made && clean ? withoutScripts(made) : made;
  // Begun in Deep, the steps can name what it reads in the scripts: Clean room shows only the clock.
  const [begunInDeep, setBegunInDeep] = useState(false), unseen = clean && begunInDeep;
  // It was handed over in Clean room, without its back end. Deep has all of it; which pages are ticked stays.
  const readAgain = useRef<string | null>(null);
  useEffect(() => {
    if (clean) { readAgain.current = null; return; }
    if (!api || !made?.folder || !scriptsHidden(made) || readAgain.current === made.folder) return;
    readAgain.current = made.folder;
    void api.surveyLoad(made.folder).then((r) => { if (r.ok) setSurvey((s) => (s && s.folder === made.folder ? { ...r.result, rows: s.rows } : s)); });
  }, [api, clean, made]);
  const [saved, setSaved] = useState<Array<{ folder: string; startUrl: string; level: SurveyLevel; at: string; totalPages: number }>>([]);
  const [showBackend, setShowBackend] = useState(false);
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [running]);
  useEffect(() => { if (!api) return; const off = api.onSurveyProgress(setStage); void api.surveyList().then((r) => { if (r.ok) setSaved(r.result); }); return off; }, [api]);
  const host = useMemo(() => { try { return new URL(/^https?:/.test(url) ? url : `https://${url}`).hostname; } catch { return url; } }, [url]);
  const mine = saved.filter((s) => { try { return new URL(s.startUrl).hostname === host; } catch { return false; } });
  if (!api) return null;

  async function run() {
    setRunning(true); setError(null); setStage(null); setStartedAt(Date.now()); setBegunInDeep(!clean);
    const r = await api!.surveyRun(url, level);
    setRunning(false);
    if (!r.ok) { setError(r.error); return; }
    setSurvey(r.result);
    const l = await api!.surveyList(); if (l.ok) setSaved(l.result);
  }
  async function reopen(folder: string) { const r = await api!.surveyLoad(folder); if (r.ok) { setSurvey(r.result); setLevel(r.result.level); } else setError(r.error); }
  const tick = (i: number) => setSurvey((s) => (s ? { ...s, rows: s.rows.map((r, k) => (k === i ? { ...r, recommended: !r.recommended } : r)) } : s));
  const est = survey ? surveyEstimate(survey.rows) : null;
  const langs = survey ? Object.entries(survey.languages).filter(([k]) => k !== 'main') : [];
  const L = survey?.level ?? level;

  return (
    <div className="mb-5 rounded border border-cyan-900/60 bg-slate-950/60 p-4">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Site Survey")}</h3>
      <p className="mt-1 max-w-3xl text-xs text-slate-400">{tr("File Lens: the most in-depth knowledge base available at this time. The survey finds every page the site has (its own page list and links), groups pages that share a design, and shows it all in one table, so you choose what the full inspection visits instead of guessing a page limit. Nothing is pressed or sent.")}</p>
      <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label={tr("Survey level")}>
        {SURVEY_LEVELS.map((l) => (
          <button key={l.level} role="tab" aria-selected={level === l.level} disabled={running} onClick={() => setLevel(l.level)}
            className={`rounded-t border-b-2 px-3 py-1.5 text-xs ${level === l.level ? 'border-cyan-400 bg-slate-800 text-cyan-200' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
            {l.level}. {l.name}
          </button>))}
      </div>
      <p className="mt-2 text-xs text-slate-300">{SURVEY_LEVELS[level - 1].about} <span className="text-slate-500">({SURVEY_LEVELS[level - 1].minutes})</span></p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className={primary} disabled={running || busy} onClick={run}>{running ? tr("Surveying…") : `Run level ${level} survey`}</button>
        {mine.length > 0 && (
          <select className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-slate-200" value="" onChange={(e) => e.target.value && void reopen(e.target.value)}>
            <option value="">{tr("Open a saved survey of") + " "}{host}…</option>
            {mine.map((s) => <option key={s.folder} value={s.folder}>{tr("Level") + " "}{s.level} · {new Date(s.at).toLocaleString()} · {s.totalPages}{" " + tr("pages")}</option>)}
          </select>)}
        {survey?.folder && <button className={btn} onClick={() => window.electron?.builderOpenFolder(survey.folder!)}>{tr("Open survey folder")}</button>}
        {survey && <button className={btn} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([surveyMarkdown(survey)], { type: 'text/markdown' })); a.download = 'SURVEY.md'; a.click(); URL.revokeObjectURL(a.href); }}>{tr("Download SURVEY.md")}</button>}
      </div>
      {running && (
        <div className="mt-2 text-[11px]">
          <span className="flex items-center gap-2 text-cyan-300"><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-cyan-400" />
            <span className="font-mono text-slate-200">{Math.floor((now - startedAt) / 60000)}:{String(Math.floor((now - startedAt) / 1000) % 60).padStart(2, '0')}</span>
            <span className="truncate">{unseen ? tr("Surveying…") : stage?.stage ?? 'Starting'}</span>{!unseen && stage && stage.total > 1 && <span className="text-slate-500">{stage.done}{" " + tr("of") + " "}{stage.total}</span>}</span>
          {!unseen && stage && stage.total > 1 && <div className="mt-1 h-1 rounded bg-slate-800"><div className="h-1 rounded bg-cyan-500" style={{ width: `${Math.min(100, (stage.done / stage.total) * 100)}%` }} /></div>}
        </div>)}
      {error && <p className="mt-2 rounded bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</p>}

      {survey && est && (
        <div className="mt-4">
          <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={tr("Pages found")} value={survey.totalPages.toLocaleString()} note={survey.sitemaps.length ? `from ${survey.sitemaps.length} sitemap file(s) and links` : 'from links (no sitemap)'} />
            <Stat label={tr("Kinds of page")} value={String(survey.rows.length)} note={`${survey.rows.filter((r) => r.kind === 'group').length} groups sharing a design, ${survey.rows.filter((r) => r.kind === 'one-off').length} one-off pages`} />
            <Stat label={tr("Languages")} value={String(langs.length + 1)} note={langs.length ? `translations: ${langs.map(([k, n]) => `${k} ${n}`).join(', ')}` : 'one language'} />
            <Stat label={tr("Full inspection of ticked rows")} value={`${est.visits} visits`} note={`about ${est.minutes >= 60 ? `${Math.floor(est.minutes / 60)} h ${est.minutes % 60} min` : `${est.minutes} min`}${est.bytes ? `, about ${size(est.bytes)} of disk` : ''}. ${tr("A page with many buttons takes longer: up to 10 minutes for pressing them.")}`} />
          </div>
          {survey.backend && (
            <div className="mt-2 rounded border border-slate-700 p-2 text-xs text-slate-300">
              <span className="font-semibold text-slate-100">{tr("Back end:") + " "}</span>
              {survey.backend.apiCalls}{" " + tr("kinds of API call in") + " "}{survey.backend.apiGroups}{" "}{survey.clean ? `${tr("groups · AI:").split(/[·・]/)[0].trim()} · ${tr("Inside")}: ${tr("not looked at (Clean room)")}` : <>{tr("groups · AI:") + " "}{survey.backend.aiProviders.slice(0, 8).join(', ') || 'none seen'} ({survey.backend.aiModels}{" " + tr("models) · payments:") + " "}{survey.backend.payments.join(', ') || 'none seen'}{survey.backend.prices.length ? ` · prices: ${survey.backend.prices.slice(0, 3).join('; ')}` : ''}{survey.backend.packs.length ? ` · packs: ${survey.backend.packs.join('; ')}` : ''}{" " + tr("· built with:") + " "}{survey.backend.builtWith.join(', ') || '—'}</>}
              <button className="ml-2 text-cyan-300 underline" onClick={() => setShowBackend((v) => !v)}>{showBackend ? tr("Hide the full back end") : tr("Show the full back end")}</button>
              {showBackend && <MarkdownView markdown={survey.backend.markdown} className="mt-2 max-w-5xl" />}
            </div>)}
          <div className="mt-3 max-h-[32rem] overflow-auto rounded border border-slate-700">
            <table className="w-full text-left text-[11px] text-slate-300">
              <thead className="sticky top-0 bg-slate-900 text-slate-400"><tr>
                <th className="px-2 py-1">{tr("Visit")}</th><th className="px-2 py-1">{tr("Section")}</th><th className="px-2 py-1 text-right">{tr("Pages")}</th><th className="px-2 py-1">{tr("Kind")}</th><th className="px-2 py-1">{tr("Sign-in")}</th><th className="px-2 py-1 text-right">{tr("Languages")}</th>
                {L >= 2 && <><th className="px-2 py-1">{tr("Title")}</th><th className="px-2 py-1">{tr("Companies")}</th><th className="px-2 py-1 text-right">{tr("Size")}</th></>}
                {L >= 3 && <th className="px-2 py-1 text-right">{tr("API calls")}</th>}
                {L >= 4 && <><th className="px-2 py-1">{tr("One design?")}</th><th className="px-2 py-1 text-right">{tr("Controls")}</th></>}
                <th className="px-2 py-1">{tr("Will visit")}</th></tr></thead>
              <tbody>{survey.rows.map((r, i) => (
                <tr key={r.section} className="border-t border-slate-800 align-top">
                  <td className="px-2 py-1"><input type="checkbox" aria-label={`Visit ${r.section}`} checked={r.recommended} onChange={() => tick(i)} /></td>
                  <td className="px-2 py-1 font-mono text-slate-100">{r.section}</td>
                  <td className="px-2 py-1 text-right">{r.pages.toLocaleString()}</td>
                  <td className="px-2 py-1">{r.kind}{r.translationsOnly ? tr(", translations only") : ''}</td>
                  <td className="px-2 py-1">{r.signIn ? tr("probably") : ''}</td>
                  <td className="px-2 py-1 text-right" title={r.languages.join(', ')}>{r.languages.length || ''}</td>
                  {L >= 2 && <><td className="max-w-48 truncate px-2 py-1" title={r.title}>{r.error ? <span className="text-red-300">{r.error}</span> : r.title}</td><td className="max-w-56 px-2 py-1">{r.companies?.join(', ')}</td><td className="px-2 py-1 text-right">{size(r.bytes)}</td></>}
                  {L >= 3 && <td className="px-2 py-1 text-right">{r.apiCalls ?? ''}</td>}
                  {L >= 4 && <><td className="px-2 py-1">{r.sameDesign === undefined ? '' : r.sameDesign ? tr("yes") : <span className="text-amber-300">{tr("no: visits more")}</span>}</td><td className="px-2 py-1 text-right">{r.controls ?? ''}</td></>}
                  <td className="px-2 py-1 font-mono text-slate-400">{r.examples.map((e) => { try { return new URL(e).pathname; } catch { return e; } }).join(', ')}</td>
                </tr>))}</tbody>
            </table>
          </div>
          {survey.notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-[11px] text-slate-400">{survey.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <div className="mt-3 flex items-center gap-2">
            <button className={primary} disabled={busy || !est.visits} onClick={() => onScan(surveyUrls(survey.rows))}>{tr("Scan these (")}{est.visits}{" " + tr("pages)")}</button>
            <span className="text-[11px] text-slate-500">{tr("The full inspection visits the ticked rows: screenshots, every control pressed on each page (10 minutes a page at most), network, scripts and the back-end map.")}</span>
          </div>
        </div>)}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="rounded border border-slate-700 bg-slate-900 p-2"><div className="text-slate-400">{label}</div><div className="text-lg font-semibold text-slate-100">{value}</div><div className="text-[11px] text-slate-500">{note}</div></div>;
}
