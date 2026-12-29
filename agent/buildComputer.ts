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
 * Build computers: throwaway Linux desktops in Docker (on this machine or another over SSH, e.g. R with its storage
 * on the Data drive) where an app is installed from Ubuntu, an apt repository or a .deb, driven by screenshots,
 * clicks and typing, and captured: checkpoints of the home folder, drafts of task checks from what changed between
 * seed and end, export as a self-contained bundle (Dockerfile, seed, tasks, checker, reset/get), witnessed checks
 * on a fresh computer, and measuring how hard a task is for a model (Claude Code as the solver).
 */
import { askAi } from './ai/harness';
import { aiChoice, extraSlot } from './settingsStore';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Inflate } from 'pako';
import { MB, room, type Room } from '../src/core/inflate';
import { named } from '../src/core/zip';

// ── Where Docker runs ──────────────────────────────────────────────────────────

export interface BuildHost { ssh?: string; key?: string; dockerHost?: string }
const cfgDir = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'filelens');
export const stateRoot = () => process.env.FILELENS_BUILD_STATE || join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'filelens', 'build-computers');
export function buildHost(): BuildHost {
  const f = join(cfgDir(), 'build-computer.json'); const fromFile = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as BuildHost : {};
  return { ssh: process.env.FILELENS_BUILD_SSH ?? fromFile.ssh, key: (process.env.FILELENS_BUILD_SSH_KEY ?? fromFile.key)?.replace(/^~(?=\/)/, homedir()), dockerHost: process.env.FILELENS_BUILD_DOCKER_HOST ?? fromFile.dockerHost };
}
const shq = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

interface Ran { code: number; out: Buffer; err: string }
function run(cmd: string, args: string[], o: { input?: Buffer | string; timeoutMs?: number; env?: NodeJS.ProcessEnv; cwd?: string } = {}): Promise<Ran> {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { env: o.env ?? process.env, cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'] }); const out: Buffer[] = []; let err = '';
    const t = setTimeout(() => c.kill('SIGKILL'), o.timeoutMs ?? 120_000);
    c.stdout.on('data', (d: Buffer) => out.push(d)); c.stderr.on('data', (d: Buffer) => { err += d.toString(); if (err.length > 200_000) err = err.slice(-100_000); });
    c.on('error', (e) => { clearTimeout(t); resolve({ code: 127, out: Buffer.alloc(0), err: String(e) }); });
    c.on('close', (code, sig) => { clearTimeout(t); resolve({ code: code ?? (sig ? 137 : 1), out: Buffer.concat(out), err }); });
    c.stdin.on('error', () => {}); c.stdin.end(o.input ?? '');
  });
}
export function docker(args: string[], o: { input?: Buffer | string; timeoutMs?: number } = {}): Promise<Ran> {
  const h = buildHost();
  if (h.ssh) return run('ssh', [...(h.key ? ['-i', h.key, '-o', 'IdentitiesOnly=yes'] : []), '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', h.ssh, ['env', ...(h.dockerHost ? [`DOCKER_HOST=${h.dockerHost}`] : []), 'docker', ...args].map(shq).join(' ')], o);
  return run('docker', args, { ...o, env: { ...process.env, ...(h.dockerHost ? { DOCKER_HOST: h.dockerHost } : {}) } });
}
async function must(args: string[], o: { input?: Buffer | string; timeoutMs?: number } = {}, what = 'docker'): Promise<Buffer> {
  const r = await docker(args, o); if (r.code !== 0) throw new Error(`${what} failed (${r.code}): ${r.err.trim().split('\n').slice(-6).join(' | ') || 'no message'}`); return r.out;
}

// ── The base image ─────────────────────────────────────────────────────────────

const here = dirname(fileURLToPath(import.meta.url));
function helperFile(name: string): string {
  for (const d of [join(here, 'buildpc'), join(here, '..', 'agent', 'buildpc')]) if (existsSync(join(d, name))) return readFileSync(join(d, name), 'utf8');
  throw new Error(`The build computer helper ${name} is missing from this File Lens.`);
}
const BASE_PACKAGES = 'xvfb openbox xdotool imagemagick wmctrl x11-utils dbus-x11 fonts-dejavu-core python3 sqlite3 ca-certificates curl gnupg tar procps';
export function baseDockerfile(): string {
  const b64 = (s: string) => Buffer.from(s).toString('base64');
  return `FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends ${BASE_PACKAGES} && rm -rf /var/lib/apt/lists/* \\
 && (userdel -r ubuntu 2>/dev/null || true) && useradd -m -u 1000 -s /bin/bash user && mkdir -p /var/lib/fl/cp /usr/local/lib/fl
RUN echo ${b64(helperFile('fl.sh'))} | base64 -d > /usr/local/bin/fl && chmod 755 /usr/local/bin/fl \\
 && echo ${b64(helperFile('verify.py'))} | base64 -d > /usr/local/lib/fl/verify.py
CMD ["/usr/local/bin/fl", "session-main"]
`;
}
async function baseImage(progress: (s: string) => void): Promise<string> {
  const df = baseDockerfile(); const tag = `filelens-buildpc:${createHash('sha256').update(df).digest('hex').slice(0, 12)}`;
  if ((await docker(['image', 'inspect', tag], { timeoutMs: 30_000 })).code === 0) return tag;
  progress('Building the base desktop image (first time only, a few minutes)…');
  await must(['build', '--network', 'host', '-t', tag, '-'], { input: df, timeoutMs: 1_800_000 }, 'Building the base image');
  return tag;
}

// ── State ──────────────────────────────────────────────────────────────────────

export interface Check { kind: 'exists' | 'absent' | 'contains' | 'not_contains' | 'equals_text' | 'sha256' | 'json' | 'ini' | 'sqlite' | 'screen_judge'; file?: string; path?: string; text?: string; equals?: unknown; query?: string; question?: string; guard?: boolean }
export interface Task { name: string; prompt: string; end?: string; checks: Check[] }
interface Source { packages?: string[]; deb_url?: string; apt_repository?: { line: string; key_url?: string }; command?: string; arguments?: string[]; electron?: boolean; bundle?: string }
interface Computer {
  id: string; container: string; created: string; source: Source; image: string;
  capture: null | { started: string; arguments: string[]; statePaths: string[]; stopped?: string; checkpoints: { name: string; at: string; files: number }[] };
  consents: { kind: string; subject: string; words: string; url?: string; at: string }[]; secretsUsed: string[];
  frame: null | { id: string; width: number; height: number; path: string }; frames: number; log: { at: string; action: string; detail?: string }[];
  witness: null | { directory: string; task: string; stages: { stage: string; at: string; results: unknown; frame?: string }[] };
  fromBundle?: string;
}
const statePath = (id: string) => join(stateRoot(), id, 'computer.json');
function load(id: string): Computer { if (!/^[0-9a-f-]{36}$/i.test(id) || !existsSync(statePath(id))) throw new Error(`No build computer ${id} (list them with build-computers).`); return JSON.parse(readFileSync(statePath(id), 'utf8')) as Computer; }
function save(c: Computer) { mkdirSync(dirname(statePath(c.id)), { recursive: true }); writeFileSync(statePath(c.id), JSON.stringify(c, null, 2)); }
const locks = new Map<string, Promise<unknown>>();
function serial<T>(id: string, f: () => Promise<T>): Promise<T> { const prev = locks.get(id) ?? Promise.resolve(); const next = prev.catch(() => {}).then(f); locks.set(id, next); return next; }
const exec = (c: Computer, args: string[], o: { input?: Buffer | string; timeoutMs?: number; user?: boolean } = {}) => docker(['exec', ...(o.input !== undefined ? ['-i'] : []), ...(o.user ? ['-u', 'user', '-e', 'DISPLAY=:1', '-e', 'HOME=/home/user'] : []), c.container, ...args], o);
async function fl(c: Computer, args: string[], o: { input?: Buffer | string; timeoutMs?: number } = {}): Promise<Buffer> { const r = await exec(c, ['fl', ...args], o); if (r.code !== 0) throw new Error(`fl ${args[0]} failed (${r.code}): ${r.err.trim().slice(-400)}`); return r.out; }

export function listComputers() {
  if (!existsSync(stateRoot())) return [];
  return readdirSync(stateRoot()).filter((d) => existsSync(statePath(d))).map((d) => { const c = load(d); return { computer_id: c.id, created: c.created, app: c.source.command ?? c.fromBundle ?? null, capture: c.capture ? (c.capture.stopped ? 'stopped' : 'running') : 'none', checkpoints: c.capture?.checkpoints.map((k) => k.name) ?? [] }; });
}

// ── Screenshots ────────────────────────────────────────────────────────────────

