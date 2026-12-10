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
 * Game Enhancement tools (filelens_game_*): the game list, picture levels, what starting a game will do, play and
 * close. Playing starts an emulator on this computer, so it needs confirmed: true.
 */
import type { Tool } from './tools';
import { gamesReport, setLevel } from '../electron/games/catalog';
import { playPlan, playing, startGame, stopGame } from '../electron/games/session';
import type { PlayMode } from '../electron/games/backends';

const str = (description: string) => ({ type: 'string', description });
const game = str('Game id or title (from filelens_games).');
const mode = { type: 'string', enum: ['enhanced', 'original'], description: 'enhanced (default) or the original look.' };
const need = (a: Record<string, unknown>, k: string) => { const v = a[k]; if (v === undefined || v === null || v === '') throw new Error(`"${k}" is required.`); return String(v); };
const modeOf = (a: Record<string, unknown>): PlayMode => (a.mode === 'original' ? 'original' : 'enhanced');

export function gameTools(): Tool[] {
  return [
    { name: 'filelens_games', cli: 'games', title: 'Game Enhancement: games and controllers', description: 'The games set up for Game Enhancement (GameCube, Wii, Super Nintendo, PlayStation), whether each game file is on this computer, its rendering quality setting, the controllers connected (PS4/PS5, Xbox or other, by Bluetooth or cable) and whether Dolphin and RetroArch are installed.', inputSchema: { type: 'object', properties: {} }, run: async () => gamesReport() },
    { name: 'filelens_game_level', cli: 'game-level', title: 'Game Enhancement: rendering quality settings', description: 'Set how sharp a system\'s games are drawn on this computer: 1 = original resolution, 2 = twice, 3 = three times… (PlayStation: 2 = double resolution on). Higher needs a stronger graphics chip.', inputSchema: { type: 'object', properties: { system: { type: 'string', enum: ['gamecube', 'wii', 'snes', 'ps1'], description: 'The system.' }, level: { type: 'integer', description: 'Level 1 to 8.' } }, required: ['system', 'level'] }, run: async (a) => ({ levels: setLevel(need(a, 'system'), Number(need(a, 'level'))) }) },
    { name: 'filelens_game_plan', cli: 'game-plan', title: 'Game Enhancement: what starting a game does', description: 'What playing a game will do, without starting it: the emulator, the picture (resolution, smoothing, texture filtering), the controller, every settings file it writes (never the game\'s own files), the links that share saves with the plain emulator, and the command.', inputSchema: { type: 'object', properties: { game, mode }, required: ['game'] }, run: async (a) => playPlan(need(a, 'game'), modeOf(a)) },
    { name: 'filelens_game_play', cli: 'game-play', title: 'Game Enhancement: play a game', description: 'Start a game in its emulator, enhanced or in the original look. During play the additional controller inputs work: PS = close and come back, touchpad = original/enhanced look, Share = quick save, L3+R3 = quick load. Starts a program on this computer, so confirmed must be true.', inputSchema: { type: 'object', properties: { game, mode, confirmed: { type: 'boolean', description: 'Yes, start the game.' } }, required: ['game'] }, run: async (a) => {
      if (!(a.confirmed === true || a.confirmed === 'true')) return { started: false, reason: 'Starting a game runs an emulator on this computer: give confirmed: true (command line: --confirmed true). filelens_game_plan shows what it will do.', plan: playPlan(need(a, 'game'), modeOf(a)) };
      return { started: true, status: startGame(need(a, 'game'), { mode: modeOf(a) }) };
    } },
    { name: 'filelens_game_stop', cli: 'game-stop', title: 'Game Enhancement: close the game', description: 'Close the game started from File Lens (like pressing the PS button), and say what spare-button jobs were done.', inputSchema: { type: 'object', properties: {} }, run: async () => { const s = playing(); return { stopped: stopGame(), status: s }; } },
  ];
}
