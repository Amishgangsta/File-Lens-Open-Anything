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
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isGguf, isSafetensors, NeedMoreBytes, readGguf, readModel, readSafetensors } from './model';

const D = homedir() + '/test-programs/models/';
const has = (f: string) => existsSync(D + f);
const read = (f: string) => readModel(new Uint8Array(readFileSync(D + f)), statSync(D + f).size, f);

/** A GGUF v3 file with two metadata keys and one F32 tensor of shape [4, 2]. */
function makeGguf(): Uint8Array {
  const parts: number[] = [];
  const u32 = (v: number) => parts.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  const u64 = (v: number) => { u32(v); u32(0); };
  const str = (s: string) => { u64(s.length); for (const c of s) parts.push(c.charCodeAt(0)); };
  parts.push(...[0x47, 0x47, 0x55, 0x46]); u32(3); u64(1); u64(2);
  str('general.architecture'); u32(8); str('llama');
  str('llama.context_length'); u32(4); u32(2048);
  str('w'); u32(2); u64(4); u64(2); u32(0); u64(0);
  while (parts.length % 32) parts.push(0);
  for (let k = 0; k < 32; k++) parts.push(0);
  return new Uint8Array(parts);
}

describe('AI model files', () => {
  it('reads a GGUF header and checks the tensor data fills the file', () => {
    const b = makeGguf();
    expect(isGguf(b)).toBe(true);
    const r = readGguf(b);
    expect(r).toMatchObject({ version: 3, architecture: 'llama', params: 8 });
    expect(r.summary).toContainEqual(['Context length', '2,048 tokens']);
    expect(r.tensors[0]).toMatchObject({ name: 'w', shape: [4, 2], type: 'F32', bytes: 32 });
    expect(r.checks.every((c) => c.ok)).toBe(true);
    // a cut-short file is caught
    expect(readGguf(b, b.length - 8).checks.some((c) => !c.ok)).toBe(true);
  });

  it('asks for more bytes when the header is longer than what was read', () => {
    expect(() => readGguf(makeGguf().subarray(0, 40), 200)).toThrow(NeedMoreBytes);
  });

  it('reads a safetensors header', () => {
    const head = new TextEncoder().encode(JSON.stringify({ __metadata__: { format: 'pt' }, a: { dtype: 'F16', shape: [2, 3], data_offsets: [0, 12] } }));
    const b = new Uint8Array(8 + head.length + 12);
    new DataView(b.buffer).setBigUint64(0, BigInt(head.length), true); b.set(head, 8);
    expect(isSafetensors(b, b.length)).toBe(true);
    const r = readSafetensors(b);
    expect(r.tensors[0]).toMatchObject({ name: 'a', type: 'F16', params: 6, bytes: 12 });
    expect(r.checks.every((c) => c.ok)).toBe(true);
  });

  // Small public models (Hugging Face). Counts were checked against REA (tensors, parameters, metadata, data offset).
  it.skipIf(!has('TinyMistral-248M-v2-Instruct.Q2_K.gguf'))('reads a K-quant GGUF (Q2_K/Q3_K/Q4_K/Q6_K sizes fill the file exactly)', () => {
    const r = read('TinyMistral-248M-v2-Instruct.Q2_K.gguf');
    expect(r).toMatchObject({ params: 248_024_064, dataStart: 724_320, layers: 12 });
    expect(r.tensors).toHaveLength(111);
    expect(r.metadata).toHaveLength(23);
    expect(r.byType.map((x) => x.type).sort()).toEqual(['F32', 'Q2_K', 'Q3_K', 'Q4_K', 'Q6_K']);
    expect(r.checks.every((c) => c.ok)).toBe(true);
  });

  it.skipIf(!has('tinygemma3-Q8_0.gguf'))('reads the tokenizer and chat template', () => {
    const r = read('tinygemma3-Q8_0.gguf');
    expect(r.tokenizer).toMatchObject({ tokens: 262_208 });
    expect(r.tokenizer?.special).toContainEqual(['Start (BOS)', '2 = "<bos>"']);
    expect(r.tokenizer?.chatTemplate).toContain('start_of_turn');
  });

  it.skipIf(!has('tiny-gpt2.safetensors'))('reads a safetensors model', () => {
    const r = read('tiny-gpt2.safetensors');
    expect(r).toMatchObject({ architecture: 'GPT-2 style', layers: 5, params: 111_968 });
    expect(r.checks.every((c) => c.ok)).toBe(true);
  });
});
