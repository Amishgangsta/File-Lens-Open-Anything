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
import { useEffect, useRef, useState } from 'react';
import { Card } from '../../components/Card';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import { useWorkbench } from '../../app/Workbench';
import type { FridaPcEvent, FridaPcStatus } from '../../../agent/fridaPc';
import { gotoCode } from './debugLinks';

const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const input = 'mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono';
const KIND_COLOUR: Record<string, string> = { network: 'text-sky-300', command: 'text-rose-300', 'file-change': 'text-amber-300', code: 'text-violet-300', 'anti-debug': 'text-red-300', hook: 'text-emerald-300' };

/** Frida on this computer: start the program under Frida, watch what it does, hook functions (and change what they return). */
export function FridaPcPanel({ target, onAddEvidence }: { target: TargetRef; onAddEvidence: (e: Evidence[]) => void }) {
  const api = window.electron; const wb = useWorkbench();
  const [args, setArgs] = useState(''); const [hooks, setHooks] = useState(''); const [watch, setWatch] = useState(true); const [script, setScript] = useState('');
  const [st, setSt] = useState<FridaPcStatus | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [added, setAdded] = useState(false);
  const sid = useRef<string | null>(null);
  useEffect(() => () => { if (sid.current) void api?.fridaPcEnd(sid.current); }, [api]);
  // while it runs: refresh every second
  useEffect(() => {
    if (!st || st.state === 'ended' || !sid.current || !api) return;
    const t = setInterval(async () => { if (!sid.current) return; const r = await api.fridaPcShow(sid.current); if (r.ok) setSt(r.result); }, 1000);
    return () => clearInterval(t);
  }, [st, api]);
  const ended = st?.state === 'ended';
  useEffect(() => { if (ended && sid.current && api) { const id = sid.current; sid.current = null; void api.fridaPcEnd(id).then((r) => { if (r.ok) setSt(r.result); }); } }, [ended, api]);
  if (!api || !target.path) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Frida needs the desktop app and a file on disk.")}</p></Card>;
  const begin = async () => {
    setBusy(true); setErr(''); setAdded(false);
    const r = await api.fridaPcBegin(target.path!, { args: args.match(/"[^"]*"|\S+/g)?.map((x) => x.replace(/^"|"$/g, '')) ?? [], hooks, watch, script: script.trim() || undefined });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    sid.current = r.result.session; setSt(r.result.status);
  };
  const end = async () => { if (!sid.current) return; const r = await api.fridaPcEnd(sid.current); if (r.ok) setSt(r.result); };
  const fresh = () => { sid.current = null; setSt(null); };
  // once the program has ended, the session is closed too
  const evidence = (events: FridaPcEvent[]) => events.map((e) => { const at = e.stack[0]; return makeEvidence(target, 'runtime', `${e.kind}: ${e.api} ${e.detail} ×${e.count}, first at ${(e.first / 1000).toFixed(1)} s${e.codeView ? ` (function at Code view ${e.codeView})` : at ? ` from ${at.codeView ? `Code view ${at.codeView}` : at.module ?? '?'}` : ''}`, 'Frida on this computer (File Lens PC trace)'); });
  const link = (a?: string) => a ? <button className="font-mono text-cyan-300 underline" onClick={() => { gotoCode(parseInt(a, 16)); wb?.show('case-code'); }}>{a}</button> : null;
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Watch with Frida")}</h3>
      {!st && <>
        <p className="mt-1 text-slate-400">{tr("Starts the program under Frida on this computer, so it runs its code. File Lens asks first. It reports the files the program opens and changes, network connections, commands it runs, code it loads and environment it reads, each with where in the program it was called (Code view address). Hooks log every call to a function (a name, or a Code view address 0x…) with its arguments and result;") + " "}<span className="font-mono">{tr("name=1")}</span>{" " + tr("also changes what it returns.")}</p>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <label>{tr("Arguments")}<input className={input} value={args} onChange={(e) => setArgs(e.target.value)} /></label>
          <label>{tr("Hooks (comma-separated)")}<input className={input} placeholder={tr("e.g. check_licence=1, 0x1309, strcmp")} value={hooks} onChange={(e) => setHooks(e.target.value)} /></label>
        </div>
        <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={watch} onChange={(e) => setWatch(e.target.checked)} />{" " + tr("Report files, network, commands, code loading and environment")}</label>
        <label className="mt-2 block">{tr("Your own Frida script (optional)")}<textarea className={`${input} h-20`} placeholder={tr("send({ modules: Process.enumerateModules().length })")} value={script} onChange={(e) => setScript(e.target.value)} /></label>
        <button className={`${btn} mt-3`} disabled={busy} onClick={begin}>{busy ? tr("Starting…") : tr("Start with Frida…")}</button>
      </>}
      {err && <p className="mt-2 text-red-300">{err}</p>}
      {st && <>
        <div className="mt-2 rounded border border-slate-700 p-2">
          <span className={st.state === 'running' ? 'text-emerald-300' : 'text-slate-400'}>{st.state}</span>
          {st.state === 'ended' && <> · {st.crash ? <span className="text-red-300">{tr("crashed:") + " "}{st.crash}</span> : st.exitCode !== undefined ? `exit code ${st.exitCode}` : st.endReason}</>}
          <span className="text-slate-500">{" " + tr("· process") + " "}{st.pid} · {st.events.length}{" " + tr("kinds of call")}</span>
          {st.hooks.map((h) => <div key={h.where}>{tr("hook") + " "}<span className="font-mono">{h.where}</span>{" " + tr("at") + " "}{link(h.codeView) ?? h.address}{h.changesReturn ? " " + tr("(changes what it returns)") : ''}</div>)}
          {st.missingHooks.map((m) => <div key={m} className="text-amber-300">{tr("hook not found:") + " "}{m}</div>)}
          {st.crashStack?.length ? <div className="mt-1 font-mono text-slate-400">{st.crashStack.map((f, i) => <div key={i}>#{i} {f}</div>)}</div> : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {st.state === 'running' && <button className={btn} onClick={end}>{tr("Stop the program")}</button>}
          {st.state === 'ended' && <button className={btn} disabled={added || !st.events.length} onClick={() => { onAddEvidence(evidence(st.events)); setAdded(true); }}>{added ? tr("Added to evidence") : `Add ${st.events.length} to evidence`}</button>}
          {st.state === 'ended' && <button className={btn} onClick={fresh}>{tr("Start again…")}</button>}
        </div>
        <table className="mt-3 w-full text-left">
          <thead className="text-slate-500"><tr><th className="pr-2">{tr("What")}</th><th className="pr-2">{tr("Call")}</th><th className="pr-2">{tr("Detail")}</th><th className="pr-2">{tr("Times")}</th><th>{tr("Called from")}</th></tr></thead>
          <tbody>{st.events.map((e) => { const at = e.stack[0]; return (
            <tr key={`${e.kind}|${e.api}|${e.detail}`} className="border-t border-slate-800 align-top">
              <td className={`pr-2 ${KIND_COLOUR[e.kind] ?? ''}`}>{e.kind}</td><td className="pr-2 font-mono">{e.api}</td><td className="break-all pr-2 font-mono">{e.detail}</td><td className="pr-2">{e.count}</td>
              <td>{e.codeView ? link(e.codeView) : at?.codeView ? link(at.codeView) : <span className="text-slate-500">{at?.module ?? ''}</span>}</td>
            </tr>); })}</tbody>
        </table>
        {st.scriptMessages.length > 0 && <><p className="mt-3 text-slate-500">{tr("Script messages")}</p><pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono text-[11px]">{st.scriptMessages.map((m) => `[${m.script}] ${JSON.stringify(m.payload)}`).join('\n')}</pre></>}
        {st.scriptErrors.length > 0 && <pre className="mt-2 whitespace-pre-wrap text-red-300">{st.scriptErrors.join('\n')}</pre>}
        {st.output && <><p className="mt-3 text-slate-500">{tr("Program output")}</p><pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono text-[11px]">{st.output}</pre></>}
      </>}
    </Card>
  );
}
