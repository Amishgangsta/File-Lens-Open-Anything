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
import { freedData, openSqlite, showValue, tableCounts, tableRows, type SqliteDb } from '../../core/sqlite';
import { sqliteEvidence } from './sqliteEvidence';

const tabBtn = (on: boolean) => `rounded px-2 py-1 ${on ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`;
const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const th = 'py-1 pr-3 text-left font-normal text-slate-500';
const PAGE = 200;

export function SqliteInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; main?: Uint8Array; wal?: Uint8Array }>({ loading: true });
  const [useWal, setUseWal] = useState(true);
  const [tab, setTab] = useState<'tables' | 'schema' | 'deleted'>('tables');
  const [table, setTable] = useState(''); const [page, setPage] = useState(0); const [find, setFind] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let b: Uint8Array; let w: Uint8Array | undefined;
        if (file) b = new Uint8Array(await file.arrayBuffer());
        else {
          const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!read) throw new Error('The file is not available.'); b = new Uint8Array(read.buffer);
          try { const r = await window.electron!.targetReadFile(`${target.path}-wal`); if (r) w = new Uint8Array(r.buffer); } catch { /* no -wal file */ }
        }
        if (alive) setState({ loading: false, main: b, wal: w });
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
  }, [target.path, target.sha256, file]);
  const opened = useMemo(() => {
    if (!state.main) return null;
    try { const db = openSqlite(state.main, { wal: state.wal, useWal }); const counts = tableCounts(db); const freed = freedData(db); return { db, counts, freed }; } catch (e) { return { error: (e as Error).message }; }
  }, [state.main, state.wal, useWal]);
  useEffect(() => { if (opened && 'db' in opened && opened.db) onEvidence(sqliteEvidence(target, opened.db, opened.counts, opened.freed)); }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = useMemo(() => {
    if (!opened || !('db' in opened) || !opened.db) return null;
    const name = table || opened.counts[0]?.name; if (!name) return null;
    try { return tableRows(opened.db as SqliteDb, name, { offset: 0, limit: 1_000_000 }); } catch (e) { return { error: (e as Error).message }; }
  }, [opened, table]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the database…")}</p></Card>;
  if (state.error || !opened) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  if ('error' in opened) return <Card className="p-5"><p className="text-sm text-red-300">{opened.error}</p></Card>;
  const { db, counts, freed } = opened; const h = db.header;
  const rows = current && 'rows' in current ? current.rows.filter((r) => !find || r.values.some((v) => showValue(v, 100000).toLowerCase().includes(find.toLowerCase()))) : [];
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("SQLite database")}</h3>
      <p className="mt-1">{h.pageCount.toLocaleString()}{" " + tr("pages ×") + " "}{h.pageSize}{" " + tr("bytes ·") + " "}{h.encoding}{" " + tr("· written by SQLite") + " "}{h.sqliteVersion}{" " + tr("· changed") + " "}{h.changeCounter}{" " + tr("times")}{h.userVersion ? ` · user_version ${h.userVersion}` : ''}{h.application ? ` · ${h.application}` : h.applicationId ? ` · application id 0x${h.applicationId.toString(16)}` : ''}{h.writeVersion === 2 ? " " + tr("· WAL mode") : ''} · {h.freelistCount}{" " + tr("free pages")}</p>
      <p className="text-slate-400">{tr("Read by File Lens itself: no SQL is run and the file is not changed.")}</p>
      {db.wal && <div className="mt-2 rounded border border-slate-700 p-2">
        <p>{tr("Waiting changes (-wal file):") + " "}{db.wal.valid ? `${db.wal.frames} frames, ${db.wal.committedFrames} committed in ${db.wal.commits} transaction(s), ${db.wal.pages.length} pages newer than the main file` : tr("not readable")}</p>
        {db.wal.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
        {db.wal.valid && <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={useWal} onChange={(e) => { setUseWal(e.target.checked); setPage(0); }} />{" " + tr("Show the newest state (with the committed changes from the -wal file)")}</label>}
      </div>}
      {db.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
      <div className="mt-3 flex flex-wrap items-center gap-1">
        {([['tables', `Tables (${counts.length})`], ['schema', `Schema (${db.schema.length})`], ['deleted', `Deleted rows (${freed.rows.length})`]] as const).map(([k, l]) => <button key={k} className={tabBtn(tab === k)} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'tables' && <div className="mt-3 grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="max-h-[70vh] overflow-auto">{counts.map((t) => <button key={t.name} className={`block w-full rounded px-2 py-1 text-left ${(table || counts[0]?.name) === t.name ? 'bg-amber-500/15 text-amber-200' : 'hover:bg-slate-800/50'}`} onClick={() => { setTable(t.name); setPage(0); setFind(''); }}><span className="font-mono">{t.name}</span> <span className="text-slate-500">{t.rows.toLocaleString()}</span></button>)}</div>
        <div>
          {current && 'error' in current && <p className="text-red-300">{current.error}</p>}
          {current && 'rows' in current && <>
            <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-slate-100">{current.table}</span><span className="text-slate-500">{current.total.toLocaleString()}{" " + tr("rows")}{current.withoutRowid ? " " + tr("· WITHOUT ROWID") : ''}</span>
              <input className="ml-auto w-56 rounded border border-slate-700 bg-slate-900 px-2 py-1" placeholder={tr("Show rows containing…")} value={find} onChange={(e) => { setFind(e.target.value); setPage(0); }} />
              {rows.length > PAGE && <><button className={btn} disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button><span>{page * PAGE + 1}–{Math.min(rows.length, (page + 1) * PAGE)}{" " + tr("of") + " "}{rows.length.toLocaleString()}</span><button className={btn} disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage(page + 1)}>›</button></>}</div>
            <div className="mt-2 max-h-[65vh] overflow-auto"><table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr>{!current.withoutRowid && <th className={th}>{tr("rowid")}</th>}{current.columns.map((c) => <th key={c} className={th}>{c}</th>)}</tr></thead>
              <tbody>{rows.slice(page * PAGE, (page + 1) * PAGE).map((r, i) => <tr key={`${String(r.rowid)}-${i}`} className="border-t border-slate-800 align-top">{!current.withoutRowid && <td className="pr-3 text-slate-500">{String(r.rowid)}</td>}{r.values.map((v, k) => <td key={k} className={`max-w-[28rem] break-words pr-3 ${v === null ? 'text-slate-600' : typeof v === 'number' || typeof v === 'bigint' ? 'text-cyan-200' : v instanceof Uint8Array ? 'text-amber-200' : ''}`}>{showValue(v)}</td>)}</tr>)}</tbody></table></div>
          </>}
        </div>
      </div>}

      {tab === 'schema' && <div className="mt-3 space-y-2">{db.schema.map((s) => <div key={`${s.type}-${s.name}`} className="rounded border border-slate-800 p-2"><div><span className="text-slate-500">{s.type}</span> <span className="font-mono text-slate-100">{s.name}</span>{s.table !== s.name ? <span className="text-slate-500">{" " + tr("on") + " "}{s.table}</span> : null}{s.rootPage ? <span className="text-slate-600">{" " + tr("· root page") + " "}{s.rootPage}</span> : null}</div>{s.sql && <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-slate-300">{s.sql}</pre>}</div>)}</div>}

      {tab === 'deleted' && <div className="mt-3">
        <p className="text-slate-400">{freed.freePages.length}{" " + tr("free pages (")}{freed.trunkPages.length}{" " + tr("list pages).") + " "}{freed.note}</p>
        {freed.rows.length ? <div className="mt-2 max-h-[65vh] overflow-auto"><table className="w-full font-mono text-[11px]"><thead className="sticky top-0 bg-slate-900"><tr><th className={th}>{tr("Page")}</th><th className={th}>{tr("rowid")}</th><th className={th}>{tr("Likely table")}</th><th className={th}>{tr("Values")}</th></tr></thead>
          <tbody>{freed.rows.slice(0, 2000).map((r, i) => <tr key={i} className="border-t border-slate-800 align-top"><td className="pr-3 text-slate-500">{r.page}</td><td className="pr-3">{String(r.rowid)}</td><td className="pr-3 text-slate-400">{r.table ?? '?'}</td><td className="break-words">{r.values.map((v) => showValue(v, 120)).join(' | ')}</td></tr>)}</tbody></table></div>
          : <p className="mt-2 text-slate-500">{tr("No deleted rows are readable (free pages were wiped, reused, or there are none).")}</p>}
      </div>}
    </Card>
  );
}
