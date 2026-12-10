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
import { zstdDecompressSync } from 'node:zlib';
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
