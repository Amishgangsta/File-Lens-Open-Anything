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
import { useEffect, useMemo, useState } from 'react';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { readDeviceTree, summarise, toDts, type DeviceTree } from '../../core/devicetree';
import { deviceTreeEvidence } from './deviceTreeEvidence';

/** The device tree view used by the .dtb screen and by firmware images that contain DTBs. */
export function DeviceTreePanel({ t }: { t: DeviceTree }) {
  const [tab, setTab] = useState<'summary' | 'source'>('summary');
  const [q, setQ] = useState('');
  const s = useMemo(() => summarise(t), [t]);
  const dts = useMemo(() => toDts(t), [t]);
  const shown = useMemo(() => { if (!q) return dts; const lq = q.toLowerCase(); return dts.split('\n').filter((l) => l.toLowerCase().includes(lq)).join('\n'); }, [dts, q]);
  return (
    <div className="mt-3 text-xs text-slate-300">
      <div className="flex items-center gap-1">
        {(['summary', 'source'] as const).map((k) => <button key={k} onClick={() => setTab(k)} className={`rounded px-2 py-1 ${tab === k ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`}>{k === 'summary' ? (t.overlay ? 'What it changes' : 'Hardware') : `Source (.dts, ${dts.split('\n').length.toLocaleString()} lines)`}</button>)}
        {tab === 'source' && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Show lines containing…")} className="ml-auto w-64 rounded bg-slate-900 px-2 py-1" />}
      </div>
      {tab === 'summary' && <div className="mt-2 space-y-3">
        <div className="rounded border border-slate-700/60 p-3 leading-5">
          {s.model && <div><span className="text-slate-500">{tr("Board:")}</span> <span className="text-slate-100">{s.model}</span></div>}
          {s.compatible && <div><span className="text-slate-500">{tr("Compatible:")}</span> <span className="font-mono">{s.compatible}</span></div>}
          {s.cpus.length > 0 && <div><span className="text-slate-500">{tr("CPUs:")}</span> {s.cpus.length} × {[...new Set(s.cpus.map((c) => c.compatible ?? '?'))].join(', ')}</div>}
          {s.memory.map((m) => <div key={m.path}><span className="text-slate-500">{tr("Memory") + " "}{m.path}:</span> <span className="font-mono">{tr("reg") + " "}{m.reg}</span></div>)}
          {s.bootargs && <div><span className="text-slate-500">{tr("Boot arguments:")}</span> <span className="font-mono">{s.bootargs}</span></div>}
          {s.stdout && <div><span className="text-slate-500">{tr("Console:")}</span> <span className="font-mono">{s.stdout}</span></div>}
          <div><span className="text-slate-500">{tr("Tree:")}</span> v{t.header.version}, {t.nodeCount}{" " + tr("nodes,") + " "}{t.propCount}{" " + tr("properties,") + " "}{t.labels.size}{" " + tr("labels")}{t.reservations.length ? `, ${t.reservations.length} reserved memory ranges` : ''}</div>
        </div>
        {s.fragments.length > 0 && <table className="w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Fragment")}</th><th className="text-left">{tr("Changes")}</th><th className="text-left">{tr("Sets")}</th><th className="text-left">{tr("Adds")}</th></tr></thead>
          <tbody>{s.fragments.map((f) => <tr key={f.name} className="border-t border-slate-800 align-top"><td className="py-0.5 pr-3 font-mono">{f.name}</td><td className="pr-3 font-mono text-slate-100">{f.target}</td><td className="pr-3 font-mono">{f.props.join(', ')}</td><td className="font-mono">{f.nodes.join(', ')}</td></tr>)}</tbody></table>}
        {s.overrides.length > 0 && <p><span className="text-slate-500">{tr("Parameters you can set (__overrides__):")}</span> <span className="font-mono">{s.overrides.join(', ')}</span></p>}
        {s.devices.length > 0 && <table className="w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Device")}</th><th className="text-left">{tr("Compatible")}</th><th className="text-left">{tr("Status")}</th></tr></thead>
          <tbody>{s.devices.map((d) => <tr key={d.path} className="border-t border-slate-800"><td className="py-0.5 pr-3 font-mono">{d.path}</td><td className="pr-3 font-mono text-slate-100">{d.compatible}</td><td className={d.status === 'okay' || d.status === 'ok' ? 'text-emerald-400' : 'text-slate-500'}>{d.status}</td></tr>)}</tbody></table>}
        {s.aliases.length > 0 && <p><span className="text-slate-500">{tr("Aliases:")}</span> <span className="font-mono">{s.aliases.map(([k, v]) => `${k} → ${v}`).join(' · ')}</span></p>}
      </div>}
      {tab === 'source' && <pre className="mt-2 max-h-[70vh] overflow-auto rounded bg-slate-950 p-3 font-mono text-[11px] leading-4 text-slate-200">{shown}</pre>}
      {t.notes.map((n) => <p key={n} className="mt-2 text-amber-300">{n}</p>)}
    </div>
  );
}

export function DeviceTreeInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; t?: DeviceTree }>({ loading: true });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let b: Uint8Array;
        if (file) b = new Uint8Array(await file.arrayBuffer());
        else { const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!read) throw new Error('The file is not available.'); b = new Uint8Array(read.buffer); }
        const t = readDeviceTree(b);
        if (!alive) return;
        setState({ loading: false, t }); onEvidence(deviceTreeEvidence(target, t));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the device tree…")}</p></Card>;
  if (state.error || !state.t) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const s = summarise(state.t);
  return <Card className="p-5"><h3 className="text-sm font-semibold text-slate-100">{state.t.overlay ? tr("Device tree overlay") : `Device tree${s.model ? `: ${s.model}` : ''}`}</h3><DeviceTreePanel t={state.t} /></Card>;
}
