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
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { SqliteDb } from '../../core/sqlite';

/** Evidence for a SQLite database: what wrote it, its tables and their sizes, waiting changes, deleted rows. */
export function sqliteEvidence(target: TargetRef, db: SqliteDb, counts: { name: string; rows: number; columns: string[] }[], freed?: { freePages: number[]; trunkPages: number[]; rows: unknown[] }): Evidence[] {
  const h = db.header;
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'sqlite', obs, src, conf);
  const out = [ev(`SQLite database: ${h.pageCount} pages of ${h.pageSize} bytes, ${h.encoding}, last written by SQLite ${h.sqliteVersion}, changed ${h.changeCounter} times${h.userVersion ? `, user_version ${h.userVersion}` : ''}${h.application ? `, application id ${h.application}` : h.applicationId ? `, application id 0x${h.applicationId.toString(16)}` : ''}`, 'database header (first 100 bytes)')];
  out.push(ev(`${db.schema.filter((s) => s.type === 'table').length} tables, ${db.schema.filter((s) => s.type === 'index').length} indexes, ${db.schema.filter((s) => s.type === 'view').length} views, ${db.schema.filter((s) => s.type === 'trigger').length} triggers`, 'sqlite_schema (page 1)'));
  for (const t of counts.slice(0, 200)) out.push(ev(`Table ${t.name}: ${t.rows.toLocaleString()} rows; columns ${t.columns.join(', ')}`, `table B-tree${db.usingWal ? ' (with the committed -wal frames)' : ''}`));
  if (db.wal) out.push(ev(db.wal.valid ? `-wal file: ${db.wal.frames} frames, ${db.wal.committedFrames} committed in ${db.wal.commits} transaction(s), ${db.wal.pages.length} pages newer than the main file` : '-wal file present but not readable as a WAL', 'WAL file beside the database'));
  if (freed && (freed.freePages.length || freed.rows.length)) out.push(ev(`${freed.freePages.length + freed.trunkPages.length} free pages; ${freed.rows.length} deleted rows still readable on them`, 'free-page list', 'derived'));
  for (const n of [...db.notes, ...(db.wal?.notes ?? [])]) out.push(ev(n, 'SQLite reader', 'derived'));
  return out;
}
