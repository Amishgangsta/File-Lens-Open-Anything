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
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32 } from '../src/core/firmware';
import { extractFirmware } from './firmwareExtract';

/** cpio (newc) with one folder and one file. */
function cpio(): Uint8Array {
  const parts: Uint8Array[] = []; const enc = new TextEncoder();
  const entry = (name: string, mode: number, data: Uint8Array) => {
    const h = '070701' + [0, mode, 0, 0, 1, 0, data.length, 0, 0, 0, 0, name.length + 1, 0].map((x) => x.toString(16).padStart(8, '0')).join('');
    let head = enc.encode(h + name + '\0'); const pad1 = (4 - (head.length % 4)) % 4; head = new Uint8Array([...head, ...new Uint8Array(pad1)]);
    parts.push(head, data, new Uint8Array((4 - (data.length % 4)) % 4));
  };
  entry('etc', 0o040755, new Uint8Array(0)); entry('etc/hello.txt', 0o100644, enc.encode('hi from cpio\n')); entry('../escape.txt', 0o100644, enc.encode('no')); entry('TRAILER!!!', 0, new Uint8Array(0));
  return new Uint8Array(parts.flatMap((p) => [...p]));
}
function uimage(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(64 + data.length); const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x27051956); dv.setUint32(12, data.length); out.set(data, 64); dv.setUint32(24, crc32(out, 64));
  out[28] = 5; out[29] = 2; out[30] = 3; out[31] = 1; out.set(new TextEncoder().encode('ramdisk'), 32); dv.setUint32(4, crc32(out, 0, 64));
  return out;
}

describe('firmware extraction', () => {
  it('unpacks uImage → gzip → cpio into a new folder, and never writes outside it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-fwx-'));
    const img = new Uint8Array(8192 + 4096); img.fill(0xff); const u = uimage(gzipSync(cpio())); img.set(u, 4096);
    writeFileSync(join(dir, 'fw.bin'), img);
    const r = await extractFirmware(join(dir, 'fw.bin'), join(dir, 'out'));
    expect(r.parts.map((p) => p.what)).toEqual(expect.arrayContaining([expect.stringContaining('U-Boot image: ramdisk'), 'gzip data']));
    const sub = readdirSync(join(dir, 'out'));
    expect(sub).toContain('MAP.txt');
    const gz = sub.find((f) => f.endsWith('-gzip.extracted'))!;
    expect(readFileSync(join(dir, 'out', gz, '00000000-cpio.root', 'etc', 'hello.txt'), 'utf8')).toBe('hi from cpio\n');
    expect(existsSync(join(dir, 'out', gz, 'escape.txt')) || existsSync(join(dir, 'escape.txt'))).toBe(false);
    expect(readFileSync(join(dir, 'out', 'MAP.txt'), 'utf8')).toContain('(padding: every byte is 0xff)');
    await expect(extractFirmware(join(dir, 'fw.bin'), join(dir, 'out'))).rejects.toThrow(/already exists/);
  });

  const xiaomi = `${homedir()}/test-programs/firmware/openwrt-24.10.4-ramips-mt7621-xiaomi_mi-router-4a-gigabit-squashfs-sysupgrade.bin`;
  it.skipIf(!existsSync(xiaomi))('takes a real router image apart: kernel, its device tree, the root file system', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'fl-fwx-')), 'parts');
    const r = await extractFirmware(xiaomi, out);
    expect(r.parts.find((p) => p.what.startsWith('SquashFS'))?.files).toBeGreaterThan(1000);
    expect(readdirSync(join(out, '0000169c-lzma.extracted')).some((f) => f.endsWith('-dtb.dtb'))).toBe(true);
    expect(existsSync(join(out, '0030a225-squashfs.root', 'etc', 'openwrt_release'))).toBe(true);
  }, 120000);
});
