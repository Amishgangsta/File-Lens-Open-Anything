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
import { readPyc, type PyCode, type PycReport } from '../../core/pyc';
import { pycEvidence } from './pycEvidence';

async function readBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
  if (!read) throw new Error('The file is not available.');
  return new Uint8Array(read.buffer);
}

const plural = (n: number | undefined, one: string, many: string) => `${n ?? 0} ${n === 1 ? one : many}`;

const KIND_COLOR: Record<PyCode['kind'], string> = { module: 'text-slate-100', class: 'text-amber-300', function: 'text-cyan-300', lambda: 'text-slate-400', comprehension: 'text-slate-500', other: 'text-slate-500' };

function CodeRow({ c, depth, q, open, setOpen }: { c: PyCode; depth: number; q: string; open: PyCode | null; setOpen: (c: PyCode) => void }) {
  const hit = (x: PyCode): boolean => !q || (x.qualname ?? x.name).toLowerCase().includes(q) || x.children.some(hit);
  if (!hit(c)) return null;
  const args = c.locals.slice(0, c.args + c.kwOnly + (c.flags.includes('*args') ? 1 : 0) + (c.flags.includes('**kwargs') ? 1 : 0));
  return (
    <>
      <li style={{ paddingLeft: depth * 14 }}>
        <button onClick={() => setOpen(c)} className={`text-left hover:underline ${open === c ? 'bg-slate-800' : ''}`}>
          <span className="text-slate-500">{c.kind === 'module' ? tr("module") : c.kind} </span>
          <span className={KIND_COLOR[c.kind]}>{c.name}</span>
          {(c.kind === 'function' || c.kind === 'lambda') && <span className="text-slate-400">({args.join(', ')})</span>}
          <span className="text-slate-600">{" " + tr("line") + " "}{c.firstLine}</span>
          {c.flags.includes('coroutine (async def)') && <span className="text-violet-300">{" " + tr("async")}</span>}
          {c.flags.includes('generator') && <span className="text-violet-300">{" " + tr("generator")}</span>}
        </button>
      </li>
      {c.children.filter((k) => k.kind !== 'comprehension').map((k, i) => <CodeRow key={i} c={k} depth={depth + 1} q={q} open={open} setOpen={setOpen} />)}
    </>
  );
}

/** A Python compiled file (.pyc): version, how it ties to its source, imports and the tree of classes and functions. */
export function PycInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: PycReport }>({ loading: true });
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<PyCode | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = readPyc(await readBytes(target, file));
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(pycEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const counts = useMemo(() => {
    const n: Record<string, number> = {};
    const walk = (c: PyCode) => { n[c.kind] = (n[c.kind] ?? 0) + 1; c.children.forEach(walk); };
    if (state.r?.module) walk(state.r.module);
    return n;
  }, [state.r]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the compiled Python…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r, sel = (open ?? r.module) as PyCode;
  return (
    <Card className="space-y-3 p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Compiled Python file")}</h3>
      <p>Python <span className="font-mono text-slate-100">{r.version ?? '?'}</span>{" " + tr("(magic number") + " "}{r.magic})
        {r.filename && <>{" " + tr("· compiled from") + " "}<span className="font-mono text-cyan-200">{r.filename}</span></>}
        {r.source?.kind === 'hash' && <>{" " + tr("· tied to its source by hash") + " "}<span className="font-mono">{r.source.hash}</span>{r.source.checked ? ' (Python checks it)' : ' (Python does not check it)'}</>}
        {r.source?.kind === 'time-and-size' && <>{" " + tr("· source last changed") + " "}{r.source.modified.replace('T', ' ').replace('.000Z', ' UTC')}{r.source.size !== undefined && `, ${r.source.size.toLocaleString()} bytes`}</>}
      </p>
      {r.error && <p className="text-red-300">{r.error}</p>}
      {r.module && <p className="text-slate-400">{r.codeObjects}{" " + tr("code objects:") + " "}{plural(counts.class, 'class', 'classes')}, {plural(counts.function, 'function', 'functions')}, {plural(counts.lambda, 'lambda', 'lambdas')}, {plural(counts.comprehension, 'comprehension', 'comprehensions')}{tr(". Nothing was run.")}</p>}
      <div className="rounded border border-slate-700/60 p-3">
        <p className="font-semibold text-slate-200">{tr("Imports (")}{r.imports.length})</p>
        <ul className="mt-1 max-h-40 overflow-y-auto font-mono text-[11px]">{r.imports.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </div>
      {r.module && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded border border-slate-700/60 p-3">
            <div className="flex items-center gap-2"><p className="font-semibold text-slate-200">{tr("Classes and functions")}</p>
              <input value={q} onChange={(e) => setQ(e.target.value.toLowerCase())} placeholder={tr("Search names")} className="ml-auto w-48 rounded bg-slate-900 px-2 py-1 text-slate-100" /></div>
            <ul className="mt-2 max-h-[28rem] overflow-y-auto whitespace-nowrap font-mono text-[11px]"><CodeRow c={r.module} depth={0} q={q} open={sel} setOpen={setOpen} /></ul>
          </div>
          <div className="rounded border border-slate-700/60 p-3">
            <p className="font-semibold text-slate-200">{sel.qualname ?? sel.name} <span className="font-normal text-slate-500">({sel.kind}{tr(", line") + " "}{sel.firstLine}, {sel.bytecodeBytes}{" " + tr("bytes of bytecode)")}</span></p>
            {sel.docstring && <pre className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-slate-900 p-2 text-[11px] text-slate-300">{sel.docstring}</pre>}
            {[['Arguments and local names', sel.locals], ['Names it uses (globals, attributes)', sel.names], ['Taken from the enclosing function', sel.freevars], ['Shared with inner functions', sel.cellvars], ['Imports', sel.imports], ['Text constants', sel.strings.slice(0, 300)]].filter(([, a]) => (a as string[]).length).map(([t, a]) => (
              <div key={t as string} className="mt-2"><p className="text-slate-400">{t as string} ({(a as string[]).length})</p>
                <p className="max-h-28 overflow-y-auto break-all font-mono text-[11px] text-slate-200">{(a as string[]).map((s) => JSON.stringify(s).slice(1, -1).slice(0, 200)).join(' · ')}</p></div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
