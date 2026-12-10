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
 * Desktop programs' windows (Linux, X11), read and driven through the accessibility interface (AT-SPI), using
 * electron/helpers/desktop_ui.py.
 *
 * - readDesktopUi(pid): every window, button, field, menu and label of a running program (and its child processes),
 *   with role, name, text, states (checked, focused, enabled…), place on screen and what can be done to it.
 * - recordWalkthrough(program, …): starts the program in a sandbox (system read-only, its own empty home and /tmp, no
 *   network unless allowed; it gets only the screen and the accessibility bus, not the desktop's message bus), waits
 *   for its window, runs steps (press, set text, type, keys, wait for something to appear, pictures), and keeps the
 *   window tree before and after, what changed, pictures of the windows, files it made or changed, and its output.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, accessSync, constants } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { collectFileChanges, findHelper, snapshot, type FileChange } from './recordedRun';

export interface UiStep { press?: string; how?: 'mouse' | 'action'; set_text?: string; text?: string; type?: string; key?: string; focus?: string; wait_for?: string; timeout_ms?: number; wait_ms?: number; picture?: string }
export interface UiNode { path: string; depth: number; role: string; name: string; description?: string; states: string[]; bounds?: [number, number, number, number]; text?: string; value?: number; actions?: string[] }
export interface UiTree { pid: number; apps: { name: string; pid: number; toolkit: string | null; nodes: UiNode[] }[] }
export interface UiStepResult { ok: boolean; path?: string; note?: string; seconds: number; pictures?: { file: string; title: string; width: number; height: number }[] }
export interface UiChange { kind: 'appeared' | 'gone' | 'changed'; path: string; role: string; name: string; what?: string; inside?: number }
export interface Walkthrough {
  id: string; dir: string; name: string; program: string; args: string[]; startedAt: string; sandbox: string[];
  steps: (UiStep & { result: UiStepResult })[]; before: UiTree; after: UiTree; changes: UiChange[];
  pictures: { file: string; step: number; title: string; width: number; height: number }[];
  exitCode: number | null; signal: string | null; stillRunning: boolean; output: string; files: FileChange[]; note?: string;
}

export const defaultWalkthroughsDir = () => join(homedir(), '.config', 'filelens', 'walkthroughs');
const KEEP_STATES = ['checked', 'pressed', 'selected', 'expanded', 'focused', 'enabled', 'sensitive', 'showing', 'editable', 'active'];

/** Steps, one per line: press <what> · set <what> = <text> · type <text> · key <name> · focus <what> · wait <what> [5s] ·
 *  pause <ms> · picture [name]. <what> is a name ("Greet"), role:name ("check box:Shout") or a path ("#0/0/0/3").
 *  A JSON array of step objects also works. */
export function parseUiSteps(input: unknown): UiStep[] {
  if (Array.isArray(input)) return input as UiStep[];
  const text = String(input ?? '').trim();
  if (!text) return [];
  if (text.startsWith('[')) return JSON.parse(text) as UiStep[];
  const out: UiStep[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') && !/^#\d/.test(line)) continue;
    const m = /^(\S+)\s*(.*)$/.exec(line)!;
    const verb = m[1].toLowerCase(), rest = m[2];
    if (verb === 'press' || verb === 'click') out.push({ press: rest });
    else if (verb === 'set') { const k = rest.indexOf('='); if (k < 0) throw new Error(`set needs "=": ${line}`); out.push({ set_text: rest.slice(0, k).trim(), text: rest.slice(k + 1).replace(/^ /, '') }); }
    else if (verb === 'type') out.push({ type: rest });
    else if (verb === 'key') out.push({ key: rest });
    else if (verb === 'focus') out.push({ focus: rest });
    else if (verb === 'wait') { const t = /\s+(\d+(?:\.\d+)?)s$/.exec(rest); out.push({ wait_for: t ? rest.slice(0, t.index) : rest, ...(t ? { timeout_ms: Math.round(Number(t[1]) * 1000) } : {}) }); }
    else if (verb === 'pause') out.push({ wait_ms: Number(rest) || 500 });
    else if (verb === 'picture') out.push({ picture: rest || 'window' });
    else throw new Error(`Unknown step "${verb}". Use press, set, type, key, focus, wait, pause or picture.`);
  }
  return out;
}

