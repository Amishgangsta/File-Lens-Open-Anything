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
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { isUnitySerialized, lz4Block, readBundle, readSerialized } from './unity';
import { readIl2CppMetadata } from './il2cpp';

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const le64 = (n: number) => [...le32(n), 0, 0, 0, 0];
const be64 = (n: number) => [0, 0, 0, 0, ...be32(n)];
const ascii = (s: string) => [...new TextEncoder().encode(s)];
const ustr = (s: string) => { const b = ascii(s); return [...le32(b.length), ...b, ...new Array((4 - (b.length % 4)) % 4).fill(0)]; };

/** A version-22 serialized file with a Texture2D "hero" and a MonoScript, as Unity writes one (no type trees). */
function makeSerialized(): Uint8Array {
  const objData = [ustr('hero'), [...ustr('PlayerMove'), ...le32(0), ...new Array(16).fill(0), ...ustr('PlayerMove'), ...ustr('Game'), ...ustr('Assembly-CSharp.dll')]];
  const meta: number[] = [...ascii('2021.3.1f1'), 0, ...le32(19), 0, ...le32(2)];
  for (const cls of [28, 115]) meta.push(...le32(cls), 0, 0xff, 0xff, ...new Array(16).fill(0));
  meta.push(...le32(2));
  let off = 0;
  const objs: number[][] = objData.map((d, i) => { const e = [...le64(i + 1), ...le64(off), ...le32(d.length), ...le32(i)]; off += d.length; return e; });
  const headerLen = 48;
  for (const e of objs) { while ((headerLen + meta.length) % 4) meta.push(0); meta.push(...e); }
  meta.push(...le32(0), ...le32(0), ...le32(0), 0);
  const dataOffset = Math.ceil((headerLen + meta.length) / 16) * 16;
  const head = [...new Array(8).fill(0), ...be32(22), ...be32(0), 0, 0, 0, 0, ...be32(meta.length), ...be64(0), ...be64(dataOffset), ...be64(0)];
  const out = new Uint8Array(dataOffset + off);
  out.set([...head, ...meta]); let p = dataOffset; for (const d of objData) { out.set(d, p); p += d.length; }
  return out;
}

describe('Unity data files', () => {
  it('reads version, objects and names from a serialized file', () => {
    const s = readSerialized(makeSerialized());
    expect(s.unityVersion).toBe('2021.3.1f1');
    expect(s.objects.map((o) => [o.kind, o.name])).toEqual([['Texture2D', 'hero'], ['MonoScript', 'PlayerMove']]);
    expect(s.scripts).toEqual([{ className: 'PlayerMove', namespace: 'Game', assembly: 'Assembly-CSharp.dll' }]);
  });

  it('unpacks LZ4 blocks (literals and repeats)', () => {
    // "abcabcabcab": 3 literals "abc", then a repeat 3 back of length 8 (4 + 4).
    expect(new TextDecoder().decode(lz4Block(new Uint8Array([0x34, 97, 98, 99, 3, 0]), 11))).toBe('abcabcabcab');
    expect(() => lz4Block(new Uint8Array([0x10, 97, 9, 0]), 5)).toThrow(/damaged/);
  });

  it('opens an uncompressed UnityFS bundle', () => {
    const file = makeSerialized();
    const info = [...new Array(16).fill(0), ...be32(1), ...be32(file.length), ...be32(file.length), 0, 0, ...be32(1), ...be64(0), ...be64(file.length), ...be32(4), ...ascii('CAB-1'), 0];
    const head = [...ascii('UnityFS'), 0, ...be32(6), ...ascii('5.x.x'), 0, ...ascii('2021.3.1f1'), 0, ...be64(0), ...be32(info.length), ...be32(info.length), ...be32(0x40)];
    const r = readBundle(new Uint8Array([...head, ...info, ...file]));
    expect(r.files.map((f) => f.path)).toEqual(['CAB-1']);
    expect(isUnitySerialized(r.files[0].data!)).toBe(true);
    expect(readSerialized(r.files[0].data!).objects[0].name).toBe('hero');
  });
});

