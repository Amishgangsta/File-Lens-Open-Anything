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
import { readFileSync, existsSync } from 'node:fs';
import { inspectElf } from './elf';

const LS = '/bin/ls';

describe('ELF "built with" labels', () => {
  it.skipIf(!existsSync(LS))('does not call a program UPX-packed or PyInstaller because the words appear inside it', () => {
    const ls = new Uint8Array(readFileSync(LS));
    // A tool that detects packers (like kuna 1.990) carries these words as text; that is not packing.
    const extra = new TextEncoder().encode('\0UPX! detected\0_MEIPASS\0PyInstaller\0');
    const f = new Uint8Array(ls.length + extra.length + 8192);
    f.set(ls); f.set(extra, ls.length + 4096);
    const built = inspectElf(f).builtWith;
    expect(built).not.toContain('UPX packer');
    expect(built).not.toContain('Python (PyInstaller or embedded)');
  });

  it.skipIf(!existsSync(LS))('still reports a PyInstaller archive cookie at the end of the file', () => {
    const ls = new Uint8Array(readFileSync(LS));
    const cookie = new TextEncoder().encode('MEI\x0c\x0b\x0a\x0b\x0e');
    const f = new Uint8Array(ls.length + 64);
    f.set(ls); f.set(cookie, ls.length + 16);
    expect(inspectElf(f).builtWith).toContain('Python (PyInstaller or embedded)');
  });
});