async function screenshot(c: Computer, o: { format?: 'png' | 'jpeg'; quality?: number; region?: number[] } = {}) {
  const png = await fl(c, ['shot', 'png'], { timeoutMs: 30_000 });
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20); const id = createHash('sha256').update(png).digest('hex').slice(0, 12);
  const dir = join(stateRoot(), c.id, 'frames'); mkdirSync(dir, { recursive: true }); c.frames++;
  const full = join(dir, `${String(c.frames).padStart(4, '0')}-${id}.png`); writeFileSync(full, png); c.frame = { id, width: w, height: h, path: full };
  return { frame: c.frame, image: await shape(full, o) };
}
/** A crop (region of the latest frame) and/or JPEG copy made on this machine with ImageMagick or ffmpeg; otherwise the PNG. */
async function shape(path: string, o: { format?: 'png' | 'jpeg'; quality?: number; region?: number[] }): Promise<{ path: string; mimeType: string }> {
  if (!o.region && o.format !== 'jpeg') return { path, mimeType: 'image/png' };
  const out = path.replace(/\.png$/, `${o.region ? `-r${o.region.join('_')}` : ''}.${o.format === 'jpeg' ? 'jpg' : 'png'}`);
  const im = spawnSync('sh', ['-c', 'command -v magick || command -v convert'], { encoding: 'utf8' }).stdout.trim();
  const args = [path, ...(o.region ? ['-crop', `${o.region[2]}x${o.region[3]}+${o.region[0]}+${o.region[1]}`, '+repage'] : []), ...(o.format === 'jpeg' ? ['-quality', String(o.quality ?? 80)] : []), out];
  if (im && spawnSync(im, args).status === 0) return { path: out, mimeType: o.format === 'jpeg' ? 'image/jpeg' : 'image/png' };
  return { path, mimeType: 'image/png' };
}

// ── Start and close ────────────────────────────────────────────────────────────

