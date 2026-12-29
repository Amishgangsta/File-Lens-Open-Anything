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
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { inspectOffice } from './office';
import { readWebRecording } from './netrec';
import { checkList, claimed, NotRead, Zip } from './zip';

const KB = 1024;
/** A ZIP of these parts; `says` rewrites what its list says a part unpacks to. */
async function made(parts: Record<string, string>, says: Record<string, number> = {}) {
  const zip = new JSZip();
  for (const [name, text] of Object.entries(parts)) zip.file(name, text);
  const b = Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
  for (let at = 0; (at = b.indexOf('PK\x01\x02', at)) >= 0; at += 46) {
    const name = b.toString('utf8', at + 46, at + 46 + b.readUInt16LE(at + 28));
    if (name in says) b.writeUInt32LE(says[name], at + 24);
  }
  return new Uint8Array(b);
}

describe('reading a ZIP within limits', () => {
  it('reads what is as it says, and nothing that is not', async () => {
    const big = 'a'.repeat(200 * KB);
    const zip = await Zip.open(await made({ good: big, less: big, more: big, empty: '' }, { less: 100, more: 300 * KB }), 1024 * KB);
    expect((await zip.bytes(zip.files.good, 512 * KB)).length).toBe(200 * KB);
    await expect(zip.bytes(zip.files.less, 512 * KB)).rejects.toThrow(/less: not read: it does not unpack to what the file says/);
    await expect(zip.bytes(zip.files.more, 512 * KB)).rejects.toThrow(NotRead);
    await expect(zip.bytes(zip.files.good, 100 * KB)).rejects.toThrow(/up to 102400 bytes/);
    expect((await zip.bytes(zip.files.empty, 0)).length).toBe(0);
  });
  it('has one limit for all reads together, also of parts read at the same moment', async () => {
    const text = 'b'.repeat(100 * KB), zip = await Zip.open(await made({ one: text, two: text, three: text }), 250 * KB);
    const got = await Promise.allSettled(Object.values(zip.files).map((f) => zip.bytes(f, 200 * KB)));
    expect(got.map((g) => g.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    await expect(zip.bytes(zip.files.one, 200 * KB)).rejects.toThrow(/at most 1 MB from one file|at most 256000 bytes/);
    expect(zip.head(zip.files.three, 8)).toHaveLength(8);
    expect(claimed(zip.files.three)).toBe(100 * KB);
  });
  it('lets a message through while many small parts are read', async () => {
    const zip = await Zip.open(await made(Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`p${i}`, 'x'.repeat(100)]))), 1024 * KB);
    // A clock that goes 5 ms on every time it is looked at: the test does not hang on how fast this computer is.
    let now = performance.now(), came = false; const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 5));
    const [first, ...rest] = Object.values(zip.files);
    try {
      await zip.bytes(first, KB); // the first read may give a turn for the opening: what matters is the ones after it
      const c = new MessageChannel(); c.port1.onmessage = () => { came = true; c.port1.close(); }; c.port2.postMessage(0);
      for (const f of rest) await zip.bytes(f, KB);
    } finally { clock.mockRestore(); }
    expect(came).toBe(true);
  });
  it('counts the lines of the list itself, not the number the file gives', () => {
    // One local header, then 200,001 lines of the list that all point to it, then an end record that says there is one file.
    const lines = 200_001, b = Buffer.alloc(30 + lines * 46 + 22);
    b.writeUInt32LE(0x04034b50, 0);
    for (let i = 0; i < lines; i++) b.writeUInt32LE(0x02014b50, 30 + i * 46);
    const end = 30 + lines * 46;
    b.writeUInt32LE(0x06054b50, end); b.writeUInt16LE(1, end + 8); b.writeUInt16LE(1, end + 10); b.writeUInt32LE(lines * 46, end + 12); b.writeUInt32LE(30, end + 16);
    expect(() => checkList(b)).toThrow(/more than 200,000 files/);
  });
});

