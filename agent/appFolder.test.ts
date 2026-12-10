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
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { explainAppFolder } from './appFolder';

const root = mkdtempSync(join(tmpdir(), 'fl-appdir-'));
const put = (rel: string, bytes: Buffer | string) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), bytes); };
const pe = (n: number) => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(n)]);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('what is this app folder', () => {
  it('recognises Unreal, Unity and Godot games and picks the real program', () => {
    put('ue/Game/Content/Paks/Game-Windows.pak', 'x'); put('ue/Game/Binaries/Win64/Game-Win64-Shipping.exe', pe(80_000)); put('ue/Launcher.exe', pe(200_000));
    const u = explainAppFolder(join(root, 'ue')); expect(u.whatItIs[0].kind).toBe('Unreal Engine game'); expect(u.mainProgram?.path).toBe('Game/Binaries/Win64/Game-Win64-Shipping.exe');
    put('unity/Game_Data/il2cpp_data/Metadata/global-metadata.dat', 'x'); put('unity/GameAssembly.dll', pe(10_000)); put('unity/Game.exe', pe(10_000));
    expect(explainAppFolder(join(root, 'unity')).whatItIs[0].kind).toMatch(/Unity game \(IL2CPP/);
    put('godot/game.x86_64', Buffer.concat([Buffer.from('\x7fELF'), Buffer.alloc(1_100_000), Buffer.from('GDPC')]));
    const g = explainAppFolder(join(root, 'godot')); expect(g.whatItIs[0].kind).toBe('Godot game'); expect(g.whatItIs[0].why[0]).toMatch(/pack inside the program/);
  });
  it('falls back to plain programs, and refuses a file', () => {
    put('tool/bin/tool', Buffer.concat([Buffer.from('\x7fELF'), Buffer.alloc(60_000)]));
    expect(explainAppFolder(join(root, 'tool')).whatItIs[0].kind).toBe('Native program');
    expect(() => explainAppFolder(join(root, 'tool/bin/tool'))).toThrow(/folder/);
  });
});