export async function startBuildComputer(source: Source, o: { screenshot?: { format?: 'png' | 'jpeg'; quality?: number; region?: number[] } } = {}, progress: (s: string) => void = () => {}) {
  const id = randomUUID(); const container = `fl-buildpc-${id.slice(0, 8)}`; let image: string; let smoke: unknown = null;
  const c: Computer = { id, container, created: new Date().toISOString(), source, image: '', capture: null, consents: [], secretsUsed: [], frame: null, frames: 0, log: [], witness: null };
  if (source.bundle) {
    if (!existsSync(join(source.bundle, 'Dockerfile')) || !existsSync(join(source.bundle, 'eval.json'))) throw new Error('That folder is not an exported build bundle (no Dockerfile and eval.json).');
    progress('Building the bundle image…'); const tar = spawnSync('tar', ['-C', source.bundle, '-cf', '-', '.'], { maxBuffer: 2 * 1024 ** 3 }); if (tar.status !== 0) throw new Error('Could not pack the bundle folder.');
    image = `filelens-bundle:${createHash('sha256').update(tar.stdout).digest('hex').slice(0, 12)}`;
    if ((await docker(['image', 'inspect', image], { timeoutMs: 30_000 })).code !== 0) await must(['build', '--network', 'host', '-t', image, '-'], { input: tar.stdout, timeoutMs: 1_800_000 }, 'Building the bundle');
    c.fromBundle = source.bundle; c.source = { ...source, ...JSON.parse(readFileSync(join(source.bundle, 'app.json'), 'utf8')) };
  } else image = await baseImage(progress);
  c.image = image; save(c);
  const withheldEnv = source.bundle && existsSync(join(source.bundle, 'withheld.json')) ? (JSON.parse(readFileSync(join(source.bundle, 'withheld.json'), 'utf8')) as { env: string }[]).filter((w) => process.env[w.env]).flatMap((w) => ['-e', w.env]) : [];
  try {
    await must(['run', '-d', '--name', container, '--label', `filelens.computer=${id}`, '--network', 'host', '--shm-size', '512m', '--memory', '4g', '--pids-limit', '2048', ...withheldEnv, image], { timeoutMs: 120_000 }, 'Starting the computer');
    for (let i = 0; i < 40; i++) { if ((await exec(c, ['test', '-e', '/tmp/.X11-unix/X1'])).code === 0) break; await new Promise((r) => setTimeout(r, 250)); }
    if (!source.bundle) {
      const steps: string[] = [];
      if (source.apt_repository) { if (!/^deb(-src)? (\[[^\]]*\] )?https:\/\/\S+ \S+( \S+)*$/.test(source.apt_repository.line)) throw new Error('The apt repository line must look like "deb [signed-by=/etc/apt/keyrings/x.gpg] https://… suite component".');
        if (source.apt_repository.key_url) steps.push(`mkdir -p /etc/apt/keyrings && curl -fsSL ${shq(source.apt_repository.key_url)} | gpg --dearmor > /etc/apt/keyrings/filelens-extra.gpg`);
        steps.push(`echo ${shq(source.apt_repository.line)} > /etc/apt/sources.list.d/filelens-extra.list`); }
      steps.push('apt-get update -q');
      const pk = (source.packages ?? []).filter((p) => { if (!/^[a-z0-9][a-z0-9+.-]*(=[\w.:~+-]+)?$/.test(p)) throw new Error(`Not a package name: ${p}`); return true; });
      if (source.deb_url) { if (!/^https:\/\//.test(source.deb_url)) throw new Error('The .deb address must start with https://'); steps.push(`curl -fsSL -o /tmp/app.deb ${shq(source.deb_url)}`); }
      if (pk.length || source.deb_url) steps.push(`apt-get install -y -q --no-install-recommends ${pk.map(shq).join(' ')}${source.deb_url ? ' /tmp/app.deb' : ''}`);
      if (pk.length || source.deb_url || source.apt_repository) { progress(`Installing ${[...pk, ...(source.deb_url ? ['the .deb'] : [])].join(', ')}…`); await must(['exec', container, 'sh', '-c', steps.join(' && ')], { timeoutMs: 1_800_000 }, 'Installing the app'); }
      if (source.command) { const app = { command: source.command, arguments: [...(source.arguments ?? []), ...(source.electron && !(source.arguments ?? []).includes('--no-sandbox') ? ['--no-sandbox'] : [])], electron: !!source.electron };
        c.source = { ...source, arguments: app.arguments };
        const menu = `[Desktop Entry]\nType=Application\nName=${source.command}\nExec=${[app.command, ...app.arguments].map(shq).join(' ')}\nCategories=Other;\n`;
        await must(['exec', '-i', container, 'sh', '-c', 'mkdir -p /usr/share/applications && cat > /usr/share/applications/filelens-app.desktop'], { input: menu }); }
    } else {
      // A bundle's smoke task: the app must come up and show a window, unchanged from the export.
      for (let i = 0; i < 30; i++) { const t = (await fl(c, ['titles'])).toString().trim(); if (t) { smoke = { passed: true, windows: t.split('\n') }; break; } await new Promise((r) => setTimeout(r, 1000)); }
      smoke ??= { passed: false, appState: (await fl(c, ['app-state'])).toString().trim(), log: (await exec(c, ['tail', '-c', '1500', '/tmp/app.log'])).out.toString() };
    }
    const s = await screenshot(c, o.screenshot ?? {}); c.log.push({ at: new Date().toISOString(), action: 'start' }); save(c);
    return { computer_id: id, container, image, source: c.source, smoke, frame: s.frame, images: [s.image], notes: [`Docker ${buildHost().ssh ? `on ${buildHost().ssh}` : 'on this computer'}; the computer stays until close_build_computer.`, ...(source.bundle ? [] : ['The app is not started yet: use start_build_capture (or Applications > Other in the desktop menu when not capturing).'])] };
  } catch (e) {
    const r = await docker(['rm', '-f', container], { timeoutMs: 60_000 }); if (r.code === 0) rmSync(join(stateRoot(), id), { recursive: true, force: true });
    throw new Error(`${e instanceof Error ? e.message : String(e)}${r.code === 0 ? '' : ` (teardown not confirmed: close_build_computer ${id})`}`);
  }
}

export function closeBuildComputer(id: string) {
  return serial(id, async () => {
    const c = load(id); await docker(['rm', '-f', c.container], { timeoutMs: 120_000 });
    const left = (await docker(['ps', '-a', '-q', '--filter', `label=filelens.computer=${id}`], { timeoutMs: 30_000 })).out.toString().trim();
    if (left) return { closed: false, remaining: left.split('\n'), notes: ['Teardown not confirmed; try close_build_computer again.'] };
    rmSync(join(stateRoot(), id), { recursive: true, force: true }); return { closed: true, computer_id: id };
  });
}

// ── Acting ─────────────────────────────────────────────────────────────────────

export interface Act { action: 'screenshot' | 'click' | 'drag' | 'scroll' | 'type' | 'type_secret' | 'key' | 'wait' | 'reset'; x?: number; y?: number; space?: 'frame' | 'norm'; norm_scale?: number; frame_id?: string; button?: string; count?: number; path?: number[][]; direction?: 'up' | 'down' | 'left' | 'right'; amount?: number; text?: string; secret?: string; keys?: string[]; modifiers?: string[]; repeat?: number; ms?: number; duration_ms?: number; screenshot?: boolean; format?: 'png' | 'jpeg'; quality?: number; region?: number[] }
const KEYMAP: Record<string, string> = { control: 'ctrl', ctrl: 'ctrl', alt: 'alt', shift: 'shift', meta: 'super', super: 'super', cmd: 'super', enter: 'Return', return: 'Return', escape: 'Escape', esc: 'Escape', backspace: 'BackSpace', tab: 'Tab', delete: 'Delete', space: 'space', ' ': 'space', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next', insert: 'Insert' };
export const xKey = (k: string) => KEYMAP[k.toLowerCase()] ?? (/^f\d{1,2}$/i.test(k) ? k.toUpperCase() : k.length === 1 ? k : k);
export function chord(keys: string[]): string { const parts = keys.length === 1 && keys[0].includes('+') && keys[0].length > 1 ? keys[0].split('+') : keys; return parts.map(xKey).join('+'); }
const secretFile = (h: string) => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'filelens', 'build-secrets', h);

/** xdotool drops line breaks when typing from a file: type each line and press Return between them. */
async function typeText(xu: (args: string[], input?: string) => Promise<Ran>, text: string) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) { if (lines[i]) { const r = await xu(['type', '--delay', '12', '--file', '-'], lines[i]); if (r.code !== 0) throw new Error(`Typing failed: ${r.err.trim()}`); } if (i < lines.length - 1) await xu(['key', 'Return']); }
}
export function actOnBuildComputer(id: string, a: Act) {
  return serial(id, async () => {
    const c = load(id); const xu = (args: string[], input?: string) => exec(c, ['xdotool', ...args], { user: true, input });
    const pt = (x: number, y: number) => {
      if (a.space === 'norm') { if (!c.frame) throw new Error('Take a screenshot first.'); const s = a.norm_scale ?? 1; return [Math.round((x / s) * c.frame.width), Math.round((y / s) * c.frame.height)]; }
      if (!c.frame) throw new Error('Points use the latest frame\'s pixels: take a screenshot first.');
      if (a.frame_id && a.frame_id !== c.frame.id) throw new Error(`Stale frame: ${a.frame_id} is not the latest (${c.frame.id}); take a screenshot and use its points.`);
      if (x < 0 || y < 0 || x >= c.frame.width || y >= c.frame.height) throw new Error(`(${x}, ${y}) is outside the ${c.frame.width}×${c.frame.height} frame.`);
      return [Math.round(x), Math.round(y)];
    };
    const btn = a.button === 'right' ? '3' : a.button === 'middle' ? '2' : '1'; const mods = (a.modifiers ?? []).map(xKey);
    const withMods = async (f: () => Promise<unknown>) => { if (mods.length) await xu(['keydown', ...mods]); try { await f(); } finally { if (mods.length) await xu(['keyup', ...mods]); } };
    let detail: string | undefined; let result: Record<string, unknown> = {};
    switch (a.action) {
      case 'screenshot': { const s = await screenshot(c, { format: a.format, quality: a.quality, region: a.region }); c.log.push({ at: new Date().toISOString(), action: 'screenshot', detail: s.frame.id }); save(c); return { frame: s.frame, images: [s.image] }; }
      case 'click': { const [x, y] = pt(a.x!, a.y!); await withMods(() => xu(['mousemove', '--sync', String(x), String(y), 'click', '--repeat', String(a.count ?? 1), '--delay', '80', btn])); detail = `${a.button ?? 'left'} ${x},${y}${(a.count ?? 1) > 1 ? ` ×${a.count}` : ''}`; break; }
      case 'drag': { const p = a.path ?? []; if (p.length < 2 || p.length > 50) throw new Error('A drag path has 2 to 50 points.'); const q = p.map(([x, y]) => pt(x, y));
        await withMods(async () => { await xu(['mousemove', '--sync', String(q[0][0]), String(q[0][1]), 'mousedown', btn]); for (const [x, y] of q.slice(1)) await xu(['mousemove', '--sync', String(x), String(y), 'sleep', '0.05']); await xu(['mouseup', btn]); }); detail = `${q.length} points`; break; }
      case 'scroll': { if (a.x !== undefined) { const [x, y] = pt(a.x, a.y!); await xu(['mousemove', '--sync', String(x), String(y)]); } const b = { up: '4', down: '5', left: '6', right: '7' }[a.direction ?? 'down']; await withMods(() => xu(['click', '--repeat', String(a.amount ?? 3), '--delay', '40', b])); detail = `${a.direction ?? 'down'} ${a.amount ?? 3}`; break; }
      case 'type': { if (!a.text) throw new Error('Give text to type.'); await typeText(xu, a.text); detail = `${a.text.length} character(s)`; break; }
      case 'type_secret': { const h = a.secret ?? ''; if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(h)) throw new Error('A secret handle is lower-case letters, digits, . _ -'); const f = secretFile(h); if (!existsSync(f)) throw new Error(`No secret file ${f}: create it yourself (only its handle is recorded).`);
        const value = readFileSync(f, 'utf8').replace(/\r?\n$/, ''), why = unsearchable(value);
        if (!c.secretsUsed.includes(h)) { c.secretsUsed.push(h); save(c); } // noted before the typing: one that fails half way has typed a part of it
        await typeText(xu, value); c.log.push({ at: new Date().toISOString(), action: 'type_secret', detail: h }); save(c); return { typed: 'secret', handle: h, notes: ['No screenshot is taken after a secret; later screenshots can show an unmasked field.', ...(why ? [`This secret cannot be searched for (${why}), so the export of this computer will be refused. Use one of 4 characters or more, on a new computer.`] : [])] }; }
      case 'key': { const k = chord(a.keys ?? []); if (!k) throw new Error('Give keys, e.g. ["ctrl+s"] or ["Control", "s"].'); await xu(['key', '--repeat', String(a.repeat ?? 1), '--delay', '60', k]); detail = k; break; }
      case 'wait': await new Promise((r) => setTimeout(r, Math.min(a.ms ?? a.duration_ms ?? 1000, 60_000))); detail = `${a.ms ?? a.duration_ms ?? 1000} ms`; break;
      case 'reset': { const seed = c.capture?.checkpoints.some((k) => k.name === 'seed') || c.fromBundle; if (!seed) throw new Error('Nothing to reset to: no seed checkpoint (and not a bundle).'); await fl(c, ['restore', 'seed'], { timeoutMs: 120_000 }); await new Promise((r) => setTimeout(r, 2500)); detail = 'seed restored, app relaunched'; result = { reset: true }; break; }
      default: throw new Error(`Unknown action ${String(a.action)}`);
    }
    c.log.push({ at: new Date().toISOString(), action: a.action, detail });
    if (a.screenshot === false) { save(c); return { done: a.action, detail, ...result }; }
    await new Promise((r) => setTimeout(r, a.action === 'wait' ? 0 : 400));
    try { const s = await screenshot(c, { format: a.format, quality: a.quality }); save(c); return { done: a.action, detail, ...result, frame: s.frame, images: [s.image] }; }
    catch (e) { save(c); return { done: a.action, detail, ...result, screenshot_error: e instanceof Error ? e.message : String(e) }; }
  });
}

// ── Capture ────────────────────────────────────────────────────────────────────

