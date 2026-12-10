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
import { wrap } from 'node:module';
import { describe, expect, it } from 'vitest';
import { isV8Cache, readV8Cache, v8VersionHash } from './v8cache';

const D = homedir() + '/test-programs/v8/';
const has = (f: string) => existsSync(D + f);
const read = (f: string) => readV8Cache(new Uint8Array(readFileSync(D + f)));

/** A cache file: 8-word header, then a payload holding one string (hash field, length, characters). */
function makeCache(text: string, versionHash: number): Uint8Array {
  const chars = new TextEncoder().encode(text);
  const payload = new Uint8Array(16 + chars.length);
  const pv = new DataView(payload.buffer);
  payload[0] = 0x50; payload[1] = 0x61; pv.setUint32(2, 0x3774875e, true); pv.setUint32(6, chars.length, true); payload.set(chars, 10);
  const b = new Uint8Array(32 + payload.length), v = new DataView(b.buffer);
  [0xc0de06a9, versionHash, 1234 | (1 << 30), 0xcf44f5b3, 0xe43f2632, payload.length, 0, 0].forEach((x, i) => v.setUint32(i * 4, x >>> 0, true));
  b.set(payload, 32);
  return b;
}

describe('V8 code caches', () => {
  it("computes V8's version hash (checked on caches made by Node 26 and Electron 42)", () => {
    expect(v8VersionHash([14, 6, 202, 34])).toBe(0x97ffbd52);
    expect(v8VersionHash([14, 8, 178, 14])).toBe(0x76842c11);
  });

  it('reads the header and a string by its stored length', () => {
    const b = makeCache('secretValue', v8VersionHash([14, 6, 202, 34]));
    expect(isV8Cache(b)).toBe(true);
    const r = readV8Cache(b);
    expect(r).toMatchObject({ container: 'raw', sourceLength: 1234, module: true, wrapped: false, payloadLength: b.length - 32, externalReferences: 0x6a9 });
    expect(r.version?.[0]).toMatchObject({ v8: '14.6.202.34' });
    expect(r.strings.map((s) => s.text)).toEqual(['secretValue']);
  });

  // Made with this machine's Node (vm.Script createCachedData) from hello.js: every string, nothing extra, and the
  // recorded source length is the wrapped module's length.
  it.skipIf(!has('hello.jsc'))('reads a Node cache (bytenode-style .jsc)', () => {
    const r = read('hello.jsc');
    expect(r.sourceLength).toBe(wrap(readFileSync(D + 'hello.js', 'utf8')).length);
    expect(r.strings.map((s) => s.text)).toEqual(['greet', 'hello.js', 'secretUrl', 'Counter', 'inc', 'https://api.example.com/v1/items']);
    expect(r.version?.map((v) => v.v8)).toEqual(['14.6.202.34']);
  });

  it.skipIf(!has('hello-electron.jsc'))('identifies Electron builds and reads two-byte strings', () => {
    expect(read('hello-electron.jsc').version?.map((v) => v.v8)).toEqual(['14.8.178.14']);
    if (has('unicode.jsc')) expect(read('unicode.jsc').strings.filter((s) => s.twoByte).map((s) => s.text)).toEqual(['Reading the program…', '日本語テキスト']);
    // VS Code's Electron changes V8's version hash: it must say "not identified", not guess.
    if (has('hello-vscode.jsc')) expect(read('hello-vscode.jsc').version).toBeUndefined();
  });

  // Entries from File Lens's own Electron "Code Cache" (its Vite dev build): the URL is the cache key.
  it.skipIf(!has('chromium/1ab89aa017df7af5_0'))('reads a Chromium Code Cache entry', () => {
    const b = new Uint8Array(readFileSync(D + 'chromium/1ab89aa017df7af5_0'));
    expect(isV8Cache(b)).toBe(true);
    const r = readV8Cache(b);
    expect(r).toMatchObject({ container: 'chromium', url: 'http://localhost:5173/src/core/secrets.ts', module: true });
    expect(r.version?.map((v) => v.v8)).toEqual(['14.8.178.14']);
    expect(r.strings.map((s) => s.text)).toContain('shannonEntropy');
  });
});