export const stepText = (s: UiStep) => (s.press !== undefined ? `press ${s.press}` : s.set_text !== undefined ? `set ${s.set_text} = ${s.text ?? ''}` : s.type !== undefined ? `type ${s.type}` : s.key !== undefined ? `key ${s.key}` : s.focus !== undefined ? `focus ${s.focus}` : s.wait_for !== undefined ? `wait ${s.wait_for}` : s.wait_ms !== undefined ? `pause ${s.wait_ms}` : s.picture !== undefined ? `picture ${s.picture}` : '?');

function helper(args: string[], timeoutMs: number): Promise<unknown> {
  return new Promise((res, rej) => {
    const p = spawn('python3', [findHelper('desktop_ui.py'), ...args], { env: { ...process.env, PYTHONWARNINGS: 'ignore' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('close', () => {
      clearTimeout(t);
      try { res(JSON.parse(out)); } catch { rej(new Error(`The window reader failed: ${(err.split('\n').filter((l) => l && !/dbind-WARNING|Unable to open bus/.test(l)).slice(-3).join(' ') || 'no answer').slice(0, 400)}`)); }
    });
  });
}

function needDisplay() {
  if (!process.env.DISPLAY) throw new Error('Desktop windows need an X11 screen (DISPLAY is not set).');
  if (spawnSync('python3', ['-c', 'import gi; gi.require_version("Atspi","2.0"); from gi.repository import Atspi'], { stdio: 'ignore' }).status !== 0) throw new Error('Reading windows needs Python with the AT-SPI library (gir1.2-atspi-2.0, python3-gi).');
}

/** The windows of a running program (and its child processes). */
export async function readDesktopUi(pid: number, maxNodes = 4000): Promise<UiTree> {
  needDisplay();
  return (await helper(['tree', String(pid), String(maxNodes)], 60_000)) as UiTree;
}

/** Programs that currently show windows to the accessibility interface. */
export async function listDesktopApps(): Promise<{ name: string; pid: number; windows: number }[]> {
  needDisplay();
  return ((await helper(['apps'], 30_000)) as { apps: { name: string; pid: number; windows: number }[] }).apps;
}

/** The tree as indented text: role "name" = text [states]. */
export function uiTreeText(t: UiTree, max = 2000): string {
  const lines: string[] = [];
  for (const a of t.apps) {
    lines.push(`${a.name} (process ${a.pid}${a.toolkit ? `, ${a.toolkit}` : ''})`);
    for (const n of a.nodes) {
      if (lines.length >= max) { lines.push('…'); return lines.join('\n'); }
      const st = n.states.filter((s) => ['checked', 'pressed', 'selected', 'expanded', 'focused', 'editable'].includes(s));
      if (!n.states.includes('enabled') && !n.states.includes('sensitive') && ['push button', 'check box', 'menu item', 'text', 'radio button', 'toggle button'].includes(n.role)) st.push('disabled');
      if (!n.states.includes('showing')) st.push('hidden');
      lines.push(`${'  '.repeat(n.depth + 1)}${n.role}${n.name ? ` "${n.name}"` : ''}${n.text && n.text !== n.name ? ` = ${JSON.stringify(n.text.slice(0, 120))}` : ''}${n.value !== undefined ? ` value ${n.value}` : ''}${st.length ? ` [${st.join(', ')}]` : ''}  #${n.path}`);
    }
  }
  return lines.join('\n') || 'no windows';
}

/** What appeared, went away or changed between two trees (matched by role and name, then by place in the tree). */
export function diffUiTrees(a: UiTree, b: UiTree): UiChange[] {
  const flat = (t: UiTree) => t.apps.flatMap((x) => x.nodes);
  const key = (n: UiNode) => `${n.role}\u0000${n.name}`;
  const group = (ns: UiNode[]) => { const m = new Map<string, UiNode[]>(); for (const n of ns) m.set(key(n), [...(m.get(key(n)) ?? []), n]); return m; };
  const A = group(flat(a)), B = group(flat(b));
  const out: UiChange[] = [];
  const st = (n: UiNode) => n.states.filter((s) => KEEP_STATES.includes(s));
  for (const [k, as] of A) {
    const bs = [...(B.get(k) ?? [])];
    for (const x of as) {
      const i = bs.findIndex((y) => y.path === x.path); const y = i >= 0 ? bs.splice(i, 1)[0] : bs.shift();
      if (!y) { out.push({ kind: 'gone', path: x.path, role: x.role, name: x.name }); continue; }
      const what: string[] = [];
      if ((x.text ?? '') !== (y.text ?? '')) what.push(`text ${JSON.stringify(x.text ?? '')} → ${JSON.stringify(y.text ?? '')}`);
      if (x.value !== y.value) what.push(`value ${x.value} → ${y.value}`);
      const sx = st(x), sy = st(y);
      const on = sy.filter((s) => !sx.includes(s)), off = sx.filter((s) => !sy.includes(s));
      if (on.length) what.push(`now ${on.join(', ')}`);
      if (off.length) what.push(`no longer ${off.join(', ')}`);
      if (what.length) out.push({ kind: 'changed', path: y.path, role: y.role, name: y.name, what: what.join('; ') });
    }
    B.set(k, bs);
  }
  for (const bs of B.values()) for (const y of bs) out.push({ kind: 'appeared', path: y.path, role: y.role, name: y.name });
  // a part that appeared or went away together with the part holding it is counted under it, not listed
  const fold = (kind: 'appeared' | 'gone') => {
    const list = out.filter((c) => c.kind === kind).sort((x, y) => x.path.split('/').length - y.path.split('/').length);
    const tops: UiChange[] = [];
    for (const c of list) { const top = tops.find((t) => c.path.startsWith(`${t.path}/`)); if (top) { top.inside = (top.inside ?? 0) + 1; c.inside = -1; } else tops.push(c); }
  };
  fold('appeared'); fold('gone');
  return out.filter((c) => c.inside !== -1);
}

function a11yBus(): string {
  const r = spawnSync('xprop', ['-root', 'AT_SPI_BUS'], { encoding: 'utf8' });
  const m = /"(unix:[^"]+)"/.exec(r.stdout ?? '');
  if (m) return m[1];
  const d = spawnSync('dbus-send', ['--session', '--print-reply', '--dest=org.a11y.Bus', '/org/a11y/bus', 'org.a11y.Bus.GetAddress'], { encoding: 'utf8' });
  const n = /string "([^"]+)"/.exec(d.stdout ?? '');
  if (n) return n[1];
  throw new Error('The accessibility bus (at-spi) is not running on this desktop.');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Start the program in the sandbox with its windows readable, run the steps, keep the result. The caller asks first. */
