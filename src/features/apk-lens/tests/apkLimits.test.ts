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
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { parseApk } from '../lib/parseApk';
import type * as Preview from '../lib/buildResourcePreview';

// One page stands for 100 MB of text, so that the budget is used up without holding that much.
vi.mock('../lib/buildResourcePreview', async (original) => {
  const real = await original<typeof Preview>();
  return { buildResourcePreview: ((entry, read) => (entry.path === 'assets/a.html' ? Promise.resolve({ kind: 'html', label: 'HTML file preview', htmlSource: { length: 100_000_000 } as string }) : real.buildResourcePreview(entry, read))) as typeof real.buildResourcePreview };
});

describe('previews when there is no room for more text', () => {
  it('says so for what would have had a text or HTML preview, and nothing for the rest', async () => {
    const zip = new JSZip();
    for (const name of ['assets/a.html', 'assets/b.html', 'assets/c.json', 'res/raw/d.txt', 'assets/e.bin', 'assets/f.png']) zip.file(name, 'x', { createFolders: false });
    zip.file('assets/g.html', 'x'.repeat(500_001), { createFolders: false });
    const report = await parseApk(new File([(await zip.generateAsync({ type: 'uint8array' })) as Uint8Array<ArrayBuffer>], 'a.apk'));
    const preview = Object.fromEntries(report.entries.map((e) => [e.path, e.preview?.label]));
    expect(preview).toEqual({ 'assets/a.html': 'HTML file preview', 'assets/b.html': 'Preview skipped', 'assets/c.json': undefined, 'assets/e.bin': undefined,
      'assets/f.png': 'Image preview', 'assets/g.html': 'HTML preview skipped', 'res/raw/d.txt': 'Preview skipped' });
    expect(report.entries.find((e) => e.path === 'assets/b.html')?.preview?.warning).toMatch(/too much text and HTML/);
  });
});
