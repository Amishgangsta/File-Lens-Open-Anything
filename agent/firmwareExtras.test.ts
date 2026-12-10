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
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { espNvs, vectorTable } from './firmwareExtras';
import { uefiExtract, uefiMap, uefiNvram } from './uefi';

const dir = mkdtempSync(join(tmpdir(), 'fl-fw-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const guid = (g: string) => { const p = g.split('-'); const b = Buffer.alloc(16); b.writeUInt32LE(parseInt(p[0], 16), 0); b.writeUInt16LE(parseInt(p[1], 16), 4); b.writeUInt16LE(parseInt(p[2], 16), 6); Buffer.from(p[3] + p[4], 'hex').copy(b, 8); return b; };
const section = (type: number, body: Buffer) => { const h = Buffer.alloc(4); h.writeUIntLE(4 + body.length, 0, 3); h[3] = type; const s = Buffer.concat([h, body]); return Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4)]); };

/** One FFS2 volume holding one DXE driver with a name section and a PE32 section. */
function tinyFv(): Buffer {
  const pe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(30, 0x41)]);
  const secs = Buffer.concat([section(0x10, pe), section(0x15, Buffer.from('TestDriver\0', 'utf16le'))]);
  const file = Buffer.concat([guid('11111111-2222-3333-4444-555555555555'), Buffer.alloc(8), secs]); file[18] = 7; file.writeUIntLE(file.length, 20, 3); file[23] = 0xf8;
  const hdr = Buffer.alloc(72); guid('8c8ce578-8a3d-4f1c-9935-896185c32dd3').copy(hdr, 16); hdr.write('_FVH', 40, 'latin1'); hdr.writeUInt16LE(72, 48); hdr[55] = 2;
  const body = Buffer.concat([file, Buffer.alloc((8 - (file.length % 8)) % 8, 0xff), Buffer.alloc(64, 0xff)]); hdr.writeBigUInt64LE(BigInt(72 + body.length), 32);
  let sum = 0; for (let i = 0; i < 72; i += 2) sum = (sum + hdr.readUInt16LE(i)) & 0xffff; hdr.writeUInt16LE((0x10000 - sum) & 0xffff, 50);
  return Buffer.concat([Buffer.alloc(16, 0xff), hdr, body]);
}

/** One OVMF-style authenticated variable store with a valid and a deleted variable. */
function tinyVars(): Buffer {
  const v = (name: string, data: Buffer, state: number) => { const n = Buffer.from(name + '\0', 'utf16le'); const h = Buffer.alloc(60); h.writeUInt16LE(0x55aa, 0); h[2] = state; h.writeUInt32LE(7, 4); h.writeUInt32LE(n.length, 36); h.writeUInt32LE(data.length, 40); guid('8be4df61-93ca-11d2-aa0d-00e098032b8c').copy(h, 44); const e = Buffer.concat([h, n, data]); return Buffer.concat([e, Buffer.alloc((4 - (e.length % 4)) % 4, 0xff)]); };
  const vars = Buffer.concat([v('Timeout', Buffer.from([5, 0]), 0x3f), v('OldBoot', Buffer.from('gone'), 0x3c)]);
  const h = Buffer.alloc(28); guid('aaf32c78-947b-439a-a180-2e144ec37792').copy(h, 0); h.writeUInt32LE(28 + vars.length + 64, 16); h[20] = 0x5a; h[21] = 0xfe;
  return Buffer.concat([Buffer.alloc(8), h, vars, Buffer.alloc(64, 0xff)]);
}

