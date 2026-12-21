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
import type { Evidence, TargetRef } from '../../core/evidence';
import { inspectOffice, type OfficeReport } from '../../core/office';
import { parseLnk, type LnkReport } from '../../core/lnk';
import { lnkEvidence, officeEvidence } from './officeEvidence';

const sev = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' } as const;

async function readBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
  if (!read) throw new Error('The file is not available.');
  return new Uint8Array(read.buffer);
}

function Findings({ items }: { items: { severity: keyof typeof sev; title: string; detail: string }[] }) {
  return (
    <ul className="mt-3 space-y-1.5">
      {items.map((f, i) => (
        <li key={i} className="text-xs">
          <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${sev[f.severity]}`}>{f.severity}</span>
          <span className="font-semibold text-slate-100">{f.title}</span>
          <span className="block break-all pl-1 text-slate-400">{f.detail}</span>
        </li>
      ))}
    </ul>
  );
}

/** Office documents: macros (with their source), Excel 4 macro sheets, DDE, external links, embedded objects. */
export function OfficeInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: OfficeReport }>({ loading: true });
  const [module, setModule] = useState(0);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await inspectOffice(await readBytes(target, file), target.name);
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(officeEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the document…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const modules = r.vba.flatMap((v) => v.modules.map((m) => ({ ...m, project: v.path })));
  const m = modules[module];
  const flagged = new Map((m ? r.macroFlags.filter((f) => f.module === m.name) : []).map((f) => [f.line, f]));
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{r.format}{r.encrypted ? " " + tr("· encrypted") : ''}</h3>
      <p className="mt-1 text-xs text-slate-400">{modules.length}{" " + tr("VBA module(s) ·") + " "}{r.xlm.length}{" " + tr("Excel 4 macro sheet(s) ·") + " "}{r.dde.length}{" " + tr("DDE ·") + " "}{r.external.length}{" " + tr("external link(s) ·") + " "}{r.embedded.length}{" " + tr("embedded object(s) ·") + " "}{r.activeX.length}{" " + tr("ActiveX control(s) ·") + " "}{r.parts.length}{" " + tr("parts")}</p>
      <Findings items={r.findings} />
      {modules.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-200">{tr("Macro code")}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {modules.map((x, i) => (
              <button key={i} onClick={() => setModule(i)} className={`rounded px-2 py-0.5 font-mono text-[11px] ${i === module ? 'bg-cyan-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{x.filename}</button>
            ))}
          </div>
          {m && (
            <pre className="mt-2 max-h-[28rem] overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] leading-snug text-slate-300">
              {m.code.split(/\r?\n/).map((line, i) => {
                const f = flagged.get(i + 1);
                return <div key={i} className={f ? (f.kind === 'autoexec' ? 'bg-amber-900/40' : f.kind === 'ioc' ? 'bg-sky-900/40' : 'bg-red-900/40') : ''} title={f ? `${f.kind}: ${f.description}` : undefined}><span className="mr-3 inline-block w-8 select-none text-right text-slate-600">{i + 1}</span>{line}</div>;
              })}
            </pre>
          )}
          <p className="mt-1 text-[10px] text-slate-500">{m?.project ? `${m.project}/` : ''}{m?.stream}{tr(". Highlighted: amber runs automatically, red suspicious or obfuscated, blue addresses and file names.")}</p>
        </div>
      )}
      {r.xlm.map((s) => (
        <div key={s.source + s.name} className="mt-4">
          <p className="text-xs font-semibold text-slate-200">{tr("Excel 4 macro sheet “")}{s.name}” ({s.state}) <span className="font-normal text-slate-500">{s.source}</span></p>
          <table className="mt-1 w-full font-mono text-[11px] text-slate-300"><tbody>
            {s.formulas.slice(0, 500).map((x, i) => <tr key={i} className="border-t border-slate-800"><td className="w-16 pr-2 text-slate-500">{x.cell}</td><td className="break-all">={x.formula}</td></tr>)}
          </tbody></table>
        </div>
      ))}
      {r.embedded.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-200">{tr("Embedded objects")}</p>
          <ul className="mt-1 space-y-1 font-mono text-[11px] text-slate-400">{r.embedded.map((o, i) => <li key={i} className="break-all">{o.className ?? 'object'}{o.fileName ? ` · ${o.fileName}` : ''}{o.size !== undefined ? ` · ${o.size} bytes` : ''}{o.sourcePath ? ` · from ${o.sourcePath}` : ''}{o.note ? ` · ${o.note}` : ''} <span className="text-slate-600">({o.part})</span></li>)}</ul>
        </div>
      )}
      {r.external.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-200">{tr("External relationships")}</p>
          <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto font-mono text-[11px] text-slate-400">{r.external.map((e, i) => <li key={i} className="break-all">{e.type}: {e.target} <span className="text-slate-600">({e.part})</span></li>)}</ul>
        </div>
      )}
      {r.warnings.length > 0 && <ul className="mt-3 text-[10px] text-slate-500">{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
    </Card>
  );
}

/** Windows shortcuts: what runs, with which arguments, icon and window, and where the shortcut was made. */
export function LnkInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: LnkReport }>({ loading: true });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = parseLnk(await readBytes(target, file));
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(lnkEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the shortcut…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const row = (label: string, value?: string | number) => (value === undefined || value === '' ? null : <tr className="border-t border-slate-800"><td className="w-40 py-1 pr-3 align-top text-slate-500">{label}</td><td className="break-all py-1 font-mono text-slate-200">{value}</td></tr>);
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Windows shortcut")}</h3>
      <p className="mt-1 break-all font-mono text-xs text-cyan-200">{r.target || '(no target)'} {r.arguments}</p>
      <Findings items={r.findings} />
      <table className="mt-4 w-full text-xs"><tbody>
        {row('Target', r.target)}
        {row('Arguments', r.arguments ? `${r.arguments}  (${r.arguments.length} characters)` : undefined)}
        {row('Working folder', r.workingDir)}
        {row('Description', r.description)}
        {row('Relative path', r.relativePath)}
        {row('Path from shell items', r.idListPath)}
        {row('Environment target', r.environmentTarget)}
        {row('Icon', r.iconEnvironment || r.iconLocation ? `${r.iconEnvironment || r.iconLocation} (index ${r.iconIndex})` : undefined)}
        {row('Window', r.showCommand)}
        {row('Hotkey', r.hotkey)}
        {row('Volume', r.linkInfo?.volumeLabel !== undefined || r.linkInfo?.driveSerial ? `"${r.linkInfo?.volumeLabel ?? ''}", ${r.linkInfo?.driveType ?? '?'} drive, serial ${r.linkInfo?.driveSerial ?? '?'}` : undefined)}
        {row('Network share', r.linkInfo?.netName)}
        {row('Made on computer', r.tracker?.machineId)}
        {row('Network card (from file ID)', r.tracker?.macAddress)}
        {row('Target created / modified / accessed', [r.created, r.modified, r.accessed].map((x) => x ?? '-').join(' · '))}
        {row('Target size', `${r.targetSize} bytes`)}
        {row('Flags', r.flags.join(', '))}
        {row('Extra data', r.extraBlocks.join(', '))}
        {row('Shortcut size', `${r.parsedSize} bytes read of ${r.fileSize}`)}
      </tbody></table>
      {r.warnings.length > 0 && <ul className="mt-3 text-[10px] text-slate-500">{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
    </Card>
  );
}
