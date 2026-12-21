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
import { linuxEvidence as evidenceFor } from './linuxEvidence';
import { briefToMarkdown, buildLinuxProgramBrief } from '../../core/brief';
import { BuildAppSection } from '../apk-lens/components/BuildAppSection';
import { SandboxRun } from './SandboxRun';
import { elfFindings, inspectElf, type ElfFinding, type ElfReport } from '../../core/elf';
import { inspectRust, type RustReport } from '../../core/rust';
import { RustPanel } from './RustPanel';
import { GoPanel } from './GoPanel';
import { GpuPanel } from './GpuPanel';
import { GPU_SECTIONS, appZstd } from './gpuShared';
import { gpuEvidence } from './gpuEvidence';
import { DebuggerPanel } from './DebuggerPanel';
import { FridaPcPanel } from './FridaPcPanel';
import { RecordedRunsPanel } from './RecordedRunsPanel';
import { DesktopWindowsPanel } from './DesktopWindowsPanel';
import { ElfInternalsPanel } from './ElfInternalsPanel';
import { elfInternalsEvidence } from './elfInternalsEvidence';
import { readElfInternals, type ElfInternals } from '../../core/elfInternals';
import { readGpuCode, type GpuReport } from '../../core/gpu';
import { DartAotPanel } from './FlutterPanel';
import { readDartAot, type DartAot } from '../../core/flutter';
import { readGoBinary, type GoBinary } from '../../core/goBinary';

const sev: Record<ElfFinding['severity'], string> = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' };

