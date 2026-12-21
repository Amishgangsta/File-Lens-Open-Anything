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
import { channelStats, decodeI2c, decodeSpi, decodeUart, fmtTime, guessBuses, levelAt, readLogic, type Frame, type LogicCapture } from '../../core/logic';
import { logicEvidence } from './logicEvidence';

const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const th = 'py-1 pr-3 text-left font-normal text-slate-500';
const input = 'rounded border border-slate-700 bg-slate-900 px-2 py-1';
type Dec = 'uart' | 'i2c' | 'spi';
const ROLES: Record<Dec, string[]> = { uart: ['rx'], i2c: ['scl', 'sda'], spi: ['clk', 'mosi', 'miso', 'cs'] };

function Waves({ cap, from, to, marks }: { cap: LogicCapture; from: number; to: number; marks: Frame[] }) {
  const W = 1000, rowH = 22, span = Math.max(1e-12, to - from);
  const x = (t: number) => ((t - from) / span) * W;
  return <svg viewBox={`0 0 ${W + 90} ${cap.channels.length * rowH + 4}`} className="w-full rounded bg-slate-950">
    {cap.channels.map((c, i) => {
      const y0 = i * rowH + 18, y1 = i * rowH + 6; let lvl = levelAt(c, from); let d = `M 90 ${lvl ? y1 : y0}`; let n = 0;
      for (const e of c.edges) { if (e <= from) continue; if (e >= to || ++n > 4000) break; d += ` H ${90 + x(e)} V ${lvl ? y0 : y1}`; lvl = (lvl ^ 1) as 0 | 1; }
      d += ` H ${90 + W}`;
      return <g key={c.name}><text x={2} y={y0 - 2} className="fill-slate-400 text-[10px]">{c.name.slice(0, 12)}</text><path d={d} fill="none" stroke="currentColor" className={c.edges.length ? 'text-emerald-300' : 'text-slate-600'} strokeWidth={1} /></g>;
    })}
    {marks.filter((f) => f.time >= from && f.time <= to).slice(0, 300).map((f, i) => <rect key={i} x={90 + x(f.time)} width={Math.max(1, x(f.end ?? f.time) - x(f.time))} y={0} height={cap.channels.length * rowH + 4} className="fill-amber-500/15" />)}
  </svg>;
}

