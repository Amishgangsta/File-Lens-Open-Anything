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
 * Recorded runs: a Linux program runs in the bubblewrap sandbox (system read-only, own empty home and /tmp, no
 * network unless allowed) under a terminal (electron/helpers/pty_runner.py) and strace, following a timeline
 * of steps (wait for text, type, keys, pauses, window resizes, signals). File Lens keeps the recording
 * (asciinema .cast), the final screen, the exit, the steps' results, the files it created, changed or
 * deleted, and what strace saw; each run is saved so two runs can be compared.
 */
/* eslint-disable no-control-regex -- terminal escape sequences are made of control characters */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseStrace, type RuntimeReport } from '../src/core/strace';
import { replayScreen } from '../src/core/terminalScreen';
import { diffReg, parseWineReg, REG_ROOTS, windowsPath, type RegChange, type RegKeys } from '../src/core/wineReg';
import { ensureWineTemplate, isWindowsExe, preparePrefix, wineBinary, WINE_ENV } from './wineRun';

export interface RunStep { wait_for?: string; timeout_ms?: number; send?: string; key?: string; wait_ms?: number; resize?: [number, number]; signal?: string; close_input?: boolean }
export interface FileChange { path: string; change: 'created' | 'changed' | 'deleted'; size?: number; sha256?: string; kept?: string }
export interface RecordedRun {
  id: string; dir: string; name: string; program: string; args: string[]; startedAt: string; sandbox: string[];
  cols: number; rows: number; steps: (RunStep & { result: { ok: boolean; at: number; done?: number; note?: string } })[];
  exitCode: number | null; signal: string | null; timedOut: boolean; duration: number;
  screen: string[]; transcript: string; files: FileChange[]; activity: Omit<RuntimeReport, 'lines'>;
  /** Windows programs (run under Wine): Wine's version, registry changes, Windows DLLs loaded. */
  windows?: { wine: string; registry: RegChange[]; dlls: string[]; templateMade: boolean };
}

const TRACE = 'execve,execveat,open,openat,openat2,creat,unlink,unlinkat,rename,renameat,renameat2,rmdir,mkdir,mkdirat,connect,bind,sendto';
const KEYS: Record<string, string> = { enter: '\r', return: '\r', tab: '\t', backspace: '\x7f', escape: '\x1b', esc: '\x1b', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', home: '\x1b[H', end: '\x1b[F', pageup: '\x1b[5~', pagedown: '\x1b[6~', delete: '\x1b[3~', space: ' ', f1: '\x1bOP', f2: '\x1bOQ', f3: '\x1bOR', f4: '\x1bOS', f10: '\x1b[21~' };
/** A key name (enter, up, ctrl-c, f1 …) as the bytes a terminal sends. */
export function keyBytes(k: string): string {
  const s = k.trim().toLowerCase();
  const m = /^(?:ctrl|control|c)[-+]([a-z@[\\\]^_])$/.exec(s);
  if (m) return String.fromCharCode(m[1].toUpperCase().charCodeAt(0) & 0x1f);
  if (KEYS[s] !== undefined) return KEYS[s];
  throw new Error(`Unknown key "${k}". Use enter, tab, backspace, escape, up, down, left, right, home, end, pageup, pagedown, delete, space, f1–f4, f10 or ctrl-<letter>.`);
}

/**
 * Steps written as lines: "wait <pattern>" (optionally "wait 5s <pattern>"), "type <text>" (\n, \r, \t, \e, \xNN understood),
 * "line <text>" (types it and Enter), "key <name>", "pause <ms>", "resize <cols>x<rows>", "signal <SIGNAME>", "end-input".
 * Or JSON: an array of step objects.
 */
export function parseSteps(input: unknown): RunStep[] {
  if (Array.isArray(input)) return input as RunStep[];
  const text = String(input ?? '').trim();
  if (!text) return [];
  if (text.startsWith('[')) return JSON.parse(text) as RunStep[];
  const unescape = (s: string) => s.replace(/\\(x[0-9a-fA-F]{2}|[nrte\\])/g, (_m, c: string) => (c[0] === 'x' ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ n: '\n', r: '\r', t: '\t', e: '\x1b', '\\': '\\' } as Record<string, string>)[c]));
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l, i) => {
    const [, cmd, rest = ''] = /^(\S+)\s*(.*)$/.exec(l)!;
    switch (cmd.toLowerCase()) {
      case 'wait': { const m = /^(\d+(?:\.\d+)?)s\s+(.+)$/.exec(rest); return m ? { wait_for: m[2], timeout_ms: Number(m[1]) * 1000 } : { wait_for: rest }; }
      case 'type': return { send: unescape(rest) };
      case 'line': return { send: unescape(rest) + '\r' };
      case 'key': return { key: rest };
      case 'pause': return { wait_ms: Number(rest) };
      case 'resize': { const m = /^(\d+)\s*[x×]\s*(\d+)$/.exec(rest); if (!m) throw new Error(`Step ${i + 1}: resize needs <cols>x<rows>`); return { resize: [Number(m[1]), Number(m[2])] as [number, number] }; }
      case 'signal': return { signal: rest.toUpperCase().startsWith('SIG') ? rest.toUpperCase() : `SIG${rest.toUpperCase()}` };
      case 'end-input': case 'eof': return { close_input: true };
      default: throw new Error(`Step ${i + 1}: unknown "${cmd}". Use wait, type, line, key, pause, resize, signal or end-input.`);
    }
  });
}

export const defaultRunsDir = () => join(homedir(), '.config', 'filelens', 'runs');
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]|\x1b[=>78DEHMNOc]/g;

/** Every file under a folder: relative path → size and hash (links noted, not followed). */
export function snapshot(root: string): Map<string, { size: number; sha256: string }> {
  const out = new Map<string, { size: number; sha256: string }>();
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { const st = statSync(p); out.set(relative(root, p), { size: st.size, sha256: st.size <= 64 * 1024 * 1024 ? createHash('sha256').update(readFileSync(p)).digest('hex') : `size ${st.size}` }); }
      else if (e.isSymbolicLink()) out.set(relative(root, p), { size: 0, sha256: 'link' });
    }
  };
  if (existsSync(root)) walk(root);
  return out;
}

