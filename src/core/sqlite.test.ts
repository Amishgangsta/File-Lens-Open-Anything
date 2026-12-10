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
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freedData, openSqlite, parseColumns, showValue, tableCounts, tableRows } from './sqlite';

const py = spawnSync('python3', ['-c', 'import sqlite3'], { stdio: 'ignore' }).status === 0;
let dir = '';
// SQLite itself (through Python) makes the databases and says what is in them
const MAKE = String.raw`
import sqlite3, sys, json, shutil, os
d = sys.argv[1]
c = sqlite3.connect(os.path.join(d, 'main.db'))
c.execute('PRAGMA secure_delete=0'); c.execute('PRAGMA page_size=1024')
c.execute('CREATE TABLE people(id INTEGER PRIMARY KEY, name TEXT NOT NULL, age INT, score REAL, photo BLOB, note TEXT)')
c.executemany('INSERT INTO people VALUES (?,?,?,?,?,?)', [(i, f'person {i}', i % 90, i / 7, bytes([i % 256]) * (i % 5), None if i % 3 else f'note {i}') for i in range(1, 2001)])
c.execute('INSERT INTO people VALUES (?,?,?,?,?,?)', (5000, 'long one', -12345678901, -0.5, b'\x00\xff', 'x' * 100000))
c.execute('INSERT INTO people VALUES (?,?,?,?,?,?)', (5001, 'big ints', 2**62, 1e300, None, 'été ☃'))
c.execute('CREATE INDEX people_name ON people(name)')
c.execute('CREATE TABLE kv(k TEXT PRIMARY KEY, v) WITHOUT ROWID')
c.executemany('INSERT INTO kv VALUES (?,?)', [(f'key{i:05d}', i * 3) for i in range(600)])
c.execute('CREATE TABLE pairs(a INT, b TEXT, PRIMARY KEY(a, b))')
c.executemany('INSERT INTO pairs VALUES (?,?)', [(i, str(i)) for i in range(50)])
c.execute('CREATE VIEW adults AS SELECT name FROM people WHERE age >= 18')
c.execute('CREATE TRIGGER t1 AFTER INSERT ON pairs BEGIN SELECT 1; END')
c.execute('PRAGMA user_version=7'); c.execute('PRAGMA application_id=1196444487')
c.commit()
c.execute('DELETE FROM people WHERE id BETWEEN 200 AND 1700'); c.commit()
out = {t: [list(r) for r in c.execute(f'SELECT * FROM {t} ORDER BY rowid' if t != 'kv' else 'SELECT * FROM kv ORDER BY k')] for t in ('people', 'kv', 'pairs')}
for rows in out.values():
    for r in rows:
        for i, v in enumerate(r):
            if isinstance(v, bytes): r[i] = {'blob': v.hex()}
            elif isinstance(v, int) and abs(v) > 2**53: r[i] = {'big': str(v)}
c.close()
u = sqlite3.connect(os.path.join(d, 'utf16.db')); u.execute("PRAGMA encoding='UTF-16be'"); u.execute('CREATE TABLE t(x TEXT)'); u.execute("INSERT INTO t VALUES ('héllo wörld \U0001F600')"); u.commit(); u.close()
w = sqlite3.connect(os.path.join(d, 'live.db')); w.execute('PRAGMA journal_mode=WAL'); w.execute('PRAGMA wal_autocheckpoint=0')
w.execute('CREATE TABLE log(id INTEGER PRIMARY KEY, msg TEXT)'); w.commit(); w.execute('PRAGMA wal_checkpoint(TRUNCATE)')
w.executemany('INSERT INTO log(msg) VALUES (?)', [(f'line {i}',) for i in range(300)]); w.commit()
shutil.copy(os.path.join(d, 'live.db'), os.path.join(d, 'copy.db')); shutil.copy(os.path.join(d, 'live.db-wal'), os.path.join(d, 'copy.db-wal'))
w.close()
print(json.dumps(out))
`;
let want: Record<string, unknown[][]> = {};
const norm = (v: unknown) => (v instanceof Uint8Array ? { blob: Buffer.from(v).toString('hex') } : typeof v === 'bigint' ? { big: v.toString() } : v);

