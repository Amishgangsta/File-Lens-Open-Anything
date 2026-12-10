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
/**
 * SQLite 3 databases, read by File Lens itself: no SQL is run and the file is never changed.
 *
 * Header facts, the schema (tables, indexes, views, triggers), the rows of any table or WITHOUT ROWID table (B-tree
 * walk with overflow pages), the free-page list, and the -wal file beside it (committed and uncommitted frames; reading
 * with the committed frames applied shows the newest state, as SQLite would). Rows still on freed pages (deleted data
 * not yet overwritten) are recovered and marked as such.
 */

export type SqlValue = null | number | bigint | string | Uint8Array;
export interface SchemaItem { type: string; name: string; table: string; rootPage: number; sql: string | null; columns?: string[]; withoutRowid?: boolean; rowidAlias?: number }
export interface SqliteHeader {
  pageSize: number; writeVersion: number; readVersion: number; reserved: number; changeCounter: number; pageCount: number; pageCountInHeader: number;
  freelistTrunk: number; freelistCount: number; schemaCookie: number; schemaFormat: number; encoding: 'UTF-8' | 'UTF-16le' | 'UTF-16be';
  userVersion: number; autoVacuum: boolean; incrementalVacuum: boolean; applicationId: number; application?: string; versionValidFor: number; sqliteVersion: string;
}
export interface WalInfo { pageSize: number; checkpoint: number; frames: number; committedFrames: number; commits: number; pages: number[]; valid: boolean; notes: string[] }
export interface SqliteDb { header: SqliteHeader; schema: SchemaItem[]; wal?: WalInfo; usingWal: boolean; notes: string[]; page: (n: number) => Uint8Array }

const APP_IDS: Record<number, string> = { 0x47504b47: 'GeoPackage', 0x47503130: 'GeoPackage 1.0', 0x47503131: 'GeoPackage 1.1', 0x4d504258: 'MBTiles', 0x0f055112: 'Fossil repository', 0x0f055113: 'Fossil checkout', 0x0f05511d: 'Fossil global config', 0x2a2a4c44: 'Lightroom catalog?', 0x5242424c: 'Bluesky/AT Protocol' };

export const isSqlite = (b: Uint8Array) => b.length >= 100 && new TextDecoder().decode(b.subarray(0, 16)) === 'SQLite format 3\0';

const be16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const be32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** SQLite varint: 1–9 bytes, big-endian 7 bits each, the 9th byte all 8 bits. */
function varint(b: Uint8Array, o: number): [bigint, number] {
  let v = 0n;
  for (let i = 0; i < 8; i++) { const c = b[o + i]; v = (v << 7n) | BigInt(c & 0x7f); if (!(c & 0x80)) return [v, i + 1]; }
  return [(v << 8n) | BigInt(b[o + 8]), 9];
}
const vnum = (b: Uint8Array, o: number): [number, number] => { const [v, n] = varint(b, o); return [Number(v), n]; };

function readHeader(b: Uint8Array): SqliteHeader {
  let pageSize = be16(b, 16); if (pageSize === 1) pageSize = 65536;
  const enc = be32(b, 56);
  const v = be32(b, 96);
  const app = be32(b, 68);
  return {
    pageSize, writeVersion: b[18], readVersion: b[19], reserved: b[20], changeCounter: be32(b, 24), pageCountInHeader: be32(b, 28), pageCount: Math.floor(b.length / pageSize),
    freelistTrunk: be32(b, 32), freelistCount: be32(b, 36), schemaCookie: be32(b, 40), schemaFormat: be32(b, 44), encoding: enc === 2 ? 'UTF-16le' : enc === 3 ? 'UTF-16be' : 'UTF-8',
    userVersion: be32(b, 60), autoVacuum: be32(b, 52) !== 0, incrementalVacuum: be32(b, 64) !== 0, applicationId: app, ...(APP_IDS[app] ? { application: APP_IDS[app] } : {}),
    versionValidFor: be32(b, 92), sqliteVersion: v ? `${Math.floor(v / 1000000)}.${Math.floor(v / 1000) % 1000}.${v % 1000}` : 'unknown',
  };
}

