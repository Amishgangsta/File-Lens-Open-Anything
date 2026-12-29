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
import { address, captureResult, fill, scanLabel, webLayout, type Activity } from '../../workshop/inspection';
import { useHolo } from '../../workshop/holo';
import type { HoloData } from '../../workshop/model';
import { tr } from '../../locales/ui';
import { useEffect, useMemo, useState } from 'react';
import { PlateTabs } from '../../app/Workbench';
import { listenerSummary, NOT_RECORDED, wasRecorded } from '../../core/webRuntime';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { websiteEvidence } from './websiteEvidence';
import { analyzeWebsite, askedByTheSite, gaps, madeInCleanRoom, missedOn, summariseHosts, type MissedStep, type ScanStep, type WebsiteCapture, type WebsiteFinding } from '../../core/website';
import { FromInside, useCleanRoom } from '../../app/CleanRoom';
import { briefToMarkdown, buildWebsiteBrief } from '../../core/brief';
import { BuildAppSection } from '../apk-lens/components/BuildAppSection';
import { MarkdownView } from '../../components/MarkdownView';
import { WebsiteComparePanel } from './WebsiteComparePanel';
import { ExplainThis } from './ExplainThis';
import { WebsiteStandinPanel } from './WebsiteStandinPanel';
import { WebsiteLedgerPanel } from './WebsiteLedgerPanel';
import { WebsiteSurvey } from './WebsiteSurvey';

const btn = 'rounded border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-40';
const primary = 'rounded bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40';
const sev: Record<WebsiteFinding['severity'], string> = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' };

/** The scan's own step names, in the person's language. */
function stepName(stage: string): string {
  if (stage.startsWith('Pressing: ')) return `${tr("Pressing:")} ${stage.slice(10)}`;
  switch (stage) {
    case 'Checking the address the scan uses': return tr("Checking the address the scan uses");
    case 'Loading': return tr("Loading the page");
    case 'Reading the page': return tr("Reading the page");
    case 'Watching what moves (phone size)': return tr("Watching what moves (phone size)");
    case 'Picture: desktop': return tr("Picture: desktop");
    case 'Picture: tablet': return tr("Picture: tablet");
    case 'Picture: phone': return tr("Picture: phone");
    case 'Page done': return tr("Page done");
    case 'Page failed': return tr("Page failed");
    case 'Checking source maps': return tr("Checking source maps");
    case 'Reading fonts': return tr("Reading fonts");
    case 'Saving the network answers': return tr("Saving the network answers");
    case 'Mapping the back end': return tr("Mapping the back end");
    default: return stage;
  }
}

const WHILE_IT_RAN: ScanStep[] = ['while it ran', 'scripts used', 'styles used'];
/** The names of the steps that can go wrong on their own. */
function missedName(step: ScanStep): string {
  switch (step) {
    case 'consent boxes': return tr("Moving cookie boxes out of the way");
    case 'movement': return tr("How things move");
    case 'moving rows': return tr("Rows that move by themselves");
    case 'standstill': return tr("Bringing movement to a stop");
    case 'sections': return tr("The picture in sections");
    case 'layout': return tr("Measuring the layout");
    case 'text lines': return tr("Measuring the lines of text");
    case 'plain picture': return tr("Picture without images");
    case 'tablet picture': return tr("Picture: tablet");
    case 'while it ran': return tr("What the page did while it ran");
    case 'scripts used': return tr("How much of the scripts was used");
    case 'styles used': return tr("How much of the style sheets was used");
    case 'fonts': return tr("Reading fonts");
    case 'controls': return tr("Pressing the controls");
    case 'scripts': return tr("Reading the scripts");
    case 'source maps': return tr("Checking source maps");
    case 'cookies': return tr("Reading the cookies");
    case 'network file': return tr("Saving the network answers");
    case 'summary': return tr("How it is put together");
    case 'back end': return tr("Mapping the back end");
  }
}
/** Steps of a scan without a result, each with its reason as the program or the browser gave it. */
function Missed({ title, list }: { title: string; list: MissedStep[] }) {
  if (!list.length) return null;
  return <div className="mt-2 text-xs text-amber-300"><p>{title}</p><ul className="ml-4 list-disc">{list.map((m, i) => <li key={i} className="break-words">{missedName(m.step)}{m.view ? ` (${m.view === 'phone' ? tr("Phone") : tr("Desktop")})` : ''}: <span className="text-slate-400">{m.why}</span></li>)}</ul></div>;
}

