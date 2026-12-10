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
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { encodeStruct, findDtbs, readDeviceTree, summarise, toDts } from './devicetree';

/** Builds a small FDT: / { model; gpio: gpio@0 { #gpio-cells=<2>; phandle=<1>; }; led { gpios = <1 17 0>; }; __symbols__ { gpio = "/gpio@0"; }; } */
function tinyDtb(): Uint8Array {
  const strs: string[] = []; const so = (n: string) => { let o = 0; for (const s of strs) { if (s === n) return o; o += s.length + 1; } strs.push(n); return o; };
  const st: number[] = []; const u32 = (v: number) => st.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); const pad = () => { while (st.length % 4) st.push(0); };
  const begin = (n: string) => { u32(1); st.push(...new TextEncoder().encode(n), 0); pad(); };
  const prop = (n: string, v: number[]) => { u32(3); u32(v.length); u32(so(n)); st.push(...v); pad(); };
  const be = (...xs: number[]) => xs.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
  const str = (s: string) => [...new TextEncoder().encode(s), 0];
  begin(''); prop('model', str('Test Board')); prop('compatible', str('acme,board'));
  begin('gpio@0'); prop('compatible', str('acme,gpio')); prop('#gpio-cells', be(2)); prop('phandle', be(1)); u32(2);
  begin('led'); prop('compatible', str('gpio-leds')); prop('gpios', be(1, 17, 0)); prop('status', str('disabled')); u32(2);
  begin('__symbols__'); prop('gpio', str('/gpio@0')); u32(2);
  u32(2); u32(9);
  const strings = new TextEncoder().encode(strs.map((s) => s + '\0').join(''));
  const offRsv = 40, offStruct = offRsv + 16, offStrings = offStruct + st.length, total = offStrings + strings.length;
  const b = new Uint8Array(total); const dv = new DataView(b.buffer);
  [0xd00dfeed, total, offStruct, offStrings, offRsv, 17, 16, 0, strings.length, st.length].forEach((v, i) => dv.setUint32(i * 4, v));
  b.set(st, offStruct); b.set(strings, offStrings);
  return b;
}

describe('device trees', () => {
  it('reads a tree, resolves &labels, summarises, round-trips', () => {
    const b = tinyDtb();
    const t = readDeviceTree(b);
    expect(t.nodeCount).toBe(4);
    const dts = toDts(t);
    expect(dts).toContain('gpio: gpio@0 {');
    expect(dts).toContain('gpios = <&gpio 0x11 0x00>;');
    expect(dts).toContain('model = "Test Board";');
    const s = summarise(t);
    expect(s.model).toBe('Test Board');
    expect(s.devices.find((d) => d.path === '/led')?.status).toBe('disabled');
    const re = encodeStruct(t);
    expect([...re]).toEqual([...b.subarray(t.header.offStruct, t.header.offStruct + t.header.sizeStruct)]);
    const wrapped = new Uint8Array(500 + b.length + 33); wrapped.set(b, 500);
    expect(findDtbs(wrapped)).toEqual([{ offset: 500, size: b.length }]);
  });

  const D = homedir() + '/test-programs/dtb/';
  it.skipIf(!existsSync(D))('Raspberry Pi trees and overlays round-trip byte for byte', () => {
    for (const f of readdirSync(D)) {
      const b = new Uint8Array(readFileSync(D + f)); const t = readDeviceTree(b);
      expect([...encodeStruct(t)].join()).toBe([...b.subarray(t.header.offStruct, t.header.offStruct + t.header.sizeStruct)].join());
    }
    const pi4 = readDeviceTree(new Uint8Array(readFileSync(D + 'bcm2711-rpi-4-b.dtb')));
    expect(summarise(pi4).model).toBe('Raspberry Pi 4 Model B');
    expect(summarise(pi4).cpus.map((c) => c.compatible)).toEqual(Array(4).fill('arm,cortex-a72'));
    expect(toDts(pi4)).toContain('vmmc-supply = <&sd_vcc_reg>;');
    const fan = readDeviceTree(new Uint8Array(readFileSync(D + 'gpio-fan.dtbo')));
    expect(fan.overlay).toBe(true);
    expect(summarise(fan).fragments.map((x) => x.target)).toContain('&cpu_thermal');
    expect(toDts(fan)).toContain('target = <&cpu_thermal>;');
  });
});
