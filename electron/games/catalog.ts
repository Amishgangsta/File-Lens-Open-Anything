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
 * Game Enhancement: the game list and the picture level per system on this computer.
 *  ~/.config/filelens/games.json          the games (first time: taken from ~/Game-Enhancement/games.json)
 *  ~/.config/filelens/game-settings.json  picture levels (first time: from ~/.config/game-enhancement/settings.json)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { GameEntry, GameSystem } from './backends';
import { connected, type Pad } from './controllers';

export interface Catalog { games_dir: string; pictures_dir: string; games: GameEntry[] }

// 1 = original resolution, 2 = twice, ... (RetroArch PS1: 2 = 2x on). R1's values from the 2026-12-04
// measurements: Metroid holds 60 only at 1x on R1.
export const DEFAULT_LEVELS: Record<GameSystem, number> = { gamecube: 1, wii: 1, ps1: 2, snes: 1 };
export const SYSTEM_NAMES: Record<GameSystem, string> = { gamecube: 'GameCube', wii: 'Wii', snes: 'Super Nintendo', ps1: 'PlayStation' };

export function files(home = homedir()) {
  return {
    catalog: join(home, '.config/filelens/games.json'),
    settings: join(home, '.config/filelens/game-settings.json'),
    oldCatalog: join(home, 'Game-Enhancement/games.json'),
    oldSettings: join(home, '.config/game-enhancement/settings.json'),
  };
}

const expand = (p: string, home: string) => (p.startsWith('~/') ? join(home, p.slice(2)) : p);
const readJson = (p: string): unknown => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return undefined; } };

export function loadCatalog(home = homedir()): Catalog {
  const f = files(home);
  let c = readJson(f.catalog) as Catalog | undefined;
  if (!c) {
    c = (readJson(f.oldCatalog) as Catalog | undefined)
      ?? { games_dir: '~/Games', pictures_dir: '~/.local/share/game-enhancement/pictures', games: [] };
    mkdirSync(dirname(f.catalog), { recursive: true });
    writeFileSync(f.catalog, JSON.stringify(c, null, 2) + '\n');
  }
  return { games_dir: expand(c.games_dir ?? '~/Games', home), pictures_dir: expand(c.pictures_dir ?? '~/.local/share/game-enhancement/pictures', home), games: Array.isArray(c.games) ? c.games : [] };
}

export function loadLevels(home = homedir()): Record<string, number> {
  const f = files(home);
  const old = (readJson(f.oldSettings) as { levels?: Record<string, number> } | undefined)?.levels ?? {};
  const now = (readJson(f.settings) as { levels?: Record<string, number> } | undefined)?.levels ?? {};
  return { ...DEFAULT_LEVELS, ...old, ...now };
}

export function setLevel(system: string, level: number, home = homedir()): Record<string, number> {
  if (!(system in DEFAULT_LEVELS)) throw new Error(`unknown system ${system} (gamecube, wii, snes, ps1)`);
  if (!Number.isInteger(level) || level < 1 || level > 8) throw new Error('level must be a whole number from 1 to 8');
  const f = files(home);
  const cur = (readJson(f.settings) as { levels?: Record<string, number> } | undefined) ?? {};
  const levels = { ...(cur.levels ?? {}), [system]: level };
  mkdirSync(dirname(f.settings), { recursive: true });
  writeFileSync(f.settings, JSON.stringify({ ...cur, levels }, null, 2) + '\n');
  return loadLevels(home);
}

export function findGame(id: string, home = homedir()): { catalog: Catalog; entry: GameEntry } {
  const catalog = loadCatalog(home);
  const entry = catalog.games.find((g) => g.id === id || g.title.toLowerCase() === id.toLowerCase());
  if (!entry) throw new Error(`no game "${id}" (games: ${catalog.games.map((g) => g.id).join(', ') || 'none yet'})`);
  return { catalog, entry };
}

function flatpakInstalled(app: string): boolean {
  try { execFileSync('flatpak', ['info', app], { stdio: 'ignore', timeout: 8000 }); return true; } catch { return false; }
}

export interface GamesReport {
  summary: string; catalogFile: string; gamesDir: string;
  games: { id: string; title: string; system: string; systemName: string; file: string; path: string; present: boolean; picture: string | null; level: number }[];
  controllers: Pad[]; levels: Record<string, number>;
  emulators: { dolphin: boolean; retroarch: boolean }; keySender: boolean;
}

export function gamesReport(home = homedir()): GamesReport {
  const c = loadCatalog(home); const levels = loadLevels(home);
  const games = c.games.map((g) => {
    const path = join(c.games_dir, g.file); const pic = join(c.pictures_dir, `${g.id}.png`);
    return { id: g.id, title: g.title, system: g.system, systemName: SYSTEM_NAMES[g.system] ?? g.system, file: g.file, path, present: existsSync(path), picture: existsSync(pic) ? pic : null, level: levels[g.system] ?? 1 };
  });
  const controllers = connected();
  const emulators = { dolphin: flatpakInstalled('org.DolphinEmu.dolphin-emu'), retroarch: flatpakInstalled('org.libretro.RetroArch') };
  let keySender = false; try { execFileSync('which', ['xte'], { stdio: 'ignore' }); keySender = true; } catch { /* not installed */ }
  const who = controllers.length ? controllers.map((p) => p.label).join(', ') : 'keyboard (no controller connected)';
  const summary = `${games.length} games (${games.filter((g) => g.present).length} found on this computer) · playing with: ${who} · Dolphin ${emulators.dolphin ? 'installed' : 'missing'}, RetroArch ${emulators.retroarch ? 'installed' : 'missing'}`;
  return { summary, catalogFile: files(home).catalog, gamesDir: c.games_dir, games, controllers, levels, emulators, keySender };
}
