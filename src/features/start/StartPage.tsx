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
import { currentLanguage, tr, translated } from '../../locales/ui';
import { PycInspection } from './PycInspection';
import { BeamInspection } from './BeamInspection';
import { EvmInspection } from './EvmInspection';
import { SbpfInspection } from './SbpfInspection';
import { V8CacheInspection } from './V8CacheInspection';
import { GpuInspection } from './GpuPanel';
import { ModelInspection } from './ModelInspection';
import { ElfCoreInspection } from './ElfInternalsPanel';
import { KernelModuleInspection } from './KernelModuleInspection';
import { KernelImageInspection } from './KernelImageInspection';
import { DeviceTreeInspection } from './DeviceTreeInspection';
import { CaptureInspection } from './CaptureInspection';
import { SqliteInspection } from './SqliteInspection';
import { WebRecordingInspection } from './WebRecordingInspection';
import { RadioInspection } from './RadioInspection';
import { LogicInspection } from './LogicInspection';
import { NtfsInspection } from './NtfsInspection';
import { JsAppInspection } from './JsAppInspection';
import { TextContents } from './TextContents';
import { ViewInPlainSight } from './ViewInPlainSight';
import { ExplainThis } from './ExplainThis';
import { EXPLAINED } from '../../core/plainSightTypes';
import { FirmwareInspection } from './FirmwareInspection';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Card } from '../../components/Card';
import { notebookToMarkdown, type Notebook, addFinding, addIdea, addQuestionFull, editQuestion, isEmpty, logged, removeFinding, setBrief, setHandoff, typed, updateIdea, updatePlan } from '../../core/notebook';
import { mergeText } from '../../core/notebookMerge';
import type { NotebookListed } from '../../../electron/notebookStore';
import { fill } from '../../workshop/inspection';
import { useNotebook } from './useNotebook';
import { openBrowserFile, openBrowserFolder, openPath, openUrl, seenAgain, targetKey, type OpenedTarget } from './targetLoaders';
import { WebsiteInspection } from './WebsiteInspection';
import { ProgramInspection } from './ProgramInspection';
import { LinuxProgramInspection } from './LinuxProgramInspection';
import { CodeView } from './CodeView';
import { ElectronAppInspection } from './ElectronAppInspection';
import { JavaInspection } from './JavaInspection';
import { GodotInspection } from './GodotInspection';
import { UnrealInspection } from './UnrealInspection';
import { UnityInspection } from './UnityInspection';
import { ComparePanel } from './ComparePanel';
import { PdfInspection } from './PdfInspection';
import { WasmInspection } from './WasmInspection';
import { DreamcastXray, RomReassemble, XrayInspection } from './XrayInspection';
import { DevicePanel } from './DevicePanel';
import { LnkInspection, OfficeInspection } from './OfficeInspection';
import type { Evidence, TargetRef } from '../../core/evidence';
import { fromOutside, GODOT_FACT, NOT_LOOKED_AT } from '../../core/triage';
import { FromInside, useCleanRoom } from '../../app/CleanRoom';
import { LedgerPortal, Plate, useWorkbench } from '../../app/Workbench';
import { useHolo, useStudy } from '../../workshop/holo';
import { groupEntries, type HoloData } from '../../workshop/model';
import { ToolsPanel } from './ToolsPanel';
import { AppReportPanel } from './AppReportPanel';

type Props = {
  /** Opens the full APK inspector for an APK: a desktop path, or a browser File. */
  onOpenApk: (target: { path?: string; file?: File; stamp?: string }) => void;
};

