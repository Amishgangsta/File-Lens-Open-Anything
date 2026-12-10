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
/**
 * Game Enhancement: which game controllers are connected (Bluetooth or cable), read from /proc/bus/input/devices.
 * No root needed. Ported from Game Enhancement's ge/controllers.py.
 */
import { readFileSync } from 'node:fs';

export type PadKind = 'playstation' | 'xbox' | 'gamepad';
export interface Pad { kind: PadKind; name: string; label: string; event: string | null; touchpad: string | null }

const PS = ['wireless controller', 'dualshock', 'dualsense', 'sony', 'ps4 controller', 'ps5 controller'];
const XBOX = ['xbox', 'x-box', 'microsoft'];
const SKIP = ['motion sensors', 'touchpad', 'consumer control', 'system control'];

function blocks(text: string): { name: string; handlers: string[] }[] {
  const out: { name: string; handlers: string[] }[] = [];
  for (const block of text.split('\n\n')) {
    const m = /^N: Name="([^"]*)"/m.exec(block); const h = /^H: Handlers=(.*)$/m.exec(block);
    if (m && h) out.push({ name: m[1], handlers: h[1].trim().split(/\s+/) });
  }
  return out;
}

/** A plain name for the screen: the PS4 pad calls itself "Wireless Controller". */
export function label(kind: PadKind, name: string): string {
  const low = name.toLowerCase();
  if (kind === 'playstation') return low.includes('dualsense') ? 'PS5 controller' : 'PS4 controller';
  if (kind === 'xbox') return 'Xbox controller';
  return name;
}

/** Every gamepad: only real gamepads have a js (joystick) handler. The PlayStation touchpad is its own device. */
export function parse(text: string): Pad[] {
  const all = blocks(text);
  const events = new Map<string, string>();
  for (const b of all) { const ev = b.handlers.find((x) => x.startsWith('event')); if (ev) events.set(b.name, `/dev/input/${ev}`); }
  const pads: Pad[] = [];
  for (const { name, handlers } of all) {
    const low = name.toLowerCase();
    if (SKIP.some((s) => low.includes(s)) || !handlers.some((x) => x.startsWith('js'))) continue;
    const ev = handlers.find((x) => x.startsWith('event'));
    const kind: PadKind = PS.some((s) => low.includes(s)) ? 'playstation' : XBOX.some((s) => low.includes(s)) ? 'xbox' : 'gamepad';
    pads.push({ kind, name, label: label(kind, name), event: ev ? `/dev/input/${ev}` : null, touchpad: events.get(`${name} Touchpad`) ?? null });
  }
  return pads;
}

export function connected(path = '/proc/bus/input/devices'): Pad[] {
  try { return parse(readFileSync(path, 'utf8')); } catch { return []; }
}

/** The controller to use: the only one connected, or null when there is none or more than one (then ask). */
export function choose(pads: Pad[]): Pad | null {
  return pads.length === 1 ? pads[0] : null;
}