/** The -wal file: its frames, which are committed, and the newest committed copy of each page. */
export function readWal(w: Uint8Array, pageSize: number): { info: WalInfo; pages: Map<number, Uint8Array> } {
  const notes: string[] = []; const pages = new Map<number, Uint8Array>();
  const info: WalInfo = { pageSize: 0, checkpoint: 0, frames: 0, committedFrames: 0, commits: 0, pages: [], valid: false, notes };
  if (w.length < 32) { notes.push('The -wal file is empty (nothing waiting).'); return { info, pages }; }
  const magic = be32(w, 0);
  if (magic !== 0x377f0682 && magic !== 0x377f0683) { notes.push('The -wal file has no WAL header.'); return { info, pages }; }
  const ps = be32(w, 8) || pageSize; info.pageSize = ps; info.checkpoint = be32(w, 12); info.valid = true;
  const salt1 = be32(w, 16), salt2 = be32(w, 20);
  const pending = new Map<number, Uint8Array>();
  for (let o = 32; o + 24 + ps <= w.length; o += 24 + ps) {
    if (be32(w, o + 8) !== salt1 || be32(w, o + 12) !== salt2) { notes.push(`Frames from ${info.frames + 1} on belong to an older WAL (salt differs); SQLite ignores them.`); break; }
    info.frames++;
    const pg = be32(w, o), commitSize = be32(w, o + 4);
    pending.set(pg, w.subarray(o + 24, o + 24 + ps));
    if (commitSize) { info.commits++; info.committedFrames = info.frames; for (const [k, v] of pending) pages.set(k, v); pending.clear(); }
  }
  if (pending.size) notes.push(`${info.frames - info.committedFrames} frame(s) at the end were never committed (an unfinished transaction); they are not applied.`);
  info.pages = [...pages.keys()].sort((a, b) => a - b);
  return { info, pages };
}

function decodeText(b: Uint8Array, enc: SqliteHeader['encoding']): string {
  if (enc === 'UTF-8') return new TextDecoder('utf-8').decode(b);
  return new TextDecoder(enc === 'UTF-16le' ? 'utf-16le' : 'utf-16be').decode(b);
}

/** Open a database (with its -wal file, if given). useWal applies the committed WAL frames. */
export function openSqlite(b: Uint8Array, o: { wal?: Uint8Array; useWal?: boolean } = {}): SqliteDb {
  if (!isSqlite(b)) throw new Error('Not a SQLite 3 database.');
  const header = readHeader(b); const notes: string[] = [];
  if (header.pageCountInHeader && header.pageCountInHeader !== header.pageCount && header.changeCounter === header.versionValidFor) notes.push(`The header says ${header.pageCountInHeader} pages but the file holds ${header.pageCount}.`);
  if (b.length % header.pageSize) notes.push(`The file size is not a whole number of ${header.pageSize}-byte pages (cut short or padded).`);
  let wal: ReturnType<typeof readWal> | undefined;
  if (o.wal) wal = readWal(o.wal, header.pageSize);
  const usingWal = !!(wal && o.useWal !== false && wal.pages.size);
  const page = (n: number): Uint8Array => {
    if (usingWal && wal!.pages.has(n)) return wal!.pages.get(n)!;
    const s = (n - 1) * header.pageSize;
    if (n < 1 || s + header.pageSize > b.length) { if (n >= 1 && s < b.length) return b.subarray(s); throw new Error(`Page ${n} is outside the file.`); }
    return b.subarray(s, s + header.pageSize);
  };
  const db: SqliteDb = { header: usingWal ? { ...header, ...readHeader(page(1)) , pageCount: Math.max(header.pageCount, ...wal!.pages.keys()) } : header, schema: [], wal: wal?.info, usingWal, notes, page };
  for (const r of walkTable(db, 1)) {
    const [type, name, table, root, sql] = r.values;
    const it: SchemaItem = { type: String(type), name: String(name), table: String(table), rootPage: Number(root ?? 0), sql: sql == null ? null : String(sql) };
    if (it.type === 'table' && it.sql) { const c = parseColumns(it.sql); it.columns = c.columns; it.withoutRowid = c.withoutRowid; if (c.rowidAlias >= 0) it.rowidAlias = c.rowidAlias; }
    db.schema.push(it);
  }
  return db;
}