export function LogicInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [st, setSt] = useState<{ loading: boolean; error?: string; cap?: LogicCapture }>({ loading: true });
  const [win, setWin] = useState<[number, number] | null>(null);
  const [dec, setDec] = useState<Dec>('uart'); const [roles, setRoles] = useState<Record<string, string>>({}); const [baud, setBaud] = useState(''); const [mode, setMode] = useState(0);
  const [result, setResult] = useState<{ error?: string; frames?: Frame[]; head?: string; text?: string } | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let b: Uint8Array;
        if (file) b = new Uint8Array(await file.arrayBuffer());
        else { const r = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!r) throw new Error('The file is not available.'); b = new Uint8Array(r.buffer); }
        const cap = await readLogic(b, target.name); if (alive) setSt({ loading: false, cap });
      } catch (e) { if (alive) setSt({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
  }, [target.path, target.sha256, target.name, file]);
  const cap = st.cap;
  const stats = useMemo(() => (cap ? channelStats(cap) : []), [cap]);
  const guesses = useMemo(() => (cap ? guessBuses(cap) : []), [cap]);
  useEffect(() => { if (cap) onEvidence(logicEvidence(target, cap, result?.frames && result.head ? [{ decoder: dec, summary: `${result.head}${result.text ? `: ${JSON.stringify(result.text.slice(0, 200))}` : ''}` }] : [])); }, [cap, result]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (d: Dec, r: Record<string, string>) => {
    if (!cap) return;
    try {
      if (d === 'uart') { const u = decodeUart(cap, { channel: r.rx, baud: Number(baud) || undefined }); setResult({ frames: u.frames, head: `UART on ${u.channel} at ${u.baud} baud ${u.settings}, ${u.frames.length} bytes${u.frames.some((f) => f.error) ? `, ${u.frames.filter((f) => f.error).length} with errors` : ''}`, text: u.text }); }
      else if (d === 'i2c') { const x = decodeI2c(cap, { scl: r.scl, sda: r.sda }); setResult({ frames: x.frames, head: `I²C on SCL=${r.scl} SDA=${r.sda}, ${x.frames.length} transactions` }); }
      else { const x = decodeSpi(cap, { clk: r.clk, mosi: r.mosi || undefined, miso: r.miso || undefined, cs: r.cs || undefined, mode }); setResult({ frames: x.frames, head: `SPI mode ${mode} on CLK=${r.clk}, ${x.frames.length} frames` }); }
    } catch (e) { setResult({ error: (e as Error).message }); }
  };
  if (st.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the recording…")}</p></Card>;
  if (st.error || !cap) return <Card className="p-5"><p className="text-sm text-red-300">{st.error}</p></Card>;
  const [from, to] = win ?? [0, cap.seconds];
  const zoom = (f: number) => { const mid = (from + to) / 2, half = ((to - from) / 2) * f; setWin([Math.max(0, mid - half), Math.min(cap.seconds, mid + half)]); };
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("Logic recording ·") + " "}{cap.format}</h3>
      <p className="mt-1">{cap.channels.length}{" " + tr("channels")}{cap.rate ? ` · ${cap.rate.toLocaleString()} samples/s` : ''} · {fmtTime(cap.seconds)}{Object.keys(cap.meta).length ? ` · ${Object.entries(cap.meta).filter(([k]) => /version|date|driver|model/i.test(k)).map(([k, v]) => `${k} ${v}`).join(' · ')}` : ''}</p>
      <p className="text-slate-400">{tr("Read and decoded by File Lens itself.")}</p>
      {cap.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
      <div className="mt-2 flex items-center gap-2"><span>{tr("Showing") + " "}{fmtTime(from)} – {fmtTime(to)}</span><button className={btn} onClick={() => zoom(0.25)}>{tr("Zoom in")}</button><button className={btn} onClick={() => zoom(4)}>{tr("Zoom out")}</button><button className={btn} onClick={() => setWin([Math.max(0, from - (to - from) / 2), Math.max(0, to - (to - from) / 2)])}>◀</button><button className={btn} onClick={() => setWin([Math.min(cap.seconds, from + (to - from) / 2), Math.min(cap.seconds, to + (to - from) / 2)])}>▶</button><button className={btn} onClick={() => setWin(null)}>{tr("All")}</button></div>
      <div className="mt-2"><Waves cap={cap} from={from} to={to} marks={result?.frames ?? []} /></div>
      <table className="mt-3 w-full font-mono text-[11px]"><thead><tr><th className={th}>{tr("Channel")}</th><th className={th}>{tr("Changes")}</th><th className={th}>{tr("Rests")}</th><th className={th}>{tr("Shortest level")}</th><th className={th}>{tr("~Frequency")}</th><th className={th}>{tr("High")}</th></tr></thead>
        <tbody>{stats.map((s) => <tr key={s.name} className="border-t border-slate-800"><td className="pr-3">{s.name}</td><td className="pr-3">{s.edges}</td><td className="pr-3">{s.idle ? tr("high") : tr("low")}</td><td className="pr-3">{s.shortest !== undefined ? fmtTime(s.shortest) : ''}</td><td className="pr-3">{s.frequency && s.edges > 16 ? `${Math.round(s.frequency).toLocaleString()} Hz` : ''}</td><td>{Math.round(s.dutyHigh * 100)}%</td></tr>)}</tbody></table>
      <div className="mt-3 rounded border border-slate-700 p-3">
        <h4 className="text-slate-100">{tr("Decode")}</h4>
        {guesses.length > 0 && <div className="mt-1 space-y-1">{guesses.map((g, i) => <p key={i}><button className={btn} onClick={() => { setDec(g.decoder); setRoles(g.channels); run(g.decoder, g.channels); }}>{tr("Decode") + " "}{g.decoder.toUpperCase()}</button> <span className="font-mono">{Object.entries(g.channels).map(([k, v]) => `${k}=${v}`).join(' ')}</span> <span className="text-slate-500">— {g.why}</span></p>)}</div>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select className={input} value={dec} onChange={(e) => { setDec(e.target.value as Dec); setRoles({}); }}><option value="uart">UART</option><option value="i2c">I²C</option><option value="spi">SPI</option></select>
          {ROLES[dec].map((r) => <label key={r}>{r} <select className={input} value={roles[r] ?? ''} onChange={(e) => setRoles({ ...roles, [r]: e.target.value })}><option value="">{r === 'miso' || r === 'cs' || r === 'mosi' ? tr("(none)") : '?'}</option>{cap.channels.map((c) => <option key={c.name}>{c.name}</option>)}</select></label>)}
          {dec === 'uart' && <label>{tr("baud") + " "}<input className={`${input} w-24`} placeholder={tr("find it")} value={baud} onChange={(e) => setBaud(e.target.value.replace(/\D/g, ''))} /></label>}
          {dec === 'spi' && <label>{tr("mode") + " "}<select className={input} value={mode} onChange={(e) => setMode(Number(e.target.value))}>{[0, 1, 2, 3].map((m) => <option key={m}>{m}</option>)}</select></label>}
          <button className={btn} onClick={() => run(dec, roles)}>{tr("Decode")}</button>
        </div>
        {result?.error && <p className="mt-2 text-red-300">{result.error}</p>}
        {result?.head && <p className="mt-2 text-slate-100">{result.head}</p>}
        {result?.text !== undefined && <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono">{result.text}</pre>}
        {result?.frames && <div className="mt-2 max-h-72 overflow-auto"><table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>{tr("Time")}</th><th className={th}>{tr("Data")}</th><th className={th}>{tr("Error")}</th></tr></thead>
          <tbody>{result.frames.slice(0, 5000).map((f, i) => <tr key={i} className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/50" onClick={() => { const pad = Math.max(((f.end ?? f.time) - f.time) * 2, 1e-5); setWin([Math.max(0, f.time - pad), Math.min(cap.seconds, (f.end ?? f.time) + pad)]); }}><td className="pr-3">{fmtTime(f.time)}</td><td className="pr-3 text-amber-200">{f.text}</td><td className="text-red-300">{f.error ?? ''}</td></tr>)}</tbody></table></div>}
        <p className="mt-2 text-slate-500">{tr("More decoders (100+): the agent tool filelens_logic_decode uses sigrok-cli when it is installed.")}</p>
      </div>
    </Card>
  );
}
