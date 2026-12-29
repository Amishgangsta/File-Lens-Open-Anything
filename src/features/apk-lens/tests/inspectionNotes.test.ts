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
import { describe, expect, it } from 'vitest';
import { decodeElf } from '../lib/decodeElf';
import { reportNotes, stepText } from '../lib/inspectionNotes';
import { parseApk, type ApkStep } from '../lib/parseApk';

/** The first 64 bytes of a library: enough to say its kind, not enough to read it. */
const head = (cls: number) => { const b = new Uint8Array(200); b.set([0x7f, 0x45, 0x4c, 0x46, cls, 1, 1]); b[18] = cls === 1 ? 40 : 183; return b; };
const read = async (files: Record<string, Uint8Array | string>) => {
  const zip = new JSZip(); for (const [name, data] of Object.entries(files)) zip.file(name, data);
  const steps: ApkStep[] = [], report = await parseApk(new File([await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })], 'sample.apk'), async (s) => { steps.push(s); });
  return { steps, report, notes: reportNotes(report) };
};

describe('what an app inspection says it did not read', () => {
  it('a library that was not read has no kind, unless its first bytes told it', async () => {
    const { report, notes } = await read({ 'lib/arm64-v8a/libbig.so': new Uint8Array(8 * 1024 * 1024 + 1), 'lib/arm64-v8a/libtext.so': 'not a library', 'lib/armeabi-v7a/libcut.so': head(1), 'lib/arm64-v8a/libcut.so': head(2) });
    const bits = Object.fromEntries(report.nativeLibraries.elfFiles.map((l) => [l.path.slice(4), l.bits]));
    expect(bits).toEqual({ 'arm64-v8a/libbig.so': null, 'arm64-v8a/libtext.so': null, 'armeabi-v7a/libcut.so': 32, 'arm64-v8a/libcut.so': 64 }); expect(report.nativeLibraries.elfFiles.every((l) => l.status !== 'decoded')).toBe(true);
    expect(notes.label).toBe('Report ready · 4 files · 4 of 4 libraries not read'); expect(notes.details['lib/']).toMatch(/^File Lens found 4 files in this folder\. 4 of 4 libraries not read\. arm64-v8a\/libbig\.so: Skipped \(8\.0 MB > 8 MB limit\); /);
    expect(decodeElf(new ArrayBuffer(10), 'x').bits).toBeNull();
  });
  it('says while it works which code file it is on and how many before it failed', async () => {
    const { steps, notes, report } = await read({ 'classes.dex': 'bad', 'classes2.dex': 'bad', 'classes3.dex': 'bad' }), code = steps.filter((s) => s.kind === 'code').map(stepText);
    expect(code).toEqual(['Reading Android code · file 1 of 3', 'Reading Android code · file 2 of 3 · 1 not decoded', 'Reading Android code · file 3 of 3 · 2 not decoded']);
    expect(notes.label).toBe('Report ready · 3 files · 3 code files not decoded'); expect(notes.details[report.dex.files[0].path]).toMatch(/^File Lens could not decode this file\. ./);
  });
  it('says nothing about it when everything was read', async () => { expect((await read({ 'a.txt': 'x' })).notes.label).toBe('Report ready · 1 files'); });
});
