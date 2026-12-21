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
import { readBeam, type BeamReport } from '../../core/beam';
import { beamEvidence } from './beamEvidence';

async function readBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
  if (!read) throw new Error('The file is not available.');
  return new Uint8Array(read.buffer);
}

const Box = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{title}</p><div className="mt-1">{children}</div></div>
);

/** An Erlang or Elixir compiled module: functions, calls out, attributes, compile info, docs and chunks. */
export function BeamInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: BeamReport }>({ loading: true });
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = readBeam(await readBytes(target, file));
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(beamEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const calls = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const i of state.r?.imports ?? []) m.set(i.module, [...(m.get(i.module) ?? []), `${i.name}/${i.arity}`]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [state.r]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the module…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r, lq = q.toLowerCase();
  const docOf = (n: string, a: number) => r.docs.find((d) => d.name === n && d.arity === a);
  return (
    <Card className="space-y-3 p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{r.language}{" " + tr("module") + " "}<span className="font-mono text-amber-300">{r.module}</span></h3>
      <p className="text-slate-400">{r.exports.length}{" " + tr("exported and") + " "}{r.locals.length}{" " + tr("local functions ·") + " "}{r.lambdas} {r.lambdas === 1 ? tr("lambda") : tr("lambdas")}{" " + tr("· calls into") + " "}{calls.length}{" " + tr("modules ·") + " "}{r.atoms}{" " + tr("atoms")}{r.literals !== undefined && ` · ${r.literals} literals`}
        {r.code && ` · code: ${r.code.functions} functions, ${r.code.labels} labels, highest opcode ${r.code.opcodeMax}`}{r.compilerVersion && ` · compiler ${r.compilerVersion}`}{tr(". Nothing was run.")}</p>
      {r.source && <p>{tr("Compiled from") + " "}<span className="break-all font-mono text-cyan-200">{r.source}</span></p>}
      {r.debugInfo && <p>{tr("Debug information:") + " "}{r.debugInfo}. {r.debugInfo.includes('empty') ? '' : tr("With this, the source can be rebuilt from the module.")}</p>}
      {r.error && <p className="text-red-300">{r.error}</p>}
      {r.moduleDoc === '(hidden)' && <p className="text-slate-500">{tr("Module documentation: marked hidden.")}</p>}
      {r.moduleDoc && r.moduleDoc !== '(hidden)' && <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded bg-slate-900 p-2 text-[11px]">{r.moduleDoc}</pre>}
      <div className="flex items-center gap-2"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search functions and calls")} className="w-64 rounded bg-slate-900 px-2 py-1 text-slate-100" /></div>
      <div className="grid gap-3 md:grid-cols-2">
        <Box title={`Exported functions (${r.exports.length})`}>
          <ul className="max-h-80 overflow-y-auto font-mono text-[11px]">{r.exports.filter((e) => !lq || e.name.toLowerCase().includes(lq)).map((e, i) => {
            const d = docOf(e.name, e.arity);
            return <li key={i} title={d?.doc}><span className="text-cyan-300">{e.name}</span>/{e.arity}{d?.signature && <span className="text-slate-500"> · {d.signature}</span>}{d?.doc && <span className="text-slate-400"> · {d.doc.split('\n')[0].slice(0, 120)}</span>}</li>;
          })}</ul>
        </Box>
        <Box title={`Local functions (${r.locals.length})`}>
          <ul className="max-h-80 overflow-y-auto font-mono text-[11px] text-slate-400">{r.locals.filter((e) => !lq || e.name.toLowerCase().includes(lq)).map((e, i) => <li key={i}>{e.name}/{e.arity}</li>)}</ul>
        </Box>
        <Box title={`Calls into other modules (${r.imports.length} functions in ${calls.length} modules)`}>
          <ul className="max-h-80 overflow-y-auto font-mono text-[11px]">{calls.filter(([m, f]) => !lq || m.toLowerCase().includes(lq) || f.some((x) => x.toLowerCase().includes(lq))).map(([m, f]) => <li key={m}><span className="text-amber-200">{m}</span>: <span className="text-slate-400">{f.join(', ')}</span></li>)}</ul>
        </Box>
        <Box title={tr("Attributes and compile information")}>
          <ul className="max-h-80 overflow-y-auto break-all font-mono text-[11px]">{[...r.attributes, ...r.compile].map((a, i) => <li key={i}><span className="text-slate-500">{a.key}</span> {a.value}</li>)}</ul>
        </Box>
      </div>
      {r.docs.some((d) => d.kind !== 'function') && (
        <Box title={`Other documented items (${r.docs.filter((d) => d.kind !== 'function').length})`}>
          <ul className="max-h-48 overflow-y-auto font-mono text-[11px]">{r.docs.filter((d) => d.kind !== 'function').map((d, i) => <li key={i}><span className="text-slate-500">{d.kind}</span> {d.name}/{d.arity}{d.doc && <span className="text-slate-400"> · {d.doc.split('\n')[0].slice(0, 120)}</span>}</li>)}</ul>
        </Box>
      )}
      <Box title={`Chunks (${r.chunks.length})`}>
        <table className="w-full font-mono text-[11px]"><tbody>{r.chunks.map((c, i) => <tr key={i}><td className="pr-3 text-slate-100">{c.id}</td><td className="pr-3 text-right">{c.size.toLocaleString()}{" " + tr("bytes")}</td><td className="text-slate-400">{c.meaning}</td></tr>)}</tbody></table>
      </Box>
    </Card>
  );
}
