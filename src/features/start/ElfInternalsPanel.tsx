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
import { readElfInternals, type ElfInternals } from '../../core/elfInternals';
import { elfInternalsEvidence } from './elfInternalsEvidence';
import { readCoreDump, type CoreDump } from '../../core/coreDump';
import { CrashDumpPanel } from './CrashDumpPanel';
import { crashDumpEvidence } from './crashDumpEvidence';

const hx = (n?: number) => (n === undefined ? '' : '0x' + n.toString(16));

/** ELF notes and unwind ranges (a tab on the Linux program screen, and the core dump screen). */
export function ElfInternalsPanel({ r }: { r: ElfInternals }) {
  const [q, setQ] = useState('');
  const u = r.unwind;
  const fdes = useMemo(() => { const lq = q.toLowerCase(); return (u?.fdes ?? []).filter((f) => !lq || (f.name ?? '').toLowerCase().includes(lq) || hx(f.start).includes(lq)); }, [u, q]);
  return (
    <div className="mt-3 space-y-3 text-xs text-slate-300">
      <div className="rounded border border-slate-700/60 p-3">
        <p className="font-semibold text-slate-200">{tr("Notes (")}{r.notes.length})</p>
        <table className="mt-1 w-full text-[11px]"><tbody>{r.notes.map((n) => (
          <tr key={n.offset} className="border-t border-slate-800 align-top"><td className="w-24 py-0.5 pr-3 font-mono text-slate-400">{n.owner}</td><td className="w-56 pr-3 text-slate-300">{n.typeName}</td>
            <td className="break-all font-mono text-slate-100">{n.fields && n.typeName !== 'SystemTap probe' ? n.fields.map(([k, v]) => <div key={k}><span className="text-slate-500">{k}:</span> {v}</div>) : n.text}</td>
            <td className="w-40 pl-2 text-right text-slate-500">{n.where}</td></tr>))}</tbody></table>
      </div>
      {u && (
        <div className="rounded border border-slate-700/60 p-3">
          <div className="flex items-center gap-2">
            <p className="font-semibold text-slate-200">{tr("Unwind ranges (")}{u.fdes.length.toLocaleString()}{" " + tr("functions)")}</p>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filter by name or address…")} className="ml-auto w-56 rounded bg-slate-900 px-2 py-1" />
          </div>
          <p className="mt-1 text-slate-400">{tr("Each range is a function the program can unwind through (for C++ exceptions, crash stack traces and debuggers). Ranges help find functions in stripped programs.")}{u.hdr && <>{" " + tr("Search table (.eh_frame_hdr) v")}{u.hdr.version}: {u.hdr.entries.toLocaleString()}{" " + tr("entries,") + " "}{u.hdr.matches.toLocaleString()}{" " + tr("match,") + " "}{u.hdr.sorted ? 'sorted' : <span className="text-amber-300">{tr("not sorted")}</span>}.</>}
            {u.covered.functions > 0 && <> {u.covered.withUnwind.toLocaleString()}{" " + tr("of") + " "}{u.covered.functions.toLocaleString()}{" " + tr("named functions are covered.")}</>}</p>
          {u.cies.map((c) => <p key={c.offset} className="font-mono text-[11px] text-slate-500">{tr("CIE @")}{c.offset}: v{c.version} "{c.augmentation}{tr("\" code align") + " "}{c.codeAlign}{tr(", data align") + " "}{c.dataAlign}{tr(", return register") + " "}{c.returnRegister}{c.personality ? `, personality ${hx(c.personality)}` : ''}</p>)}
          <table className="mt-2 w-full font-mono text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Start")}</th><th className="text-left">{tr("End")}</th><th className="text-right">{tr("Bytes")}</th><th className="text-left">{tr("Function")}</th><th className="text-left">{tr("Exception table")}</th></tr></thead>
            <tbody>{fdes.slice(0, 3000).map((f) => <tr key={f.offset} className="border-t border-slate-800 text-slate-200"><td>{hx(f.start)}</td><td>{hx(f.end)}</td><td className="pr-3 text-right">{(f.end - f.start).toLocaleString()}</td><td className="break-all">{f.name ?? <span className="text-slate-500">{tr("(no symbol)")}</span>}</td><td>{hx(f.lsda)}</td></tr>)}</tbody></table>
          {fdes.length > 3000 && <p className="text-slate-500">{tr("Showing 3,000 of") + " "}{fdes.length.toLocaleString()}{tr("; filter to see others.")}</p>}
          {u.covered.missing.length > 0 && <p className="mt-2 text-amber-300">{tr("Named functions without unwind information:") + " "}{u.covered.missing.slice(0, 40).join(', ')}{u.covered.missing.length > 40 ? ' …' : ''}</p>}
          {u.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
        </div>
      )}
    </div>
  );
}

/** Core dumps: which program crashed, its command line, mapped files and other notes. */
export function ElfCoreInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: ElfInternals; c?: CoreDump; cErr?: string }>({ loading: true });
  const [showNotes, setShowNotes] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let bytes: Uint8Array;
        if (file) bytes = new Uint8Array(await file.arrayBuffer());
        else { const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!read) throw new Error('The file is not available.'); bytes = new Uint8Array(read.buffer); }
        const r = readElfInternals(bytes);
        // the full reading (call chains need the program's and libraries' files) runs in the app's main process
        let c: CoreDump | undefined, cErr: string | undefined;
        try {
          const viaMain = target.path && window.electron ? await window.electron.coreRead(target.path) : null;
          if (viaMain?.ok) c = viaMain.result; else c = readCoreDump(bytes);
        } catch (e) { cErr = e instanceof Error ? e.message : String(e); }
        if (!alive) return;
        setState({ loading: false, r, c, cErr }); onEvidence([...(c ? crashDumpEvidence(target, c) : []), ...elfInternalsEvidence(target, r)]);
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the core dump…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const info = state.r.notes.find((n) => n.typeName === 'process info');
  return (
    <Card className="p-5">
      <h3 className="mb-2 text-sm font-semibold text-slate-100">{tr("Crash dump")}{info ? ` of ${info.fields?.[0][1]}` : ''}</h3>
      {state.c ? <CrashDumpPanel c={state.c} /> : <p className="text-xs text-amber-300">{tr("The call chains could not be worked out")}{state.cErr ? `: ${state.cErr}` : ''}.</p>}
      <button className="mt-4 text-xs text-slate-400 underline" onClick={() => setShowNotes(!showNotes)}>{showNotes ? tr("Hide") : tr("Show")}{" " + tr("the dump's notes (")}{state.r.notes.length})</button>
      {showNotes && <ElfInternalsPanel r={state.r} />}
    </Card>
  );
}
