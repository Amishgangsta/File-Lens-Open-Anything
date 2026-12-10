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
import { test, vi } from 'vitest';

// Drive images, unpacking and virus scans are slow when the whole suite runs at once.
vi.setConfig({ testTimeout: 300_000 });
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCase, addTarget, evidence, runRecipe } from '../core/case';
import { findRecipe } from '../core/recipes';
import { isPe, readPe, peChecksum } from '../core/pe';
import { which } from '../core/tools';
import { registerBuiltins } from '../plugins/index';
registerBuiltins();

/** Smallest useful 32-bit Windows program: headers + one code section, valid checksum. */
function tinyPe(): Buffer {
  const b = Buffer.alloc(1024);
  b.write('MZ', 0, 'latin1'); b.writeUInt32LE(64, 60);
  b.writeUInt32BE(0x50450000, 64);
  const coff = 68; b.writeUInt16LE(0x14c, coff); b.writeUInt16LE(1, coff + 2); b.writeUInt32LE(0x5a000000, coff + 4); b.writeUInt16LE(224, coff + 16); b.writeUInt16LE(0x0102, coff + 18);
  const opt = coff + 20; b.writeUInt16LE(0x10b, opt); b.writeUInt32LE(0x1000, opt + 16); b.writeUInt16LE(3, opt + 68); b.writeUInt32LE(16, opt + 92);
  const sec = opt + 224; b.write('.text', sec, 'latin1'); b.writeUInt32LE(0x200, sec + 8); b.writeUInt32LE(0x1000, sec + 12); b.writeUInt32LE(0x200, sec + 16); b.writeUInt32LE(0x200, sec + 20); b.writeUInt32LE(0x60000020, sec + 36);
  b.write('see http://example.test/update and C:\\Windows\\System32\\drivers\\etc\\hosts', 0x220, 'latin1');
  b.writeUInt32LE(peChecksum(b, opt + 64), opt + 64);
  return b;
}

test('PE reader: headers, checksum, strings', () => {
  const b = tinyPe();
  assert.ok(isPe(b));
  const p = readPe(b);
  assert.equal(p.machine, 'x86 (32-bit)'); assert.equal(p.kind, 'program'); assert.equal(p.subsystem, 'console program');
  assert.equal(p.built, new Date(0x5a000000 * 1000).toISOString());
  assert.equal(p.checksum.stored, p.checksum.computed);
  b[0x300] ^= 1;
  assert.notEqual(readPe(b).checksum.stored, readPe(b).checksum.computed, 'one changed byte breaks the checksum');
});

const signed = '/usr/lib/shim/shimx64.efi.signed.latest';
test.skipIf(Boolean(!which('osslsigncode') || !existsSync(signed) || !which('7z') ? 'needs osslsigncode, 7z and a signed shim' : false))('windows-program and windows-check: signed, changed after signing, unsigned (in a ZIP)', async () => {
  const w = mkdtempSync(join(tmpdir(), 'dl-win-'));
  const good = readFileSync(signed);
  const bad = Buffer.from(good); bad[0x500] ^= 0xff;
  writeFileSync(join(w, 'good.efi'), good); writeFileSync(join(w, 'bad.efi'), bad); writeFileSync(join(w, 'tiny.exe'), tinyPe());
  const dir = mkdtempSync(join(tmpdir(), 'dl-wincase-'));
  createCase(dir, 't');
  await addTarget(dir, join(w, 'good.efi'));
  await addTarget(dir, join(w, 'bad.efi'));
  const one = evidence(dir).filter((e) => e.plugin === 'windows-program' && e.operation === 'signature').map((e) => `${e.target.name}|${e.observation}`).join('\n');
  assert.match(one, /good\.efi\|Signed by Microsoft .*unchanged since signing/);
  assert.match(one, /bad\.efi\|Signed by Microsoft .*CHANGED after it was signed/);
  execFileSync('7z', ['a', '-bd', '-tzip', join(w, 'bundle.zip'), join(w, 'good.efi'), join(w, 'bad.efi'), join(w, 'tiny.exe')], { stdio: 'ignore' });
  await addTarget(dir, join(w, 'bundle.zip'));
  await runRecipe(dir, findRecipe('windows-check')!, 'bundle.zip', {});
  const scan = evidence(dir).filter((e) => e.plugin === 'windows-scan' && e.target.name === 'bundle.zip');
  const sum = scan.find((e) => e.operation === 'program-summary')!.observation;
  assert.match(sum, /3 Windows programs: 1 signed by Microsoft .*; 1 not signed; 1 changed after signing/);
  assert.ok(scan.some((e) => e.operation === 'unsigned-program' && /tiny\.exe: not signed/.test(e.observation)));
  assert.ok(scan.some((e) => /Windows hosts file/.test(e.observation)), 'hosts-file mention found in the unsigned program');
});

const ntfs = ['mkntfs', 'ntfscp', 'tsk_recover', 'osslsigncode'].filter((t) => !which(t));
test.skipIf(Boolean(ntfs.length || !existsSync(signed) ? `missing ${ntfs.join(', ') || 'signed shim'}` : false))('windows-scan on an NTFS drive image', async () => {
  const w = mkdtempSync(join(tmpdir(), 'dl-winntfs-'));
  const img = join(w, 'drive.img');
  const bad = Buffer.from(readFileSync(signed)); bad[0x500] ^= 0xff;
  writeFileSync(join(w, 'patched.efi'), bad);
  execFileSync('truncate', ['-s', '16M', img]);
  execFileSync('mkntfs', ['-q', '-F', '-f', img], { stdio: 'ignore' });
  execFileSync('ntfscp', ['-q', img, join(w, 'patched.efi'), '/patched.efi']);
  const dir = mkdtempSync(join(tmpdir(), 'dl-winntfscase-'));
  createCase(dir, 't');
  await addTarget(dir, img);
  await runRecipe(dir, findRecipe('windows-check')!, 'drive.img', {});
  const scan = evidence(dir).filter((e) => e.plugin === 'windows-scan');
  assert.ok(scan.some((e) => e.operation === 'changed-after-signing' && /patched\.efi/.test(e.observation)), scan.map((e) => e.observation).join('\n'));
});
