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
import { createPortal } from 'react-dom';
import { Card } from '../../components/Card';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { compareWalkthroughs, listWalkthroughs, UiChange, UiTree, Walkthrough } from '../../../agent/desktopUi';

const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const input = 'mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono';
type List = ReturnType<typeof listWalkthroughs>;
type Compare = ReturnType<typeof compareWalkthroughs>;
type Pic = { title: string; width: number; height: number; data: string; step?: number; file?: string };

const stepLabel = (s: Walkthrough['steps'][number]) => (s.press !== undefined ? `press ${s.press}` : s.set_text !== undefined ? `set ${s.set_text} = ${s.text ?? ''}` : s.type !== undefined ? `type ${s.type}` : s.key !== undefined ? `key ${s.key}` : s.focus !== undefined ? `focus ${s.focus}` : s.wait_for !== undefined ? `wait ${s.wait_for}` : s.wait_ms !== undefined ? `pause ${s.wait_ms}` : `picture ${s.picture ?? ''}`);
const endText = (w: Walkthrough) => (w.stillRunning ? 'still running at the end (File Lens stopped it)' : w.signal ? `killed by ${w.signal}` : `exit code ${w.exitCode}`);
const changeText = (c: UiChange) => `${c.kind}: ${c.role}${c.name ? ` "${c.name}"` : ''}${c.inside ? ` (and ${c.inside} part${c.inside === 1 ? '' : 's'} inside)` : ''}${c.what ? ` — ${c.what}` : ''}`;

function TreeView({ tree }: { tree: UiTree }) {
  if (!tree.apps.length) return <p className="text-slate-500">{tr("no windows")}</p>;
  return (
    <div className="max-h-96 overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] leading-snug">
      {tree.apps.map((a) => <div key={a.pid + a.name}>
        <div className="text-slate-400">{a.name}{" " + tr("(process") + " "}{a.pid}{a.toolkit ? `, ${a.toolkit}` : ''})</div>
        {a.nodes.map((n) => {
          const flags = ['checked', 'focused', 'selected', 'pressed', 'expanded'].filter((s) => n.states.includes(s));
          const hidden = !n.states.includes('showing');
          return <div key={n.path} className={hidden ? 'text-slate-600' : 'text-slate-200'} style={{ paddingLeft: `${(n.depth + 1) * 12}px` }}>
            <span className="text-cyan-300">{n.role}</span>{n.name ? ` "${n.name}"` : ''}{n.text && n.text !== n.name ? <span className="text-emerald-300"> = {JSON.stringify(n.text.slice(0, 120))}</span> : null}{flags.length ? <span className="text-amber-300"> [{flags.join(', ')}]</span> : null}{hidden ? " " + tr("[hidden]") : ''} <span className="text-slate-600">#{n.path}</span>
          </div>;
        })}
      </div>)}
    </div>
  );
}

