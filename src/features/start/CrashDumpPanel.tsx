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
import { hex64, type CoreDump, type CoreThread } from '../../core/coreDump';

const short = (p?: string) => p?.split('/').pop() ?? '';

/** Crash dump view: reason, process, threads with call chains and registers, modules, memory. */
export function CrashDumpPanel({ c }: { c: CoreDump }) {
  const [regsOf, setRegsOf] = useState<number | null>(null);
  const [tab, setTab] = useState<'threads' | 'modules' | 'memory' | 'aux'>('threads');
  const crashed = c.threads[0];
  const tabBtn = (k: typeof tab, label: string) => <button className={`mr-2 rounded px-2 py-1 ${tab === k ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`} onClick={() => setTab(k)}>{label}</button>;
  const thread = (t: CoreThread, i: number) => (
    <div key={t.tid} className="mt-3 rounded border border-slate-800 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-slate-100">{tr("Thread") + " "}{t.tid}{i === 0 ? <span className="ml-2 text-red-300">{tr("(got the signal)")}</span> : ''}</span>
        <button className="text-slate-400 underline" onClick={() => setRegsOf(regsOf === t.tid ? null : t.tid)}>{regsOf === t.tid ? tr("Hide registers") : `Registers (${t.registers.length})`}</button>
      </div>
      <table className="mt-2 w-full font-mono text-[11px]"><tbody>
        {t.frames.map((f, k) => (
          <tr key={k} className="border-t border-slate-800/60 align-top">
            <td className="w-8 text-slate-500">#{k}</td>
            <td className="w-40 pr-3">{hex64(f.pc, c.bits)}</td>
            <td className="pr-3 text-slate-100">{f.symbol ?? '?'}</td>
            <td className="pr-3 text-slate-400">{short(f.module)}{f.moduleOffset !== undefined ? ` +0x${f.moduleOffset.toString(16)}` : ''}</td>
            <td className="text-slate-500">{f.how}</td>
          </tr>))}
      </tbody></table>
      {t.stopReason && <p className="mt-1 text-[11px] text-slate-500">{tr("Chain ends:") + " "}{t.stopReason}</p>}
      {regsOf === t.tid && <div className="mt-2 grid grid-cols-2 gap-x-6 font-mono text-[11px] md:grid-cols-3">{t.registers.map(([n, v]) => <div key={n}><span className="inline-block w-16 text-slate-500">{n}</span>{hex64(v, c.bits)}</div>)}</div>}
    </div>
  );
  return (
    <div className="text-xs text-slate-300">
      <p className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-100">{c.summary}</p>
      <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1 md:grid-cols-2">
        {([['Program', c.executable ?? c.process.name], ['Command line', c.process.args], ['Process id', c.process.pid !== undefined ? `${c.process.pid} (parent ${c.process.ppid})` : undefined], ['User / group', c.process.uid !== undefined ? `${c.process.uid} / ${c.process.gid}` : undefined], ['CPU', `${c.arch}, ${c.bits}-bit`], ['Signal', c.signal.number ? `${c.signal.number} ${c.signal.name ?? ''}: ${c.signal.reason ?? ''}` : undefined], ['Faulting address', c.signal.address !== undefined ? hex64(c.signal.address, c.bits) : undefined], ['Sent by', c.signal.senderPid ? `process ${c.signal.senderPid} (user ${c.signal.senderUid})` : undefined]] as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><span className="text-slate-500">{k}:</span> <span className="break-all">{v}</span></div>)}
      </div>
      <div className="mt-4">{tabBtn('threads', `Threads and call chains (${c.threads.length})`)}{tabBtn('modules', `Program and libraries (${c.modules.length})`)}{tabBtn('memory', `Memory (${c.segments.length})`)}{tabBtn('aux', 'Start-up values')}</div>
      {tab === 'threads' && <>{crashed && thread(crashed, 0)}{c.threads.slice(1).map((t, i) => thread(t, i + 1))}</>}
      {tab === 'modules' && <table className="mt-2 w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Loaded at")}</th><th className="text-left">{tr("File")}</th><th className="text-left">{tr("Build id")}</th><th className="text-left">{tr("Names from")}</th></tr></thead><tbody>
        {c.modules.map((m) => <tr key={m.path} className="border-t border-slate-800/60 align-top"><td className="pr-3 font-mono">{hex64(m.start, c.bits)}</td><td className="break-all pr-3">{m.path}</td><td className="pr-3 font-mono text-slate-400">{m.buildId?.slice(0, 16) ?? ''}</td><td className="text-slate-400">{m.symbolsFrom ? tr("debug file") : tr("the file itself")}{m.unwindTables ? '' : tr(", no unwind tables")}</td></tr>)}
      </tbody></table>}
      {tab === 'memory' && <table className="mt-2 w-full font-mono text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Start")}</th><th className="text-right">{tr("Size")}</th><th className="text-right">{tr("Saved")}</th><th className="pl-3 text-left">{tr("Access")}</th><th className="text-left">{tr("File")}</th></tr></thead><tbody>
        {c.segments.map((s) => { const m = c.mappings.find((x) => s.start >= x.start && s.start < x.end); return <tr key={s.start} className="border-t border-slate-800/60"><td>{hex64(s.start, c.bits)}</td><td className="text-right">{s.size.toLocaleString()}</td><td className="text-right">{s.saved.toLocaleString()}</td><td className="pl-3">{s.flags}</td><td className="break-all text-slate-400">{m ? short(m.path) : s.start <= c.threads[0]?.sp && c.threads[0]?.sp < s.start + s.size ? tr("(stack of the crashed thread)") : ''}</td></tr>; })}
      </tbody></table>}
      {tab === 'aux' && <div className="mt-2 font-mono text-[11px]">{c.auxv.map(([k, v]) => <div key={k}><span className="inline-block w-56 text-slate-500">{k}</span>{v}</div>)}</div>}
      {c.notes.map((n) => <p key={n} className="mt-2 text-amber-300">{n}</p>)}
    </div>
  );
}
