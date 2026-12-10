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
 * Game Enhancement: spare-button jobs during a game (Randy's choice "A", 2026-12-04):
 *   PS button        -> close the game, back to File Lens   (session.ts)
 *   Touchpad click   -> original / enhanced look
 *   Share            -> quick save
 *   L3 + R3 together -> quick load
 * RetroArch is told through its network command port (works whatever window has focus); Dolphin through the
 * keyboard hotkeys backends.ts writes to its Hotkeys.ini. Ported from Game Enhancement's ge/hotbuttons.py.
 */
import { execFileSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { DOLPHIN_KEYS, RA_PORT, type GameSystem } from './backends';

// evdev button codes
export const BTN_LEFT = 272, SHARE = 314, PS = 316, L3 = 317, R3 = 318;
export type Job = 'save' | 'load' | 'look' | null;

export function retroarchCommand(cmd: string): void {
  const s = createSocket('udp4');
  s.send(cmd, RA_PORT, '127.0.0.1', () => s.close());
}

/** A held key press: Dolphin and RetroArch miss key taps shorter than one frame. */
export function pressKey(key: string): void {
  try {
    execFileSync('xte', [`keydown ${key}`]);
    execFileSync('sleep', ['0.15']);
    execFileSync('xte', [`keyup ${key}`]);
  } catch { /* xte (xautomation) missing: the key job is skipped */ }
}

export class SpareButtons {
  enhanced = true;                                   // every game starts with the enhanced look
  private held = new Set<number>();

  constructor(readonly system: GameSystem, readonly level: number,
    private sendRa: (cmd: string) => void = retroarchCommand, private sendKey: (key: string) => void = pressKey) {}

  /** Feed every button press/release from the controller. Returns the job done, or null. */
  button(code: number, down: boolean): Job {
    if (!down) { this.held.delete(code); return null; }
    this.held.add(code);
    if (code === SHARE) return this.save();
    if ((code === L3 || code === R3) && this.held.has(L3) && this.held.has(R3)) return this.load();
    if (code === BTN_LEFT) return this.look();
    return null;
  }

  private dolphin() { return this.system === 'gamecube' || this.system === 'wii'; }

  save(): Job { if (this.dolphin()) this.sendKey(DOLPHIN_KEYS.save); else this.sendRa('SAVE_STATE'); return 'save'; }

  load(): Job { if (this.dolphin()) this.sendKey(DOLPHIN_KEYS.load); else this.sendRa('LOAD_STATE'); return 'load'; }

  look(): Job {
    if (this.system === 'snes') this.sendRa('SHADER_TOGGLE');
    else if (this.dolphin()) {
      // Enhanced = the machine's level; original = 1x. On a machine kept at 1x "enhanced" shows 2x.
      const other = this.level > 1 ? 1 : 2;
      const goingUp = (other > this.level) === this.enhanced;
      for (let i = 0; i < Math.abs(this.level - other); i++) this.sendKey(goingUp ? DOLPHIN_KEYS.up : DOLPHIN_KEYS.down);
    } else return null;                              // PS1: the 2x drawing can't be switched while playing
    this.enhanced = !this.enhanced;
    return 'look';
  }
}
