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
/**
 * Installs the two engines that are free and need no account: Godot 4 (the official build from Godot's GitHub
 * releases) and Rust (rustup, from static.rust-lang.org). Every download is checked against the checksum its
 * publisher gives before anything is unpacked or run. Unity and Unreal need an account and their own installers,
 * so File Lens only points to them.
 */
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readZip, readZipEntry } from './deeplens/plugins/zip-entries';

/** Where File Lens keeps engines it installed itself. */
export const enginesDir = () => join(homedir(), '.local', 'share', 'filelens', 'engines');

type Progress = (text: string) => void;
const UA = { 'User-Agent': 'FileLens-engine-installer' };

async function download(url: string, onProgress: Progress, label: string): Promise<Buffer> {
  const r = await fetch(url, { headers: UA, redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}): ${url}`);
  const total = Number(r.headers.get('content-length') ?? 0);
  const parts: Uint8Array[] = []; let got = 0, shown = 0;
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    parts.push(chunk); got += chunk.length;
    if (got - shown > 4 << 20) { shown = got; onProgress(`Downloading ${label}: ${(got / 1048576).toFixed(0)}${total ? ` of ${(total / 1048576).toFixed(0)}` : ''} MB`); }
  }
  return Buffer.concat(parts);
}

const godotAsset = (platform = process.platform, arch = process.arch): string => {
  if (platform === 'linux') return arch === 'arm64' ? 'linux.arm64.zip' : 'linux.x86_64.zip';
  if (platform === 'win32') return arch === 'arm64' ? 'windows_arm64.exe.zip' : 'win64.exe.zip';
  if (platform === 'darwin') return 'macos.universal.zip';
  throw new Error(`No Godot build for ${platform}.`);
};

/** Godot 4, newest stable release. Returns the program's path and the version it reports. */
export async function installGodot(onProgress: Progress = () => {}, into = join(enginesDir(), 'godot')): Promise<{ program: string; version: string; release: string; sha512: string }> {
  onProgress('Asking GitHub for the newest Godot release…');
  const rel = await (await fetch('https://api.github.com/repos/godotengine/godot/releases/latest', { headers: { ...UA, Accept: 'application/vnd.github+json' } })).json() as { tag_name: string; assets: { name: string; browser_download_url: string }[] };
  if (!rel?.tag_name || !Array.isArray(rel.assets)) throw new Error('GitHub did not return Godot\'s releases.');
  const want = rel.assets.find((a) => a.name.endsWith(`_${godotAsset()}`) && !/mono/i.test(a.name));
  const sums = rel.assets.find((a) => a.name === 'SHA512-SUMS.txt');
  if (!want || !sums) throw new Error(`Release ${rel.tag_name} has no ${godotAsset()} build or no SHA512-SUMS.txt.`);
  const sumText = (await download(sums.browser_download_url, onProgress, 'checksums')).toString('utf8');
  const expected = sumText.split('\n').map((l) => l.trim().split(/\s+/)).find(([, n]) => n === want.name)?.[0];
  if (!expected || !/^[0-9a-f]{128}$/i.test(expected)) throw new Error(`SHA512-SUMS.txt lists no checksum for ${want.name}.`);
  const zip = await download(want.browser_download_url, onProgress, want.name);
  const sha512 = createHash('sha512').update(zip).digest('hex');
  if (sha512 !== expected.toLowerCase()) throw new Error(`${want.name} does not match the SHA-512 Godot published. Nothing was installed.`);
  onProgress('Checksum matches. Unpacking…');
  const tmp = join(tmpdir(), `filelens-godot-${process.pid}.zip`);
  writeFileSync(tmp, zip);
  const dest = resolve(into, rel.tag_name);
  try {
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dest, { recursive: true });
    for (const e of readZip(tmp).entries) {
      if (e.name.endsWith('/')) continue;
      const out = resolve(dest, e.name);
      if (!out.startsWith(dest + sep)) throw new Error('The download holds a path outside its folder.');
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, readZipEntry(tmp, e, 1 << 30));
      if (process.platform !== 'win32' && (/\.(x86_64|arm64)$/.test(e.name) || /\/MacOS\//.test(e.name))) chmodSync(out, 0o755);
    }
  } finally { rmSync(tmp, { force: true }); }
  const program = godotIn(dest);
  if (!program) throw new Error('Unpacked, but no Godot program was found in it.');
  const v = spawnSync(program, ['--headless', '--version'], { encoding: 'utf8', timeout: 60000 });
  if (v.status !== 0) throw new Error(`Godot was unpacked to ${dest} but did not start: ${(v.stderr || v.stdout || '').trim().slice(0, 200)}`);
  return { program, version: v.stdout.trim().split('\n').pop()!, release: rel.tag_name, sha512 };
}

/** The Godot program inside a folder File Lens unpacked. */
export function godotIn(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (/^Godot_v.*(\.x86_64|\.arm64|\.exe)$/.test(n) && !/console/i.test(n)) return p;
    if (n.endsWith('.app')) { const m = join(p, 'Contents', 'MacOS', 'Godot'); if (existsSync(m)) return m; }
  }
  return undefined;
}

/** The newest Godot File Lens installed itself, if any. */
export function installedGodot(into = join(enginesDir(), 'godot')): string | undefined {
  if (!existsSync(into)) return undefined;
  for (const v of readdirSync(into).sort().reverse()) { const p = godotIn(join(into, v)); if (p) return p; }
  return undefined;
}

const rustTriple = (platform = process.platform, arch = process.arch): string => {
  const a = arch === 'arm64' ? 'aarch64' : 'x86_64';
  if (platform === 'linux') return `${a}-unknown-linux-gnu`;
  if (platform === 'win32') return `${a}-pc-windows-msvc`;
  if (platform === 'darwin') return `${a}-apple-darwin`;
  throw new Error(`No Rust installer for ${platform}.`);
};

/**
 * Rust with rustup (stable, minimal profile) into ~/.cargo and ~/.rustup. It does not change shell start-up files;
 * File Lens finds cargo in ~/.cargo/bin by itself. env can point CARGO_HOME / RUSTUP_HOME elsewhere.
 */
export async function installRust(onProgress: Progress = () => {}, env: NodeJS.ProcessEnv = process.env): Promise<{ cargo: string; version: string; sha256: string }> {
  const exe = process.platform === 'win32' ? 'rustup-init.exe' : 'rustup-init';
  const base = `https://static.rust-lang.org/rustup/dist/${rustTriple()}/${exe}`;
  const expected = (await download(`${base}.sha256`, onProgress, 'checksum')).toString('utf8').trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{64}$/i.test(expected)) throw new Error('rust-lang.org gave no valid checksum for rustup-init.');
  const bin = await download(base, onProgress, 'rustup-init');
  const sha256 = createHash('sha256').update(bin).digest('hex');
  if (sha256 !== expected.toLowerCase()) throw new Error('rustup-init does not match the SHA-256 rust-lang.org published. Nothing was installed.');
  onProgress('Checksum matches. Installing Rust (stable, minimal)… this takes a few minutes.');
  const dir = join(tmpdir(), `filelens-rustup-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const init = join(dir, exe);
  writeFileSync(init, bin, { mode: 0o755 });
  try {
    const r = spawnSync(init, ['-y', '--no-modify-path', '--profile', 'minimal', '--default-toolchain', 'stable'], { encoding: 'utf8', timeout: 30 * 60000, env });
    if (r.status !== 0) throw new Error(`rustup-init failed: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' ')}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const cargo = join(env.CARGO_HOME ?? join(homedir(), '.cargo'), 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
  const v = spawnSync(cargo, ['--version'], { encoding: 'utf8', timeout: 60000, env });
  if (v.status !== 0) throw new Error(`Rust was installed but cargo does not run: ${(v.stderr || '').trim().slice(0, 200)}`);
  return { cargo, version: v.stdout.trim(), sha256 };
}

/** Where to get the engines that need an account. */
export const ENGINE_PAGES = {
  unity: 'https://unity.com/download',
  unreal: process.platform === 'linux' ? 'https://www.unrealengine.com/linux' : 'https://www.unrealengine.com/download',
};