const btn = 'rounded border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-40';
const primary = 'rounded bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export function StartPage({ onOpenApk }: Props) {
  const desktop = typeof window !== 'undefined' ? window.electron : undefined;
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<OpenedTarget | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);

  const wb = useWorkbench(), clean = useCleanRoom();
  async function run(label: string, fn: () => Promise<OpenedTarget>) {
    setBusy(label); setError(null); wb?.setOpening(tr(label));
    // The reason is on this plate, so that is where to go when it didn't work.
    try { setTarget(await fn()); } catch (e) { setError(e instanceof Error ? e.message : String(e)); wb?.show('open'); } finally { setBusy(null); wb?.setOpening(null); }
  }

  async function pickFile() {
    if (!desktop) { fileInput.current?.click(); return; }
    const p = await desktop.targetPickFile();
    if (p) await run('Reading the file…', () => openPath(p));
  }
  async function pickFolder() {
    if (!desktop) { folderInput.current?.click(); return; }
    const p = await desktop.targetPickFolder();
    if (p) await run('Reading the folder…', () => openPath(p));
  }

  // The switch was turned: what is open is looked at again. A website isn't fetched again; its address can be opened again.
  const [lookProblem, setLookProblem] = useState<string | null>(null); const turn = useRef(0);
  const lookAgain = () => {
    const mine = ++turn.current, is = target;
    if (!is || is.ref.kind === 'website' || !!is.clean === clean || !(is.ref.path ?? is.file)) return;
    (is.ref.path ? openPath(is.ref.path) : openBrowserFile(is.file!, clean)).then(
      (now) => { if (turn.current === mine) { setLookProblem(targetKey(now) === targetKey(is) ? null : tr("This file has changed since it was opened. Open it again.")); setTarget((t) => (t === is ? seenAgain(is, now) : t)); } },
      (e: unknown) => { if (turn.current === mine) setLookProblem(e instanceof Error ? e.message : String(e)); });
  };
  useEffect(() => { lookAgain(); }, [clean]); // eslint-disable-line react-hooks/exhaustive-deps
  // It was looked at in another way than the switch here says: somebody else turned it, or it was turned while the file was being opened.
  const again = useRef('');
  useEffect(() => {
    if (!target || !!target.clean === clean) { again.current = ''; return; }
    wb?.checkReadMode(); const what = `${targetKey(target)} ${clean}`; if (again.current !== what) { again.current = what; lookAgain(); }
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    wb?.setCommands('intake', [
      { id: 'open', label: 'open', hint: 'open [path] — open a file or folder (no path: choose one)', takesArg: true, run: (a) => { const path = a.trim().replace(/^['"]|['"]$/g, ''); if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) void run('Reading the file…', () => openPath(path)); else void pickFile(); } },
      { id: 'folder', label: 'folder', hint: 'Open a folder…', run: () => void pickFolder() },
      { id: 'website', label: 'website', hint: 'website <address> — inspect a website', takesArg: true, run: (a) => { if (a.trim()) void run('Fetching the website…', () => openUrl(a.trim())); else wb.show('open'); } },
      { id: 'close', label: 'close', hint: 'Close the open study', run: () => setTarget(null) },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wb?.setCommands]);

  return (
    <div className="space-y-4">
      <Plate id="open" title={tr("Open a study")} group="intake" order={1} intro={tr("A file, a folder, a website address or a phone. File Lens says what it is and records the evidence.")}>
      <Card className="p-5">
        <h2 className="text-lg font-semibold text-slate-50">{tr("What do you want to look at?")}</h2>
        <p className="mt-1 text-sm text-slate-400">{tr("Open a file or a folder, or enter a website address. File Lens says what it is and records the evidence.")}</p>
        <div
          className="mt-4 flex flex-wrap items-center gap-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (!f) return;
            const native = window.electron?.pathForFile?.(f) ?? null;
            void run('Reading the file…', () => (desktop && native ? openPath(native) : openBrowserFile(f, clean)));
          }}
        >
          <button className={primary} onClick={pickFile} disabled={!!busy}>{tr("Open file…")}</button>
          <button className={btn} onClick={pickFolder} disabled={!!busy}>{tr("Open folder…")}</button>
          <span className="px-1 text-xs text-slate-500">{tr("or")}</span>
          <form className="flex min-w-0 basis-[335px] grow gap-2 [&>input]:min-w-0 [&>button]:shrink-0" onSubmit={(e) => { e.preventDefault(); if (address.trim()) void run('Fetching the website…', () => openUrl(address)); }}>
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={tr("Website address, e.g. example.com")} disabled={!desktop || !!busy}
              className="w-full rounded border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none disabled:opacity-50" />
            <button className={btn} disabled={!desktop || !!busy || !address.trim()}>{tr("Inspect website")}</button>
          </form>
        </div>
        {!desktop && <p className="mt-2 text-[11px] text-slate-500">{tr("Website inspection needs the File Lens desktop app.")}</p>}
        <p className="mt-2 text-[11px] text-slate-500">{tr("You can also drop a file here.")}</p>
        <input ref={fileInput} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void run('Reading the file…', () => openBrowserFile(f)); }} />
        <input ref={folderInput} type="file" className="hidden" {...({ webkitdirectory: '' } as Record<string, string>)} onChange={(e) => { if (e.target.files?.length) void run('Reading the folder…', () => openBrowserFolder(e.target.files!)); }} />
      </Card>

      {busy && <p className="text-sm text-slate-400">{tr(busy)}</p>}
      {error && <p className="rounded bg-red-950/40 px-3 py-2 text-sm text-red-300">{error}</p>}
      </Plate>
      {desktop && <Plate id="app-report" title={tr("Application report")} group="intake" order={3} intro={tr("One report of a web application from a saved website scan and/or HAR, HTML, CSS, screenshots and recorded user steps, all tied together by screen and step.")}><AppReportPanel /></Plate>}
      {desktop && <Plate id="all-tools" title={tr("All tools")} group="intake" order={2} intro={tr("Every File Lens tool in one place: pick one, fill in its form, run it. Includes the build computers (Docker desktops), firmware, package and program readers.")}><ToolsPanel /></Plate>}
      {desktop && <Plate id="phone" title={tr("Android phone")} group="live" order={1} mode="live" intro={tr("A phone connected by USB with USB debugging on: its apps, copying an app here, run and watch, and Frida tracing through a traceable copy.")}><DevicePanel onOpenApk={(t) => onOpenApk(t)} /></Plate>}
      {target && <TargetView key={targetKey(target)} target={target} onOpenApk={onOpenApk} onOpenPath={(p) => run('Reading the file…', () => openPath(p))} lookProblem={lookProblem} lookAgain={lookAgain} />}
    </div>
  );
}

/**
 * A text of the notebook that a tool may change while it is being typed here. What is typed stays as it is until the cursor leaves; then
 * both texts are shown. With every key, `save` gets a function that adds what was typed to the text as it is now. `log` gets the text from
 * before the typing once, as soon as it is no longer all there, otherwise at the end. (Both have the notebook's generation as their key: the text of one that was started over is gone.)
 */
function SharedText({ text, save, log }: { text: string; save: (add: (there: string) => string) => void; log: (before: string, atTheEnd: boolean) => void }) {
  const [typed, setTyped] = useState<{ from: string; text: string; told: boolean } | null>(null);
  return <textarea value={typed?.text ?? text} rows={3}
    onChange={(e) => {
      const before = typed?.text ?? text, from = typed?.from ?? text, now = e.target.value, lost = !typed?.told && !!from.trim() && !now.includes(from.trim());
      setTyped({ from, text: now, told: !!typed?.told || lost }); save((there) => mergeText(before, now, there)); if (lost) log(from, false);
    }}
    onBlur={() => { if (typed && typed.text !== typed.from) { save((there) => mergeText(typed.from, typed.text, there)); if (!typed.told) log(typed.from, true); } setTyped(null); }}
    className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />;
}

/** Notes about a website whose page has changed since: they are in the notebook from before, and are offered here as long as this one is empty. */
function EarlierNotes({ target: { name, path, kind }, notebook }: { target: TargetRef; notebook: Notebook }) {
  const key = notebook.targetKey, look = kind === 'website' && !!path && isEmpty(notebook); const [found, setFound] = useState<{ key: string; list: NotebookListed[] } | null>(null); const [error, setError] = useState('');
  useEffect(() => {
    if (!look || !window.electron) return; let on = true;
    void window.electron.notebookEarlier(key, path!).then((r) => { if (on) setFound({ key, list: r.ok ? r.result.slice(0, 3) : [] }); }); return () => { on = false; };
  }, [look, key, path]);
  if (!look || found?.key !== key || !found.list.length) return null;
  return <div className="mt-3 rounded border border-cyan-700/60 p-2 text-xs text-slate-300">
    <p>{tr("This page has changed since your last notes, so it has a new notebook. Your earlier notes about this address:")}</p>
    {found.list.map((n) => <div key={n.key} className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <span>{new Date(n.lastChange).toLocaleString()} · {fill(tr("Findings: {n}"), { n: n.findings })} · {fill(tr("Open questions: {n}"), { n: n.openQuestions })}</span>
      <button className={btn} title={tr("The earlier notebook is kept as it is")} onClick={() => { setError(''); void window.electron!.notebookGoOn(key, n.key, { name, path, kind }).then((r) => { if (!r.ok) setError(r.error); }); }}>{tr("Go on with these notes")}</button></div>)}
    {error && <p className="mt-1 text-red-300">{error}</p>}
  </div>;
}

function TargetView({ target, onOpenApk, onOpenPath, lookProblem, lookAgain }: { target: OpenedTarget; onOpenApk: Props['onOpenApk']; onOpenPath: (p: string) => void; lookProblem: string | null; lookAgain: () => void }) {
  const { ref } = target, clean = useCleanRoom();
  // What reads inside gets what Deep showed; the rest shows what can be said in the mode that is on.
  const inside = target.clean ? target.inside : target, { kind, facts } = (inside ?? target).triage;
  const triage = clean && !target.clean ? fromOutside(target.triage, ref.kind) : target.triage;
  const [extraEvidence, setExtraEvidence] = useState<Evidence[]>([]);
  const [engineEvidence, setGodotEvidence] = useState<Evidence[]>([]);
  const [codeEvidence, setCodeEvidence] = useState<Evidence[]>([]);
  // Clean room shows only what was found without looking inside; a website inspection says so itself.
  const [fromOutsideIds, setFromOutsideIds] = useState<string[]>([]);
  const found = (e: Evidence[], outside: boolean) => { if (outside) setFromOutsideIds((ids) => [...ids, ...e.map((x) => x.id)]); return e; };
  const said = new Set(triage.facts.map((f) => `${f.label}: ${f.value}`));
  const evidence = [...target.evidence.filter((e) => !clean || e.confidence === 'derived' || said.has(e.observation)),
    ...[...extraEvidence, ...engineEvidence, ...codeEvidence].filter((e) => !clean || fromOutsideIds.includes(e.id))];
  // Every piece of evidence shown here is kept on disk (shared with the tools), each id once.
  const evidenceIds = evidence.map((e) => e.id).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (evidence.length) void window.electron?.evidenceKeep(evidence); }, [evidenceIds]);
  const { notebook, update, problem, kept, setAside } = useNotebook(ref);
  const [ideaText, setIdeaText] = useState(''); const [ideaPrediction, setIdeaPrediction] = useState(''); const [stepText, setStepText] = useState(''); const [settleText, setSettleText] = useState('');
  const [nbError, setNbError] = useState('');
  const tryUpdate = (change: (n: Notebook) => Notebook) => { try { setNbError(''); update(change); } catch (err) { setNbError((err as Error).message); } };
  const [findingText, setFindingText] = useState('');
  const [ticked, setLinked] = useState<string[]>([]);
  const linked = ticked.filter((id) => evidence.some((e) => e.id === id));
  const [questionText, setQuestionText] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const entries = target.entries ?? [];
  const wb = useWorkbench();
  const program = ['pe-exe', 'pe-dll', 'dotnet-exe', 'dotnet-dll', 'elf-exe', 'elf-shared', 'elf-object', 'gc-dol', 'game-rom'].includes(kind);
  function exportNotebook() {
    const lang = currentLanguage('report');
    const summary = { label: translated(triage.label, lang), plainEnglish: translated(triage.plainEnglish, lang) };
    return notebookToMarkdown(notebook, ref, summary, evidence, new Date(), lang);
  }
  const add = (e: Evidence[]) => setCodeEvidence((prev) => [...prev, ...e.filter((x) => !prev.some((p) => p.id === x.id))]);
  // Deep is on, but what was opened in Clean room hasn't been looked at in Deep yet.
  const notYet = !clean && !inside && ref.kind !== 'website' && <p className="mt-3 text-sm text-slate-400">{lookProblem ? <><span className="text-red-300">{lookProblem}</span> <button className={btn} onClick={lookAgain}>{tr("Try again")}</button></> : tr("Reading the file…")}</p>;
  const fromInside = (show: (t: OpenedTarget) => ReactNode) => <>{notYet}<FromInside>{inside && show(inside)}</FromInside></>;
  const inspector = inspectorTitle(kind, ref.kind);
  // The 3D look draws the file itself: its parts in Overview, every slice of it in its own inspector.
  const study = useStudy(ref.kind === 'file' ? { key: `${ref.sha256}:${ref.path ?? ''}:${target.stamp ?? ''}`, path: ref.path, stamp: target.stamp, file: target.file, dol: kind === 'gc-dol' } : null, wb?.look === '3d' && wb.readMode === 'deep');
  const layout = useMemo<HoloData | null>(() => {
    const parts = study?.parts ?? (target.entries?.length ? groupEntries(target.entries.map((name) => ({ name, size: 1 })), 'items') : []);
    return parts.length ? { kind: 'parts', parts } : null;
  }, [study, target.entries]);
  const engine = ['unity-game', 'unreal-game', 'unreal-package'].includes(kind);
  useHolo('case-overview', layout, undefined, study);
  useHolo('case-inspect', ref.kind === 'website' ? null : study?.xray ?? layout, undefined, study);
  const godot = ['godot-pck', 'godot-game'].includes(kind) || facts.some((f) => f.label === GODOT_FACT.label);
  useHolo(godot ? 'case-godot' : kind === 'unity-game' ? 'case-unity' : 'case-unreal', godot || engine ? layout ?? study?.xray : null, undefined, study);
  useEffect(() => { wb?.setCase({ name: ref.name, kind: triage.label, sha256: ref.sha256, evidence: evidence.length, path: ref.path }); }, [ref.name, triage.label, ref.sha256, evidence.length, ref.path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { wb?.log(`Opened ${ref.name} (${tr(triage.label)})`); wb?.show(clean && ref.kind !== 'website' ? 'case-overview' : inspector ? 'case-inspect' : godot ? 'case-godot' : kind === 'unity-game' ? 'case-unity' : ['unreal-game', 'unreal-package'].includes(kind) ? 'case-unreal' : 'case-overview'); return () => wb?.setCase(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <Plate id="case-overview" title={tr("Overview")} group="case" order={1} intro={tr(triage.plainEnglish)}>
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-cyan-400">{tr(triage.label)}</p>
            <h2 className="mt-1 break-all text-lg font-semibold text-slate-50">{ref.name}</h2>
            {ref.path && ref.path !== ref.name && <p className="break-all font-mono text-[11px] text-slate-500">{ref.path}</p>}
            <p className="mt-1 break-all font-mono text-[11px] text-slate-500">SHA-256 {ref.sha256}{ref.kind === 'folder' ? " " + tr("(of the folder listing)") : ref.kind === 'website' ? " " + tr("(of the first page)") : ''}</p>
          </div>
          <div className="flex gap-2">
            {triage.inspector === 'apk' && (
              <button className={primary} onClick={() => onOpenApk({ path: ref.path, file: target.file, stamp: target.stamp })}>{tr("Open full APK inspection")}</button>
            )}
            <button className={btn} onClick={() => download(`${ref.name.replace(/[^a-z0-9._-]+/gi, '-')}-report.md`, exportNotebook())}>{tr("Export report")}</button>
          </div>
        </div>
        <p className="mt-3 text-sm text-slate-300">{tr(triage.plainEnglish)}</p>
        <table className="mt-3 w-full text-left text-xs">
          <tbody>
            {triage.facts.map((f, i) => (
              <tr key={i} className="border-t border-slate-800">
                <td className="w-56 py-1.5 pr-3 align-top text-slate-400">{tr(f.label)}</td>
                <td className="break-all py-1.5 text-slate-100">{f.value === NOT_LOOKED_AT.value ? tr(f.value) : f.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {triage.nextSteps.length > 0 && (
          <ul className="mt-3 list-disc pl-5 text-xs text-slate-400">{triage.nextSteps.map((s, i) => <li key={i}>{s}</li>)}</ul>
        )}
        {notYet}
        {!clean && inside && ref.kind === 'file' && EXPLAINED.includes(kind) && <ExplainThis path={ref.path} />}
        {!clean && inside && <ViewInPlainSight target={ref} />}
      </Card>
      {!clean && inside && ref.kind === 'file' && kind === 'text' && <TextContents target={ref} file={target.file} />}
      {ref.kind === 'folder' && <FolderContents entries={entries} truncated={!!target.entriesTruncated} path={ref.path} onOpenPath={onOpenPath} showAll={showAll} setShowAll={setShowAll} />}
      </Plate>

      {inspector && <Plate id="case-inspect" title={inspector} group="case" order={2}>
      {ref.kind === 'website' ? <WebsiteInspection target={ref} onEvidence={(e, outside) => setExtraEvidence(found(e, outside))} onAddEvidence={(e, outside) => add(found(e, outside))} /> : fromInside(({ ref, triage, file }) => <>
      {ref.kind === 'file' && EXPLAINED.includes(triage.kind) && <div className="mb-3"><ExplainThis path={ref.path} /></div>}
      {['pe-exe', 'pe-dll', 'dotnet-exe', 'dotnet-dll'].includes(triage.kind) && <ProgramInspection target={ref} file={file} onEvidence={setExtraEvidence} onAddEvidence={add} />}
      {['elf-exe', 'elf-shared', 'elf-object'].includes(triage.kind) && <LinuxProgramInspection target={ref} file={file} onEvidence={setExtraEvidence} onAddEvidence={add} />}
      {['electron-app', 'asar'].includes(triage.kind) && <ElectronAppInspection target={ref} onEvidence={setExtraEvidence} />}
      {triage.kind === 'wasm' && <WasmInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'pdf' && <PdfInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {['office-docx', 'office-xlsx', 'office-pptx', 'opendocument', 'ole-doc', 'ole', 'rtf', 'office-xml'].includes(triage.kind) && <OfficeInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'game-rom' && <RomReassemble target={ref} consoleName={triage.facts.find((f) => f.label === 'Console')?.value ?? 'cartridge'} />}
      {(triage.kind === 'dc-gdi' || triage.kind === 'dc-track') && <DreamcastXray target={ref} kind={triage.kind} facts={triage.facts} onOpenPath={onOpenPath} />}
      {['gc-disc', 'wii-disc', 'gc-dol', 'psp-disc'].includes(triage.kind) && <XrayInspection target={ref} onEvidence={setExtraEvidence} onOpenPath={onOpenPath} />}
      {triage.kind === 'elf-core' && <ElfCoreInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'firmware' && <FirmwareInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'dtb' && <DeviceTreeInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'pcap' && <CaptureInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'sqlite' && <SqliteInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'netrec' && <WebRecordingInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'radio' && <RadioInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'logic' && <LogicInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'ntfs' && <NtfsInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'javascript' && <JsAppInspection target={ref} file={file} onEvidence={setExtraEvidence} onAddEvidence={add} />}
      {triage.kind === 'kernel' && <KernelImageInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'kmod' && <KernelModuleInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'model' && <ModelInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'gpu' && <GpuInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'v8cache' && <V8CacheInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'sbpf' && <SbpfInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'evm' && <EvmInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'beam' && <BeamInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'pyc' && <PycInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {triage.kind === 'lnk' && <LnkInspection target={ref} file={file} onEvidence={setExtraEvidence} />}
      {['jar', 'java-class'].includes(triage.kind) && <JavaInspection target={ref} onEvidence={setExtraEvidence} onAddEvidence={add} />}
      </>)}
      </Plate>}
      {godot && <Plate id="case-godot" title={tr("Godot game")} group="case" order={2.5} intro={tr("A game made with the Godot engine: every file in its package, the scripts as text (compiled ones turned back), and extract.")}>
      {fromInside((t) => <GodotInspection target={t.ref} onEvidence={setGodotEvidence} onAddEvidence={add} />)}
      </Plate>}
      {['unreal-game', 'unreal-package'].includes(kind) && <Plate id="case-unreal" title={tr("Unreal Engine game")} group="case" order={2.5} intro={tr("A game made with Unreal Engine: engine version, code modules, every file in its .pak files and IoStore containers, and extract.")}>
      {fromInside((t) => <UnrealInspection target={t.ref} onEvidence={setGodotEvidence} />)}
      </Plate>}
      {kind === 'unity-game' && <Plate id="case-unity" title={tr("Unity game")} group="case" order={2.5} intro={tr("A game made with the Unity engine: version, its C# classes with fields, methods and their addresses (IL2CPP), scenes, and every object in its data files and asset bundles.")}>
      {fromInside((t) => <UnityInspection target={t.ref} onEvidence={setGodotEvidence} onAddEvidence={add} />)}
      </Plate>}
      {program && (
        <Plate id="case-code" title={tr("Code view")} group="case" order={3} intro={tr("Every function with its disassembly, where each function, import and string is used, callers and a call tree (rizin); C-like code with Ghidra.")}>
        {fromInside((t) => <CodeView target={t.ref} debuggable={['elf-exe', 'elf-shared'].includes(t.triage.kind)} onAddEvidence={add} />)}
        </Plate>
      )}

      <Plate id="compare" title={tr("Compare versions")} group="workbench" order={1} mode="static" intro={tr("Compare this study with another version: changed facts and, per part, what was added and removed.")}>
      {fromInside((t) => <ComparePanel target={t.ref} onAddEvidence={add} />)}
      </Plate>

      <LedgerPortal tab="notebook">
        <div>
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-100">{tr("Notebook")}</h3>
            <button className={btn} onClick={() => download(`${ref.name.replace(/[^a-z0-9._-]+/gi, '-')}-report.md`, exportNotebook())}>{tr("Export report")}</button></div>
          {problem && <div className="mt-2 text-xs text-red-300">{problem.message}{!kept && ` ${tr("What you typed is only in this window: leave it open until this works again.")}`}{problem.damaged && <button className={`${btn} mt-1 block`} title={tr("The damaged file is kept under another name")} onClick={() => void setAside()}>{tr("Put it aside and go on with the notes shown here")}</button>}</div>}
          <EarlierNotes target={ref} notebook={notebook} />
          <label className="mt-3 block text-xs text-slate-400">{tr("Brief: what are you trying to find out?")}<SharedText key={notebook.generation} text={notebook.brief} save={(add) => update((n) => setBrief(n, add(n.brief)))} log={(before, atTheEnd) => { if (!atTheEnd) update((n) => typed(n, 'brief', before)); }} />
          </label>

          <p className="mt-4 text-xs font-semibold text-slate-300">{tr("Findings (")}{notebook.findings.length})</p>
          <ul className="mt-1 space-y-1.5">
            {notebook.findings.map((f) => (
              <li key={f.id} className="rounded border border-slate-700/60 p-2 text-xs">
                <div className="flex justify-between gap-2"><span className="text-slate-100">{f.text}</span>
                  <button className="text-slate-500 hover:text-red-300" onClick={() => update((n) => removeFinding(n, f.id))}>{tr("remove")}</button></div>
                <div className="mt-1 font-mono text-[10px] text-slate-500">{f.evidenceIds.length ? `evidence: ${f.evidenceIds.join(', ')}` : tr("no evidence linked")}</div>
              </li>
            ))}
          </ul>
          <textarea value={findingText} onChange={(e) => setFindingText(e.target.value)} rows={2} placeholder={tr("Write a finding, then tick the evidence that supports it")}
            className="mt-2 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
          <button className={btn} disabled={!findingText.trim()} onClick={() => { update((n) => logged(addFinding(n, findingText, linked), `finding: ${findingText.trim()}`)); setFindingText(''); setLinked([]); }}>{tr("Add finding")}{linked.length ? ` with ${linked.length} evidence` : ''}
          </button>

          <p className="mt-4 text-xs font-semibold text-slate-300">{tr("Open questions (")}{notebook.questions.filter((q) => q.status === 'open').length})</p>
          <ul className="mt-1 space-y-1.5">
            {notebook.questions.map((q) => (
              <li key={q.id} className="rounded border border-slate-700/60 p-2 text-xs">
                <div className={q.status === 'answered' ? 'text-slate-400' : 'text-slate-100'}>{q.text}</div>
                {q.settle && <div className="text-[11px] text-slate-500">{tr("Settled by:") + " "}{q.settle}</div>}
                {q.status === 'answered' ? <div className="mt-1 text-emerald-300">{tr("Answer:") + " "}{q.answer}</div> : (
                  <div className="mt-1 flex gap-2">
                    <input value={answers[q.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} placeholder={tr("Answer")}
                      className="w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:outline-none" />
                    <button className={btn} disabled={!(answers[q.id] ?? '').trim()} onClick={() => tryUpdate((n) => editQuestion(n, q.id, { answer: answers[q.id] ?? '', evidenceIds: linked.length ? linked : undefined }))}>{tr("Save")}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); update((n) => addQuestionFull(n, questionText, settleText)); setQuestionText(''); setSettleText(''); }}>
            <input value={questionText} onChange={(e) => setQuestionText(e.target.value)} placeholder={tr("Add an open question")}
              className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
            <input value={settleText} onChange={(e) => setSettleText(e.target.value)} placeholder={tr("What would settle it? (optional)")}
              className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
            <button className={btn} disabled={!questionText.trim()}>{tr("Add")}</button>
          </form>

          <p className="mt-4 text-xs font-semibold text-slate-300">{tr("Ideas being tested (")}{(notebook.ideas ?? []).filter((i) => i.status === 'testing').length})</p>
          <ul className="mt-1 space-y-1.5">
            {(notebook.ideas ?? []).map((i) => (
              <li key={i.id} className="rounded border border-slate-700/60 p-2 text-xs">
                <div className="flex justify-between gap-2"><span className={i.status === 'testing' ? 'text-slate-100' : i.status === 'confirmed' ? 'text-emerald-300' : 'text-slate-400 line-through'}>{i.claim}</span><span className="text-[10px] uppercase text-slate-400">{i.status}</span></div>
                {i.prediction && <div className="mt-0.5 text-[11px] text-slate-400">{tr("Prediction:") + " "}{i.prediction}</div>}
                <div className="mt-0.5 font-mono text-[10px] text-slate-500">{tr("for:") + " "}{i.support.join(', ') || '—'}{" " + tr("· against:") + " "}{i.against.join(', ') || '—'}{i.note ? ` · ${i.note}` : ''}</div>
                {i.status === 'testing' && <div className="mt-1 flex flex-wrap gap-1">
                  <button className={btn} disabled={!linked.length} title={tr("Tick evidence in the Evidence tab first")} onClick={() => { tryUpdate((n) => updateIdea(n, i.id, { support: linked })); setLinked([]); }}>{tr("+ ticked evidence for it")}</button>
                  <button className={btn} disabled={!linked.length} title={tr("Tick evidence in the Evidence tab first")} onClick={() => { tryUpdate((n) => updateIdea(n, i.id, { against: linked })); setLinked([]); }}>{tr("+ ticked evidence against")}</button>
                  <button className={btn} onClick={() => tryUpdate((n) => updateIdea(n, i.id, { status: 'confirmed' }))}>{tr("Confirmed")}</button>
                  <button className={btn} onClick={() => tryUpdate((n) => updateIdea(n, i.id, { status: 'refuted' }))}>{tr("Refuted")}</button>
                  <button className={btn} onClick={() => tryUpdate((n) => updateIdea(n, i.id, { status: 'dropped' }))}>{tr("Drop")}</button>
                </div>}
              </li>
            ))}
          </ul>
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); tryUpdate((n) => addIdea(n, ideaText, { prediction: ideaPrediction })); setIdeaText(''); setIdeaPrediction(''); }}>
            <input value={ideaText} onChange={(e) => setIdeaText(e.target.value)} placeholder={tr("An idea to test (e.g. the save file is checksummed)")} className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
            <input value={ideaPrediction} onChange={(e) => setIdeaPrediction(e.target.value)} placeholder={tr("What would confirm or refute it?")} className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
            <button className={btn} disabled={!ideaText.trim()}>{tr("Add")}</button>
          </form>
          {nbError && <p className="mt-1 text-xs text-red-300">{nbError}</p>}

          <p className="mt-4 text-xs font-semibold text-slate-300">{tr("Plan (")}{(notebook.plan ?? []).filter((p) => p.done).length}{" " + tr("of") + " "}{(notebook.plan ?? []).length}{" " + tr("done)")}</p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {(notebook.plan ?? []).map((p) => (
              <li key={p.id} className="flex items-center gap-2"><input type="checkbox" checked={p.done} onChange={() => update((n) => updatePlan(n, p.done ? { undone: [p.id] } : { done: [p.id] }))} />
                <span className={p.done ? 'text-slate-500 line-through' : 'text-slate-100'}>{p.text}</span>
                <button className="ml-auto text-slate-500 hover:text-red-300" onClick={() => update((n) => updatePlan(n, { remove: [p.id] }))}>{tr("remove")}</button></li>
            ))}
          </ul>
          <form className="mt-1 flex gap-2" onSubmit={(e) => { e.preventDefault(); update((n) => updatePlan(n, { add: [stepText] })); setStepText(''); }}>
            <input value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder={tr("Add a step")} className="w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
            <button className={btn} disabled={!stepText.trim()}>{tr("Add")}</button>
          </form>

          <label className="mt-4 block text-xs text-slate-400">{tr("Handoff: where we are, what's next, traps to avoid") + " "}{notebook.handoff?.at && <span className="text-slate-500">{tr("(written") + " "}{notebook.handoff.at.slice(0, 16).replace('T', ' ')})</span>}
            <SharedText key={notebook.generation} text={notebook.handoff?.text ?? ''} save={(add) => update((n) => setHandoff(n, add(n.handoff?.text ?? '')))} log={(before) => update((n) => typed(n, 'handoff', before))} />
          </label>
          {(notebook.journal ?? []).length > 0 && <details className="mt-2 text-[11px] text-slate-400"><summary className="cursor-pointer">{tr("Journal (")}{(notebook.journal ?? []).length}{" " + tr("changes)")}</summary>
            <ul className="mt-1 max-h-48 overflow-y-auto font-mono text-[10px]">{[...(notebook.journal ?? [])].reverse().map((j, k) => <li key={k}>{j.at.slice(0, 19).replace('T', ' ')}  {j.what}</li>)}</ul></details>}
        </div>
      </LedgerPortal>

      <LedgerPortal tab="evidence">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{tr("Evidence (")}{evidence.length})</h3>
          <p className="mt-1 text-xs text-slate-400">{tr("Each observation has an id that stays the same for the same file. Tick items to link them to a new finding.")}</p>
          <ul className="mt-2 space-y-1">
            {evidence.map((e) => (
              <li key={e.id} className="flex gap-2 text-xs">
                <input type="checkbox" checked={linked.includes(e.id)} onChange={(x) => setLinked(x.target.checked ? [...linked, e.id] : linked.filter((i) => i !== e.id))} className="mt-0.5" />
                <div className="min-w-0">
                  <div className="break-all text-slate-100">{e.observation}</div>
                  <div className="font-mono text-[10px] text-slate-500">{e.id} · {e.source} · {e.confidence}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </LedgerPortal>
    </div>
  );
}

/** The plate title for the target's own inspector, or null when it has none beyond the overview. */
function inspectorTitle(kind: string, refKind: string): string | null {
  if (refKind === 'website') return 'Website';
  if (['pe-exe', 'pe-dll', 'dotnet-exe', 'dotnet-dll'].includes(kind)) return 'Windows program';
  if (['elf-exe', 'elf-shared', 'elf-object'].includes(kind)) return 'Linux program';
  if (['electron-app', 'asar'].includes(kind)) return 'Electron app';
  if (kind === 'wasm') return 'WebAssembly';
  if (kind === 'pdf') return 'PDF';
  if (['office-docx', 'office-xlsx', 'office-pptx', 'opendocument', 'ole-doc', 'ole', 'rtf', 'office-xml'].includes(kind)) return 'Office document';
  if (kind === 'lnk') return 'Windows shortcut';
  if (['gc-disc', 'wii-disc', 'gc-dol', 'game-rom', 'dc-gdi', 'dc-track', 'psp-disc'].includes(kind)) return 'X-ray';
  if (['jar', 'java-class'].includes(kind)) return 'Java';
  if (kind === 'pyc') return 'Python compiled file';
  if (kind === 'beam') return 'Erlang/Elixir module';
  if (kind === 'evm') return 'Ethereum contract';
  if (kind === 'sbpf') return 'BPF program';
  if (kind === 'v8cache') return 'V8 code cache';
  if (kind === 'gpu') return 'GPU code';
  if (kind === 'model') return 'AI model';
  if (kind === 'elf-core') return 'Crash dump';
  if (kind === 'kmod') return 'Kernel module';
  if (kind === 'kernel') return 'Linux kernel';
  if (kind === 'dtb') return 'Device tree';
  if (kind === 'firmware') return 'Firmware map';
  if (kind === 'pcap') return 'Network capture';
  if (kind === 'sqlite') return 'SQLite database';
  if (kind === 'netrec') return 'Web recording';
  if (kind === 'radio') return 'Radio recording';
  if (kind === 'logic') return 'Logic recording';
  if (kind === 'ntfs') return 'NTFS records';
  if (kind === 'javascript') return 'JavaScript';
  return null;
}

function FolderContents({ entries, truncated, path, onOpenPath, showAll, setShowAll }: { entries: string[]; truncated: boolean; path?: string; onOpenPath: (p: string) => void; showAll: boolean; setShowAll: (v: boolean) => void }) {
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Contents")}</h3>
      <p className="mt-1 text-xs text-slate-400">{entries.length.toLocaleString()}{" " + tr("items")}{truncated ? " " + tr("(listing stopped at 5,000)") : ''}{tr(". Select a file to inspect it.")}</p>
      <ul className="mt-2 max-h-80 overflow-y-auto font-mono text-[11px]">
        {(showAll ? entries : entries.slice(0, 300)).map((e) => (
          <li key={e}>
            {e.endsWith('/') || !path ? <span className="text-slate-500">{e}</span> : <button className="text-left text-cyan-300 hover:underline" onClick={() => onOpenPath(`${path}/${e}`)}>{e}</button>}
          </li>
        ))}
      </ul>
      {entries.length > 300 && !showAll && <button className={`${btn} mt-2`} onClick={() => setShowAll(true)}>{tr("Show all") + " "}{entries.length.toLocaleString()}</button>}
    </Card>
  );
}
