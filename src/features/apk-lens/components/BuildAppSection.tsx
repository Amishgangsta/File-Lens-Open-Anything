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
import { tr } from '../../../locales/ui';
import { useEffect, useRef, useState } from 'react';
import { Card } from '../../../components/Card';
import { RebuildCheck, type OriginalPage } from '../../start/RebuildCheck';
import { BuildProgress, type PlanStep } from './BuildProgress';
import { AiSettings } from '../../start/AiPanel';

type Props = { briefMarkdown: string; originalName: string; sourceKind?: string; references?: Array<{ from: string; name: string }>; original?: OriginalPage[] };

type LogLine = { kind: 'activity' | 'tool' | 'result' | 'error' | 'info'; text: string };

/** Desktop only: hands the build brief to the AI chosen for building (Claude Code, Codex, Grok Build, Gemini CLI, OpenCode or the extra slot). */
export function BuildAppSection({ briefMarkdown, sourceKind, references, original }: Props) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [claude, setClaude] = useState<{ ok: boolean; version?: string; error?: string; name?: string; model?: string } | null>(null);
  const [appName, setAppName] = useState('');
  const [folder, setFolder] = useState('');
  const [folderTouched, setFolderTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const [makeAssets, setMakeAssets] = useState(false);
  const [permission, setPermission] = useState(false);
  type Stack = 'web' | 'apple' | 'rust' | 'godot' | 'unity' | 'unreal';
  const [stack, setStack] = useState<Stack>('web');
  const [engines, setEngines] = useState<import('../../../../electron/engines').EngineFound[]>([]);
  useEffect(() => { void window.electron?.builderEngines?.().then(setEngines).catch(() => {}); }, []);
  const engine = engines.find((e) => e.id === stack);
  const [fidelity, setFidelity] = useState<'close' | 'own'>('close');
  type AssetProvider = 'fal' | 'openai' | 'meshy' | 'openrouter' | 'xai';
  const [keys, setKeys] = useState<Record<AssetProvider, boolean> | null>(null);
  const [keyDraft, setKeyDraft] = useState<{ provider: AssetProvider; key: string }>({ provider: 'fal', key: '' });
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'failed' | 'stopped'>('idle');
  // When the build finishes, the copy is started on this computer and opened in the browser, like Craft.
  const [opened, setOpened] = useState<{ url?: string; error?: string; busy?: boolean } | null>(null);
  const openCopy = async () => { if (!api || !folder) return; setOpened({ busy: true }); const r = await api.builderOpenCopy(folder); setOpened(r.ok ? { url: r.url } : { error: r.error }); };
  const autoOpened = useRef(false);
  useEffect(() => { if (status === 'running') autoOpened.current = false; if (status === 'done' && !autoOpened.current) { autoOpened.current = true; void openCopy(); } }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const [log, setLog] = useState<LogLine[]>([]);
  const [result, setResult] = useState<{ ok: boolean; costUsd?: number; turns?: number; durationMs?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<PlanStep[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const logEnd = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    api.builderCheck().then((r) => { if (alive) setClaude(r); });
    api.assetKeys().then((k) => { if (alive) setKeys(k); });
    const off = api.onBuilderEvent((ev) => {
      setLog((prev) => {
        const next = [...prev];
        if (ev.type === 'activity') next.push({ kind: 'activity', text: ev.text });
        else if (ev.type === 'tool') next.push({ kind: 'tool', text: `${ev.name}${ev.detail ? `: ${ev.detail}` : ''}` });
        else if (ev.type === 'error') next.push({ kind: 'error', text: ev.message });
        else if (ev.type === 'started') next.push({ kind: 'info', text: `Started in ${ev.projectDir}` });
        else if (ev.type === 'result') next.push({ kind: 'result', text: ev.text });
        return next.slice(-400);
      });
      if (ev.type === 'plan') setSteps(ev.steps);
      if (ev.type === 'started') { setStartedAt((t) => t ?? Date.now()); setStatus((s) => (s === 'idle' ? 'running' : s)); }
      if (ev.type === 'result') setResult(ev);
      if (ev.type === 'exit') setStatus((s) => (s === 'stopped' ? 'stopped' : ev.code === 0 ? 'done' : 'failed'));
    });
    return () => { alive = false; off(); };
  }, [api]);

  useEffect(() => {
    if (!api || folderTouched) return;
    let alive = true;
    api.builderDefaultFolder(appName || 'new-app').then((f) => { if (alive) setFolder(f); });
    return () => { alive = false; };
  }, [api, appName, folderTouched]);

  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [log.length]);

  if (!api) {
    return (
      <Card className="p-4">
        <h3 className="text-sm font-semibold text-slate-100">{tr("Build a copy")}</h3>
        <p className="mt-1 text-xs text-slate-400">{tr("Available in the File Lens desktop app.")}</p>
      </Card>
    );
  }

  const nameProblem = !appName.trim()
    ? 'Give the app a name (used for its folder).'
    : null;

  async function start() {
    setError(null);
    setLog([]);
    setResult(null);
    setSteps([]);
    setStartedAt(Date.now());
    const r = await api!.builderStart({ projectDir: folder, appName: appName.trim(), stack, fidelity, briefMarkdown, notes: notes.trim() || undefined, permission, sourceKind, references, assets: makeAssets ? { avoidNames: [] } : undefined });
    if (r.ok) setStatus('running');
    else { setStatus('idle'); setError(r.error ?? 'Could not start the build.'); }
  }

  async function stop() {
    setStatus('stopped');
    await api!.builderStop();
  }

  const running = status === 'running';

  return (
    <Card className="p-4">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Build a copy")}</h3>
      <p className="mt-1 max-w-3xl text-xs text-slate-400">{tr("Hands this brief to the AI you chose for putting it back together — your Claude Code, Codex, Grok Build, Gemini CLI or OpenCode subscription, or the extra slot. It builds a copy of the original — same screens, words, layout and features — in the folder below, and writes FEATURES.md listing what was built. It works only in that folder.")}</p>
      <div className="mt-2 max-w-3xl border-l-2 border-amber-400 bg-slate-900 px-3 py-2 text-xs text-slate-300">
        <p className="font-semibold text-slate-100">{tr("Scope: front end only")}</p>
        <p className="mt-1">{tr("File Lens reproduces what the original presents on screen — layout, appearance and behaviour — measured precisely and rebuilt to match. Server-side components (application code, APIs, AI prompts and model providers, stored data) are never delivered to the browser, so they cannot be observed or reproduced. Where File Lens detects them (service addresses, provider names), they are listed, and the copy substitutes working stand-ins with sample data.")}</p>
      </div>
      {claude && !claude.ok && <p className="mt-2 rounded bg-red-950/40 px-3 py-2 text-xs text-red-300">{claude.error}</p>}
      {claude?.ok && <p className="mt-1 text-[11px] text-slate-500">{tr("Builder:") + " "}{claude.name ?? 'Claude Code'}{claude.model ? ` · ${claude.model}` : ''}{claude.version ? ` (${claude.version})` : ''}</p>}
      <div className="mt-2 max-w-3xl"><AiSettings compact="build" onChanged={() => { void api.builderCheck().then(setClaude); }} /></div>
      <button className="mt-1 text-[11px] text-cyan-300 hover:underline" onClick={() => { void api.builderCheck().then(setClaude); }}>{tr("Check the builder again")}</button>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <label className="text-xs text-slate-300">{tr("New app name")}<input value={appName} onChange={(e) => setAppName(e.target.value)} disabled={running} placeholder={tr("For example: Studio 73")}
            className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
        </label>
        <label className="text-xs text-slate-300 md:col-span-2">{tr("Kind of app")}<select value={stack} onChange={(e) => setStack(e.target.value as Stack)} disabled={running}
            className="mt-1 block w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none">
            <option value="web">{tr("Web app (React + Vite + TypeScript) — runs and is checked on this computer")}</option>
            <option value="apple">{tr("iPhone and Mac app (SwiftUI) — compiled on a Mac or by the included GitHub workflow")}</option>
            <option value="godot">{tr("Godot 4 (scenes and GDScript)")}</option>
            <option value="unity">{tr("Unity (C#)")}</option>
            <option value="unreal">{tr("Unreal Engine 5 (C++)")}</option>
            <option value="rust">{tr("Rust (desktop app or game)")}</option>
          </select>
          {engine && <span className={`mt-1 block text-[11px] ${engine.found ? 'text-emerald-300' : 'text-amber-300'}`}>{engine.found ? `Found on this computer${engine.version ? `: ${engine.version}` : ''}. The builder builds and checks the project with it.` : `Not on this computer. ${engine.get} Without it the builder still writes the whole project, but cannot compile or run it here.`}</span>}
          {stack === 'apple' && <span className="mt-1 block text-[11px] text-slate-400">{tr("The builder writes a SwiftUI app for iPhone and Mac with an XcodeGen project.") + " "}{navigator.platform.startsWith('Mac') ? tr("On this Mac it compiles it with Xcode.") : tr("This computer cannot compile Swift for Apple, so the folder also gets .github/workflows/apple-build.yml: push the folder to a GitHub repository and run that workflow to compile it for the iPhone simulator and the Mac and get a screenshot.")}</span>}
        </label>
        <label className="text-xs text-slate-300 md:col-span-2">{tr("Look")}<select value={fidelity} onChange={(e) => setFidelity(e.target.value as 'close' | 'own')} disabled={running}
            className="mt-1 block w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none">
            <option value="close">{tr("Match the original pixel by pixel and word by word (pictures in the same frames)")}</option>
            <option value="own">{tr("Own design with a similar feel (same pages and navigation)")}</option>
          </select>
        </label>
        <label className="text-xs text-slate-300 md:col-span-2">{tr("Folder (must be new or empty)")}<div className="mt-1 flex gap-2">
            <input value={folder} onChange={(e) => { setFolder(e.target.value); setFolderTouched(true); }} disabled={running}
              className="w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
            <button disabled={running} onClick={async () => { const f = await api.builderChooseFolder(); if (f) { setFolder(f); setFolderTouched(true); } }}
              className="shrink-0 rounded border border-slate-600 px-3 text-xs text-slate-100 hover:bg-slate-800 disabled:opacity-50">{tr("Choose…")}</button>
          </div>
        </label>
        <div className="rounded border border-slate-700/60 p-2 text-xs text-slate-300 md:col-span-2">
          <p className="font-semibold text-slate-200">{tr("Pictures and 3D models (optional)")}</p>
          <p className="mt-0.5 text-[11px] text-slate-400">{tr("With your own fal.ai, OpenAI, OpenRouter, xAI or Meshy key, the builder can make original pictures (about $0.08–0.15 each) and 3D models (about $0.40–0.50 each) for the new app. Keys are stored encrypted on this computer and given only to File Lens's generation tool during a build.")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400">{tr("Saved keys:") + " "}{keys ? (Object.entries(keys).filter(([, v]) => v).map(([k]) => ({ fal: 'fal.ai', openai: 'OpenAI', meshy: 'Meshy', openrouter: 'OpenRouter', xai: 'xAI' } as Record<string, string>)[k] ?? k).join(', ') || 'none') : '…'}</span>
            <select value={keyDraft.provider} onChange={(e) => setKeyDraft({ provider: e.target.value as AssetProvider, key: '' })} disabled={running} className="rounded border border-slate-600 bg-slate-900 px-1 py-1 text-xs text-slate-100">
              <option value="fal">{tr("fal.ai (pictures and 3D)")}</option><option value="openai">{tr("OpenAI (pictures)")}</option><option value="openrouter">{tr("OpenRouter (pictures)")}</option><option value="xai">{tr("xAI / Grok (pictures)")}</option><option value="meshy">{tr("Meshy (3D)")}</option>
            </select>
            <input type="password" value={keyDraft.key} onChange={(e) => setKeyDraft({ ...keyDraft, key: e.target.value })} disabled={running} placeholder={tr("API key")} autoComplete="off"
              className="w-56 rounded border border-slate-600 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
            <button disabled={running || !keyDraft.key.trim()} onClick={async () => { const r = await api.assetSetKey(keyDraft.provider, keyDraft.key); if (r.ok) { setKeys(r.result); setKeyDraft({ ...keyDraft, key: '' }); } else setError(r.error); }}
              className="rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:bg-slate-800 disabled:opacity-40">{tr("Save key")}</button>
            {keys?.[keyDraft.provider] && <button disabled={running} onClick={async () => { const r = await api.assetSetKey(keyDraft.provider, null); if (r.ok) setKeys(r.result); }} className="rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:bg-slate-800">{tr("Remove key")}</button>}
          </div>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={makeAssets} onChange={(e) => setMakeAssets(e.target.checked)} disabled={running || !keys || !Object.values(keys).some(Boolean)} />{tr("Let the builder make pictures and 3D models with these keys")}</label>
        </div>
        <label className="text-xs text-slate-300 md:col-span-2">{tr("Anything else? (optional)")}<textarea value={notes} onChange={(e) => setNotes(e.target.value)} disabled={running} rows={2} placeholder={tr("For example: keep it simple, dark theme, focus on rooms and chat")}
            className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none" />
        </label>
        <label className="flex items-start gap-2 text-xs text-slate-200 md:col-span-2">
          <input type="checkbox" className="mt-0.5" checked={permission} onChange={(e) => setPermission(e.target.checked)} disabled={running} />
          <span><span className="font-semibold">{tr("Permission Given")}</span>{" " + tr("— I own this or have the owner's permission to copy it exactly (look and words). The builder is told so, and it is written in the build's REQUEST.json.")}</span>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!running ? (
          <button onClick={start} disabled={!!nameProblem || !folder || !claude?.ok}
            className="rounded bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40">{tr("Start building")}</button>
        ) : (
          <button onClick={stop} className="rounded bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-500">{tr("Stop")}</button>
        )}
        {status !== 'idle' && folder && (
          <button onClick={() => api.builderOpenFolder(folder)} className="rounded border border-slate-600 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-800">{tr("Open folder")}</button>
        )}
        {nameProblem && !running && <span className="text-[11px] text-amber-300">{nameProblem}</span>}
        <span className="text-[11px] text-slate-400">
          {status === 'running' && 'Building…'}
          {status === 'done' && 'Finished.'}
          {status === 'failed' && 'The build ended with an error.'}
          {status === 'stopped' && 'Stopped.'}
          {result && ` ${result.turns ?? '?'} steps · ${result.durationMs ? Math.round(result.durationMs / 60000) : '?'} min${result.costUsd !== undefined ? ` · cost estimate $${result.costUsd.toFixed(2)}` : ''}`}
        </span>
      </div>
      {error && <p className="mt-2 rounded bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</p>}

      {status === 'done' && folder && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded border border-emerald-700/60 bg-emerald-950/30 px-3 py-2 text-xs">
          <span className="font-semibold text-emerald-300">{tr("Your copy is built.")}</span>
          <button className="rounded bg-emerald-500 px-3 py-1 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40" disabled={opened?.busy} onClick={() => void openCopy()}>{opened?.busy ? tr("Starting it…") : tr("Open it in the browser")}</button>
          {opened?.url && <span className="text-slate-300">{tr("Opened at") + " "}<span className="select-text font-mono">{opened.url}</span>{" " + tr("(runs while File Lens is open)")}</span>}
          {opened?.error && <span className="select-text text-amber-300">{opened.error}</span>}
        </div>
      )}
      {status !== 'idle' && folder && <BuildProgress folder={folder} running={running} startedAt={startedAt} steps={steps} original={original?.[0]?.desktop} saves={log.filter((l) => l.kind === 'tool' && /^(Edit|Write|MultiEdit|apply_patch|file_change|search_replace|write)\b/i.test(l.text)).length} />}

      {log.length > 0 && (
        <div className="mt-3 max-h-80 overflow-y-auto rounded border border-slate-700 bg-slate-950 p-2 font-mono text-[11px] leading-5">
          {log.map((l, i) => (
            <div key={i} className={
              l.kind === 'tool' ? 'text-slate-500' : l.kind === 'error' ? 'text-red-300' : l.kind === 'result' ? 'text-emerald-300' : l.kind === 'info' ? 'text-cyan-300' : 'whitespace-pre-wrap text-slate-200'
            }>
              {l.kind === 'tool' ? `› ${l.text}` : l.text}
            </div>
          ))}
          <div ref={logEnd} />
        </div>
      )}
      <RebuildCheck initialFolder={folder} original={original} />
    </Card>
  );
}
