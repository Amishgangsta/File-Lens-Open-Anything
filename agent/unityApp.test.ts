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
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ascii, be32, be64, makeSerialized } from '../src/core/testUnity';

const stand = vi.hoisted(() => ({ report: undefined as undefined | ((game: string) => unknown), room: undefined as undefined | number, written: [] as { path: string | Buffer; bytesWritten: number }[] }));
vi.mock('./unity', async (real) => { const u = await real<typeof import('./unity')>(); return { ...u, unityReport: (g: string) => (stand.report ? stand.report(g) : u.unityReport(g)) }; });
vi.mock('node:fs', async (real) => { const fs = await real<typeof import('node:fs')>(); return { ...fs, statfsSync: (p: string) => (stand.room === undefined ? fs.statfsSync(p) : { bavail: stand.room, bsize: 1 }), createWriteStream: (...a: Parameters<typeof fs.createWriteStream>) => { const w = fs.createWriteStream(...a); stand.written.push(w); return w; } }; });
import { readZip } from '../electron/deeplens/plugins/zip-entries';
import { macMemory } from './unity';
import { unityClasses, unityExport, unityObjects, unityReport } from './unityApp';

const D = 'assets/bin/Data/', text = (n: number) => Array.from({ length: n }, (_, i) => `line ${i * 7919}`).join('\n');
const game = (): Record<string, string | Uint8Array> => ({ 'AndroidManifest.xml': 'x', 'classes.dex': 'dex', [`${D}globalgamemanagers`]: makeSerialized(), [`${D}level0`]: makeSerialized(), [`${D}boot.config`]: text(400), 'lib/x86/libil2cpp.so': 'x86', 'lib/arm64-v8a/libil2cpp.so': 'arm64' });
let dir = '', temp = '', n = 0;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'fl-unityapp-')); temp = join(dir, 'temp'); mkdirSync(temp); for (const v of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(v, temp); });
afterEach(() => { stand.report = undefined; stand.room = undefined; expect(readdirSync(temp)).toEqual([]); });   // nothing may be left behind, whatever happened
afterAll(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

async function app(files: Record<string, string | Uint8Array>, how: 'STORE' | 'DEFLATE' = 'DEFLATE', change?: (b: Buffer) => Buffer | void) {
  const zip = new JSZip(); for (const [name, data] of Object.entries(files)) zip.file(name, data, { createFolders: false });
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: how }), file = join(dir, `${++n}.apk`);
  writeFileSync(file, change?.(bytes) ?? bytes); return file;
}
function folder(files: Record<string, string | Uint8Array>) {
  const to = join(dir, `folder${++n}`); for (const [name, data] of Object.entries(files)) { mkdirSync(dirname(join(to, name)), { recursive: true }); writeFileSync(join(to, name), data); } return to;
}
/** Where a file's own header and its line in the archive's directory begin. */
const places = (b: Buffer, name: string) => { const all: number[] = []; for (let i = b.indexOf(name); i >= 0; i = b.indexOf(name, i + 1)) all.push(i); return { header: all[0] - 30, line: all[all.length - 1] - 46 }; };
const swap = (b: Buffer, from: string, to: string) => { expect(to.length).toBe(from.length); for (let i = b.indexOf(from); i >= 0; i = b.indexOf(from, i + 1)) b.write(to, i, 'latin1'); };