/** A File Lens helper script (electron/helpers in development, resources/helpers when installed). */
export function findHelper(name = 'pty_runner.py'): string {
  const here = dirname(new URL(import.meta.url).pathname);
  const dirs = [join(here, '..', 'electron', 'helpers'), join(here, '..', 'helpers'), join(here, 'helpers'), join((process as { resourcesPath?: string }).resourcesPath ?? '', 'helpers')];
  const d = dirs.find((x) => existsSync(join(x, name)));
  if (!d) throw new Error(`The helper helpers/${name} is missing.`);
  return join(d, name);
}

/** Files created, changed and deleted in the sandbox's folders since the snapshots; small ones are copied into dir/files. */
export function collectFileChanges(areas: { area: string; root: string; inside: string; before: Map<string, { size: number; sha256: string }> }[], dir: string): FileChange[] {
  const files: FileChange[] = [];
  for (const { area, root, inside, before: was } of areas) {
    const now = snapshot(root);
    for (const [p, v] of now) {
      const old = was.get(p);
      if (old && old.sha256 === v.sha256) continue;
      const fc: FileChange = { path: `${inside}/${p}`, change: old ? 'changed' : 'created', size: v.size, sha256: v.sha256 };
      if (v.size <= 1024 * 1024 && v.sha256 !== 'link') { const keep = join(dir, 'files', area, p); mkdirSync(dirname(keep), { recursive: true }); copyFileSync(join(root, p), keep); fc.kept = relative(dir, keep); }
      files.push(fc);
    }
    for (const [p, v] of was) if (!now.has(p)) files.push({ path: `${inside}/${p}`, change: 'deleted', size: v.size, sha256: v.sha256 });
  }
  return files;
}