/** Column names from CREATE TABLE (top-level, constraints skipped), and the INTEGER PRIMARY KEY column. */
export function parseColumns(sql: string): { columns: string[]; withoutRowid: boolean; rowidAlias: number } {
  const open = sql.indexOf('('); const close = sql.lastIndexOf(')');
  if (open < 0 || close < open) return { columns: [], withoutRowid: false, rowidAlias: -1 };
  const body = sql.slice(open + 1, close); const parts: string[] = []; let depth = 0, cur = '', q: string | null = null;
  for (const ch of body) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === '\'' || ch === '`' || ch === '[') { q = ch === '[' ? ']' : ch; cur += ch; continue; }
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  const columns: string[] = []; let rowidAlias = -1; let tablePk: string | null = null;
  for (const p of parts) {
    if (/^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.test(p)) { const m = /^primary\s+key\s*\(\s*([^,)]+?)\s*\)$/i.exec(p); if (m) tablePk = m[1].replace(/^["`[]|["`\]]$/g, ''); continue; }
    const m = /^("([^"]|"")+"|`[^`]+`|\[[^\]]+\]|'[^']+'|\S+)\s*(.*)$/s.exec(p);
    if (!m) continue;
    const name = m[1].replace(/^["`[']|["`\]']$/g, '').replace(/""/g, '"');
    if (/^integer\b/i.test(m[3].trim()) && /\bprimary\s+key\b/i.test(m[3]) && !/\bdesc\b/i.test(m[3].split(/primary\s+key/i)[1].split(/,|\b(not|unique|check|default|references|collate)\b/i)[0])) rowidAlias = columns.length;
    columns.push(name);
  }
  if (tablePk && rowidAlias < 0) { const i = columns.indexOf(tablePk); const def = parts.find((x) => x.replace(/^["`[]/, '').startsWith(tablePk!)); if (i >= 0 && def && /^\S+\s+integer\b/i.test(def)) rowidAlias = i; }
  const withoutRowid = /\)\s*without\s+rowid\s*;?\s*$/i.test(sql.trim());
  if (withoutRowid) rowidAlias = -1;
  return { columns, withoutRowid, rowidAlias };
}

export interface Row { rowid?: number | bigint; values: SqlValue[]; page: number; freed?: boolean }

function payload(db: SqliteDb, pg: Uint8Array, o: number, total: number, table: boolean): Uint8Array {
  const U = db.header.pageSize - db.header.reserved;
  const X = table ? U - 35 : Math.floor(((U - 12) * 64) / 255) - 23;
  if (total <= X) return pg.subarray(o, o + total);
  const M = Math.floor(((U - 12) * 32) / 255) - 23;
  const K = M + ((total - M) % (U - 4));
  const local = K <= X ? K : M;
  const out = new Uint8Array(total); out.set(pg.subarray(o, o + local)); let have = local;
  let next = be32(pg, o + local); let guard = 0;
  while (next && have < total && guard++ < 1_000_000) { const p = db.page(next); const take = Math.min(U - 4, total - have); out.set(p.subarray(4, 4 + take), have); have += take; next = be32(p, 0); }
  return have < total ? out.subarray(0, have) : out;
}