/** Desktop windows: walkthroughs of a program in the sandbox, and reading a running program's windows. */
export function DesktopWindowsPanel({ target, onAddEvidence }: { target: TargetRef; onAddEvidence: (e: Evidence[]) => void }) {
  const api = window.electron;
  const [args, setArgs] = useState(''); const [steps, setSteps] = useState(''); const [seconds, setSeconds] = useState(60); const [net, setNet] = useState(false); const [name, setName] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [list, setList] = useState<List>([]); const [shown, setShown] = useState<{ walkthrough: Walkthrough; pictures: Pic[] } | null>(null);
  const [pick, setPick] = useState<string[]>([]); const [cmp, setCmp] = useState<Compare | null>(null); const [added, setAdded] = useState<Set<string>>(new Set());
  const [apps, setApps] = useState<{ name: string; pid: number; windows: number }[] | null>(null); const [appPid, setAppPid] = useState(0); const [live, setLive] = useState<{ tree: UiTree; pictures: Pic[] } | null>(null);
  const [big, setBig] = useState<Pic | null>(null);
  useEffect(() => { let on = true; if (api && target.path) void api.uiList(target.path).then((r) => { if (on && r.ok) setList(r.result); }); return () => { on = false; }; }, [api, target.path]);
  if (!api || !target.path) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Desktop windows need the desktop app and a file on disk.")}</p></Card>;
  const refresh = async () => { const r = await api.uiList(target.path!); if (r.ok) setList(r.result); };
  const show = async (id: string) => { const r = await api.uiLoad(id); if (r.ok) { setShown(r.result); setCmp(null); } else setErr(r.error); };
  const run = async () => {
    setBusy(true); setErr('');
    const r = await api.uiWalk(target.path!, { args: args.match(/"[^"]*"|\S+/g)?.map((x) => x.replace(/^"|"$/g, '')) ?? [], steps, seconds, allowNetwork: net, name: name.trim() || undefined });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    await refresh(); await show(r.result.id);
  };
  const compare = async () => { if (pick.length !== 2) return; const r = await api.uiCompare(pick[0], pick[1]); if (r.ok) { setCmp(r.result); setShown(null); } else setErr(r.error); };
  const loadApps = async () => { setErr(''); const r = await api.uiApps(); if (r.ok) { setApps(r.result.filter((a) => a.windows > 0)); } else setErr(r.error); };
  const readLive = async () => { if (!appPid) return; setErr(''); const r = await api.uiTree(appPid); if (r.ok) setLive(r.result); else setErr(r.error); };
  const evidence = (w: Walkthrough) => {
    const src = `desktop walkthrough ${w.id} (sandbox; accessibility interface)`;
    return [makeEvidence(target, 'runtime', `Walkthrough ${w.id}: ${w.steps.length} step(s), ${w.steps.filter((s) => s.result.ok).length} succeeded; ${endText(w)}${w.note ? `; ${w.note}` : ''}`, src),
      ...w.changes.slice(0, 100).map((c) => makeEvidence(target, 'runtime', `Walkthrough ${w.id}: window ${changeText(c)}`, src)),
      ...w.files.map((f) => makeEvidence(target, 'runtime', `Walkthrough ${w.id}: file ${f.change} ${f.path}${f.size !== undefined ? ` (${f.size} bytes, sha256 ${f.sha256?.slice(0, 16)}…)` : ''}`, src))];
  };
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Desktop windows")}</h3>
      <p className="mt-1 text-slate-400">{tr("Starts the program in the sandbox (system read-only, its own empty home and /tmp, no network unless you allow it; it gets the screen and the accessibility link only), waits for its window, follows the steps, and keeps pictures of its windows, every window part before and after, what changed, and the files it made. File Lens asks first, and moves the mouse for \"press\". Steps, one per line:") + " "}<span className="font-mono">{tr("set Name = Randy")}</span> · <span className="font-mono">{tr("press Greet")}</span> · <span className="font-mono">{tr("press check box:Shout")}</span> · <span className="font-mono">{tr("wait HELLO")}</span> · <span className="font-mono">{tr("key Return")}</span> · <span className="font-mono">{tr("type text")}</span> · <span className="font-mono">{tr("pause 500")}</span> · <span className="font-mono">{tr("picture after")}</span>{" " + tr("(a part is named by its name, role:name, or #path from the tree)")}</p>
      <div className="mt-3 grid gap-2 md:grid-cols-4">
        <label className="md:col-span-2">{tr("Arguments")}<input className={input} value={args} onChange={(e) => setArgs(e.target.value)} /></label>
        <label>{tr("Time limit (s)")}<input type="number" min={5} max={900} className={input} value={seconds} onChange={(e) => setSeconds(Number(e.target.value) || 60)} /></label>
        <label>{tr("Name (optional)")}<input className={input} value={name} onChange={(e) => setName(e.target.value)} /></label>
      </div>
      <label className="mt-2 block">{tr("Steps")}<textarea className={`${input} h-24`} placeholder={'set text: = Randy\npicture typed\npress OK'} value={steps} onChange={(e) => setSteps(e.target.value)} /></label>
      <div className="mt-2 flex items-center gap-4">
        <button className={btn} disabled={busy} onClick={run}>{busy ? tr("Running…") : tr("Run and walk through…")}</button>
        <label className="flex items-center gap-2"><input type="checkbox" checked={net} onChange={(e) => setNet(e.target.checked)} />{" " + tr("Allow network")}</label>
      </div>
      {err && <p className="mt-2 text-red-300">{err}</p>}

      {list.length > 0 && <>
        <p className="mt-4 text-slate-500">{tr("Walkthroughs of this program (tick two to compare)")}</p>
        <table className="mt-1 w-full text-left"><tbody>{list.map((r) => (
          <tr key={r.id} className="border-t border-slate-800">
            <td className="w-6"><input type="checkbox" checked={pick.includes(r.id)} onChange={(e) => setPick((p) => (e.target.checked ? [...p.filter((x) => x !== r.id), r.id].slice(-2) : p.filter((x) => x !== r.id)))} /></td>
            <td className="font-mono"><button className="text-cyan-300 underline" onClick={() => show(r.id)}>{r.id}</button></td>
            <td>{r.steps}{" " + tr("steps")}{r.stepsFailed ? <span className="text-amber-300"> ({r.stepsFailed}{" " + tr("failed)")}</span> : ''}</td><td>{r.changes}{" " + tr("window change(s)")}</td><td>{r.pictures}{" " + tr("picture(s)")}</td><td>{r.files}{" " + tr("file(s)")}</td>
          </tr>))}</tbody></table>
        <button className={`${btn} mt-2`} disabled={pick.length !== 2} onClick={compare}>{tr("Compare the two ticked walkthroughs")}</button>
      </>}

      {shown && (() => { const w = shown.walkthrough; return <div className="mt-4 rounded border border-slate-700 p-3">
        <div className="flex flex-wrap items-center gap-3"><span className="font-mono text-slate-100">{w.id}</span><span className={w.steps.every((s) => s.result.ok) ? 'text-emerald-300' : 'text-amber-300'}>{w.steps.filter((s) => s.result.ok).length}{" " + tr("of") + " "}{w.steps.length}{" " + tr("steps done")}</span><span className="text-slate-500">{endText(w)} · {w.sandbox.join(' · ')}</span>
          <button className={btn} disabled={added.has(w.id)} onClick={() => { onAddEvidence(evidence(w)); setAdded((s) => new Set(s).add(w.id)); }}>{added.has(w.id) ? tr("Added to evidence") : tr("Add to evidence")}</button></div>
        {w.note && <p className="mt-2 text-amber-300">{w.note}</p>}
        <div className="mt-2 flex flex-wrap gap-3">{shown.pictures.filter((p) => p.data).map((p) => <figure key={p.file} className="cursor-pointer" onClick={() => setBig(p)}><img src={p.data} alt={p.title} className="max-h-40 rounded border border-slate-700" /><figcaption className="text-slate-500">{tr("step") + " "}{(p.step ?? 0) + 1}{p.title ? ` · ${p.title}` : ''}</figcaption></figure>)}</div>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="text-slate-500">{tr("Steps")}</p>
            {w.steps.map((s, i) => <div key={i} className={s.result.ok ? '' : 'text-amber-300'}>{s.result.ok ? '✓' : '✗'} {i + 1}. <span className="font-mono">{stepLabel(s)}</span>{s.result.path ? <span className="text-slate-500"> #{s.result.path}</span> : null}{s.result.note ? <span className="text-slate-500"> — {s.result.note}</span> : null}</div>)}
            <p className="mt-2 text-slate-500">{tr("What changed")}</p>
            {w.changes.length ? w.changes.map((c) => <div key={c.kind + c.path}>{changeText(c)}</div>) : <div className="text-slate-500">{tr("nothing")}</div>}
            <p className="mt-2 text-slate-500">{tr("Files")}</p>
            {w.files.length ? w.files.map((f) => <div key={f.path + f.change} className="font-mono">{f.change} {f.path}{f.size !== undefined ? ` (${f.size} B)` : ''}</div>) : <div className="text-slate-500">{tr("none")}</div>}
            {w.output.trim() && <><p className="mt-2 text-slate-500">{tr("Program output")}</p><pre className="max-h-40 overflow-auto rounded bg-black p-2 font-mono text-[11px]">{w.output.slice(-8000)}</pre></>}
            <p className="mt-2 break-all text-slate-500">{tr("Saved in") + " "}{w.dir}</p>
          </div>
          <div>
            <p className="text-slate-500">{tr("Windows at the end")}</p><TreeView tree={w.after} />
            <details className="mt-2"><summary className="cursor-pointer text-slate-500">{tr("Windows at the start")}</summary><TreeView tree={w.before} /></details>
          </div>
        </div>
      </div>; })()}

      {cmp && <div className="mt-4 rounded border border-slate-700 p-3">
        <div>A <span className="font-mono">{cmp.a.id}</span></div><div>B <span className="font-mono">{cmp.b.id}</span></div>
        <p className={`mt-2 ${cmp.same ? 'text-emerald-300' : 'text-amber-300'}`}>{cmp.same ? tr("They behaved the same.") : tr("Differences:")}</p>
        {cmp.differences.map((d) => <div key={d}>• {d}</div>)}
        {cmp.steps.map((s) => <div key={s.step} className="font-mono">{tr("step") + " "}{s.step}: A {s.a} | B {s.b}</div>)}
        {cmp.windows.map((c) => <div key={c.kind + c.path}>{tr("window") + " "}{c.kind === 'appeared' ? tr("only in B") : c.kind === 'gone' ? tr("only in A") : tr("differs")}: {c.role}{c.name ? ` "${c.name}"` : ''}{c.what ? ` — ${c.what}` : ''}</div>)}
        {[...cmp.files.onlyA.map((f) => `only in A: ${f}`), ...cmp.files.onlyB.map((f) => `only in B: ${f}`), ...cmp.files.differentContent.map((f) => `different content: ${f}`)].map((f) => <div key={f} className="font-mono">{tr("file") + " "}{f}</div>)}
      </div>}

      <div className="mt-6 border-t border-slate-800 pt-3">
        <p className="text-slate-100">{tr("A program that is already running")}</p>
        <p className="mt-1 text-slate-400">{tr("Reads every window part of a program open on this desktop, and takes a picture of its windows. Reading only: nothing is clicked or typed.")}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button className={btn} onClick={loadApps}>{apps ? tr("Refresh the list") : tr("List programs with windows")}</button>
          {apps && <select className="rounded border border-slate-700 bg-slate-900 px-2 py-1" value={appPid} onChange={(e) => setAppPid(Number(e.target.value))}><option value={0}>{tr("Choose a program…")}</option>{apps.map((a) => <option key={a.pid} value={a.pid}>{a.name}{" " + tr("(process") + " "}{a.pid})</option>)}</select>}
          {apps && <button className={btn} disabled={!appPid} onClick={readLive}>{tr("Read its windows")}</button>}
        </div>
        {live && <div className="mt-2">
          <div className="flex flex-wrap gap-3">{live.pictures.map((p, i) => <figure key={i} className="cursor-pointer" onClick={() => setBig(p)}><img src={p.data} alt={p.title} className="max-h-40 rounded border border-slate-700" /><figcaption className="text-slate-500">{p.title || 'window'}</figcaption></figure>)}</div>
          <div className="mt-2"><TreeView tree={live.tree} /></div>
        </div>}
      </div>
      {big && createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80" onClick={() => setBig(null)}><img src={big.data} alt={big.title} className="max-h-[90vh] max-w-[90vw] rounded border border-slate-600" /></div>, document.body)}
    </Card>
  );
}