describe.skipIf(!py)('SQLite databases', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'fl-sqlite-'));
    writeFileSync(join(dir, 'make.py'), MAKE);
    const r = spawnSync('python3', ['-I', join(dir, 'make.py'), dir], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    want = JSON.parse(r.stdout);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the header and schema', () => {
    const db = openSqlite(readFileSync(join(dir, 'main.db')));
    expect(db.header).toMatchObject({ pageSize: 1024, encoding: 'UTF-8', userVersion: 7, applicationId: 1196444487, application: 'GeoPackage' });
    expect(db.header.freelistCount).toBeGreaterThan(10);
    expect(db.schema.map((s) => `${s.type} ${s.name}`)).toEqual(['table people', 'index people_name', 'table kv', 'table pairs', 'index sqlite_autoindex_pairs_1', 'view adults', 'trigger t1']);
    const people = db.schema[0];
    expect(people.columns).toEqual(['id', 'name', 'age', 'score', 'photo', 'note']); expect(people.rowidAlias).toBe(0);
    expect(db.schema[2].withoutRowid).toBe(true);
    expect(db.schema[3].rowidAlias).toBeUndefined();
  });

  it('reads every row the same as SQLite', () => {
    const db = openSqlite(readFileSync(join(dir, 'main.db')));
    for (const t of ['people', 'kv', 'pairs']) {
      const r = tableRows(db, t, { limit: 100000 });
      expect(r.total).toBe(want[t].length);
      expect(r.rows.map((x) => x.values.map(norm))).toEqual(want[t]);
    }
    expect(tableCounts(db).map((t) => [t.name, t.rows])).toEqual([['people', want.people.length], ['kv', 600], ['pairs', 50]]);
    const long = tableRows(db, 'people', { limit: 100000 }).rows.find((x) => x.rowid === 5000)!;
    expect((long.values[5] as string).length).toBe(100000);
    expect(showValue(long.values[5], 10)).toBe('xxxxxxxxxx… (100000 characters)');
  });

  it('finds rows still on freed pages (deleted)', () => {
    const db = openSqlite(readFileSync(join(dir, 'main.db')));
    const f = freedData(db);
    expect(f.freePages.length + f.trunkPages.length).toBe(db.header.freelistCount);
    const ids = new Set(f.rows.map((r) => r.rowid));
    expect(f.rows.length).toBeGreaterThan(500);
    for (const r of f.rows.slice(0, 50)) { expect(r.rowid).toBeGreaterThanOrEqual(200); expect(r.rowid).toBeLessThanOrEqual(1700); expect(r.values[1]).toBe(`person ${r.rowid}`); }
    expect(ids.has(1000)).toBe(true);
    expect(f.rows[0].table).toBe('people'); expect(f.rows[0].values[0]).toBe(f.rows[0].rowid);
  });

  it('reads UTF-16 text', () => {
    const db = openSqlite(readFileSync(join(dir, 'utf16.db')));
    expect(db.header.encoding).toBe('UTF-16be');
    expect(tableRows(db, 't').rows[0].values[0]).toBe('héllo wörld \u{1F600}');
  });

  it('reads the -wal file: without it the table is empty, with it the 300 new rows are there', () => {
    const main = readFileSync(join(dir, 'copy.db')), wal = readFileSync(join(dir, 'copy.db-wal'));
    expect(tableRows(openSqlite(main), 'log').total).toBe(0);
    const db = openSqlite(main, { wal });
    expect(db.usingWal).toBe(true);
    expect(db.wal).toMatchObject({ valid: true, commits: 1 });
    const r = tableRows(db, 'log', { limit: 1000 });
    expect(r.total).toBe(300); expect(r.rows[299].values).toEqual([300, 'line 299']);
    expect(tableRows(openSqlite(main, { wal, useWal: false }), 'log').total).toBe(0);
  });

  it('reads column names from CREATE TABLE', () => {
    expect(parseColumns('CREATE TABLE "a b"("my col" TEXT, [x] INTEGER PRIMARY KEY, y, CONSTRAINT c UNIQUE(y))')).toEqual({ columns: ['my col', 'x', 'y'], withoutRowid: false, rowidAlias: 1 });
    expect(parseColumns('CREATE TABLE t(id INTEGER, v, PRIMARY KEY(id))').rowidAlias).toBe(0);
    expect(parseColumns('CREATE TABLE t(id INTEGER PRIMARY KEY DESC, v)').rowidAlias).toBe(-1);
  });
});