/** Runs the program in the sandbox under a terminal, follows the steps, and saves the run. */
export async function recordRun(program: string, o: { args?: string[]; steps?: RunStep[]; seconds?: number; cols?: number; rows?: number; allowNetwork?: boolean; inputFiles?: string[]; name?: string; runsDir?: string } = {}): Promise<RecordedRun> {
  program = resolve(program);
  if (!existsSync(program) || !statSync(program).isFile()) throw new Error('The program file was not found.');
  if (!existsSync('/usr/bin/bwrap') || !existsSync('/usr/bin/strace')) throw new Error('Recorded runs need bubblewrap (bwrap) and strace.');
  const python = spawnSync('python3', ['-c', 'import pty'], { stdio: 'ignore' }).status === 0 ? 'python3' : null;
  if (!python) throw new Error('Recorded runs need Python 3.');
  const seconds = Math.max(1, Math.min(600, o.seconds ?? 30));
  const cols = Math.max(20, Math.min(400, o.cols ?? 100)), rows = Math.max(5, Math.min(200, o.rows ?? 30));
  const args = (o.args ?? []).map(String).slice(0, 100);
  const steps = (o.steps ?? []).map((s) => (s.key !== undefined ? { ...s, send: keyBytes(s.key) } : s));
  for (const s of steps) if (s.wait_for !== undefined) { try { new RegExp(s.wait_for); } catch { throw new Error(`wait_for is not a valid pattern: ${s.wait_for}`); } }
  const work = mkdtempSync(join(tmpdir(), 'fl-rec-'));
  const home = join(work, 'home'), tmp = join(work, 'tmp'), out = join(work, 'out');
  for (const d of [home, tmp, out]) mkdirSync(d);
  for (const f of o.inputFiles ?? []) copyFileSync(f, join(home, basename(f)));
  // Windows programs: their own Wine folder (C:\windows mounted read-only from File Lens's template)
  const win = isWindowsExe(program);
  if (win && !wineBinary()) throw new Error('This is a Windows program; running it needs Wine (on Linux: sudo apt install wine).');
  const tpl = win ? ensureWineTemplate() : undefined; const wineBind = tpl ? preparePrefix(home, tpl).bind : [];
  const readReg = (): RegKeys => { const all: RegKeys = new Map(); for (const [f, root] of Object.entries(REG_ROOTS)) { try { for (const [k, v] of parseWineReg(readFileSync(join(home, '.wine', f), 'utf8'), root)) all.set(k, v); } catch { /* not there */ } } return all; };
  const regBefore = win ? readReg() : undefined;
  const before = { home: snapshot(home), tmp: snapshot(tmp) };
  const inside = `/run/fl-app/${basename(program)}`;
  const sandbox = [
    '--ro-bind', '/', '/', '--tmpfs', '/home', '--tmpfs', '/root', '--tmpfs', '/media', '--tmpfs', '/mnt', '--tmpfs', '/run', '--tmpfs', '/var/tmp',
    '--bind', home, '/home/sandbox', ...wineBind, '--bind', tmp, '/tmp', '--dev', '/dev', '--proc', '/proc',
    '--ro-bind', dirname(program), '/run/fl-app', '--bind', out, '/run/fl-out',
    '--setenv', 'HOME', '/home/sandbox', '--setenv', 'USER', 'sandbox', '--setenv', 'TERM', 'xterm-256color', ...(win ? Object.entries(WINE_ENV).flatMap(([k, v]) => ['--setenv', k, v]) : []),
    '--unsetenv', 'DISPLAY', '--unsetenv', 'WAYLAND_DISPLAY', '--unsetenv', 'DBUS_SESSION_BUS_ADDRESS',
    '--chdir', '/home/sandbox', '--unshare-all', ...(o.allowNetwork ? ['--share-net'] : []), '--die-with-parent',
  ];
  const spec = { argv: ['/usr/bin/bwrap', ...sandbox, '/usr/bin/strace', '-f', '-q', '-s', '512', ...(win ? ['-y'] : []), '-e', `trace=${TRACE}${win ? ',clone,clone3,fork,vfork,mmap,mmap2' : ''}`, '-o', '/run/fl-out/trace', '/usr/bin/env', '--default-signal=INT,QUIT,TSTP,TERM,HUP', ...(win ? ['/bin/sh', '-c', 'wine "$0" "$@"; c=$?; wineserver -w; exit $c', inside] : [inside]), ...args], shield: ['SIGINT', 'SIGQUIT', 'SIGTSTP', 'SIGTERM', 'SIGHUP'], /* TERM and HUP too: a signal step must reach the program, not stop the tracer first */ env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', TERM: 'xterm-256color' }, cols, rows, timeout_s: seconds, steps: steps.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'key'))) };
  writeFileSync(join(work, 'spec.json'), JSON.stringify(spec));
  const startedAt = new Date().toISOString();
  await new Promise<void>((res, rej) => {
    const p = spawn(python, ['-I', findHelper(), join(work, 'spec.json'), join(work, 'result.json')], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-4000); });
    p.on('error', rej); p.on('close', (code) => (code === 0 ? res() : rej(new Error(`The terminal runner failed: ${err.trim().split('\n').slice(-2).join(' ')}`))));
  });
  const r = JSON.parse(readFileSync(join(work, 'result.json'), 'utf8')) as { exit_code: number | null; signal: string | null; timed_out: boolean; duration: number; cast: [number, string, string][]; steps: { ok: boolean; at: number; done?: number; note?: string }[] };
  let raw = ''; try { raw = readFileSync(join(out, 'trace'), 'utf8'); } catch { /* none */ }
  // Windows runs trace with -y (file names after descriptors, for the DLLs mapped); the normal reader gets the plain form
  const log = win ? raw.replace(/(\d)<((?:[^\n<>]|->)*?)>(?=[,)\s]|$)/gm, '$1') : raw;
  const { lines, ...activity } = parseStrace(log); void lines;
  // the env step that gives the program its normal signals is File Lens's, not the program's
  activity.executed = activity.executed.filter((e, i) => !(i === 0 && e.target.startsWith('/usr/bin/env ') && e.target.includes('--default-signal=INT,QUIT,TSTP')));
  // bwrap passes the program's exit on; strace re-raises a fatal signal, which bwrap shows as 128 + signal
  let exitCode = r.exit_code, sig = r.signal;
  if (activity.killedBy) { sig = activity.killedBy; exitCode = null; }
  else if (activity.exitCode !== undefined && !r.timed_out) exitCode = activity.exitCode;
  // the run folder
  const runsDir = o.runsDir ?? defaultRunsDir();
  const id = `${startedAt.replace(/[-:]/g, '').replace(/\..*/, '')}-${basename(program).replace(/[^\w.-]+/g, '_')}${o.name ? `-${o.name.replace(/[^\w.-]+/g, '_').slice(0, 40)}` : ''}`;
  let dir = join(runsDir, id); for (let k = 2; existsSync(dir); k++) dir = join(runsDir, `${id}-${k}`);
  mkdirSync(join(dir, 'files'), { recursive: true });
  let files = collectFileChanges([{ area: 'home', root: home, inside: '/home/sandbox', before: before.home }, { area: 'tmp', root: tmp, inside: '/tmp', before: before.tmp }], dir);
  let windows: RecordedRun['windows'];
  if (win) {
    // the registry files are shown as registry changes; Wine's own bookkeeping files are left out; paths as Windows shows them
    files = files.filter((f) => !/^\/home\/sandbox\/\.wine\/(system|user|userdef)\.reg$|^\/home\/sandbox\/\.wine\/(\.update-timestamp|wineserver)$/.test(f.path)).map((f) => ({ ...f, path: windowsPath(f.path, WINE_ENV.WINEPREFIX) }));
    // DLLs the program's own process opened (its pid is the one whose execve names the program; Wine's services are left out)
    // (its threads and children too, unless a child starts another program)
    const pids = new Set<string>(), other = new Set<string>();
    for (const m of raw.matchAll(/^(\d+)\s+(?:execve\("[^"]*",\s*\[([^\]]*)\]|(?:<\.\.\. )?(?:clone3?|v?fork)\b.*=\s*(\d+)\s*$)/gm)) {
      if (m[2] !== undefined) { if (m[2].includes(inside)) { pids.add(m[1]); other.delete(m[1]); } else if (pids.has(m[1])) { pids.delete(m[1]); other.add(m[1]); } }
      else if (m[3] && pids.has(m[1])) pids.add(m[3]);
    }
    const dlls = [...new Set([...raw.matchAll(/^(\d+)\s+(?:<\.\.\. )?mmap2?\b.*?\d<([^>\n]+\.(?:dll|drv|sys|ocx|cpl))>/gim)].filter((m) => pids.has(m[1])).map((m) => m[2].split('/').pop()!.toLowerCase()))].sort();
    const registry = diffReg(regBefore!, readReg()).filter((c) => !(c.change === 'value removed' && /\\Fonts(\\External Fonts)?$/i.test(c.key) && /^Z:\\usr\\share\\fonts\\/i.test(c.before ?? '')));
    windows = { wine: tpl!.version, registry, dlls, templateMade: tpl!.made };
    // Wine's own machinery (its loader, server, standard services, sockets and temp files) is not the program's doing
    const WINE_SELF = /(^|[\\/])(wineboot|winemenubuilder|services|winedevice|plugplay|svchost|explorer|rpcss|conhost|start|wineserver(64)?|wine(64)?(-preloader)?)(\.exe)?( |$)/i;
    const progName = basename(program).toLowerCase();
    activity.executed = activity.executed.filter((e, i) => { if (i === 0) return true; const exe = /(?:^|\s)((?:[A-Z]:\\|\/)[^\s]*?\.(?:exe|com|bat|cmd))(?:\s|$)/i.exec(e.target)?.[1]; if (!exe) return !/^\/bin\/sh -c wine |\/usr\/(bin|lib)\/wine/.test(e.target); return !WINE_SELF.test(exe.split(/[\\/]/).pop()!) && exe.split(/[\\/]/).pop()!.toLowerCase() !== progName; });
    activity.network = activity.network.filter((e) => !/\bunix\b/.test(`${e.call} ${e.target}`));
    activity.deleted = activity.deleted.filter((e) => !/^(socket|tmpmap-[0-9a-f]+|reg[0-9a-f]+\.tmp)$|\/tmp\/wine-/.test(e.target));
    files = files.filter((f) => !/^\/tmp\/wine-/.test(f.path));
  }
  rmSync(work, { recursive: true, force: true });
  const output = r.cast.filter((e) => e[1] === 'o').map((e) => e[2]).join('');
  const screen = replayScreen(r.cast, cols, rows).lines;
  const run: RecordedRun = {
    id: basename(dir), dir, name: o.name ?? basename(program), program, args, startedAt,
    sandbox: [...(win ? [`Windows program under ${tpl!.version}`, 'own Wine folder; C:\\windows read-only', 'no screen: console programs'] : []), 'system read-only', 'own empty home and /tmp', o.allowNetwork ? 'network allowed' : 'no network', `time limit ${seconds} s`, `terminal ${cols}×${rows}`],
    cols, rows, steps: (o.steps ?? []).map((s, i) => ({ ...s, result: r.steps[i] ?? { ok: false, at: 0, note: 'not reached' } })),
    exitCode, signal: sig, timedOut: r.timed_out, duration: r.duration, screen, transcript: output.replace(ANSI, '').replace(/\r\n/g, '\n').replace(/[^\n]*\r(?!\n)/g, '').slice(0, 512 * 1024),
    files, activity, windows,
  };
  // asciinema v2: a header line, then one event per line
  writeFileSync(join(dir, 'recording.cast'), [JSON.stringify({ version: 2, width: cols, height: rows, timestamp: Math.floor(Date.parse(startedAt) / 1000), title: `${basename(program)} ${args.join(' ')}`.trim() }), ...r.cast.map((e) => JSON.stringify(e))].join('\n') + '\n');
  writeFileSync(join(dir, 'screen.txt'), screen.join('\n') + '\n');
  writeFileSync(join(dir, 'run.json'), JSON.stringify(run, null, 1));
  return run;
}

export function listRuns(runsDir = defaultRunsDir()) {
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir).filter((d) => existsSync(join(runsDir, d, 'run.json'))).map((d) => {
    const r = JSON.parse(readFileSync(join(runsDir, d, 'run.json'), 'utf8')) as RecordedRun;
    return { id: r.id, name: r.name, program: r.program, args: r.args, startedAt: r.startedAt, exitCode: r.exitCode, signal: r.signal, timedOut: r.timedOut, steps: r.steps.length, stepsFailed: r.steps.filter((s) => !s.result.ok).length, files: r.files.length };
   }).sort((x, y) => y.startedAt.localeCompare(x.startedAt) || y.id.localeCompare(x.id));
}
export function loadRun(idOrPath: string, runsDir = defaultRunsDir()): RecordedRun {
  const p = existsSync(idOrPath) && lstatSync(idOrPath).isDirectory() ? join(idOrPath, 'run.json') : existsSync(idOrPath) ? idOrPath : join(runsDir, idOrPath, 'run.json');
  if (!existsSync(p)) throw new Error(`No recorded run "${idOrPath}". Recorded runs: ${listRuns(runsDir).slice(0, 10).map((r) => r.id).join(', ') || 'none'}.`);
  return JSON.parse(readFileSync(p, 'utf8')) as RecordedRun;
}

