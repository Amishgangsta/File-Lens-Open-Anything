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
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { deflateSync, crc32 } from 'node:zlib';
import { createCase, addTarget, evidence } from '../core/case';
import { structureOf, findEmbedded, entropy } from '../core/structure';
import { which } from '../core/tools';
import { registerBuiltins } from '../plugins/index';
registerBuiltins();

const chunk = (t: string, d: Buffer) => { const td = Buffer.concat([Buffer.from(t, 'latin1'), d]); const h = Buffer.alloc(4); h.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([h, td, c]); };
function png(extra: Buffer[] = []) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(4, 0); ihdr.writeUInt32BE(4, 4); ihdr[8] = 8;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', deflateSync(Buffer.alloc(20))), chunk('IEND', Buffer.alloc(0))]);
}

test('structure: PNG end, text, private chunk; appended data and embedded file', () => {
  const p = png([chunk('tEXt', Buffer.from('Comment\0meet at nine')), chunk('zzZz', Buffer.from('x'))]);
  const s = structureOf(p)!;
  assert.equal(s.end, p.length);
  assert.match(s.texts[0].text, /meet at nine/);
  assert.match(s.unusual[0].what, /zzZz/);
  const elf = Buffer.concat([Buffer.from('\x7fELF\x02\x01\x01', 'latin1'), Buffer.alloc(40)]);
  const both = Buffer.concat([p, elf]);
  assert.equal(structureOf(both)!.end, p.length);
  assert.deepEqual(findEmbedded(both, p.length, both.length), [{ offset: p.length, name: 'Linux/Unix program (ELF)' }]);
  assert.equal(entropy(Buffer.alloc(100)), 0);
  assert.ok(entropy(Buffer.from(Array.from({ length: 256 }, (_, i) => i))) === 8);
});

test('hidden-data plug-in: picture with a ZIP appended is reported (data after end, also a ZIP)', async () => {
  const w = mkdtempSync(join(tmpdir(), 'dl-hid-'));
  const inner = join(w, 'n.txt'); writeFileSync(inner, 'hidden note\n');
  execFileSync('python3', ['-I', '-c', `import zipfile;z=zipfile.ZipFile(${JSON.stringify(join(w, 's.zip'))},'w');z.write(${JSON.stringify(inner)},'n.txt');z.close()`]);
  const { readFileSync } = await import('node:fs');
  const f = join(w, 'pic.png');
  writeFileSync(f, Buffer.concat([png([chunk('tEXt', Buffer.from('Comment\0hello'))]), readFileSync(join(w, 's.zip'))]));
  const dir = mkdtempSync(join(tmpdir(), 'dl-hidcase-'));
  createCase(dir, 't');
  await addTarget(dir, f);
  const obs = evidence(dir).filter((e) => e.plugin === 'hidden-data').map((e) => `${e.operation}|${e.observation}`).join('\n');
  assert.match(obs, /appended-data\|\d+ bytes after the PNG's real end — it starts with a ZIP/);
  assert.match(obs, /polyglot\|Also a ZIP archive/);
  assert.match(obs, /embedded-text\|PNG carries text: Comment: hello/);
});

const ntfsTools = ['mkntfs', 'ntfscp', 'fls', 'istat', 'mmls', 'fsstat'].filter((t) => !which(t));
test.skipIf(Boolean(ntfsTools.length ? `missing ${ntfsTools.join(', ')}` : false))('ntfs-detail: alternate data stream found', async () => {
  const w = mkdtempSync(join(tmpdir(), 'dl-ntfs-'));
  const img = join(w, 'ntfs.img');
  execFileSync('truncate', ['-s', '16M', img]);
  execFileSync('mkntfs', ['-q', '-F', '-f', '-L', 'T', img], { stdio: 'ignore' });
  writeFileSync(join(w, 'a.txt'), 'visible\n'); writeFileSync(join(w, 's.txt'), 'hidden stream text\n');
  execFileSync('ntfscp', ['-q', img, join(w, 'a.txt'), '/a.txt']);
  execFileSync('ntfscp', ['-q', '-N', 'secret', img, join(w, 's.txt'), '/a.txt']);
  const dir = mkdtempSync(join(tmpdir(), 'dl-ntfscase-'));
  createCase(dir, 't');
  await addTarget(dir, img);
  const ev = evidence(dir).filter((e) => e.plugin === 'ntfs-detail');
  assert.ok(ev.some((e) => e.operation === 'alternate-stream' && /"secret" on \/a\.txt \(19 bytes\)/.test(e.observation)), ev.map((e) => e.observation).join('\n'));
  assert.ok(!ev.some((e) => e.operation === 'times-changed'), 'freshly written file is not flagged');
});
