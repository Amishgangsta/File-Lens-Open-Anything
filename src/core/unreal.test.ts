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
import { createCipheriv, createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pakCheck, pakFileBytes, readPak, unrealVersionIn } from './unreal';
import { aesKey, unrealUnpack } from '../../agent/unreal';

// A small version-8 .pak built here: one stored file, one Zlib file in two blocks; optionally an encrypted index.
const KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
function makePak(encryptIndex: boolean) {
  const parts: Buffer[] = []; let at = 0;
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const fstr = (s: string) => Buffer.concat([u32(s.length + 1), Buffer.from(s + '\0', 'latin1')]);
  const entry = (offset: number, size: number, usize: number, method: number, sha: Buffer, blocks: [number, number][], bs: number) =>
    Buffer.concat([u64(offset), u64(size), u64(usize), u32(method), sha, ...(method ? [u32(blocks.length), ...blocks.flatMap(([s, e]) => [u64(s), u64(e)])] : []), Buffer.from([0]), u32(bs)]);
  const index: Buffer[] = [];
  // file 1: stored
  const a = Buffer.from('[/Script/Engine.Engine]\nGameName=Test\n');
  const shaA = createHash('sha1').update(a).digest();
  const hA = entry(0, a.length, a.length, 0, shaA, [], 0);
  index.push(fstr('Test/Config/DefaultGame.ini'), entry(at, a.length, a.length, 0, shaA, [], 0));
  parts.push(hA, a); at += hA.length + a.length;
  // file 2: Zlib, two 64 KiB blocks
  const b = Buffer.alloc(100_000); for (let i = 0; i < b.length; i++) b[i] = (i * 7) & 0xff;
  const c1 = deflateSync(b.subarray(0, 65536)), c2 = deflateSync(b.subarray(65536));
  const hsize = 8 * 3 + 4 + 20 + 4 + 32 + 1 + 4;
  const blocks: [number, number][] = [[hsize, hsize + c1.length], [hsize + c1.length, hsize + c1.length + c2.length]];
  const shaB = createHash('sha1').update(c1).update(c2).digest();
  const hB = entry(0, c1.length + c2.length, b.length, 1, shaB, blocks, 65536);
  index.push(fstr('Test/Content/Big.bin'), entry(at, c1.length + c2.length, b.length, 1, shaB, blocks, 65536));
  parts.push(hB, c1, c2); at += hB.length + c1.length + c2.length;
  let idx = Buffer.concat([fstr('../../../'), u32(2), ...index]);
  const idxSize = idx.length;
  if (encryptIndex) { idx = Buffer.concat([idx, Buffer.alloc((16 - (idx.length % 16)) % 16)]); const ci = createCipheriv('aes-256-ecb', Buffer.from(KEY, 'hex'), null); ci.setAutoPadding(false); idx = Buffer.concat([ci.update(idx), ci.final()]); }
  const names = Buffer.alloc(32 * 5); names.write('Zlib');
  const footer = Buffer.concat([Buffer.alloc(16), Buffer.from([encryptIndex ? 1 : 0]), u32(0x5a6f12e1), u32(8), u64(at), u64(idxSize), Buffer.alloc(20), names]);
  return { file: new Uint8Array(Buffer.concat([...parts, idx, footer])), big: new Uint8Array(b) };
}
const readerOf = (f: Uint8Array) => (o: number, n: number) => f.subarray(o, o + n);
const sha1 = (ps: Uint8Array[]) => { const h = createHash('sha1'); ps.forEach((p) => h.update(p)); return h.digest('hex'); };

