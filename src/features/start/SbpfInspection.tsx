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
import { readSbpf, type SbpfInstruction, type SbpfReport } from '../../core/sbpf';
import { sbpfEvidence } from './sbpfEvidence';

async function readBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
  if (!read) throw new Error('The file is not available.');
  return new Uint8Array(read.buffer);
}
const hx = (n: number) => '0x' + n.toString(16);
type Tab = 'overview' | 'functions' | 'strings' | 'code';

/** Solana programs (sBPF) and Linux kernel eBPF objects. */
export function SbpfInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: SbpfReport & { listing?: SbpfInstruction[] } }>({ loading: true });
  const [tab, setTab] = useState<Tab>('overview');
  const [from, setFrom] = useState(0);
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = readSbpf(await readBytes(target, file), { listing: true });
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(sbpfEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const listing = useMemo(() => state.r?.listing ?? [], [state.r]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the program…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const starts = new Map(r.functions.map((f) => [f.address, f]));
  const fnName = (a: number) => starts.get(a)?.name ?? `fn_${a.toString(16)}`;
  const jump = (a: number) => { const i = listing.findIndex((x) => x.address >= a); if (i >= 0) { setFrom(Math.max(0, i)); setTab('code'); } };
  const ql = q.toLowerCase();
  const tabs: [Tab, string][] = [['overview', 'Overview'], ['functions', `Functions (${r.functions.length})`], ['strings', 'Messages and source'], ['code', `Instructions (${r.instructionCount.toLocaleString()})`]];
  return (
    <Card className="space-y-3 p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{r.kind === 'solana' ? tr("Solana program") : tr("Linux kernel eBPF object")} · {r.version}</h3>
      <p className="text-slate-400">{r.versionNote}. {r.elfType}{r.entry !== undefined && `, entry point ${hx(r.entry)}`}{tr(". Nothing was run.")}</p>
      <div className="flex gap-1">{tabs.map(([k, label]) => <button key={k} onClick={() => setTab(k)} className={`rounded px-3 py-1 ${tab === k ? 'bg-amber-500 text-slate-950' : 'bg-slate-800'}`}>{label}</button>)}</div>
      {tab === 'overview' && (
        <div className="space-y-3">
          <p>{r.framework && <>{tr("Built with") + " "}<span className="text-slate-100">{r.framework}</span>. </>}{r.rustc && <>{tr("Rust") + " "}{r.rustc}. </>}{r.license && <>{tr("License:") + " "}<span className="text-slate-100">{r.license}</span>. </>}
            {r.crates.length > 0 && <>{tr("Crates:") + " "}{r.crates.map((c) => `${c.name} ${c.version}`).join(', ')}. </>}
            {r.toolchain.length > 0 && <span className="text-slate-500">{tr("Toolchain:") + " "}{r.toolchain.join(' · ')}</span>}</p>
          {r.instructionNames.length > 0 && <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{tr("Instructions it handles (")}{r.instructionNames.length})</p>
            <p className="mt-1 font-mono text-[11px] text-cyan-300">{r.instructionNames.join(' · ')}</p>
            <p className="mt-1 text-slate-500">{tr("From the \"Instruction: …\" text each handler writes to the log.")}</p></div>}
          <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{r.kind === 'solana' ? tr("Runtime calls (syscalls)") : tr("Kernel helpers and functions")} ({r.syscalls.length})</p>
            <table className="mt-1 w-full font-mono text-[11px]"><tbody>{r.syscalls.map((s) => <tr key={s.name} className="border-t border-slate-800"><td className="pr-3 text-slate-100">{s.name}</td><td className="pr-3 text-slate-400">{s.calls}{" " + tr("call")}{s.calls === 1 ? '' : 's'}</td><td className="font-sans text-slate-400">{s.what}</td></tr>)}</tbody></table></div>
          {r.securityTxt && <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{tr("security.txt (who to contact)")}</p>
            <table className="mt-1 w-full text-[11px]"><tbody>{Object.entries(r.securityTxt).map(([k, v]) => <tr key={k}><td className="pr-3 text-slate-400">{k}</td><td className="break-all text-slate-100">{v || '—'}</td></tr>)}</tbody></table></div>}
          {r.programSections.length > 0 && <p>{tr("Program sections:") + " "}<span className="font-mono">{r.programSections.join(', ')}</span></p>}
          <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{tr("Sections")}</p>
            <table className="mt-1 w-full font-mono text-[11px]"><tbody>{r.sections.map((s) => <tr key={s.name + s.offset}><td className="pr-3">{s.name}</td><td className="pr-3 text-slate-400">{tr("at") + " "}{hx(s.address)}</td><td className="text-slate-400">{s.size.toLocaleString()}{" " + tr("bytes")}</td></tr>)}</tbody></table>
            <p className="mt-1 text-slate-500">{tr("Relocations:") + " "}{Object.entries(r.relocations.counts).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.</p></div>
          {r.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
        </div>)}
      {tab === 'functions' && (
        <table className="w-full font-mono text-[11px]"><thead><tr className="text-left text-slate-500"><th>{tr("Address")}</th><th>{tr("Name")}</th><th>{tr("Size")}</th><th>{tr("Calls out")}</th><th>{tr("Called from")}</th><th>{tr("Found by")}</th></tr></thead>
          <tbody>{r.functions.map((f) => <tr key={f.address} className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/50" onClick={() => jump(f.address)}>
            <td className="pr-3 text-slate-100">{hx(f.address)}</td><td className="pr-3 text-cyan-300">{f.name ?? <span className="text-slate-500">{tr("no name (stripped)")}</span>}</td><td className="pr-3">{f.size}</td><td className="pr-3">{f.calls}</td><td className="pr-3">{f.calledFrom}</td><td className="font-sans text-slate-400">{f.source.join(', ')}</td></tr>)}</tbody></table>)}
      {tab === 'strings' && (
        <div className="space-y-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filter…")} className="w-64 rounded bg-slate-900 px-2 py-1" />
          {([['Messages it logs', r.logs], ['Error messages', r.errors]] as [string, string[]][]).map(([title, list]) => (
            <div key={title} className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{title} ({list.length})</p>
              <ul className="mt-1 max-h-60 overflow-y-auto">{list.filter((x) => x.toLowerCase().includes(ql)).map((x) => <li key={x}>{x}</li>)}</ul></div>))}
          <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{tr("Places that can stop the program (panic locations: file, line, column) (")}{r.panicLocations.length})</p>
            <ul className="mt-1 max-h-72 overflow-y-auto font-mono text-[11px]">{r.panicLocations.filter((p) => p.file.toLowerCase().includes(ql)).map((p) => <li key={`${p.file}:${p.line}:${p.column}`}>{p.file}:{p.line}:{p.column}</li>)}</ul></div>
        </div>)}
      {tab === 'code' && (
        <div className="rounded border border-slate-700/60 p-3">
          <div className="flex items-center gap-2"><p className="font-semibold text-slate-200">{tr("Instructions") + " "}{from + 1}–{Math.min(from + 400, listing.length)}{" " + tr("of") + " "}{listing.length.toLocaleString()}</p>
            <button disabled={from === 0} onClick={() => setFrom(Math.max(0, from - 400))} className="rounded bg-slate-800 px-2 py-0.5 disabled:opacity-40">{tr("Back")}</button>
            <button disabled={from + 400 >= listing.length} onClick={() => setFrom(from + 400)} className="rounded bg-slate-800 px-2 py-0.5 disabled:opacity-40">{tr("Next")}</button>
            <select onChange={(e) => jump(Number(e.target.value))} className="ml-auto rounded bg-slate-900 px-2 py-1"><option value="">{tr("Go to a function…")}</option>
              {r.functions.map((f) => <option key={f.address} value={f.address}>{f.name ?? hx(f.address)}</option>)}</select></div>
          <pre className="mt-2 max-h-[32rem] overflow-y-auto font-mono text-[11px] leading-4">{listing.slice(from, from + 400).map((x) =>
            `${starts.has(x.address) ? `\n; ${fnName(x.address)}\n` : ''}${x.address.toString(16).padStart(8)}  ${x.mnemonic.padEnd(12)} ${x.operands}${x.kind === 'syscall' && r.syscalls.find((s) => s.name === x.syscall)?.what ? `   ; ${r.syscalls.find((s) => s.name === x.syscall)!.what}` : ''}`).join('\n')}</pre>
        </div>)}
    </Card>
  );
}
