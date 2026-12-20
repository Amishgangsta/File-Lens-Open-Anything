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
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addSwitch, launcherState, setUpLauncher } from './firefoxLauncher';

const desk = '[Desktop Entry]\nName=Firefox\nExec=firefox %u\n\n[Desktop Action new-window]\nExec=firefox --new-window %u\n\n[Desktop Action new-private-window]\nExec=firefox --private-window %u\n';

describe('Firefox launcher setup', () => {
  it('adds the control switch to every Exec line, before the placeholders, once', () => {
    const out = addSwitch(desk, 9222);
    expect(out).toContain('Exec=firefox --remote-debugging-port 9222 %u');
    expect(out).toContain('Exec=firefox --remote-debugging-port 9222 --new-window %u');
    expect(out.match(/--remote-debugging-port/g)).toHaveLength(3);
    expect(addSwitch(out, 9222)).toBe(out);
    expect(addSwitch('Exec=/usr/bin/flatpak run org.mozilla.firefox @@u %u @@', 9222)).toBe('Exec=/usr/bin/flatpak run org.mozilla.firefox --remote-debugging-port 9222 @@u %u @@');
    expect(addSwitch('Exec=firefox', 9222)).toBe('Exec=firefox --remote-debugging-port 9222');
    expect(addSwitch('Exec=env BAMF_DESKTOP_FILE_HINT=/x.desktop /snap/bin/firefox %u', 9222)).toBe('Exec=env BAMF_DESKTOP_FILE_HINT=/x.desktop /snap/bin/firefox --remote-debugging-port 9222 %u');
    expect(addSwitch('Exec=firefox --remote-debugging-port 1234 %u', 9222)).toBe('Exec=firefox --remote-debugging-port 9222 %u');
    expect(addSwitch('Exec=firefox %u\r\nName=x\r', 9222)).toBe('Exec=firefox --remote-debugging-port 9222 %u\r\nName=x\r');
    expect(addSwitch('Exec=firefox\r', 9222)).toBe('Exec=firefox --remote-debugging-port 9222\r');
    expect(addSwitch('TryExec=firefox', 9222)).toBe('TryExec=firefox');
    expect(addSwitch('Exec=/usr/bin/flatpak run --command=firefox org.mozilla.firefox @@u %u @@', 9222)).toBe('Exec=/usr/bin/flatpak run --command=firefox org.mozilla.firefox --remote-debugging-port 9222 @@u %u @@');
    expect(addSwitch('Exec=firefox --remote-debugging-port 1234 --remote-debugging-port 9222 %u', 9222)).toBe('Exec=firefox --remote-debugging-port 9222 %u');
    expect(addSwitch('Exec=firefox --remote-debugging-port=1234 -P w --remote-debugging-port=1234 %u', 9222)).toBe('Exec=firefox --remote-debugging-port 9222 -P w %u');
    expect(addSwitch('Exec=/opt/browser/run %u', 9222)).toBe('Exec=/opt/browser/run --remote-debugging-port 9222 %u');
  });
  it.runIf(process.platform === 'linux')('writes only the person\'s own launcher, from the system one', () => {
    const root = mkdtempSync(join(tmpdir(), 'fl-ff-')); const home = join(root, 'home'); mkdirSync(home);
    const sys = join(root, 'firefox.desktop'); writeFileSync(sys, desk);
    expect(launcherState(home, [sys])).toMatchObject({ supported: true, ready: false });
    const s = setUpLauncher(9222, home, [sys]);
    expect(s.ready).toBe(true);
    expect(readFileSync(join(home, '.local/share/applications/firefox.desktop'), 'utf8')).toBe(addSwitch(desk, 9222));
    expect(readFileSync(sys, 'utf8')).toBe(desk);
    expect(launcherState(home, [join(root, 'missing.desktop')]).supported).toBe(false);
    // A copy with another port, or with no Exec line, is not ready; the port is corrected.
    const mine = join(home, '.local/share/applications/firefox.desktop');
    writeFileSync(mine, desk.replace('Exec=firefox %u', 'Exec=firefox --remote-debugging-port 1234 -P work %u'));
    expect(launcherState(home, [sys]).ready).toBe(false);
    expect(setUpLauncher(9222, home, [sys]).ready).toBe(true);
    expect(readFileSync(mine, 'utf8')).toContain('Exec=firefox --remote-debugging-port 9222 -P work %u');
    writeFileSync(mine, '[Desktop Entry]\nName=Firefox\n');
    expect(launcherState(home, [sys]).ready).toBe(false);
    expect(setUpLauncher(9222, home, [sys]).ready).toBe(true);
    expect(readFileSync(mine, 'utf8')).toBe(addSwitch(desk, 9222));
  });
});