describe('a Unity game in an app file', () => {
  it.each(['STORE', 'DEFLATE'] as const)('answers the same as from its unpacked folder (%s)', async (how) => {
    const files = game(), apk = await app(files, how), open = folder(files), same = (x: unknown) => JSON.parse(JSON.stringify(x).replaceAll(open, apk));
    const r = await unityReport(apk);
    expect(r).toEqual(same(await unityReport(open))); expect(r.unityVersion).toBe('2021.3.1f1'); expect(r.data).toBe(join(apk, 'assets', 'bin', 'Data')); expect(r.files).toHaveLength(2);
    expect(await unityObjects(apk, 'hero')).toEqual(await unityObjects(open, 'hero')); expect((await unityObjects(apk, 'hero')).total).toBe(2);
    const a = await unityExport(apk, join(dir, 'a')), b = await unityExport(open, join(dir, 'a')); expect(a).toEqual(b); expect(a.matched).toBe(2);
    await expect(unityClasses(apk)).rejects.toThrow(/neither IL2CPP metadata nor a Managed folder/);
  });
  it('never writes over a file that is there already, and does not write the same one twice', async () => {
    const open = folder({ ...game(), [`${D}level0`]: makeSerialized([['rules', 'one'], ['rules', 'two'], ['help', 'three']]) }), out = join(dir, 'mine'), at = (f: string) => join(out, 'TextAsset', f);
    const all = () => Object.fromEntries(readdirSync(join(out, 'TextAsset')).sort().map((f) => [f, readFileSync(at(f), 'utf8')])), whole = { 'help.txt': 'three', 'rules (2).txt': 'two', 'rules.txt': 'one' };
    const first = await unityExport(open, out, { kind: 'TextAsset' }); expect(first.saved).toEqual({ TextAsset: 3 }); expect(all()).toEqual(whole);
    expect(await unityExport(open, out, { kind: 'TextAsset' })).toEqual(first); expect(all()).toEqual(whole);
    writeFileSync(at('help.txt'), 'my own notes'); await unityExport(open, out, { kind: 'TextAsset' }); expect(all()).toEqual({ ...whole, 'help.txt': 'my own notes', 'help (2).txt': 'three' });
  });
  it('takes no more memory for a bundle than there is, and says so', async () => {
    const file = makeSerialized([['help', 'three']]), info = [...new Array<number>(16).fill(0), ...be32(1), ...be32(file.length), ...be32(file.length), 0, 0, ...be32(1), ...be64(0), ...be64(file.length), ...be32(4), ...ascii('CAB-1'), 0];
    const bundle = new Uint8Array([...ascii('UnityFS'), 0, ...be32(6), ...ascii('5.x.x'), 0, ...ascii('2021.3.1f1'), 0, ...be64(0), ...be32(info.length), ...be32(info.length), ...be32(0x40), ...info, ...file]);
    const has = async (free: number) => { const memory = vi.spyOn(process, 'availableMemory').mockReturnValue(free); try { return (await unityReport(folder({ ...game(), [`${D}more.bundle`]: bundle }))).files.find((f) => f.kind === 'bundle'); } finally { memory.mockRestore(); } };
    expect(await has(100)).toMatchObject({ objects: 0, error: expect.stringMatching(/^It would take 1 MB unpacked, and File Lens stops at 0 MB on this computer now\.$/) }); expect(await has(1e9)).toMatchObject({ objects: 3 });
  });
  it('knows what a Mac can still give: also what it keeps of files it has read', () => {
    const said = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                                4000.\nPages active:                            234567.\nPages inactive:                          200000.\nPages speculative:                         1000.\nPages throttled:                              0.\n"Translation faults":                 123456789.\n';
    expect(macMemory(said)).toBe(205_000 * 16384); expect(macMemory('vm_stat: not known')).toBeNull(); expect(macMemory(said.replace(/Pages inactive.*\n/, ''))).toBeNull();
  });
  it.skipIf(process.platform === 'win32')('does not write through a link that has the name', async () => {
    const open = folder({ ...game(), [`${D}level0`]: makeSerialized([['help', 'three'], ['rules', 'one']]) }), out = join(dir, 'links'), at = (f: string) => join(out, 'TextAsset', f), elsewhere = join(dir, 'elsewhere.txt');
    mkdirSync(join(out, 'TextAsset'), { recursive: true }); symlinkSync(elsewhere, at('help.txt')); mkdirSync(at('rules.txt')); // the first leads to a file that isn't there
    expect((await unityExport(open, out, { kind: 'TextAsset' })).saved).toEqual({ TextAsset: 2 }); expect(existsSync(elsewhere)).toBe(false);
    expect(readdirSync(join(out, 'TextAsset')).sort()).toEqual(['help (2).txt', 'help.txt', 'rules (2).txt', 'rules.txt']); expect(readFileSync(at('help (2).txt'), 'utf8')).toBe('three');
  });
  it('unpacks the Unity parts only, for one processor, whole', async () => {
    const files = game(); let seen: string[] = [], config = '';
    stand.report = (g) => { seen = (readdirSync(g, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(g.length + 1).replaceAll('\\', '/')).sort(); config = readFileSync(join(g, D, 'boot.config'), 'utf8'); return { code: { types: 1 } }; };
    expect(await unityReport(await app(files))).toMatchObject({ code: { types: 1 } });
    expect(seen).toEqual(['AndroidManifest.xml', `${D}boot.config`, `${D}globalgamemanagers`, `${D}level0`, 'lib/arm64-v8a/libil2cpp.so']); expect(config).toBe(files[`${D}boot.config`]);
  });
  it('says why there are no addresses when the program is in a second file', async () => {
    const files = game(); delete files['lib/x86/libil2cpp.so']; delete files['lib/arm64-v8a/libil2cpp.so'];
    stand.report = () => ({ code: { types: 1 } }); const apk = await app(files), open = folder(files);
    expect((await unityReport(apk)).il2cppError).toMatch(/not in this app file.*split_config/); expect((await unityReport(open)).il2cppError).toBeUndefined();
  });
  it('names the app file, not the temporary folder, when reading it goes wrong', async () => {
    stand.report = (g) => { throw new Error(`Can't read ${join(g, D)}`); }; const apk = await app(game());
    await expect(unityReport(apk)).rejects.toThrow(`Can't read ${join(apk, D)}`);
  });
  it('does not take the game next door for an app that is none, and still finds the game around an ordinary ZIP', async () => {
    const files = game(), open = folder({ 'Game_Data/globalgamemanagers': files[`${D}globalgamemanagers`], 'Game_Data/StreamingAssets/more.zip': readFileSync(await app({ 'a.txt': 'a' })), 'other.apk': readFileSync(await app({ 'AndroidManifest.xml': 'x', 'classes.dex': 'dex' })) });
    await expect(unityReport(join(open, 'other.apk'))).rejects.toThrow(/No Unity game data found in .*other\.apk/);
    expect((await unityReport(join(open, 'Game_Data/StreamingAssets/more.zip'))).data).toBe(join(open, 'Game_Data'));
  });
  it('deletes no folder but its own', async () => {
    const old = join(temp, 'fl-unity-old'); mkdirSync(old); writeFileSync(join(old, 'x'), 'x'); const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000); utimesSync(old, twoDaysAgo, twoDaysAgo);
    await unityObjects(await app(game())); expect(readdirSync(temp)).toEqual(['fl-unity-old']); rmSync(old, { recursive: true });
  });
});

