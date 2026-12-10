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
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attrNames, isMft, isNtfsImage, ntfsKind, openNtfs, pairUsn, readMft, readNtfsImage, readUsn, reasonNames, summariseUsn, type Mft } from './ntfs';

const tool = (n: string) => ['/usr/sbin', '/usr/bin', '/sbin'].map((d) => `${d}/${n}`).find(existsSync);
const have = !!(tool('mkntfs') && tool('ntfscp') && tool('ntfsls') && tool('ntfscat'));
const FT = (ms: number) => BigInt(ms + 11644473600000) * 10000n;

/** USN_RECORD_V2 / V3 / V4 to their published layouts. */
function usnV2(rec: number, seq: number, prec: number, pseq: number, usn: number, ms: number, reasons: number, name: string, attrs = 0x20) {
  const nm = Buffer.from(name, 'utf16le'); const len = Math.ceil((0x3c + nm.length) / 8) * 8; const b = Buffer.alloc(len);
  b.writeUInt32LE(len, 0); b.writeUInt16LE(2, 4); b.writeBigUInt64LE(BigInt(rec) | (BigInt(seq) << 48n), 8); b.writeBigUInt64LE(BigInt(prec) | (BigInt(pseq) << 48n), 0x10);
  b.writeBigInt64LE(BigInt(usn), 0x18); b.writeBigUInt64LE(FT(ms), 0x20); b.writeUInt32LE(reasons >>> 0, 0x28); b.writeUInt32LE(attrs, 0x34); b.writeUInt16LE(nm.length, 0x38); b.writeUInt16LE(0x3c, 0x3a); nm.copy(b, 0x3c); return b;
}
function usnV3(rec: number, seq: number, high: bigint, prec: number, usn: number, ms: number, reasons: number, name: string) {
  const nm = Buffer.from(name, 'utf16le'); const len = Math.ceil((0x4c + nm.length) / 8) * 8; const b = Buffer.alloc(len);
  b.writeUInt32LE(len, 0); b.writeUInt16LE(3, 4); b.writeBigUInt64LE(BigInt(rec) | (BigInt(seq) << 48n), 8); b.writeBigUInt64LE(high, 0x10); b.writeBigUInt64LE(BigInt(prec) | (5n << 48n), 0x18);
  b.writeBigInt64LE(BigInt(usn), 0x28); b.writeBigUInt64LE(FT(ms), 0x30); b.writeUInt32LE(reasons >>> 0, 0x38); b.writeUInt32LE(0x20, 0x44); b.writeUInt16LE(nm.length, 0x48); b.writeUInt16LE(0x4c, 0x4a); nm.copy(b, 0x4c); return b;
}
function usnV4(rec: number, seq: number, usn: number, reasons: number, extents: [number, number][]) {
  const len = 0x40 + extents.length * 16; const b = Buffer.alloc(len);
  b.writeUInt32LE(len, 0); b.writeUInt16LE(4, 4); b.writeBigUInt64LE(BigInt(rec) | (BigInt(seq) << 48n), 8); b.writeBigUInt64LE(5n | (5n << 48n), 0x18);
  b.writeBigInt64LE(BigInt(usn), 0x28); b.writeUInt32LE(reasons >>> 0, 0x30); b.writeUInt16LE(extents.length, 0x3c); b.writeUInt16LE(16, 0x3e);
  extents.forEach(([o, l], k) => { b.writeBigInt64LE(BigInt(o), 0x40 + k * 16); b.writeBigInt64LE(BigInt(l), 0x48 + k * 16); }); return b;
}