export function startBuildCapture(id: string, o: { arguments?: string[]; state_paths?: string[] } = {}) {
  return serial(id, async () => {
    const c = load(id); if (!c.source.command) throw new Error('This computer was started without a command to run (source.command).'); if (c.capture && !c.capture.stopped) throw new Error('A capture is already running.');
    if (c.fromBundle) throw new Error('Captures run on request-built computers, not on a bundle (that one is for checking).');
    for (const p of o.state_paths ?? []) if (isAbsolute(p) && !p.startsWith('/home/user/') || p.includes('..')) throw new Error(`state_paths are inside the home folder: ${p}`);
    const args = [...(c.source.arguments ?? []), ...(o.arguments ?? [])];
    await fl(c, ['launch', c.source.command, ...args]);
    let windows: string[] = []; for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); const st = (await fl(c, ['app-state'])).toString().trim(); if (st.startsWith('exited')) {
      const log = (await exec(c, ['tail', '-c', '3000', '/tmp/app.log'])).out.toString(); throw new Error(`The app exited early (${st}). Last output:\n${log}`); }
      windows = (await fl(c, ['titles'])).toString().trim().split('\n').filter(Boolean); if (windows.length) break; }
    const sources = await packageSources(c);
    c.capture = { started: new Date().toISOString(), arguments: args, statePaths: (o.state_paths ?? []).map((p) => p.replace(/^\/home\/user\//, '').replace(/^~\//, '')), checkpoints: [] };
    await new Promise((r) => setTimeout(r, 800)); const s = await screenshot(c); c.log.push({ at: new Date().toISOString(), action: 'start_capture', detail: args.join(' ') }); save(c);
    return { capturing: true, windows, packages: sources, frame: s.frame, images: [s.image], next: 'Save the seed through the app, mark_build_checkpoint seed, make and save the change, mark end, then stop_build_capture.' };
  });
}

async function packageSources(c: Computer) {
  const pk = [...(c.source.packages ?? []).map((p) => p.split('=')[0])]; if (!pk.length && !c.source.deb_url) return [];
  const r = await exec(c, ['sh', '-c', `for p in ${pk.map(shq).join(' ')}; do v=$(dpkg-query -W -f='\${Version}' "$p" 2>/dev/null); o=$(apt-cache policy "$p" 2>/dev/null | awk '/\\*\\*\\*/{getline; print $2" "$3; exit}'); echo "$p|$v|$o"; done`]);
  const rows = r.out.toString().trim().split('\n').filter(Boolean).map((l) => { const [name, version, origin] = l.split('|'); return { name, version: version || null, source: origin || null }; });
  if (c.source.deb_url) rows.push({ name: '(.deb)', version: null, source: c.source.deb_url });
  return rows;
}

const NOISE = /^(\.cache\/|\.local\/share\/recently-used\.xbel|\.config\/pulse\/|\.local\/state\/|\.dbus\/|\.config\/dconf\/|\.xsession-errors|\.local\/share\/gvfs-metadata\/|\.config\/ibus\/|\.ICEauthority|\.Xauthority)/;
async function manifest(c: Computer, name: string | 'live'): Promise<Map<string, string>> {
  const out = (name === 'live' ? await fl(c, ['live-sha']) : await fl(c, ['sha', name])).toString();
  return new Map(out.split('\n').filter(Boolean).map((l) => [l.slice(66).replace(/^\.\//, ''), l.slice(0, 64)]));
}
function changes(a: Map<string, string>, b: Map<string, string>) {
  const out: { file: string; change: 'added' | 'removed' | 'changed' }[] = [];
  for (const [f, h] of b) if (!a.has(f)) out.push({ file: f, change: 'added' }); else if (a.get(f) !== h) out.push({ file: f, change: 'changed' });
  for (const f of a.keys()) if (!b.has(f)) out.push({ file: f, change: 'removed' });
  return out;
}
function rank(files: { file: string; change: string }[], titles: string[], statePaths: string[]) {
  const score = (f: string) => { const base = f.split('/').pop()!; if (titles.some((t) => t.includes(base))) return 0; if (statePaths.some((p) => f === p || f.startsWith(p.replace(/\/?$/, '/')))) return 1; return NOISE.test(f) ? 3 : 2; };
  return [...files].sort((x, y) => score(x.file) - score(y.file) || x.file.localeCompare(y.file));
}

export function markBuildCheckpoint(id: string, name: string) {
  return serial(id, async () => {
    const c = load(id); if (!c.capture || c.capture.stopped) throw new Error('No capture is running (start_build_capture).');
    if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(name)) throw new Error('A checkpoint name is lower-case letters, digits, . _ - (e.g. seed, end, end-rename, near-rename).');
    if (c.capture.checkpoints.some((k) => k.name === name)) throw new Error(`There is already a checkpoint named ${name}.`);
    const files = Number((await fl(c, ['checkpoint', name], { timeoutMs: 300_000 })).toString().trim()) || 0;
    const prev = c.capture.checkpoints.at(-1); const titles = (await fl(c, ['titles'])).toString().split('\n').filter(Boolean);
    const changed = prev ? rank(changes(await manifest(c, prev.name), await manifest(c, name)), titles, c.capture.statePaths) : [];
    c.capture.checkpoints.push({ name, at: new Date().toISOString(), files }); c.log.push({ at: new Date().toISOString(), action: 'checkpoint', detail: name }); save(c);
    return { checkpoint: name, files, compared_with: prev?.name ?? null, changed_count: changed.length, changed: changed.slice(0, 10), windows: titles };
  });
}

// Drafts: what changed between two checkpoints, as suggested checks.
type Flat = Map<string, unknown>;
function flatJson(v: unknown, p = '', out: Flat = new Map()): Flat { if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v as Record<string, unknown>)) flatJson(x, Array.isArray(v) ? `${p}[${k}]` : p ? `${p}.${k}` : k, out); if (!Object.keys(v as object).length) out.set(p, v); } else out.set(p, v); return out; }
function flatIni(t: string): Flat { const out: Flat = new Map(); let sec = ''; for (const raw of t.split(/\r?\n/)) { const l = raw.trim(); if (!l || /^[#;]/.test(l)) continue; const s = /^\[(.+)\]$/.exec(l); if (s) { sec = s[1]; continue; } const kv = /^([^=:]+?)\s*[=:]\s*(.*)$/.exec(l); if (kv) out.set(sec ? `${sec}.${kv[1]}` : kv[1], kv[2]); } return out; }
const isText = (b: Buffer) => b.length < 2_000_000 && !b.subarray(0, 8000).includes(0);
const structured = (f: string, b: Buffer): { kind: 'json' | 'ini'; flat: Flat } | null => {
  const t = b.toString('utf8');
  if (/\.json$/i.test(f) || /^\s*[{[]/.test(t)) { try { return { kind: 'json', flat: flatJson(JSON.parse(t)) }; } catch { /* not JSON */ } }
  if (/\.(ini|conf|cfg|desktop|rc|properties)$/i.test(f) || /^\s*\[[^\]]+\]\s*$/m.test(t) && /^[^=\n]+=.*$/m.test(t)) { const flat = flatIni(t); if (flat.size) return { kind: 'ini', flat }; }
  return null;
};
async function draft(c: Computer, from: string, to: string) {
  const titles = (await fl(c, ['titles']).catch(() => Buffer.from(''))).toString().split('\n').filter(Boolean);
  const all = rank(changes(await manifest(c, from), await manifest(c, to)), titles, c.capture!.statePaths); const owned = all.filter((x) => !NOISE.test(x.file));
  const items: unknown[] = []; const checks: Check[] = []; const guards: Check[] = []; const notes: string[] = [];
  for (const ch of owned.slice(0, 12)) {
    if (ch.change === 'added') { checks.push({ kind: 'exists', file: ch.file }); }
    if (ch.change === 'removed') { checks.push({ kind: 'absent', file: ch.file }); items.push(ch); continue; }
    const after = await fl(c, ['show', to, ch.file]); const before = ch.change === 'changed' ? await fl(c, ['show', from, ch.file]) : Buffer.alloc(0);
    if (!isText(after)) { items.push({ ...ch, kind: 'binary', bytes: after.length }); if (/\.(sqlite|db)$/i.test(ch.file) || after.subarray(0, 16).toString('latin1') === 'SQLite format 3\0') notes.push(`${ch.file} is an SQLite database: write an sqlite check (query and expected rows) by hand.`); else if (ch.change === 'changed') checks.push({ kind: 'sha256', file: ch.file, equals: createHash('sha256').update(after).digest('hex') }); continue; }
    const sa = structured(ch.file, after), sb = ch.change === 'changed' ? structured(ch.file, before) : null;
    if (sa && (sb || ch.change === 'added')) {
      const values: { path: string; before: unknown; after: unknown }[] = [];
      for (const [k, v] of sa.flat) { const b = sb?.flat.get(k); if (JSON.stringify(b) !== JSON.stringify(v)) values.push({ path: k, before: b ?? null, after: v }); }
      for (const [k, v] of sb?.flat ?? []) if (!sa.flat.has(k)) values.push({ path: k, before: v, after: null });
      items.push({ ...ch, kind: sa.kind, values: values.slice(0, 20) });
      for (const v of values.filter((x) => x.after !== null).slice(0, 4)) checks.push({ kind: sa.kind, file: ch.file, path: v.path, equals: v.after });
      for (const [k, v] of [...(sb?.flat ?? [])].filter(([k]) => sa.flat.has(k) && JSON.stringify(sa.flat.get(k)) === JSON.stringify(sb!.flat.get(k))).slice(0, 2)) guards.push({ kind: sa.kind, file: ch.file, path: k, equals: v, guard: true });
      continue;
    }
    const bl = new Set(before.toString('utf8').split(/\r?\n/)); const al = after.toString('utf8').split(/\r?\n/); const alSet = new Set(al);
    const added = al.filter((l) => l.trim() && !bl.has(l)).slice(0, 5); const removed = [...bl].filter((l) => l.trim() && !alSet.has(l)).slice(0, 5);
    items.push({ ...ch, kind: 'text', added_lines: added, removed_lines: removed });
    for (const l of added.slice(0, 2)) checks.push({ kind: 'contains', file: ch.file, text: l.trim() });
    const afterText = after.toString('utf8'); for (const l of removed.filter((x) => !afterText.includes(x.trim())).slice(0, 1)) checks.push({ kind: 'not_contains', file: ch.file, text: l.trim() });
    const kept = al.find((l) => l.trim().length > 3 && bl.has(l)); if (kept) guards.push({ kind: 'contains', file: ch.file, text: kept.trim(), guard: true });
  }
  if (!owned.length) notes.push(all.length ? `Only settings or caches changed (${all.slice(0, 3).map((x) => x.file).join(', ')}): make the change in a readable file the app saves, not only in dconf.` : 'Nothing changed in the home folder between these checkpoints: save the change in the app first, or add the document to state_paths.');
  return { from, to, changed: owned.length, files: items, suggested_checks: checks, optional_guards: guards, notes };
}

export function stopBuildCapture(id: string) {
  return serial(id, async () => {
    const c = load(id); if (!c.capture || c.capture.stopped) throw new Error('No capture is running.');
    await fl(c, ['app-stop']).catch(() => {}); c.capture.stopped = new Date().toISOString(); save(c);
    const names = c.capture.checkpoints.map((k) => k.name); const notes: string[] = []; let first: unknown = null; const later: unknown[] = [];
    const secret = c.secretsUsed.length > 0;
    if (secret) notes.push(`A declared secret was typed (${c.secretsUsed.join(', ')}): automatic drafts are withheld; write the tasks by hand.`);
    else {
      if (names.includes('seed') && names.includes('end')) first = await draft(c, 'seed', 'end'); else notes.push('No draft: mark both seed and end.');
      let prev = 'end'; for (const n of names.filter((x) => x.startsWith('end-'))) { later.push({ task: n.slice(4), ...(await draft(c, prev, n)) }); prev = n; }
    }
    c.log.push({ at: new Date().toISOString(), action: 'stop_capture' }); save(c);
    return { checkpoints: c.capture.checkpoints, packages: await packageSources(c), draft: first, later_drafts: later, limitations: ['Checks read saved files in the home folder; state kept only in memory, dconf or outside the home folder is not seen.', 'Window titles and state_paths decide which documents rank first.'], notes, next: 'Write each task from its draft in the person\'s words (name, prompt, checks) and pass them to export_build_environment.' };
  });
}

export function recordBuildConsent(id: string, k: { kind: 'licence' | 'seed_sign_in'; subject: string; words: string; url?: string }) {
  return serial(id, async () => { const c = load(id); if (!k.words?.trim() || !k.subject?.trim()) throw new Error('Give the subject and the person\'s own words.'); c.consents.push({ ...k, at: new Date().toISOString() }); save(c); return { recorded: true, consents: c.consents.length }; });
}

// ── Export ─────────────────────────────────────────────────────────────────────

/** Every form a secret might take in a file: as is, UTF-16, hex, base64, URL-encoded. */
export function secretForms(s: string): Buffer[] { const b = Buffer.from(s); return [b, Buffer.from(s, 'utf16le'), Buffer.from(b.toString('hex')), Buffer.from(b.toString('hex').toUpperCase()), Buffer.from(b.toString('base64').replace(/=+$/, '')), Buffer.from(encodeURIComponent(s))].filter((x, i, a) => x.length >= 4 && a.findIndex((y) => y.equals(x)) === i); }
/** Why a secret cannot be searched for; nothing when it can. */
const unsearchable = (v: string) => (!v ? 'it is empty' : Buffer.byteLength(v) < 4 ? 'it is shorter than 4 bytes, and so short a value is not searched for as plain text' : '');
/** The secrets typed on a computer, as they are searched for. One that cannot be searched for stops the export: nobody would have looked for it. */
function typedSecrets(handles: string[]): Map<string, string> {
  const found = new Map<string, string>(), no: string[] = [];
  for (const h of handles) {
    const f = secretFile(h);
    if (!existsSync(f)) { no.push(`${h}: its file ${f} is gone (put it back for the export)`); continue; }
    const v = readFileSync(f, 'utf8').replace(/\r?\n$/, ''), why = unsearchable(v);
    if (why) no.push(`${h}: ${why} (if ${f} was changed since it was typed, put the value back; if not, capture again on a new computer with a secret of 4 characters or more)`); else found.set(h, v);
  }
  if (no.length) throw new Error(`Refused: these declared secrets were typed, and the bundle cannot be searched for them: ${no.join('; ')}.`);
  return found;
}
// What one gzip file may unpack to, and all of them in one bundle together (which is about time). A home folder's
// gzip files are logs and caches of some MB.
const GZIP_MOST = 512 * MB, GZIP_ALL = 4096 * MB;
/**
 * Which of the secrets are in the file, also inside it when it is gzip. A gzip file that can't be unpacked to its end (too large, damaged, cut off) is
 * searched as far as it goes and then given to `partly` with the reason: what was found there counts, but finding nothing says nothing. Without a
 * `partly` that is an error, so that a search that was not finished can't pass for a clean one.
 */
export function findSecrets(bytes: Buffer, secrets: Map<string, string>, o: { most?: number; all?: Room; partly?: (why: string) => void } = {}): string[] {
  const patterns = Array.from(secrets, ([handle, value]) => ({ handle, forms: secretForms(value) }));
  const hits: string[] = [];
  const scan = (b: Buffer) => { for (const { handle, forms } of patterns) if (!hits.includes(handle) && forms.some((f) => b.includes(f))) hits.push(handle); };
  scan(bytes);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b && bytes[2] === 8) { // gzip: its mark and the one way of packing it has
    const all = o.all ?? room(GZIP_ALL), most = Math.max(0, Math.min(o.most ?? GZIP_MOST, all.left));
    let longest = 1;
    for (const { forms } of patterns) for (const f of forms) longest = Math.max(longest, f.length);
    const why = searchPieces(bytes, most, longest, scan, all);
    if (why) (o.partly ?? ((w) => { throw new Error(`Not searched to the end: ${w}.`); }))(why);
  }
  return hits;
}
/** Unpacks a gzip file piece by piece as far as it goes and searches each, with the end of the one before it. Says why it did not get through; nothing when it did. */
function searchPieces(src: Buffer, most: number, longest: number, scan: (b: Buffer) => void, all: Room): string {
  const over = most ? `it unpacks to more than ${most >= MB ? `${Math.floor(most / MB)} MB` : `${most} bytes`}` : 'no room is left after the gzip files before it', damaged = 'the gzip data is damaged or cut off', stop = new Error(over);
  let tail: Buffer = Buffer.alloc(0), n = 0;
  const add = (p: Uint8Array) => {
    const b = Buffer.concat([tail, p.subarray(0, most - n)]); scan(b); tail = Buffer.from(b.subarray(Math.max(0, b.length - longest + 1)));
    const took = Math.min(p.length, most - n); n += took; all.left -= took; if (took < p.length) throw stop;
  };
  try {
    // One gzip file may be several put behind one another. What follows the last one and is not gzip is stored as it is, so it was searched with the file.
    let at = 0;
    for (;;) {
      // Zeros may stand between two of them: some readers go on after them.
      while (at && at < src.length && src[at] === 0) at++;
      if (src[at] !== 0x1f || src[at + 1] !== 0x8b || src[at + 2] !== 8) break;
      const z = new Inflate({ chunkSize: MB }), s = (z as unknown as { strm: { output: Uint8Array | null; next_out: number; next_in: number; avail_out: number } }).strm;
      z.onData = (p) => add(p as Uint8Array);
      z.onEnd = () => {};
      // Without "this is the last", the unpacker is only done when it has seen the end of the gzip data: a cut off file does not pass.
      if (z.push(src.subarray(at), false) && (z as unknown as { ended: boolean }).ended) { at += s.next_in; continue; }
      // What was unpacked before a damaged place is still in the unpacker.
      if (s.output && s.next_out && s.avail_out > 0) add(s.output.subarray(0, s.next_out));
      return damaged;
    }
    // One or two bytes of a next gzip file: cut off just there.
    if (at < src.length && src.length - at < 3 && src[at] === 0x1f && (src.length - at === 1 || src[at + 1] === 0x8b)) return damaged;
  } catch (e) { return e === stop ? over : damaged; }
  return '';
}
/** The members of a tar file, with their bytes (plain ustar/GNU, enough for what fl writes). */
export function tarMembers(t: Buffer): { name: string; data: Buffer }[] {
  const out: { name: string; data: Buffer }[] = []; let o = 0; let longName: string | null = null;
  while (o + 512 <= t.length && t[o] !== 0) { const name = longName ?? (t.toString('latin1', o + 345, o + 500).replace(/\0.*$/s, '') ? `${t.toString('latin1', o + 345, o + 500).replace(/\0.*$/s, '')}/` : '') + t.toString('latin1', o, o + 100).replace(/\0.*$/s, ''); longName = null;
    const size = parseInt(t.toString('latin1', o + 124, o + 136).replace(/\0.*$/s, '').trim() || '0', 8); const type = String.fromCharCode(t[o + 156]); const data = t.subarray(o + 512, o + 512 + size);
    if (type === 'L') longName = data.toString('latin1').replace(/\0.*$/s, ''); else if (type === '0' || type === '\0') out.push({ name: name.replace(/^\.\//, ''), data });
    o += 512 + Math.ceil(size / 512) * 512; }
  return out;
}
/** A tar file without the named members (rewritten member by member). */
export function tarWithout(t: Buffer, drop: Set<string>): Buffer {
  const parts: Buffer[] = []; let o = 0; let pendingLong: Buffer | null = null; let longName: string | null = null;
  while (o + 512 <= t.length && t[o] !== 0) { const size = parseInt(t.toString('latin1', o + 124, o + 136).replace(/\0.*$/s, '').trim() || '0', 8); const type = String.fromCharCode(t[o + 156]); const block = t.subarray(o, o + 512 + Math.ceil(size / 512) * 512);
    if (type === 'L') { pendingLong = block; longName = t.subarray(o + 512, o + 512 + size).toString('latin1').replace(/\0.*$/s, ''); o += block.length; continue; }
    const name = (longName ?? t.toString('latin1', o, o + 100).replace(/\0.*$/s, '')).replace(/^\.\//, '');
    if (!drop.has(name)) { if (pendingLong) parts.push(pendingLong); parts.push(block); }
    pendingLong = null; longName = null; o += block.length; }
  parts.push(Buffer.alloc(1024)); return Buffer.concat(parts);
}

/** The last look before a bundle is given out. It is refused when a secret is found, and also when a file could not be searched to its end. */
export function searchBundle(files: Record<string, string | Buffer>, secrets: Map<string, string>, o: { most?: number; all?: number } = {}) {
  const hits: string[] = [], partly: string[] = [], all = room(o.all ?? GZIP_ALL);
  const search = (b: Buffer, where: string) => { for (const h of findSecrets(b, secrets, { most: o.most, all, partly: (why) => partly.push(`${where} (${why})`) })) hits.push(`${h} in ${where}`); };
  for (const [f, v] of Object.entries(files)) { const b = Buffer.isBuffer(v) ? v : Buffer.from(v); search(b, f); if (f === 'seed.tar') for (const m of tarMembers(b)) search(m.data, `seed ~/${m.name}`); }
  const no = [
    hits.length ? `declared secrets appear in the bundle: ${[...new Set(hits)].join('; ')}. Withhold those files (withhold) or remove the secret from the app's saved state.` : '',
    partly.length ? `these files could not be searched for the declared secrets to the end: ${named(partly).join('; ')}. Withhold them (withhold, up to 48 KiB each) or remove them from the app's saved state.` : '',
  ].filter(Boolean);
  if (no.length) throw new Error(`Refused: ${no.join(' Also, ')}`);
}

function validTask(t: Task) {
  if (!t || typeof t !== 'object' || !/^[a-z0-9][a-z0-9._-]{0,62}$/.test(t.name ?? '')) throw new Error('Each task needs a name (lower-case letters, digits, . _ -).');
  if (!t.prompt?.trim()) throw new Error(`Task ${t.name} needs a prompt (the request in the person's words).`);
  if (!Array.isArray(t.checks) || !t.checks.length) throw new Error(`Task ${t.name} needs at least one check.`);
  for (const k of t.checks) { if (k.kind !== 'screen_judge' && !k.file) throw new Error(`A ${k.kind} check in ${t.name} needs a file (relative to the home folder).`); if (k.file && (isAbsolute(k.file) || k.file.split('/').includes('..'))) throw new Error(`Check files are relative to the home folder: ${k.file}`); if (k.kind === 'screen_judge' && !k.question) throw new Error('A screen_judge check needs a question.'); }
}
async function verifyAt(c: Computer, where: string, t: Task) { return JSON.parse((await fl(c, ['verify', where], { input: JSON.stringify(t), timeoutMs: 120_000 })).toString()) as { results: { check: Check; passed: boolean; actual?: unknown; error?: string }[]; passed: boolean }; }

export function exportBuildEnvironment(id: string, o: { tasks: Task[]; directory: string; name?: string; withhold?: string[]; seed_sign_in?: boolean }) {
  return serial(id, async () => {
    const c = load(id); if (!c.capture?.stopped) throw new Error('Stop the capture first (stop_build_capture).');
    if (!isAbsolute(o.directory)) throw new Error('Give the full path of a new or empty folder.'); if (existsSync(o.directory) && readdirSync(o.directory).length) throw new Error(`${o.directory} is not empty.`);
    const names = c.capture.checkpoints.map((k) => k.name); if (!names.includes('seed')) throw new Error('There is no seed checkpoint.');
    if (!Array.isArray(o.tasks) || !o.tasks.length) throw new Error('Give at least one task.'); for (const t of o.tasks) validTask(t);
    if (new Set(o.tasks.map((t) => t.name)).size !== o.tasks.length) throw new Error('Task names must differ.');
    if (o.seed_sign_in && !c.consents.some((k) => k.kind === 'seed_sign_in')) throw new Error('Seeding sign-in state needs the person\'s seed_sign_in consent (record_build_consent).');
    const secrets = typedSecrets(c.secretsUsed); // first: without them nothing is given out, so nothing needs to be made
    // Every task: fails on the seed (each of its non-guard checks), passes at its end, its near miss fails one check.
    const record: unknown[] = [];
    for (const t of o.tasks) { const end = t.end ?? 'end'; if (!names.includes(end)) throw new Error(`Task ${t.name}: there is no checkpoint ${end}.`);
      const fileTask = { ...t, checks: t.checks.filter((k) => k.kind !== 'screen_judge') };
      const onSeed = await verifyAt(c, 'seed', fileTask); const already = onSeed.results.filter((r) => r.passed && !r.check.guard); if (already.length) throw new Error(`Task ${t.name}: a check already passes on the seed (${JSON.stringify(already[0].check)}), so it cannot tell the change happened.`);
      const atEnd = await verifyAt(c, end, fileTask); if (!atEnd.passed) throw new Error(`Task ${t.name}: its checks do not all pass at ${end}: ${JSON.stringify(atEnd.results.filter((r) => !r.passed).map((r) => ({ check: r.check, actual: r.actual ?? r.error })))}`);
      let near: unknown = null; if (names.includes(`near-${t.name}`)) { const n = await verifyAt(c, `near-${t.name}`, fileTask); if (n.passed) throw new Error(`Task ${t.name}: the near miss passes every check; the checks are too loose.`); near = n.results.filter((r) => !r.passed).map((r) => r.check); }
      record.push({ task: t.name, end, seed_failed: onSeed.results.filter((r) => !r.passed).length, end_passed: atEnd.results.length, near_miss_failed: near }); }
    // Sign-in or licence state: files that changed between pre-sign-in and post-sign-in, and those named.
    const withheld = new Set((o.withhold ?? []).map((f) => f.replace(/^~\//, '').replace(/^\/home\/user\//, '')));
    if (names.includes('pre-sign-in') && names.includes('post-sign-in')) for (const ch of changes(await manifest(c, 'pre-sign-in'), await manifest(c, 'post-sign-in'))) if (ch.change !== 'removed' && !NOISE.test(ch.file)) withheld.add(ch.file);
    const seedTar = await must(['exec', c.container, 'fl', 'tar', 'seed'], { timeoutMs: 600_000 }, 'Reading the seed');
    const members = new Map(tarMembers(seedTar).map((m) => [m.name, m.data]));
    const withheldSpec: { file: string; env: string; handle: string; bytes: number }[] = [];
    if (!o.seed_sign_in) for (const f of withheld) { const d = members.get(f); if (!d) continue; if (d.length > 48 * 1024) throw new Error(`${f} is ${d.length} bytes; a withheld file must be at most 48 KiB.`);
      for (const t of o.tasks) if (t.checks.some((k) => k.file === f)) throw new Error(`Task ${t.name} checks ${f}, which is withheld sign-in/licence state.`);
      const handle = `withheld-${createHash('sha256').update(c.id + f).digest('hex').slice(0, 12)}`; const env = `FL_WITHHELD_${withheldSpec.length + 1}`; mkdirSync(dirname(secretFile(handle)), { recursive: true, mode: 0o700 }); writeFileSync(secretFile(handle), d.toString('base64'), { mode: 0o600 });
      withheldSpec.push({ file: f, env, handle, bytes: d.length }); }
    const seed = withheldSpec.length ? tarWithout(seedTar, new Set(withheldSpec.map((w) => w.file))) : seedTar;
    // Write into a scratch folder, look for secrets, then move into place.
    const name = o.name ?? (c.source.command ?? 'app').split('/').pop()!.replace(/[^\w.-]+/g, '-');
    const tmp = `${o.directory.replace(/\/$/, '')}.filelens-tmp-${process.pid}`; rmSync(tmp, { recursive: true, force: true }); mkdirSync(join(tmp, 'tasks'), { recursive: true }); mkdirSync(join(tmp, 'data'), { recursive: true });
    const pk = (c.source.packages ?? []).map(shq).join(' ');
    const app = { command: c.source.command, arguments: c.capture.arguments, electron: !!c.source.electron };
    const files: Record<string, string | Buffer> = {
      'Dockerfile': `${baseDockerfile().replace(/\nCMD .*\n$/, '\n')}${c.source.apt_repository ? `RUN ${c.source.apt_repository.key_url ? `mkdir -p /etc/apt/keyrings && curl -fsSL ${shq(c.source.apt_repository.key_url)} | gpg --dearmor > /etc/apt/keyrings/filelens-extra.gpg && ` : ''}echo ${shq(c.source.apt_repository.line)} > /etc/apt/sources.list.d/filelens-extra.list\n` : ''}${pk || c.source.deb_url ? `RUN apt-get update -q && ${c.source.deb_url ? `curl -fsSL -o /tmp/app.deb ${shq(c.source.deb_url)} && ` : ''}apt-get install -y -q --no-install-recommends ${pk}${c.source.deb_url ? ' /tmp/app.deb' : ''} && rm -rf /var/lib/apt/lists/*\n` : ''}COPY seed.tar app.json withheld.json /var/lib/fl/\nRUN tar -C /home/user -xf /var/lib/fl/seed.tar && chown -R user:user /home/user\nCOPY data/ /usr/local/lib/fl/data/\nCMD ["/usr/local/bin/fl", "session-main"]\n`,
      'seed.tar': seed, 'app.json': JSON.stringify(app, null, 2), 'withheld.json': JSON.stringify(withheldSpec.map(({ file, env }) => ({ file, env })), null, 2),
      'verify.py': helperFile('verify.py'), 'fl.sh': helperFile('fl.sh'),
      'data/reset': `#!/bin/sh\n# Put the home folder back to the seed and relaunch the app.\nexec /usr/local/bin/fl restore seed\n`, 'data/get': `#!/bin/sh\n# data/get FILE: a saved file's bytes (relative to the home folder), for the checker.\nexec /usr/local/bin/fl get "$1"\n`,
      'eval.json': JSON.stringify({ name, tasks: o.tasks.map((t) => ({ name: t.name, file: `tasks/${t.name}.json` })), checker: 'verify.py (python3 verify.py HOME < tasks/NAME.json)', settle: { read_every_ms: 500, stable_ms: 3000, bound_ms: 15000 } }, null, 2),
      'consent.json': JSON.stringify(c.consents, null, 2), 'packages.json': JSON.stringify(await packageSources(c), null, 2), 'export.json': JSON.stringify({ exported: new Date().toISOString(), from_computer: c.id, checkpoints: c.capture.checkpoints, record }, null, 2),
    };
    for (const t of o.tasks) files[`tasks/${t.name}.json`] = JSON.stringify(t, null, 2);
    files['README.md'] = `# ${name}: build environment\n\nA Linux desktop (Ubuntu 24.04, 1280×800) with ${app.command} installed${pk ? ` (${(c.source.packages ?? []).join(', ')})` : ''}, its home folder seeded from a captured session, and ${o.tasks.length} task(s):\n\n${o.tasks.map((t) => `- **${t.name}**: ${t.prompt}`).join('\n')}\n\nBuild and run: \`docker build -t ${name.toLowerCase()} . && docker run -d --name ${name.toLowerCase()} ${name.toLowerCase()}\`. Check a task: \`docker exec -i ${name.toLowerCase()} fl verify live < tasks/NAME.json\`. Reset: \`docker exec ${name.toLowerCase()} /usr/local/lib/fl/data/reset\`.\n${withheldSpec.length ? `\n## Withheld sign-in / licence state\n\nThese files were left out of the seed. To include them, set each environment variable to the file's bytes in base64 when starting the container (\`docker run -e ${withheldSpec[0].env}=… \`):\n\n${withheldSpec.map((w) => `- \`${w.env}\` → \`~/${w.file}\` (${w.bytes} bytes)`).join('\n')}\n` : ''}\nMade with File Lens (build computer ${c.id}).\n`;
    for (const [f, v] of Object.entries(files)) { mkdirSync(dirname(join(tmp, f)), { recursive: true }); writeFileSync(join(tmp, f), v, f.startsWith('data/') ? { mode: 0o755 } : undefined); }
    if (secrets.size) {
      try { searchBundle(files, secrets); } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e; }
    }
    mkdirSync(dirname(o.directory), { recursive: true }); if (existsSync(o.directory)) rmSync(o.directory, { recursive: true }); renameSync(tmp, o.directory);
    return { directory: o.directory, name, tasks: record, withheld_files: withheldSpec.map(({ file, handle, bytes, env }) => ({ file, handle, env, bytes })), consents: c.consents.length, files: Object.keys(files).sort(), next: 'Witness each task on a fresh computer: start_build_computer with source.bundle, then check_build_task stage seed (with a directory), after_edit, near_miss, after_reset.' };
  });
}

// ── Checking ───────────────────────────────────────────────────────────────────

async function settled(c: Computer, files: string[]) {
  const t0 = Date.now(); let last = ''; let stableSince = Date.now(); let reads = 0;
  while (Date.now() - t0 < 15_000) {
    const r = await exec(c, ['sh', '-c', `cd /home/user && for f in "$@"; do if [ -e "$f" ]; then sha256sum "$f"; else echo "- $f"; fi; done`, 'x', ...files], { timeoutMs: 10_000 }); reads++;
    const now = r.out.toString(); if (now !== last) { last = now; stableSince = Date.now(); } else if (Date.now() - stableSince >= 3000) return { settled: true, reads, ms: Date.now() - t0 };
    await new Promise((res) => setTimeout(res, 500));
  }
  return { settled: false, reads, ms: Date.now() - t0 };
}
async function screenJudge(png: string, question: string) {
  // the AI chosen for inspecting looks at the screenshot (Codex gets the picture itself; the others read the file)
  const choice = aiChoice('inspect'); const extra = choice.harness === 'extra' ? extraSlot() : undefined;
  const votes: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await askAi(choice, { cwd: dirname(png), prompt: `Look at the screenshot ${png} (read the picture file). Question: ${question}\nAnswer with exactly one word: YES, NO or UNSURE.`, images: [png],
      claudeArgs: ['-p', `Look at the screenshot ${png} (use the Read tool). Question: ${question}\nAnswer with exactly one word: YES, NO or UNSURE.`, '--allowedTools', 'Read', '--output-format', 'stream-json', '--verbose'] }, { extra, timeoutMs: 180_000 });
    votes.push((/\b(YES|NO|UNSURE)\b/.exec(r.answer.toUpperCase())?.[1]) ?? 'UNSURE');
  }
  const yes = votes.filter((v) => v === 'YES').length, no = votes.filter((v) => v === 'NO').length;
  return { votes, passed: yes >= 2 ? true : no >= 2 ? false : null };
}
const STAGES = ['seed', 'after_edit', 'near_miss', 'after_reset'] as const;
export function checkBuildTask(id: string, task: Task, o: { stage?: (typeof STAGES)[number] | 'none'; directory?: string } = {}) {
  return serial(id, async () => {
    const c = load(id); validTask(task); const stage = o.stage && o.stage !== 'none' ? o.stage : null;
    if (c.fromBundle) { const shipped = join(c.fromBundle, 'tasks', `${task.name}.json`); if (stage === 'seed' && (!existsSync(shipped) || JSON.stringify(JSON.parse(readFileSync(shipped, 'utf8'))) !== JSON.stringify(task))) throw new Error(`The task does not match the bundle's tasks/${task.name}.json; witness the exported task unchanged.`); }
    if (stage === 'seed') { if (!o.directory || !isAbsolute(o.directory)) throw new Error('The seed stage needs a new or empty folder (full path) for the record.'); if (existsSync(o.directory) && readdirSync(o.directory).length) throw new Error(`${o.directory} is not empty.`); mkdirSync(join(o.directory, 'recording'), { recursive: true }); c.witness = { directory: o.directory, task: task.name, stages: [] }; }
    else if (stage) { if (!c.witness || c.witness.task !== task.name) throw new Error('Start witnessing with the seed stage first.'); const want = STAGES[c.witness.stages.length]; if (stage !== want) throw new Error(`The next witness stage is ${want}, not ${stage}.`); }
    const files = [...new Set(task.checks.filter((k) => k.file).map((k) => k.file!))]; const settle = await settled(c, files);
    const res = await verifyAt(c, 'live', { ...task, checks: task.checks.filter((k) => k.kind !== 'screen_judge') });
    const judged: unknown[] = []; let frame: string | undefined;
    if (task.checks.some((k) => k.kind === 'screen_judge') || stage) { const s = await screenshot(c); frame = s.frame.path; for (const k of task.checks.filter((x) => x.kind === 'screen_judge')) { const j = await screenJudge(s.frame.path, k.question!); judged.push({ check: k, ...j }); } }
    const undecided = judged.some((j) => (j as { passed: boolean | null }).passed === null) || res.results.some((r) => r.error && /truncat|decode/i.test(r.error));
    const allPass = res.passed && judged.every((j) => (j as { passed: boolean | null }).passed === true);
    const results = { passed: allPass, results: res.results, screen_judge: judged, settle };
    if (!stage) { save(c); return results; }
    if (undecided) { save(c); throw new Error(`The ${stage} stage could not be decided (unreadable view or unsure judge); retry it.`); }
    const w = c.witness!; const failedSome = res.results.some((r) => !r.passed && !r.check.guard) || judged.some((j) => (j as { passed: boolean }).passed === false);
    let ok = true; let why = '';
    if (stage === 'seed') { ok = failedSome; why = 'the seed must fail a check'; }
    if (stage === 'after_edit') { ok = allPass; why = 'after the edit every check must pass'; }
    if (stage === 'near_miss') { ok = failedSome; why = 'the near miss must fail a check'; }
    if (stage === 'after_reset') { const seedRes = w.stages[0].results as { results: { passed: boolean }[] }; ok = JSON.stringify(seedRes.results.map((r) => r.passed)) === JSON.stringify(res.results.map((r) => r.passed)); why = 'after reset every check must give the seed result'; }
    const rec = join(w.directory, 'recording', `${w.stages.length + 1}-${stage}.png`); if (frame) writeFileSync(rec, readFileSync(frame));
    w.stages.push({ stage, at: new Date().toISOString(), results, frame: rec });
    const done = !ok || stage === 'after_reset';
    if (done) { writeFileSync(join(w.directory, 'witness.json'), JSON.stringify({ task: task.name, bundle: c.fromBundle ?? null, computer: c.id, witnessed: ok && stage === 'after_reset', failed_stage: ok ? null : stage, reason: ok ? null : why, stages: w.stages }, null, 2)); c.witness = null; }
    save(c); return { stage, stage_passed: ok, ...(ok ? {} : { reason: why }), ...results, recording: done ? join(w.directory, 'witness.json') : rec };
  });
}

// ── Measuring ──────────────────────────────────────────────────────────────────

export async function measureBuildTask(o: { bundle: string; task: string; model: string; budget_usd: number; agent?: string; cli: string }, progress: (s: string) => void = () => {}) {
  if ((o.agent ?? 'claude-code') !== 'claude-code') throw new Error('The solver agent here is claude-code.');
  const taskFile = join(o.bundle, 'tasks', `${o.task}.json`); if (!existsSync(taskFile)) throw new Error(`No tasks/${o.task}.json in ${o.bundle}.`);
  const task = JSON.parse(readFileSync(taskFile, 'utf8')) as Task; if (!(o.budget_usd > 0)) throw new Error('Give a budget in US dollars.');
  const model = o.model.replace(/^anthropic\//, ''); const solves: { n: number; passed: boolean | null; finished: boolean; turns: number | null; cost: number | null; failures: unknown[]; error?: string }[] = [];
  let spent = 0; let biggest = 0; let stopped: string | null = null;
  const one = async (n: number) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (solves.length && spent + biggest > o.budget_usd) { stopped = `Stopped before solve ${n}: the largest solve so far ($${biggest.toFixed(2)}) would take the total past $${o.budget_usd}.`; return false; }
      progress(`Solve ${n}${attempt ? ` (again, attempt ${attempt + 1})` : ''}: starting a fresh computer…`);
      const pc = await startBuildComputer({ bundle: o.bundle }); const id = pc.computer_id;
      try {
        const act = `node ${o.cli} build-act ${id}`;
        const prompt = `You are using a Linux desktop (1280x800) through a command line tool. Do this task in the app on the screen, the way a person would, and save your work in the app:\n\n${task.prompt}\n\nTools (run with Bash, one at a time):\n  ${act} screenshot            -> prints the path of a PNG; look at it with the Read tool\n  ${act} click X Y [--count 2] [--button right]\n  ${act} type "TEXT"\n  ${act} key ctrl+s           (key names: Return, Escape, Tab, BackSpace, Up, Down, ctrl+a, …)\n  ${act} scroll down 3 [X Y]\n  ${act} drag X1 Y1 X2 Y2\nEvery action prints a new screenshot path. Points are pixels in the latest screenshot. Stop when the task is done and saved.`;
        const remaining = Math.max(0.05, o.budget_usd - spent);
        const r = await run('claude', ['-p', prompt, '--model', model, '--output-format', 'json', '--max-budget-usd', String(remaining.toFixed(2)), '--allowedTools', `Bash(${act}:*)`, 'Read', '--disallowedTools', 'Edit', 'Write', 'WebFetch', 'WebSearch'], { timeoutMs: 1_800_000, cwd: stateRoot() });
        let j: { total_cost_usd?: number; num_turns?: number; subtype?: string; is_error?: boolean } = {}; try { j = JSON.parse(r.out.toString()); } catch { /* no JSON */ }
        const cost = typeof j.total_cost_usd === 'number' ? j.total_cost_usd : null; if (cost === null) { stopped = `Solve ${n} reported no cost; measuring stops.`; return false; }
        spent += cost; biggest = Math.max(biggest, cost);
        const finished = r.code === 0 && j.subtype === 'success';
        if (!finished) { solves.push({ n, passed: null, finished: false, turns: j.num_turns ?? null, cost, failures: [], error: j.subtype ?? r.err.slice(-300) }); continue; }
        const res = await checkBuildTask(id, task); solves.push({ n, passed: res.passed, finished: true, turns: j.num_turns ?? null, cost, failures: res.results.filter((x) => !x.passed).map((x) => x.check) });
        progress(`Solve ${n}: ${res.passed ? 'passed' : 'failed'} in ${j.num_turns} turns, $${cost.toFixed(2)}`); return true;
      } finally { await closeBuildComputer(id).catch(() => {}); }
    }
    return true;
  };
  for (let n = 1; n <= 3; n++) if (!(await one(n))) break;
  const done = () => solves.filter((s) => s.finished); const passes = () => done().filter((s) => s.passed).length;
  if (!stopped && done().length === 3 && passes() > 0 && passes() < 3) for (let n = 4; n <= 5; n++) if (!(await one(n))) break;
  const k = done().length, p = passes(); const inBand = k === 5 && p >= 1 && p <= 3;
  const rec = { task: o.task, model: o.model, agent: 'claude-code', measured: new Date().toISOString(), passes: p, k, band: inBand ? 'in band (passes 1 to 3 of 5)' : k < 5 ? (p === 0 && k >= 3 ? 'too hard (none of 3 passed)' : p === k && k >= 3 ? 'too easy (all 3 passed)' : 'not enough finished solves') : p > 3 ? 'too easy' : 'too hard',
    in_band: inBand, cost_usd: Number(spent.toFixed(4)), turns: done().map((s) => s.turns), failures_per_check: Object.entries(done().flatMap((s) => s.failures.map((f) => JSON.stringify(f))).reduce<Record<string, number>>((a, f) => { a[f] = (a[f] ?? 0) + 1; return a; }, {})).map(([check, times]) => ({ check: JSON.parse(check), times })), solves, ...(stopped ? { stopped } : {}) };
  const df = join(o.bundle, 'difficulty.json'); const all = existsSync(df) ? JSON.parse(readFileSync(df, 'utf8')) : {}; all[o.task] = rec; writeFileSync(df, JSON.stringify(all, null, 2));
  const rd = join(o.bundle, 'README.md'); let readme = existsSync(rd) ? readFileSync(rd, 'utf8') : ''; readme = readme.replace(/\n## Measured difficulty[\s\S]*$/, '');
  readme += `\n## Measured difficulty\n\n${Object.values(all as Record<string, typeof rec>).map((r) => `- **${r.task}** on ${r.model}: ${r.passes} of ${r.k} passed (${r.band}), $${r.cost_usd}`).join('\n')}\n`; writeFileSync(rd, readme);
  return rec;
}

