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
import { disassemble, evmBytes, readEvm, type EvmReport } from '../../core/evm';
import { evmEvidence } from './evmEvidence';

async function readBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
  if (!read) throw new Error('The file is not available.');
  return new Uint8Array(read.buffer);
}

/** Ethereum contract bytecode: compiler, public functions, events, calls to other contracts, instruction listing. */
export function EvmInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: EvmReport; code?: Uint8Array }>({ loading: true });
  const [from, setFrom] = useState(0);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw = await readBytes(target, file);
        const r = readEvm(raw), all = evmBytes(raw);
        if (!alive) return;
        setState({ loading: false, r, code: r.runtime ? all.subarray(r.runtime.offset, r.runtime.offset + r.runtime.bytes) : all });
        onEvidence(evmEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const listing = useMemo(() => (state.code ? disassemble(state.code) : []), [state.code]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the contract…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const starts = new Map(r.functions.map((f) => [f.target, f]));
  const shown = listing.slice(from, from + 400);
  return (
    <Card className="space-y-3 p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Ethereum contract") + " "}{r.library && '(Solidity library)'} · {r.kind}</h3>
      <p className="text-slate-400">{r.bytes.toLocaleString()}{" " + tr("bytes")}{r.runtime && ` · runtime code at byte ${r.runtime.offset}, ${r.runtime.bytes.toLocaleString()} bytes`} · {r.instructions.toLocaleString()}{" " + tr("instructions")}{r.dataBytes > 0 && ` · ${r.dataBytes} bytes of data after the code`}
        {r.embeddedContractAt !== undefined && ` · carries another contract's code at byte ${r.embeddedContractAt} (it creates contracts)`}{tr(". Nothing was run.")}</p>
      <p>{tr("Compiler:") + " "}<span className="text-slate-100">{r.metadata?.compiler ?? 'not recorded'}</span>
        {r.metadata?.ipfs && <>{" " + tr("· source metadata on IPFS") + " "}<span className="break-all font-mono text-slate-400">{r.metadata.ipfs}</span></>}
        {r.metadata?.swarm && <>{" " + tr("· on Swarm") + " "}<span className="break-all font-mono text-slate-400">{r.metadata.swarm}</span></>}</p>
      {r.features.length > 0 && <p>{tr("Uses:") + " "}{r.features.join(' · ')}</p>}
      <div className="rounded border border-slate-700/60 p-3">
        <p className="font-semibold text-slate-200">{tr("Public functions (")}{r.functions.length}){r.rejectsPaymentsEverywhere && <span className="font-normal text-slate-400">{" " + tr("· no function accepts payments")}</span>}</p>
        <table className="mt-1 w-full font-mono text-[11px]"><tbody>{r.functions.map((f) => (
          <tr key={f.selector} className="border-t border-slate-800">
            <td className="pr-3 text-slate-100">0x{f.selector}</td><td className="pr-3 text-cyan-300">{f.name ?? <span className="text-slate-500">{tr("name not known")}</span>}</td>
            <td className="pr-3 text-slate-400">{tr("starts at") + " "}{f.target}</td><td className={f.payable ? 'text-amber-300' : 'text-slate-500'}>{f.payable === undefined ? '' : f.payable ? tr("accepts payments") : tr("refuses payments")}</td>
          </tr>))}</tbody></table>
        <p className="mt-1 text-slate-500">{tr("Names come from File Lens's list of common functions (ERC-20, ERC-721, ERC-1155, Ownable, AccessControl, proxies, Uniswap…); argument types of unknown functions are not worked out yet.")}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{tr("Events it emits (")}{r.events.length}{" " + tr("known)")}</p>
          <ul className="mt-1 font-mono text-[11px]">{r.events.map((e) => <li key={e.topic}>{e.name}</li>)}</ul></div>
        <div className="rounded border border-slate-700/60 p-3"><p className="font-semibold text-slate-200">{tr("Functions it calls on other contracts (")}{r.callsOut.length}{" " + tr("known)")}</p>
          <ul className="mt-1 font-mono text-[11px]">{r.callsOut.map((c) => <li key={c.selector}>{c.name} <span className="text-slate-500">0x{c.selector}</span></li>)}</ul></div>
      </div>
      <div className="rounded border border-slate-700/60 p-3">
        <div className="flex items-center gap-2"><p className="font-semibold text-slate-200">{tr("Instructions") + " "}{from + 1}–{Math.min(from + 400, listing.length)}{" " + tr("of") + " "}{listing.length.toLocaleString()}</p>
          <button disabled={from === 0} onClick={() => setFrom(Math.max(0, from - 400))} className="rounded bg-slate-800 px-2 py-0.5 disabled:opacity-40">{tr("Back")}</button>
          <button disabled={from + 400 >= listing.length} onClick={() => setFrom(from + 400)} className="rounded bg-slate-800 px-2 py-0.5 disabled:opacity-40">{tr("Next")}</button>
          <select onChange={(e) => { const i = listing.findIndex((x) => x.pc === Number(e.target.value)); if (i >= 0) setFrom(i); }} className="ml-auto rounded bg-slate-900 px-2 py-1">
            <option value="">{tr("Go to a function…")}</option>{r.functions.map((f) => <option key={f.selector} value={f.target}>{f.name ?? `0x${f.selector}`}</option>)}
          </select></div>
        <pre className="mt-2 max-h-96 overflow-y-auto font-mono text-[11px] leading-4">{shown.map((x) => `${starts.has(x.pc) ? `\n; ${starts.get(x.pc)!.name ?? '0x' + starts.get(x.pc)!.selector}\n` : ''}${String(x.pc).padStart(6)}  ${x.op.padEnd(14)} ${x.arg ? '0x' + x.arg : ''}`).join('\n')}</pre>
      </div>
    </Card>
  );
}
