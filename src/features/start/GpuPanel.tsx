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
import { readGpuCode, type GpuKernel, type GpuReport } from '../../core/gpu';
import { appZstd } from './gpuShared';
import { gpuEvidence } from './gpuEvidence';

const kb = (n?: number) => (n === undefined ? '—' : n.toLocaleString());
const VENDOR = { nvidia: 'NVIDIA', amd: 'AMD' } as const;

function KernelRow({ k }: { k: GpuKernel }) {
  const [open, setOpen] = useState(false);
  const amd = k.vendor === 'amd';
  const visible = k.params.filter((p) => !p.hidden);
  return (
    <>
      <tr className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/40" onClick={() => setOpen(!open)}>
        <td className="py-0.5 pr-2 text-slate-500">{open ? '▾' : '▸'}</td>
        <td className="break-all py-0.5 pr-3 font-mono text-slate-100">{k.demangled}</td>
        <td className="pr-3 text-slate-400">{VENDOR[k.vendor]}</td>
        <td className="pr-3 text-right text-slate-300">{visible.length}</td>
        <td className="text-right text-slate-300">{k.builds.length}</td>
      </tr>
      {open && (
        <tr><td /><td colSpan={4} className="pb-3">
          {k.demangled !== k.name && <p className="break-all font-mono text-[10px] text-slate-500">{k.name}</p>}
          <table className="mt-1 w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">#</th><th className="text-left">{tr("Offset")}</th><th className="text-left">{tr("Size")}</th><th className="text-left">{tr("Type")}</th><th className="text-left">{tr("Name")}</th></tr></thead>
            <tbody>{k.params.map((p) => <tr key={p.index} className={p.hidden ? 'text-slate-500' : 'text-slate-200'}><td>{p.index}</td><td>{p.offset}</td><td>{p.size}</td>
              <td className="font-mono">{[p.type, p.kind, p.pointer ? 'pointer' : ''].filter(Boolean).join(' · ') || '—'}</td><td className="font-mono">{p.name ?? (p.hidden ? '(added by the compiler)' : '')}</td></tr>)}</tbody></table>
          <table className="mt-2 w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("GPU target")}</th>
            {amd ? <><th className="text-right">{tr("SGPRs")}</th><th className="text-right">{tr("VGPRs")}</th><th className="text-right">{tr("AGPRs")}</th></> : <th className="text-right">{tr("Registers")}</th>}
            <th className="text-right">{tr("Shared memory")}</th><th className="text-right">{amd ? tr("Private (scratch)") : tr("Stack")}</th><th className="text-right">{tr("Code bytes")}</th><th className="text-right">{tr("Max threads")}</th>{amd && <th className="text-right">{tr("Wave")}</th>}</tr></thead>
            <tbody>{k.builds.map((b, i) => <tr key={i} className="text-slate-200"><td className="font-mono">{b.target}</td>
              {amd ? <><td className="text-right">{kb(b.sgprs)}</td><td className="text-right">{kb(b.vgprs)}</td><td className="text-right">{kb(b.agprs)}</td></> : <td className="text-right">{kb(b.registers)}</td>}
              <td className="text-right">{kb(b.sharedBytes)}</td><td className="text-right">{kb(amd ? b.privateBytes : b.stackBytes)}</td><td className="text-right">{kb(b.codeBytes)}</td><td className="text-right">{kb(b.maxThreads)}</td>{amd && <td className="text-right">{kb(b.wavefront)}</td>}</tr>)}</tbody></table>
        </td></tr>
      )}
    </>
  );
}

