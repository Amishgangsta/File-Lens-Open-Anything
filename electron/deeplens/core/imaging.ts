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
 * Make a forensic image of a whole drive into a case, reading the drive only.
 * Uses GNU ddrescue: first a fast pass that skips bad spots, then a few retries of the bad spots,
 * so a failing drive gives up as much as it can. The map file (which areas could not be read) is kept.
 * Reading a drive needs administrator rights: runs ddrescue through `sudo -n` (fails clearly if not allowed).
 */
import { statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { userInfo } from 'node:os';
import { runTool, which } from './tools';
import { appendCustody } from './custody';
import { openCase, addImageFile } from './case';

export type DriveInfo = { device: string; model: string; serial: string; size: number; transport: string; mounted: string[] };

export async function driveInfo(device: string): Promise<DriveInfo> {
  const st = statSync(device);
  if (!st.isBlockDevice()) throw new Error(`${device} is not a drive (block device)`);
  const l = await runTool('lsblk', ['-J', '-b', '-o', 'NAME,PATH,MODEL,SERIAL,SIZE,TRAN,MOUNTPOINTS', device]);
  const j = JSON.parse(l.stdout).blockdevices[0];
  const mounted: string[] = [];
  const walk = (d: { mountpoints?: (string | null)[]; children?: unknown[]; path: string }) => {
    for (const m of d.mountpoints ?? []) if (m) mounted.push(`${d.path} on ${m}`);
    for (const c of (d.children ?? []) as typeof d[]) walk(c);
  };
  walk(j);
  return { device, model: (j.model ?? '').trim(), serial: (j.serial ?? '').trim(), size: Number(j.size), transport: j.tran ?? '', mounted };
}

export async function systemDisk(): Promise<string> {
  const src = (await runTool('findmnt', ['-no', 'SOURCE', '/'])).stdout.trim().replace(/\[.*$/, '');
  const pk = (await runTool('lsblk', ['-no', 'PKNAME', src])).stdout.trim().split('\n')[0];
  return pk ? `/dev/${pk}` : src;
}

export type ImageResult = { image: string; info: DriveInfo; rescuedBytes: number; badBytes: number; complete: boolean; mapFile: string };

export async function imageDrive(dir: string, device: string, opts: { name?: string; allowMounted?: boolean; retries?: number; sparse?: boolean; onProgress?: (line: string) => void } = {}) {
  openCase(dir);
  if (!which('ddrescue')) throw new Error('ddrescue not installed (sudo apt install gddrescue)');
  const info = await driveInfo(device);
  if (device === (await systemDisk())) throw new Error(`${device} holds the running system; refusing to image it`);
  if (info.mounted.length && !opts.allowMounted) throw new Error(`${device} has mounted parts (${info.mounted.join('; ')}). Unmount them first so nothing changes while imaging, or pass --allow-mounted`);
  const name = (opts.name ?? `${basename(device)}-${(info.model || 'drive').replace(/[^\w.-]+/g, '_')}${info.serial ? '-' + info.serial.replace(/[^\w.-]+/g, '_') : ''}`) + '.img';
  const stage = join(dir, 'imaging');
  mkdirSync(stage, { recursive: true });
  const img = join(stage, name), map = join(stage, name.replace(/\.img$/, '.map'));
  const free = Number((await runTool('df', ['-B1', '--output=avail', stage])).stdout.trim().split('\n').pop());
  if (free < info.size && !opts.sparse) throw new Error(`not enough space for the image: drive ${info.size} bytes, free ${free} bytes in ${stage}. If much of the drive is empty, try --sparse (empty areas take no space)`);
  appendCustody(join(dir, 'custody.jsonl'), 'imaging-start', { device, model: info.model, serial: info.serial, size: info.size, transport: info.transport, mounted: info.mounted, tool: 'GNU ddrescue', image: img, sparse: !!opts.sparse, freeSpace: free });
  const sudo = process.getuid?.() === 0 ? [] : ['sudo', '-n'];
  const run = async (args: string[]) => {
    const [cmd, ...rest] = [...sudo, 'ddrescue', ...args];
    const r = await runTool(cmd, rest, { timeoutMs: 7 * 24 * 3600 * 1000 });
    if (r.code !== 0 && /password is required|not allowed/i.test(r.stderr)) throw new Error('reading a drive needs administrator rights: run `sudo -v` in a terminal first, or run Deep Lens with sudo');
    if (r.code !== 0) throw new Error(`ddrescue failed (exit ${r.code}): ${r.stderr.trim().slice(-300)}`);
  };
  const sp = opts.sparse ? ['--sparse'] : [];
  // pass 1 in 4 GiB pieces, checking free space before each, so a growing image can never fill the disk
  const reserve = Math.max(5 * 1024 ** 3, free * 0.02), chunk = 4 * 1024 ** 3;
  const freeNow = async () => Number((await runTool('df', ['-B1', '--output=avail', stage])).stdout.trim().split('\n').pop());
  for (let pos = 0; pos < info.size; pos += chunk) {
    const f = await freeNow();
    if (f - Math.min(chunk, info.size - pos) < reserve) {
      appendCustody(join(dir, 'custody.jsonl'), 'imaging-stopped', { device, image: img, reason: 'free space would drop below the reserve', freeBytes: f, reserveBytes: reserve, copiedUpTo: pos });
      throw new Error(`stopped at ${(pos / 1024 ** 3).toFixed(1)} GiB of ${(info.size / 1024 ** 3).toFixed(1)} GiB: only ${(f / 1024 ** 3).toFixed(1)} GiB free left in ${stage}. Image to a bigger drive (put the case there), or free space; the unfinished image and map are kept so it can continue`);
    }
    await run([...sp, '-n', '-i', String(pos), '-s', String(Math.min(chunk, info.size - pos)), device, img, map]);
    opts.onProgress?.(`${Math.min(100, ((pos + chunk) / info.size) * 100).toFixed(0)}%`);
  }                                      // pass 1: copy everything readable, skip bad spots
  opts.onProgress?.('retrying unreadable spots (if any)');
  await run([...sp, `-r${opts.retries ?? 3}`, device, img, map]);                  // pass 2: retry the bad spots
  if (sudo.length) await runTool('sudo', ['-n', 'chown', `${userInfo().uid}:${userInfo().gid}`, img, map]);
  const t = (await runTool('ddrescuelog', ['-t', map])).stdout;
  const num = (label: string) => { const m = new RegExp(`${label}:\\s*([\\d.]+)\\s*(\\w*)B`, 'i').exec(t); if (!m) return 0; const f: Record<string, number> = { '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12 }; return Number(m[1]) * (f[m[2]] ?? 1); };
  const bad = num('bad-sector') + num('non-tried') + num('non-trimmed') + num('non-scraped');
  const result = { complete: bad === 0, badBytesApprox: bad, ddrescuelog: t.trim() };
  writeFileSync(map + '.summary.txt', t);
  appendCustody(join(dir, 'custody.jsonl'), 'imaging-done', { device, image: img, map, ...result });
  opts.onProgress?.('fingerprinting the image and running the first checks');
  const added = await addImageFile(dir, img, { device, model: info.model, serial: info.serial, driveSize: info.size, transport: info.transport, mapFile: map, complete: bad === 0, unreadableBytesApprox: bad });
  return { ...added, info, complete: bad === 0, badBytes: bad, map, summary: t.trim() };
}