export function WebsiteInspection({ target, onEvidence, onAddEvidence }: { target: TargetRef; onEvidence: (e: Evidence[], outside: boolean) => void; onAddEvidence?: (e: Evidence[], outside: boolean) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [maxPages, setMaxPages] = useState(8);
  const [maxDepth, setMaxDepth] = useState(2);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  // Live view: the page as the hidden browser draws it, the step it is on, and every page with a tick.
  const [frame, setFrame] = useState<{ page: string; view: 'desktop' | 'tablet' | 'phone'; data: string } | null>(null);
  const [stage, setStage] = useState<{ stage: string; page?: string; done: number; total: number } | null>(null);
  const [visited, setVisited] = useState<Array<{ url: string; state: 'doing' | 'done' | 'failed' }>>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [running]);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null); // why the last scan gave no result
  // Engine: the built-in Chrome, or the Firefox installed on the computer (File Lens's own profile, with the person's VPN add-on).
  const [engine, setEngine] = useState<'chrome' | 'firefox'>('chrome');
  const [ff, setFf] = useState<{ installed: boolean; open: boolean; mine?: boolean } | null>(null);
  const [addr, setAddr] = useState<{ firefox: string; direct?: string } | null>(null);
  const [ffBusy, setFfBusy] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  // Skip pages earlier scans of this site already did, and start from the ones they found but did not reach.
  const [skipScanned, setSkipScanned] = useState(true);
  const [history, setHistory] = useState<{ scans: number; done: number; next: number } | null>(null);
  const ffCall = async <T,>(label: string, f: () => Promise<{ ok: true; result: T } | { ok: false; error: string }>): Promise<T | undefined> => {
    setFfBusy(label); setError(null);
    try { const r = await f(); if (!r.ok) { setError(r.error); return undefined; } return r.result; } finally {
      setFfBusy(null); const st = await window.electron?.firefoxStatus(); if (st?.ok) { setFf(st.result); if (!st.result.open) setAddr(null); }
    }
  };
  useEffect(() => { if (engine === 'firefox') void window.electron?.firefoxStatus().then((r) => r.ok && setFf(r.result)); }, [engine]);
  const [capture, setCapture] = useState<WebsiteCapture | null>(null);
  // A capture made in Deep holds what was read inside the site; Clean room takes it out of sight.
  const clean = useCleanRoom(), fromClean = !capture || madeInCleanRoom(capture), shown = !clean || fromClean;
  // So does a scan that was begun in Deep: the main process keeps its steps and its result back (electron/readMode.ts) until Deep is on again.
  const [begunInDeep, setBegunInDeep] = useState(false); const [waiting, setWaiting] = useState(false); const [missed, setMissed] = useState(false);
  const unseen = clean && (running ? begunInDeep : waiting);
  if (unseen && (frame || stage || visited.length)) { setFrame(null); setStage(null); setVisited([]); setMissed(true); }
  const opening = missed ? tr("Inspecting…") : tr("Opening the site…");
  const addEvidence = onAddEvidence && ((e: Evidence[]) => onAddEvidence(e, clean && fromClean));
  useEffect(() => { void window.electron?.websiteHistory(target.path ?? target.name).then((r) => setHistory(r.ok ? r.result : null)); }, [target.path, target.name, running, clean]);
  const [tab, setTab] = useState<'assembly' | 'backend' | 'findings' | 'pages' | 'network' | 'scripts' | 'behaviour' | 'cookies' | 'compare' | 'offline' | 'ledger' | 'build'>('assembly');
  const findings = useMemo(() => (capture ? analyzeWebsite(capture) : []), [capture]);
  const hosts = useMemo(() => (capture ? summariseHosts(capture) : []), [capture]);
  const own = capture ? askedByTheSite(capture.requests).length : 0, partial = capture ? gaps(capture).length : 0;
  // While another scan runs, the last result (and a build form being filled in) waits out of sight. The 3D look gets only what the panel may show.
  const result = running || unseen || !shown ? null : capture;
  // 3D: the pages that were visited and the links between them.
  const graph = useMemo<HoloData | null>(() => {
    if (!result?.pages.length) return null;
    const pages = result.pages.slice(0, 16); const known = new Map(pages.map((p) => [p.url.split('#')[0], p.url]));
    const label = (u: string) => { try { const x = new URL(u); return x.pathname === '/' ? x.host : decodeURI(x.pathname); } catch { return u; } };
    const nodes = pages.map((p, i) => ({ id: p.url, label: label(p.url).slice(-30), level: p.depth, state: i === 0 ? 'focus' as const : undefined }));
    const links = pages.flatMap((p) => [...new Set(p.links.map((l) => known.get(l.href.split('#')[0])))].filter((u): u is string => !!u && u !== p.url && (pages.find((q) => q.url === u)!.depth > p.depth)).map((u): [string, string] => [p.url, u]));
    return { kind: 'graph', nodes, links };
  }, [result]);
  const files = useMemo(() => webLayout(result, result ? result.pages.map(p => p.url)
    : running && visited.length ? visited.map(p => p.url) : [target.path ?? target.name]), [result, running, visited, target.path, target.name]);
  const activity = useMemo<Activity | undefined>(() => {
    if (unseen) return undefined;
    if (running) {
      return { state: 'working', path: stage?.page ? address(stage.page) : undefined, frame: frame ?? undefined,
        label: stage ? scanLabel(stepName(stage.stage), stage) : opening };
    }
    if (stopped) return { state: 'failed', label: tr("Website inspection stopped"), reason: stopped, capture: result ?? undefined };
    if (!result) return undefined;
    return { ...captureResult(result),
      details: result.network ? { [`file:${result.network.file}`]: fill(tr("This capture recorded {n} requests and saved {k} answers."), { n: result.network.entries, k: result.network.bodies }) } : undefined };
  }, [result, running, unseen, opening, stage, stopped, frame]);
  useHolo('case-inspect', tab === 'pages' && graph ? graph : files, undefined, undefined, activity);
  const brief = useMemo(() => (capture ? buildWebsiteBrief(capture) : null), [capture]);
  const briefMd = useMemo(() => (brief ? briefToMarkdown(brief) : ''), [brief]);

  useEffect(() => {
    if (!api) return;
    const offF = api.onWebsiteFrame((f) => setFrame(f));
    const offP = api.onWebsiteProgress((p) => {
      // "Done" also comes when no page could be opened. How a scan ended is only said by its result.
      if (p.stage === 'Done') return;
      setProgress(`${p.stage}${p.page ? `: ${p.page}` : ''} (${p.done} of ${p.total} pages)`); setStage(p);
      if (p.page) setVisited((v) => {
        const state = p.stage === 'Page done' ? 'done' as const : p.stage === 'Page failed' ? 'failed' as const : 'doing' as const;
        const i = v.findIndex((x) => x.url === p.page || (x.state === 'doing' && p.stage !== 'Loading'));
        if (i < 0) return [...v, { url: p.page!, state }];
        const n = [...v]; n[i] = { url: p.page!, state }; return n;
      });
    });
    return () => { offF(); offP(); };
  }, [api]);

  function ended(r: Awaited<ReturnType<NonNullable<typeof api>['websiteCapture']>>) {
    if (!r.ok) { setError(r.error); setStopped(r.error); return; }
    setCapture(r.result);
    if (!capture || tab !== 'build') setTab(r.result.assembly ? 'assembly' : 'findings'); // a build form being filled in stays open
    onEvidence(websiteEvidence(target, r.result, analyzeWebsite(r.result)), madeInCleanRoom(r.result));
  }
  // Deep is on again: what the scan found meanwhile.
  useEffect(() => { if (api && waiting && !clean) void api.websiteHeld().then((r) => { setWaiting(false); ended(r); }); }, [api, waiting, clean]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!api) return null;

  async function run(urls?: string[]) {
    setRunning(true); setError(null); setStopped(null); setFrame(null); setStage(null); setVisited([]); setStartedAt(Date.now());
    setBegunInDeep(!clean); setWaiting(false); setMissed(false);
    if (engine === 'firefox' && !addr) { setError('Firefox: click "Use my Firefox", then "Check VPN address" before scanning.'); setRunning(false); return; }
    const r = await api!.websiteCapture(target.path ?? target.name, maxPages, maxDepth, urls, engine, engine === 'firefox' && signedIn, skipScanned && !!history?.scans);
    setRunning(false); setProgress(null);
    if (!r.ok && r.later) setWaiting(true); else ended(r);
  }

  return (
    <Card className="p-5">
      <WebsiteSurvey url={target.path ?? target.name} busy={running} onScan={(urls) => void run(urls)} />
      <h3 className="text-sm font-semibold text-slate-100">{tr("Full website inspection")}</h3>
      <p className="mt-1 max-w-3xl text-xs text-slate-400">{tr("Opens the site in a hidden, sandboxed browser with its own temporary cookies, visits pages on the same address, takes desktop, tablet and phone screenshots, records every network request, reads the scripts and cookies, and lists findings. It only reads public pages; it does not sign in or submit forms.")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-300">
        <span>{tr("Browser:")}</span>
        {(['chrome', 'firefox'] as const).map((k) => <button key={k} disabled={running} onClick={() => setEngine(k)} className={engine === k ? 'rounded bg-cyan-700 px-3 py-1 font-semibold text-white' : btn}>{k === 'chrome' ? tr("Chrome (built in)") : tr("Firefox (your VPN)")}</button>)}
      </div>
      {engine === 'firefox' && (
        <div className="mt-2 max-w-3xl space-y-2 rounded border border-slate-700 bg-slate-950 p-3 text-xs text-slate-300">
          {ff && !ff.installed ? <p className="text-amber-300">{tr("Firefox is not installed on this computer.")}</p> : <>
            <p>{tr("Firefox scans use your own Firefox, with your VPN and your sign-ins. File Lens opens its own tabs there and closes only those; your Firefox stays open. Every page and file is fetched through Firefox, so it all goes through your VPN.")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button className={btn} disabled={!!ffBusy || running || ff?.open} onClick={() => void ffCall('Connecting…', () => window.electron!.firefoxMine())}>{tr("1. Use my Firefox")}</button>
              <button className={btn} disabled={!!ffBusy || running || !ff?.open} onClick={() => void ffCall('Checking…', () => window.electron!.firefoxAddress()).then((a) => { if (a) setAddr(a); })}>{tr("2. Check VPN address")}</button>
              {ff?.open && <button className={btn} disabled={!!ffBusy || running} onClick={() => void ffCall('Letting go…', () => window.electron!.firefoxClose())}>{ff.mine ? tr("Let go of my Firefox") : tr("Close Firefox")}</button>}
              {ffBusy && <span className="text-cyan-300">{ffBusy}</span>}
            </div>
            <details className="text-slate-500"><summary className="cursor-pointer">{tr("No Firefox open for File Lens? Use a separate one instead")}</summary>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button className={btn} disabled={!!ffBusy || running || ff?.open} onClick={() => void ffCall('Opening set-up…', () => window.electron!.firefoxSetup())}>{tr("Add VPN to a separate Firefox profile")}</button>
                <button className={btn} disabled={!!ffBusy || running || ff?.open} onClick={() => void ffCall('Opening Firefox…', () => window.electron!.firefoxOpen())}>{tr("Open the separate Firefox")}</button>
              </div></details>
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={signedIn} disabled={running} onChange={(e) => setSignedIn(e.target.checked)} />
              <span>{tr("Scan signed in: the scan uses your Firefox sign-ins and sees what you see. It presses nothing there. Your sign-in codes (cookies, tokens) are blanked in the saved files.")}</span></label>
            {addr && (addr.direct && addr.direct === addr.firefox
              ? <p className="rounded bg-red-950/40 px-2 py-1 text-red-300">Firefox is using this computer&apos;s own address ({addr.firefox}{tr("): the VPN looks OFF. Switch it on and check again.")}</p>
              : <p className="rounded bg-emerald-950/40 px-2 py-1 text-emerald-300">{tr("Firefox scans will use address") + " "}{addr.firefox}{addr.direct ? ` (this computer without the VPN: ${addr.direct})` : ''}{tr(". Ready to scan.")}</p>)}
          </>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-3 text-xs text-slate-300">
        <label>{tr("Pages")}<input type="number" min={1} value={maxPages} disabled={running} onChange={(e) => setMaxPages(Number(e.target.value))} className="ml-2 w-16 rounded border border-slate-600 bg-slate-900 px-2 py-1" /></label>
        <label>{tr("Link depth")}<input type="number" min={0} value={maxDepth} disabled={running} onChange={(e) => setMaxDepth(Number(e.target.value))} className="ml-2 w-14 rounded border border-slate-600 bg-slate-900 px-2 py-1" /></label>
        <span className="text-slate-500">{tr("about") + " "}{maxPages < 60 ? `${maxPages} min` : `${Math.round(maxPages / 6) / 10} hours`}{" " + tr("(roughly a minute a page)")}</span>
        {!!history?.scans && <label className="flex items-center gap-1"><input type="checkbox" checked={skipScanned} disabled={running} onChange={(e) => setSkipScanned(e.target.checked)} />{tr("Skip pages already scanned") + " "}<span className="text-slate-500">({history.done}{" " + tr("done in") + " "}{history.scans}{" " + tr("scan")}{history.scans === 1 ? '' : 's'}, {history.next}{" " + tr("found but not yet scanned)")}</span></label>}
        <button className={primary} onClick={() => void run()} disabled={running || (engine === 'firefox' && !addr)}>{running ? tr("Inspecting…") : capture && shown ? tr("Inspect again") : tr("Run full inspection")}</button>
        {capture && shown && <button className={btn} onClick={() => window.electron?.builderOpenFolder(capture.folder)}>{tr("Open capture folder")}</button>}
      </div>
      {unseen && <p className="mt-3 text-sm text-slate-400">{tr("This scan was begun in Deep. What it finds is shown when Deep is on again.")}</p>}
      {running && !unseen && (
        <div className="mt-3 grid gap-3 rounded border border-slate-700 bg-slate-950 p-3 md:grid-cols-[minmax(0,1fr)_18rem]">
          <div>
            <div className="flex flex-wrap items-center gap-x-3 text-[11px]">
              <span className="flex items-center gap-1 font-semibold text-cyan-300"><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-cyan-400" />{tr("Inspecting live")}</span>
              {startedAt && <span className="font-mono text-slate-200">{Math.floor((now - startedAt) / 60000)}:{String(Math.floor((now - startedAt) / 1000) % 60).padStart(2, '0')}</span>}
              {stage && <span className="text-slate-300">{stepName(stage.stage)}</span>}
              {stage && <span className="text-slate-500">{stage.done}{" " + tr("of") + " "}{stage.total}{" " + tr("pages")}</span>}
            </div>
            {stage && stage.total > 0 && <div className="mt-1 h-1 rounded bg-slate-800"><div className="h-1 rounded bg-cyan-500 transition-all" style={{ width: `${Math.min(100, (stage.done / stage.total) * 100)}%` }} /></div>}
            <div className="mt-2 flex min-h-48 items-start justify-center overflow-hidden rounded bg-black">
              {frame ? <img src={frame.data} alt={`What the browser shows now: ${frame.page}`} className={frame.view === 'desktop' ? 'w-full' : 'max-h-[28rem]'} /> : <p className="p-6 text-xs text-slate-500">{opening}</p>}
            </div>
            {frame && <p className="mt-1 truncate font-mono text-[10px] text-slate-500">{frame.view === 'phone' ? tr("Phone size ·") : frame.view === 'tablet' ? `${tr("Tablet")} ·` : tr("Desktop ·")}{" "}{frame.page}</p>}
          </div>
          <ol className="max-h-[30rem] space-y-1 overflow-auto text-[11px]">
            {visited.map((v, i) => <li key={v.url + i} className={v.state === 'done' ? 'text-emerald-300' : v.state === 'failed' ? 'text-red-300' : 'text-cyan-200'}>
              {v.state === 'done' ? '✓' : v.state === 'failed' ? '✕' : '▸'} <span className="break-all">{v.url.replace(/^https?:\/\//, '')}</span>
              {v.state === 'doing' && stage && <span className="block pl-3 text-slate-400">{stepName(stage.stage)}</span>}</li>)}
            {stage && !stage.page && <li className="text-cyan-200">▸ {stepName(stage.stage)}</li>}
          </ol>
        </div>
      )}
      {progress && !running && !unseen && <p className="mt-2 text-xs text-slate-400">{progress}</p>}
      {error && <p className="mt-2 rounded bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</p>}

      {capture && (
        <div className="mt-4" hidden={running}><FromInside outside={fromClean}>
          <p className="text-xs text-slate-400">
            {capture.skippedScanned ? `${capture.skippedScanned} pages skipped (already scanned) · ` : ''}{capture.engine === 'firefox' ? `Firefox${capture.signedIn ? ', signed in' : ''}${capture.publicIp ? ` (address ${capture.publicIp})` : ''} · ` : ''}{capture.pages.length}{" " + tr("page")}{capture.pages.length === 1 ? '' : 's'} · {own}{" " + tr("browser requests to") + " "}{hosts.length} {hosts.length === 1 ? tr("host") : tr("hosts")} ·{' '}
            {fromClean ? `${tr("Inside")}: ${tr("not looked at (Clean room)")} · ` : `${capture.scripts.length} ${tr("scripts ·")} `}{capture.cookies.length}{" " + tr("cookies")}{capture.notVisited.length ? ` · ${capture.notVisited.length} more pages found but not visited (page limit)` : ''}{partial > 0 && <span className="text-amber-300"> · {fill(tr("partial results: {n}"), { n: partial })}</span>}
          </p>
          {own < capture.requests.length && <p className="text-xs text-slate-400">{fill(tr("{n} more requests inside frames of other sites (adverts, players) are listed in capture.json and not counted here."), { n: capture.requests.length - own })}</p>}
          <p className="text-xs text-slate-400">{tr("Not counted here: what service workers and shared workers of the site ask for by themselves, and part of what a page sends while it is left.")}</p>
          {capture.network && <p className="text-xs text-slate-400">{tr("HAR ·") + " "}{capture.network.entries} {capture.network.entries === 1 ? tr("entry") : tr("entries")} · {capture.network.bodies}{" " + tr("saved response bodies")}{!!capture.network.additionalEntries && <> · {capture.network.additionalEntries}{" " + tr("extra") + " "}{capture.network.additionalEntries === 1 ? 'entry' : 'entries'}{" " + tr("for resources the browser missed")}</>}
            {!!capture.network.refetched && <> · {capture.network.refetched}{" " + tr("response bodies retrieved on retry")}</>}
            {!!capture.network.notSaved && <> · {capture.network.notSaved}{" " + tr("bodies unavailable")}</>}
            {!capture.network.additionalEntries && capture.network.entries !== capture.requests.length && <>{" " + tr("· The HAR lists saved HTTP transactions, including any extra downloads. The browser count tracks requests during inspection.")}</>}
          </p>}
          <Missed title={tr("Not measured in the scan as a whole. That does not mean there is nothing.")} list={capture.missed ?? []} />
          <PlateTabs plate="case-inspect" active={tab} select={setTab} items={([...(capture.assembly ? ['assembly'] as const : []), ...(capture.backend ? ['backend'] as const : []), ...(['findings', 'pages', 'network'] as const), ...(fromClean ? [] : ['scripts'] as const), ...(capture.pages.some((p) => p.runtime || p.missed?.some((m) => WHILE_IT_RAN.includes(m.step))) ? ['behaviour'] as const : []), ...(['cookies', 'compare', 'offline', 'ledger', 'build'] as const)]).map((t) => ({ id: t, label: t === 'backend' ? 'Back end' : t === 'compare' ? 'Compare' : t === 'offline' ? 'Run offline' : t === 'ledger' ? 'Rebuild checklist' : t === 'behaviour' ? 'While it ran' : t === 'assembly' ? 'How it\'s put together' : t === 'findings' ? `Findings (${findings.length})` : t === 'pages' ? `Pages (${capture.pages.length})` : t === 'network' ? `Network (${hosts.length} hosts)` : t === 'scripts' ? `Scripts (${capture.scripts.length})` : t === 'cookies' ? `Cookies (${capture.cookies.length})` : 'Build Brief' }))} />

          {tab === 'backend' && capture.backend && (
            <div className="mt-3">
              <div className="flex gap-2">
                <button className={btn} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([capture.backend!], { type: 'text/markdown' })); a.download = 'BACKEND.md'; a.click(); URL.revokeObjectURL(a.href); }}>{tr("Download BACKEND.md")}</button>
              </div>
              <p className="mt-2 text-xs text-slate-400">{tr("Its servers, every API call and what it answered, the outside companies it uses, the AI providers and models named in its scripts (routes and costs), and its prices. The build brief includes this so the copy gets a working local back end too.")}</p>
              <MarkdownView markdown={capture.backend} className="mt-2 max-w-5xl" />
            </div>
          )}
          {tab === 'assembly' && capture.assembly && (
            <div className="mt-3">
              <div className="flex gap-2">
                <button className={btn} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([capture.assembly!], { type: 'text/markdown' })); a.download = 'ASSEMBLY.md'; a.click(); URL.revokeObjectURL(a.href); }}>{tr("Download ASSEMBLY.md")}</button>
              </div>
              <MarkdownView markdown={capture.assembly} className="mt-2 max-w-4xl" />
            </div>
          )}

          {tab === 'findings' && (
            <ul className="mt-3 space-y-2">
              {findings.length === 0 && <li className="text-xs text-slate-400">{tr("No findings.")}</li>}
              {findings.map((f) => (
                <li key={f.id} className="rounded border border-slate-700/60 p-3 text-xs">
                  <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev[f.severity]}`}>{f.severity}</span><span className="font-semibold text-slate-100">{f.title}</span></div>
                  <p className="mt-1 text-slate-400">{f.detail}</p>
                  {f.locations.length > 0 && <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-slate-500">{f.locations.slice(0, 12).map((l, i) => <li key={i} className="break-all">{l}</li>)}</ul>}
                </li>
              ))}
            </ul>
          )}

          {tab === 'pages' && (
            <div className="mt-3 space-y-4">
              {capture.pages.map((p, i) => (
                <div key={i} className="rounded border border-slate-700/60 p-3 text-xs">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div className="min-w-0"><p className="font-semibold text-slate-100">{p.title || '(no title)'}</p><p className="break-all font-mono text-[10px] text-slate-500">{p.status ?? '?'} {p.url}</p></div>
                    {p.error && <span className="text-red-300">{p.error}</span>}
                  </div>
                  {p.description && <p className="mt-1 text-slate-400">{p.description}</p>}
                  <div className="mt-2 flex flex-wrap gap-3">
                    {[...p.screenshots, ...(p.tablet ? [{ view: 'tablet' as const, ...p.tablet }] : [])].sort((a, b) => b.width - a.width).map((s) => (
                      <a key={s.view} href={s.dataUrl} target="_blank" rel="noreferrer" title={s.file} className="block">
                        <img src={s.dataUrl} alt={`${s.view} screenshot`} className={`rounded border border-slate-700 object-cover object-top ${s.view === 'desktop' ? 'h-64 w-[400px]' : s.view === 'tablet' ? 'h-64 w-[178px]' : 'h-64 w-[120px]'}`} />
                        <span className="text-[10px] text-slate-500">{s.view} {s.width}{tr("px")}</span>
                      </a>
                    ))}
                  </div>
                  <Missed title={tr("Not measured on this page. That does not mean there is nothing.")} list={missedOn(p)} />
                  <div className="mt-2 grid gap-2 md:grid-cols-3">
                    <div><p className="font-semibold text-slate-300">{tr("Headings")}</p><ul className="text-slate-400">{p.headings.slice(0, 12).map((h, j) => <li key={j} style={{ paddingLeft: (h.level - 1) * 8 }}>{h.text}</li>)}</ul></div>
                    <div><p className="font-semibold text-slate-300">{tr("Navigation")}</p><ul className="text-slate-400">{p.navLinks.slice(0, 15).map((l, j) => <li key={j} className="truncate">{l.text || l.href}</li>)}</ul></div>
                    <div><p className="font-semibold text-slate-300">{tr("Forms and buttons")}</p>
                      <ul className="text-slate-400">{p.forms.map((f, j) => <li key={j}>{f.method.toUpperCase()} → {f.action} ({f.inputs.map((x) => x.type).join(', ')})</li>)}</ul>
                      <p className="text-slate-500">{p.buttons.slice(0, 12).join(' · ')}</p>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] text-slate-500">{tr("Colours:") + " "}{Object.entries(p.colours).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' · ')}{" " + tr("— Fonts:") + " "}{p.fonts.body}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'network' && (
            <table className="mt-3 w-full text-left text-xs">
              <thead className="text-slate-400"><tr><th className="py-1">{tr("Host")}</th><th>{tr("Party")}</th><th>{tr("Requests")}</th><th>{tr("Size")}</th><th>{tr("Types")}</th><th>{tr("Tracker")}</th></tr></thead>
              <tbody>{hosts.map((h) => (
                <tr key={h.host} className="border-t border-slate-800 text-slate-200">
                  <td className="break-all py-1 font-mono text-[11px]">{h.host}</td><td>{h.firstParty ? tr("first") : tr("third")}</td><td>{h.requests}</td>
                  <td>{(h.bytes / 1024).toFixed(0)} KB</td><td className="text-slate-400">{h.types.join(', ')}</td><td className="text-amber-300">{h.tracker ? `${h.tracker} (${h.trackerCategory})` : ''}</td>
                </tr>))}</tbody>
            </table>
          )}

          {tab === 'scripts' && (
            <table className="mt-3 w-full text-left text-xs">
              <thead className="text-slate-400"><tr><th className="py-1">{tr("Script")}</th><th>{tr("Size")}</th><th>{tr("Source map")}</th><th>{tr("Saved as")}</th><th>{tr("Secrets")}</th></tr></thead>
              <tbody>{capture.scripts.map((s) => (
                <tr key={s.url} className="border-t border-slate-800 align-top text-slate-200">
                  <td className="break-all py-1 font-mono text-[11px]">{s.url}</td><td>{s.unread ? <span className="text-amber-300">{tr("not read")}: {s.unread}</span> : `${(s.bytes / 1024).toFixed(0)} KB`}</td>
                  <td className="text-slate-400">{s.unread ? '?' : s.sourceMapUrl ? `${s.sourceMap ? (s.sourceMap.status === 200 ? `public, ${s.sourceMap.sources} files${s.sourceMap.hasSourcesContent ? ' with source text' : ''}` : `HTTP ${s.sourceMap.status || s.sourceMap.error}`) : 'referenced'}` : '—'}</td>
                  <td className="break-all font-mono text-[11px] text-slate-400">{s.file ?? ''}{s.mapFile ? " " + tr("+ .map") : ''}</td>
                  <td className="text-red-300">{s.unread ? '?' : s.secrets.map((x) => x.label).join(', ')}</td>
                </tr>))}</tbody>
            </table>
          )}
          {tab === 'scripts' && capture.scripts.some((s) => s.file) && <p className="mt-2 text-xs text-slate-400">{tr("Saved in") + " "}{capture.folder}{tr("/scripts (with MANIFEST.json). Open that folder, or any saved script, in File Lens to see what it does, its original files and more.")}</p>}

          {tab === 'behaviour' && <div className="mt-3 space-y-4 text-xs text-slate-300">
            <p className="text-slate-400">{tr("Recorded inside each page while it ran: event listeners it added, tools it offers AI agents (WebMCP; recorded, never called), and how much of each script and style sheet it used (Chrome's coverage).")}</p>
            {capture.pages.map((p) => ({ p, lost: missedOn(p).filter((m) => WHILE_IT_RAN.includes(m.step)) })).filter(({ p, lost }) => p.runtime || lost.length).map(({ p, lost }) => { const rt = p.runtime ?? NOT_RECORDED, seen = wasRecorded(rt); const ls = listenerSummary(rt.listeners); const pct = (r: { bytes: number; used: number }) => (r.bytes ? Math.round((r.used / r.bytes) * 100) : 0); return (
              <div key={p.url} className="rounded border border-slate-700 p-3">
                <h4 className="break-all text-slate-100">{p.title || p.url} <span className="font-mono text-[11px] text-slate-500">{p.url}</span></h4>
                <p className="mt-1"><span className="text-slate-100">{tr("WebMCP tools:")}</span> {rt.tools.length ? '' : seen ? `none (${rt.toolsFrom})` : tr("not measured")}</p>
                {rt.tools.map((t, i) => <p key={i} className="ml-3 font-mono text-[11px]"><span className="text-amber-200">{t.name}</span>{t.description ? ` — ${t.description}` : ''}{t.inputs.length ? ` · inputs: ${t.inputs.map((x) => (t.required.includes(x) ? `${x}*` : x)).join(', ')}` : ''}{t.readOnly ? " " + tr("· read only") : ''} <span className="text-slate-500">({t.how})</span></p>)}
                <p className="mt-2 text-slate-100">{tr("Event listeners (")}{seen ? rt.listeners.reduce((n, l) => n + l.count, 0) : tr("not measured")})</p>
                <table className="mt-1 w-full font-mono text-[11px]"><tbody>{ls.slice(0, 40).map((l) => <tr key={l.type} className="border-t border-slate-800"><td className="w-32 pr-3 text-amber-200">{l.type}</td><td className="w-12 pr-3">{l.count}</td><td className="break-all text-slate-400">{l.targets.join(', ')}</td></tr>)}</tbody></table>
                {rt.coverage && <><p className="mt-2 text-slate-100">{tr("Code used")}</p>
                  <table className="mt-1 w-full font-mono text-[11px]"><thead><tr className="text-slate-500"><th className="text-left font-normal">{tr("File")}</th><th className="text-left font-normal">{tr("Size")}</th><th className="text-left font-normal">{tr("Used")}</th></tr></thead>
                    <tbody>{[...rt.coverage.scripts.map((r) => ({ ...r, kind: 'JS' })), ...rt.coverage.css.map((r) => ({ ...r, kind: 'CSS' }))].sort((a, b) => (b.bytes - b.used) - (a.bytes - a.used)).slice(0, 40).map((r, i) => <tr key={i} className="border-t border-slate-800"><td className="break-all pr-3">{r.kind} {r.url}</td><td className="pr-3">{(r.bytes / 1024).toFixed(1)} KB</td><td>{pct(r)}%</td></tr>)}</tbody></table></>}
                {rt.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
                <Missed title={tr("Not measured on this page. That does not mean there is nothing.")} list={lost} />
              </div>); })}
          </div>}

          {tab === 'compare' && <WebsiteComparePanel folder={capture.folder} target={target} onAddEvidence={addEvidence} />}
          {tab === 'ledger' && <WebsiteLedgerPanel folder={capture.folder} target={target} onAddEvidence={addEvidence} />}
          {tab === 'offline' && <WebsiteStandinPanel folder={capture.folder} hasNetwork={!!capture.network} clean={capture.clean ?? !capture.pages.some((p) => p.runtime)} target={target} onAddEvidence={addEvidence} />}
          {tab === 'cookies' && (
            <table className="mt-3 w-full text-left text-xs">
              <thead className="text-slate-400"><tr><th className="py-1">{tr("Name")}</th><th>{tr("Domain")}</th><th>{tr("Secure")}</th><th>{tr("HttpOnly")}</th><th>{tr("SameSite")}</th><th>{tr("Expires")}</th></tr></thead>
              <tbody>{capture.cookies.map((k, i) => (
                <tr key={i} className="border-t border-slate-800 text-slate-200">
                  <td className="py-1 font-mono text-[11px]">{k.name}</td><td>{k.domain}</td><td>{k.secure ? tr("yes") : tr("no")}</td><td>{k.httpOnly ? tr("yes") : tr("no")}</td><td>{k.sameSite}</td>
                  <td>{k.session ? tr("session") : k.expires ? new Date(k.expires * 1000).toISOString().slice(0, 10) : ''}</td>
                </tr>))}</tbody>
            </table>
          )}
          {tab === 'build' && brief && (
            <div className="mt-3 space-y-3 text-xs">
              <p className="text-slate-300">{tr("A brief for building a copy of this site (pages, words, layout, features):") + " "}{brief.sections.map((x) => `${x.items.length} ${x.title.toLowerCase()}`).join(' · ')} · {brief.references.length}{" " + tr("reference pictures.")}</p>
              <div className="flex gap-2">
                <button className={btn} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([briefMd], { type: 'text/markdown' })); a.download = 'BRIEF.md'; a.click(); URL.revokeObjectURL(a.href); }}>{tr("Download BRIEF.md")}</button>
              </div>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 text-[10px] text-slate-400">{briefMd}</pre>
              <BuildAppSection
                briefMarkdown={briefMd}
                originalName={brief.title}
                sourceKind="website"
                references={brief.references.map((r) => ({ from: r.from, name: r.name }))}
                original={capture.pages.filter((p) => !p.error).map((p) => ({ title: p.title || p.url, desktop: p.screenshots.find((x) => x.view === 'desktop')?.dataUrl, phone: p.screenshots.find((x) => x.view === 'phone')?.dataUrl }))}
              />
            </div>
          )}
          {capture.network && <ExplainThis key={capture.folder} path={`${capture.folder}/${capture.network.file}`} />}
          <p className="mt-3 break-all font-mono text-[10px] text-slate-500">{tr("Saved:") + " "}{capture.folder}</p>
        </FromInside></div>
      )}
    </Card>
  );
}