/** GPU code: kernels (with parameters and per-target resources), code objects, and PTX text. */
export function GpuPanel({ r }: { r: GpuReport }) {
  const [view, setView] = useState<'kernels' | 'objects' | 'ptx'>('kernels');
  const [q, setQ] = useState('');
  const ptxObjs = r.objects.filter((o) => o.text);
  const [ptxId, setPtxId] = useState(ptxObjs[0]?.id ?? -1);
  const shown = useMemo(() => { const lq = q.toLowerCase(); return r.kernels.filter((k) => !lq || k.demangled.toLowerCase().includes(lq) || k.name.toLowerCase().includes(lq)); }, [r, q]);
  const cuda = [...new Set(r.objects.map((o) => o.toolkit).filter(Boolean))], isa = [...new Set(r.objects.map((o) => o.ptxVersion).filter(Boolean))];
  const cov = [...new Set(r.objects.map((o) => o.codeObjectVersion).filter(Boolean))];
  const ptx = r.objects.find((o) => o.id === ptxId);
  return (
    <div className="mt-3 space-y-3 text-xs text-slate-300">
      <p>{r.vendors.map((v) => (v === 'nvidia' ? 'NVIDIA CUDA' : 'AMD HIP/ROCm')).join(' + ')} · <span className="text-slate-100">{r.kernels.length}{" " + tr("kernels")}</span>{" " + tr("in") + " "}{r.objects.length}{" " + tr("code objects")}{cuda.length > 0 && <>{" " + tr("· CUDA") + " "}{cuda.join(', ')}</>}{isa.length > 0 && <>{" " + tr("· PTX ISA") + " "}{isa.join(', ')}</>}{cov.length > 0 && <>{" " + tr("· code object v")}{cov.join(', v')}</>}</p>
      <div className="flex flex-wrap gap-1">{r.targets.map((t) => <span key={t} className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300">{t}</span>)}
        {[...new Set(r.objects.filter((o) => o.kind === 'ptx').map((o) => o.target))].map((t) => <span key={t} className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300" title={tr("PTX: compiled for the GPU when the program runs")}>{t}{" " + tr("(PTX)")}</span>)}</div>
      <div className="flex items-center gap-2">
        {([['kernels', `Kernels (${r.kernels.length})`], ['objects', `Code objects (${r.objects.length})`], ...(ptxObjs.length ? [['ptx', `PTX text (${ptxObjs.length})`]] : [])] as [typeof view, string][]).map(([v, label]) =>
          <button key={v} onClick={() => setView(v)} className={`rounded px-2 py-0.5 ${view === v ? 'bg-amber-500 text-slate-950' : 'bg-slate-800'}`}>{label}</button>)}
        {view === 'kernels' && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filter kernels…")} className="ml-auto w-56 rounded bg-slate-900 px-2 py-1" />}
      </div>
      {view === 'kernels' && (
        <table className="w-full text-[11px]"><thead className="text-slate-500"><tr><th /><th className="text-left">{tr("Kernel (click for parameters and per-GPU resources)")}</th><th className="text-left">{tr("Vendor")}</th><th className="text-right">{tr("Params")}</th><th className="text-right">{tr("Builds")}</th></tr></thead>
          <tbody>{shown.slice(0, 1500).map((k) => <KernelRow key={k.vendor + k.name} k={k} />)}</tbody></table>
      )}
      {view === 'objects' && (
        <table className="w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">#</th><th className="text-left">{tr("Kind")}</th><th className="text-left">{tr("Target")}</th><th className="text-left">{tr("Where")}</th><th className="text-right">{tr("Byte")}</th><th className="text-right">{tr("Size")}</th><th className="text-left">{tr("Packed")}</th><th className="text-right">{tr("Kernels")}</th><th className="text-left">{tr("Made with")}</th><th className="text-left">{tr("State")}</th></tr></thead>
          <tbody>{r.objects.map((o) => <tr key={o.id} className="border-t border-slate-800 text-slate-200"><td>{o.id}</td><td>{o.kind.toUpperCase()}{o.relocatable ? " " + tr("(relocatable)") : ''}</td><td className="font-mono">{o.target}</td><td className="break-all font-mono text-slate-400">{o.where}</td>
            <td className="text-right font-mono">{o.offset.toLocaleString()}</td><td className="text-right">{o.size.toLocaleString()}</td><td>{o.compression ? `${o.compression} → ${o.unpackedSize?.toLocaleString()}` : '—'}</td><td className="text-right">{o.kernels}</td>
            <td>{[o.toolkit && `CUDA ${o.toolkit}`, o.ptxVersion && `PTX ${o.ptxVersion}`, o.codeObjectVersion && `v${o.codeObjectVersion}`].filter(Boolean).join(' · ')}</td>
            <td className={o.decoded ? 'text-emerald-300' : 'text-amber-300'}>{o.decoded ? tr("read") : o.error ?? 'not read'}</td></tr>)}</tbody></table>
      )}
      {view === 'ptx' && ptx?.text && (
        <div>
          <select value={ptxId} onChange={(e) => setPtxId(Number(e.target.value))} className="rounded bg-slate-900 px-2 py-1">{ptxObjs.map((o) => <option key={o.id} value={o.id}>#{o.id} {o.target} · {o.where} · {o.text!.length.toLocaleString()}{" " + tr("characters")}</option>)}</select>
          <pre className="mt-2 max-h-[32rem] overflow-auto rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-300">{ptx.text.slice(0, 300_000)}{ptx.text.length > 300_000 ? `\n… (${(ptx.text.length - 300_000).toLocaleString()} more characters; the agent tool returns all of it)` : ''}</pre>
        </div>
      )}
      {r.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
    </div>
  );
}

async function readBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
  if (!read) throw new Error('The file is not available.');
  return new Uint8Array(read.buffer);
}

/** Standalone GPU files: .cubin, .fatbin, .ptx, AMDGPU code objects (.hsaco / .co), offload bundles. */
export function GpuInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: GpuReport }>({ loading: true });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await readGpuCode(await readBytes(target, file), appZstd);
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(gpuEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the GPU code…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  return <Card className="p-5"><h3 className="text-sm font-semibold text-slate-100">{tr("GPU code ·") + " "}{state.r.container}</h3><GpuPanel r={state.r} /></Card>;
}
