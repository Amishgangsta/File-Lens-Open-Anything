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
import { describeAlias, readKernelModule, type KernelModule } from '../../core/kernelModule';
import { appZstd } from './gpuShared';
import { kernelModuleEvidence } from './kernelModuleEvidence';

async function gunzip(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** Reads the module, decompressing .ko.zst and .ko.gz first. */
async function loadModule(target: TargetRef, file?: File): Promise<KernelModule> {
  let b: Uint8Array;
  if (file) b = new Uint8Array(await file.arrayBuffer());
  else { const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!read) throw new Error('The file is not available.'); b = new Uint8Array(read.buffer); }
  if (b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd) { if (!appZstd) throw new Error('Zstandard decompression needs the desktop app.'); const z = await appZstd(b, 0); if (!z) throw new Error('Zstandard decompression is not available here.'); b = z; }
  else if (b[0] === 0x1f && b[1] === 0x8b) b = await gunzip(b);
  else if (b[0] === 0xfd && b[1] === 0x37) throw new Error('xz-compressed modules are not read in the app yet; unpack it with "xz -d" first, or use the File Lens command line (filelens kmod), which handles xz.');
  return readKernelModule(b);
}

type Tab = 'params' | 'exports' | 'imports' | 'aliases' | 'info';

export function KernelModuleInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: KernelModule }>({ loading: true });
  const [tab, setTab] = useState<Tab>('params');
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    loadModule(target, file).then((r) => { if (!alive) return; setState({ loading: false, r }); onEvidence(kernelModuleEvidence(target, r)); setTab(r.params.length ? 'params' : r.exports.length ? 'exports' : 'imports'); })
      .catch((e) => { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const lq = q.toLowerCase();
  const r = state.r;
  const exports = useMemo(() => (r?.exports ?? []).filter((e) => !lq || e.name.toLowerCase().includes(lq)), [r, lq]);
  const imports = useMemo(() => (r?.imports ?? []).filter((e) => !lq || e.name.toLowerCase().includes(lq)), [r, lq]);
  const aliases = useMemo(() => (r?.aliases ?? []).map((a) => [a, describeAlias(a)] as const).filter(([a, d]) => !lq || a.toLowerCase().includes(lq) || d.toLowerCase().includes(lq)), [r, lq]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the kernel module…")}</p></Card>;
  if (state.error || !r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const s = r.signature;
  const tabs: [Tab, string][] = [['params', `Parameters (${r.params.length})`], ['exports', `Exports (${r.exports.length})`], ['imports', `Imports (${r.imports.length})`], ['aliases', `Device ids (${r.aliases.length})`], ['info', `Module info (${r.info.length})`]];
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Kernel module") + " "}{r.name ?? ''}</h3>
      {r.description && <p className="mt-1 text-slate-200">{r.description}</p>}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded border border-slate-700/60 p-3 leading-5">
          <div><span className="text-slate-500">{tr("Built for kernel:")}</span> <span className="font-mono">{r.vermagic ?? 'unknown'}</span></div>
          <div><span className="text-slate-500">{tr("Licence:")}</span> {r.license ?? 'none given'}</div>
          {r.authors.length > 0 && <div><span className="text-slate-500">{tr("Author:")}</span> {r.authors.join('; ')}</div>}
          <div><span className="text-slate-500">{tr("Needs modules:")}</span> {r.depends.length ? r.depends.join(', ') : tr("none")}</div>
          {r.importNs.length > 0 && <div><span className="text-slate-500">{tr("Symbol namespaces used:")}</span> {r.importNs.join(', ')}</div>}
          <div><span className="text-slate-500">{tr("Start / stop:")}</span> <span className="font-mono">{r.init ?? '—'} / {r.exit ?? '—'}</span></div>
          {r.firmware.length > 0 && <div><span className="text-slate-500">{tr("Firmware files:")}</span> <span className="font-mono">{r.firmware.join(', ')}</span></div>}
        </div>
        <div className="rounded border border-slate-700/60 p-3 leading-5">
          <p className="font-semibold text-slate-200">{tr("Signature")}</p>
          {s ? <>
            <div><span className="text-slate-500">{tr("Type:")}</span> {s.idType}{s.hash ? `, ${s.hash}` : ''} ({s.length.toLocaleString()}{" " + tr("bytes)")}</div>
            <div><span className="text-slate-500">{tr("Signer:")}</span> {s.signer ?? '?'}</div>
            <div><span className="text-slate-500">{tr("Key id:")}</span> <span className="break-all font-mono">{s.keyId ?? '?'}</span></div>
            <p className="mt-1 text-slate-500">{tr("Checked against the kernel's own keys only when the kernel loads it.")}</p>
          </> : <p className="text-amber-300">{tr("Not signed. With Secure Boot (module signature enforcement) the kernel refuses to load it.")}</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1">
        {tabs.map(([t, label]) => <button key={t} onClick={() => setTab(t)} className={`rounded px-2 py-1 ${tab === t ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>)}
        {tab !== 'params' && tab !== 'info' && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filter…")} className="ml-auto w-48 rounded bg-slate-900 px-2 py-1" />}
      </div>
      {tab === 'params' && (r.params.length ? <table className="mt-2 w-full"><thead className="text-slate-500"><tr><th className="text-left">{tr("Name")}</th><th className="text-left">{tr("Type")}</th><th className="text-left">{tr("What it does")}</th></tr></thead>
        <tbody>{r.params.map((p) => <tr key={p.name} className="border-t border-slate-800 align-top"><td className="py-0.5 pr-3 font-mono text-slate-100">{p.name}</td><td className="pr-3 font-mono">{p.type ?? ''}</td><td>{p.description ?? ''}</td></tr>)}</tbody></table> : <p className="mt-2 text-slate-500">{tr("No parameters.")}</p>)}
      {tab === 'exports' && <table className="mt-2 w-full font-mono text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Symbol")}</th><th className="text-left">CRC</th><th className="text-left">{tr("Who may use it")}</th><th className="text-left">{tr("Namespace")}</th></tr></thead>
        <tbody>{exports.slice(0, 3000).map((e) => <tr key={e.name} className="border-t border-slate-800"><td className="text-slate-100">{e.name}</td><td>{e.crc ?? ''}</td><td>{e.gpl ? tr("GPL modules only") : tr("any module")}</td><td>{e.namespace ?? ''}</td></tr>)}</tbody></table>}
      {tab === 'imports' && <table className="mt-2 w-full font-mono text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Kernel symbol")}</th><th className="text-left">CRC</th></tr></thead>
        <tbody>{imports.slice(0, 3000).map((e) => <tr key={e.name} className="border-t border-slate-800"><td className="text-slate-100">{e.name}</td><td>{e.crc}</td></tr>)}</tbody></table>}
      {tab === 'aliases' && <table className="mt-2 w-full text-[11px]"><tbody>{aliases.slice(0, 3000).map(([a, d]) => <tr key={a} className="border-t border-slate-800"><td className="w-1/3 py-0.5 pr-3 text-slate-100">{d}</td><td className="break-all font-mono text-slate-400">{a}</td></tr>)}</tbody></table>}
      {tab === 'info' && <table className="mt-2 w-full text-[11px]"><tbody>{r.info.map(([k, v], i) => <tr key={i} className="border-t border-slate-800 align-top"><td className="w-32 py-0.5 pr-3 font-mono text-slate-500">{k}</td><td className="break-all font-mono text-slate-200">{v}</td></tr>)}</tbody></table>}
      {r.notes.map((n) => <p key={n} className="mt-2 text-amber-300">{n}</p>)}
    </Card>
  );
}
