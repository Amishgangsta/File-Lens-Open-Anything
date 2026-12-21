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
import { readDeviceTree, type DeviceTree } from '../../core/devicetree';
import { scanFirmware, type FirmwareMap, type FwRegion } from '../../core/firmware';
import { compressionAt } from '../../core/kernelImage';
import { DeviceTreePanel } from './DeviceTreeInspection';
import { firmwareEvidence } from './firmwareEvidence';
import { appUnpack } from './gpuShared';

const COLORS: Record<string, string> = { squashfs: '#f59e0b', cramfs: '#f59e0b', jffs2: '#f59e0b', ubi: '#f59e0b', ubifs: '#f59e0b', ext: '#f59e0b', fat: '#f59e0b', romfs: '#f59e0b', iso9660: '#f59e0b', uimage: '#38bdf8', fit: '#38bdf8', linux: '#38bdf8', 'android-boot': '#38bdf8', dtb: '#a78bfa', elf: '#34d399', pe: '#34d399', tplink: '#94a3b8', trx: '#94a3b8', mbr: '#94a3b8', gpt: '#94a3b8', 'uboot-env': '#f472b6', pem: '#f472b6' };
const hex = (n: number) => '0x' + n.toString(16);

export function FirmwareInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; m?: FirmwareMap; bytes?: Uint8Array; unpacked?: string }>({ loading: true });
  const [open, setOpen] = useState<number | null>(null);
  const [ex, setEx] = useState<{ busy?: boolean; error?: string; folder?: string; text?: string }>({});
  const takeOut = async () => {
    if (!target.path || !window.electron) return;
    setEx({ busy: true });
    const r = await window.electron.firmwareExtract(target.path);
    if (!r.ok) setEx({ error: r.error }); else setEx({ folder: r.result.folder, text: `${r.result.parts} parts written${r.result.files ? `, and ${r.result.files.toLocaleString()} files from inside file systems and archives` : ''} (${(r.result.bytes / 1048576).toFixed(1)} MiB). MAP.txt in the folder says what came from where.${r.result.notes.length ? ' ' + r.result.notes.join(' ') : ''}` });
  };
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let b: Uint8Array;
        if (file) b = new Uint8Array(await file.arrayBuffer());
        else { const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!read) throw new Error('The file is not available.'); b = new Uint8Array(read.buffer); }
        let unpacked: string | undefined;
        const c = compressionAt(b);
        if (c && c !== 'lzma') { const u = await appUnpack(c, b); if (u) { b = u; unpacked = c; } }
        const m = scanFirmware(b, { maxRegions: 2000 });
        if (!alive) return;
        setState({ loading: false, m, bytes: b, unpacked }); onEvidence(firmwareEvidence(target, m, unpacked));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const m = state.m;
  const dt = useMemo<DeviceTree | undefined>(() => {
    if (open === null || !m || !state.bytes) return undefined;
    const r = m.regions[open]; if (!['dtb', 'fit'].includes(r.kind)) return undefined;
    try { const total = new DataView(state.bytes.buffer, state.bytes.byteOffset + r.offset + 4, 4).getUint32(0); return readDeviceTree(state.bytes.subarray(r.offset, r.offset + total)); } catch { return undefined; }
  }, [open, m, state.bytes]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Scanning the firmware…")}</p></Card>;
  if (state.error || !m) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const W = 1000, max = m.size || 1;
  const top = m.regions.filter((r) => (r.depth ?? 0) === 0);
  const end = (r: FwRegion, i: number) => r.size ? r.offset + r.size : (top[i + 1]?.offset ?? m.size);
  return (
    <Card className="p-5 text-xs text-slate-300">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-100">{tr("Firmware map")}</h3>
        {target.path && window.electron && <button className="rounded border border-slate-600 px-3 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-50" disabled={ex.busy} onClick={takeOut}>{ex.busy ? tr("Taking the parts out…") : tr("Take the parts out…")}</button>}
      </div>
      {ex.error && <p className="mt-1 text-red-300">{ex.error}</p>}
      {ex.folder && <p className="mt-1 text-emerald-300">{ex.text} <button className="underline" onClick={() => window.electron?.builderOpenFolder(ex.folder!)}>{tr("Open") + " "}{ex.folder}</button></p>}
      <p className="mt-1 text-slate-400">{m.size.toLocaleString()}{" " + tr("bytes")}{state.unpacked ? ` (unpacked from ${state.unpacked})` : ''} · {m.regions.length}{" " + tr("regions · CPU:") + " "}{m.arch.length ? m.arch.map((a) => a.arch).join(', ') : tr("not determined")}</p>
      <svg viewBox={`0 0 ${W} 70`} className="mt-3 w-full">
        {m.entropy.values.map((v, i) => <rect key={i} x={(i * m.entropy.blockSize / max) * W} y={30 - v * 28} width={Math.max(0.5, (m.entropy.blockSize / max) * W)} height={v * 28} fill={v > 0.95 ? '#ef4444' : v > 0.8 ? '#f59e0b' : '#64748b'} opacity={0.8} />)}
        {top.map((r, i) => <rect key={r.offset} x={(r.offset / max) * W} y={36} width={Math.max(1, ((end(r, i) - r.offset) / max) * W)} height={14} fill={COLORS[r.kind] ?? '#475569'} stroke="#0f172a" strokeWidth={0.5}><title>{r.label}</title></rect>)}
        <text x={0} y={66} fill="#64748b" fontSize={9}>0</text><text x={W} y={66} fill="#64748b" fontSize={9} textAnchor="end">{m.size.toLocaleString()}{" " + tr("bytes")}</text>
      </svg>
      <p className="text-[11px] text-slate-500">{tr("Top: entropy per") + " "}{m.entropy.blockSize.toLocaleString()}{" " + tr("bytes (red = compressed or encrypted). Bottom: regions.")}</p>
      {m.arch.length > 0 && <div className="mt-2">{m.arch.map((a) => <div key={a.arch}><span className="text-slate-500">{tr("CPU guess:")}</span> <span className="text-slate-100">{a.arch}</span> <span className="text-slate-500">({a.evidence}{a.score < 100 ? `, ${a.hits.toLocaleString()} matches` : ''})</span></div>)}</div>}
      {m.strings.length > 0 && <div className="mt-2">{m.strings.map((s) => <div key={s.offset}><span className="text-slate-500">{s.kind}:</span> <span className="font-mono">{s.text}</span></div>)}</div>}
      <table className="mt-3 w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Offset")}</th><th className="text-right">{tr("Size")}</th><th className="pl-3 text-left">{tr("What")}</th><th className="text-left">{tr("Sure?")}</th></tr></thead>
        <tbody>{m.regions.map((r, i) => (
          <tr key={i} className="cursor-pointer border-t border-slate-800 align-top hover:bg-slate-800/40" onClick={() => setOpen(open === i ? null : i)}>
            <td className="py-0.5 pr-3 font-mono">{hex(r.offset)}<div className="text-slate-500">{r.offset.toLocaleString()}</div></td>
            <td className="pr-3 text-right font-mono">{r.size !== undefined ? r.size.toLocaleString() : '?'}</td>
            <td className="pl-3" style={{ paddingLeft: 12 + (r.depth ?? 0) * 16 }}>
              <span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: COLORS[r.kind] ?? '#475569' }} /><span className="text-slate-100">{r.label}</span>
              {(open === i ? r.details : r.details.slice(0, 2)).map(([k, v]) => <div key={k} className="text-slate-400"><span className="text-slate-500">{k}:</span> <span className="break-all">{v}</span></div>)}
              {open !== i && r.details.length > 2 && <div className="text-slate-500">… {r.details.length - 2}{" " + tr("more (click)")}</div>}
              {open === i && dt && <DeviceTreePanel t={dt} />}
            </td>
            <td className={r.confidence === 'high' ? 'text-emerald-400' : r.confidence === 'medium' ? 'text-amber-300' : 'text-slate-500'}>{r.confidence}</td>
          </tr>))}</tbody></table>
      {m.notes.map((n) => <p key={n} className="mt-2 text-amber-300">{n}</p>)}
    </Card>
  );
}
