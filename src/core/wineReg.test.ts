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
import { diffReg, parseWineReg, showValue, windowsPath } from './wineReg';

const BEFORE = `WINE REGISTRY Version 2
;; All keys relative to \\\\User\\\\S-1-5-21-0-0-0-1000

#arch=win64

[Control Panel\\\\Desktop] 1796497000
#time=1dd84ec886b71ae
"Wallpaper"=""
"FontSmoothing"="2"

[Software\\\\Old] 1796497000
"Gone"=dword:00000001

[Software\\\\Wine\\\\Wine\\\\Config] 1796497000
"Version"="9.0"
`;
const AFTER = `WINE REGISTRY Version 2

[Control Panel\\\\Desktop] 1796497900
"Wallpaper"="C:\\\\pics\\\\x.bmp"
"FontSmoothing"="2"
"Path"=hex(2):43,00,3a,00,5c,00,62,00,69,00,6e,00,00,00

[Software\\\\FileLensTest] 1796497932
#time=1dd84ec886b71ae
"Greeting"="Hi from Wine"
@="default text"
"Count"=dword:0000002a
"Blob"=hex:01,02,\\
  03,04

[Software\\\\Wine\\\\Wine\\\\Config] 1796497999
"Version"="9.1"
`;

describe('Wine registry files', () => {
  it('reads keys and values (escapes, line continuations, default values, types)', () => {
    const k = parseWineReg(AFTER, 'HKEY_CURRENT_USER');
    expect([...k.keys()]).toEqual(['HKEY_CURRENT_USER\\Control Panel\\Desktop', 'HKEY_CURRENT_USER\\Software\\FileLensTest', 'HKEY_CURRENT_USER\\Software\\Wine\\Wine\\Config']);
    const t = k.get('HKEY_CURRENT_USER\\Software\\FileLensTest')!;
    expect(Object.fromEntries(t)).toEqual({ Greeting: '"Hi from Wine"', '(Default)': '"default text"', Count: 'dword:0000002a', Blob: 'hex:01,02,03,04' });
    expect([showValue(t.get('Count')!), showValue('"C:\\\\x"'), showValue('hex(2):43,00,3a,00,5c,00,00,00')]).toEqual(['42 (dword)', 'C:\\x', 'C:\\']);
  });
  it('lists what changed, leaving Wine\'s own bookkeeping out', () => {
    const d = diffReg(parseWineReg(BEFORE, 'HKCU'), parseWineReg(AFTER, 'HKCU'));
    expect(d).toEqual([
      { key: 'HKCU\\Control Panel\\Desktop', change: 'value changed', value: 'Wallpaper', before: '', after: 'C:\\pics\\x.bmp' },
      { key: 'HKCU\\Control Panel\\Desktop', change: 'value added', value: 'Path', after: 'C:\\bin' },
      { key: 'HKCU\\Software\\FileLensTest', change: 'key added' },
      { key: 'HKCU\\Software\\FileLensTest', change: 'value added', value: 'Greeting', after: 'Hi from Wine' },
      { key: 'HKCU\\Software\\FileLensTest', change: 'value added', value: '(Default)', after: 'default text' },
      { key: 'HKCU\\Software\\FileLensTest', change: 'value added', value: 'Count', after: '42 (dword)' },
      { key: 'HKCU\\Software\\FileLensTest', change: 'value added', value: 'Blob', after: 'hex:01,02,03,04' },
      { key: 'HKCU\\Software\\Old', change: 'key removed' }]);
    expect(diffReg(parseWineReg(BEFORE, 'HKCU'), parseWineReg(AFTER, 'HKCU'), { all: true }).some((c) => c.key.endsWith('Config'))).toBe(true);
    const late = parseWineReg('[System\\\\CurrentControlSet\\\\Control\\\\Class\\\\{4D36E968-E325-11CE-BFC1-08002BE10318}\\\\0000] 1\n"DriverDateData"=hex:7a,a2\n\n[Software\\\\Wine\\\\WineDbg] 1\n"ShowCrashDialog"=dword:00000000\n', 'HKLM');
    expect(diffReg(parseWineReg('', 'HKLM'), late)).toEqual([]); // Wine starting its display driver late on a busy machine
    expect(diffReg(parseWineReg('', 'HKLM'), late, { all: true })).toHaveLength(4);
    const fonts = parseWineReg('[Software\\\\Microsoft\\\\Windows NT\\\\CurrentVersion\\\\Fonts] 1\n"Noto Color Emoji"="Z:\\\\usr\\\\share\\\\fonts\\\\truetype\\\\noto\\\\NotoColorEmoji.ttf"\n"Game Font"="C:\\\\windows\\\\Fonts\\\\game.ttf"\n', 'HKLM');
    expect(diffReg(parseWineReg('[Software\\\\Microsoft\\\\Windows NT\\\\CurrentVersion\\\\Fonts] 1\n', 'HKLM'), fonts).map((c) => c.value)).toEqual(['Game Font']); // the computer's own font is Wine's bookkeeping; a program's font is not
    expect([windowsPath('/home/sandbox/.wine/drive_c/users/sandbox/a.txt'), windowsPath('/tmp/x')]).toEqual(['C:\\users\\sandbox\\a.txt', '/tmp/x']);
  });
});
