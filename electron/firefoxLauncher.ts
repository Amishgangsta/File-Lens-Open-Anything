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
 * Sets up the person's own Firefox launcher (Linux) so Firefox starts with its control switch, which "Use my Firefox"
 * needs. Only the person's own copy of the launcher (~/.local/share/applications) is written; the system's is not touched.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export const SWITCH = '--remote-debugging-port';

/** System launchers, in order: regular package, Snap, Flatpak. */
const SYSTEM_LAUNCHERS = [
  '/usr/share/applications/firefox.desktop',
  '/usr/share/applications/firefox-esr.desktop',
  '/var/lib/snapd/desktop/applications/firefox_firefox.desktop',
  '/var/lib/flatpak/exports/share/applications/org.mozilla.firefox.desktop',
];

/** True when an Exec= line already starts Firefox with the switch on this port. */
const hasPort = (line: string, port: number) => new RegExp(`${SWITCH}(=|\\s+)${port}(\\s|$)`).test(line);

/**
 * Adds the control switch to each Exec= line, right after the Firefox program (or before %u / @@u). A switch with a
 * different port is changed to this port. Windows line endings are kept.
 */
export function addSwitch(desktop: string, port: number): string {
  const flag = `${SWITCH} ${port}`;
  return desktop.split('\n').map((raw) => {
    const cr = raw.endsWith('\r') ? '\r' : ''; const line = cr ? raw.slice(0, -1) : raw;
    if (!line.startsWith('Exec=')) return raw;
    const count = line.split(SWITCH).length - 1;
    if (count === 1 && hasPort(line, port)) return raw;
    if (count === 1) return line.replace(new RegExp(`${SWITCH}(=|\\s+)\\d+`), flag) + cr;
    // Twice or more (hand-edited): keep one, on this port.
    const words = line.slice(5).replace(new RegExp(`\\s*${SWITCH}(=|\\s+)\\d*`, 'g'), '').split(/[ \t]+/);
    const at = words.findIndex((w) => /(^|\/)firefox(-esr)?"?$/.test(w) || w === 'org.mozilla.firefox');
    if (at >= 0) { words.splice(at + 1, 0, flag); return `Exec=${words.join(' ')}${cr}`; }
    const m = /[ \t](%[uUfF]|@@[uf]?)(\s|$)/.exec(line);
    return (m ? `${line.slice(0, m.index)} ${flag}${line.slice(m.index)}` : `${line} ${flag}`) + cr;
  }).join('\n');
}

export interface LauncherState { supported: boolean; system?: string; mine?: string; ready: boolean }

/** Where the launchers are and whether the person's own one already starts Firefox with the switch. */
export function launcherState(home = homedir(), systemList = SYSTEM_LAUNCHERS, port = 9222): LauncherState {
  if (process.platform !== 'linux') return { supported: false, ready: false };
  const system = systemList.find((p) => existsSync(p));
  if (!system) return { supported: false, ready: false };
  const mine = join(home, '.local', 'share', 'applications', basename(system));
  const execs = existsSync(mine) ? readFileSync(mine, 'utf8').split('\n').filter((l) => l.startsWith('Exec=')) : [];
  const ready = execs.length > 0 && execs.every((l) => hasPort(l, port) && l.split(SWITCH).length === 2);
  return { supported: true, system, mine, ready };
}

/** Writes the person's own launcher with the switch (from their existing copy if they have one, else the system's). */
export function setUpLauncher(port: number, home = homedir(), systemList = SYSTEM_LAUNCHERS): LauncherState {
  const s = launcherState(home, systemList, port);
  if (!s.supported || !s.system || !s.mine) throw new Error('File Lens can set up Firefox automatically only on Linux. Start Firefox with: firefox --remote-debugging-port 9222');
  if (s.ready) return s;
  // The person's own copy keeps their edits; a copy with no Exec= line is not a working launcher, so the system's is used.
  const own = existsSync(s.mine) ? readFileSync(s.mine, 'utf8') : '';
  const from = own.split('\n').some((l) => l.startsWith('Exec=')) ? s.mine : s.system;
  mkdirSync(join(home, '.local', 'share', 'applications'), { recursive: true });
  writeFileSync(s.mine, addSwitch(readFileSync(from, 'utf8'), port));
  return launcherState(home, systemList, port);
}
