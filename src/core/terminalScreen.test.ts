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
import { replayScreen, TerminalScreen } from './terminalScreen';

describe('terminal screen', () => {
  it('prints, overwrites with carriage return, erases and ignores colours', () => {
    const t = new TerminalScreen(20, 5);
    t.write('\x1b[1;32mAskMe\x1b[0m\r\nName? Bob\r\n\rcounting 1  \x1b[K\rcounting 12\x1b[K\r\n');
    expect(t.text()).toEqual(['AskMe', 'Name? Bob', 'counting 12']);
  });
  it('moves the cursor, clears, wraps and scrolls', () => {
    const t = new TerminalScreen(5, 3);
    t.write('abcdefgh'); expect(t.text()).toEqual(['abcde', 'fgh']);
    t.write('\r\nline3\r\nline4'); expect(t.text()).toEqual(['fgh', 'line3', 'line4']);
    t.write('\x1b[2J\x1b[2;3HX'); expect(t.text()).toEqual(['', '  X']);
    t.write('\x1b[1;1Hab\x1b[1;1H\x1b[P'); expect(t.text()[0]).toBe('b');
  });
  it('keeps the main screen when a full-screen program leaves the alternate screen', () => {
    const t = new TerminalScreen(10, 3);
    t.write('shell$ \x1b[?1049h\x1b[Hmenu\x1b[2;1Hitem'); expect(t.text()).toEqual(['menu', 'item']);
    t.write('\x1b[?1049lok'); expect(t.text()).toEqual(['shell$ ok']);
  });
  it('replays a recording with a resize and copes with a sequence split across writes', () => {
    const r = replayScreen([[0, 'o', 'hello\x1b['], [0.1, 'o', '1;1HJ'], [0.2, 'r', '30x5'], [0.3, 'o', '\x1b[5;1Hbottom']], 10, 3);
    expect(r.lines).toEqual(['Jello', '', '', '', 'bottom']);
    expect(r.cols).toBe(30);
  });
});