// Chop Chop 0.8 (Unity Open Projects, free, open source; IL2CPP, Unity 2020.3.12f1).
const G = `${homedir()}/test-games/unity/chopchop/x/OpenProjects_ChopChop_0_8`;
describe.skipIf(!existsSync(`${G}/GameAssembly.dll`))('Chop Chop (IL2CPP)', () => {
  it('names classes, field types and method addresses the way the source has them', () => {
    const m = readIl2CppMetadata(new Uint8Array(readFileSync(`${G}/Chop Chop_Data/il2cpp_data/Metadata/global-metadata.dat`)), new Uint8Array(readFileSync(`${G}/GameAssembly.dll`)));
    expect(m.counts.types).toBe(5797);
    expect(m.program?.methodsWithAddress).toBe(33621);
    const t = m.types.find((x) => x.fullName === 'InventoryManager')!;
    // From Assets/Scripts/Inventory/InventoryManager.cs at tag 0.8-alpha.
    expect(t.fields.map((f) => `${f.type} ${f.name}`)).toEqual(['Inventory _currentInventory', 'ItemEventChannelSO _cookRecipeEvent', 'ItemEventChannelSO _useItemEvent',
      'ItemEventChannelSO _equipItemEvent', 'ItemEventChannelSO _rewardItemEvent', 'ItemEventChannelSO _giveItemEvent', 'ItemEventChannelSO _addItemEvent',
      'ItemEventChannelSO _removeItemEvent', 'SaveSystem _saveSystem']);
    expect(t.methods.find((x) => x.name === 'CookRecipeEventRaised')?.params).toEqual([{ name: 'recipe', type: 'Item' }]);
    expect(t.methods.every((x) => x.address && x.address > 0x180000000)).toBe(true);
  });
});

// Unitystation 0.1.3 (open source, Mono, Unity 5.6.2f1, Linux build).
const U = `${homedir()}/test-games/unity/unitystation/x/linux`;
describe.skipIf(!existsSync(`${U}/client_Data/Managed/Assembly-CSharp.dll`))('Unitystation (Mono)', () => {
  it('reads the Unity 5.6 data and lists the game classes; ILSpy gives the C# source', async () => {
    const { unityReport, unityClasses, unityClassSource } = await import('../../agent/unity');
    const r = await unityReport(U);
    expect([r.unityVersion, r.platform, r.backend.startsWith('Mono')]).toEqual(['5.6.2f1', 'Linux (32- and 64-bit)', true]);
    expect(r.scenes).toEqual(['level0', 'level1']);
    const c = unityClasses(U, 'PlayerManager');
    expect(c.classes[0]).toMatchObject({ name: 'PlayGroup.PlayerManager', assembly: 'Assembly-CSharp.dll', methods: 20 });
    if ((await import('../../electron/ilspy')).findIlspy()) {
      // From Assets/scripts/PlayGroups/PlayerManager.cs at tag 0.1.3.
      const s = await unityClassSource(U, 'Assembly-CSharp.dll', 'PlayGroup.PlayerManager');
      for (const m of ['public static void SetPlayerForControl(GameObject playerObjToControl)', 'public static bool PlayerInReach(Transform transform)', 'public static bool HasSpawned { get; private set; }']) expect(s.code).toContain(m);
    }
  });
});