/** A compound file with a storage VBA of these streams, all in ordinary 512-byte sectors (one FAT sector: up to 64 KB). */
function compound(streams: Record<string, Uint8Array>): Uint8Array {
  const names = Object.keys(streams), dirSectors = Math.ceil((names.length + 2) / 4), END = 0xfffffffe, NONE = 0xffffffff;
  const b = new Uint8Array(512 * 129), v = new DataView(b.buffer), fat: number[] = [0xfffffffd];
  const chain = (count: number) => { const first = fat.length; for (let i = 0; i < count; i++) fat.push(i + 1 < count ? first + i + 1 : END); return first; };
  b.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); v.setUint16(30, 9, true); v.setUint16(32, 6, true); v.setUint32(44, 1, true); v.setUint32(48, chain(dirSectors), true); v.setUint32(60, END, true); v.setUint32(68, END, true);
  for (let i = 0; i < 109; i++) v.setUint32(76 + i * 4, i ? NONE : 0, true);
  const entry = (i: number, name: string, type: number, child: number, right: number, start: number, size: number) => {
    const o = 1024 + i * 128; [...name].forEach((c, k) => v.setUint16(o + k * 2, c.charCodeAt(0), true)); v.setUint16(o + 64, name.length * 2 + 2, true); b[o + 66] = type;
    v.setUint32(o + 68, NONE, true); v.setUint32(o + 72, right, true); v.setUint32(o + 76, child, true); v.setUint32(o + 116, start, true); v.setUint32(o + 120, size, true);
  };
  entry(0, 'Root Entry', 5, 1, NONE, END, 0); entry(1, 'VBA', 1, 2, NONE, END, 0);
  names.forEach((n, i) => { const d = streams[n], first = chain(Math.ceil(d.length / 512)); b.set(d, 512 * (first + 1)); entry(i + 2, n, 2, NONE, i + 1 < names.length ? i + 3 : NONE, first, d.length); });
  for (let i = 0; i < 128; i++) v.setUint32(512 + i * 4, fat[i] ?? NONE, true);
  return b.subarray(0, 512 * (fat.length + 1));
}
/** Macro source stored as it is (one chunk, not compressed). */
const stored = (b: number[]) => new Uint8Array([1, 0, 0x30, ...b]);
const record = (id: number, text: string | number[]) => { const d = typeof text === 'string' ? [...Buffer.from(text)] : text; return [id, 0, d.length, 0, 0, 0, ...d]; };
const module_ = (name: string) => [...record(0x19, name), ...record(0x1a, name), ...record(0x31, [0, 0, 0, 0]), ...record(0x21, []), ...record(0x2b, [])];

describe('what was not read is said', () => {
  it('in macros: source that grows without end is not unpacked, and the other modules are still read', async () => {
    // 60 KB of chunks that each stand for 4 KB: 40 MB.
    const bomb = new Uint8Array(1 + 10_000 * 6); bomb[0] = 1;
    for (let i = 0; i < 10_000; i++) bomb.set([0x03, 0xb0, 0x02, 0x41, 0xff, 0x0f], 1 + i * 6);
    const project = compound({ dir: stored([...module_('Big'), ...module_('Small')]), Big: bomb, Small: stored([...Buffer.from('Sub AutoOpen()\nShell "x"\nEnd Sub\n')]) });
    const zip = new JSZip(); zip.file('[Content_Types].xml', '<Types/>'); zip.file('word/vbaProject.bin', project);
    const r = await inspectOffice(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
    expect(r.unread).toEqual(['word/vbaProject.bin/VBA/Big: not read: it unpacks to more than 4 MB.']);
    expect(r.findings[0].title).toBe('Part of the document was not read');
    expect(r.vba[0].modules.map((m) => [m.name, m.code.length > 0])).toEqual([['Big', false], ['Small', true]]);
    expect(r.macroFlags.map((f) => f.kind)).toContain('autoexec');
    // The same file outside a ZIP (the old kind of document) has the same limit.
    expect((await inspectOffice(project)).unread).toEqual(['VBA/Big: not read: it unpacks to more than 4 MB.']);
  });

  it('in a web recording, and the other sessions are still read', async () => {
    const rq = 'GET http://a.test/ HTTP/1.1\r\n\r\n', rs = 'HTTP/1.1 200 OK\r\n\r\nhello';
    const rec = await readWebRecording(await made({ 'raw/1_c.txt': rq, 'raw/1_s.txt': rs, 'raw/2_c.txt': rq, 'raw/2_s.txt': rs }, { 'raw/1_s.txt': 3 }), 'x.saz');
    expect(rec.entries.map((e) => e.resBody?.note ?? e.resBody?.text)).toEqual(['the answer was not read', 'hello']);
    expect(rec.unread?.[0]).toMatch(/^raw\/1_s\.txt: not read/);
    expect(rec.notes).toContain(rec.unread![0]);
  });
  it('in a document: a finding, and no word on macros when the list of types is not read', async () => {
    const r = await inspectOffice(await made({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>' }, { '[Content_Types].xml': 2 }));
    expect(r.format).toBe('Word document (the list of types was not read)');
    expect(r.findings[0].title).toBe('Part of the document was not read');
    expect(r.findings.map((f) => f.title)).not.toContain('Nothing that runs or reaches out was found');
  });
});