function record(db: SqliteDb, r: Uint8Array): SqlValue[] {
  const [hl, n] = vnum(r, 0); const types: number[] = []; let p = n;
  while (p < hl && p < r.length) { const [t, k] = vnum(r, p); types.push(t); p += k; }
  const out: SqlValue[] = []; let d = hl;
  for (const t of types) {
    if (t === 0) out.push(null);
    else if (t >= 1 && t <= 6) {
      const len = [0, 1, 2, 3, 4, 6, 8][t]; let v = 0n;
      for (let i = 0; i < len; i++) v = (v << 8n) | BigInt(r[d + i] ?? 0);
      if (v >> BigInt(len * 8 - 1)) v -= 1n << BigInt(len * 8);
      out.push(v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v); d += len;
    } else if (t === 7) { out.push(new DataView(r.buffer, r.byteOffset + d, 8).getFloat64(0)); d += 8; }
    else if (t === 8) out.push(0); else if (t === 9) out.push(1);
    else if (t >= 12 && t % 2 === 0) { const l = (t - 12) / 2; out.push(r.slice(d, d + l)); d += l; }
    else if (t >= 13) { const l = (t - 13) / 2; out.push(decodeText(r.subarray(d, d + l), db.header.encoding)); d += l; }
    else out.push(null);
  }
  return out;
}

/** Every row of a table B-tree (rowid tables) or index B-tree (WITHOUT ROWID tables, indexes), in key order. */
export function* walkTable(db: SqliteDb, root: number, seen = new Set<number>()): Generator<Row> {
  const stack = [root];
  while (stack.length) {
    const n = stack.pop()!; if (seen.has(n)) { db.notes.push(`Page ${n} is reached twice (damaged tree); skipped.`); continue; } seen.add(n);
    const pg = db.page(n); const h = n === 1 ? 100 : 0; const type = pg[h];
    const cells = be16(pg, h + 3); const interior = type === 0x05 || type === 0x02; const ptr = h + (interior ? 12 : 8);
    if (![0x0d, 0x05, 0x0a, 0x02].includes(type)) { db.notes.push(`Page ${n} is not a B-tree page (type ${type}).`); continue; }
    if (interior) {
      const kids: number[] = [];
      for (let i = 0; i < cells; i++) kids.push(be32(pg, be16(pg, ptr + 2 * i)));
      kids.push(be32(pg, h + 8));
      if (type === 0x02) {
        // index interior cells also hold a key between children: yield in order child, key, child, key, …, right child
        const items: (number | Row)[] = [];
        for (let i = 0; i < cells; i++) { const c = be16(pg, ptr + 2 * i); items.push(be32(pg, c)); const [pl, k] = vnum(pg, c + 4); items.push({ values: record(db, payload(db, pg, c + 4 + k, pl, false)), page: n }); }
        items.push(be32(pg, h + 8));
        for (const it of items) { if (typeof it === 'number') yield* walkTable(db, it, seen); else yield it; }
        continue;
      }
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      continue;
    }
    for (let i = 0; i < cells; i++) {
      const c = be16(pg, ptr + 2 * i);
      if (type === 0x0d) { const [pl, a] = vnum(pg, c); const [rowid, b2] = varint(pg, c + a); const id = rowid <= BigInt(Number.MAX_SAFE_INTEGER) && rowid >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(rowid) : rowid; yield { rowid: id, values: record(db, payload(db, pg, c + a + b2, pl, true)), page: n }; }
      else { const [pl, a] = vnum(pg, c); yield { values: record(db, payload(db, pg, c + a, pl, false)), page: n }; }
    }
  }
}

/** Rows of a table by name: values in column order (the INTEGER PRIMARY KEY column gets the rowid). */
export function tableRows(db: SqliteDb, name: string, o: { offset?: number; limit?: number } = {}) {
  const t = db.schema.find((s) => s.type === 'table' && s.name.toLowerCase() === name.toLowerCase());
  if (!t) throw new Error(`No table named ${name}. Tables: ${db.schema.filter((s) => s.type === 'table').map((s) => s.name).join(', ')}`);
  if (!t.rootPage) throw new Error(`${t.name} is a virtual table; it has no rows in the file.`);
  const offset = o.offset ?? 0, limit = o.limit ?? 100;
  const rows: Row[] = []; let count = 0;
  for (const r of walkTable(db, t.rootPage)) {
    if (count >= offset && rows.length < limit) { if (t.rowidAlias !== undefined && r.values[t.rowidAlias] === null && r.rowid !== undefined) r.values[t.rowidAlias] = r.rowid; rows.push(r); }
    count++;
  }
  return { table: t.name, columns: t.columns ?? [], withoutRowid: !!t.withoutRowid, total: count, offset, rows };
}

