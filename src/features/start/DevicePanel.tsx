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
import { Card } from '../../components/Card';
import { FromInside, useCleanRoom } from '../../app/CleanRoom';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { AdbDevice, AppRecord, DeviceInfo, InstalledApp } from '../../core/androidDevice';
import type { DeviceRun } from '../../../electron/adb';
import type { FridaTools, TraceableCopy, TraceEvent } from '../../../electron/fridaGadget';

const btn = 'rounded border border-slate-600 px-2 py-1 text-[11px] font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-40';
const warnBtn = 'rounded bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-40';
const sev: Record<string, string> = { high: 'text-red-300', medium: 'text-amber-300', low: 'text-yellow-200', info: 'text-slate-400' };

/** Seen inside the app while it ran, so not shown in Clean room. */
const TRACED = 'Frida trace';

/** The evidence target for an app on a phone: package name and version stand in for a file hash. */
function appRef(pkg: string, version: string | undefined, serial: string): TargetRef {
  return { name: pkg, kind: 'file', sha256: `android-app:${pkg}@${version ?? '?'}`, path: `adb://${serial}/${pkg}` };
}

/** A connected Android phone: details, installed apps, copying an app to inspect it, and "run and watch". */
export function DevicePanel({ onOpenApk }: { onOpenApk: (t: { path: string }) => void }) {
  const api = window.electron;
  const [found, setEvidence] = useState<Evidence[]>([]);
  const evidence = useCleanRoom() ? found.filter((e) => !e.source.endsWith(TRACED)) : found;
  const onAddEvidence = (e: Evidence[]) => setEvidence((prev) => [...prev, ...e.filter((x) => !prev.some((p) => p.id === x.id))]);
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<AdbDevice[] | null>(null);
  const [adb, setAdb] = useState<string | null | undefined>(undefined);
  const [serial, setSerial] = useState<string | null>(null);
  const [info, setInfo] = useState<(DeviceInfo & { storage?: string }) | null>(null);
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [system, setSystem] = useState(false);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<AppRecord | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(30);
  const [explore, setExplore] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [run, setRun] = useState<DeviceRun | null>(null);
  const [frida, setFrida] = useState<FridaTools | null>(null);
  const [gadget, setGadget] = useState<boolean | null>(null);
  const [copy, setCopy] = useState<(TraceableCopy & { originals: string[] }) | null>(null);
  const [trace, setTrace] = useState(false);
  const [progress, setProgress] = useState('');

  useEffect(() => api?.onDeviceProgress((p) => setProgress(p.stage)), [api]);
  if (!api) return null;

  const call = async <T,>(label: string, fn: () => Promise<{ ok: true; result: T } | { ok: false; error: string }>): Promise<T | null> => {
    setBusy(label); setError(null);
    try { const r = await fn(); if (!r.ok) { setError(r.error); return null; } return r.result; } finally { setBusy(null); }
  };
  const refresh = async () => {
    const r = await call('Looking for phones…', () => api.deviceList());
    if (!r) return;
    setAdb(r.adb); setDevices(r.devices);
    const ready = r.devices.filter((d) => d.state === 'device');
    if (ready.length && (!serial || !ready.some((d) => d.serial === serial))) void choose(ready[0].serial);
  };
  const choose = async (s: string) => {
    setSerial(s); setSelected(null); setRun(null); setShot(null);
    const i = await call('Reading the phone…', () => api.deviceInfo(s));
    if (i) setInfo(i);
    await loadApps(s, system);
  };
  const loadApps = async (s: string, sys: boolean) => {
    const a = await call('Listing apps…', () => api.deviceApps(s, sys));
    if (a) setApps(a);
  };
  const details = async (pkg: string) => {
    setRun(null); setGadget(null); setCopy((c) => (c?.package === pkg ? c : null));
    const r = await call('Reading the app…', () => api.deviceApp(serial!, pkg));
    if (!r) return;
    setSelected(r);
    const g = await api.deviceHasGadget(serial!, pkg);
    if (g.ok) { setGadget(g.result); setTrace(g.result); }
    if (!frida) { const t = await api.deviceFridaTools(); if (t.ok) setFrida(t.result); }
  };
  /** Installs files; if the app is installed with another signature, asks before removing it (and its data). */
  const installFiles = async (pkg: string, files: string[], what: string): Promise<boolean> => {
    let r = await api.deviceInstallReplacing({ serial: serial!, pkg, files, confirmed: true });
    if (!r.ok && r.error.startsWith('REPLACE_NEEDED')) {
      if (!window.confirm(`${pkg} is installed on the phone with a different signature, so Android will not update it. To install ${what}, File Lens must first remove the installed app, which DELETES ITS DATA on the phone (sign-ins, settings, files). Continue?`)) return false;
      setBusy('Removing the installed app and installing…');
      try { r = await api.deviceInstallReplacing({ serial: serial!, pkg, files, replace: true, confirmed: true }); } finally { setBusy(null); }
    }
    if (!r.ok) { setError(r.error.replace(/^REPLACE_NEEDED: /, '')); return false; }
    setGadget(r.result.traceable); setTrace(r.result.traceable);
    return true;
  };
  const makeCopy = async (src: { pkg?: string; files?: string[] }) => {
    setProgress('');
    const c = await call('Making the traceable copy…', () => api.deviceMakeTraceable({ serial: serial!, ...src }));
    if (c) setCopy(c);
    return c;
  };
  const installCopy = async () => {
    if (!copy || !window.confirm(`Install the traceable copy of ${copy.package} on the phone? It waits at startup until File Lens attaches, so while it is installed the app only starts from "Run and watch" with tracing on.`)) return;
    setBusy('Installing the traceable copy…');
    try { if (await installFiles(copy.package, copy.files, 'the traceable copy')) await loadApps(serial!, system); } finally { setBusy(null); }
  };
  const restoreOriginal = async () => {
    if (!copy || !window.confirm(`Put the original ${copy.package} back on the phone? This removes the traceable copy and its data.`)) return;
    setBusy('Installing the original…');
    try { await installFiles(copy.package, copy.originals, 'the original'); } finally { setBusy(null); }
  };
  const traceApkFile = async () => {
    const files = await api.devicePickApks();
    if (!files.length) return;
    const c = await makeCopy({ files });
    if (!c || !window.confirm(`Install the traceable copy of ${c.package} on the phone? It waits at startup until File Lens attaches.`)) return;
    setBusy('Installing the traceable copy…');
    try { if (await installFiles(c.package, c.files, 'the traceable copy')) { await loadApps(serial!, system); await details(c.package); } } finally { setBusy(null); }
  };
  const pull = async (pkg: string) => {
    const r = await call('Copying the app from the phone…', () => api.devicePull(serial!, pkg));
    if (!r) return;
    onAddEvidence([makeEvidence(appRef(pkg, r.record.versionName, serial!), 'device-pull', `Copied ${r.files.length} APK file(s) of ${pkg} ${r.record.versionName ?? ''} from the phone to ${r.dir}`, `adb pull (pm path ${pkg})`)]);
    onOpenApk({ path: r.base });
  };
  const watch = async () => {
    if (!selected) return;
    setRun(null); setProgress('');
    const r = await call('Running the app on the phone…', () => api.deviceObserve({ serial: serial!, pkg: selected.name, seconds, explore, trace: trace && !!gadget, confirmed }));
    if (!r) return;
    setRun(r);
    const ref = appRef(r.pkg, r.versionName, r.serial);
    const src = `run and watch on ${info?.model ?? r.serial} (Android ${info?.android ?? '?'}), ${r.seconds} s${r.explore ? `, ${r.explore} random taps` : ''}`;
    const ev = [makeEvidence(ref, 'runtime', `Ran ${r.pkg}: ${r.windows.length} window(s), ${r.connections.length} network connection(s), ${r.crashes.length} crash(es), ${r.filesChanged.own.length} file(s) changed in its own storage folder`, src)];
    for (const c of r.connections) ev.push(makeEvidence(ref, 'runtime', `Network: ${c.proto} ${c.remote}:${c.port}${c.hostname ? ` (reverse name ${c.hostname})` : ''}${c.note ? ` — ${c.note}` : ''}, first seen at ${c.firstSeen} s`, `${src}; /proc/net socket tables, owner uid ${r.uid}`));
    for (const w of r.windows) ev.push(makeEvidence(ref, 'runtime', `Window shown: ${w}`, `${src}; dumpsys window`));
    for (const c of r.crashes) ev.push(makeEvidence(ref, 'runtime', `Crash: ${c.split('\n').slice(0, 3).join(' | ')}`, `${src}; logcat`));
    for (const e of r.trace?.events ?? []) {
      const where = e.stack[0] ? ` from ${e.stack[0]}` : e.caller ? ` (called from ${e.caller})` : '';
      ev.push(makeEvidence(ref, 'runtime', `${e.kind}: ${e.api} ${e.detail}${e.value ? ` [${e.value}]` : ''} ×${e.count}, first at ${(e.first / 1000).toFixed(1)} s${where}`, `${src}; ${TRACED}`));
    }
    onAddEvidence(ev);
  };
  const uninstall = async (pkg: string) => {
    if (!window.confirm(`Remove ${pkg} and its data from the phone?`)) return;
    if (await call('Removing…', () => api.deviceUninstall(serial!, pkg, true)) !== null) { setSelected(null); await loadApps(serial!, system); }
  };
  const install = async () => {
    const files = await api.devicePickApks();
    if (!files.length || !window.confirm(`Install ${files.length} APK file(s) on the phone?`)) return;
    if (await call('Installing…', () => api.deviceInstall(serial!, files, true)) !== null) await loadApps(serial!, system);
  };
  const shown = apps.filter((a) => !filter || a.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{tr("Android phone")}</h3>
          <p className="text-xs text-slate-400">{tr("A phone connected by USB with USB debugging on: its apps, copying an app here to inspect it, and running an app while File Lens watches.")}</p>
        </div>
        <button className={btn} onClick={() => { setOpen(true); void refresh(); }} disabled={!!busy}>{open ? tr("Refresh") : tr("Look for a phone")}</button>
      </div>
      {busy && <p className="mt-2 text-xs text-slate-400">{busy}{progress && busy.startsWith('Running') ? ` ${progress}` : ''}</p>}
      {error && <p className="mt-2 rounded bg-red-950/40 px-2 py-1 text-xs text-red-300">{error}</p>}
      {open && adb === null && <p className="mt-2 text-xs text-amber-300">{tr("ADB was not found. Install Android platform-tools (adb) and try again.")}</p>}
      {open && devices && devices.length === 0 && <p className="mt-2 text-xs text-slate-400">{tr("No phone found. Connect it by USB, turn on USB debugging (Settings → Developer options) and allow this computer on the phone.")}</p>}
      {devices && devices.filter((d) => d.state !== 'device').map((d) => <p key={d.serial} className="mt-2 text-xs text-amber-300">{d.serial}: {d.state === 'unauthorized' ? tr("waiting for you to allow this computer on the phone") : d.state}</p>)}
      {devices && devices.filter((d) => d.state === 'device').length > 1 && (
        <div className="mt-2 flex gap-2 text-xs">{devices.filter((d) => d.state === 'device').map((d) => <button key={d.serial} className={btn} onClick={() => void choose(d.serial)}>{d.model ?? d.serial}{d.serial === serial ? ' ✓' : ''}</button>)}</div>
      )}
      {info && serial && (
        <div className="mt-3 space-y-3 text-xs text-slate-300">
          <p><span className="font-semibold text-slate-100">{info.manufacturer} {info.model}</span>{" " + tr("· Android") + " "}{info.android}{" " + tr("(API") + " "}{info.sdk}{tr(") · security patch") + " "}{info.securityPatch} · {info.abis.join(', ')} · {info.rooted ? tr("rooted") : tr("not rooted")}{info.storage ? ` · ${info.storage}` : ''}</p>
          <ul>{info.findings.map((f, i) => <li key={i} className={sev[f.severity]}>{f.title} — <span className="text-slate-400">{f.detail}</span></li>)}</ul>
          <div className="flex flex-wrap items-center gap-2">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={tr("Filter apps")} className="w-48 rounded bg-slate-900 px-2 py-1 text-slate-100" />
            <label className="flex items-center gap-1"><input type="checkbox" checked={system} onChange={(e) => { setSystem(e.target.checked); void loadApps(serial, e.target.checked); }} />{" " + tr("system apps")}</label>
            <button className={btn} onClick={install} disabled={!!busy}>{tr("Install an APK…")}</button>
            <button className={btn} onClick={() => void traceApkFile()} disabled={!!busy}>{tr("Install a traceable copy of an APK…")}</button>
            <button className={btn} onClick={async () => { const s = await call('Taking a screenshot…', () => api.deviceScreenshot(serial)); if (s) setShot(s); }} disabled={!!busy}>{tr("Screenshot")}</button>
            <span className="text-slate-500">{shown.length}{" " + tr("of") + " "}{apps.length} {system ? tr("system") : tr("installed")}{" " + tr("apps")}</span>
          </div>
          {shot && <img src={shot} alt={tr("Phone screen")} className="max-h-96 rounded border border-slate-700" />}
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <ul className="max-h-96 overflow-y-auto rounded border border-slate-700/60 font-mono text-[11px]">
              {shown.map((a) => (
                <li key={a.name}><button className={`w-full px-2 py-1 text-left hover:bg-slate-800 ${selected?.name === a.name ? 'bg-slate-800 text-cyan-300' : ''}`} onClick={() => void details(a.name)}>{a.name}<span className="text-slate-500">{" " + tr("uid") + " "}{a.uid}{a.installer ? ` · from ${a.installer}` : " " + tr("· sideloaded")}</span></button></li>
              ))}
            </ul>
            {selected && (
              <div className="space-y-2">
                <p className="font-mono text-sm text-slate-100">{selected.name} <span className="text-slate-400">{selected.versionName} ({selected.versionCode})</span></p>
                <p>{tr("Target SDK") + " "}{selected.targetSdk}{" " + tr("· min SDK") + " "}{selected.minSdk} · {selected.primaryCpuAbi ?? 'no native code'}{" " + tr("· installed") + " "}{selected.firstInstall}{" " + tr("· updated") + " "}{selected.lastUpdate} · {selected.splits.length}{" " + tr("APK part(s)")}{selected.debuggable ? " " + tr("· DEBUGGABLE") : ''}{selected.allowBackup ? " " + tr("· backup allowed") : ''}</p>
                <p><span className="text-slate-400">{tr("Permissions granted (")}{selected.granted.length}):</span> {selected.granted.map((p) => p.replace('android.permission.', '')).join(', ') || 'none'}</p>
                {selected.denied.length > 0 && <p><span className="text-slate-400">{tr("Denied:")}</span> {selected.denied.map((p) => p.replace('android.permission.', '')).join(', ')}</p>}
                <div className="flex flex-wrap gap-2">
                  <button className={btn} onClick={() => void pull(selected.name)} disabled={!!busy}>{tr("Copy to this computer and inspect")}</button>
                  <button className={btn} onClick={() => void uninstall(selected.name)} disabled={!!busy}>{tr("Remove from phone…")}</button>
                </div>
                <div className="space-y-2 rounded border border-amber-800/50 p-2">
                  <p className="text-amber-200">{tr("Run and watch starts the app on the phone. File Lens records its screens, the network connections it opens, its log, crashes and files it changes on shared storage. Random taps press things inside the app at random, which can change its settings or data.")}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label>{tr("Seconds") + " "}<input type="number" min={5} max={300} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} className="ml-1 w-16 rounded bg-slate-900 px-2 py-1 text-slate-100" /></label>
                    <label>{tr("Random taps") + " "}<input type="number" min={0} max={2000} value={explore} onChange={(e) => setExplore(Number(e.target.value))} className="ml-1 w-20 rounded bg-slate-900 px-2 py-1 text-slate-100" /></label>
                    <label className={`flex items-center gap-1 ${gadget ? '' : 'opacity-50'}`} title={gadget ? '' : 'Install the traceable copy first'}><input type="checkbox" checked={trace && !!gadget} disabled={!gadget} onChange={(e) => setTrace(e.target.checked)} />{" " + tr("trace with Frida")}</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{" " + tr("start this app on the phone")}</label>
                    <button className={warnBtn} disabled={!confirmed || !!busy} onClick={() => void watch()}>{busy?.startsWith('Running') ? tr("Running…") : tr("Run and watch")}</button>
                  </div>
                </div>
                <div className="space-y-2 rounded border border-slate-700/60 p-2">
                  <p className="font-semibold text-slate-200">{tr("Trace with Frida") + " "}{gadget ? <span className="text-emerald-300">{tr("— the traceable copy is installed")}</span> : gadget === false ? <span className="text-slate-400">{tr("— the installed app is not traceable")}</span> : null}</p>
                  <p className="text-slate-400">The phone is not rooted, so File Lens traces a copy of the app with the Frida gadget added and signed with a File Lens key. Tracing reports every network request (with its address), DNS lookup and connection, files read and written, commands, code loaded at run time, encryption (with keys), device and personal data read, WebView use and messages to other apps, each with where in the app&apos;s code it came from. Making the copy changes nothing on the phone. Installing it replaces the app: Android only accepts a differently signed app after the installed one is removed, which deletes its data.</p>
                  {frida && frida.missing.length > 0 && <p className="text-amber-300">{tr("Missing:") + " "}{frida.missing.join('; ')}.</p>}
                  {frida && !frida.missing.length && <p className="text-[10px] text-slate-500">Frida {frida.frida}{" " + tr("(Python:") + " "}{frida.python})</p>}
                  <div className="flex flex-wrap gap-2">
                    <button className={btn} disabled={!!busy || !!frida?.missing.length} onClick={() => void makeCopy({ pkg: selected.name })}>{tr("Make a traceable copy")}</button>
                    <button className={btn} disabled={!!busy || copy?.package !== selected.name} onClick={() => void installCopy()}>{tr("Install the traceable copy…")}</button>
                    <button className={btn} disabled={!!busy || copy?.package !== selected.name || !gadget} onClick={() => void restoreOriginal()}>{tr("Put the original back…")}</button>
                  </div>
                  {copy?.package === selected.name && <p className="break-all text-[10px] text-slate-400">{tr("Traceable copy (")}{copy.files.length}{" " + tr("file(s), gadget") + " "}{copy.gadgetVersion}{" " + tr("for") + " "}{copy.abi}{tr(", loaded from") + " "}{copy.startClass}): {copy.dir}{copy.notes.map((n) => ` ${n}`)}</p>}
                </div>
              </div>
            )}
          </div>
          {run && <RunReport run={run} />}
          {evidence.length > 0 && (
            <div className="rounded border border-slate-700/60 p-2">
              <div className="flex items-center justify-between"><p className="font-semibold text-slate-200">{tr("Phone evidence (")}{evidence.length})</p>
                <button className={btn} onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 1)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = 'phone-evidence.json'; a.click(); URL.revokeObjectURL(url); }}>{tr("Export JSON")}</button></div>
              <ul className="mt-1 max-h-48 overflow-y-auto font-mono text-[10px] text-slate-400">{evidence.map((e) => <li key={e.id}>{e.id} — {e.observation}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function RunReport({ run }: { run: DeviceRun }) {
  const list = (title: string, items: string[], empty = 'none') => (
    <div className="rounded border border-slate-700/60 p-2"><p className="font-semibold text-slate-200">{title} ({items.length})</p>
      {items.length ? <ul className="mt-1 max-h-48 overflow-y-auto break-all font-mono text-[10px] text-slate-400">{items.slice(0, 300).map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-[10px] text-slate-500">{empty}</p>}</div>
  );
  return (
    <div className="space-y-3">
      <p className="text-slate-200">{tr("Watched") + " "}{run.pkg} {run.versionName}{" " + tr("for") + " "}{run.seconds} s{run.explore ? ` with ${run.explore} random taps` : ''}{tr(". Saved in") + " "}<span className="font-mono">{run.folder}</span>.</p>
      {run.notes.map((n, i) => <p key={i} className="text-[10px] text-slate-500">{n}</p>)}
      <div className="flex gap-3 overflow-x-auto pb-2">
        {run.screens.map((s, i) => (
          <figure key={i} className="w-48 shrink-0">
            <img src={s.image} alt={s.window} className="rounded border border-slate-700" />
            <figcaption className="mt-1 text-[10px] text-slate-400">{s.at} s · {s.window.split('/').pop()}<br />{s.ui.texts.slice(0, 6).join(' · ')}</figcaption>
          </figure>
        ))}
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {list('Network connections', run.connections.map((c) => `${c.firstSeen}s  ${c.proto} ${c.remote}:${c.port}${c.hostname ? `  ${c.hostname}` : ''}${c.note ? `  (${c.note})` : ''}`), 'No connections were seen.')}
        {list('Windows shown', run.windows)}
        {list('Crashes and "not responding"', run.crashes.map((c) => c.split('\n').slice(0, 4).join(' | ')), 'No crashes.')}
        {list('Processes', run.processes)}
        {list('Files changed in its own storage folder', run.filesChanged.own)}
        {list('Other files changed on shared storage during the run (any app may have written these)', run.filesChanged.elsewhere)}
        {list('Listening sockets', run.listening)}
        {list(`Warnings and errors in its log (of ${run.appLog.length} lines from the app)`, run.warnings.map((l) => `${l.time} ${l.level} ${l.tag}: ${l.message.split('\n')[0]}`))}
      </div>
      {run.trace && <FromInside><TraceReport events={run.trace.events} errors={run.trace.errors} /></FromInside>}
    </div>
  );
}

const TRACE_KINDS: [string, string][] = [['network', 'Network'], ['command', 'Commands run'], ['code', 'Code loaded at run time'], ['crypto', 'Encryption and hashing'], ['data', 'Device and personal data read'], ['webview', 'WebView'], ['ipc', 'Messages to other apps and the system'], ['file', 'Files'], ['reflection', 'Classes looked up by name'], ['hook-error', 'Trace problems']];

function TraceReport({ events, errors }: { events: TraceEvent[]; errors: string[] }) {
  return (
    <div className="space-y-2">
      <p className="font-semibold text-slate-100">{tr("Frida trace —") + " "}{events.length}{" " + tr("distinct calls")}</p>
      {errors.map((e, i) => <p key={i} className="text-amber-300">{e}</p>)}
      <div className="grid gap-2 md:grid-cols-2">
        {TRACE_KINDS.map(([k, title]) => {
          const items = events.filter((e) => e.kind === k);
          if (!items.length) return null;
          return (
            <div key={k} className="rounded border border-slate-700/60 p-2">
              <p className="font-semibold text-slate-200">{title} ({items.length})</p>
              <ul className="mt-1 max-h-64 overflow-y-auto break-all font-mono text-[10px] text-slate-400">
                {items.slice(0, 400).map((e, i) => (
                  <li key={i} title={e.stack.join('\n')}>
                    <span className="text-slate-300">{e.api}</span> {e.detail}{e.value ? ` [${e.value}]` : ''}{e.count > 1 ? ` ×${e.count}` : ''}
                    {e.stack[0] && <span className="text-slate-500"> ← {e.stack[0]}</span>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
