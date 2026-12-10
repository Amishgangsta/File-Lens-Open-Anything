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
import { createHash } from 'node:crypto';
import { createCase, addTarget, evidence, runRecipe, timeline } from '../core/case';
import { findRecipe } from '../core/recipes';
import { which } from '../core/tools';
import { registerBuiltins } from '../plugins/index';
registerBuiltins();

const need = ['mkfs.vfat', 'mcopy', 'mdel', 'sfdisk', 'mmls', 'fls', 'fsstat', 'tsk_recover'];
const missing = need.filter((t) => !which(t));

test.skipIf(Boolean(missing.length ? `missing ${missing.join(', ')}` : false))('drive image: layout, deleted file listed, recovered byte-for-byte, carved', async () => {
  const w = mkdtempSync(join(tmpdir(), 'dl-disk-'));
  const real = ['/usr/share/backgrounds/linuxmint-wallpapers/jbaer_wave.jpg', '/usr/share/pixmaps/debian-logo.png'].find((f) => existsSync(f));
  const photo = real && real.endsWith('.jpg') ? readFileSync(real)
    : Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('JFIF test picture '.repeat(4000)), Buffer.from([0xff, 0xd9])]);
  const realJpeg = !!real && real.endsWith('.jpg');
  writeFileSync(join(w, 'keep.txt'), 'kept file\n');
  writeFileSync(join(w, 'gone.jpg'), photo);
  const fat = join(w, 'fat.img'), disk = join(w, 'disk.img');
  execFileSync('mkfs.vfat', ['-C', '-n', 'DLTEST', fat, String(Math.max(16384, Math.ceil(photo.length / 1024) * 2 + 4096))]);
  execFileSync('mcopy', ['-i', fat, join(w, 'keep.txt'), join(w, 'gone.jpg'), '::/']);
  execFileSync('mdel', ['-i', fat, '::/gone.jpg']);
  const fatKiB = Math.max(16384, Math.ceil(photo.length / 1024) * 2 + 4096);
  execFileSync('truncate', ['-s', `${Math.ceil(fatKiB / 1024) + 8}M`, disk]);
  execFileSync('sfdisk', ['-q', disk], { input: `label: gpt\nstart=2048, size=${fatKiB * 2}, type=EBD0A0A2-B9E5-4433-87C0-68B6B72699C7, name="data"\n` });
  execFileSync('dd', [`if=${fat}`, `of=${disk}`, 'bs=512', 'seek=2048', 'conv=notrunc', 'status=none']);

  const dir = mkdtempSync(join(tmpdir(), 'dl-diskcase-'));
  createCase(dir, 't');
  await addTarget(dir, disk);
  const recipe = findRecipe('drive-check')!;
  await runRecipe(dir, recipe, 'disk.img', { carve: { types: 'jpg' } });
  const ev = evidence(dir);
  const obs = ev.map((e) => `${e.plugin}|${e.operation}|${e.observation}`).join('\n');
  assert.match(obs, /disk-layout\|partition-table\|Partition table: GUID Partition Table/);
  assert.match(obs, /disk-layout\|file-system\|partition 1 \(data\) at sector 2048: FAT\d+, named "DLTEST"/);
  assert.match(obs, /file-system\|deleted-file\|Deleted file: \/_one\.jpg.*FAT replaces the first letter/);
  assert.ok(timeline(dir).some((e) => e.operation === 'deleted-file'), 'deleted file is on the timeline');
  const sha = createHash('sha256').update(photo).digest('hex');
  assert.ok(ev.some((e) => e.plugin === 'recover-deleted' && e.observation.includes(sha)), 'recovered byte-for-byte');
  if (which('photorec') && realJpeg) assert.ok(ev.some((e) => e.plugin === 'carve' && e.observation.includes(sha)), 'carved byte-for-byte');
  assert.ok(existsSync(join(dir, 'work')));
  assert.equal(readFileSync(disk).length, (Math.ceil(fatKiB / 1024) + 8) * 1024 * 1024, 'image untouched');
});
