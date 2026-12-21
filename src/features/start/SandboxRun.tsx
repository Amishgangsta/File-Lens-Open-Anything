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
import { useState } from 'react';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { SandboxResult } from '../../../electron/sandboxRun';

const btn = 'rounded bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-40';

/** Runs the Linux program in a bubblewrap sandbox under strace, only after the person confirms. */
export function SandboxRun({ target, onAddEvidence }: { target: TargetRef; onAddEvidence: (e: Evidence[]) => void }) {
  const api = window.electron;
  const [args, setArgs] = useState('--help');
  const [seconds, setSeconds] = useState(15);
  const [net, setNet] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [state, setState] = useState<{ running: boolean; error?: string; r?: SandboxResult }>({ running: false });
  if (!api || !target.path) return <p className="mt-3 text-xs text-slate-400">{tr("Running a program needs the desktop app and a file opened from disk.")}</p>;
  const run = async () => {
    setState({ running: true });
    const x = await api.sandboxRun({ program: target.path!, args: args.trim() ? args.trim().split(/\s+/) : [], seconds, allowNetwork: net, confirmed });
    if (!x.ok) { setState({ running: false, error: x.error }); return; }
    setState({ running: false, r: x.result });
    const r = x.result;
    const src = `bubblewrap sandbox + strace (${r.sandbox.join(', ')})`;
    const ev = [makeEvidence(target, 'runtime', `Ran with "${r.args.join(' ')}": ${r.timedOut ? `stopped after ${r.seconds} s` : `exit code ${r.exitCode ?? '?'}`}; ${r.processes} process(es), ${r.executed.length} program start(s), ${r.filesWritten.length} file write(s), ${r.network.length} network attempt(s)`, src)];
    for (const n of r.network) ev.push(makeEvidence(target, 'runtime', `Network: ${n.target} (${n.result}${n.error ? `, ${n.error}` : ''})`, src));
    for (const w of r.filesWritten.slice(0, 20)) ev.push(makeEvidence(target, 'runtime', `Wrote ${w.target} (${w.result})`, src));
    onAddEvidence(ev);
  };
  const r = state.r;
  const list = (title: string, items: string[]) => (
    <div className="rounded border border-slate-700/60 p-2"><p className="font-semibold text-slate-200">{title} ({items.length})</p>
      <ul className="mt-1 max-h-40 overflow-y-auto break-all font-mono text-[10px] text-slate-400">{items.slice(0, 300).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
  );
  return (
    <div className="mt-3 space-y-3 text-xs text-slate-300">
      <p className="rounded bg-amber-950/40 p-2 text-amber-200">{tr("This runs the program. File Lens runs it inside a sandbox: the system is read-only, your home folder and drives are hidden,") + " "}{net ? tr("the network is ALLOWED") : tr("there is no network")}{tr(", and it is stopped after") + " "}{seconds}{" " + tr("seconds. A sandbox lowers the risk but does not remove it; only run programs you are prepared to run.")}</p>
      <p className="text-[10px] text-slate-500">{tr("Without network the sandbox has only its own loopback: connections to 127.0.0.1 stay inside it.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label>{tr("Arguments") + " "}<input value={args} onChange={(e) => setArgs(e.target.value)} className="ml-1 w-56 rounded bg-slate-900 px-2 py-1 font-mono text-slate-100" /></label>
        <label>{tr("Seconds") + " "}<input type="number" min={1} max={120} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} className="ml-1 w-16 rounded bg-slate-900 px-2 py-1 text-slate-100" /></label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={net} onChange={(e) => setNet(e.target.checked)} />{" " + tr("allow network")}</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{" " + tr("I understand this runs the program")}</label>
        <button className={btn} disabled={!confirmed || state.running} onClick={run}>{state.running ? tr("Running…") : tr("Run in sandbox and watch")}</button>
      </div>
      {state.error && <p className="text-red-300">{state.error}</p>}
      {r && (
        <>
          <p>{r.timedOut ? `Stopped after ${r.seconds} s.` : `Finished with exit code ${r.exitCode ?? '?'}${r.killedBy ? ` (killed by ${r.killedBy})` : ''}.`} {r.processes}{" " + tr("process(es) ·") + " "}{r.lines}{" " + tr("system calls recorded.")}</p>
          <div className="grid gap-2 md:grid-cols-2">
            {list('Programs started', r.executed.map((e) => `${e.target}${e.result === 'failed' ? ` — failed ${e.error ?? ''}` : ''}`))}
            {list('Network attempts', r.network.map((e) => `${e.target} — ${e.result}${e.error ? ` ${e.error}` : ''}${e.note ? ` (${e.note})` : ''}`))}
            {list('Files written or created', r.filesWritten.map((e) => `${e.target} — ${e.result}${e.error ? ` ${e.error}` : ''}`))}
            {list('Files deleted or renamed', r.deleted.map((e) => `${e.target} — ${e.result}${e.error ? ` ${e.error}` : ''}`))}
            {list('Files read', r.filesRead)}
            {list('Files it looked for but were missing or hidden', r.filesMissing)}
          </div>
          {(r.stdout || r.stderr) && <pre className="max-h-48 overflow-auto rounded bg-slate-950 p-2 text-[10px] text-slate-400">{r.stdout}{r.stderr && `\n--- errors ---\n${r.stderr}`}</pre>}
        </>
      )}
    </div>
  );
}
