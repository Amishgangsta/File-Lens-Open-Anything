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
/** Game Enhancement tests, ported from Game Enhancement's tests/ (engine, controllers, emulator settings, spare buttons, session). */
import { describe, expect, it } from 'vitest';
import { lstatSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controls, scale2x, viewport } from './engine';
import { choose, parse } from './controllers';
import { apply, plan } from './backends';
import { BTN_LEFT, L3, R3, SHARE, SpareButtons } from './hotbuttons';
import { keyEvents } from './session';
import { loadLevels, setLevel } from './catalog';

// Real /proc/bus/input/devices text from R1 with the PS4 controller on Bluetooth (2026-12-04), shortened.
const R1_DEVICES = `I: Bus=0011 Vendor=0001 Product=0001 Version=ab41
N: Name="AT Translated Set 2 keyboard"
H: Handlers=sysrq kbd event4 leds

I: Bus=0005 Vendor=054c Product=09cc Version=8100
N: Name="Wireless Controller"
H: Handlers=event21 js0

I: Bus=0005 Vendor=054c Product=09cc Version=8100
N: Name="Wireless Controller Motion Sensors"
H: Handlers=event22

I: Bus=0005 Vendor=054c Product=09cc Version=8100
N: Name="Wireless Controller Touchpad"
H: Handlers=mouse6 event23
`;
const XBOX = `I: Bus=0003 Vendor=045e Product=0b12 Version=0510
N: Name="Microsoft Xbox Series S|X Controller"
H: Handlers=event25 js1
`;

describe('controls core', () => {
  it('dead zone, full tilt and curve', () => {
    expect(new Controls().stick(0.05, 0.05)).toEqual([0, 0]);
    expect(Math.hypot(...new Controls().stick(1, 1))).toBeCloseTo(1);
    expect(new Controls({ exponent: 2 }).stick(0.5, 0)[0]).toBeLessThan(new Controls({ exponent: 1 }).stick(0.5, 0)[0]);
  });
  it('digital hysteresis', () => {
    const c = new Controls({ deadzone: 0, exponent: 1 });
    expect(c.digital(0.45, 0, [1, 0])).toEqual([1, 0]);
    expect(c.digital(0.45, 0)).toEqual([0, 0]);
    expect(c.digital(0.2, 0, [1, 0])).toEqual([0, 0]);
  });
  it('picture fit and Scale2x', () => {
    expect(viewport([320, 240], [1920, 1080])).toEqual([240, 0, 1440, 1080]);
    expect(scale2x([[1]])).toEqual([[1, 1], [1, 1]]);
    expect(scale2x([[0, 1, 0], [1, 0, 0], [0, 0, 0]])[2][2]).toBe(1);
  });
  it('refuses bad input', () => {
    expect(() => new Controls({ deadzone: 1 })).toThrow();
    expect(() => scale2x([[1], []])).toThrow();
    expect(() => new Controls().stick(NaN, 0)).toThrow();
  });
});

describe('controllers', () => {
  it('finds the PS4 pad once, not its touchpad or motion sensors', () => {
    const pads = parse(R1_DEVICES);
    expect(pads).toHaveLength(1);
    expect(pads[0]).toMatchObject({ kind: 'playstation', label: 'PS4 controller', event: '/dev/input/event21', touchpad: '/dev/input/event23' });
  });
  it('keyboard alone is no controller; two means ask; one is used', () => {
    expect(parse(R1_DEVICES.split('\n\n')[0])).toEqual([]);
    const two = parse(R1_DEVICES + '\n' + XBOX);
    expect(two.map((p) => p.kind)).toEqual(['playstation', 'xbox']);
    expect(choose(two)).toBeNull();
    expect(choose(parse(XBOX))?.kind).toBe('xbox');
  });
});

