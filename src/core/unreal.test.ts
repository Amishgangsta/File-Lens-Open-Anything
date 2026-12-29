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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCipheriv, createHash } from 'node:crypto';
import { deflateSync, gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { ioChunkBytes, pakCheck, pakFileBytes, readPak, unrealVersionIn, type IoStore, readUtoc } from './unreal';
import { aesKey, OODLE_NOTE, unrealExtract, unrealUnpack } from '../../agent/unreal';

const disk = vi.hoisted(() => ({ free: undefined as undefined | number }));
vi.mock('node:fs', async (real) => { const fs = await real<typeof import('node:fs')>(); return { ...fs, statfsSync: (p: string) => (disk.free === undefined ? fs.statfsSync(p) : { bavail: disk.free, bsize: 1 }) }; });
afterEach(() => { disk.free = undefined; });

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
  it('takes no memory for what a damaged package says about a file', () => {
    const { file, big } = makePak(false), readAt = readerOf(file), e = readPak(readAt, file.length).files.find((f) => f.path.endsWith('Big.bin'))!, get = (change: Partial<typeof e>) => () => pakFileBytes(readAt, { ...e, ...change }, unrealUnpack);
    expect(Buffer.from(get({})()).equals(Buffer.from(big))).toBe(true); const stored = e.blocks.reduce((n, b) => n + b.end - b.start, 0);
    for (const usize of [stored * 1032 + 1, 2 ** 31 - 1]) expect(get({ usize })).toThrow(/Big\.bin: it can not have [\d,]+ bytes, from what is stored for it: damaged package\.$/);
    for (const big of [{ usize: 2 ** 31 }, { usize: 2 ** 52 }, { size: 2 ** 31 }]) expect(get(big), JSON.stringify(big)).toThrow(/Big\.bin is bigger than 2 GB, where File Lens stops\.$/);
    const [a, b] = e.blocks; for (const blocks of [[a, a], [b, a], [{ start: a.end, end: a.start }, b]]) expect(get({ blocks })).toThrow(/its blocks lie over each other: damaged package\.$/);
    expect(get({ method: 'Oodle', usize: 2 ** 31 - 1 })).toThrow(OODLE_NOTE); // says why, and takes nothing
    // Blocks that have more in them than is stored for the file: said before the first of them is read.
    let read = 0; const far = [a, { start: a.end, end: a.end + 2 ** 40 }]; expect(() => pakFileBytes((o, n) => { read += n; return readAt(o, n); }, { ...e, blocks: far }, unrealUnpack)).toThrow(/Big\.bin: its blocks have more in them than is stored for it: damaged package\.$/); expect(read).toBe(0);
    for (const [method, pack] of [['Zlib', deflateSync], ['Gzip', gzipSync]] as const) { const d = pack(Buffer.alloc(50e6, 1)); expect(() => unrealUnpack(method, d, 65536)).toThrow('A block has more in it than the package says: damaged package.'); expect(unrealUnpack(method, pack(Buffer.alloc(9, 1)), 9)).toEqual(new Uint8Array(9).fill(1)); }
    expect(() => unrealUnpack('Zlib', Buffer.from('nothing'), 9)).toThrow(/incorrect header check/);
  });
  it('takes a file from its blocks in a container, and says when they do not have all of it', () => {
    const text = Buffer.from('x'.repeat(100)), z = deflateSync(Buffer.alloc(1000, 7)), ucas = Buffer.concat([text, z]), blocks = [{ offset: 100, csize: z.length, usize: 1000, method: 'Zlib' }, { offset: 0, csize: 100, usize: 100, method: '' }];
    const get = (offset: number, length: number, more: Partial<IoStore> = {}) => ioChunkBytes({ blockSize: 1000, flags: [], partitionSize: 0, blocks, ...more } as unknown as IoStore, { id: '', type: '', offset, length, path: 'a.uasset' }, (_p, at, n) => new Uint8Array(ucas.subarray(at, at + n)), unrealUnpack);
    const all = Buffer.concat([Buffer.alloc(1000, 7), text]); for (const [at, n] of [[0, 1100], [990, 30], [1000, 100], [5, 1], [0, 0]]) expect(Buffer.from(get(at, n)).equals(all.subarray(at, at + n)), `${at} ${n}`).toBe(true);
    expect(() => get(0, 2 ** 40 - 1)).toThrow(/past the block table/); expect(() => get(1000, 900)).toThrow('a.uasset: it can not have 900 bytes, from what is stored for it: damaged package.');
    expect(() => get(0, 1950, { blocks: [{ ...blocks[0] }, { ...blocks[0], usize: 900 }] })).toThrow(/a block has more in it/i); expect(() => get(0, 2100, { blocks: [blocks[0], blocks[1], blocks[1]] })).toThrow('a.uasset: unpacked 1200 bytes, expected 2100.');
  });
  it('does not follow a file list that names the same blocks again and again', () => {
    const u32 = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer), u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }, str = (s: string) => Buffer.concat([u32(s.length + 1), Buffer.from(`${s}\0`)]);
    // A version-11 package whose list has one file with 65,535 blocks under as many names as asked for.
    const pak = (names: number) => {
      const encoded = Buffer.concat([u32(((1 << 31) | (1 << 30) | (1 << 29) | (1 << 23) | (65535 << 6) | 0x20) >>> 0, 0, 65535 * 65536 - 1, 65535), u32(...new Array<number>(65535).fill(1))]), head = Buffer.concat([str('../../../'), u32(names), u64(0), u32(0), u32(1)]);
      const at = head.length + 36 + 4 + encoded.length + 4, dir = Buffer.concat([u32(1), str('/'), u32(names), ...Array.from({ length: names }, (_, i) => Buffer.concat([str(`${i}.bin`), u32(0)]))]);
      const methods = Buffer.alloc(160); methods.write('Zlib'); return new Uint8Array(Buffer.concat([head, u64(at), u64(dir.length), Buffer.alloc(20), u32(encoded.length), encoded, u32(0), dir, Buffer.alloc(17), u32(0x5a6f12e1, 11), u64(0), u64(at), Buffer.alloc(20), methods]));
    };
    const list = (names: number) => { const f = pak(names); return readPak(readerOf(f), f.length).files; };
    expect(list(1)).toMatchObject([{ path: '../../../0.bin', method: 'Zlib', size: 65535, usize: 65535 * 65536 - 1 }]); expect(list(1)[0].blocks).toHaveLength(65535); expect(() => list(5)).toThrow(/names more blocks than it has/);
  });
  it('stops before the disk is full', () => {
    const root = mkdtempSync(join(tmpdir(), 'fl-unreal-')), paks = join(root, 'Test', 'Content', 'Paks'), out = join(root, 'out'); mkdirSync(paks, { recursive: true }); writeFileSync(join(paks, 'x.pak'), makePak(false).file);
    try {
      disk.free = 100_000 + 99e6; const x = unrealExtract(root, out); expect([x.written, x.failedCount, x.reasons]).toEqual([0, 2, [{ reason: `There is not enough free space in ${out}.`, count: 2 }]]); expect(readdirSync(out)).toEqual([]);
      disk.free = undefined; expect(unrealExtract(root, out)).toMatchObject({ written: 2, checked: 2, failedCount: 0 });
    } finally { rmSync(root, { recursive: true, force: true }); }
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

describe('the table of a container (.utoc)', () => {
  /** Version 2, nothing packed. `dirs`: name, first folder inside, next folder beside, first file. `files`: name, next file beside, chunk. */
  const utoc = (names: string[], dirs: number[][], files: number[][], mount = '../../../') => {
    const text = (t: string) => { const b = Buffer.alloc(5 + t.length); b.writeInt32LE(t.length + 1); b.write(t, 4, 'latin1'); return b; }, n32 = (...n: number[]) => { const b = Buffer.alloc(4 * n.length); n.forEach((x, i) => b.writeUInt32LE(x, 4 * i)); return b; };
    const index = Buffer.concat([text(mount), n32(dirs.length, ...dirs.flat()), n32(files.length, ...files.flat()), n32(names.length), ...names.map(text)]), chunks = Math.max(1, ...files.map((f) => f[2] + 1)), head = Buffer.alloc(144);
    head.write('-==--==--==--==-', 0, 'latin1'); head[16] = 2; [144, chunks, 0, 12, 0, 32, 65536, index.length, 1].forEach((x, i) => head.writeUInt32LE(x, 20 + 4 * i)); head[80] = 8;
    return new Uint8Array(Buffer.concat([head, Buffer.alloc(chunks * 22), index]));
  };
  const NONE = 0xffffffff, paths = (b: Uint8Array) => readUtoc(b).chunks.map((c) => c.path);
  it('names every file by the folders it is in', () => {
    expect(paths(utoc(['Game', 'Maps', 'a.umap', 'b.umap', 'c.uasset'], [[NONE, 1, NONE, NONE], [0, 2, NONE, 2], [1, NONE, NONE, 0]], [[2, 1, 0], [3, NONE, 1], [4, NONE, 2]]))).toEqual(['../../../Game/Maps/a.umap', '../../../Game/Maps/b.umap', '../../../Game/c.uasset']);
  });
  it('refuses a folder or a file that comes up twice at once, instead of going round for ever', () => {
    const twice = /Directory index loops: damaged/;
    expect(() => readUtoc(utoc(['x'], [[NONE, 1, NONE, NONE], [0, 1, NONE, NONE]], []))).toThrow(twice); expect(() => readUtoc(utoc(['x'], [[NONE, 1, NONE, NONE], [0, NONE, 1, NONE]], []))).toThrow(twice);
    expect(() => readUtoc(utoc(['x'], [[NONE, NONE, NONE, 0]], [[0, 0, 0]]))).toThrow(twice); expect(() => readUtoc(utoc(['x'], [[NONE, 7, NONE, NONE]], []))).toThrow(twice);
    // 60 folders, each of them inside the one before twice over: walked without a mark that is 2 to the power of 60 steps.
    const at = performance.now(), dirs = [[NONE, 1, NONE, NONE], ...Array.from({ length: 120 }, (_, i) => [0, i < 118 ? (i % 2 ? i + 2 : i + 3) : NONE, i % 2 ? NONE : i + 2, NONE])];
    expect(() => readUtoc(utoc(['x'], dirs, []))).toThrow(twice); expect(performance.now() - at).toBeLessThan(1000);
  });
  it('refuses names that are longer than any system takes, and more of them than fit into memory', () => {
    const long = 'n'.repeat(33_000), damaged = /longer names than there can be/; expect(() => readUtoc(utoc([long], [[NONE, NONE, NONE, 0]], [[0, NONE, 0]]))).toThrow(damaged);
    // One folder name of 32,000 letters, and 40,000 files in it: 1.3 GB of names out of less than 2 MB.
    const files = Array.from({ length: 40_000 }, (_, i) => [1, i + 1 < 40_000 ? i + 1 : NONE, i]); expect(() => readUtoc(utoc(['n'.repeat(32_000), 'a'], [[NONE, 1, NONE, NONE], [0, NONE, NONE, 0]], files))).toThrow(damaged);
  });
});
