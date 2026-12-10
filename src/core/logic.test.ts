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
import { describe, expect, it } from 'vitest';
import { channelStats, decodeI2c, decodeSpi, decodeUart, guessBaud, guessBuses, logicFormat, readLogic, type LogicCapture } from './logic';
import { i2cWaves, sigrokSessionOf, spiWaves, uartWave, type Wave } from './testSignals';

const RATE = 4_000_000, SECONDS = 0.006;
const uart = uartWave('Hello, R1!\r\n', 115200, 0.0001);
const i2c = i2cWaves([[0x50, false, [0x00, 0x10, 0xab], true], [0x50, true, [0x42], false]], 0.0025);
const spi = spiWaves([[[0x9f, 0, 0, 0], [0xff, 0xef, 0x40, 0x18]], [[0x03, 0x00], [0xff, 0x77]]], 0.0045);
const waves: [string, Wave][] = [['UART', uart], ['SCL', i2c.scl], ['SDA', i2c.sda], ['CLK', spi.clk], ['MOSI', spi.mosi], ['MISO', spi.miso], ['CS', spi.cs], ['unused', [[0, 0]]]];

const sigrokSession = () => sigrokSessionOf(waves, RATE, SECONDS);

describe('logic-analyser recordings (own reader and decoders)', () => {
  let cap: LogicCapture;
  it('reads a sigrok session: channels, rate, length', async () => {
    const b = await sigrokSession();
    cap = await readLogic(b, 'bus.sr');
    expect(cap).toMatchObject({ format: 'sigrok session', rate: 4e6 }); expect(cap.seconds).toBeCloseTo(SECONDS, 6);
    expect(cap.channels.map((c) => c.name)).toEqual(waves.map(([n]) => n));
    expect(cap.meta['sigrok version']).toBe('0.5.2');
    const st = channelStats(cap); expect(st.find((s) => s.name === 'unused')!.edges).toBe(0); expect(st.find((s) => s.name === 'CS')!.edges).toBe(4);
  });
  it('decodes UART with the baud rate it finds itself', () => {
    expect(guessBaud(cap.channels[0])).toBe(115200);
    const u = decodeUart(cap, { channel: 'UART' });
    expect(u.text).toBe('Hello, R1!\r\n'); expect(u.frames.every((f) => !f.error)).toBe(true); expect(u.settings).toBe('8N1');
    expect(decodeUart(cap, { channel: 'UART', baud: 9600 }).frames.some((f) => f.error)).toBe(true);
  });
  it('decodes I²C transactions with ACKs', () => {
    const r = decodeI2c(cap, { scl: 'SCL', sda: 'SDA' });
    expect(r.frames.map((f) => [f.address, f.read, f.bytes, f.acks])).toEqual([[0x50, false, [0x00, 0x10, 0xab], [true, true, true, true]], [0x50, true, [0x42], [true, false]]]);
    expect(r.frames[0].text).toBe('write to 0x50: 00 10 ab');
  });
  it('decodes SPI frames on both data lines', () => {
    const r = decodeSpi(cap, { clk: 'CLK', mosi: 'MOSI', miso: 'MISO', cs: 'CS' });
    expect(r.frames.map((f) => [f.mosi, f.miso])).toEqual([[[0x9f, 0, 0, 0], [0xff, 0xef, 0x40, 0x18]], [[0x03, 0x00], [0xff, 0x77]]]);
    expect(decodeSpi(cap, { clk: 'CLK', mosi: 'MOSI' }).frames.map((f) => f.mosi)).toEqual([[0x9f, 0, 0, 0], [0x03, 0x00]]);
  });
  it('guesses which channels carry which bus', () => {
    const g = guessBuses(cap);
    expect(g.map((x) => [x.decoder, x.channels])).toEqual(expect.arrayContaining([['i2c', { scl: 'SCL', sda: 'SDA' }], ['spi', { clk: 'CLK', mosi: 'MOSI', miso: 'MISO', cs: 'CS' }], ['uart', { rx: 'UART' }]]));
    expect(g.length).toBe(3);
  });
  it('reads VCD and CSV exports of the same traffic', async () => {
    const vcd = `$date today $end\n$version test $end\n$timescale 1 ns $end\n$scope module top $end\n$var wire 1 ! tx $end\n$var wire 8 " bus [7:0] $end\n$upscope $end\n$enddefinitions $end\n#0\n1!\nb0 "\n${uart.slice(1).map(([t, v]) => `#${Math.round(t * 1e9)}\n${v}!`).join('\n')}\n#${SECONDS * 1e9}\n`;
    const b = new TextEncoder().encode(vcd); expect(logicFormat(b, 'x.vcd')).toBe('vcd');
    const v = await readLogic(b, 'x.vcd');
    expect(v.channels.map((c) => c.name)).toEqual(['tx']); expect(v.notes[0]).toMatch(/1 bus signal/);
    expect(decodeUart(v, { channel: 'tx' }).text).toBe('Hello, R1!\r\n');
    const csv = `Time [s],SCL,SDA\n${[...new Set([...i2c.scl, ...i2c.sda].map(([t]) => t))].sort((a, z) => a - z).map((t) => `${t.toFixed(9)},${lvl(i2c.scl, t)},${lvl(i2c.sda, t)}`).join('\n')}\n`;
    const c = await readLogic(new TextEncoder().encode(csv), 'export.csv');
    expect(c.format).toBe('CSV'); expect(decodeI2c(c, { scl: 'SCL', sda: 'SDA' }).frames[0].bytes).toEqual([0x00, 0x10, 0xab]);
  });
});
const lvl = (w: Wave, t: number) => { let l = w[0][1]; for (const [x, v] of w) { if (x <= t) l = v; else break; } return l; };
