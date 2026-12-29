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
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { deflateSync, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { isGpuCode, lz4Block, msgpack, readGpuCode } from './gpu';

const D = homedir() + '/test-programs/gpu/';
const has = (f: string) => existsSync(D + f);
const zstd = (d: Uint8Array) => new Uint8Array(zstdDecompressSync(d));
const read = (f: string) => readGpuCode(new Uint8Array(readFileSync(D + f)), zstd);

describe('GPU code', () => {
  it('decodes LZ4 blocks with overlapping matches', () => {
    // literals "ab", then a match of 6 at distance 2 → "abababab"
    expect(new TextDecoder().decode(lz4Block(new Uint8Array([0x22, 0x61, 0x62, 0x02, 0x00]), 8))).toBe('abababab');
  });

  // An NVIDIA program of nothing but `count` symbols that all have the same name.
  const cubin = (count: number, name: number) => {
    const names = Buffer.concat([Buffer.from([0]), Buffer.alloc(name, 'n'), Buffer.from([0])]), sections = Buffer.from('\0.shstrtab\0.symtab\0.strtab\0'), symbols = Buffer.alloc(24 * count); for (let i = 0; i < count; i++) symbols.writeUInt32LE(1, 24 * i);
    const head = Buffer.alloc(64), parts = [sections, symbols, names], table = Buffer.alloc(64 * 4); let at = 64; head.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0x33, 7]); head.writeUInt16LE(190, 18);
    parts.forEach((part, i) => { const o = 64 * (i + 1); table.writeUInt32LE([1, 11, 19][i], o); table.writeUInt32LE([3, 2, 3][i], o + 4); table.writeBigUInt64LE(BigInt(at), o + 24); table.writeBigUInt64LE(BigInt(part.length), o + 32); if (i === 1) { table.writeUInt32LE(3, o + 40); table.writeBigUInt64LE(24n, o + 56); } at += part.length; });
    head.writeBigUInt64LE(BigInt(at), 40); head.writeUInt16LE(64, 58); head.writeUInt16LE(4, 60); head.writeUInt16LE(1, 62); return new Uint8Array(Buffer.concat([head, ...parts, table]));
  };

  it('does not read names without end: many entries can point at the same long one', async () => {
    const error = async (b: Uint8Array) => { expect(b.length).toBeLessThan(3 << 20); const r = await readGpuCode(b); return r.objects.map((o) => o.error).join(); }, long = /names are longer than there can be/;
    expect(await error(cubin(20, 5000))).not.toMatch(long); expect(await error(cubin(1, 2 << 20))).toMatch(long);
    const at = performance.now(); expect(await error(cubin(20_000, 100_000))).toMatch(long); expect(performance.now() - at).toBeLessThan(3000); // 2 GB of names out of half a megabyte
    expect(await error(cubin(20, 5000))).not.toMatch(long); // the next file begins anew
  });

  it('prints no C++ name longer than a name can be, however short it is stored', async () => {
    let name = '_Z1f1AIiiE'; for (let i = 1; i <= 21; i++) { const sub = `S${(i - 1).toString(36).toUpperCase()}_`; name += `S_I${sub}${sub}E`; }
    const r = await readGpuCode(new TextEncoder().encode(`.version 8.7\n.target sm_90\n.visible .entry ${name}(\n)\n{\n}\n`));
    expect(name.length).toBeLessThan(500); expect(r.kernels[0].demangled).toBe(name);
  });

  it('reads msgpack maps, arrays and strings', () => {
    // {"a": [1, -1, "x"], "b": true}
    expect(msgpack(new Uint8Array([0x82, 0xa1, 0x61, 0x93, 0x01, 0xff, 0xa1, 0x78, 0xa1, 0x62, 0xc3]))).toEqual({ a: [1, -1, 'x'], b: true });
  });

  it('reads kernels and parameter layout from PTX text', async () => {
    const ptx = '.version 8.7\n.target sm_90\n.address_size 64\n.visible .entry _Z3addPfS_i(\n.param .u64 .ptr .align 1 _Z3addPfS_i_param_0,\n.param .u64 _Z3addPfS_i_param_1,\n.param .u32 _Z3addPfS_i_param_2\n)\n.maxntid 256, 1, 1\n{\nret;\n}\n';
    const b = new TextEncoder().encode(ptx);
    expect(isGpuCode(b)).toBe(true);
    const r = await readGpuCode(b);
    expect(r.objects[0]).toMatchObject({ kind: 'ptx', target: 'compute_90', ptxVersion: '8.7', kernels: 1 });
    expect(r.kernels[0].demangled).toBe('add(float*, float*, int)');
    expect(r.kernels[0].params.map((p) => [p.offset, p.size, p.type])).toEqual([[0, 8, 'u64'], [8, 8, 'u64'], [16, 4, 'u32']]);
    expect(r.kernels[0].builds[0]).toMatchObject({ paramBytes: 20, maxThreads: 256 });
  });

  const le = (n: number, size = 4) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.subarray(0, size); };
  /** An NVIDIA fat binary: every part is [its bytes, how it is packed, the size it says it has unpacked]. */
  const fat = (parts: [Uint8Array, '' | 'lz4' | 'zstd', number][], header = 16, kind = 1) => { const body = Buffer.concat(parts.flatMap(([d, how, size]) => [le(kind, 4), le(64), le(d.length, 8), le(d.length), le(0, 8), le(90), le(0, 8), le(how === 'zstd' ? 0x8000 : how === 'lz4' ? 0x2000 : 0), le(0, 12).subarray(0, 8), le(0, 4), le(size, 8), d])); return new Uint8Array(Buffer.concat([le(0xba55ed50), le(1, 2), le(header, 2), le(header ? body.length : 0, 8), body, Buffer.alloc(16)])); };
  const ccob = (packed: Uint8Array, method: number, size: number) => new Uint8Array(Buffer.concat([Buffer.from('CCOB'), le(3, 2), le(method, 2), le(32 + packed.length, 8), le(size, 8), Buffer.alloc(8), packed]));
  /** The biggest piece of memory that is asked for while this runs. */
  const biggest = async <T,>(work: () => Promise<T>) => { const Real = globalThis.Uint8Array; let most = 0; globalThis.Uint8Array = new Proxy(Real, { construct: (t, a) => { if (typeof a[0] === 'number') most = Math.max(most, a[0]); return Reflect.construct(t, a) as object; } }); try { return { r: await work(), most }; } finally { globalThis.Uint8Array = Real; } };
  const lz4 = new Uint8Array([0x22, 0x61, 0x62, 0x02, 0x00]); // "abababab"

  it('takes no memory for what a damaged file says about its parts, and goes on with the next one', async () => {
    for (const how of ['lz4', 'zstd'] as const) for (const size of [300e6, 2 ** 40, Number.MAX_SAFE_INTEGER, 2 ** 62]) {
      const { r, most } = await biggest(() => readGpuCode(fat([[lz4, how, size], [lz4, 'lz4', 8]]), zstd)); expect(r.objects.map((o) => o.error?.replace(/, where.*/, '')), `${how} ${size}`).toEqual(['it says it is bigger than 256 MB unpacked', undefined]); expect(most).toBeLessThan(1e6);
    }
    // An LZ4 part can't have more than 255 bytes for each stored one, whatever it says; all of them together have a limit too.
    const { r, most } = await biggest(() => readGpuCode(fat(Array.from({ length: 40 }, () => [lz4, 'lz4', 250e6] as [Uint8Array, 'lz4', number])))); expect(most).toBeLessThan(1e6);
    expect(r.objects.map((o) => /too much/.test(o.error ?? '')).lastIndexOf(false)).toBe(31); expect(r.objects).toHaveLength(40);
    // zlib that goes on after the size it names; the same with zstd is stopped by who unpacks it.
    const bomb = deflateSync(Buffer.alloc(50e6)); const z = await biggest(() => readGpuCode(ccob(bomb, 0, 1000))); expect(z.r.objects[0].error).toBe('zlib data is damaged'); expect(z.most).toBeLessThan(1e6);
    expect((await readGpuCode(ccob(bomb, 0, 2 ** 40))).objects[0].error).toMatch(/bigger than 256 MB/);
  });
  it('reads a whole bundle in zlib and zstd', async () => {
    const triple = 'nvptx64-nvidia-cuda--sm_90', text = Buffer.from('.version 8.7\n.target sm_90\n.address_size 64\n.visible .entry k(\n)\n{\nret;\n}\n'), at = 32 + 24 + triple.length;
    const bundle = Buffer.concat([Buffer.from('__CLANG_OFFLOAD_BUNDLE__'), le(1, 8), le(at, 8), le(text.length, 8), le(triple.length, 8), Buffer.from(triple), text]);
    for (const b of [new Uint8Array(bundle), ccob(deflateSync(bundle), 0, bundle.length), ccob(zstdCompressSync(bundle), 1, bundle.length)]) expect((await readGpuCode(b, zstd)).kernels.map((k) => k.name)).toEqual(['k']);
    // Many entries that all name the same bytes: read until all together are too much.
    const big = Buffer.concat([text, Buffer.alloc(40e6)]), n = 300, head = 32 + n * (24 + triple.length), entry = Buffer.concat([le(head, 8), le(big.length, 8), le(triple.length, 8), Buffer.from(triple)]);
    const r = await readGpuCode(new Uint8Array(Buffer.concat([Buffer.from('__CLANG_OFFLOAD_BUNDLE__'), le(n, 8), ...new Array<Buffer>(n).fill(entry), big]))); expect(r.objects.filter((o) => !o.error)).toHaveLength(199); expect(r.objects.at(-1)!.error).toMatch(/too much/);
  });
  it('gives every inspection its own limit for names', async () => {
    const part = zstdCompressSync(cubin(1000, 100_000)), three = fat([1, 2, 3].map(() => [part, 'zstd', cubin(1000, 100_000).length]), 16, 2);
    const slow = async (d: Uint8Array) => { await new Promise((r) => setTimeout(r, 60)); return zstd(d); }, other = new TextEncoder().encode('.version 8.7\n.target sm_90\n');
    const say = async () => (await readGpuCode(three, slow)).objects.map((o) => !!o.error);
    const alone = await say(); const [both] = await Promise.all([say(), (async () => { for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 25)); await readGpuCode(other); } })()]);
    expect(alone).toEqual([false, false, true]); expect(both).toEqual(alone);
  }, 60000);

  /** An offload bundle: every entry is [its name, its bytes]. */
  const bundled = (entries: [string, Uint8Array][]) => { let at = 32 + entries.reduce((a, [n]) => a + 24 + n.length, 0); const head = entries.flatMap(([n, d]) => { const h = [le(at, 8), le(d.length, 8), le(n.length, 8), Buffer.from(n)]; at += d.length; return h; }); return new Uint8Array(Buffer.concat([Buffer.from('__CLANG_OFFLOAD_BUNDLE__'), le(entries.length, 8), ...head, ...entries.map((e) => e[1])])); };

  it('holds the names in a bundle to the same limits', async () => {
    const ptx = Buffer.from('.version 8.7\n.target sm_90\n.visible .entry k(\n)\n{\nret;\n}\n'), ok = 'nvptx64-nvidia-cuda--sm_90', long = /names are longer than there can be/;
    // one name
    const b = bundled([[ok, ptx], ['x'.repeat(2 << 20), ptx]]);
    for (const x of [b, ccob(deflateSync(b), 0, b.length)]) { const r = await readGpuCode(x); expect(r.kernels.map((k) => k.name)).toEqual(['k']); expect(r.objects).toHaveLength(1); expect(r.notes.join()).toMatch(long); }
    // all names of one file: those in the bundle and those in what it holds
    const r = await readGpuCode(bundled([[ok, cubin(2680, 100_000)], ['x'.repeat(1e6), ptx]]));
    expect(r.objects.map((o) => o.error)).toEqual([undefined]); expect(r.notes.join()).toMatch(long);
  }, 60000);

  it('counts names in PTX text and in the list of kernels too', async () => {
    const name = 'k'.repeat(2 << 20);
    const r = await readGpuCode(new TextEncoder().encode(`.version 8.7\n.target sm_90\n.visible .entry ${name}(\n)\n{\n}\n`)); expect(r.objects[0].error).toMatch(/names are longer/);
    expect(() => msgpack(new Uint8Array(Buffer.concat([Buffer.from([0xdb, 0, 0x20, 0, 0]), Buffer.from(name)])))).toThrow(/names are longer/);
  });
  it('comes to an end with a header that says it has nothing, or more entries than there is room for', async () => {
    expect((await readGpuCode(fat([], 0))).objects).toEqual([]);
    expect((await readGpuCode(new Uint8Array(Buffer.concat([Buffer.from('__CLANG_OFFLOAD_BUNDLE__'), le(2 ** 52, 8), Buffer.alloc(100)])))).objects).toEqual([]);
  });

  // bitsandbytes 0.50.2 (PyPI wheels): CUDA 11.8 (LZ4 entries), CUDA 13.0 (zstd entries), ROCm 6.4 (CCOB v2) and a
  // Windows DLL. Expected values were checked against readelf (all 202 code sizes and shared-memory sizes) and REA.
  it.skipIf(!has('bnb/libbitsandbytes_cuda118.so'))('reads a CUDA 11.8 library (LZ4 fat binary entries)', async () => {
    const r = await read('bnb/libbitsandbytes_cuda118.so');
    expect(r.kernels).toHaveLength(202);
    expect(r.targets).toEqual(['sm_60', 'sm_70', 'sm_75', 'sm_80', 'sm_86', 'sm_89', 'sm_90']);
    expect(r.objects.every((o) => o.decoded)).toBe(true);
    const k = r.kernels.find((x) => x.name === '_Z35kOptimizerStatic8bit1StateBlockwiseI13__nv_bfloat16Li4ELi256ELi1EEvPT_S2_PhfffifPfS4_ffbi')!;
    expect(k.params).toHaveLength(14);
    expect(k.builds.find((b) => b.target === 'sm_80')).toMatchObject({ registers: 40, sharedBytes: 2632, paramBytes: 80 });
    expect(r.objects.find((o) => o.kind === 'cubin' && o.kernels > 0)?.toolkit).toBe('11.8');
  });

  it.skipIf(!has('bnb/libbitsandbytes_cuda130.so'))('reads a CUDA 13.0 library (zstd entries, new CUBIN header)', async () => {
    const r = await read('bnb/libbitsandbytes_cuda130.so');
    expect(r.kernels).toHaveLength(202);
    expect(r.targets).toContain('sm_120');
    expect(r.objects.find((o) => o.kind === 'cubin' && o.kernels > 0)).toMatchObject({ compression: 'zstd', toolkit: '13.0', decoded: true });
  });

  it.skipIf(!has('bnb/libbitsandbytes_rocm64.so'))('reads a ROCm library (two compressed HIP bundles)', async () => {
    const r = await read('bnb/libbitsandbytes_rocm64.so');
    expect(r.kernels).toHaveLength(175);
    expect(r.targets).toHaveLength(14);
    const k = r.kernels.find((x) => x.name === '_Z16kInt8VectorQuantI6__halfLi1024ELi0EEvPT_PaPffii')!;
    expect(k.demangled).toBe('void kInt8VectorQuant<__half, 1024, 0>(__half*, signed char*, float*, float, int, int)');
    expect(k.builds.find((b) => b.target === 'gfx1100')).toMatchObject({ sgprs: 18, vgprs: 18, sharedBytes: 66, privateBytes: 0, paramBytes: 36 });
  });

  it.skipIf(!has('bnb-win/libbitsandbytes_cuda130.dll'))('reads GPU code in a Windows DLL', async () => {
    const r = await read('bnb-win/libbitsandbytes_cuda130.dll');
    expect(r.container).toBe('Windows program (PE)');
    expect(r.kernels.length).toBeGreaterThan(200);
  });

  it.skipIf(!has('kernels-sm80.cubin'))('reads a standalone CUBIN', async () => {
    const b = new Uint8Array(readFileSync(D + 'kernels-sm80.cubin'));
    expect(isGpuCode(b)).toBe(true);
    const r = await readGpuCode(b);
    expect(r.kernels).toHaveLength(202);
    expect(r.objects[0]).toMatchObject({ target: 'sm_80', deviceFunctions: 5 });
  });
});