/** One ESP-IDF NVS page (v2) with a namespace, a u8, an i32 and a string, CRCs as ESP-IDF writes them. */
function tinyNvs(): Buffer {
  const page = Buffer.alloc(4096, 0xff); page.writeUInt32LE(0xfffffffe, 0); page.writeUInt32LE(0, 4); page[8] = 0xfe; page.fill(0xff, 9, 28); page.writeUInt32LE(crc32(page.subarray(4, 28), 0xffffffff) >>> 0, 28);
  let slot = 0; const put = (ns: number, type: number, key: string, data: Buffer, payload?: Buffer) => { const span = 1 + (payload ? Math.ceil(payload.length / 32) : 0); const e = Buffer.alloc(32 * span, 0xff); e[0] = ns; e[1] = type; e[2] = span; e[3] = 0xff; e.fill(0, 8, 24); e.write(key, 8, 'latin1'); data.copy(e, 24); if (payload) payload.copy(e, 32);
    e.writeUInt32LE(crc32(Buffer.concat([e.subarray(0, 4), e.subarray(8, 32)]), 0xffffffff) >>> 0, 4); e.copy(page, 64 + slot * 32); for (let i = slot; i < slot + span; i++) page[32 + (i >> 2)] &= ~(1 << ((i & 3) * 2)); slot += span; };
  put(0, 0x01, 'wifi', Buffer.from([1, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
  put(1, 0x01, 'channel', Buffer.from([6, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
  const i32 = Buffer.alloc(8, 0xff); i32.writeInt32LE(-3, 0); put(1, 0x14, 'retries', i32);
  const str = Buffer.from('HomeNet\0'); const d = Buffer.alloc(8, 0xff); d.writeUInt16LE(str.length, 0); d.writeUInt16LE(0xffff, 2); d.writeUInt32LE(crc32(str, 0xffffffff) >>> 0, 4); put(1, 0x21, 'ssid', d, str);
  return Buffer.concat([page, Buffer.alloc(4096, 0xff)]);
}

describe('firmware details (REA 7.0 additions)', () => {
  it('maps a UEFI volume, its driver and sections, and takes the driver out with its origin', () => {
    const p = join(dir, 'fw.bin'); writeFileSync(p, tinyFv());
    const m = uefiMap(p); expect(m.totals).toMatchObject({ volumes: 1, files: 1, named: 1 });
    const v = m.volumes[0]; expect(v).toMatchObject({ offset: 16, fileSystem: 'FFS2 file system', headerChecksumOk: true });
    expect(v.files[0]).toMatchObject({ guid: '11111111-2222-3333-4444-555555555555', name: 'TestDriver', type: 'DXE driver' }); expect(v.files[0].sections.map((s) => s.type)).toEqual(['PE32', 'name']);
    const out = join(dir, 'out'); const x = uefiExtract(p, out, { select: 'testdriver' }); expect(x.written).toBe(1);
    expect(readFileSync(x.files[0].file).subarray(0, 2).toString()).toBe('MZ'); expect(x.files[0].origin.imageOffset).toBe(16 + 72 + 24);
    expect(JSON.parse(readFileSync(join(out, 'provenance.json'), 'utf8')).sourceSha256).toBe(m.sha256);
    expect(uefiExtract(p, join(dir, 'none'), { select: 'nothing-like-this' }).written).toBe(0);
  });
  it('reads UEFI variables, leaving deleted ones out unless asked', () => {
    const p = join(dir, 'vars.bin'); writeFileSync(p, tinyVars());
    const r = uefiNvram(p); expect(r.stores[0].kind).toBe('EDK2 authenticated variable store');
    expect(r.stores[0].variables).toEqual([expect.objectContaining({ name: 'Timeout', vendorName: 'EFI global variables', attributes: ['non-volatile', 'boot service', 'runtime'], dataSize: 2, state: 'valid' })]);
    expect(uefiNvram(p, { includeDeleted: true }).stores[0].variables.map((v) => [v.name, v.state, v.text])).toEqual([['Timeout', 'valid', null], ['OldBoot', 'deleted', 'gone']]);
  });
  it('reads ESP32 NVS settings with every CRC checked, and notices a changed byte', () => {
    const p = join(dir, 'nvs.bin'); const b = tinyNvs(); writeFileSync(p, b);
    const r = espNvs(p); expect(r.pages[0]).toMatchObject({ state: 'active', version: 'v2', headerCrcOk: true }); expect(r.namespaces).toEqual(['wifi']);
    expect(r.values.map((v) => [v.key, v.type, v.value, v.crcOk, v.dataCrcOk])).toEqual([['channel', 'u8', 6, true, null], ['retries', 'i32', -3, true, null], ['ssid', 'string', 'HomeNet', true, true]]);
    b[64 + 4 * 32 + 1] ^= 1; writeFileSync(p, b); expect(espNvs(p).notes.join(' ')).toMatch(/fail their CRC/);
  });
  it('reads Cortex-M and RISC-V vector tables', () => {
    const m = Buffer.alloc(0x80); m.writeUInt32LE(0x20005000, 0); m.writeUInt32LE(0x08000061, 4); for (let i = 2; i < 20; i++) m.writeUInt32LE(i === 15 ? 0x08000071 : [7, 8, 9, 10, 13].includes(i) ? 0 : 0x08000063, i * 4);
    const p = join(dir, 'm.bin'); writeFileSync(p, m); const a = vectorTable(p, { loadAddress: 0x08000000 });
    expect(a).toMatchObject({ arch: 'ARM Cortex-M', initialStack: '0x20005000', reset: '0x08000060', interrupts: 4, defaultHandler: '0x08000062' }); expect(a.vectors[15]).toMatchObject({ name: 'SysTick', handler: '0x08000070', inImage: true });
    const jal = (from: number, to: number) => { const d = to - from; return (((d >> 20) & 1) << 31) | (((d >> 1) & 0x3ff) << 21) | (((d >> 11) & 1) << 20) | (((d >> 12) & 0xff) << 12) | 0x6f; };
    const r = Buffer.alloc(32); for (let i = 0; i < 4; i++) r.writeUInt32LE(jal(i * 4, 16 + i * 4) >>> 0, i * 4); for (let i = 4; i < 8; i++) r.writeUInt32LE(0x0000006f, i * 4);
    const q = join(dir, 'r.bin'); writeFileSync(q, r); const v = vectorTable(q, { loadAddress: 0x20000000 });
    expect(v.arch).toBe('RISC-V'); expect(v.vectors.map((x) => (x as { target?: string }).target)).toEqual(['0x20000010', '0x20000014', '0x20000018', '0x2000001c']);
  });
  it.skipIf(!existsSync('/usr/share/ovmf/OVMF.fd'))('maps the real OVMF image and unpacks its LZMA volume', () => {
    const m = uefiMap('/usr/share/ovmf/OVMF.fd'); expect(m.totals.files).toBeGreaterThan(100); expect(m.gaps).toEqual([]);
  });
});