/** Lines only in a, only in b (order kept), with a simple longest-common-subsequence diff. */
export function lineDiff(a: string[], b: string[], max = 400): { op: ' ' | '-' | '+'; line: string }[] {
  a = a.slice(0, 4000); b = b.slice(0, 4000);
  const n = a.length, m = b.length; const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: { op: ' ' | '-' | '+'; line: string }[] = []; let i = 0, j = 0;
  while ((i < n || j < m) && out.length < max) {
    if (i < n && j < m && a[i] === b[j]) { out.push({ op: ' ', line: a[i] }); i++; j++; }
    else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) { out.push({ op: '+', line: b[j] }); j++; }
    else { out.push({ op: '-', line: a[i] }); i++; }
  }
  return out;
}

/** Two runs side by side: exit, steps, screen, output, files, programs started, network, files read and deleted. */
export function compareRuns(a: RecordedRun, b: RecordedRun) {
  const set = (x: string[]) => new Set(x);
  const diffSets = (x: string[], y: string[]) => { const X = set(x), Y = set(y); return { onlyA: [...X].filter((v) => !Y.has(v)), onlyB: [...Y].filter((v) => !X.has(v)), both: [...X].filter((v) => Y.has(v)).length }; };
  const fileKey = (f: FileChange) => `${f.change} ${f.path}`;
  const filesA = new Map(a.files.map((f) => [fileKey(f), f])), filesB = new Map(b.files.map((f) => [fileKey(f), f]));
  const ev = (r: RecordedRun, k: 'executed' | 'network' | 'filesWritten' | 'deleted') => (r.activity[k] ?? []).map((e) => `${e.call} ${e.target}${e.result === 'failed' ? ` (failed${e.error ? `: ${e.error}` : ''})` : ''}`);
  const exitText = (r: RecordedRun) => (r.timedOut ? 'stopped at the time limit' : r.signal ? `killed by ${r.signal}` : `exit code ${r.exitCode}`);
  const screenDiff = lineDiff(a.screen, b.screen).filter((d) => d.op !== ' ');
  const outA = a.transcript.split('\n'), outB = b.transcript.split('\n');
  const outputDiff = lineDiff(outA, outB).filter((d) => d.op !== ' ');
  const differences: string[] = [];
  if (exitText(a) !== exitText(b)) differences.push(`Exit: ${exitText(a)} → ${exitText(b)}`);
  const stepsA = a.steps.map((s) => s.result.ok), stepsB = b.steps.map((s) => s.result.ok);
  if (stepsA.length !== stepsB.length) differences.push(`Steps: A had ${stepsA.length}, B had ${stepsB.length}`);
  else if (JSON.stringify(stepsA) !== JSON.stringify(stepsB)) differences.push(`Steps: ${stepsA.filter((v, i) => v !== stepsB[i]).length} step(s) went differently`);
  if (screenDiff.length) differences.push(`Final screen: ${screenDiff.length} line(s) differ`);
  if (outputDiff.length) differences.push(`Output: ${outputDiff.length} line(s) differ`);
  const files = { onlyA: [...filesA.keys()].filter((k) => !filesB.has(k)), onlyB: [...filesB.keys()].filter((k) => !filesA.has(k)), differentContent: [...filesA.keys()].filter((k) => filesB.has(k) && filesA.get(k)!.sha256 !== filesB.get(k)!.sha256) };
  if (files.onlyA.length || files.onlyB.length || files.differentContent.length) differences.push(`Files: ${files.onlyA.length} only in A, ${files.onlyB.length} only in B, ${files.differentContent.length} with different content`);
  const programs = diffSets(ev(a, 'executed'), ev(b, 'executed')), network = diffSets(ev(a, 'network'), ev(b, 'network')), read = diffSets(a.activity.filesRead, b.activity.filesRead), deleted = diffSets(ev(a, 'deleted'), ev(b, 'deleted'));
  for (const [label, d] of [['Programs started', programs], ['Network', network], ['Files read', read], ['Files deleted', deleted]] as const) if (d.onlyA.length || d.onlyB.length) differences.push(`${label}: ${d.onlyA.length} only in A, ${d.onlyB.length} only in B`);
  return {
    a: { id: a.id, program: a.program, args: a.args, exit: exitText(a), duration: a.duration }, b: { id: b.id, program: b.program, args: b.args, exit: exitText(b), duration: b.duration },
    same: differences.length === 0, differences,
    steps: a.steps.map((s, i) => ({ step: i + 1, a: s.result, b: b.steps[i]?.result })).filter((x) => x.a.ok !== x.b?.ok || x.a.note !== x.b?.note),
    screen: screenDiff, output: outputDiff.slice(0, 200), files: { ...files, sameContent: [...filesA.keys()].filter((k) => filesB.has(k) && filesA.get(k)!.sha256 === filesB.get(k)!.sha256).length },
    programsStarted: programs, network, filesRead: read, filesDeleted: deleted,
  };
}