export function LinuxProgramInspection({ target, file, onEvidence, onAddEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void; onAddEvidence?: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: ElfReport; findings?: ElfFinding[]; rust?: RustReport; go?: GoBinary; dart?: DartAot; gpu?: GpuReport; internals?: ElfInternals }>({ loading: true });
  const [tab, setTab] = useState<'findings' | 'rust' | 'go' | 'dart' | 'gpu' | 'internals' | 'imports' | 'sections' | 'strings' | 'build' | 'run' | 'record' | 'windows' | 'debug' | 'frida'>('findings');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let bytes: Uint8Array;
        if (file) bytes = new Uint8Array(await file.arrayBuffer());
        else {
          if (!target.path || !window.electron) throw new Error('The file is not available.');
          if ((target.size ?? 0) > 1024 * 1024 * 1024) throw new Error('The file is over 1 GB; deep inspection is limited to 1 GB.');
          const read = await window.electron.targetReadFile(target.path);
          if (!read) throw new Error('Could not read the file.');
          bytes = new Uint8Array(read.buffer);
        }
        const r = inspectElf(bytes);
        const findings = elfFindings(r);
        const rust = r.builtWith.includes('Rust') ? inspectRust(bytes, r.sections) : undefined;
        if (!alive) return;
        const go = r.builtWith.includes('Go') ? readGoBinary(bytes) : undefined;
        const dart = readDartAot(bytes);
        const gpu = r.sections.some((s) => GPU_SECTIONS.includes(s.name)) ? await readGpuCode(bytes, appZstd).catch(() => undefined) : undefined;
        let internals: ElfInternals | undefined;
        try { internals = readElfInternals(bytes); } catch { internals = undefined; }
        if (!alive) return;
        setState({ loading: false, internals, r, findings, rust: rust?.isRust ? rust : undefined, go: go && (go.goVersion || go.table) ? go : undefined, dart, gpu: gpu?.objects.length ? gpu : undefined });
        onEvidence([...evidenceFor(target, r, findings), ...(gpu?.objects.length ? gpuEvidence(target, gpu) : []), ...(internals ? elfInternalsEvidence(target, internals) : [])]);
      } catch (e) {
        if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);

  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Inspecting the program…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const findings = state.findings ?? [];
  const yes = (b: boolean) => (b ? '✓' : '✗');

  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{r.soname ?? 'Linux program'} {r.builtWith.length > 0 && <span className="text-xs font-normal text-cyan-300">{tr("· built with") + " "}{r.builtWith.join(', ')}</span>}</h3>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <ul className="rounded border border-slate-700/60 p-3 text-xs text-slate-300">
          <li>{r.type} · {r.machine} · {r.bits}{tr("-bit ·") + " "}{r.littleEndian ? tr("little") : tr("big")}{tr("-endian ·") + " "}{r.osAbi}</li>
          <li>{tr("Entry point") + " "}{r.entryPoint}{r.interpreter ? ` · loader ${r.interpreter}` : ''}{r.staticallyLinked ? " " + tr("· statically linked") : ''}</li>
          <li>{tr("Needs:") + " "}{r.needed.join(', ') || 'no libraries'}</li>
          {(r.rpath || r.runpath) && <li className="text-amber-300">{tr("Library search path:") + " "}{[r.rpath && `RPATH ${r.rpath}`, r.runpath && `RUNPATH ${r.runpath}`].filter(Boolean).join(' · ')}</li>}
          <li>{tr("Build id:") + " "}{r.buildId ?? 'none'}{r.stripped ? " " + tr("· stripped") : " " + tr("· has full symbols")}</li>
          {r.compiler.length > 0 && <li>{tr("Compiler:") + " "}{r.compiler.join('; ')}</li>}
        </ul>
        <ul className="rounded border border-slate-700/60 p-3 text-xs text-slate-300">
          <li className="font-semibold text-slate-200">{tr("Protections")}</li>
          <li>PIE {yes(r.hardening.pie)}{" " + tr("· NX") + " "}{yes(r.hardening.nx)}{" " + tr("· RELRO") + " "}{r.hardening.relro}{" " + tr("· stack canary") + " "}{yes(r.hardening.canary)}{" " + tr("· FORTIFY") + " "}{yes(r.hardening.fortify)}</li>
          <li>{r.imports.length}{" " + tr("imported functions ·") + " "}{r.exports.length}{" " + tr("exported symbols ·") + " "}{r.sections.length}{" " + tr("sections ·") + " "}{r.segments.length}{" " + tr("segments")}</li>
        </ul>
      </div>
      <PlateTabs plate="case-inspect" active={tab} select={setTab} items={(['findings', 'gpu', 'dart', 'rust', 'go', 'imports', 'sections', 'internals', 'strings', 'build', 'run', 'record', 'windows', 'debug', 'frida'] as const).filter((t) => (t !== 'internals' || state.internals) && (t !== 'rust' || state.rust) && (t !== 'go' || state.go) && (t !== 'dart' || state.dart) && (t !== 'gpu' || state.gpu)).map((t) => ({ id: t, label: t === 'findings' ? `Findings (${findings.length})` : t === 'rust' ? `Rust (${state.rust?.crates.length ?? 0} crates)` : t === 'internals' ? `Notes and unwind (${state.internals?.notes.length ?? 0} notes, ${(state.internals?.unwind?.fdes.length ?? 0).toLocaleString()} functions)` : t === 'gpu' ? `GPU code (${state.gpu?.kernels.length ?? 0} kernels)` : t === 'dart' ? `Dart (${state.dart?.libraries.length ?? 0} libraries)` : t === 'go' ? `Go (${state.go?.functions.length.toLocaleString() ?? 0} functions)` : t === 'imports' ? `Imports and exports (${r.imports.length + r.exports.length})` : t === 'sections' ? `Sections (${r.sections.length})` : t === 'strings' ? 'Addresses and strings' : t === 'build' ? 'Build Brief' : t === 'debug' ? 'Debugger' : t === 'frida' ? 'Watch with Frida' : t === 'record' ? 'Recorded runs' : t === 'windows' ? 'Desktop windows' : 'Run in sandbox' }))} />
      {tab === 'findings' && (
        <ul className="mt-3 space-y-2">
          {findings.map((f) => (
            <li key={f.id} className="rounded border border-slate-700/60 p-3 text-xs">
              <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev[f.severity]}`}>{f.severity}</span><span className="font-semibold text-slate-100">{f.title}</span></div>
              <p className="mt-1 text-slate-400">{f.detail}</p>
              {f.locations.length > 0 && <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{f.locations.join(' · ')}</p>}
            </li>
          ))}
        </ul>
      )}
      {tab === 'imports' && (
        <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
          <div><p className="font-semibold text-slate-200">{tr("Imported functions (")}{r.imports.length})</p><p className="mt-1 max-h-80 overflow-y-auto break-all font-mono text-[10px] text-slate-400">{r.imports.join(', ')}</p></div>
          <div><p className="font-semibold text-slate-200">{tr("Exported symbols (")}{r.exports.length})</p><p className="mt-1 max-h-80 overflow-y-auto break-all font-mono text-[10px] text-slate-400">{r.exports.slice(0, 3000).join(', ')}</p></div>
        </div>
      )}
      {tab === 'sections' && (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-slate-400"><tr><th className="py-1">{tr("Name")}</th><th>{tr("Type")}</th><th>{tr("Size")}</th><th>{tr("Access")}</th><th>{tr("Entropy")}</th></tr></thead>
          <tbody>{r.sections.map((s, i) => (
            <tr key={i} className="border-t border-slate-800 text-slate-200">
              <td className="py-1 font-mono">{s.name}</td><td>{s.type}</td><td>{s.size.toLocaleString()}</td>
              <td className={s.write && s.execute ? 'text-amber-300' : ''}>{`${s.write ? 'W' : '-'}${s.execute ? 'X' : '-'}`}</td><td className={s.entropy >= 7.2 ? 'text-amber-300' : ''}>{s.entropy}</td>
            </tr>))}</tbody>
        </table>
      )}
      {tab === 'strings' && (
        <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
          {([['Web addresses', r.strings.urls], ['Domains', r.strings.domains], ['IP addresses', r.strings.ips], ['File paths', r.strings.paths], ['Email addresses', r.strings.emails]] as const).map(([label, list]) => (
            <div key={label} className="rounded border border-slate-700/60 p-2">
              <p className="font-semibold text-slate-200">{label} ({list.length})</p>
              <ul className="mt-1 max-h-48 overflow-y-auto break-all font-mono text-[10px] text-slate-400">{list.map((x, k) => <li key={k}>{x}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
      {tab === 'rust' && state.rust && <RustPanel r={state.rust} />}
      {tab === 'go' && state.go && <GoPanel r={state.go} />}
      {tab === 'dart' && state.dart && <DartAotPanel aot={state.dart} />}
      {tab === 'gpu' && state.gpu && <GpuPanel r={state.gpu} />}
      {tab === 'internals' && state.internals && <ElfInternalsPanel r={state.internals} />}
      {tab === 'debug' && <DebuggerPanel target={target} />}
      {tab === 'windows' && <DesktopWindowsPanel target={target} onAddEvidence={onAddEvidence ?? (() => {})} />}
      {tab === 'record' && <RecordedRunsPanel target={target} onAddEvidence={onAddEvidence ?? (() => {})} />}
      {tab === 'frida' && <FridaPcPanel target={target} onAddEvidence={onAddEvidence ?? (() => {})} />}
      {tab === 'run' && <SandboxRun target={target} onAddEvidence={onAddEvidence ?? (() => {})} />}
      {tab === 'build' && (() => {
        const brief = buildLinuxProgramBrief(r, findings, target.name);
        const md = briefToMarkdown(brief);
        return (
          <div className="mt-3 space-y-3 text-xs">
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 text-[10px] text-slate-400">{md}</pre>
            <BuildAppSection briefMarkdown={md} originalName={brief.title} sourceKind="Linux program" />
          </div>
        );
      })()}
      {r.warnings.length > 0 && <p className="mt-2 text-[10px] text-amber-300">{r.warnings.join(' ')}</p>}
    </Card>
  );
}