describe('an app file that is damaged', () => {
  const broken = async (change: (b: Buffer) => Buffer | void, how: 'STORE' | 'DEFLATE' = 'DEFLATE') => unityReport(await app(game(), how, change));
  it.each(['STORE', 'DEFLATE'] as const)('is refused when a byte is wrong (%s)', async (how) => {
    await expect(broken((b) => { const at = places(b, `${D}boot.config`).header + 30 + D.length + 11 + 300; b[at] ^= 0x55; }, how)).rejects.toThrow(/\.apk is damaged: assets\/bin\/Data\/boot\.config does not match its length and checksum\./);
  });
  it('is refused when a part is longer or shorter than the archive says', async () => {
    for (const by of [-7, 7]) for (const how of ['STORE', 'DEFLATE'] as const) await expect(broken((b) => { const { line } = places(b, `${D}boot.config`); b.writeUInt32LE(b.readUInt32LE(line + 24) + by, line + 24); }, how)).rejects.toThrow(/damaged: .*boot\.config/);
  });
  it('is refused when its own header is missing or names another file', async () => {
    await expect(broken((b) => { b[places(b, `${D}level0`).header] = 0; })).rejects.toThrow(/damaged: .*level0/);
    await expect(broken((b) => { b.write('levelX', places(b, `${D}level0`).header + 30 + D.length); })).rejects.toThrow(/damaged: .*level0/);
    for (const [at, value] of [[8, 0], [26, 7]]) await expect(broken((b) => { b.writeUInt16LE(value, places(b, `${D}level0`).header + at); }), `says ${value} at ${at}`).rejects.toThrow(/damaged: .*level0/); // another way of packing, another length of its name
  });
  it('is refused when it is cut off, empty, or no archive at all', async () => {
    await expect(broken((b) => b.subarray(0, b.length >> 1))).rejects.toThrow(/\.apk is damaged: no ZIP end record found\./);
    for (const n of [40, 3]) await expect(broken((b) => { b.writeUInt16LE(n, b.length - 12); }), `${n} files`).rejects.toThrow(/damaged: its list of files is cut off/);
    for (const by of [1, 5000]) await expect(broken((b) => { b.writeUInt32LE(b.readUInt32LE(b.length - 10) + by, b.length - 10); }), `${by} longer`).rejects.toThrow(/damaged: its list of files is cut off/); // 5000: it would go on behind the end of the file
    await expect(broken((b) => { b.writeUInt16LE(0xfff, places(b, `${D}boot.config`).line + 32); })).rejects.toThrow(/damaged: its list of files is cut off/);
    for (const c of ['', 'no archive']) await expect(broken(() => Buffer.from(c))).rejects.toThrow(/damaged: it does not begin like an app file/);
  });
});

