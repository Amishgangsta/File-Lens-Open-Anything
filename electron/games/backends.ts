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
 * Game Enhancement: start a game in its emulator with the enhanced (or original) picture and the right controller
 * layout. A plan lists every settings file it writes (never the game's own files), the links that share saves
 * with the plain emulator, and the command to run; apply() writes them. Ported from Game Enhancement's
 * ge/backends.py.
 *  RetroArch: Super Nintendo (Snes9x core, xBRZ smoothing) and PlayStation 1 (PCSX-ReARMed core, 2x resolution).
 *  Dolphin: GameCube and Wii, in its own settings folder; saves, memory cards, save states and the graphics
 *  cache are shared with plain Dolphin through links, so nothing is split.
 */
import { existsSync, lstatSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Pad } from './controllers';

export type GameSystem = 'gamecube' | 'wii' | 'snes' | 'ps1';
export type PlayMode = 'enhanced' | 'original';
export interface GameEntry { id: string; title: string; system: GameSystem; file: string }
export interface LaunchPlan {
  game: string; system: GameSystem; mode: PlayMode; level: number; emulator: 'Dolphin' | 'RetroArch';
  command: string[]; files: { path: string; content: string }[]; links: { path: string; target: string }[]; picture: string;
}

export const RA_SHADERS = '/app/share/libretro/shaders/shaders_glsl';            // inside the RetroArch flatpak
export const SNES_SHADER = 'xbrz/xbrz-freescale-multipass.glslp';                // Randy's choice ("3"), 2026-12-04
export const DOLPHIN_KEYS = { save: 'F9', load: 'F10', up: 'F11', down: 'F12' } as const;
export const RA_PORT = 55355;

export function paths(home = homedir()) {
  const ra = join(home, '.var/app/org.libretro.RetroArch/config/retroarch');
  const dolphinData = join(home, '.var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu');
  return {
    ra, dolphinData,
    dolphinGe: join(home, '.var/app/org.DolphinEmu.dolphin-emu/data/game-enhancement'),
    dolphinCache: join(home, '.var/app/org.DolphinEmu.dolphin-emu/cache/dolphin-emu'),
  };
}

const kv = (pairs: [string, string][]) => pairs.map(([k, v]) => `${k} = "${v}"\n`).join('');

// The PS4 Share button is quick save, so it can't also be the game's Select button.
// Top Gear needs Select (its pause button), so on Super Nintendo Select moves to L2 (no SNES game uses L2).
// Gran Turismo 2 does not use Select and needs L2 for shifting, so on PlayStation Select is only on the keyboard.
// Numbers are RetroArch's pad buttons: Select = 2, L2 = 12; -1 = nothing.
export const REMAPS: Record<string, [string, string][]> = {
  'Snes9x': [['input_player1_btn_select', '-1'], ['input_player1_btn_l2', '2']],
  'PCSX-ReARMed': [['input_player1_btn_select', '-1']],
};

function retroarch(game: string, system: 'snes' | 'ps1', level: number, mode: PlayMode, home: string): LaunchPlan {
  const p = paths(home);
  const core = system === 'snes' ? 'snes9x_libretro.so' : 'pcsx_rearmed_libretro.so';
  const enhanced = mode === 'enhanced';
  const cfg: [string, string][] = [['video_fullscreen', 'true'], ['video_vsync', 'true'], ['config_save_on_exit', 'false'],
    ['pause_nonactive', 'false'], ['video_smooth', 'false'],
    ['network_cmd_enable', 'true'], ['network_cmd_port', String(RA_PORT)],          // spare buttons talk to it here
    ['input_remapping_directory', join(p.ra, 'game-enhancement-remaps')], ['auto_remaps_enable', 'true'],
    ['savestate_auto_index', 'false'], ['state_slot', '0']];
  const opts: [string, string][] = [];
  let picture: string;
  if (system === 'snes') {
    cfg.push(['video_shader_enable', enhanced ? 'true' : 'false']);
    picture = enhanced ? 'xBRZ edge smoothing' : 'original pixels';
  } else {                                                                         // PS1: draw at twice the resolution
    cfg.push(['video_shader_enable', 'false']);
    const on = enhanced && level >= 2 ? 'enabled' : 'disabled';
    opts.push(['pcsx_rearmed_neon_enhancement_enable', on], ['pcsx_rearmed_neon_enhancement_no_main', on]);
    picture = on === 'enabled' ? '2x resolution' : 'original resolution';
  }
  const optfile = join(p.ra, 'game-enhancement.opt');
  cfg.push(['core_options_path', optfile]);
  const cfgfile = join(p.ra, 'game-enhancement.cfg');
  const files = [{ path: cfgfile, content: kv(cfg) }, { path: optfile, content: kv(opts) },
    ...Object.entries(REMAPS).map(([c, pairs]) => ({ path: join(p.ra, 'game-enhancement-remaps', c, `${c}.rmp`), content: kv(pairs) }))];
  const command = ['flatpak', 'run', 'org.libretro.RetroArch', '-L', join(p.ra, 'cores', core), `--appendconfig=${cfgfile}`];
  if (system === 'snes' && enhanced) command.push(`--set-shader=${RA_SHADERS}/${SNES_SHADER}`);
  command.push(game);
  return { game, system, mode, level: enhanced ? level : 1, emulator: 'RetroArch', command, files, links: [], picture };
}

// GameCube pad layouts. The PlayStation layout is R's, tested on R and R1 ("the Metroid works great").
// The Xbox layout uses the same SDL button names but has not been tested with a real Xbox controller yet.
export const GC_BUTTONS: Record<string, string> = {
  'Buttons/A': '`Button S`', 'Buttons/B': '`Button W`', 'Buttons/X': '`Button E`', 'Buttons/Y': '`Button N`',
  'Buttons/Z': '`Shoulder R`', 'Buttons/Start': 'Start', 'Main Stick/Up': '`Left Y-`', 'Main Stick/Down': '`Left Y+`',
  'Main Stick/Left': '`Left X-`', 'Main Stick/Right': '`Left X+`', 'C-Stick/Up': '`Right Y-`', 'C-Stick/Down': '`Right Y+`',
  'C-Stick/Left': '`Right X-`', 'C-Stick/Right': '`Right X+`', 'Triggers/L': '`Trigger L`', 'Triggers/R': '`Trigger R`',
  'Triggers/L-Analog': '`Trigger L`', 'Triggers/R-Analog': '`Trigger R`', 'D-Pad/Up': '`Pad N`', 'D-Pad/Down': '`Pad S`',
  'D-Pad/Left': '`Pad W`', 'D-Pad/Right': '`Pad E`',
};
export const GC_KEYBOARD: Record<string, string> = {
  'Buttons/A': 'X', 'Buttons/B': 'Z', 'Buttons/X': 'C', 'Buttons/Y': 'S', 'Buttons/Z': 'D', 'Buttons/Start': 'Return',
  'Main Stick/Up': 'Up', 'Main Stick/Down': 'Down', 'Main Stick/Left': 'Left', 'Main Stick/Right': 'Right',
  'C-Stick/Up': 'I', 'C-Stick/Down': 'K', 'C-Stick/Left': 'J', 'C-Stick/Right': 'L', 'Triggers/L': 'Q', 'Triggers/R': 'W',
};

export function sdlName(pad: Pad): string {
  const low = pad.name.toLowerCase();
  if (pad.kind === 'playstation') return low.includes('dualsense') ? 'PS5 Controller' : 'PS4 Controller';
  if (pad.kind === 'xbox') return low.includes('series') ? 'Xbox Series X Controller' : 'Xbox One S Controller';
  return pad.name;
}

export function gcpadIni(pad: Pad | null): string {
  const [device, keys] = pad ? [`SDL/0/${sdlName(pad)}`, GC_BUTTONS] : ['XInput2/0/Virtual core pointer', GC_KEYBOARD];
  return `[GCPad1]\nDevice = ${device}\n` + Object.entries(keys).map(([k, v]) => `${k} = ${v}\n`).join('');
}

function dolphin(game: string, system: 'gamecube' | 'wii', pad: Pad | null, level: number, mode: PlayMode, home: string): LaunchPlan {
  const p = paths(home);
  const cfg = join(p.dolphinGe, 'Config');
  const lvl = mode === 'enhanced' ? level : 1;
  const shared: Record<string, string> = { GC: join(p.dolphinData, 'GC'), Wii: join(p.dolphinData, 'Wii'), StateSaves: join(p.dolphinData, 'StateSaves'), Cache: p.dolphinCache };
  const files = [
    { path: join(cfg, 'Dolphin.ini'), content: '[Core]\nCPUThread = True\nGFXBackend = Vulkan\nSIDevice0 = 6\n'
      + '[DSP]\nAudioStretch = True\nAudioStretchMaxLatency = 80\nBackend = Pulse\n[Display]\nFullscreen = True\n'
      + '[Input]\nBackgroundInput = True\n[Interface]\nSkipNKitWarning = True\nConfirmStop = False\n' },
    { path: join(cfg, 'Hotkeys.ini'), content: '[Hotkeys]\nDevice = XInput2/0/Virtual core pointer\n'           // keys the spare buttons send
      + `Save State/Save State Slot 1 = ${DOLPHIN_KEYS.save}\nLoad State/Load State Slot 1 = ${DOLPHIN_KEYS.load}\n`
      + `Internal Resolution/Increase IR = ${DOLPHIN_KEYS.up}\nInternal Resolution/Decrease IR = ${DOLPHIN_KEYS.down}\n` },
    { path: join(cfg, 'GFX.ini'), content: `[Settings]\nInternalResolution = ${lvl}\nShaderCompilationMode = 2\nWaitForShadersBeforeStarting = True\n`
      + `ShowFPS = False\n[Enhancements]\nMaxAnisotropy = ${mode === 'enhanced' ? 3 : 0}\n` },
    { path: join(cfg, 'GCPadNew.ini'), content: gcpadIni(pad) },
  ];
  const links = Object.entries(shared).map(([name, target]) => ({ path: join(p.dolphinGe, name), target }));
  const command = ['flatpak', 'run', 'org.DolphinEmu.dolphin-emu', '-u', p.dolphinGe, '-b', '-e', game];
  const picture = mode === 'enhanced' ? `${lvl}x internal resolution, 8x texture filtering` : 'original resolution (1x), no texture filtering';
  return { game, system, mode, level: lvl, emulator: 'Dolphin', command, files, links, picture };
}

/** What starting this game will do. Nothing is written. */
export function plan(entry: GameEntry, gamesDir: string, pad: Pad | null, levels: Record<string, number>, mode: PlayMode = 'enhanced', home = homedir()): LaunchPlan {
  const game = join(gamesDir, entry.file);
  if (entry.system === 'snes' || entry.system === 'ps1') return retroarch(game, entry.system, levels[entry.system] ?? 2, mode, home);
  if (entry.system === 'gamecube' || entry.system === 'wii') return dolphin(game, entry.system, pad, levels[entry.system] ?? 1, mode, home);
  throw new Error(`no emulator set up for ${String((entry as { system: unknown }).system)}`);
}

/** Write the plan's settings files and make the shared-save links (an existing file or link is left alone). */
export function apply(p: LaunchPlan): void {
  for (const f of p.files) { mkdirSync(dirname(f.path), { recursive: true }); writeFileSync(f.path, f.content); }
  for (const l of p.links) {
    mkdirSync(l.target, { recursive: true });
    let present = false;
    try { lstatSync(l.path); present = true; } catch { /* not there yet */ }
    if (!present && !existsSync(l.path)) { mkdirSync(dirname(l.path), { recursive: true }); symlinkSync(l.target, l.path); }
  }
}