describe('Unreal .pak', () => {
  it('reads a version-8 package: names, stored and Zlib files, stored SHA-1', () => {
    const { file, big } = makePak(false);
    const pak = readPak(readerOf(file), file.length);
    expect(pak.version).toBe(8);
    expect(pak.files.map((f) => [f.path, f.method])).toEqual([['../../../Test/Config/DefaultGame.ini', ''], ['../../../Test/Content/Big.bin', 'Zlib']]);
    expect(new TextDecoder().decode(pakFileBytes(readerOf(file), pak.files[0], unrealUnpack))).toContain('GameName=Test');
    expect(pakFileBytes(readerOf(file), pak.files[1], unrealUnpack)).toEqual(big);
    for (const f of pak.files) expect(pakCheck(readerOf(file), pak.version, pak.methods, f, sha1)).toBeUndefined();
  });
  it('needs the AES key for an encrypted file list, and reads it with the key', () => {
    const { file } = makePak(true);
    const locked = readPak(readerOf(file), file.length);
    expect([locked.indexEncrypted, locked.files.length]).toEqual([true, 0]);
    expect(locked.note).toMatch(/AES key/);
    const open = readPak(readerOf(file), file.length, aesKey(KEY));
    expect(open.files.length).toBe(2);
    expect(() => aesKey('1234')).toThrow(/32 bytes/);
  });
  it('finds the engine version in a program', () => {
    const t = '++UE5+Release-5.1-CL-23901901';
    const prog = new Uint8Array(200); Array.from(t).forEach((ch, i) => { prog[50 + i * 2] = ch.charCodeAt(0); });
    expect(unrealVersionIn(prog)).toEqual({ version: '5.1', branch: t, changelist: '23901901' });
  });
});

// Chatters 0.3.0 (GPL-3, Unreal 4.26, .pak with Zlib) and Crypt Raider 0.3.0 (Unreal 5.1, IoStore with Oodle).
const CH = `${homedir()}/test-games/unreal/chatters/x/Chatters`;
const CR = `${homedir()}/test-games/unreal/cryptraider/x/Windows`;
describe.skipIf(!existsSync(CH))('Chatters (Unreal 4.26)', () => {
  it('lists, checks and extracts every file', async () => {
    const { unrealReport, unrealExtract } = await import('../../agent/unreal');
    const r = unrealReport(CH, '', undefined, 1e9);
    expect([r.engineVersion, r.platform, r.ownModules, r.totalFiles]).toEqual(['4.26', 'Windows (64-bit)', ['Chatters'], 5307]);
    const out = mkdtempSync(join(tmpdir(), 'fl-unreal-'));
    try {
      const x = unrealExtract(CH, out, 'Config/');
      expect([x.written, x.checked, x.failedCount]).toEqual([28, 28, 0]);
      expect(readFileSync(join(out, 'Engine/Config/BaseGame.ini'), 'utf8')).toContain('[/Script/Engine.');
    } finally { rmSync(out, { recursive: true, force: true }); }
  }, 120_000);
  it('turns textures into pictures (checked against the editor thumbnails in the game\'s source)', async () => {
    const { unrealTexturePicture } = await import('../../agent/unreal');
    const t = unrealTexturePicture(CH, 'Chatters/Content/Textures/UI/T_Health_Symbol.uasset');
    expect([t.name, t.width, t.height, t.format, !!t.png]).toEqual(['T_Health_Symbol', 32, 32, 'PF_DXT5', true]);
    const eye = unrealTexturePicture(CH, 'Chatters/Content/Textures/Characters/T_Eye.uasset');
    expect([eye.width, eye.format, eye.mips, eye.levelWidth]).toEqual([1024, 'PF_DXT1', 11, 1024]);   // largest level from the .ubulk
  }, 120_000);
});
describe.skipIf(!existsSync(CR))('Crypt Raider (Unreal 5.1, IoStore)', () => {
  it('lists every file Unreal says it packed, and names Oodle', async () => {
    const { unrealReport } = await import('../../agent/unreal');
    const r = unrealReport(CR, '', undefined, 1e9);
    expect([r.engineVersion, r.ownModules]).toEqual(['5.1', ['CryptRaider']]);
    const ours = new Set(r.files.map((f) => f.path.toLowerCase()));
    const manifest = readFileSync(`${CR}/Manifest_UFSFiles_Win64.txt`, 'utf8').replace(/^\uFEFF/, '').split('\n').map((l) => l.split('\t')[0].trim().toLowerCase())
      .filter((p) => p && !p.endsWith('.uexp') && !p.endsWith('.pak'));                  // IoStore keeps .uexp inside the package
    expect(manifest.filter((p) => !ours.has(p))).toEqual([]);
    expect(r.oodleFiles).toBe(1429);
  }, 120_000);
});
