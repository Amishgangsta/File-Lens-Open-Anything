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
import { RecordedRunsPanel } from './RecordedRunsPanel';
import { PlateTabs } from '../../app/Workbench';
import { inspectRust, type RustReport } from '../../core/rust';
import { RustPanel } from './RustPanel';
import { GoPanel } from './GoPanel';
import { GpuPanel } from './GpuPanel';
import { GPU_SECTIONS, appZstd } from './gpuShared';
import { gpuEvidence } from './gpuEvidence';
import { readGpuCode, type GpuReport } from '../../core/gpu';
import { readGoBinary, type GoBinary } from '../../core/goBinary';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { inspectPe, programFindings, type PeReport, type ProgramFinding } from '../../core/pe';
import { verifyAuthenticode, type SignatureReport } from '../../core/authenticode';
import { programEvidence } from './programEvidence';
import { briefToMarkdown, buildWindowsProgramBrief } from '../../core/brief';
import { BuildAppSection } from '../apk-lens/components/BuildAppSection';
import { DotnetPanel } from './DotnetPanel';

const sev: Record<ProgramFinding['severity'], string> = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' };
const MAX_BYTES = 1024 * 1024 * 1024;

type Loaded = { report: PeReport; signature: SignatureReport; findings: ProgramFinding[]; rust?: RustReport; go?: GoBinary; gpu?: GpuReport };

async function loadBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  if (!target.path || !window.electron) throw new Error('The file is not available.');
  if ((target.size ?? 0) > MAX_BYTES) throw new Error('The file is over 1 GB; deep inspection is limited to 1 GB.');
  const r = await window.electron.targetReadFile(target.path);
  if (!r) throw new Error('Could not read the file.');
  return new Uint8Array(r.buffer);
}