export async function recordWalkthrough(program: string, o: { args?: string[]; steps?: UiStep[]; seconds?: number; allowNetwork?: boolean; name?: string; dir?: string; startSeconds?: number } = {}): Promise<Walkthrough> {
  needDisplay();
  program = resolve(program);
  if (!existsSync(program) || !statSync(program).isFile()) throw new Error('The program file was not found.');
  try { accessSync(program, constants.X_OK); } catch { throw new Error('The file is not marked as runnable (chmod +x), so it cannot be started.'); }
  if (!existsSync('/usr/bin/bwrap')) throw new Error('Walkthroughs need bubblewrap (bwrap).');
  const bus = a11yBus();
  const busPath = /unix:path=([^,]+)/.exec(bus)?.[1];
  const seconds = Math.max(5, Math.min(900, o.seconds ?? 60));
  const args = (o.args ?? []).map(String).slice(0, 100);
  const steps = o.steps ?? [];
  const startedAt = new Date().toISOString();
  const work = mkdtempSync(join(tmpdir(), 'fl-ui-'));
  const home = join(work, 'home'), tmp = join(work, 'tmp'), run = join(work, 'run');
  for (const d of [home, tmp, run]) mkdirSync(d);
  const before = { home: snapshot(home), tmp: snapshot(tmp) };
  const xauth = process.env.XAUTHORITY ?? join(homedir(), '.Xauthority');
  const uid = process.getuid?.() ?? 1000;
  const sandbox = [
    '--ro-bind', '/', '/', '--tmpfs', '/home', '--tmpfs', '/root', '--tmpfs', '/media', '--tmpfs', '/mnt', '--tmpfs', '/run', '--tmpfs', '/var/tmp',
    '--bind', home, '/home/sandbox', '--bind', tmp, '/tmp', '--dev', '/dev', '--proc', '/proc',
    '--ro-bind', '/tmp/.X11-unix', '/tmp/.X11-unix', ...(existsSync(xauth) ? ['--ro-bind', xauth, '/run/fl-xauth', '--setenv', 'XAUTHORITY', '/run/fl-xauth'] : []),
    '--bind', run, `/run/user/${uid}`, ...(busPath && existsSync(busPath) ? ['--ro-bind', dirname(busPath), dirname(busPath)] : []),
    '--ro-bind', dirname(program), '/run/fl-app',
    '--setenv', 'HOME', '/home/sandbox', '--setenv', 'USER', 'sandbox', '--setenv', 'DISPLAY', process.env.DISPLAY!, '--setenv', 'XDG_RUNTIME_DIR', `/run/user/${uid}`,
    '--setenv', 'AT_SPI_BUS_ADDRESS', bus, '--setenv', 'GTK_MODULES', 'gail:atk-bridge', '--setenv', 'NO_AT_BRIDGE', '0',
    '--setenv', 'QT_LINUX_ACCESSIBILITY_ALWAYS_ON', '1', '--setenv', 'QT_ACCESSIBILITY', '1', '--setenv', 'ACCESSIBILITY_ENABLED', '1',
    '--unsetenv', 'DBUS_SESSION_BUS_ADDRESS', '--unsetenv', 'WAYLAND_DISPLAY',
    '--chdir', '/home/sandbox', '--unshare-all', ...(o.allowNetwork ? ['--share-net'] : []), '--die-with-parent',
  ];
  let output = '';
  const child: ChildProcess = spawn('/usr/bin/bwrap', [...sandbox, `/run/fl-app/${basename(program)}`, ...args], { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: process.env.LANG ?? 'C.UTF-8' } });
  child.stdout!.on('data', (d) => { if (output.length < 512 * 1024) output += d; });
  child.stderr!.on('data', (d) => { if (output.length < 512 * 1024) output += d; });
  let exit: { code: number | null; signal: string | null } | null = null;
  child.on('exit', (code, signal) => { exit = { code, signal }; });
  const pid = child.pid!;
  const deadline = Date.now() + seconds * 1000;
  const stopAll = async () => {
    if (exit) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { /* gone */ }
    for (let i = 0; i < 20 && !exit; i++) await sleep(100);
    if (!exit) { try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ } for (let i = 0; i < 20 && !exit; i++) await sleep(100); }
  };
  // wait for a window
  let beforeTree: UiTree = { pid, apps: [] }, note: string | undefined;
  const startUntil = Date.now() + Math.min(seconds, o.startSeconds ?? 20) * 1000;
  while (Date.now() < startUntil && !exit) {
    await sleep(500);
    try { beforeTree = await readDesktopUi(pid); } catch { /* not yet */ }
    if (beforeTree.apps.some((a) => a.nodes.some((n) => n.depth === 0 && n.states.includes('showing')))) break;
  }
  const id0 = `${startedAt.replace(/[-:]/g, '').replace(/\..*/, '')}-${basename(program).replace(/[^\w.-]+/g, '_')}${o.name ? `-${o.name.replace(/[^\w.-]+/g, '_').slice(0, 40)}` : ''}`;
  const root = o.dir ?? defaultWalkthroughsDir();
  let dir = join(root, id0); for (let k = 2; existsSync(dir); k++) dir = join(root, `${id0}-${k}`);
  mkdirSync(join(dir, 'pictures'), { recursive: true });
  let stepResults: UiStepResult[] = [], afterTree = beforeTree;
  if (!beforeTree.apps.length) note = exit ? 'The program ended before it showed a window.' : 'No window that the accessibility interface can read appeared (programs built with Electron/Chromium need --force-renderer-accessibility; some toolkits do not support it).';
  else {
    const spec = join(work, 'spec.json');
    writeFileSync(spec, JSON.stringify({ pid, pictures: join(dir, 'pictures'), steps: [{ picture: 'start' }, ...steps, { picture: 'end' }] }));
    try {
      const r = (await helper(['walk', spec], Math.max(5000, deadline - Date.now()))) as { before: UiTree; steps: UiStepResult[]; after: UiTree };
      beforeTree = r.before; afterTree = r.after; stepResults = r.steps;
    } catch (e) { note = `The steps stopped: ${(e as Error).message}`; }
  }
  const stillRunning = !exit;
  await stopAll();
  const files = collectFileChanges([{ area: 'home', root: home, inside: '/home/sandbox', before: before.home }, { area: 'tmp', root: tmp, inside: '/tmp', before: before.tmp }], dir);
  rmSync(work, { recursive: true, force: true });
  const pics: Walkthrough['pictures'] = [];
  stepResults.forEach((r, i) => { for (const p of r.pictures ?? []) pics.push({ ...p, file: basename(p.file), step: i }); delete r.pictures; });
  const last = stepResults[steps.length + 1];
  if (last && !last.ok && !afterTree.apps.some((a) => a.nodes.some((n) => n.depth === 0 && n.states.includes('showing')))) { last.ok = true; last.note = 'no picture: the program had closed its windows'; }
  const all = [{ picture: 'start' }, ...steps, { picture: 'end' }];
  const ex = exit as { code: number | null; signal: string | null } | null;
  const w: Walkthrough = {
    id: basename(dir), dir, name: o.name ?? basename(program), program, args, startedAt,
    sandbox: ['system read-only', 'own empty home and /tmp', o.allowNetwork ? 'network allowed' : 'no network', 'screen and accessibility bus only (no desktop message bus)', `time limit ${seconds} s`],
    steps: all.map((s, i) => ({ ...s, result: stepResults[i] ?? { ok: false, seconds: 0, note: 'not reached' } })),
    before: beforeTree, after: afterTree, changes: diffUiTrees(beforeTree, afterTree), pictures: pics,
    exitCode: stillRunning ? null : ex?.code ?? null, signal: stillRunning ? null : ex?.signal ?? null, stillRunning, output: output.slice(0, 512 * 1024), files, ...(note ? { note } : {}),
  };
  writeFileSync(join(dir, 'walkthrough.json'), JSON.stringify(w, null, 1));
  writeFileSync(join(dir, 'windows-before.txt'), uiTreeText(beforeTree) + '\n');
  writeFileSync(join(dir, 'windows-after.txt'), uiTreeText(afterTree) + '\n');
  return w;
}

