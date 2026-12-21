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
import { PlateTabs } from '../../app/Workbench';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { electronEvidence } from './electronEvidence';
import type { ElectronAppReport } from '../../../electron/electronInspect';

const sev = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' } as const;

export function ElectronAppInspection({ target, onEvidence }: { target: TargetRef; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: ElectronAppReport }>({ loading: true });
  const [tab, setTab] = useState<'findings' | 'files' | 'ipc' | 'fuses'>('findings');
  useEffect(() => {
    let alive = true;
    const api = window.electron;
    const run = api && target.path ? api.electronAppInspect(target.path) : Promise.resolve({ ok: false as const, error: 'Electron app inspection needs the desktop app and a folder or app.asar opened from disk.' });
    run.then((x) => {
      if (!alive) return;
      if (!x.ok) { setState({ loading: false, error: x.error }); return; }
      setState({ loading: false, r: x.result });
      onEvidence(electronEvidence(target, x.result));
    });
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the Electron app…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const p = r.packageJson;
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{p?.productName ?? p?.name ?? 'Electron app'} {p?.version && <span className="text-xs font-normal text-slate-400">{p.version}</span>}</h3>
      {p?.description && <p className="text-xs text-slate-400">{p.description}</p>}
      <ul className="mt-2 text-xs text-slate-300">
        <li>Electron {r.electronVersion ?? '?'}{" " + tr("· Chromium") + " "}{r.chromeVersion ?? '?'}{" " + tr("· program") + " "}{r.binary ?? 'not found'}</li>
        <li>{tr("Code:") + " "}{r.asarPath ?? r.appFolder} · {r.files.toLocaleString()}{" " + tr("files (")}{(r.totalBytes / 1024 / 1024).toFixed(1)}{" " + tr("MB) · main") + " "}{p?.main ?? '?'} · {p?.dependencies.length ?? 0}{" " + tr("dependencies ·") + " "}{r.nativeModules.length}{" " + tr("native modules")}</li>
        <li>{tr("Scanned") + " "}{r.code.scannedFiles.toLocaleString()}{" " + tr("of the app's own JavaScript files (")}{(r.code.scannedBytes / 1024 / 1024).toFixed(1)}{" " + tr("MB, node_modules left out)")}</li>
      </ul>
      <PlateTabs plate="case-inspect" active={tab} select={setTab} items={(['findings', 'files', 'ipc', 'fuses'] as const).map((t) => ({ id: t, label: t === 'findings' ? `Findings (${r.findings.length})` : t === 'files' ? 'Contents' : t === 'ipc' ? `IPC channels (${r.code.ipcChannels.length})` : 'Fuses' }))} />
      {tab === 'findings' && (
        <ul className="mt-3 space-y-2">{r.findings.map((f) => (
          <li key={f.id} className="rounded border border-slate-700/60 p-3 text-xs">
            <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev[f.severity]}`}>{f.severity}</span><span className="font-semibold text-slate-100">{f.title}</span></div>
            <p className="mt-1 text-slate-400">{f.detail}</p>
            {f.locations.length > 0 && <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{f.locations.join(' · ')}</p>}
          </li>))}</ul>
      )}
      {tab === 'files' && (
        <table className="mt-3 w-full text-left text-xs"><thead className="text-slate-400"><tr><th className="py-1">{tr("Top folder")}</th><th>{tr("Files")}</th><th>{tr("Size")}</th></tr></thead>
          <tbody>{r.topLevel.slice(0, 40).map((t) => <tr key={t.name} className="border-t border-slate-800 text-slate-200"><td className="py-1 font-mono">{t.name}</td><td>{t.files.toLocaleString()}</td><td>{(t.bytes / 1024).toFixed(0)} KB</td></tr>)}</tbody></table>
      )}
      {tab === 'ipc' && (
        <div className="mt-3 text-xs text-slate-300">
          <p className="text-slate-400">{tr("Messages the app's main process answers (ipcMain). Each is a door from the window into the rest of the computer.")}</p>
          <ul className="mt-1 font-mono text-[11px]">{r.code.ipcChannels.map((c) => <li key={c}>{c}</li>)}</ul>
          {r.code.remoteUrls.length > 0 && <p className="mt-2">{tr("Remote pages loaded:") + " "}{r.code.remoteUrls.join(', ')}</p>}
        </div>
      )}
      {tab === 'fuses' && (
        <table className="mt-3 text-left text-xs"><tbody>{(r.fuses?.fuses ?? []).map((f) => <tr key={f.name} className="border-t border-slate-800"><td className="py-1 pr-4 text-slate-300">{f.name}</td><td className={f.state === 'enabled' ? 'text-amber-300' : 'text-slate-400'}>{f.state}</td></tr>)}</tbody></table>
      )}
      {r.warnings.length > 0 && <p className="mt-2 text-[10px] text-amber-300">{r.warnings.join(' ')}</p>}
    </Card>
  );
}