export function ProgramInspection({ target, file, onEvidence, onAddEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void; onAddEvidence?: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; data?: Loaded }>({ loading: true });
  const [tab, setTab] = useState<'findings' | 'gpu' | 'rust' | 'go' | 'dotnet' | 'interface' | 'imports' | 'sections' | 'strings' | 'resources' | 'build' | 'record'>('findings');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const bytes = await loadBytes(target, file);
        const report = inspectPe(bytes);
        const signature = await verifyAuthenticode(bytes, report.signatureLayout);
        const findings = programFindings(report, signature);
        const rust = report.builtWith.includes('Rust') ? inspectRust(bytes, report.sections.map((x) => ({ name: x.name, offset: x.rawOffset, size: x.rawSize }))) : undefined;
        if (!alive) return;
        const go = report.builtWith.includes('Go') ? readGoBinary(bytes) : undefined;
        const gpu = report.sections.some((x) => GPU_SECTIONS.includes(x.name)) ? await readGpuCode(bytes, appZstd).catch(() => undefined) : undefined;
        if (!alive) return;
        setState({ loading: false, data: { report, signature, findings, rust: rust?.isRust ? rust : undefined, go: go && (go.goVersion || go.table) ? go : undefined, gpu: gpu?.objects.length ? gpu : undefined } });
        onEvidence([...programEvidence(target, report, signature, findings), ...(gpu?.objects.length ? gpuEvidence(target, gpu) : [])]);
      } catch (e) {
        if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);

  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Inspecting the program…")}</p></Card>;
  if (state.error || !state.data) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const { report: r, signature: s, findings } = state.data;
  const importCount = r.imports.reduce((n, i) => n + i.functions.length, 0);

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start gap-4">
        {r.icon && <img src={r.icon} alt={tr("program icon")} className="h-12 w-12" />}
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-100">{r.version.ProductName || r.version.FileDescription || 'Windows program'}</h3>
          <p className="text-xs text-slate-400">
            {[r.version.CompanyName, r.version.FileVersion && `version ${r.version.FileVersion}`, r.version.OriginalFilename && `original name ${r.version.OriginalFilename}`].filter(Boolean).join(' · ') || 'No version information'}
          </p>
          {r.builtWith.length > 0 && <p className="mt-1 text-xs text-cyan-300">{tr("Built with:") + " "}{r.builtWith.join(', ')}</p>}
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="rounded border border-slate-700/60 p-3 text-xs">
          <p className="font-semibold text-slate-200">{tr("Digital signature")}</p>
          {!s.present ? <p className="mt-1 text-amber-300">{tr("Not signed.")}</p> : (
            <ul className="mt-1 space-y-0.5 text-slate-300">
              <li>{tr("File unchanged since signing:") + " "}<b className={s.fileHashMatches ? 'text-emerald-300' : 'text-red-300'}>{s.fileHashMatches === null ? tr("not checked") : s.fileHashMatches ? tr("yes") : 'NO'}</b> ({s.digestAlgorithm})</li>
              <li>{tr("Signature verifies:") + " "}<b className={s.signatureValid ? 'text-emerald-300' : 'text-red-300'}>{s.signatureValid === null ? tr("not checked") : s.signatureValid ? tr("yes") : 'NO'}</b></li>
              <li>{tr("Signed by:") + " "}{s.signer?.subject ?? 'unknown'}</li>
              <li>{tr("Certificate issued by:") + " "}{s.signer?.issuer ?? '?'}</li>
              <li>{tr("Certificate valid:") + " "}{s.signer?.notBefore?.slice(0, 10)}{" " + tr("to") + " "}{s.signer?.notAfter?.slice(0, 10)}</li>
              <li>{tr("Timestamp:") + " "}{s.timestamp ? `${s.timestamp.time ?? '?'} (${s.timestamp.kind}${s.timestamp.authority ? `, ${s.timestamp.authority}` : ''})` : tr("none")}</li>
              <li className="text-slate-500">{tr("Certificate chain to a trusted root and revocation: not checked.")}</li>
              {s.problems.map((p, i) => <li key={i} className="text-red-300">{p}</li>)}
            </ul>
          )}
        </div>
        <div className="rounded border border-slate-700/60 p-3 text-xs text-slate-300">
          <p className="font-semibold text-slate-200">{tr("Program")}</p>
          <ul className="mt-1 space-y-0.5">
            <li>{r.isDll ? tr("Library (DLL)") : `Program, ${r.subsystem}`} · {r.machine} · {r.bits}{tr("-bit")}{r.dotnet ? ` · .NET ${r.dotnetRuntime ?? ''}` : ''}</li>
            <li>{tr("Entry point 0x")}{r.entryPoint.toString(16)}{" " + tr("· image base") + " "}{r.imageBase}{" " + tr("· linker") + " "}{r.linkerVersion}{" " + tr("· needs Windows") + " "}{r.osVersion}+</li>
            <li>{tr("Protections:") + " "}{[['ASLR', r.hardening.aslr], ['high-entropy ASLR', r.hardening.highEntropyAslr], ['DEP/NX', r.hardening.dep], ['Control Flow Guard', r.hardening.cfg]].map(([n, on]) => `${n} ${on ? '✓' : '✗'}`).join(' · ')}</li>
            <li>{tr("Runs as:") + " "}{r.requestedExecutionLevel ?? 'not stated (normal user)'}</li>
            <li>{r.imports.length}{" " + tr("libraries,") + " "}{importCount}{" " + tr("imported functions")}{r.exports.count ? ` · ${r.exports.count} exports` : ''}</li>
            {r.overlay && <li>{tr("Extra data after the program:") + " "}{(r.overlay.size / 1024 / 1024).toFixed(2)}{" " + tr("MB (entropy") + " "}{r.overlay.entropy})</li>}
          </ul>
        </div>
      </div>

      <PlateTabs plate="case-inspect" active={tab} select={setTab} items={(['findings', 'gpu', 'rust', 'go', 'dotnet', 'interface', 'imports', 'sections', 'strings', 'resources', 'build', 'record'] as const).filter((t) => (t !== 'record' || (!r.dotnetMeta && !r.isDll && !!target.path)) && (t !== 'gpu' || state.data?.gpu) && (t !== 'dotnet' || r.dotnetMeta) && (t !== 'rust' || state.data?.rust) && (t !== 'go' || state.data?.go)).map((t) => ({ id: t, label: t === 'record' ? 'Run it (Wine)' : t === 'findings' ? `Findings (${findings.length})` : t === 'gpu' ? `GPU code (${state.data?.gpu?.kernels.length ?? 0} kernels)` : t === 'rust' ? `Rust (${state.data?.rust?.crates.length ?? 0} crates)` : t === 'go' ? `Go (${state.data?.go?.functions.length.toLocaleString() ?? 0} functions)` : t === 'dotnet' ? `.NET (${r.dotnetMeta?.types.length ?? 0} types)` : t === 'imports' ? `Imports (${importCount})` : t === 'sections' ? `Sections (${r.sections.length})` : t === 'strings' ? `Addresses and strings (${r.strings.urls.length + r.strings.registry.length + r.strings.paths.length})` : t === 'resources' ? 'Resources' : t === 'interface' ? `Interface (${r.ui.menus.reduce((n, m) => n + m.items.length, 0)} commands, ${r.ui.dialogs.length} dialogs)` : 'Build Brief' }))} />

      {tab === 'findings' && (
        <ul className="mt-3 space-y-2">
          {findings.map((f) => (
            <li key={f.id} className="rounded border border-slate-700/60 p-3 text-xs">
              <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev[f.severity]}`}>{f.severity}</span><span className="font-semibold text-slate-100">{f.title}</span></div>
              <p className="mt-1 text-slate-400">{f.detail}</p>
              {f.locations.length > 0 && <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{f.locations.slice(0, 15).join(' · ')}</p>}
            </li>
          ))}
        </ul>
      )}

      {tab === 'imports' && (
        <div className="mt-3 space-y-2 text-xs">
          {r.imports.map((i, k) => (
            <details key={k} className="rounded border border-slate-700/60 p-2">
              <summary className="cursor-pointer text-slate-100">{i.dll} <span className="text-slate-500">({i.functions.length}{i.delayLoad ? tr(", delay-loaded") : ''})</span></summary>
              <p className="mt-1 break-all font-mono text-[10px] text-slate-400">{i.functions.join(', ')}</p>
            </details>
          ))}
          {r.exports.count > 0 && (
            <details className="rounded border border-slate-700/60 p-2">
              <summary className="cursor-pointer text-slate-100">{tr("Exports") + " "}{r.exports.dllName ? `of ${r.exports.dllName}` : ''} ({r.exports.count})</summary>
              <p className="mt-1 break-all font-mono text-[10px] text-slate-400">{r.exports.names.join(', ')}</p>
            </details>
          )}
        </div>
      )}

      {tab === 'sections' && (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-slate-400"><tr><th className="py-1">{tr("Name")}</th><th>{tr("Virtual address")}</th><th>{tr("Size in memory")}</th><th>{tr("Size in file")}</th><th>{tr("Access")}</th><th>{tr("Entropy")}</th></tr></thead>
          <tbody>{r.sections.map((x, k) => (
            <tr key={k} className="border-t border-slate-800 text-slate-200">
              <td className="py-1 font-mono">{x.name || '(none)'}</td><td className="font-mono">0x{x.virtualAddress.toString(16)}</td><td>{x.virtualSize.toLocaleString()}</td><td>{x.rawSize.toLocaleString()}</td>
              <td className={x.write && x.execute ? 'text-amber-300' : ''}>{`${x.read ? 'R' : '-'}${x.write ? 'W' : '-'}${x.execute ? 'X' : '-'}`}</td>
              <td className={x.entropy >= 7.2 ? 'text-amber-300' : ''}>{x.entropy}</td>
            </tr>))}</tbody>
        </table>
      )}

      {tab === 'strings' && (
        <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
          {([['Web addresses', r.strings.urls], ['Domains', r.strings.domains], ['IP addresses', r.strings.ips], ['Registry keys', r.strings.registry], ['File paths', r.strings.paths], ['Email addresses', r.strings.emails]] as const).map(([label, list]) => (
            <div key={label} className="rounded border border-slate-700/60 p-2">
              <p className="font-semibold text-slate-200">{label} ({list.length})</p>
              <ul className="mt-1 max-h-48 overflow-y-auto break-all font-mono text-[10px] text-slate-400">{list.map((x, k) => <li key={k}>{x}</li>)}</ul>
            </div>
          ))}
          <p className="text-[10px] text-slate-500">{r.strings.total.toLocaleString()}{" " + tr("readable strings scanned.")}</p>
        </div>
      )}

      {tab === 'resources' && (
        <div className="mt-3 space-y-2 text-xs text-slate-300">
          <p>{Object.entries(r.resourceTypes).map(([k, v]) => `${k} ${v}`).join(' · ') || 'No resources.'}</p>
          {Object.keys(r.version).length > 0 && (
            <table className="w-full text-left"><tbody>{Object.entries(r.version).map(([k, v]) => <tr key={k} className="border-t border-slate-800"><td className="w-48 py-1 text-slate-400">{k}</td><td>{v}</td></tr>)}</tbody></table>
          )}
          {r.manifest && <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 text-[10px] text-slate-400">{r.manifest}</pre>}
        </div>
      )}
      {tab === 'rust' && state.data.rust && <RustPanel r={state.data.rust} />}
      {tab === 'go' && state.data.go && <GoPanel r={state.data.go} />}
      {tab === 'gpu' && state.data.gpu && <GpuPanel r={state.data.gpu} />}
      {tab === 'dotnet' && r.dotnetMeta && <DotnetPanel target={target} m={r.dotnetMeta} onAddEvidence={onAddEvidence ?? (() => {})} />}

      {tab === 'interface' && (
        <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
          <div className="rounded border border-slate-700/60 p-2">
            <p className="font-semibold text-slate-200">{tr("Menus (")}{r.ui.menus.length})</p>
            {r.ui.menus.length === 0 && <p className="text-slate-500">{tr("No menu resources.")}</p>}
            <ul className="mt-1 max-h-96 overflow-y-auto font-mono text-[10px] text-slate-300">{r.ui.menus.flatMap((m) => m.items.map((i, k) => { const [label, key] = i.split('\t'); return <li key={`${m.id}-${k}`} style={{ paddingLeft: `${(label.split(' > ').length - 1) * 12}px` }}>{label.split(' > ').pop()}{key && <span className="text-slate-500"> {key}</span>}</li>; }))}</ul>
          </div>
          <div className="rounded border border-slate-700/60 p-2">
            <p className="font-semibold text-slate-200">{tr("Dialog boxes (")}{r.ui.dialogs.length})</p>
            <ul className="mt-1 max-h-96 space-y-1 overflow-y-auto text-[10px]">{r.ui.dialogs.map((d) => (
              <li key={String(d.id)}><span className="text-slate-200">{d.caption || `(untitled ${d.id})`}</span> <span className="text-slate-500">{d.controls.filter((c) => c.text).map((c) => `[${c.kind}] ${c.text}`).slice(0, 12).join(' · ')}</span></li>
            ))}</ul>
          </div>
          <div className="rounded border border-slate-700/60 p-2 md:col-span-2">
            <p className="font-semibold text-slate-200">{tr("String table (")}{r.ui.strings.length})</p>
            <ul className="mt-1 max-h-64 overflow-y-auto font-mono text-[10px] text-slate-400">{r.ui.strings.slice(0, 2000).map((x) => <li key={x.id}><span className="text-slate-600">{x.id}</span> {x.text}</li>)}</ul>
          </div>
        </div>
      )}

      {tab === 'record' && <div className="mt-3"><RecordedRunsPanel target={target} onAddEvidence={onAddEvidence ?? (() => {})} /></div>}
      {tab === 'build' && (() => {
        const brief = buildWindowsProgramBrief(r, findings, target.name);
        const md = briefToMarkdown(brief);
        return (
          <div className="mt-3 space-y-3 text-xs">
            <p className="text-slate-300">{tr("A brief for building a copy of this program:") + " "}{brief.sections.map((x) => `${x.totalCount ?? x.items.length} ${x.title.toLowerCase()}`).join(' · ')}.</p>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 text-[10px] text-slate-400">{md}</pre>
            <BuildAppSection briefMarkdown={md} originalName={brief.title} sourceKind="Windows program" />
          </div>
        );
      })()}

      {r.warnings.length > 0 && <p className="mt-2 text-[10px] text-amber-300">{r.warnings.join(' ')}</p>}
    </Card>
  );
}
