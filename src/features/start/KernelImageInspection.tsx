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
import { readKernelImage, type KernelImage } from '../../core/kernelImage';
import { appUnpack } from './gpuShared';
import { kernelImageEvidence } from './kernelImageEvidence';


/** Linux kernel images (bzImage, ARM64 Image, zImage, vmlinux) and kernel build configs. */
export function KernelImageInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: KernelImage }>({ loading: true });
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'y' | 'm' | 'n' | 'value'>('all');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let b: Uint8Array;
        if (file) b = new Uint8Array(await file.arrayBuffer());
        else { const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!read) throw new Error('The file is not available.'); b = new Uint8Array(read.buffer); }
        const r = await readKernelImage(b, appUnpack);
        if (!alive) return;
        setState({ loading: false, r }); onEvidence(kernelImageEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const r = state.r;
  const options = useMemo(() => {
    const lq = q.toLowerCase();
    return (r?.config?.options ?? []).filter(([k, v]) => (!lq || k.toLowerCase().includes(lq) || v.toLowerCase().includes(lq)) && (only === 'all' || (only === 'value' ? !['y', 'm', 'n'].includes(v) : v === only)));
  }, [r, q, only]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the kernel (unpacking it can take a few seconds)…")}</p></Card>;
  if (state.error || !r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const b = r.banner, c = r.config;
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{b ? `Linux ${b.version}` : r.format}</h3>
      <p className="mt-1 text-slate-400">{r.format}{r.arch ? ` · ${r.arch}` : ''}{r.compression ? ` · ${r.compression}-compressed${r.payloadSize ? ` (${(r.payloadSize / 1048576).toFixed(1)} MiB` : ''}${r.unpackedSize ? ` → ${(r.unpackedSize / 1048576).toFixed(1)} MiB)` : r.payloadSize ? ')' : ''}` : ''}</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {b && <div className="rounded border border-slate-700/60 p-3 leading-5">
          <p className="font-semibold text-slate-200">{tr("Who built it")}</p>
          <div><span className="text-slate-500">{tr("Version:")}</span> <span className="font-mono">{b.version}</span> {b.build && <span className="font-mono text-slate-400">{b.build}</span>}</div>
          {b.date && <div><span className="text-slate-500">{tr("Built:")}</span> {b.date}</div>}
          {b.builder && <div><span className="text-slate-500">{tr("By:")}</span> <span className="font-mono">{b.builder}</span></div>}
          {b.compiler && <div><span className="text-slate-500">{tr("Compiler:")}</span> {b.compiler}</div>}
          {b.linker && <div><span className="text-slate-500">{tr("Linker:")}</span> {b.linker}</div>}
          <p className="mt-1 break-all font-mono text-[11px] text-slate-500">{b.text}</p>
        </div>}
        {r.facts.length > 0 && <div className="rounded border border-slate-700/60 p-3 leading-5">
          <p className="font-semibold text-slate-200">{tr("Image header")}</p>
          {r.facts.map(([k, v]) => <div key={k}><span className="text-slate-500">{k}:</span> {v}</div>)}
        </div>}
      </div>
      {c && <div className="mt-3 rounded border border-slate-700/60 p-3">
        <p className="font-semibold text-slate-200">{tr("Build configuration") + " "}{c.header ? `· ${c.header}` : ''}</p>
        <p className="text-slate-400">{c.source}: {c.counts.y.toLocaleString()}{" " + tr("built in,") + " "}{c.counts.m.toLocaleString()}{" " + tr("as modules,") + " "}{c.counts.off.toLocaleString()}{" " + tr("off,") + " "}{c.counts.value.toLocaleString()}{" " + tr("with values.")}</p>
        <table className="mt-2 w-full text-[11px]"><tbody>{c.security.map((x) => <tr key={x.option} className="border-t border-slate-800"><td className="w-6">{x.good === undefined ? <span className="text-slate-500">·</span> : x.good ? <span className="text-emerald-400">✓</span> : <span className="text-amber-300">!</span>}</td><td className="w-80 pr-3">{x.label}</td><td className="font-mono text-slate-400">{x.option}={x.value}</td></tr>)}</tbody></table>
        <div className="mt-3 flex items-center gap-1">
          {(['all', 'y', 'm', 'n', 'value'] as const).map((k) => <button key={k} onClick={() => setOnly(k)} className={`rounded px-2 py-1 ${only === k ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`}>{k === 'all' ? tr("All") : k === 'y' ? tr("Built in") : k === 'm' ? tr("Modules") : k === 'n' ? tr("Off") : tr("Values")}</button>)}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filter options…")} className="ml-auto w-56 rounded bg-slate-900 px-2 py-1" />
        </div>
        <table className="mt-2 w-full font-mono text-[11px]"><tbody>{options.slice(0, 2000).map(([k, v]) => <tr key={k} className="border-t border-slate-800"><td className="py-0.5 pr-3 text-slate-200">{k}</td><td className="break-all text-slate-400">{v}</td></tr>)}</tbody></table>
        {options.length > 2000 && <p className="text-slate-500">{tr("Showing 2,000 of") + " "}{options.length.toLocaleString()}{tr("; filter to see others.")}</p>}
      </div>}
      {r.notes.map((n) => <p key={n} className="mt-2 text-amber-300">{n}</p>)}
    </Card>
  );
}