/** Free pages (trunk and leaf), and rows still readable on freed pages that were table leaves. */
export function freedData(db: SqliteDb, max = 2000) {
  const trunks: number[] = []; const leaves: number[] = []; const seen = new Set<number>();
  for (let t = db.header.freelistTrunk; t && !seen.has(t) && trunks.length < 100000;) {
    seen.add(t); trunks.push(t); const pg = db.page(t); const k = be32(pg, 4);
    for (let i = 0; i < k && 8 + 4 * i + 4 <= pg.length; i++) leaves.push(be32(pg, 8 + 4 * i));
    t = be32(pg, 0);
  }
  const rows: (Row & { table?: string })[] = [];
  const tables = db.schema.filter((s) => s.type === 'table' && !s.withoutRowid && s.columns?.length);
  for (const n of leaves) {
    if (rows.length >= max) break;
    let pg: Uint8Array; try { pg = db.page(n); } catch { continue; }
    if (pg[0] !== 0x0d) continue;
    const cells = be16(pg, 3); if (cells > db.header.pageSize / 4) continue;
    for (let i = 0; i < cells && rows.length < max; i++) {
      try {
        const c = be16(pg, 8 + 2 * i); if (c < 8 || c >= pg.length) continue;
        const [pl, a] = vnum(pg, c); const [rowid, b2] = varint(pg, c + a);
        if (pl > db.header.pageSize * 4) continue;
        const X = db.header.pageSize - db.header.reserved - 35;
        const body = pg.subarray(c + a + b2, c + a + b2 + Math.min(pl, X));
        const values = record(db, body);
        // the likely table: the only one with this many columns (a guess, marked as such)
        const fit = tables.filter((t) => t.columns!.length === values.length);
        const row: Row & { table?: string } = { rowid: Number(rowid), values, page: n, freed: true };
        if (fit.length === 1) { row.table = fit[0].name; if (fit[0].rowidAlias !== undefined && values[fit[0].rowidAlias] === null) values[fit[0].rowidAlias] = Number(rowid); }
        rows.push(row);
      } catch { /* not a readable cell */ }
    }
  }
  return { trunkPages: trunks, freePages: leaves, rows, note: 'Rows on freed pages are deleted data that SQLite has not overwritten yet. Which table each came from is not stored on the page: when only one table has the same number of columns it is named as the likely one (a guess). Long values that overflowed may be cut off.' };
}

/** A value for showing: text as is, numbers, NULL, blobs as size + start in hex. */
export function showValue(v: SqlValue, max = 200): string {
  if (v === null) return 'NULL';
  if (v instanceof Uint8Array) return `x'${Array.from(v.subarray(0, 32), (x) => x.toString(16).padStart(2, '0')).join('')}${v.length > 32 ? '…' : ''}' (${v.length} bytes)`;
  if (typeof v === 'string') return v.length > max ? `${v.slice(0, max)}… (${v.length} characters)` : v;
  return String(v);
}

/** Counts of rows for every table (walks each table once). */
export function tableCounts(db: SqliteDb): { name: string; rows: number; columns: string[]; withoutRowid: boolean }[] {
  return db.schema.filter((s) => s.type === 'table' && s.rootPage).map((t) => { let n = 0; try { for (const _ of walkTable(db, t.rootPage)) { void _; n++; } } catch (e) { db.notes.push(`${t.name}: ${(e as Error).message}`); } return { name: t.name, rows: n, columns: t.columns ?? [], withoutRowid: !!t.withoutRowid }; });
}
