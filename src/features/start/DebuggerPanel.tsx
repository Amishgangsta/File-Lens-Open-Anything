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
import type { TargetRef } from '../../core/evidence';
import { useWorkbench } from '../../app/Workbench';
import type { GdbFrame, GdbStatus } from '../../../agent/gdbSession';
import { gotoCode } from './debugLinks';

type Status = { session: string; engine?: 'rizin'; status: GdbStatus; backtrace: GdbFrame[]; disassembly: { address: string; fileAddress?: string; function?: string; text: string }[]; registers: { name: string; value: string }[]; stack: { begin?: string; contents: string }[] };
const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';


/** GDB debugger for a Linux program: start, stop points, step, registers, memory, call chain, disassembly. */
export function DebuggerPanel({ target }: { target: TargetRef }) {
  const api = window.electron; const wb = useWorkbench();
  const [args, setArgs] = useState(''); const [bps, setBps] = useState('main'); const [how, setHow] = useState<'main' | 'first' | 'run'>('main'); const [engine, setEngine] = useState<'gdb' | 'rizin'>('gdb');
  const [s, setS] = useState<Status | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [log, setLog] = useState<string[]>([]); const [cmd, setCmd] = useState(''); const [newBp, setNewBp] = useState('');
  const sid = useRef<string | null>(null);
  const actRef = useRef<(a: { action?: string; command?: string; where?: string }) => Promise<void>>(async () => {});
  useEffect(() => () => { if (sid.current) void api?.gdbEnd(sid.current); }, [api]);
  // "Stop here in the debugger" from the Code view
  useEffect(() => {
    const on = (e: Event) => { const a = (e as CustomEvent<{ address: number }>).detail.address; const w = '0x' + a.toString(16); if (sid.current) void actRef.current({ action: 'break', where: w }); else setBps((b) => (b ? `${b}, ${w}` : w)); wb?.show('case-inspect', 'debug'); };
    window.addEventListener('filelens:debug-break', on); return () => window.removeEventListener('filelens:debug-break', on);
  });
  const begin = async () => {
    if (!api || !target.path) return;
    setBusy(true); setErr(''); setLog([]);
    const r = await api.gdbBegin(target.path, { args: args.match(/"[^"]*"|\S+/g)?.map((x) => x.replace(/^"|"$/g, '')) ?? [], start: how, engine, breakpoints: bps.split(/[,\s]+/).filter(Boolean) });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    sid.current = r.result.session; setS(r.result);
  };
  const act = async (a: { action?: string; command?: string; where?: string }) => {
    if (!sid.current || !api) return;
    setBusy(true); setErr('');
    const r = await api.gdbDo(sid.current, a);
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    if (a.command) setLog((l) => [...l, `${s?.engine === 'rizin' ? '[rizin]' : '(gdb)'} ${a.command}`, ...(r.result.output ? [r.result.output] : []), ...(r.result.error ? [`error: ${r.result.error}`] : [])].slice(-300));
    setS(r.result.view);
  };
  useEffect(() => { actRef.current = act; });
  const end = async () => { if (sid.current) await api?.gdbEnd(sid.current); sid.current = null; setS(null); };
  if (!api || !target.path) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("The debugger needs the desktop app and a file on disk.")}</p></Card>;
  const st = s?.status; const f = st?.stop?.frame;
  const codeLink = (fa?: string) => fa ? <button className="font-mono text-cyan-300 underline" onClick={() => { gotoCode(parseInt(fa, 16)); wb?.show('case-code'); }}>{fa}</button> : null;
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Debugger (")}{(s?.engine ?? engine) === 'rizin' ? tr("Rizin") : 'GDB'})</h3>
      {!s && <>
        <p className="mt-1 text-slate-400">{tr("Starts the program under a debugger on this computer, so it runs its code. File Lens asks before it starts. GDB steps by source line or instruction; Rizin, a second debugger, steps by instruction. Stop points: function names, file:line (GDB), or addresses as the Code view shows them (0x…). In the Code view, \"Stop here in the debugger\" adds one.")}</p>
        <div className="mt-3 grid gap-2 md:grid-cols-4">
          <label>{tr("Debugger")}<select className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1" value={engine} onChange={(e) => setEngine(e.target.value as typeof engine)}><option value="gdb">GDB</option><option value="rizin">{tr("Rizin")}</option></select></label>
          <label>{tr("Arguments")}<input className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" value={args} onChange={(e) => setArgs(e.target.value)} /></label>
          <label>{tr("Stop points")}<input className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" value={bps} onChange={(e) => setBps(e.target.value)} /></label>
          <label>{tr("Start")}<select className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1" value={how} onChange={(e) => setHow(e.target.value as typeof how)}><option value="main">{tr("stop at main")}</option><option value="first">{tr("stop at the first instruction")}</option><option value="run">{tr("run to the first stop point")}</option></select></label>
        </div>
        <button className={`${btn} mt-3`} disabled={busy} onClick={begin}>{busy ? tr("Starting…") : tr("Start in the debugger…")}</button>
      </>}
      {err && <p className="mt-2 text-red-300">{err}</p>}
      {s && st && <>
        <div className="mt-2 rounded border border-slate-700 p-2">
          <span className={st.state === 'stopped' ? 'text-amber-300' : st.state === 'exited' ? 'text-slate-400' : 'text-emerald-300'}>{st.state}</span>
          {st.stop && <> · {st.stop.reason}{st.stop.signal ? ` ${st.stop.signal} (${st.stop.meaning ?? ''})` : ''}{st.stop.exitCode !== undefined ? `, exit code ${st.stop.exitCode}` : ''}</>}
          {f && st.state === 'stopped' && <>{" " + tr("· in") + " "}<span className="text-slate-100">{f.function ?? '?'}</span>{" " + tr("at") + " "}<span className="font-mono">{f.address}</span>{f.fileAddress && <>{" " + tr("(Code view") + " "}{codeLink(f.fileAddress)})</>}{f.file ? ` · ${f.file.split('/').pop()}:${f.line}` : ''}</>}
          {st.pid ? <span className="text-slate-500">{" " + tr("· process") + " "}{st.pid}</span> : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {(s.engine === 'rizin' ? ['continue', 'stepi', 'over', 'finish'] as const : ['continue', 'step', 'next', 'stepi', 'finish'] as const).map((a) => <button key={a} className={btn} disabled={busy || st.state !== 'stopped'} onClick={() => act({ action: a })}>{{ continue: 'Continue', step: 'Step into', next: 'Step over', stepi: 'One instruction', over: 'Over a call', finish: 'Run to return' }[a]}</button>)}
          <input className="w-40 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" placeholder={tr("stop point")} value={newBp} onChange={(e) => setNewBp(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && newBp) { void act({ action: 'break', where: newBp }); setNewBp(''); } }} />
          <button className={btn} onClick={end}>{tr("End session")}</button>
        </div>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div><p className="text-slate-500">{tr("Call chain")}</p>{s.backtrace?.map((b) => <div key={b.level} className="font-mono"><span className="text-slate-500">#{b.level}</span> {b.function ?? '?'} {codeLink(b.fileAddress) ?? <span className="text-slate-400">{b.address}{b.library ? ` (${b.library.split('/').pop()})` : ''}</span>}</div>)}</div>
          <div><p className="text-slate-500">{tr("Disassembly")}</p>{s.disassembly?.map((i) => <div key={i.address} className={`font-mono ${i.address === f?.address ? 'bg-amber-500/20 text-amber-100' : ''}`}><span className="text-slate-500">{i.fileAddress ?? i.address}</span> {i.text}</div>)}</div>
          <div><p className="text-slate-500">{tr("Registers")}</p><div className="grid grid-cols-2 font-mono">{s.registers?.slice(0, 24).map((r) => <div key={r.name}><span className="inline-block w-14 text-slate-500">{r.name}</span>{r.value}</div>)}</div></div>
          <div><p className="text-slate-500">{tr("Stack (64 bytes at the stack pointer)")}</p>{s.stack?.map((m) => <div key={m.begin} className="break-all font-mono"><span className="text-slate-500">{m.begin}</span> {m.contents.match(/.{1,16}/g)?.join(' ')}</div>)}
            <p className="mt-2 text-slate-500">{tr("Stop points")}</p>{st.breakpoints.map((b) => <div key={b.number} className="font-mono">{b.number}: {b.where} {b.address ? `(${b.address})` : ''}{b.hits >= 0 ? ` · hit ${b.hits}×` : ''}</div>)}</div>
        </div>
        <p className="mt-3 text-slate-500">{s.engine === 'rizin' ? tr("Rizin command") : tr("GDB command")}</p>
        <input className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono" placeholder={s.engine === 'rizin' ? 'e.g. dmj, pxq 64 @ rsp, drr' : 'e.g. info sharedlibrary, x/8gx $sp, print n'} value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && cmd) { void act({ command: cmd }); setCmd(''); } }} />
        {log.length > 0 && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono text-[11px]">{log.join('\n')}</pre>}
        {st.programOutput && <><p className="mt-3 text-slate-500">{tr("Program output")}</p><pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono text-[11px]">{st.programOutput}</pre></>}
      </>}
    </Card>
  );
}
