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
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { inspectPe } from './pe';
import { readMenu, readStringBlock } from './peResources';

const U = `${homedir()}/filelens-samples/windows/unpacked`;
const SEVENZIP = `${U}/7zip/7zFM.exe`;
const NPP = `${U}/npp/notepad++.exe`;

describe('resource readers (built by hand)', () => {
  const w = (s: string) => [...s].flatMap((ch) => [ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8]);
  it('reads a string block: 16 slots, ids from the block number', () => {
    const slots = Array.from({ length: 16 }, (_, i) => (i === 0 ? 'Hello' : i === 5 ? 'Bye' : ''));
    const b = new Uint8Array(slots.flatMap((s) => [s.length & 0xff, s.length >> 8, ...w(s)]));
    expect(readStringBlock(b, 3)).toEqual([{ id: 32, text: 'Hello' }, { id: 37, text: 'Bye' }]);
  });
  it('reads a classic menu with a popup and shortcut, dropping & markers', () => {
    const item = (flags: number, text: string, id?: number) => [flags & 0xff, flags >> 8, ...(id === undefined ? [] : [id & 0xff, id >> 8]), ...w(text), 0, 0];
    const b = new Uint8Array([0, 0, 0, 0, ...item(0x10, '&File'), ...item(0, '&Open\tCtrl+O', 1), ...item(0x80, 'E&xit', 2), ...item(0x80 | 0x10, '&Help'), ...item(0x80, '&About', 3)]);
    expect(readMenu(b)).toEqual(['File', 'File > Open\tCtrl+O', 'File > Exit', 'Help', 'Help > About']);
  });
});

describe.skipIf(!existsSync(SEVENZIP))('7-Zip File Manager (checked against 7-Zip\'s own resource listing)', () => {
  // Read only when the sample is here: a skipped block still runs its body to collect tests.
  const r = existsSync(SEVENZIP) ? inspectPe(new Uint8Array(readFileSync(SEVENZIP))) : (null as unknown as ReturnType<typeof inspectPe>);
  it('reads all 248 strings exactly as 7-Zip lists them', () => {
    expect(r.ui.strings).toHaveLength(248);
    expect(r.ui.strings.find((s) => s.id === 448)?.text).toBe('Are you sure you want to cancel?');
    expect(r.ui.strings.find((s) => s.id === 3010)?.text).toBe("Cannot update file\n'{0}'");
  });
  it('reads the menu and the dialogs', () => {
    expect(r.ui.menus[0].items).toContain('File > Open Inside\tCtrl+PgDn');
    expect(r.ui.menus[0].items.length).toBe(68);
    expect(r.ui.dialogs).toHaveLength(18);
    expect(r.ui.dialogs.find((d) => d.caption === '7-Zip: Browse')?.controls.filter((c) => c.kind === 'button').map((c) => c.text)).toEqual(expect.arrayContaining(['OK', 'Cancel']));
  });
});

describe.skipIf(!existsSync(NPP))('Notepad++', () => {
  it('reads its 671-item main menu and 70 dialogs', () => {
    const r = inspectPe(new Uint8Array(readFileSync(NPP)));
    const main = r.ui.menus.find((m) => m.items.length > 600)!;
    expect(main.items.length).toBe(671);
    expect(main.items).toEqual(expect.arrayContaining(['File > New', 'Search > Find in Files...', 'File > Open Containing Folder > PowerShell']));
    expect(r.ui.dialogs).toHaveLength(70);
    expect(r.ui.dialogs.map((d) => d.caption)).toEqual(expect.arrayContaining(['Replace', 'Go To...', 'Style Configurator']));
  });
});
