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
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, guessArch, scanFirmware } from './firmware';

const DIR = `${homedir()}/test-programs/firmware`;
const file = (name: string) => `${DIR}/openwrt-24.10.4-${name}`;

/** A legacy uImage header (64 bytes, big-endian) with correct header and data CRCs. */
function uimage(data: Uint8Array, name: string, arch = 5, comp = 0): Uint8Array {
  const out = new Uint8Array(64 + data.length); const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x27051956); dv.setUint32(8, 1700000000); dv.setUint32(12, data.length); dv.setUint32(16, 0x80000000); dv.setUint32(20, 0x80000000);
  out.set(data, 64); dv.setUint32(24, crc32(out, 64));
  out[28] = 5; out[29] = arch; out[30] = 2; out[31] = comp; out.set(new TextEncoder().encode(name), 32);
  dv.setUint32(4, crc32(out, 0, 64));
  return out;
}

describe('firmware map', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('finds a uImage only when its header CRC is right', () => {
    const img = uimage(new Uint8Array(1000).fill(7), 'Test kernel');
    const blob = new Uint8Array(4096 + img.length); blob.set(img, 4096);
    const m = scanFirmware(blob);
    const u = m.regions.find((r) => r.kind === 'uimage');
    expect(u?.offset).toBe(4096); expect(u?.size).toBe(1064); expect(u?.label).toContain('Test kernel'); expect(u?.arch).toBe('MIPS');
    expect(u?.details.find(([k]) => k === 'Data CRC')?.[1]).toBe('matches');
    blob[4096 + 40] ^= 1; // corrupt the name: header CRC fails
    expect(scanFirmware(blob).regions.some((r) => r.kind === 'uimage')).toBe(false);
  });

  it('guesses the CPU from instruction patterns and ignores random data', () => {
    const arm64 = new Uint8Array(64 * 1024); const dv = new DataView(arm64.buffer);
    for (let i = 0; i < arm64.length; i += 4) dv.setUint32(i, [0xd65f03c0, 0xa9bf7bfd, 0x910003fd, 0x12345678, 0x9abcdef0][(i / 4) % 5], true);
    expect(guessArch(arm64, [])[0]?.arch).toBe('ARM64 (LE)');
    let x = 1; const rnd = new Uint8Array(1 << 20).map(() => ((x = (x * 1103515245 + 12345) >>> 0) >>> 24));
    expect(guessArch(rnd, [])).toEqual([]);
  });

  it.skipIf(!existsSync(file('ath79-generic-tplink_archer-c7-v5-squashfs-factory.bin')))('maps a TP-Link router image like binwalk does', () => {
    const m = scanFirmware(new Uint8Array(readFileSync(file('ath79-generic-tplink_archer-c7-v5-squashfs-factory.bin'))));
    const at = (k: string) => m.regions.find((r) => r.kind === k);
    expect(at('tplink')?.offset).toBe(0);
    expect(at('uimage')?.offset).toBe(0x223b); expect(at('uimage')?.size).toBe(2618334 + 64);
    expect(at('lzma')?.offset).toBe(0x227b);
    expect(at('squashfs')?.offset).toBe(0x281659); expect(at('squashfs')?.size).toBe(4340204);
    expect(at('squashfs')?.details).toContainEqual(['Files and folders (inodes)', '1,423']);
    expect(m.arch[0]?.arch).toBe('MIPS');
  });

  it.skipIf(!existsSync(file('mediatek-filogic-bananapi_bpi-r3-squashfs-sysupgrade.itb')))('reads a FIT image and its device trees', () => {
    const m = scanFirmware(new Uint8Array(readFileSync(file('mediatek-filogic-bananapi_bpi-r3-squashfs-sysupgrade.itb'))));
    expect(m.regions[0].kind).toBe('fit');
    expect(m.regions[0].details.find(([k]) => k === 'kernel-1')?.[1]).toContain('gzip');
    expect(m.regions.filter((r) => r.kind === 'dtb')).toHaveLength(6);
    expect(m.regions.find((r) => r.kind === 'squashfs')?.offset).toBe(0x571000);
  });

  it.skipIf(!existsSync(file('bcm27xx-bcm2711-rpi-4-squashfs-factory.img.gz')))('maps a Raspberry Pi disk image', () => {
    const m = scanFirmware(new Uint8Array(gunzipSync(readFileSync(file('bcm27xx-bcm2711-rpi-4-squashfs-factory.img.gz')))));
    const top = m.regions.filter((r) => r.depth === 0).map((r) => r.kind);
    expect(top).toEqual(['mbr', 'fat', 'squashfs']);
    expect(m.regions.find((r) => r.kind === 'linux')?.parent).toBe(1);
    expect(m.strings.find((s) => s.kind === 'Linux')?.text).toContain('Linux version 6.6.110');
    expect(m.arch.map((a) => a.arch)).toContain('ARM64');
  }, 60000);
});