describe('an app file made to do harm', () => {
  it('can not write outside its own folder', async () => {
    const evil = `${D}${'A'.repeat(40)}`;
    for (const to of [`${D}${'../'.repeat(12)}evil`, `${D}./${'B'.repeat(38)}`, `${D}/${'B'.repeat(39)}`, `${D}C:${'B'.repeat(38)}`, `${D}..\\${'B'.repeat(37)}`]) {
      const apk = await app({ ...game(), [evil]: 'evil' }, 'DEFLATE', (b) => swap(b, evil, to));
      await expect(unityReport(apk)).rejects.toThrow(/\.apk was refused: it wants to write outside its own folder/);
    }
    expect(existsSync(join(dir, 'evil'))).toBe(false); expect(existsSync(join(dirname(dir), 'evil'))).toBe(false);
  });
  it('can not ask for memory for a list of files it does not have', async () => {
    await expect(unityReport(await app(game(), 'DEFLATE', (b) => { b.writeUInt32LE(0xf0000000, b.length - 10); }))).rejects.toThrow(/damaged: its list of files takes 4027 MB, which is too much/);
    expect(readZip(await app(game(), 'DEFLATE', (b) => { b.writeUInt32LE(0xf0000000, b.length - 10); }))).toMatchObject({ whole: false, entries: { length: 7 } }); // whoever reads other archives gets what is there
  });
  it('can not hide one file behind another of the same name', async () => {
    const apk = await app({ ...game(), [`${D}level1`]: 'other' }, 'DEFLATE', (b) => swap(b, `${D}level1`, `${D}level0`));
    await expect(unityReport(apk)).rejects.toThrow(/refused: it holds two files with the same name/);
  });
  it('can not fill the disk', async () => {
    const big = (b: Buffer) => { for (const name of ['level0', 'boot.config']) b.writeUInt32LE(0xfffffff0, places(b, D + name).line + 24); };
    await expect(unityReport(await app(game(), 'DEFLATE', big))).rejects.toThrow(/refused: its Unity parts would take 8,\d{3} MB unpacked, and File Lens stops at 8,000 MB/);
    stand.room = 1000; await expect(unityReport(await app(game()))).rejects.toThrow(/^Not enough room in .*: the Unity parts of \d+\.apk need 1 MB, and only 0 MB are free\.$/);
  });
  it('is stopped as soon as a part turns out bigger than it says', async () => {
    const files = { ...game(), [`${D}bomb`]: new Uint8Array(64 << 20) }, apk = await app(files, 'DEFLATE', (b) => { b.writeUInt32LE(10, places(b, `${D}bomb`).line + 24); });
    expect(readFileSync(apk).length).toBeLessThan(100_000); stand.written.length = 0;
    await expect(unityReport(apk)).rejects.toThrow(/damaged: .*bomb/);
    const bomb = stand.written.filter((w) => String(w.path).endsWith('bomb')); expect(bomb).toHaveLength(1); expect(bomb[0].bytesWritten).toBe(0);
  });
  it('is not unpacked with a method Android does not have', async () => {
    await expect(unityReport(await app(game(), 'DEFLATE', (b) => { b.writeUInt16LE(14, places(b, `${D}level0`).line + 10); }))).rejects.toThrow(/level0 is packed in a way \(14\) that Android apps don't use/);
  });
});
