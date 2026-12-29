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
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { inspectWasm } from './wasm';

const SAMPLES = [
  '/usr/lib/node_modules/rea-agents/node_modules/evmole/dist/evmole_bg.wasm',
  '/usr/lib/node_modules/rea-agents/node_modules/playwright-core/lib/webp_codec.wasm',
  '/usr/lib/node_modules/rea-agents/node_modules/@zip.js/zip.js/dist/zip-module.wasm',
  '/usr/lib/node_modules/rea-agents/node_modules/@zip.js/zip.js/lib/core/streams/zlib-wasm/zlib-streams.wasm',
].filter(existsSync);

const KIND: Record<string, string> = { function: 'function', table: 'table', memory: 'memory', global: 'global', tag: 'tag' };

describe('WebAssembly modules', () => {
  it('rejects other files', () => {
    expect(() => inspectWasm(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow('Not a WebAssembly module');
  });
  it.skipIf(SAMPLES.length === 0)('reads the same imports and exports as the JavaScript engine (WebAssembly.Module)', () => {
    for (const f of SAMPLES) {
      const bytes = new Uint8Array(readFileSync(f));
      const mod = new WebAssembly.Module(bytes);
      const r = inspectWasm(bytes);
      expect(r.imports.map((i) => `${i.module}.${i.name}:${i.kind}`)).toEqual(WebAssembly.Module.imports(mod).map((i) => `${i.module}.${i.name}:${KIND[i.kind]}`));
      expect(r.exports.map((e) => `${e.name}:${e.kind}`)).toEqual(WebAssembly.Module.exports(mod).map((e) => `${e.name}:${KIND[e.kind]}`));
      for (const name of new Set(r.customSections)) expect(WebAssembly.Module.customSections(mod, name).length).toBe(r.customSections.filter((n) => n === name).length);
    }
  });
});
