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
import { inspectPdf, type PdfReport } from '../../core/pdf';
import { pdfEvidence } from './pdfEvidence';

const sev = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' } as const;

export function PdfInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: PdfReport }>({ loading: true });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let bytes: Uint8Array;
        if (file) bytes = new Uint8Array(await file.arrayBuffer());
        else {
          const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
          if (!read) throw new Error('The file is not available.');
          bytes = new Uint8Array(read.buffer);
        }
        const r = await inspectPdf(bytes);
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(pdfEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the PDF…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">PDF {r.version} · {r.pages}{" " + tr("page(s)")}</h3>
      <p className="mt-1 text-xs text-slate-400">{r.objects.toLocaleString()}{" " + tr("objects ·") + " "}{r.streams}{" " + tr("streams ·") + " "}{r.objectStreams}{" " + tr("object streams")}{r.encrypted ? " " + tr("· encrypted") : ''}{r.producer ? ` · made with ${r.producer}` : ''}{r.creator ? ` (${r.creator})` : ''}</p>
      <p className="mt-1 font-mono text-[10px] text-slate-500">{Object.entries(r.keys).map(([k, n]) => `${k} ${n}`).join(' · ') || 'No risky keywords.'}</p>
      {r.findings.length === 0 && <p className="mt-3 text-xs text-emerald-300">{tr("No scripts, launch actions, attachments or form submissions found.")}</p>}
      <ul className="mt-3 space-y-2">{r.findings.map((f) => (
        <li key={f.id} className="rounded border border-slate-700/60 p-3 text-xs">
          <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev[f.severity]}`}>{f.severity}</span><span className="font-semibold text-slate-100">{f.title}</span></div>
          <p className="mt-1 text-slate-400">{f.detail}</p>
          {f.locations.length > 0 && <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{f.locations.join(' · ')}</p>}
        </li>))}</ul>
      {r.javascript.length > 0 && (
        <div className="mt-3 text-xs"><p className="font-semibold text-slate-200">{tr("JavaScript (")}{r.javascript.length})</p>
          {r.javascript.map((j, i) => <div key={i} className="mt-1"><p className="text-[10px] text-slate-500">{tr("object") + " "}{j.object}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 text-[11px] text-amber-200">{j.code}</pre></div>)}
        </div>
      )}
      {r.warnings.length > 0 && <p className="mt-2 text-[10px] text-amber-300">{r.warnings.join(' ')}</p>}
    </Card>
  );
}
