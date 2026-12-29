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
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewNotReady } from './preview';

describe('live preview readiness', () => {
  it('waits until the dev server program is installed, not just the packages folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fl-preview-'));
    expect(previewNotReady(dir)).toMatch(/not set up/);
    mkdirSync(join(dir, 'app', 'node_modules'), { recursive: true });
    writeFileSync(join(dir, 'app', 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }));
    expect(previewNotReady(dir)).toMatch(/finish installing packages \(vite\)/);
    mkdirSync(join(dir, 'app', 'node_modules', '.bin'));
    writeFileSync(join(dir, 'app', 'node_modules', '.bin', 'vite'), '');
    expect(previewNotReady(dir)).toBeNull();
  });
});
