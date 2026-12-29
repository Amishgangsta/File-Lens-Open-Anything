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
import { debugBreakAt } from './debugLinks';
import { useEffect, useMemo, useState } from 'react';
import { useHolo } from '../../workshop/holo';
import type { HoloData } from '../../workshop/model';
import { Card } from '../../components/Card';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { CodeFunction, CodeOverview, CodeRef, DecompileCache, FunctionDetail } from '../../core/code';
import type { CallPathReport, FeatureReport } from '../../../electron/featureFind';
import type { CodeNotes } from '../../../electron/codeNotes';

const hex = (n: number) => '0x' + n.toString(16);
const btn = 'rounded bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40';
const AUTO_START_BYTES = 20 * 1024 * 1024;
const LIST_LIMIT = 500;

type Side = 'functions' | 'imports' | 'strings' | 'bookmarks';
type Pane = 'disasm' | 'c' | 'calls' | 'bytes';

function CallTreeNode({ fn, depth, open, seen }: { fn: { name: string; addr: number }; depth: number; open: (a: number) => void; seen: Set<number> }) {
  const [kids, setKids] = useState<CodeRef[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const toggle = async () => {
    if (!expanded && !kids) {
      const r = await window.electron!.codeFunction(fn.addr);
      setKids(r.ok ? r.result.callees : []);
    }
    setExpanded(!expanded);
  };
  const loop = seen.has(fn.addr);
  return (
    <li>
      <span className="font-mono">
        {!loop && depth < 8 ? <button className="w-4 text-slate-500" onClick={toggle}>{expanded ? '▾' : '▸'}</button> : <span className="inline-block w-4" />}
        <button className="text-cyan-300 hover:underline" onClick={() => open(fn.addr)}>{fn.name}</button>
        <span className="text-slate-500"> {hex(fn.addr)}{loop ? " " + tr("(already above: recursion)") : ''}</span>
      </span>
      {expanded && kids && (
        <ul className="ml-4 border-l border-slate-800 pl-2">
          {kids.length === 0 && <li className="text-slate-500">{tr("calls nothing")}</li>}
          {kids.map((k) => <CallTreeNode key={k.to} fn={{ name: k.fn ?? hex(k.to), addr: k.fnAddr ?? k.to }} depth={depth + 1} open={open} seen={new Set([...seen, fn.addr])} />)}
        </ul>
      )}
    </li>
  );
}

export function CodeView({ target, onAddEvidence, debuggable }: { target: TargetRef; onAddEvidence: (e: Evidence[]) => void; debuggable?: boolean }) {
  const [tools, setTools] = useState<{ rizin: string | null; ghidra: string | null; builtin?: boolean } | null>(null);
  // Which engine finds functions and code: File Lens's own (no outside program) or rizin when installed.
  const [engine, setEngine] = useState<'builtin' | 'rizin'>('builtin');
  const [state, setState] = useState<{ phase: 'idle' | 'loading' | 'ready' | 'error'; error?: string; overview?: CodeOverview }>({ phase: 'idle' });
  const [progress, setProgress] = useState('');
  const [decomp, setDecomp] = useState<DecompileCache | null>(null);
  const [ghidra, setGhidra] = useState<{ running: boolean; stage?: string; error?: string }>({ running: false });
  const [side, setSide] = useState<Side>('functions');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'addr' | 'name' | 'size' | 'callers'>('addr');
  const [history, setHistory] = useState<number[]>([]);
  const [future, setFuture] = useState<number[]>([]);
  const [gotoText, setGotoText] = useState(''); const [gotoMsg, setGotoMsg] = useState('');
  const [place, setPlace] = useState<{ addr: number; section?: string; fileOffset: number | null } | null>(null);
  const [bytes, setBytes] = useState<{ addr: number; b?: number[]; error?: string } | null>(null);
  const [detail, setDetail] = useState<{ loading: boolean; error?: string; d?: FunctionDetail }>({ loading: false });
  const [pane, setPane] = useState<Pane>('disasm');
  /** C from File Lens's own decompiler, per function; and which decompiler the C tab shows. */
  const [ownC, setOwnC] = useState<Map<number, { code?: string; gotos?: number; error?: string }>>(new Map());
  const [cFrom, setCFrom] = useState<'builtin' | 'ghidra'>('builtin');
  const [xrefs, setXrefs] = useState<{ label: string; addr: number; refs?: CodeRef[]; error?: string } | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<(CodeNotes & { problem?: string }) | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ kind: 'name' | 'comment' | 'inline' | 'bookmark'; addr: number; text: string; error?: string } | null>(null);
  const [feat, setFeat] = useState<{ q: string; busy: boolean; error?: string; r?: FeatureReport } | null>(null);
  const [route, setRoute] = useState<{ from: string; to: string; busy: boolean; error?: string; r?: CallPathReport }>({ from: 'start', to: '', busy: false });

  const api = window.electron;

  const open = async (addr: number, fresh = false) => {
    if (!api) return;
    setHistory((h) => (fresh ? [addr] : [...h, addr])); setFuture([]);
    setDetail({ loading: true });
    const r = await api.codeFunction(addr);
    setDetail(r.ok ? { loading: false, d: r.result } : { loading: false, error: r.error });
  };
  // the debugger asks to show an address (the Code view's own addresses)
  const forward = () => {
    if (!future.length) return; const [next, ...rest] = future;
    setHistory((h) => [...h, next]); setFuture(rest); setDetail({ loading: true });
    api!.codeFunction(next).then((r) => setDetail(r.ok ? { loading: false, d: r.result } : { loading: false, error: r.error }));
  };
  /** Go to an address, a name or "offset:0x…" (a place in the file); the instruction there is selected. */
  const goTo = async (w: string) => {
    if (!api || !w.trim()) return; setGotoMsg('');
    const r = await api.codePlace(w.trim()); if (!r.ok) { setGotoMsg(r.error ?? 'Not found.'); return; }
    if (r.result.inFunction === null) { setGotoMsg(`${hex(r.result.addr)} is not inside a function${r.result.section ? ` (${r.result.section})` : ''}; its bytes are below.`); setPane('bytes'); setBytes({ addr: r.result.addr }); void api.codeBytes(r.result.addr, 256).then((b) => setBytes(b.ok ? { addr: r.result.addr, b: b.result } : { addr: r.result.addr, error: b.error })); return; }
    await open(r.result.addr); setSel(r.result.addr);
  };
  // the file offset and section of the open function
  const ownCAvailable = engine === 'builtin' && state.overview?.arch === 'x86';
  useEffect(() => { setOwnC(new Map()); }, [notes]); // a new name shows in the C code
  useEffect(() => {
    if (!api || !detail.d || pane !== 'c' || cFrom !== 'builtin' || !ownCAvailable) return;
    const a = detail.d.fn.addr; if (ownC.has(a)) return;
    void api.codeBuiltinC(a).then((r) => setOwnC((m) => new Map(m).set(a, r.ok ? { code: r.result.code, gotos: r.result.gotos } : { error: r.error })));
  }, [api, detail.d, pane, cFrom, ownCAvailable, ownC]);
  useEffect(() => { if (!api || !detail.d) return; const a = detail.d.fn.addr; void api.codePlace(hex(a)).then((r) => setPlace(r.ok ? { addr: a, section: r.result.section, fileOffset: r.result.fileOffset } : null)); }, [api, detail.d]);
  useEffect(() => {
    const on = (e: Event) => { void open((e as CustomEvent<{ address: number }>).detail.address); };
    window.addEventListener('filelens:code-goto', on); return () => window.removeEventListener('filelens:code-goto', on);
  });
  const start = async (use: 'builtin' | 'rizin' = engine) => {
    if (!api || !target.path) return;
    setState({ phase: 'loading' });
    setProgress('starting'); setOwnC(new Map());
    const r = await api.codeOpen(target.path, target.sha256, use);
    if (!r.ok) { setState({ phase: 'error', error: r.error }); return; }
    setDecomp(r.result.decompiled);
    setState({ phase: 'ready', overview: r.result.overview });
    void api.codeNotes().then((n) => { if (n.ok) setNotes(n.result); });
    const main = r.result.overview.functions.find((f) => f.name === 'main') ?? r.result.overview.functions.find((f) => /entry0|^entry$/.test(f.name));
    if (main) open(main.addr, true);
  };

  const back = () => {
    if (history.length < 2) return;
    const h = history.slice(0, -1);
    setFuture((f) => [history[history.length - 1], ...f]);
    setHistory(h);
    setDetail({ loading: true });
    api!.codeFunction(h[h.length - 1]).then((r) => setDetail(r.ok ? { loading: false, d: r.result } : { loading: false, error: r.error }));
  };

  useEffect(() => {
    if (!api) return;
    api.codeTools().then((t) => {
      setTools(t);
      // Small programs start straight away; large ones wait for a click.
      if (target.path && (target.size ?? 0) <= AUTO_START_BYTES) start();
    });
    const off = api.onCodeProgress((p) => (p.tool !== 'ghidra' ? setProgress(p.stage) : setGhidra((g) => ({ ...g, stage: p.stage }))));
    return () => { off(); api.codeClose(); };
    // Once per target (the parent keys this view by target).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const showXrefs = async (label: string, addr: number) => {
    setXrefs({ label, addr });
    const r = await api!.codeXrefs(addr);
    setXrefs(r.ok ? { label, addr, refs: r.result } : { label, addr, error: r.error });
  };

  const decompile = async (addrs: number[] | null) => {
    setGhidra({ running: true, stage: 'starting Ghidra' });
    const r = await api!.codeDecompile(addrs);
    if (r.ok) { setDecomp(r.result); setGhidra({ running: false }); } else setGhidra({ running: false, error: r.error });
  };

  const o = state.overview;
  // 3D: the open function in the middle, who calls it above, what it calls below; a click opens that one.
  const around = detail.d;
  const near = useMemo<HoloData | null>(() => {
    if (!around) return null;
    const me = around.fn.addr; const nodes = new Map<string, { id: string; label: string; level: number; state?: 'focus' | 'dim' }>(); const links = new Map<string, [string, string]>();
    const name = (n: string) => { const s = n.replace(/^(sym|fcn|imp|sym\.imp)\./, ''); return s.length > 26 ? `${s.slice(0, 25)}…` : s; };
    nodes.set(String(me), { id: String(me), label: name(around.fn.name), level: 0, state: 'focus' });
    const add = (addr: number | undefined, fn: string | undefined, level: number) => {
      if (addr === undefined || addr === me) return; const id = String(addr);
      if (!nodes.has(id)) { if ([...nodes.values()].filter((n) => n.level === level).length >= 8) return; nodes.set(id, { id, label: name(fn ?? `0x${addr.toString(16)}`), level }); }
      const pair: [string, string] = level < 0 ? [id, String(me)] : [String(me), id]; links.set(pair.join('>'), pair);
    };
    around.callers.forEach((r) => add(r.fnAddr ?? r.from, r.fn, -1)); around.callees.forEach((r) => add(r.fnAddr ?? r.to, r.fn, 1));
    return { kind: 'graph', nodes: [...nodes.values()], links: [...links.values()] };
  }, [around]);
  useHolo('case-code', near, (id) => { if (Number(id) !== around?.fn.addr) void open(Number(id)); });
  const list = useMemo(() => {
    if (!o) return [] as (CodeFunction | { addr: number; name: string; str: true } | { addr: number; name: string; imp: string })[];
    const q = query.trim().toLowerCase();
    if (side === 'strings') return o.strings.filter((s) => !q || s.text.toLowerCase().includes(q)).map((s) => ({ addr: s.addr, name: s.text, str: true as const }));
    if (side === 'bookmarks') return Object.entries(notes?.bookmarks ?? {}).filter(([, v]) => !q || v.label.toLowerCase().includes(q)).map(([a, v]) => ({ addr: parseInt(a, 16), name: `★ ${v.label}`, str: true as const, mark: true as const })).sort((a, b) => a.addr - b.addr);
    if (side === 'imports') return o.imports.filter((i) => !q || i.name.toLowerCase().includes(q) || i.library.toLowerCase().includes(q)).map((i) => ({ addr: i.addr, name: i.name, imp: i.library }));
    const fns = o.functions.filter((f) => !f.isImport && (!q || f.name.toLowerCase().includes(q) || hex(f.addr).includes(q)));
    const by: Record<typeof sort, (a: CodeFunction, b: CodeFunction) => number> = {
      addr: (a, b) => a.addr - b.addr, name: (a, b) => a.name.localeCompare(b.name), size: (a, b) => b.size - a.size, callers: (a, b) => b.callers - a.callers,
    };
    return [...fns].sort(by[sort]);
  }, [o, side, query, sort, notes]);

  const cFor = (addr: number) => decomp?.functions.find((f) => f.entry === addr);

  const addEvidence = (key: string, e: Evidence) => {
    if (added.has(key)) return;
    setAdded(new Set([...added, key]));
    onAddEvidence([e]);
  };

  if (!api) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("The code view needs the desktop app.")}</p></Card>;
  if (!target.path) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("The code view needs a file opened from disk (Open file…), not a dropped copy.")}</p></Card>;

  const d = detail.d;
  /** Save what the editor holds: a name, a comment above, an end-of-line note or a bookmark (empty = remove). */
  const saveEdit = async (remove = false) => {
    if (!edit) return; const text = remove ? '' : edit.text;
    if (edit.kind === 'name') { const r = await api.codeName(edit.addr, text); if (!r.ok) { setEdit({ ...edit, error: r.error }); return; } setNotes(r.result.notes); setState((st) => (st.overview ? { ...st, overview: { ...st.overview, functions: r.result.functions } } : st)); if (d) void open(d.fn.addr, true); }
    else if (edit.kind === 'bookmark') { const r = await api.codeBookmark(edit.addr, remove ? null : text); if (!r.ok) { setEdit({ ...edit, error: r.error }); return; } setNotes(r.result); }
    else { const r = await api.codeComment(edit.addr, text, edit.kind === 'inline'); if (!r.ok) { setEdit({ ...edit, error: r.error }); return; } setNotes(r.result); }
    setEdit(null);
  };
  /** Your notes at an instruction (any address inside it). */
  const notesAt = (box: Record<string, { text?: string; label?: string }> | undefined, lo: number, hi: number) => Object.entries(box ?? {}).filter(([a]) => { const v = parseInt(a, 16); return v >= lo && v < hi; }).map(([, v]) => v.text ?? v.label ?? '');
  const c = d ? cFor(d.fn.addr) : undefined;

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-100">{tr("Code view") + " "}<span className="text-xs font-normal text-slate-400">{tr("· functions, disassembly, cross-references, call trees and control flow; C-like code (Ghidra)")}</span></h3>
        <span className="flex items-center gap-2 text-[10px] text-slate-500">
          <label>{tr("Engine")}{' '}
            <select className="rounded bg-slate-900 px-1 py-0.5 text-[10px] text-slate-200" value={engine} disabled={state.phase === 'loading'}
              onChange={(e) => { const v = e.target.value as 'builtin' | 'rizin'; setEngine(v); if (state.phase !== 'idle') void start(v); }}>
              <option value="builtin">{tr("File Lens built-in")}</option>
              <option value="rizin" disabled={!tools?.rizin}>{tr("rizin")}{tools?.rizin ? '' : " " + tr("(not installed)")}</option>
            </select>
          </label>{tr("· Ghidra") + " "}{tools?.ghidra ? '✓' : tr("✗ not installed")}
        </span>
      </div>

      {state.phase === 'idle' && (
        <div className="mt-3 text-xs text-slate-300">
          {(target.size ?? 0) > AUTO_START_BYTES && <p>{tr("This program is") + " "}{((target.size ?? 0) / 1024 / 1024).toFixed(0)}{" " + tr("MB, so finding its functions can take a few minutes.")}</p>}
          <button className={`${btn} mt-2`} onClick={() => void start()}>{tr("Find functions and code")}</button>
        </div>
      )}
      {state.phase === 'loading' && <p className="mt-3 text-xs text-slate-400">{engine === 'rizin' ? tr("rizin") : tr("File Lens engine")}: {progress}…</p>}
      {state.phase === 'error' && <p className="mt-3 text-xs text-red-300">{state.error} <button className={btn} onClick={() => void start()}>{tr("Try again")}</button></p>}

      {o && (
        <>
          <p className="mt-2 text-[11px] text-slate-400">
            {o.format} · {o.arch} {o.bits}{tr("-bit · base") + " "}{hex(o.baseAddress)} · {o.functions.filter((f) => !f.isImport).length.toLocaleString()}{" " + tr("functions ·") + " "}{o.imports.length}{" " + tr("imports ·") + " "}{o.strings.length.toLocaleString()}{" " + tr("strings · analysed in") + " "}{o.seconds} s ({o.analysis})
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            <span>{tr("Ghidra C code:") + " "}{decomp ? `${decomp.decompiled.toLocaleString()} functions decompiled` : tr("not run yet")}</span>
            {tools?.ghidra && !ghidra.running && (!decomp || decomp.decompiled < o.functions.filter((f) => !f.isImport).length) && (
              <button className={btn} onClick={() => decompile(null)}>{tr("Decompile all functions with Ghidra")}</button>
            )}
            {ghidra.running && <><span className="text-amber-300">{ghidra.stage}…</span><button className={btn} onClick={() => api.codeStopGhidra()}>{tr("Stop")}</button></>}
            {ghidra.error && <span className="text-red-300">{ghidra.error}</span>}
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-[320px_1fr]">
            <div className="min-w-0 rounded border border-slate-700/60 p-2">
              <div className="flex gap-1">
                {(['functions', 'imports', 'strings', 'bookmarks'] as const).map((s) => (
                  <button key={s} onClick={() => setSide(s)} className={`rounded px-2 py-0.5 text-[11px] ${side === s ? 'bg-cyan-700 text-white' : 'bg-slate-800 text-slate-300'}`}>{s[0].toUpperCase() + s.slice(1)}</button>
                ))}
              </div>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("Search names, addresses or text")} className="mt-2 w-full rounded bg-slate-900 px-2 py-1 text-xs text-slate-100" />
              {side !== 'strings' && (
                <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="mt-1 w-full rounded bg-slate-900 px-1 py-0.5 text-[11px] text-slate-300">
                  <option value="addr">{tr("Sort by address")}</option><option value="name">{tr("Sort by name")}</option><option value="size">{tr("Biggest first")}</option><option value="callers">{tr("Most called first")}</option>
                </select>
              )}
              <p className="mt-1 text-[10px] text-slate-500">{list.length.toLocaleString()} {list.length > LIST_LIMIT ? `(showing ${LIST_LIMIT}; search to narrow)` : ''}</p>
              <ul className="mt-1 max-h-[560px] overflow-y-auto font-mono text-[11px]">
                {list.slice(0, LIST_LIMIT).map((f) => (
                  <li key={f.addr + f.name}>
                    <button
                      className={`w-full truncate rounded px-1 text-left hover:bg-slate-800 ${d?.fn.addr === f.addr ? 'bg-slate-800 text-cyan-200' : 'text-slate-300'}`}
                      title={f.name}
                      onClick={() => ('mark' in f ? open(f.addr) : 'str' in f ? showXrefs(`"${f.name.slice(0, 80)}"`, f.addr) : 'imp' in f ? showXrefs(f.imp ? `${f.name} (${f.imp})` : f.name, f.addr) : open(f.addr))}
                    >
                      <span className="text-slate-500">{hex(f.addr)}</span> {f.name}
                      {'imp' in f && <span className="text-slate-600"> {f.imp}</span>}
                      {'callers' in f && f.callers > 0 && <span className="text-slate-600"> ←{f.callers}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0 space-y-3">
              <div className="rounded border border-slate-700/60 p-2 text-xs">
                <p className="font-semibold text-slate-200">{tr("Find a feature")}</p>
                <p className="text-[10px] text-slate-500">{tr("Words from it (a message, a menu item, a file or API name); every word must appear, \"in quotes\" for an exact phrase. Shows the code that uses them and how it is reached.")}</p>
                <form className="mt-1 flex gap-1" onSubmit={async (ev) => { ev.preventDefault(); if (!feat?.q.trim()) return; setFeat({ q: feat.q, busy: true }); const r = await api.codeFeature(feat.q); setFeat({ q: feat.q, busy: false, ...(r.ok ? { r: r.result } : { error: r.error }) }); }}>
                  <input value={feat?.q ?? ''} onChange={(ev) => setFeat({ q: ev.target.value, busy: false })} placeholder={tr("e.g. save failed   or   \"Failed to load\"")} className="min-w-0 flex-1 rounded bg-slate-900 px-2 py-1 text-xs text-slate-100" />
                  <button className={btn} disabled={feat?.busy || !feat?.q.trim()}>{feat?.busy ? tr("Looking…") : tr("Find")}</button>
                  {feat?.r && <button type="button" className={btn} disabled={added.has('feat' + feat.r.query)} onClick={() => addEvidence('feat' + feat.r!.query, makeEvidence(target, 'derived', `Feature "${feat.r!.query}": ${feat.r!.summary}${feat.r!.functions.length ? ` Main functions: ${feat.r!.functions.slice(0, 8).map((f) => `${f.name}@${f.address}`).join(', ')}` : ''}`, 'rizin strings, imports and names; axt on each match; direct-call graph'))}>{added.has('feat' + feat.r.query) ? tr("Added to evidence") : tr("Add to evidence")}</button>}
                  {feat && <button type="button" className={btn} onClick={() => setFeat(null)}>{tr("Clear")}</button>}
                </form>
                {feat?.error && <p className="mt-1 text-red-300">{feat.error}</p>}
                {feat?.r && (
                  <div className="mt-1 max-h-80 overflow-y-auto">
                    <p className="text-slate-300">{feat.r.summary} <span className="text-slate-500">{tr("(searched") + " "}{feat.r.searched.strings.toLocaleString()}{" " + tr("strings,") + " "}{feat.r.searched.imports}{" " + tr("imports,") + " "}{feat.r.searched.functions.toLocaleString()}{" " + tr("functions)")}</span></p>
                    {feat.r.notes.map((n, i) => <p key={i} className="text-[10px] text-amber-200/80">{n}</p>)}
                    {feat.r.functions.length > 0 && <p className="mt-1 font-semibold text-slate-300">{tr("Functions")}</p>}
                    <ul className="font-mono text-[11px]">
                      {feat.r.functions.map((f) => (
                        <li key={f.address} className="mt-0.5">
                          <button className="text-cyan-300 hover:underline" onClick={() => open(parseInt(f.address, 16))}>{f.name}</button> <span className="text-slate-500">{f.address} · {f.uses.length}{" " + tr("match(es)")}</span>
                          <div className="pl-3 text-[10px] text-slate-400">{f.uses.slice(0, 3).join(' · ')}</div>
                          <div className="pl-3 text-[10px] text-slate-500">{f.fromStart ? `from start: ${['start', ...f.fromStart].join(' → ')}` : f.fromExported ? `from exported: ${f.fromExported.join(' → ')}` : tr("no direct chain from the start (reached through a pointer?)")}</div>
                        </li>
                      ))}
                    </ul>
                    {feat.r.joins.length > 0 && <><p className="mt-1 font-semibold text-slate-300">{tr("Ties them together")}</p><ul className="font-mono text-[11px]">{feat.r.joins.slice(0, 12).map((j) => <li key={j.address}><button className="text-cyan-300 hover:underline" onClick={() => open(parseInt(j.address, 16))}>{j.name}</button> <span className="text-slate-500">→ {j.ties.join(', ')}</span></li>)}</ul></>}
                    {(feat.r.strings.length > 0 || feat.r.imports.length > 0) && <p className="mt-1 font-semibold text-slate-300">{tr("Matching text and imports")}</p>}
                    <ul className="font-mono text-[11px]">
                      {feat.r.strings.slice(0, 40).map((t) => <li key={t.address}><button className="text-slate-200 hover:underline" onClick={() => showXrefs(`"${t.text.slice(0, 80)}"`, parseInt(t.address, 16))}>"{t.text.slice(0, 90)}"</button> <span className="text-slate-500">← {t.usedIn.join(', ') || 'no direct use'}</span></li>)}
                      {feat.r.imports.map((t) => <li key={t.address}><button className="text-slate-200 hover:underline" onClick={() => showXrefs(t.name, parseInt(t.address, 16))}>{t.name}</button> <span className="text-slate-500">← {t.usedIn.slice(0, 8).join(', ') || 'no direct use'}</span></li>)}
                    </ul>
                  </div>
                )}
                <p className="mt-2 font-semibold text-slate-200">{tr("Chain of calls")}</p>
                <form className="mt-1 flex flex-wrap gap-1" onSubmit={async (ev) => { ev.preventDefault(); if (!route.to.trim()) return; setRoute({ ...route, busy: true, error: undefined, r: undefined }); const r = await api.codeCallPath(route.from || 'start', route.to); setRoute((x) => ({ ...x, busy: false, ...(r.ok ? { r: r.result } : { error: r.error }) })); }}>
                  <input value={route.from} onChange={(ev) => setRoute({ ...route, from: ev.target.value })} placeholder={tr("from (start, a name or 0x…)")} className="w-40 rounded bg-slate-900 px-2 py-1 text-xs text-slate-100" />
                  <input value={route.to} onChange={(ev) => setRoute({ ...route, to: ev.target.value })} placeholder={d ? `to (e.g. ${d.fn.name})` : 'to (a name or 0x…)'} className="min-w-0 flex-1 rounded bg-slate-900 px-2 py-1 text-xs text-slate-100" />
                  {d && <button type="button" className={btn} onClick={() => setRoute({ ...route, to: d.fn.name })}>{tr("Use open function")}</button>}
                  <button className={btn} disabled={route.busy || !route.to.trim()}>{route.busy ? tr("Looking…") : tr("Find chain")}</button>
                </form>
                {route.error && <p className="mt-1 text-red-300">{route.error}</p>}
                {route.r && (
                  <div className="mt-1 text-[11px]">
                    <p className="text-slate-300">{route.r.found ? `${route.r.calls} call(s):` : route.r.summary}</p>
                    {route.r.found && <p className="font-mono">{route.r.chain.map((c, i) => <span key={i}>{i > 0 && <span className="text-slate-500"> → </span>}{c.address ? <button className="text-cyan-300 hover:underline" onClick={() => open(parseInt(c.address!, 16))}>{c.name}</button> : <span className="text-slate-400">{c.name}</span>}</span>)}</p>}
                    {route.r.notes.slice(1).map((n, i) => <p key={i} className="text-[10px] text-amber-200/80">{n}</p>)}
                    <p className="text-[10px] text-slate-500">{route.r.notes[0]}</p>
                  </div>
                )}
              </div>

              {xrefs && (
                <div className="rounded border border-slate-700/60 p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-200">{tr("Where") + " "}{xrefs.label}{" " + tr("is used (")}{hex(xrefs.addr)})</p>
                    <span className="flex gap-1">
                      {xrefs.refs && xrefs.refs.length > 0 && (
                        <button className={btn} disabled={added.has('x' + xrefs.addr)} onClick={() => addEvidence('x' + xrefs.addr, makeEvidence(target, 'code-xrefs', `${xrefs.label} at ${hex(xrefs.addr)} is referenced from ${xrefs.refs!.length} place(s): ${xrefs.refs!.slice(0, 12).map((r) => `${r.fn ?? '?'}@${hex(r.from)}`).join(', ')}${xrefs.refs!.length > 12 ? ', …' : ''}`, `rizin axt @ ${hex(xrefs.addr)}`))}>
                          {added.has('x' + xrefs.addr) ? tr("Added to evidence") : tr("Add to evidence")}
                        </button>
                      )}
                      <button className={btn} onClick={() => setXrefs(null)}>{tr("Close")}</button>
                    </span>
                  </div>
                  {!xrefs.refs && !xrefs.error && <p className="text-slate-400">{tr("Looking…")}</p>}
                  {xrefs.error && <p className="text-red-300">{xrefs.error}</p>}
                  {xrefs.refs?.length === 0 && <p className="text-slate-400">{tr("No references found. Code can still reach it indirectly (for example through a computed pointer).")}</p>}
                  <ul className="mt-1 max-h-56 overflow-y-auto font-mono text-[11px]">
                    {xrefs.refs?.map((r, i) => (
                      <li key={i} className="text-slate-300">
                        <span className="text-slate-500">{hex(r.from)}</span> <span className="text-slate-500">{r.type}</span>{' '}
                        {r.fnAddr !== undefined ? <button className="text-cyan-300 hover:underline" onClick={() => open(r.fnAddr!)}>{r.fn}</button> : <span>{tr("(outside any function)")}</span>}
                        {r.text && <span className="text-slate-400"> · {r.text}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded border border-slate-700/60 p-2">
                <form className="mb-2 flex flex-wrap items-center gap-1 text-[11px]" onSubmit={(ev) => { ev.preventDefault(); void goTo(gotoText); }}>
                  <input value={gotoText} onChange={(ev) => setGotoText(ev.target.value)} placeholder={tr("Go to: 0x401000, a name, or offset:0x400 (place in the file)")} className="min-w-0 flex-1 rounded bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100" />
                  <button className={btn} disabled={!gotoText.trim()}>{tr("Go")}</button>
                  {gotoMsg && <span className="w-full text-amber-300">{gotoMsg}</span>}
                </form>
                {notes?.problem && <p className="mb-2 text-xs text-red-300">{notes.problem}</p>}
                {detail.loading && <p className="text-xs text-slate-400">{tr("Loading…")}</p>}
                {detail.error && <p className="text-xs text-red-300">{detail.error}</p>}
                {!d && !detail.loading && !detail.error && <p className="text-xs text-slate-400">{tr("Pick a function on the left.")}</p>}
                {d && !detail.loading && (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <button className={btn} disabled={history.length < 2} onClick={back}>{tr("← Back")}</button>
                      <button className={btn} disabled={!future.length} onClick={forward}>{tr("Forward →")}</button>
                      <p className="min-w-0 flex-1 truncate font-mono text-xs text-slate-100">{d.fn.name} <span className="text-slate-500">{hex(d.fn.addr)}{place && place.addr === d.fn.addr ? ` · ${place.section ?? ''}${place.fileOffset !== null ? ` file offset ${hex(place.fileOffset)}` : ''}` : ''} · {d.fn.size.toLocaleString()}{" " + tr("bytes ·") + " "}{d.fn.blocks}{" " + tr("blocks ·") + " "}{d.ops.length.toLocaleString()}{" " + tr("instructions")}</span></p>
                      <button className={btn} title={tr("Your own name for this function, kept for this file")} onClick={() => setEdit({ kind: 'name', addr: d.fn.addr, text: notes?.names['0x' + d.fn.addr.toString(16)]?.name ?? d.fn.name })}>{tr("Rename")}</button>
                      <button className={btn} onClick={() => showXrefs(d.fn.name, d.fn.addr)}>{tr("Where is this used?")}</button>
                      <button
                        className={btn}
                        disabled={added.has('f' + d.fn.addr)}
                        onClick={() => addEvidence('f' + d.fn.addr, makeEvidence(target, 'code-function', `Function ${d.fn.name} at ${hex(d.fn.addr)} (${d.ops.length} instructions) is called from ${d.callers.length} place(s) and calls: ${d.callees.map((x) => x.fn ?? hex(x.to)).slice(0, 25).join(', ') || 'nothing'}`, `rizin pdf, axt and afx @ ${hex(d.fn.addr)}`))}
                      >
                        {added.has('f' + d.fn.addr) ? tr("Added to evidence") : tr("Add to evidence")}
                      </button>
                      {debuggable && <button className={btn} title={tr("Adds a stop point here in the Linux program's Debugger tab")} onClick={() => debugBreakAt(d.fn.addr)}>{tr("Stop here in the debugger")}</button>}
                    </div>
                    {notes?.names['0x' + d.fn.addr.toString(16)]?.was && <p className="mt-1 text-[10px] text-slate-500">{tr("Your name; it was") + " "}{notes.names['0x' + d.fn.addr.toString(16)].was}.</p>}
                    {sel !== null && !edit && d.ops.some((op) => op.addr === sel) && (
                      <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-slate-300">
                        <span className="font-mono text-cyan-200">{hex(sel)}</span>
                        <button className={btn} onClick={() => setEdit({ kind: 'comment', addr: sel, text: notes?.comments[hex(sel)]?.text ?? '' })}>{tr("Comment above")}</button>
                        <button className={btn} onClick={() => setEdit({ kind: 'inline', addr: sel, text: notes?.inline[hex(sel)]?.text ?? '' })}>{tr("Note at end of line")}</button>
                        <button className={btn} onClick={() => setEdit({ kind: 'bookmark', addr: sel, text: notes?.bookmarks[hex(sel)]?.label ?? '' })}>{tr("Bookmark")}</button>
                        <button className={btn} onClick={() => setEdit({ kind: 'name', addr: sel, text: notes?.names[hex(sel)]?.name ?? '' })}>{tr("Name this address")}</button>
                        <button className={btn} onClick={() => setSel(null)}>×</button>
                      </div>
                    )}
                    {edit && (
                      <form className="mt-2 flex flex-wrap items-center gap-1 text-[11px]" onSubmit={(ev) => { ev.preventDefault(); void saveEdit(); }}>
                        <span className="text-slate-300">{{ name: 'Name', comment: 'Comment above', inline: 'End-of-line note', bookmark: 'Bookmark' }[edit.kind]}{" " + tr("at") + " "}<span className="font-mono">{hex(edit.addr)}</span>:</span>
                        <input autoFocus value={edit.text} onChange={(ev) => setEdit({ ...edit, text: ev.target.value, error: undefined })} placeholder={edit.kind === 'name' ? 'e.g. load_save_file (no spaces)' : ''} className="min-w-0 flex-1 rounded bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100" />
                        <button className={btn}>{tr("Save")}</button>
                        <button type="button" className={btn} onClick={() => void saveEdit(true)}>{edit.kind === 'name' ? tr("Back to the original name") : tr("Remove")}</button>
                        <button type="button" className={btn} onClick={() => setEdit(null)}>{tr("Cancel")}</button>
                        {edit.error && <span className="w-full text-red-300">{edit.error}</span>}
                      </form>
                    )}
                    <div className="mt-2 flex gap-1">
                      {([['disasm', 'Disassembly'], ['c', 'C code'], ['calls', `Calls (${d.callers.length} in, ${d.callees.length} out)`], ['bytes', 'Bytes']] as const).map(([k, l]) => (
                        <button key={k} onClick={() => { setPane(k); if (k === 'bytes' && api && (!bytes || bytes.addr !== d.fn.addr)) { setBytes({ addr: d.fn.addr }); void api.codeBytes(d.fn.addr, Math.max(16, Math.min(65536, d.fn.size || 256))).then((b) => setBytes(b.ok ? { addr: d.fn.addr, b: b.result } : { addr: d.fn.addr, error: b.error })); } }} className={`rounded px-2 py-0.5 text-[11px] ${pane === k ? 'bg-cyan-700 text-white' : 'bg-slate-800 text-slate-300'}`}>{l}</button>
                      ))}
                    </div>

                    {pane === 'disasm' && (
                      <div className="mt-2 max-h-[560px] overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] leading-4">
                        {d.ops.map((op, i) => { const hi = d.ops[i + 1]?.addr ?? op.addr + Math.max(1, op.bytes.length / 2); const above = notesAt(notes?.comments, op.addr, hi), marks = notesAt(notes?.bookmarks, op.addr, hi), tail = notesAt(notes?.inline, op.addr, hi); return (
                          <div key={op.addr}>
                          {above.map((t, k) => <div key={'c' + k} className="whitespace-pre-wrap text-emerald-300/90">; {t}</div>)}
                          {marks.map((t, k) => <div key={'b' + k} className="text-amber-300">; ★ {t}</div>)}
                          <div className={`whitespace-pre text-slate-300 ${sel === op.addr ? 'bg-slate-800' : ''}`}>
                            <button className="text-slate-600 hover:text-cyan-300" title={tr("Comment, bookmark or name this place")} onClick={() => setSel(sel === op.addr ? null : op.addr)}>{op.addr.toString(16).padStart(8, '0')}  </button>
                            <span className={op.type === 'call' || op.type === 'ucall' ? 'text-amber-200' : /jmp|cjmp/.test(op.type) ? 'text-sky-300' : op.type === 'ret' ? 'text-red-300' : ''}>{op.text}</span>
                            {op.target && op.jump !== undefined && op.jump !== d.fn.addr && (
                              <button className="ml-2 text-cyan-400 hover:underline" onClick={() => open(op.jump!)}>→ {op.target}</button>
                            )}
                            {tail.map((t, k) => <span key={k} className="ml-2 text-emerald-300/90">; {t}</span>)}
                          </div>
                          </div>
                        ); })}
                        {d.truncated && <p className="text-amber-300">{tr("Showing the first") + " "}{d.ops.length.toLocaleString()}{" " + tr("instructions.")}</p>}
                      </div>
                    )}

                    {pane === 'c' && (ownCAvailable || tools?.ghidra) && (
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                        <span>{tr("Decompiler:")}</span>
                        {ownCAvailable && <button className={cFrom === 'builtin' ? 'text-cyan-300 underline' : 'hover:text-cyan-300'} onClick={() => setCFrom('builtin')}>{tr("File Lens (built-in)")}</button>}
                        {tools?.ghidra && <button className={cFrom === 'ghidra' || !ownCAvailable ? 'text-cyan-300 underline' : 'hover:text-cyan-300'} onClick={() => setCFrom('ghidra')}>{tr("Ghidra")}</button>}
                      </div>
                    )}
                    {pane === 'c' && ownCAvailable && cFrom === 'builtin' && (() => { const oc = ownC.get(d.fn.addr); return (
                      <div className="mt-2">
                        {oc?.code ? (
                          <>
                            <div className="mb-1 flex justify-end">
                              <button className={btn} disabled={added.has('oc' + d.fn.addr)} onClick={() => addEvidence('oc' + d.fn.addr, makeEvidence(target, 'code-decompile', `C code for ${d.fn.name} at ${hex(d.fn.addr)} (${oc.code!.split('\n').length} lines)`, `File Lens built-in decompiler @ ${hex(d.fn.addr)}`, 'derived'))}>
                                {added.has('oc' + d.fn.addr) ? tr("Added to evidence") : tr("Add to evidence")}
                              </button>
                            </div>
                            <pre className="max-h-[560px] overflow-auto rounded bg-slate-950 p-2 text-[11px] leading-4 text-slate-200">{oc.code}</pre>
                            <p className="mt-1 text-[10px] text-slate-500">{tr("File Lens's own decompiler. Control flow, calls, strings and arithmetic come from the machine code; names (param_1, local_10) and types are guesses")}{oc.gotos ? tr(", and goto marks flow it could not put into if, while or switch") : ''}{tr(". The disassembly is the ground truth.")}</p>
                          </>
                        ) : oc?.error ? <p className="text-xs text-red-300">{oc.error}</p> : <p className="text-xs text-slate-400">{tr("Decompiling…")}</p>}
                      </div>
                    ); })()}
                    {pane === 'c' && !(ownCAvailable && cFrom === 'builtin') && (
                      <div className="mt-2">
                        {c?.code ? (
                          <>
                            <div className="mb-1 flex justify-end">
                              <button className={btn} disabled={added.has('c' + d.fn.addr)} onClick={() => addEvidence('c' + d.fn.addr, makeEvidence(target, 'code-decompile', `Ghidra C code for ${d.fn.name} at ${hex(d.fn.addr)} (${c.code!.split('\n').length} lines; Ghidra name ${c.name})`, `Ghidra decompiler @ ${hex(d.fn.addr)}`, 'derived'))}>
                                {added.has('c' + d.fn.addr) ? tr("Added to evidence") : tr("Add to evidence")}
                              </button>
                            </div>
                            <pre className="max-h-[560px] overflow-auto rounded bg-slate-950 p-2 text-[11px] leading-4 text-slate-200">{c.code}</pre>
                            <p className="mt-1 text-[10px] text-slate-500">{tr("Ghidra's reconstruction. It reads like C but names, types and some logic are guesses; the disassembly is the ground truth.")}</p>
                          </>
                        ) : c?.error ? <p className="text-xs text-red-300">{tr("Ghidra could not decompile this function:") + " "}{c.error}</p> : (
                          <div className="text-xs text-slate-300">
                            <p>{tr("Not decompiled yet.")}</p>
                            {tools?.ghidra ? (
                              <div className="mt-2 flex gap-2">
                                <button className={btn} disabled={ghidra.running} onClick={() => decompile([d.fn.addr])}>{tr("Decompile this function")}</button>
                                <button className={btn} disabled={ghidra.running} onClick={() => decompile(null)}>{tr("Decompile all functions")}</button>
                              </div>
                            ) : <p className="text-slate-400">{tr("Ghidra is not installed.")}{state.overview?.arch !== 'x86' ? ' File Lens\'s own decompiler reads x86 and x86-64 programs; this one is ' + (state.overview?.arch ?? 'another processor') + ', so use the disassembly and flow map.' : engine !== 'builtin' ? " " + tr("Choose File Lens's own engine in the Engine menu for its built-in decompiler.") : ''}</p>}
                            <p className="mt-1 text-[10px] text-slate-500">{tr("The first Ghidra run on a program imports and analyses it (about a minute for small programs, much longer for large ones). Results are saved, so it is only paid once per file.")}</p>
                            {ghidra.running && <p className="mt-1 text-amber-300">{ghidra.stage}…</p>}
                          </div>
                        )}
                      </div>
                    )}

                    {pane === 'bytes' && bytes && (
                      <div className="mt-2 max-h-[560px] overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] leading-4 text-slate-300">
                        {bytes.error && <p className="text-red-300">{bytes.error}</p>}
                        {!bytes.b && !bytes.error && <p className="text-slate-400">{tr("Reading…")}</p>}
                        {bytes.b && Array.from({ length: Math.ceil(bytes.b.length / 16) }, (_, r) => { const row = bytes.b!.slice(r * 16, r * 16 + 16); return <div key={r} className="whitespace-pre"><span className="text-slate-600">{(bytes.addr + r * 16).toString(16).padStart(8, '0')}  </span>{row.map((x) => x.toString(16).padStart(2, '0')).join(' ').padEnd(48)} <span className="text-slate-500">{row.map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')}</span></div>; })}
                      </div>
                    )}

                    {pane === 'calls' && (
                      <div className="mt-2 grid gap-3 text-[11px] md:grid-cols-2">
                        <div>
                          <p className="font-semibold text-slate-200">{tr("Called from (")}{d.callers.length})</p>
                          <ul className="mt-1 max-h-72 overflow-y-auto font-mono">
                            {d.callers.length === 0 && <li className="text-slate-500">{tr("No callers found. It may be the entry point or be reached through a computed pointer.")}</li>}
                            {d.callers.map((r, i) => (
                              <li key={i}>{r.fnAddr !== undefined ? <button className="text-cyan-300 hover:underline" onClick={() => open(r.fnAddr!)}>{r.fn}</button> : <span className="text-slate-400">{tr("outside any function")}</span>}<span className="text-slate-500"> {r.type === 'CALL' ? tr("calls it") : r.type === 'DATA' ? tr("takes its address") : tr("jumps to it")}{" " + tr("at") + " "}{hex(r.from)}</span></li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold text-slate-200">{tr("Call tree (click ▸ to open a level)")}</p>
                          <ul className="mt-1 max-h-72 overflow-y-auto">
                            <CallTreeNode key={d.fn.addr} fn={{ name: d.fn.name, addr: d.fn.addr }} depth={0} open={(a) => open(a)} seen={new Set()} />
                          </ul>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
