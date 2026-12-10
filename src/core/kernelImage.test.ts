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
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { nodeUnpack } from '../../agent/unpack';
import { isKernelConfigText, lz4Legacy, parseBanner, parseKernelConfig, readKernelImage } from './kernelImage';

const D = homedir() + '/test-programs/kernel/';
const CONFIG = '#\n# Automatically generated file; DO NOT EDIT.\n# Linux/arm64 6.1.0 Kernel Configuration\n#\nCONFIG_RANDOMIZE_BASE=y\nCONFIG_MODULES=y\nCONFIG_E1000E=m\n# CONFIG_MODULE_SIG_FORCE is not set\nCONFIG_LSM="landlock,lockdown,yama,apparmor"\nCONFIG_IKCONFIG=y\n';

describe('Linux kernel images and configs', () => {
  it('parses banners', () => {
    const b = parseBanner('Linux version 6.18.66-v8+ (dom@buildbot) (aarch64-linux-gnu-gcc (Ubuntu 11.4.0-1ubuntu1~22.04.3) 11.4.0, GNU ld (GNU Binutils for Ubuntu) 2.38) #2026 SMP PREEMPT Thu Dec  3 20:41:21 GMT 2026');
    expect(b).toMatchObject({ version: '6.18.66-v8+', builder: 'dom@buildbot', compiler: 'aarch64-linux-gnu-gcc (Ubuntu 11.4.0-1ubuntu1~22.04.3) 11.4.0', linker: 'GNU ld (GNU Binutils for Ubuntu) 2.38', build: '#2026', date: 'Thu Dec  3 20:41:21 GMT 2026' });
  });

  it('unpacks LZ4 legacy frames', () => {
    const text = new TextEncoder().encode('Linux version 6.1.0 (a@b) (gcc 12) #1 SMP Mon Jan  1 00:00:00 UTC 2024\n');
    const n = text.length - 15; const lenBytes: number[] = []; let x = n; while (x >= 255) { lenBytes.push(255); x -= 255; } lenBytes.push(x);
    const block = new Uint8Array([0xf0, ...lenBytes, ...text]);
    const frame = new Uint8Array(8 + block.length); const dv = new DataView(frame.buffer);
    dv.setUint32(0, 0x184c2102, true); dv.setUint32(4, block.length, true); frame.set(block, 8);
    expect(new TextDecoder().decode(lz4Legacy(frame))).toBe(new TextDecoder().decode(text));
  });

  it('parses a config and its security settings', () => {
    expect(isKernelConfigText(CONFIG)).toBe(true);
    const c = parseKernelConfig(CONFIG, 'test');
    expect(c.header).toBe('Linux/arm64 6.1.0 Kernel Configuration');
    expect(c.counts).toEqual({ y: 3, m: 1, value: 1, off: 1 });
    expect(c.security.find((s) => s.option === 'CONFIG_MODULE_SIG_FORCE')).toMatchObject({ value: 'n', good: false });
    expect(c.security.find((s) => s.option === 'CONFIG_RANDOMIZE_BASE')).toMatchObject({ good: true });
  });

  it('finds the embedded config (IKCONFIG) and banner in a kernel', async () => {
    const enc = new TextEncoder();
    const parts = [new Uint8Array(1000), enc.encode('Linux version 6.1.0-test (me@box) (gcc (GCC) 12.2.0, GNU ld 2.40) #1 SMP Mon Jan  1 00:00:00 UTC 2024\n\0'), new Uint8Array(77), enc.encode('IKCFG_ST'), new Uint8Array(gzipSync(CONFIG)), enc.encode('IKCFG_ED')];
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const r = await readKernelImage(new Uint8Array(gzipSync(all)), nodeUnpack);
    expect(r.banner?.version).toBe('6.1.0-test');
    expect(r.config?.source).toMatch(/IKCONFIG/);
    expect(r.config?.counts.m).toBe(1);
  });

  it.skipIf(!existsSync(D + 'vmlinuz-6.14.0-37-generic'))('Ubuntu x86 bzImage (zstd)', async () => {
    const r = await readKernelImage(new Uint8Array(readFileSync(D + 'vmlinuz-6.14.0-37-generic')), nodeUnpack);
    expect(r.format).toBe('x86 bzImage');
    expect(r.arch).toBe('x86-64');
    expect(r.compression).toBe('zstd');
    expect(r.banner?.version).toBe('6.14.0-37-generic');
    expect(r.banner?.compiler).toMatch(/^x86_64-linux-gnu-gcc-13/);
    expect(r.facts.find(([k]) => k === 'Upstream kernel')?.[1]).toMatch(/^6\.14\.11/);
  });

  it.skipIf(!existsSync(D + 'rpi/kernel8.img'))('Raspberry Pi ARM64 Image.gz and ARM zImage', async () => {
    const a = await readKernelImage(new Uint8Array(readFileSync(D + 'rpi/kernel8.img')), nodeUnpack);
    expect(a.format).toBe('ARM64 Image (gzip-compressed)');
    expect(a.banner?.version).toMatch(/-v8\+$/);
    const z = await readKernelImage(new Uint8Array(readFileSync(D + 'rpi/kernel7.img')), nodeUnpack);
    expect(z.format).toBe('ARM zImage');
    expect(z.banner?.compiler).toMatch(/^arm-linux-gnueabihf-gcc/);
  });

  it.skipIf(!existsSync(D + 'config-6.14.0-37-generic'))('Ubuntu /boot config, plain and gzipped', async () => {
    for (const f of ['config-6.14.0-37-generic', 'config.gz']) {
      if (!existsSync(D + f)) continue;
      const r = await readKernelImage(new Uint8Array(readFileSync(D + f)), nodeUnpack);
      expect(r.config?.counts).toEqual({ y: 3202, m: 6461, value: 225, off: 857 });
    }
  });
});
