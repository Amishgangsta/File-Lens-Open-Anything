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
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findUnity, findUnreal, versionCompare } from './engines';
import { installGodot, installRust, installedGodot } from './engineInstall';

const tmp = () => mkdtempSync(join(tmpdir(), 'fl-engines-'));
const touch = (p: string, body = '') => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };

/** A ZIP with stored (uncompressed) entries. */
function zipOf(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = []; let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const data = Buffer.from(body), n = Buffer.from(name);
    const crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(at, 42);
    parts.push(lh, n, data); central.push(ch, n); at += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}
function crc32(b: Buffer) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }

/** fetch that serves fixed bodies by URL ending. */
const serve = (routes: Record<string, Buffer | object>) => vi.fn(async (url: string) => {
  const key = Object.keys(routes).find((k) => url.endsWith(k));
  if (!key) return new Response('missing', { status: 404 });
  const v = routes[key];
  return new Response(Buffer.isBuffer(v) ? new Uint8Array(v) : JSON.stringify(v), { status: 200 });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('engine detection', () => {
  it('compares Unity-style versions', () => {
    expect(versionCompare('2022.3.10f1', '2022.3.9f1')).toBeGreaterThan(0);
    expect(versionCompare('6000.0.58f2', '2022.3.62f1')).toBeGreaterThan(0);
  });
  it('finds the newest Unity Editor installed with Unity Hub', () => {
    const h = tmp();
    try {
      for (const v of ['2021.3.5f1', '2022.3.10f1', '2022.3.9f1']) touch(join(h, 'Unity', 'Hub', 'Editor', v, 'Editor', 'Unity'));
      expect(findUnity(h, 'linux')?.version).toBe('2022.3.10f1');
    } finally { rmSync(h, { recursive: true, force: true }); }
  });
  it('finds an Unreal Editor and reads its version', () => {
    const h = tmp();
    try {
      touch(join(h, 'UnrealEngine-5.4', 'Engine', 'Binaries', 'Linux', 'UnrealEditor'));
      touch(join(h, 'UnrealEngine-5.4', 'Engine', 'Build', 'Build.version'), JSON.stringify({ MajorVersion: 5, MinorVersion: 4, PatchVersion: 4 }));
      expect(findUnreal(h, 'linux')).toEqual({ program: join(h, 'UnrealEngine-5.4', 'Engine', 'Binaries', 'Linux', 'UnrealEditor'), version: '5.4.4' });
    } finally { rmSync(h, { recursive: true, force: true }); }
  });
});

// The installers with a simulated download (no network): a stand-in "Godot" and "rustup-init" are shell scripts.
describe.skipIf(process.platform !== 'linux' || process.arch !== 'x64')('engine installers', () => {
  const godotZip = zipOf({ 'Godot_v9.9-stable_linux.x86_64': '#!/bin/sh\necho 9.9.stable.official.test\n' });
  const release = { tag_name: '9.9-stable', assets: [
    { name: 'Godot_v9.9-stable_linux.x86_64.zip', browser_download_url: 'https://example.invalid/Godot_v9.9-stable_linux.x86_64.zip' },
    { name: 'Godot_v9.9-stable_mono_linux_x86_64.zip', browser_download_url: 'https://example.invalid/mono.zip' },
    { name: 'SHA512-SUMS.txt', browser_download_url: 'https://example.invalid/SHA512-SUMS.txt' }] };
  it('installs Godot only when the SHA-512 matches, and runs it', async () => {
    const d = tmp();
    try {
      const sum = createHash('sha512').update(godotZip).digest('hex');
      vi.stubGlobal('fetch', serve({ '/releases/latest': release, 'SHA512-SUMS.txt': Buffer.from(`${sum}  Godot_v9.9-stable_linux.x86_64.zip\n`), 'linux.x86_64.zip': godotZip }));
      const r = await installGodot(() => {}, d);
      expect([r.release, r.version]).toEqual(['9.9-stable', '9.9.stable.official.test']);
      expect(installedGodot(d)).toBe(r.program);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  it('refuses a Godot download whose SHA-512 does not match', async () => {
    const d = tmp();
    try {
      vi.stubGlobal('fetch', serve({ '/releases/latest': release, 'SHA512-SUMS.txt': Buffer.from(`${'0'.repeat(128)}  Godot_v9.9-stable_linux.x86_64.zip\n`), 'linux.x86_64.zip': godotZip }));
      await expect(installGodot(() => {}, d)).rejects.toThrow(/does not match/);
      expect(existsSync(join(d, '9.9-stable'))).toBe(false);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  it('installs Rust only when the SHA-256 matches', async () => {
    const d = tmp();
    try {
      const init = Buffer.from('#!/bin/sh\nmkdir -p "$CARGO_HOME/bin"\nprintf \'#!/bin/sh\\necho cargo 9.9.9-test\\n\' > "$CARGO_HOME/bin/cargo"\nchmod +x "$CARGO_HOME/bin/cargo"\n');
      const env = { ...process.env, CARGO_HOME: join(d, 'cargo'), RUSTUP_HOME: join(d, 'rustup') };
      vi.stubGlobal('fetch', serve({ 'rustup-init.sha256': Buffer.from(`${'1'.repeat(64)}  rustup-init\n`), 'rustup-init': init }));
      await expect(installRust(() => {}, env)).rejects.toThrow(/does not match/);
      expect(existsSync(join(d, 'cargo'))).toBe(false);
      vi.stubGlobal('fetch', serve({ 'rustup-init.sha256': Buffer.from(`${createHash('sha256').update(init).digest('hex')}  rustup-init\n`), 'rustup-init': init }));
      const r = await installRust(() => {}, env);
      expect(r.version).toBe('cargo 9.9.9-test');
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});