describe('emulator settings', () => {
  const home = () => mkdtempSync(join(tmpdir(), 'ge-'));
  const ra = (h: string) => join(h, '.var/app/org.libretro.RetroArch/config/retroarch');
  it('Super Nintendo: xBRZ on, command port, Select moved to L2', () => {
    const h = home(); const p = plan({ id: 'tg', title: 'Top Gear', system: 'snes', file: 'Top Gear/Top Gear (USA).sfc' }, '/g', null, {}, 'enhanced', h); apply(p);
    expect(p.command).toContain('--set-shader=/app/share/libretro/shaders/shaders_glsl/xbrz/xbrz-freescale-multipass.glslp');
    expect(p.command.at(-1)).toBe('/g/Top Gear/Top Gear (USA).sfc');
    const cfg = readFileSync(join(ra(h), 'game-enhancement.cfg'), 'utf8');
    expect(cfg).toContain('video_shader_enable = "true"'); expect(cfg).toContain('network_cmd_enable = "true"');
    expect(readFileSync(join(ra(h), 'game-enhancement-remaps/Snes9x/Snes9x.rmp'), 'utf8')).toContain('input_player1_btn_l2 = "2"');
  });
  it('Super Nintendo original: no shader', () => {
    const p = plan({ id: 'tg', title: 'Top Gear', system: 'snes', file: 'tg.sfc' }, '/g', null, {}, 'original', home());
    expect(p.command.some((c) => c.startsWith('--set-shader'))).toBe(false);
    expect(p.files[0].content).toContain('video_shader_enable = "false"');
  });
  it('PlayStation level 2 turns on double resolution', () => {
    const p = plan({ id: 'gt2', title: 'GT2', system: 'ps1', file: 'gt2.cue' }, '/g', null, { ps1: 2 }, 'enhanced', home());
    expect(p.files[1].content).toContain('pcsx_rearmed_neon_enhancement_enable = "enabled"');
  });
  it('Dolphin: PS4 layout, resolution, hotkeys and shared saves', () => {
    const h = home(); const p = plan({ id: 'mp2', title: 'MP2', system: 'gamecube', file: 'mp2.iso' }, '/g', parse(R1_DEVICES)[0], { gamecube: 2 }, 'enhanced', h); apply(p);
    const cfg = join(h, '.var/app/org.DolphinEmu.dolphin-emu/data/game-enhancement/Config');
    expect(readFileSync(join(cfg, 'GCPadNew.ini'), 'utf8')).toContain('Device = SDL/0/PS4 Controller');
    expect(readFileSync(join(cfg, 'GFX.ini'), 'utf8')).toContain('InternalResolution = 2');
    expect(readFileSync(join(cfg, 'Hotkeys.ini'), 'utf8')).toContain('Save State/Save State Slot 1 = F9');
    expect(lstatSync(join(h, '.var/app/org.DolphinEmu.dolphin-emu/data/game-enhancement/GC')).isSymbolicLink()).toBe(true);
    expect(p.command.slice(-3)).toEqual(['-b', '-e', '/g/mp2.iso']);
  });
  it('Dolphin original is 1x without filtering; keyboard when no controller', () => {
    const p = plan({ id: 'mp2', title: 'MP2', system: 'gamecube', file: 'mp2.iso' }, '/g', null, { gamecube: 3 }, 'original', home());
    const gfx = p.files.find((f) => f.path.endsWith('GFX.ini'))!.content;
    expect(gfx).toContain('InternalResolution = 1'); expect(gfx).toContain('MaxAnisotropy = 0');
    expect(p.files.find((f) => f.path.endsWith('GCPadNew.ini'))!.content).toContain('Buttons/Start = Return');
  });
});

describe('spare buttons', () => {
  const game = (system: 'snes' | 'ps1' | 'gamecube', level: number) => {
    const sent: [string, string][] = [];
    return { g: new SpareButtons(system, level, (c) => sent.push(['ra', c]), (k) => sent.push(['key', k])), sent };
  };
  const tap = (g: SpareButtons, code: number) => { const r = g.button(code, true); g.button(code, false); return r; };
  it('Super Nintendo look and save', () => {
    const { g, sent } = game('snes', 1);
    expect([tap(g, BTN_LEFT), tap(g, SHARE)]).toEqual(['look', 'save']);
    expect(sent).toEqual([['ra', 'SHADER_TOGGLE'], ['ra', 'SAVE_STATE']]);
  });
  it('load needs both sticks pressed', () => {
    const { g, sent } = game('ps1', 2);
    expect(tap(g, L3)).toBeNull(); expect(g.button(L3, true)).toBeNull(); expect(g.button(R3, true)).toBe('load');
    expect(sent).toEqual([['ra', 'LOAD_STATE']]);
  });
  it('PlayStation look cannot switch while playing', () => {
    const { g, sent } = game('ps1', 2); expect(tap(g, BTN_LEFT)).toBeNull(); expect(sent).toEqual([]);
  });
  it('Dolphin at 1x switches 1x and 2x; at 3x goes back to original', () => {
    const a = game('gamecube', 1); tap(a.g, BTN_LEFT); tap(a.g, BTN_LEFT);
    expect(a.sent).toEqual([['key', 'F11'], ['key', 'F12']]);
    const b = game('gamecube', 3); tap(b.g, BTN_LEFT);
    expect(b.sent).toEqual([['key', 'F12'], ['key', 'F12']]);
    tap(b.g, BTN_LEFT); expect(b.sent.slice(2)).toEqual([['key', 'F11'], ['key', 'F11']]);
  });
  it('Dolphin save and load keys', () => {
    const { g, sent } = game('gamecube', 1); tap(g, SHARE); g.button(R3, true); g.button(L3, true);
    expect(sent).toEqual([['key', 'F9'], ['key', 'F10']]);
  });
});

describe('session and settings', () => {
  it('reads button presses from raw controller events, without repeats', () => {
    const ev = (type: number, code: number, value: number) => { const b = Buffer.alloc(24); b.writeUInt16LE(type, 16); b.writeUInt16LE(code, 18); b.writeInt32LE(value, 20); return b; };
    expect(keyEvents(Buffer.concat([ev(1, 316, 1), ev(3, 0, 100), ev(1, 316, 2), ev(1, 316, 0)]))).toEqual([[316, true], [316, false]]);
  });
  it('picture levels: defaults, saved, refused', () => {
    const h = mkdtempSync(join(tmpdir(), 'ge-'));
    expect(loadLevels(h)).toEqual({ gamecube: 1, wii: 1, ps1: 2, snes: 1 });
    expect(setLevel('gamecube', 3, h).gamecube).toBe(3);
    expect(() => setLevel('n64', 2, h)).toThrow(); expect(() => setLevel('wii', 0, h)).toThrow();
  });
});
