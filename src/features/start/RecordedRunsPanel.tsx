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
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../../components/Card';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import { replayScreen } from '../../core/terminalScreen';
import type { compareRuns, listRuns, RecordedRun } from '../../../agent/recordedRun';

const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const input = 'mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono';
const exitText = (r: { timedOut: boolean; signal: string | null; exitCode: number | null }) => (r.timedOut ? 'stopped at the time limit' : r.signal ? `killed by ${r.signal}` : `exit code ${r.exitCode}`);
type RunList = ReturnType<typeof listRuns>;
type Compare = ReturnType<typeof compareRuns>;

/** Recorded runs: run in the sandbox under a terminal with typed input, replay the screen, compare two runs. */
export function RecordedRunsPanel({ target, onAddEvidence }: { target: TargetRef; onAddEvidence: (e: Evidence[]) => void }) {
  const api = window.electron;
  const [args, setArgs] = useState(''); const [steps, setSteps] = useState(''); const [seconds, setSeconds] = useState(30); const [net, setNet] = useState(false); const [name, setName] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [runs, setRuns] = useState<RunList>([]); const [shown, setShown] = useState<{ run: RecordedRun; cast: [number, string, string][] } | null>(null);
  const [at, setAt] = useState(Infinity); const [pick, setPick] = useState<string[]>([]); const [cmp, setCmp] = useState<Compare | null>(null); const [added, setAdded] = useState<Set<string>>(new Set());
  const refresh = useCallback(async () => { if (!api || !target.path) return; const r = await api.runList(target.path); if (r.ok) setRuns(r.result); }, [api, target.path]);
  useEffect(() => { let live = true; if (api && target.path) void api.runList(target.path).then((r) => { if (live && r.ok) setRuns(r.result); }); return () => { live = false; }; }, [api, target.path]);
  const show = async (id: string) => { if (!api) return; const r = await api.runLoad(id); if (r.ok) { setShown(r.result); setAt(Infinity); setCmp(null); } else setErr(r.error); };
  const screen = useMemo(() => (shown ? replayScreen(shown.cast, shown.run.cols, shown.run.rows, at) : null), [shown, at]);
  if (!api || !target.path) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Recorded runs need the desktop app and a file on disk.")}</p></Card>;
  const run = async () => {
    setBusy(true); setErr('');
    const r = await api.runRecord(target.path!, { args: args.match(/"[^"]*"|\S+/g)?.map((x) => x.replace(/^"|"$/g, '')) ?? [], steps, seconds, allowNetwork: net, name: name.trim() || undefined });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    await refresh(); await show(r.result.id);
  };
  const compare = async () => { if (pick.length !== 2) return; const r = await api.runCompare(pick[0], pick[1]); if (r.ok) { setCmp(r.result); setShown(null); } else setErr(r.error); };
  const evidence = (r: RecordedRun) => [makeEvidence(target, 'runtime', `Recorded run ${r.id}: ${r.steps.length} step(s), ${r.steps.filter((s) => s.result.ok).length} succeeded; ${exitText(r)}; last screen line "${r.screen.at(-1) ?? ''}"`, `recorded run (sandbox, terminal ${r.cols}×${r.rows})`),
    ...r.files.map((f) => makeEvidence(target, 'runtime', `Recorded run ${r.id}: file ${f.change} ${f.path}${f.size !== undefined ? ` (${f.size} bytes, sha256 ${f.sha256?.slice(0, 16)}…)` : ''}`, 'recorded run (sandbox)')),
    ...r.activity.network.map((e) => makeEvidence(target, 'runtime', `Recorded run ${r.id}: network ${e.call} ${e.target} (${e.result})`, 'recorded run (sandbox); strace')),
    ...(r.windows?.registry ?? []).map((c) => makeEvidence(target, 'runtime', `Recorded run ${r.id}: registry ${c.change} ${c.key}${c.value ? ` "${c.value}"` : ''}${c.after !== undefined ? ` = ${c.after}` : ''}`, `recorded run (sandbox, ${r.windows!.wine})`))];
  const end = shown ? (shown.cast.at(-1)?.[0] ?? 0) : 0;
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Recorded runs")}</h3>
      <p className="mt-1 text-slate-400">{tr("Runs the program in the sandbox (system read-only, its own empty home and /tmp, no network unless you allow it) in a terminal, types what the steps say, and keeps the recording, the screen, the exit, and the files it made or changed. Windows programs run under Wine (console programs; registry changes and DLLs loaded are listed too). File Lens asks first. Steps, one per line:") + " "}<span className="font-mono">{tr("wait Name\\?")}</span> · <span className="font-mono">{tr("line Randy")}</span>{" " + tr("(text + Enter) ·") + " "}<span className="font-mono">{tr("type abc")}</span> · <span className="font-mono">{tr("key ctrl-c")}</span> · <span className="font-mono">{tr("pause 500")}</span> · <span className="font-mono">{tr("resize 80x24")}</span> · <span className="font-mono">{tr("signal SIGTERM")}</span> · <span className="font-mono">{tr("end-input")}</span></p>
      <div className="mt-3 grid gap-2 md:grid-cols-4">
        <label className="md:col-span-2">{tr("Arguments")}<input className={input} value={args} onChange={(e) => setArgs(e.target.value)} /></label>
        <label>{tr("Time limit (s)")}<input type="number" min={1} max={600} className={input} value={seconds} onChange={(e) => setSeconds(Number(e.target.value) || 30)} /></label>
        <label>{tr("Name (optional)")}<input className={input} value={name} onChange={(e) => setName(e.target.value)} /></label>
      </div>
      <label className="mt-2 block">{tr("Steps")}<textarea className={`${input} h-24`} placeholder={'wait Name\\?\nline Randy\nwait Choice\\?\nline 2'} value={steps} onChange={(e) => setSteps(e.target.value)} /></label>
      <div className="mt-2 flex items-center gap-4">
        <button className={btn} disabled={busy} onClick={run}>{busy ? tr("Running…") : tr("Run and record…")}</button>
        <label className="flex items-center gap-2"><input type="checkbox" checked={net} onChange={(e) => setNet(e.target.checked)} />{" " + tr("Allow network")}</label>
      </div>
      {err && <p className="mt-2 text-red-300">{err}</p>}

      {runs.length > 0 && <>
        <p className="mt-4 text-slate-500">{tr("Runs of this program (tick two to compare)")}</p>
        <table className="mt-1 w-full text-left"><tbody>{runs.map((r) => (
          <tr key={r.id} className="border-t border-slate-800">
            <td className="w-6"><input type="checkbox" checked={pick.includes(r.id)} onChange={(e) => setPick((p) => (e.target.checked ? [...p.filter((x) => x !== r.id), r.id].slice(-2) : p.filter((x) => x !== r.id)))} /></td>
            <td className="font-mono"><button className="text-cyan-300 underline" onClick={() => show(r.id)}>{r.id}</button></td>
            <td>{exitText(r)}</td><td>{r.steps}{" " + tr("steps")}{r.stepsFailed ? <span className="text-amber-300"> ({r.stepsFailed}{" " + tr("failed)")}</span> : ''}</td><td>{r.files}{" " + tr("file change(s)")}</td>
          </tr>))}</tbody></table>
        <button className={`${btn} mt-2`} disabled={pick.length !== 2} onClick={compare}>{tr("Compare the two ticked runs")}</button>
      </>}

      {shown && screen && <div className="mt-4 rounded border border-slate-700 p-3">
        <div className="flex flex-wrap items-center gap-3"><span className="font-mono text-slate-100">{shown.run.id}</span><span className={shown.run.exitCode === 0 ? 'text-emerald-300' : 'text-amber-300'}>{exitText(shown.run)}</span><span className="text-slate-500">{shown.run.duration} s · {shown.run.sandbox.join(' · ')}</span>
          <button className={btn} disabled={added.has(shown.run.id)} onClick={() => { onAddEvidence(evidence(shown.run)); setAdded((s) => new Set(s).add(shown.run.id)); }}>{added.has(shown.run.id) ? tr("Added to evidence") : tr("Add to evidence")}</button></div>
        <div className="mt-2 grid gap-4 lg:grid-cols-[1fr_minmax(0,22rem)]">
          <div>
            <div className="flex items-center gap-2 text-slate-500">{tr("Screen at") + " "}<input type="range" min={0} max={Math.max(end, 0.001)} step={Math.max(end / 200, 0.001)} value={Math.min(at, end)} onChange={(e) => setAt(Number(e.target.value))} className="w-64" /> {Math.min(at, end).toFixed(2)}{" " + tr("s of") + " "}{end.toFixed(2)} s {at < end && <button className="underline" onClick={() => setAt(Infinity)}>{tr("end")}</button>}</div>
            <pre className="mt-1 overflow-auto rounded bg-black p-2 font-mono text-[11px] leading-tight text-slate-100" style={{ minHeight: '8rem' }}>{screen.lines.join('\n') || ' '}</pre>
          </div>
          <div>
            <p className="text-slate-500">{tr("Steps")}</p>
            {shown.run.steps.map((s, i) => <div key={i} className={s.result.ok ? '' : 'text-amber-300'}>{s.result.ok ? '✓' : '✗'} {i + 1}. <span className="font-mono">{s.wait_for !== undefined ? `wait ${s.wait_for}` : s.key ? `key ${s.key}` : s.send !== undefined ? `type ${JSON.stringify(s.send)}` : s.wait_ms !== undefined ? `pause ${s.wait_ms}` : s.resize ? `resize ${s.resize.join('x')}` : s.signal ? `signal ${s.signal}` : tr("end-input")}</span> <button className="text-slate-500 underline" onClick={() => setAt(s.result.done ?? s.result.at)}>{(s.result.done ?? s.result.at).toFixed(2)} s</button>{s.result.note ? <span className="text-slate-500"> — {s.result.note}</span> : null}</div>)}
            <p className="mt-2 text-slate-500">{tr("Files")}</p>
            {shown.run.files.length ? shown.run.files.map((f) => <div key={f.path + f.change} className="font-mono">{f.change} {f.path}{f.size !== undefined ? ` (${f.size} B)` : ''}</div>) : <div className="text-slate-500">{tr("none")}</div>}
            {shown.run.windows && <><p className="mt-2 text-slate-500">{tr("Registry (")}{shown.run.windows.registry.length}{" " + tr("change")}{shown.run.windows.registry.length === 1 ? '' : 's'}) · {shown.run.windows.wine}</p>{shown.run.windows.registry.slice(0, 300).map((c, i) => <div key={i} className="font-mono">{c.change} {c.key}{c.value ? ` "${c.value}"` : ''}{c.before !== undefined ? ` was ${c.before}` : ''}{c.after !== undefined ? ` = ${c.after}` : ''}</div>)}
              <p className="mt-2 text-slate-500">{tr("Windows DLLs loaded (")}{shown.run.windows.dlls.length})</p><div className="font-mono">{shown.run.windows.dlls.join(', ')}</div></>}
            {shown.run.activity.deleted.length > 0 && <><p className="mt-2 text-slate-500">{tr("Deleted while running")}</p>{shown.run.activity.deleted.map((e, i) => <div key={i} className="font-mono">{e.target}</div>)}</>}
            {shown.run.activity.executed.length > 1 && <><p className="mt-2 text-slate-500">{tr("Programs started")}</p>{shown.run.activity.executed.slice(1).map((e, i) => <div key={i} className="font-mono">{e.target}</div>)}</>}
            {shown.run.activity.network.length > 0 && <><p className="mt-2 text-slate-500">{tr("Network")}</p>{shown.run.activity.network.map((e, i) => <div key={i} className="font-mono">{e.call} {e.target} ({e.result})</div>)}</>}
            <p className="mt-2 break-all text-slate-500">{tr("Saved in") + " "}{shown.run.dir}</p>
          </div>
        </div>
      </div>}

      {cmp && <div className="mt-4 rounded border border-slate-700 p-3">
        <div>A <span className="font-mono">{cmp.a.id}</span>: {cmp.a.exit}</div><div>B <span className="font-mono">{cmp.b.id}</span>: {cmp.b.exit}</div>
        <p className={`mt-2 ${cmp.same ? 'text-emerald-300' : 'text-amber-300'}`}>{cmp.same ? tr("They behaved the same.") : tr("Differences:")}</p>
        {cmp.differences.map((d) => <div key={d}>• {d}</div>)}
        {cmp.screen.length > 0 && <><p className="mt-2 text-slate-500">{tr("Final screen (− A, + B)")}</p><pre className="overflow-auto rounded bg-black p-2 font-mono text-[11px]">{cmp.screen.map((d) => <div key={d.op + d.line} className={d.op === '+' ? 'text-emerald-300' : 'text-red-300'}>{d.op === '+' ? '+' : '−'} {d.line}</div>)}</pre></>}
        {[...cmp.files.onlyA.map((f) => `only in A: ${f}`), ...cmp.files.onlyB.map((f) => `only in B: ${f}`), ...cmp.files.differentContent.map((f) => `different content: ${f}`)].map((f) => <div key={f} className="font-mono">{f}</div>)}
      </div>}
    </Card>
  );
}