/** Pictures of a running program's windows, written into outDir (made if missing). */
export async function desktopPictures(pid: number, outDir: string) {
  needDisplay();
  mkdirSync(outDir, { recursive: true });
  return ((await helper(['picture', String(pid), join(outDir, `windows-${pid}.png`)], 60_000)) as { pictures: { file: string; title: string; width: number; height: number }[] }).pictures;
}

export function listWalkthroughs(root = defaultWalkthroughsDir()) {
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((d) => existsSync(join(root, d, 'walkthrough.json'))).map((d) => {
    const w = JSON.parse(readFileSync(join(root, d, 'walkthrough.json'), 'utf8')) as Walkthrough;
    return { id: w.id, name: w.name, program: w.program, startedAt: w.startedAt, steps: w.steps.length, stepsFailed: w.steps.filter((s) => !s.result.ok).length, changes: w.changes.length, pictures: w.pictures.length, files: w.files.length };
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function loadWalkthrough(id: string, root = defaultWalkthroughsDir()): Walkthrough {
  const dir = id.includes('/') ? id : join(root, id);
  const f = join(dir, 'walkthrough.json');
  if (!existsSync(f)) throw new Error(`No walkthrough ${id}.`);
  return JSON.parse(readFileSync(f, 'utf8')) as Walkthrough;
}

/** Two walkthroughs: steps that went differently, and how the final windows differ. */
export function compareWalkthroughs(a: Walkthrough, b: Walkthrough) {
  const differences: string[] = [];
  const n = Math.max(a.steps.length, b.steps.length);
  const steps = [] as { step: number; a: string; b: string }[];
  for (let i = 0; i < n; i++) {
    const x = a.steps[i], y = b.steps[i];
    const sx = x ? `${stepText(x)}: ${x.result.ok ? 'ok' : `failed (${x.result.note ?? ''})`}` : '—', sy = y ? `${stepText(y)}: ${y.result.ok ? 'ok' : `failed (${y.result.note ?? ''})`}` : '—';
    if (sx !== sy) steps.push({ step: i + 1, a: sx, b: sy });
  }
  if (steps.length) differences.push(`Steps: ${steps.length} went differently`);
  const windows = diffUiTrees(a.after, b.after);
  if (windows.length) differences.push(`Final windows: ${windows.length} difference(s)`);
  const fa = new Map(a.files.map((f) => [f.path, f])), fb = new Map(b.files.map((f) => [f.path, f]));
  const files = { onlyA: [...fa.keys()].filter((k) => !fb.has(k)), onlyB: [...fb.keys()].filter((k) => !fa.has(k)), differentContent: [...fa.keys()].filter((k) => fb.has(k) && fa.get(k)!.sha256 !== fb.get(k)!.sha256) };
  if (files.onlyA.length + files.onlyB.length + files.differentContent.length) differences.push('Files differ');
  return { a: { id: a.id, program: a.program }, b: { id: b.id, program: b.program }, same: differences.length === 0, differences, steps, windows, files };
}