describe.skipIf(!have)('NTFS: a real mkntfs volume, its $MFT, and a change journal', () => {
  let dir = '', img = '', mftRef: Buffer, listed: { inode: number; size: number; name: string }[] = [], mft: Mft;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'fl-ntfs-')); img = join(dir, 'vol.img');
    writeFileSync(img, Buffer.alloc(0)); spawnSync('truncate', ['-s', '16M', img]);
    const run = (t: string, a: string[]) => { const r = spawnSync(tool(t)!, a, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${t}: ${r.stderr}`); return r.stdout; };
    run('mkntfs', ['-F', '-Q', '-q', '-L', 'TESTVOL', img]);
    writeFileSync(join(dir, 'notes.txt'), 'hello'); writeFileSync(join(dir, 'photo.jpg'), Buffer.alloc(5000, 7)); writeFileSync(join(dir, 'big.bin'), Buffer.alloc(100_000, 1)); writeFileSync(join(dir, 'hidden.txt'), 'a secret stream');
    for (const f of ['notes.txt', 'photo.jpg', 'big.bin']) run('ntfscp', ['-q', img, join(dir, f), `/${f}`]);
    run('ntfscp', ['-q', '-a', '0x80', '-N', 'secret', img, join(dir, 'hidden.txt'), '/notes.txt']);
    mftRef = Buffer.from(spawnSync(tool('ntfscat')!, [img, '$MFT'], { maxBuffer: 1 << 26 }).stdout);
    listed = run('ntfsls', ['-a', '-s', '-i', '-l', img]).split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4}\s+(.+)$/.exec(l)).filter((m): m is RegExpExecArray => !!m && !['.', '..'].includes(m[3])).map((m) => ({ inode: Number(m[1]), size: Number(m[2]), name: m[3] }));
    mft = readMft(new Uint8Array(mftRef));
  }, 60000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('takes the same $MFT out of the image as ntfscat', async () => {
    const fd = openSync(img, 'r'); const at = (off: number, len: number) => { const b = Buffer.alloc(len); readSync(fd, b, 0, len, off); return new Uint8Array(b); };
    const r = await readNtfsImage(at); closeSync(fd);
    expect(isNtfsImage(new Uint8Array(readFileSync(img).subarray(0, 512)))).toBe(true);
    expect(r.boot.clusterSize).toBeGreaterThan(0);
    expect(r.mftBytes.length).toBe(mftRef.length); // ntfscat undoes the fixups, File Lens reads the raw sectors: same records either way
    const mine = readMft(r.mftBytes); expect(mine.entries.map((e) => [e.record, e.name, e.size, e.path])).toEqual(mft.entries.map((e) => [e.record, e.name, e.size, e.path]));
    expect(r.journalNote).toMatch(/no change journal/);
  });

  it('lists the root folder the same as ntfsls: record numbers, names, sizes', () => {
    expect(isMft(new Uint8Array(mftRef))).toBe(true);
    expect(listed.length).toBeGreaterThan(12); expect(mft.empty).toBeGreaterThan(0); expect(mft.entries.filter((e) => !e.inUse).every((e) => e.name)).toBe(true);
    for (const l of listed) {
      const e = mft.byRecord.get(l.inode)!;
      expect([e.record, e.name, e.parent]).toEqual([l.inode, l.name, 5]);
      if (!e.dir) expect(e.size).toBe(l.size);
    }
    expect(mft.byRecord.get(24)!.path).toBe('\\$Extend\\$Quota');
    const notes = mft.entries.find((e) => e.name === 'notes.txt')!;
    expect(notes).toMatchObject({ inUse: true, dir: false, size: 5, path: '\\notes.txt', resident: true, streams: [{ name: 'secret', size: 15 }] });
    expect(mft.entries.find((e) => e.name === 'big.bin')).toMatchObject({ size: 100000, resident: false });
    expect(notes.si.created).toBeGreaterThan(Date.now() - 3_600_000); expect(notes.notes).toEqual([]);
  });

  it('keeps a deleted entry with its name', () => {
    const b = Buffer.from(mftRef); const rec = mft.entries.find((e) => e.name === 'photo.jpg')!.record;
    b.writeUInt16LE(b.readUInt16LE(rec * mft.recordSize + 0x16) & ~1, rec * mft.recordSize + 0x16);
    expect(readMft(new Uint8Array(b)).byRecord.get(rec)).toMatchObject({ inUse: false, name: 'photo.jpg', path: '\\photo.jpg' });
  });

  it('reads USN V2, V3 and V4 records and gives them paths through the MFT and the journal', async () => {
    const n = mft.entries.find((e) => e.name === 'notes.txt')!; const t0 = Date.UTC(2026, 11, 5, 10, 0, 0);
    const j = Buffer.concat([Buffer.alloc(4096),
      usnV2(n.record, n.seq, 5, 5, 4096, t0, 0x100 | 0x80000000, 'notes.txt'),
      usnV2(n.record, n.seq, 5, 5, 4200, t0 + 1000, 0x2 | 0x80000000, 'notes.txt'),
      usnV2(300, 2, 5, 5, 4300, t0 + 2000, 0x100 | 0x80000000, 'Docs', 0x10),
      usnV2(301, 1, 300, 2, 4400, t0 + 3000, 0x100 | 0x80000000, 'report.docx'),
      usnV2(n.record, n.seq, 5, 5, 4500, t0 + 4000, 0x1000, 'notes.txt'),
      usnV2(n.record, n.seq, 5, 5, 4600, t0 + 4001, 0x2000, 'notes.locked'),
      usnV2(n.record, n.seq, 5, 5, 4650, t0 + 4002, 0x2000 | 0x80000000, 'notes.locked'),
      usnV2(n.record, n.seq + 1, 5, 5, 4700, t0 + 5000, 0x200 | 0x80000000, 'old.tmp'),
      usnV3(n.record, n.seq, 0n, 5, 4800, t0 + 6000, 0x8000, 'notes.locked'),
      usnV3(77, 1, 0x1234n, 5, 4900, t0 + 7000, 0x100, 'refs.txt'),
      usnV4(n.record, n.seq, 5000, 0x2, [[0, 4096], [8192, 4096]]),
      Buffer.alloc(64)]);
    const r = readUsn(new Uint8Array(j));
    expect(r.skippedZero).toBe(4096 + 64);
    expect(r.records.map((x) => x.version)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 4]);
    expect(r.records[0]).toMatchObject({ usn: 4096, time: t0, offset: 4096, name: 'notes.txt' });
    expect(reasonNames(r.records[0].reasons)).toEqual(['file create', 'close']); expect(attrNames(r.records[2].attributes)).toEqual(['directory']);
    expect(r.records[10].extents).toEqual([{ offset: 0, length: 4096 }, { offset: 8192, length: 4096 }]);
    pairUsn(r.records, mft);
    expect(r.records.map((x) => x.path)).toEqual(['\\notes.txt', '\\notes.txt', '\\Docs', '\\Docs\\report.docx', '\\notes.txt', '\\notes.locked', '\\notes.locked', '\\old.tmp', '\\notes.locked', undefined, '\\notes.txt']);
    expect(r.records[7].pathNote).toMatch(/now holds \\notes\.txt/); expect(r.records[9].pathNote).toMatch(/128-bit/);
    const s = summariseUsn(r.records);
    expect(s).toMatchObject({ records: 11, versions: [2, 3, 4], created: 3, deleted: 1, from: t0, to: t0 + 7000, renamedTo: [{ extension: '.locked', count: 1 }] });
    expect(s.renames).toEqual([{ from: '\\notes.txt', to: '\\notes.locked', time: t0 + 4001, usn: 4600 }]);
    expect(pairUsn(readUsn(new Uint8Array(j)).records)[3].path).toBe('\\Docs\\report.docx'); // from the journal alone
    expect([ntfsKind(new Uint8Array(j.subarray(0, 8192)), '$J'), ntfsKind(new Uint8Array(4096), 'C_$UsnJrnl_$J.bin'), ntfsKind(new Uint8Array(mftRef.subarray(0, 4096)), 'x'), ntfsKind(new Uint8Array(4096), 'zeros.bin')]).toEqual(['usn', 'usn', 'mft', undefined]);
    const both = await openNtfs('mft', { bytes: new Uint8Array(mftRef) }, { usn: new Uint8Array(j) });
    expect([both.usn?.length, both.summary?.created, both.usn?.[5].path]).toEqual([11, 3, '\\notes.locked']);
  });
});
