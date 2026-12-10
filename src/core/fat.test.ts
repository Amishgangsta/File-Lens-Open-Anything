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
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readFat } from './fat';

const MKFS = ['/usr/sbin/mkfs.fat', '/sbin/mkfs.fat'].find(existsSync);
const tools = !!MKFS && (() => { try { execFileSync('mcopy', ['-V'], { stdio: 'ignore' }); return true; } catch { return false; } })();

/** A FAT image made by mkfs.fat, filled by mtools: long names, folders, a file over many clusters. */
function makeImage(bits: 12 | 16 | 32, mib: number) {
  const dir = mkdtempSync(join(tmpdir(), 'fl-fat-'));
  const img = join(dir, 'disk.img');
  writeFileSync(img, new Uint8Array(mib * 1024 * 1024));
  execFileSync(MKFS!, ['-F', String(bits), '-n', 'TESTVOL', img], { stdio: 'ignore' });
  const big = new Uint8Array(300000).map((_, i) => (i * 7) & 255);
  writeFileSync(join(dir, 'A Long File Name.txt'), 'hello from a long name\n');
  writeFileSync(join(dir, 'big.bin'), big);
  writeFileSync(join(dir, 'README'), 'upper case short name');
  const env = { ...process.env, MTOOLS_SKIP_CHECK: '1' };
  execFileSync('mmd', ['-i', img, '::/Sub Folder', '::/Sub Folder/deeper'], { env });
  execFileSync('mcopy', ['-i', img, join(dir, 'A Long File Name.txt'), join(dir, 'README'), '::/'], { env });
  execFileSync('mcopy', ['-i', img, join(dir, 'big.bin'), '::/Sub Folder/deeper/'], { env });
  return { bytes: new Uint8Array(readFileSync(img)), big };
}

describe.skipIf(!tools)('FAT reader', () => {
  for (const [bits, mib] of [[12, 2], [16, 32], [32, 40]] as const) {
    it(`reads FAT${bits}: names, folders and file bytes`, () => {
      const { bytes, big } = makeImage(bits, mib);
      const v = readFat(bytes);
      expect(v.type).toBe(`FAT${bits}`);
      expect(v.label).toBe('TESTVOL');
      const paths = v.entries.map((e) => e.path).sort();
      expect(paths).toEqual(['A Long File Name.txt', 'README', 'Sub Folder', 'Sub Folder/deeper', 'Sub Folder/deeper/big.bin']);
      const get = (p: string) => v.read(v.entries.find((e) => e.path === p)!);
      expect(new TextDecoder().decode(get('A Long File Name.txt'))).toBe('hello from a long name\n');
      expect(get('Sub Folder/deeper/big.bin')).toEqual(big);
    });
  }
});