describe('Unity assets out', () => {
  it('decodes DXT1 and RGBA32 pictures the right way up', async () => {
    const { decodeTexture } = await import('./textureDecode');
    // One DXT1 block: color0 red (0xF800), color1 blue (0x001F), all pixels index 0 -> red.
    const red = decodeTexture(10, 4, 4, new Uint8Array([0x00, 0xf8, 0x1f, 0x00, 0, 0, 0, 0]));
    expect([...red.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    // 1x2 RGBA32: Unity keeps the bottom row first, so row order flips.
    expect([...decodeTexture(4, 1, 2, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))]).toEqual([5, 6, 7, 8, 1, 2, 3, 4]);
    expect(() => decodeTexture(28, 4, 4, new Uint8Array(8))).toThrow(/not decoded yet/);
  });

  it('writes a PCM FMOD sound as WAV and reads Vorbis setup headers from the table', async () => {
    const { readFsb5, fsbSampleFile } = await import('./fsb5');
    // FSB5 v1, one sample, PCM16, 44.1 kHz mono, 4 samples (8 bytes).
    const head = new Uint8Array(0x3c + 8 + 8), dv = new DataView(head.buffer);
    head.set([0x46, 0x53, 0x42, 0x35]); dv.setUint32(4, 1, true); dv.setUint32(8, 1, true); dv.setUint32(12, 8, true); dv.setUint32(20, 8, true); dv.setUint32(24, 2, true);
    dv.setUint32(0x3c, 8 << 1, true); dv.setUint32(0x40, 4 << 2, true);
    head.set([1, 0, 2, 0, 3, 0, 4, 0], 0x3c + 8);
    const f = readFsb5(head);
    expect(f.samples[0]).toMatchObject({ rate: 44100, channels: 1, samples: 4, dataSize: 8 });
    const w = fsbSampleFile(head, f, 0);
    expect(w.ext).toBe('wav'); expect(w.bytes.length).toBe(52); expect(new TextDecoder().decode(w.bytes.subarray(0, 4))).toBe('RIFF');
  });
});

describe.skipIf(!existsSync(`${homedir()}/test-games/unity/chopchop/x/OpenProjects_ChopChop_0_8/GameAssembly.dll`))('Chop Chop assets', () => {
  it('takes out a picture, a sound and a model', async () => {
    const { unityObjects, unityAssetFile } = await import('../../agent/unity');
    const g = `${homedir()}/test-games/unity/chopchop/x/OpenProjects_ChopChop_0_8`;
    const one = async (q: string, kind: string) => { const o = (await unityObjects(g, q, kind)).objects.find((x) => x.name === q)!; return unityAssetFile(g, o.file, o.id, o.unit); };
    const tex = await one('ginger', 'Texture2D');
    expect([tex.ext, tex.detail]).toEqual(['png', '512x512, DXT1, 10 sizes (largest taken)']);
    const snd = await one('Music_Beach', 'AudioClip');
    expect(snd.ext).toBe('ogg'); expect(snd.detail).toMatch(/^201\.6 s, stereo, 48000 Hz, Vorbis/);
    const mesh = await one('lobster', 'Mesh');
    expect(mesh.ext).toBe('obj'); expect(new TextDecoder().decode(mesh.bytes)).toMatch(/^# lobster/);
  }, 120_000);
});

// Cytoid 2.1.4 (open source, Android, Unity 6000.0.58f2, IL2CPP for ARM64).
const CY = `${homedir()}/test-games/unity/cytoid/x`;
describe.skipIf(!existsSync(`${CY}/lib/arm64-v8a/libil2cpp.so`))('Cytoid (Android, Unity 6)', () => {
  it('reads the Android layout, the ARM64 program and Unity 6 assets', async () => {
    const { unityReport, unityObjects, unityAssetFile } = await import('../../agent/unity');
    const r = await unityReport(CY);
    expect([r.product, r.unityVersion, r.platform]).toEqual(['me.tigerhix.cytoid 2.1.4', '6000.0.58f2', 'Android']);
    expect(r.program?.methodsWithAddress).toBe(87773);
    const one = async (q: string, kind: string) => { const o = (await unityObjects(CY, q, kind)).objects.find((x) => x.name === q)!; return unityAssetFile(CY, o.file, o.id, o.unit); };
    expect((await one('Download', 'Texture2D')).detail).toBe('512x512, ETC2_RGBA8, 10 sizes (largest taken)');
    expect((await one('Quad', 'Mesh')).detail).toBe('4 points, 2 triangles, 1 part, with texture coordinates');
    expect((await one('8bit', 'AudioClip')).ext).toBe('ogg');
  }, 180_000);
});

describe('LZMA', () => {
  it('decodes a stream made by Python lzma (FORMAT_ALONE without its size field)', async () => {
    const { lzmaDecode } = await import('./lzma');
    const want = new Uint8Array([...new TextEncoder().encode('File Lens reads LZMA. '.repeat(40)), ...Array.from({ length: 256 }, (_, i) => i)]);
    const src = Uint8Array.from('5d0000010000231a49866741bdcbb6d22676d71c569e41fc6724139b51bac18d631964571a8b023a454da6cb0702cbe4f5cb281dc5519e14d6a7ab94a0778b9f7a35dbc4cf59796a4a1cb08b1afa840aea2b029d3470b926c98d6ae7a408eb96c2df9eda02baae9e6126955bba6f8186170dac01710c2f67df6e5c86c7e2a3f6c7cc3caa909fd0552144b32b7692674ffe0fed12c5e1a67a8369bde946f38dfd747eecb650dc850b9c0a329aa87b48e0ab4239ce3e5a127d1f09e7705704c1d4a2270993dddb429bb443cf17f75b100569803b7ffe921653e749ec0fc2e73945b8c388a9b7ddbf34246fa3d91e4c66de61be79b7fd101c88c39391d8ebc31fce20dd312aeaefe79409e0f98efffd069000'.match(/../g)!.map((h) => parseInt(h, 16)));
    expect(lzmaDecode(src, want.length)).toEqual(want);
  });
});
