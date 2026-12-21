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
import { analyseIq, formatHz, iqFromName, iqFromSigmf, type IqFormat, type IqInfo } from '../../core/iq';
import { radioEvidence } from './radioEvidence';

const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const th = 'py-1 pr-3 text-left font-normal text-slate-500';
const input = 'rounded border border-slate-700 bg-slate-900 px-2 py-1';
type Msg = { time?: number; model: string; protocol?: number; fields: Record<string, unknown> };
const FORMATS: IqFormat[] = ['cu8', 'cs8', 'cs16', 'cf32', 'am.s16', 'fm.s16'];

export function RadioInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [load, setLoad] = useState<{ loading: boolean; error?: string; bytes?: Uint8Array; info?: IqInfo; dataPath?: string }>({ loading: true });
  const [fmt, setFmt] = useState<IqFormat | ''>(''); const [rate, setRate] = useState(''); const [center, setCenter] = useState('');
  const [pick, setPick] = useState(0);
  const [rtl, setRtl] = useState<{ busy?: boolean; error?: string; messages?: Msg[]; analysis?: string; flexHint?: string; args?: string; version?: string | null }>({});
  const [flexEdit, setFlex] = useState<string | null>(null); const [analyze, setAnalyze] = useState(false);
  const [decs, setDecs] = useState<{ n: number; name: string; byDefault: boolean }[] | null>(null); const [decQ, setDecQ] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const name = target.name; let info = iqFromName(name); let bytes: Uint8Array; let dataPath = target.path;
        const read = async (p: string) => { const r = window.electron ? await window.electron.targetReadFile(p) : null; if (!r) throw new Error(`Not available: ${p}`); return new Uint8Array(r.buffer); };
        if (/\.sigmf-(meta|data)$/i.test(name) && target.path) {
          const meta = target.path.replace(/\.sigmf-(meta|data)$/i, '.sigmf-meta'); dataPath = target.path.replace(/\.sigmf-(meta|data)$/i, '.sigmf-data');
          info = iqFromSigmf(new TextDecoder().decode(await read(meta))); bytes = await read(dataPath);
        } else if (file) bytes = new Uint8Array(await file.arrayBuffer());
        else { if (!target.path) throw new Error('The file is not available.'); bytes = await read(target.path); }
        if (alive) { setLoad({ loading: false, bytes, info, dataPath }); setFmt(info.format ?? ''); setRate(info.rate ? String(info.rate) : ''); setCenter(info.centerHz ? String(info.centerHz) : ''); }
      } catch (e) { if (alive) setLoad({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
  }, [target.path, target.sha256, target.name, file]);
  const report = useMemo(() => {
    if (!load.bytes || !fmt || !Number(rate)) return null;
    try { return analyseIq(load.bytes, { format: fmt, rate: Number(rate), centerHz: Number(center) || undefined }); } catch (e) { return { error: (e as Error).message }; }
  }, [load.bytes, fmt, rate, center]);
  const ok = report && !('error' in report) ? report : null;
  useEffect(() => { if (ok && load.info) onEvidence(radioEvidence(target, load.info, ok, rtl.messages)); }, [ok, rtl.messages]); // eslint-disable-line react-hooks/exhaustive-deps
  const flex = flexEdit ?? ok?.bursts.find((x) => x.flex)?.flex?.replace('n=name', 'n=mine') ?? '';
  const decode = async (decoders?: number[] | 'all') => {
    if (!load.dataPath || !window.electron) return;
    setRtl({ busy: true });
    const r = await window.electron.radioDecode(load.dataPath, { format: fmt || undefined, rate: Number(rate) || undefined, centerHz: Number(center) || undefined, decoders, flex: flex.trim() ? [flex.trim()] : [], analyze });
    setRtl(r.ok ? { ...r.result } : { error: r.error });
  };
  if (load.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the recording…")}</p></Card>;
  if (load.error) return <Card className="p-5"><p className="text-sm text-red-300">{load.error}</p></Card>;
  const env = ok?.envelope ?? []; const top = Math.max(1e-6, ...env);
  const sel = ok?.bursts[pick];
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Radio recording")}</h3>
      <p className="mt-1 text-slate-400">{tr("Read by File Lens itself; the format and sample rate come from the") + " "}{load.info?.from ?? 'file name'}{" " + tr("and can be changed here.")}</p>
      {load.info?.notes.map((n) => <p key={n} className="text-slate-400">{n}</p>)}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label>{tr("Samples") + " "}<select className={input} value={fmt} onChange={(e) => setFmt(e.target.value as IqFormat)}><option value="">?</option>{FORMATS.map((f) => <option key={f}>{f}</option>)}</select></label>
        <label>{tr("Rate (samples/s)") + " "}<input className={`${input} w-28`} value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} /></label>
        <label>{tr("Centre (Hz)") + " "}<input className={`${input} w-32`} value={center} onChange={(e) => setCenter(e.target.value.replace(/[^\d.]/g, ''))} /></label>
      </div>
      {!ok && <p className="mt-2 text-amber-300">{report && 'error' in report ? report.error : tr("Choose the sample format and rate: the file name does not say them.")}</p>}
      {ok && <>
        <p className="mt-2">{ok.seconds.toFixed(3)} s · {ok.samples.toLocaleString()}{" " + tr("samples")}{ok.centerHz ? ` · ${formatHz(ok.centerHz)}` : ''}{" " + tr("· signal") + " "}{ok.snrDb}{" " + tr("dB above the noise ·") + " "}{ok.bursts.length}{" " + tr("burst(s)")}</p>
        {ok.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
        <svg viewBox={`0 0 ${env.length} 100`} preserveAspectRatio="none" className="mt-2 h-28 w-full rounded bg-slate-950">
          {ok.bursts.map((b, i) => <rect key={b.n} x={b.start / ok.envelopeStep} width={Math.max(1, b.length / ok.envelopeStep)} y={0} height={100} className={i === pick ? 'fill-amber-500/30' : 'fill-amber-500/10'} onClick={() => setPick(i)} />)}
          <polyline fill="none" stroke="currentColor" className="text-cyan-300" strokeWidth={1} vectorEffect="non-scaling-stroke" points={env.map((v, i) => `${i},${100 - (v / top) * 95}`).join(' ')} />
        </svg>
        <p className="text-slate-500">{tr("Signal strength over the whole recording; bursts are shaded (click one).")}</p>
        {ok.bursts.length > 0 && <div className="mt-2 max-h-64 overflow-auto"><table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>#</th><th className={th}>{tr("At")}</th><th className={th}>{tr("Length")}</th><th className={th}>{tr("Pulses")}</th><th className={th}>{tr("Pulse widths µs")}</th><th className={th}>{tr("Gaps µs")}</th><th className={th}>{tr("Coding")}</th><th className={th}>{tr("Bits")}</th></tr></thead>
          <tbody>{ok.bursts.map((b, i) => <tr key={b.n} className={`cursor-pointer border-t border-slate-800 align-top ${i === pick ? 'bg-amber-500/15' : 'hover:bg-slate-800/50'}`} onClick={() => setPick(i)}><td className="pr-3 text-slate-500">{b.n}</td><td className="pr-3">{(b.start * 1000).toFixed(1)}{" " + tr("ms")}</td><td className="pr-3">{(b.length * 1000).toFixed(1)}{" " + tr("ms")}</td><td className="pr-3">{b.pulses}</td><td className="pr-3">{b.pulseWidths.map((c) => `${c.us}×${c.count}`).join(' ')}</td><td className="pr-3">{b.gapWidths.slice(0, 4).map((c) => `${c.us}×${c.count}`).join(' ')}</td><td className="pr-3 text-cyan-200">{b.coding ?? ''}</td><td className="break-all text-amber-200">{[...new Set(b.rows ?? [])].join(' ')}</td></tr>)}</tbody></table></div>}
        {sel?.flex && <p className="mt-1">{tr("Burst") + " "}{sel.n}{" " + tr("as an rtl_433 flex decoder:") + " "}<span className="font-mono text-amber-200">{sel.flex}</span> <button className={btn} onClick={() => setFlex(sel.flex!.replace('n=name', 'n=mine'))}>{tr("Use it")}</button></p>}
      </>}
      <div className="mt-4 rounded border border-slate-700 p-3">
        <h4 className="text-slate-100">{tr("rtl_433 device decoders")}</h4>
        {!load.dataPath || !window.electron ? <p className="text-slate-500">{tr("Available in the desktop app.")}</p> : <>
          <p className="text-slate-400">{tr("Runs rtl_433 on this file only, in a sandbox without network.")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className={btn} disabled={rtl.busy} onClick={() => decode()}>{tr("Decode (default decoders)")}</button>
            <button className={btn} disabled={rtl.busy} onClick={() => decode('all')}>{tr("Decode with every decoder")}</button>
            <input className={`${input} w-[26rem] font-mono`} placeholder={tr("flex decoder, e.g. n=mine,m=OOK_PWM,s=400,l=1200,r=6000")} value={flex} onChange={(e) => setFlex(e.target.value)} />
            <label className="flex items-center gap-1"><input type="checkbox" checked={analyze} onChange={(e) => setAnalyze(e.target.checked)} />{" " + tr("Pulse analysis")}</label>
            <button className={btn} onClick={async () => { const r = await window.electron!.radioDecoders(''); setDecs(r.ok ? r.result.decoders : []); }}>{tr("List decoders")}</button>
          </div>
          {rtl.busy && <p className="mt-2 text-slate-400">{tr("Decoding…")}</p>}
          {rtl.error && <p className="mt-2 text-red-300">{rtl.error}</p>}
          {rtl.messages && <div className="mt-2"><p>{rtl.messages.length}{" " + tr("message(s) ·") + " "}{rtl.version} · <span className="font-mono text-slate-500">{tr("rtl_433") + " "}{rtl.args}</span></p>
            <table className="mt-1 w-full font-mono text-[11px]"><thead><tr><th className={th}>{tr("Time")}</th><th className={th}>{tr("Device")}</th><th className={th}>{tr("Decoder")}</th><th className={th}>{tr("Values")}</th></tr></thead>
              <tbody>{rtl.messages.map((m, i) => <tr key={i} className="border-t border-slate-800 align-top"><td className="pr-3">{m.time !== undefined ? `${m.time.toFixed(4)} s` : ''}</td><td className="pr-3 text-amber-200">{m.model}</td><td className="pr-3 text-slate-500">{m.protocol ?? 'flex'}</td><td className="break-all">{Object.entries(m.fields).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ')}</td></tr>)}</tbody></table></div>}
          {rtl.analysis && <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono text-[11px]">{rtl.analysis}</pre>}
          {decs && <div className="mt-2"><input className={`${input} w-64`} placeholder={tr("Find a decoder…")} value={decQ} onChange={(e) => setDecQ(e.target.value)} /><p className="mt-1 text-slate-500">{decs.length}{" " + tr("decoders; * = only when asked for")}</p>
            <div className="mt-1 max-h-60 overflow-auto font-mono text-[11px]">{decs.filter((d) => !decQ || d.name.toLowerCase().includes(decQ.toLowerCase())).map((d) => <div key={d.n}>[{d.n}]{d.byDefault ? ' ' : '*'} {d.name}</div>)}</div></div>}
        </>}
      </div>
    </Card>
  );
}
