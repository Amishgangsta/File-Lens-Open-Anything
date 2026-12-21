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
import { attrNames, fmtWhen, ntfsKind, openNtfs, REASONS, reasonNames, type NtfsStudy } from '../../core/ntfs';
import { ntfsEvidence } from './ntfsEvidence';

const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const tab = (on: boolean) => `rounded px-3 py-1 text-xs ${on ? 'bg-amber-500 text-slate-950' : 'border border-slate-700 text-slate-300 hover:border-amber-400'}`;
const th = 'py-1 pr-3 text-left font-normal text-slate-500';
const input = 'rounded border border-slate-700 bg-slate-900 px-2 py-1';
const size = (n?: number) => (n === undefined ? '' : n.toLocaleString());
const SHOW = 2000;

export function NtfsInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [st, setSt] = useState<{ loading: boolean; error?: string; s?: NtfsStudy }>({ loading: true });
  const [pair, setPair] = useState<{ mft?: Uint8Array; usn?: Uint8Array; name?: string }>({});
  const [view, setView] = useState<'files' | 'journal' | 'summary'>('summary');
  const [q, setQ] = useState(''); const [onlyDel, setOnlyDel] = useState(false); const [reason, setReason] = useState(0);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const head = file ? new Uint8Array(await file.slice(0, 65536).arrayBuffer()) : (await window.electron?.targetReadRange(target.path ?? '', 0, 65536))?.bytes;
        if (!head) throw new Error('The file is not available.');
        const kind = ntfsKind(new Uint8Array(head), target.name); if (!kind) throw new Error('Not an NTFS MFT, change journal or volume image.');
        const read = async (o: number, l: number) => (file ? new Uint8Array(await file.slice(o, o + l).arrayBuffer()) : new Uint8Array((await window.electron!.targetReadRange(target.path!, o, l))!.bytes));
        let bytes: Uint8Array | undefined;
        if (kind !== 'image') { if (file) bytes = new Uint8Array(await file.arrayBuffer()); else { const r = await window.electron!.targetReadFile(target.path!); if (!r) throw new Error('The file is not available.'); bytes = new Uint8Array(r.buffer); } }
        const s = await openNtfs(kind, { read, bytes }, pair);
        if (alive) { setSt({ loading: false, s }); setView(s.usn ? 'journal' : 'files'); }
      } catch (e) { if (alive) setSt({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
  }, [target.path, target.sha256, target.name, file, pair]);
  const s = st.s;
  useEffect(() => { if (s) onEvidence(ntfsEvidence(target, s)); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = useMemo(() => { if (!s?.mft) return []; const t = q.toLowerCase(); return s.mft.entries.filter((e) => (!onlyDel || !e.inUse) && (!t || (e.path ?? e.name).toLowerCase().includes(t) || e.streams.some((x) => x.name.toLowerCase().includes(t)))); }, [s, q, onlyDel]);
  const recs = useMemo(() => { if (!s?.usn) return []; const t = q.toLowerCase(); return s.usn.filter((r) => (!reason || (r.reasons & reason) >>> 0 === reason) && (!t || (r.path ?? r.name).toLowerCase().includes(t))); }, [s, q, reason]);
  const pick = (want: 'mft' | 'usn') => { const el = document.createElement('input'); el.type = 'file'; el.onchange = async () => { const f = el.files?.[0]; if (!f) return; const b = new Uint8Array(await f.arrayBuffer()); setPair(want === 'mft' ? { mft: b, name: f.name } : { usn: b, name: f.name }); }; el.click(); };
  if (st.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the NTFS records…")}</p></Card>;
  if (st.error || !s) return <Card className="p-5"><p className="text-sm text-red-300">{st.error}</p></Card>;
  const m = s.summary;
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{s.kind === 'image' ? tr("NTFS volume image") : s.kind === 'mft' ? tr("NTFS file table ($MFT)") : tr("NTFS change journal ($J)")}{pair.name ? ` + ${pair.name}` : ''}</h3>
      <p className="mt-1">{s.boot ? `Clusters ${s.boot.clusterSize} bytes · serial ${s.boot.serial} · ` : ''}{s.mft ? `${s.mft.entries.length.toLocaleString()} MFT records (${s.mft.entries.filter((e) => !e.inUse).length.toLocaleString()} deleted) · ` : ''}{m ? `${m.records.toLocaleString()} journal records, ${fmtWhen(m.from)} – ${fmtWhen(m.to)}` : tr("no change journal")}</p>
      <p className="text-slate-400">{tr("Read by File Lens itself; nothing on the file is changed.")}</p>
      {s.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
      <div className="mt-2 flex flex-wrap gap-2">
        {s.kind === 'usn' && <button className={btn} onClick={() => pick('mft')}>{tr("Pair with the $MFT of the same volume…")}</button>}
        {s.kind === 'mft' && <button className={btn} onClick={() => pick('usn')}>{tr("Add the change journal ($J) of the same volume…")}</button>}
        {pair.name && <button className={btn} onClick={() => setPair({})}>{tr("Remove") + " "}{pair.name}</button>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {m && <button className={tab(view === 'summary')} onClick={() => setView('summary')}>{tr("What happened")}</button>}
        {s.usn && <button className={tab(view === 'journal')} onClick={() => setView('journal')}>{tr("Change journal")}</button>}
        {s.mft && <button className={tab(view === 'files')} onClick={() => setView('files')}>{tr("Files (MFT)")}</button>}
        {view !== 'summary' && <input className={`${input} w-72`} placeholder={tr("Filter by path or name")} value={q} onChange={(e) => setQ(e.target.value)} />}
        {view === 'files' && <label><input type="checkbox" checked={onlyDel} onChange={(e) => setOnlyDel(e.target.checked)} />{" " + tr("deleted only")}</label>}
        {view === 'journal' && <select className={input} value={reason} onChange={(e) => setReason(Number(e.target.value))}><option value={0}>{tr("any change")}</option>{REASONS.map(([b, n]) => <option key={b} value={b}>{n}</option>)}</select>}
      </div>
      {view === 'summary' && m && <div className="mt-3 grid grid-cols-2 gap-4">
        <div><h4 className="text-slate-100">{tr("Changes")}</h4><table className="mt-1 font-mono text-[11px]"><tbody>{Object.entries(m.reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k}><td className="pr-3">{k}</td><td>{v.toLocaleString()}</td></tr>)}</tbody></table></div>
        <div><h4 className="text-slate-100">{tr("Most changed")}</h4><table className="mt-1 font-mono text-[11px]"><tbody>{m.busiest.map((b) => <tr key={b.path}><td className="pr-3">{b.path}</td><td>{b.records}</td></tr>)}</tbody></table></div>
        <div className="col-span-2"><h4 className="text-slate-100">{tr("Renamed (")}{m.renames.length}){m.renamedTo.length ? ` · new extensions: ${m.renamedTo.map((x) => `${x.extension} ×${x.count}`).join(', ')}` : ''}</h4>
          <table className="mt-1 w-full font-mono text-[11px]"><tbody>{m.renames.slice(0, 200).map((r) => <tr key={r.usn} className="border-t border-slate-800"><td className="pr-3">{fmtWhen(r.time)}</td><td className="pr-3">{r.from}</td><td>→ {r.to}</td></tr>)}</tbody></table></div>
      </div>}
      {view === 'journal' && <div className="mt-2 max-h-[32rem] overflow-auto"><p className="text-slate-500">{recs.length.toLocaleString()}{" " + tr("record(s)")}{recs.length > SHOW ? `, first ${SHOW} shown` : ''}</p>
        <table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>{tr("Time (UTC)")}</th><th className={th}>USN</th><th className={th}>{tr("Path")}</th><th className={th}>{tr("What changed")}</th><th className={th}>{tr("Attributes")}</th><th className={th}>{tr("Note")}</th></tr></thead>
          <tbody>{recs.slice(0, SHOW).map((r) => <tr key={r.offset} className="border-t border-slate-800"><td className="pr-3 whitespace-nowrap">{fmtWhen(r.time)}</td><td className="pr-3">{r.usn}</td><td className="pr-3 text-amber-200">{r.path ?? r.name}</td><td className="pr-3">{reasonNames(r.reasons).join(', ')}</td><td className="pr-3">{attrNames(r.attributes).join(', ')}</td><td className="text-slate-400">{r.pathNote ?? ''}{r.extents ? `ranges ${r.extents.map((x) => `${x.offset}+${x.length}`).join(' ')}` : ''}</td></tr>)}</tbody></table></div>}
      {view === 'files' && s.mft && <div className="mt-2 max-h-[32rem] overflow-auto"><p className="text-slate-500">{files.length.toLocaleString()}{" " + tr("record(s)")}{files.length > SHOW ? `, first ${SHOW} shown` : ''}</p>
        <table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>{tr("Record")}</th><th className={th}>{tr("Path")}</th><th className={th}>{tr("Size")}</th><th className={th}>{tr("Created")}</th><th className={th}>{tr("Modified")}</th><th className={th}>{tr("Name recorded")}</th><th className={th}>{tr("Note")}</th></tr></thead>
          <tbody>{files.slice(0, SHOW).map((e) => <tr key={e.record} className={`border-t border-slate-800 ${e.inUse ? '' : 'text-red-300'}`}><td className="pr-3">{e.record}</td><td className="pr-3">{e.path}{e.dir && e.path !== '\\' ? '\\' : ''}{e.streams.map((x) => <span key={x.name} className="text-amber-300"> :{x.name} ({size(x.size)})</span>)}</td><td className="pr-3">{e.dir ? '' : size(e.size)}</td><td className="pr-3 whitespace-nowrap">{fmtWhen(e.si.created)}</td><td className="pr-3 whitespace-nowrap">{fmtWhen(e.si.modified)}</td><td className="pr-3 whitespace-nowrap">{fmtWhen(e.fn.created)}</td><td>{[e.inUse ? '' : 'deleted', ...e.notes.map(() => 'times changed?')].filter(Boolean).join(', ')}</td></tr>)}</tbody></table></div>}
    </Card>
  );
}
