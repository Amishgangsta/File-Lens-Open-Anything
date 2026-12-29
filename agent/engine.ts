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
 * File Lens for agents: the same inspection code as the desktop app, callable from the
 * command line (agent/cli.ts) and over MCP (agent/mcp.ts). Everything runs locally.
 * Every answer carries evidence records with stable ids tied to the file's SHA-256.
 */
import { setupDoctor } from './setupCheck';
import { readFileSync, readdirSync, statSync, existsSync, openSync, fstatSync, readSync, closeSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { inspectPath, inspectUrl, stampOf } from '../electron/targets';
import { loadImage, type Image } from '../src/core/engine/loader';
import { openCodeSession, runGhidra, readDecompileCache, stopGhidra, type CodeSession } from '../electron/codeview';
import { BuiltinSession } from '../electron/builtinCodeview';
import { findCallPath, findFeature } from '../electron/featureFind';
import { listCodeNotes, loadCodeNotes, setBookmark, setComment, setNames } from '../electron/codeNotes';
import { cleanRoomOn, settingsIn, settingsPath } from './settingsStore';
import { changeNotebook, earlierNotebooks, goOnWith, listNotebooks, notebookOrEmpty, resetNotebook } from '../electron/notebookStore';
import { compareEvidence, evidenceTargets, exportEvidence, findEvidence, idMatches, importEvidence, readEvidence, readExport } from '../electron/evidenceStore';
import { addFinding, addIdea, addQuestionFull, editQuestion, emptyNotebook, isEmpty, logged, notebookKey, notebookStatus, removeFinding, updateIdea, updatePlan, writeBrief, writeHandoff, type Notebook } from '../src/core/notebook';
import { fromOutside, identifyFile, identifyFolder, identifyWebsite, NOT_LOOKED_AT, type Triage } from '../src/core/triage';
import { FILE_LENS_VERSION, makeEvidence, type Evidence, type TargetRef } from '../src/core/evidence';
import { inspectPe, programFindings } from '../src/core/pe';
import { verifyAuthenticode } from '../src/core/authenticode';
import { signatureCertificates, signatureChain } from './signatureChain';
import nodeModule from 'node:module';
import { explainAppFolder } from './appFolder';
import { followFeature, type SeedKind } from './featureFollow';
import { importSourceFolder } from './sourceImport';
import { correlate, textsIn } from './runtimeCorrelate';
import { inspectDeb, inspectMavenGradle, inspectNupkg, inspectOciLayout, inspectVsix } from './packages';
import { espNvs, vectorTable } from './firmwareExtras';
import { uefiExtract, uefiMap, uefiNvram } from './uefi';
import { dwarfUnits, elfDebugLink, elfDependencies, peOverlay, peUnwindRanges, yaraMatches } from './programExtras';
import { inspectElf, elfFindings } from '../src/core/elf';
import { inspectRust } from '../src/core/rust';
import { readGoBinary } from '../src/core/goBinary';
import { readPyc, type PyCode } from '../src/core/pyc';
import { flutterFromPaths, readDartAot } from '../src/core/flutter';
import { readBeam } from '../src/core/beam';
import { readEvm, disassemble as evmDisassemble, evmBytes } from '../src/core/evm';
import { evmEvidence } from '../src/features/start/evmEvidence';
import { readSbpf } from '../src/core/sbpf';
import { sbpfEvidence } from '../src/features/start/sbpfEvidence';
import { readV8Cache } from '../src/core/v8cache';
import { readGpuCode } from '../src/core/gpu';
import { readElfInternals } from '../src/core/elfInternals';
import { readKernelModule, describeAlias } from '../src/core/kernelModule';
import { readKernelImage } from '../src/core/kernelImage';
import { kernelImageEvidence } from '../src/features/start/kernelImageEvidence';
import { nodeUnpack } from './unpack';
import { readDeviceTree, summarise as summariseDt, toDts } from '../src/core/devicetree';
import { deviceTreeEvidence } from '../src/features/start/deviceTreeEvidence';
import { captureEvidence } from '../src/features/start/captureEvidence';
import { filterPackets, readCapture, summariseCapture } from '../src/core/pcap';
import { tsharkCatalog, tsharkFields, tsharkInfo } from './tshark';
import { freedData, openSqlite, showValue, tableCounts, tableRows } from '../src/core/sqlite';
import { sqliteEvidence } from '../src/features/start/sqliteEvidence';
import { apiSurface, filterEntries, maskHeader, maskUrl, readWebRecording, showBody, summariseRecording, type Decoder, type WebEntry } from '../src/core/netrec';
import { webRecordingEvidence } from '../src/features/start/webRecordingEvidence';
import * as zlib from 'node:zlib';
import { analyseIq, iqFromName, iqFromSigmf, type IqFormat } from '../src/core/iq';
import { radioEvidence } from '../src/features/start/radioEvidence';
import { rtl433Decode, rtl433Decoders, rtl433Info } from './rtl433';
import { channelStats, decodeI2c, decodeSpi, decodeUart, guessBuses, readLogic } from '../src/core/logic';
import { logicEvidence } from '../src/features/start/logicEvidence';
import { sigrokDecode, sigrokDecoders, sigrokInfo } from './sigrok';
import { attrNames, fmtWhen, ntfsKind, openNtfs, REASONS, reasonNames, type NtfsStudy } from '../src/core/ntfs';
import { ntfsEvidence } from '../src/features/start/ntfsEvidence';
import { buildGraph, compareGraphs, explainFunctions } from '../src/core/jsapp';
import { compareSourceToMap, restoreSources } from '../src/core/jsrestore';
import { generatedPositionsFor, mapReference, originalPositionFor, parseSourceMap, summariseMap, type SourceMap } from '../src/core/sourcemap';
import { jsAppEvidence } from '../src/features/start/jsAppEvidence';
import { collectJs } from './jsfiles';
import { named, Zip } from '../src/core/zip';
import { compare } from './compare';
import { scanFirmware } from '../src/core/firmware';
import { compressionAt } from '../src/core/kernelImage';
import { firmwareEvidence } from '../src/features/start/firmwareEvidence';
import { extractFirmware } from './firmwareExtract';
import { readCoreDumpFromDisk } from './crashDump';
import { gdbSessions } from './gdbSession';
import { rizinDebugSessions } from './rizinDebug';
import { compareRuns, listRuns, loadRun, parseSteps, recordRun, type RecordedRun } from './recordedRun';
import { compareWalkthroughs, desktopPictures, listDesktopApps, listWalkthroughs, loadWalkthrough, parseUiSteps, readDesktopUi, recordWalkthrough, stepText, uiTreeText, type Walkthrough } from './desktopUi';
import { fridaPcSessions, parseFridaHooks, type FridaHook, type FridaPcEvent } from './fridaPc';
export { parseFridaHooks };

/** GDB debugger sessions: begin (load, stop points, optionally start), one action or command, show, end. */
export async function gdbBegin(path: string, opts: { args?: string[]; start?: 'first' | 'main' | 'run' | 'no'; breakpoints?: (string | number)[]; confirmed?: boolean; script?: string }) {
  const start = opts.start ?? 'main';
  if (start !== 'no' && !opts.confirmed) throw new Error('Starting the program runs its code on this computer. Set i_understand_this_runs_the_program to true (CLI: --yes-run-it), or use start "no" to load it without running.');
  const s = await gdbSessions.begin(resolve(path), opts.args ?? [], start, opts.breakpoints ?? []);
  const first = { ...(s.status.state === 'stopped' ? { backtrace: await s.backtrace(16), disassembly: await s.disassemble(12) } : {}) };
  if (opts.script) {
    // one-shot: run the commands (separated by ";"), then end the session
    const scriptOutput: string[] = [];
    for (const c of opts.script.split(';').map((x) => x.trim()).filter(Boolean)) { const r = await s.command(c, 10000); scriptOutput.push(`(gdb) ${c}`, ...(r.output ? [r.output] : []), ...(r.error ? [`error: ${r.error}`] : [])); }
    const status = { ...s.status }; await s.end();
    return { report: { session: s.id, ...status, scriptOutput }, evidence: [] };
  }
  return { report: { session: s.id, ...s.status, ...first }, evidence: [] };
}
export async function gdbCommand(id: string, a: { command?: string; action?: string; where?: string; address?: string; length?: number; wait_ms?: number; confirmed?: boolean }) {
  const s = gdbSessions.get(id);
  const startsCode = (c?: string) => !!c && /^(r|run|start|starti|c|continue|s|step|n|next|si|stepi|ni|nexti|finish|fin|until|u|advance|jump|call|print\s+\w+\s*\()/.test(c.trim());
  if ((startsCode(a.command) || ['continue', 'step', 'next', 'stepi', 'finish'].includes(a.action ?? '')) && s.status.state === 'not started' && !a.confirmed) throw new Error('This starts the program, which runs its code. Set i_understand_this_runs_the_program to true.');
  let result: unknown;
  switch (a.action ?? (a.command ? 'command' : 'status')) {
    case 'command': result = await s.command(a.command ?? '', a.wait_ms ?? 5000); break;
    case 'continue': case 'step': case 'next': case 'stepi': case 'finish': result = await s.command(a.action!, a.wait_ms ?? 5000); break;
    case 'break': { const w = a.where ?? ''; result = { breakpoints: await s.breakAt(/^0x[0-9a-f]+$/i.test(w) ? parseInt(w, 16) : w) }; break; }
    case 'registers': result = { registers: await s.registers() }; break;
    case 'memory': result = { memory: await s.memory(a.address ?? '$sp', a.length ?? 64) }; break;
    case 'backtrace': result = { backtrace: await s.backtrace() }; break;
    case 'disassemble': result = { disassembly: await s.disassemble() }; break;
    case 'status': result = {}; break;
    default: throw new Error(`Unknown action "${a.action}". Use command, continue, step, next, stepi, finish, break, registers, memory, backtrace, disassemble or status.`);
  }
  return { report: { session: id, result, status: s.status }, evidence: [] };
}
export function gdbShow(id?: string) { return { report: id ? gdbSessions.get(id).status : gdbSessions.all().map((s) => s.status), evidence: [] }; }
export async function gdbEnd(id: string) { return { report: await gdbSessions.get(id).end(), evidence: [] }; }

/** Rizin debugger sessions (rizin -d): begin, one action or command, show, end. Rizin starts the process when it loads it. */
export async function rizinDebugBegin(path: string, opts: { args?: string[]; start?: 'first' | 'main' | 'run'; breakpoints?: (string | number)[]; confirmed?: boolean; script?: string }) {
  if (!opts.confirmed) throw new Error('Rizin starts the program to debug it, so its code runs on this computer. Set i_understand_this_runs_the_program to true (CLI: --yes-run-it).');
  const s = await rizinDebugSessions.begin(resolve(path), opts.args ?? [], opts.start ?? 'main', opts.breakpoints ?? []);
  const view = s.status.state === 'stopped' ? { backtrace: await s.backtrace(16), disassembly: await s.disassemble(12) } : {};
  if (opts.script) {
    const scriptOutput: string[] = [];
    for (const c of opts.script.split(';').map((x) => x.trim()).filter(Boolean)) {
      try { const r = await s.command(c); scriptOutput.push(`[rizin] ${c}`, ...(r.output.trim() ? [r.output.trimEnd()] : []), ...(r.messages ? [r.messages] : [])); }
      catch (e) { scriptOutput.push(`[rizin] ${c}`, `error: ${e instanceof Error ? e.message : String(e)}`); break; }
    }
    const status = { ...s.status }; await s.end();
    return { report: { session: s.id, ...status, scriptOutput }, evidence: [] };
  }
  return { report: { session: s.id, ...s.status, ...view }, evidence: [] };
}
export async function rizinDebugCommand(id: string, a: { command?: string; action?: string; where?: string; address?: string; length?: number }) {
  const s = rizinDebugSessions.get(id);
  let result: unknown;
  switch (a.action ?? (a.command ? 'command' : 'status')) {
    case 'command': result = await s.command(a.command ?? ''); break;
    case 'continue': case 'stepi': case 'over': case 'finish': result = await s.action(a.action as 'continue'); break;
    case 'break': { const w = a.where ?? ''; result = { breakpoint: await s.breakAt(/^0x[0-9a-f]+$/i.test(w) ? parseInt(w, 16) : w) }; break; }
    case 'registers': result = { registers: await s.registers() }; break;
    case 'memory': { const regs = await s.registers(); const sp = regs.find((r) => r.name === 'rsp' || r.name === 'sp' || r.name === 'esp')?.value; result = { memory: await s.memory(a.address ?? sp ?? '0x0', a.length ?? 64) }; break; }
    case 'backtrace': result = { backtrace: await s.backtrace() }; break;
    case 'disassemble': result = { disassembly: await s.disassemble() }; break;
    case 'maps': result = { maps: await s.maps() }; break;
    case 'status': result = {}; break;
    default: throw new Error(`Unknown action "${a.action}". Use command, continue, stepi, over, finish, break, registers, memory, backtrace, disassemble, maps or status.`);
  }
  return { report: { session: id, result, status: s.status }, evidence: [] };
}
export function rizinDebugShow(id?: string) { return { report: id ? rizinDebugSessions.get(id).status : rizinDebugSessions.all().map((s) => s.status), evidence: [] }; }
async function fridaPcNew() {
  const t = await fridaTools();
  if (!t.python || !t.frida) throw new Error('Frida for Python is needed (pipx install frida-tools, or pip install frida).');
  return fridaPcSessions.create(t.python, dirname(fridaResources().runner));
}
async function fridaPcEvidence(path: string | undefined, events: FridaPcEvent[]): Promise<Evidence[]> {
  if (!path || !events.length) return [];
  const ref = (await identify(path)).ref;
  return events.map((e) => { const at = e.stack[0]; const where = e.codeView ? ` (function at Code view ${e.codeView})` : at ? ` from ${at.codeView ? `Code view ${at.codeView}` : `${at.module ?? '?'}${at.symbol ? ` ${at.symbol}` : ''}`}` : '';
    return makeEvidence(ref, 'runtime', `${e.kind}: ${e.api} ${e.detail} ×${e.count}, first at ${(e.first / 1000).toFixed(1)} s${where}`, 'Frida on this computer (File Lens PC trace)'); });
}
export async function fridaPcBegin(o: { path?: string; pid?: number; args?: string[]; hooks?: FridaHook[]; watch?: boolean; script?: string; seconds?: number; confirmed?: boolean }) {
  if (!o.confirmed) throw new Error(o.pid ? 'Attaching Frida changes a running program (its code is hooked). Set i_understand_this_runs_the_program to true (CLI: --yes-run-it).' : 'Frida starts the program, so its code runs on this computer. Set i_understand_this_runs_the_program to true (CLI: --yes-run-it).');
  const s = await fridaPcNew();
  try {
    if (o.pid) await s.attach(o.pid, { watch: o.watch, hooks: o.hooks }); else await s.spawnProgram(resolve(o.path ?? ''), o.args ?? [], { watch: o.watch, hooks: o.hooks });
    if (o.script) await s.loadScript(o.script);
  } catch (e) { await s.end(); throw e; }
  if (o.seconds !== undefined) {
    // one-shot: watch for this long (or until the program ends), then end
    await s.waitEnd(Math.min(600, Math.max(0, o.seconds)) * 1000);
    const st = await s.end();
    return { report: { session: s.id, ...st }, evidence: await fridaPcEvidence(st.program, st.events) };
  }
  await new Promise((r) => setTimeout(r, 300)); await s.flush();
  return { report: { session: s.id, ...s.status }, evidence: [] };
}
export async function fridaPcCommand(id: string | undefined, a: { action?: string; script?: string; script_id?: string; method?: string; args?: unknown[] }) {
  if (a.action === 'processes' || a.action === 'devices') {
    const s = id ? fridaPcSessions.get(id) : await fridaPcNew();
    try { return { report: a.action === 'processes' ? { processes: await s.processes() } : { devices: await s.devices() }, evidence: [] }; } finally { if (!id) await s.end(); }
  }
  if (!id) throw new Error('session is required.');
  const s = fridaPcSessions.get(id);
  let result: unknown;
  switch (a.action ?? 'status') {
    case 'load_script': result = { script_id: await s.loadScript(a.script ?? '') }; break;
    case 'unload_script': await s.unloadScript(a.script_id ?? ''); result = { unloaded: a.script_id }; break;
    case 'call': result = { result: await s.call(a.script_id ?? '', a.method ?? '', a.args ?? []) }; break;
    case 'status': await s.flush(); result = {}; break;
    default: throw new Error(`Unknown action "${a.action}". Use status, load_script, unload_script, call, processes or devices.`);
  }
  return { report: { session: s.id, result, status: s.status }, evidence: [] };
}
export async function fridaPcShow(id?: string) {
  const list = id ? [fridaPcSessions.get(id)] : fridaPcSessions.all();
  for (const s of list) await s.flush();
  return { report: id ? list[0].status : list.map((s) => s.status), evidence: [] };
}
export async function fridaPcEnd(id: string) { const st = await fridaPcSessions.get(id).end(); return { report: st, evidence: await fridaPcEvidence(st.program, st.events) }; }

/** Recorded runs: run in the sandbox under a terminal with scripted input; list, show and compare saved runs. */
async function runEvidence(r: RecordedRun): Promise<Evidence[]> {
  const ref = (await identify(r.program)).ref, src = `recorded run ${r.id} (sandbox, terminal ${r.cols}×${r.rows})`;
  const ev = [makeEvidence(ref, 'runtime', `Run ${r.args.length ? `with ${r.args.join(' ')} ` : ''}after ${r.steps.length} step(s) (${r.steps.filter((s) => s.result.ok).length} succeeded): ${r.timedOut ? 'stopped at the time limit' : r.signal ? `killed by ${r.signal}` : `exit code ${r.exitCode}`}; last screen line "${r.screen.at(-1) ?? ''}"`, src)];
  for (const f of r.files) ev.push(makeEvidence(ref, 'runtime', `File ${f.change}: ${f.path}${f.size !== undefined ? ` (${f.size} bytes, sha256 ${f.sha256?.slice(0, 16)}…)` : ''}`, src));
  for (const e of r.activity.executed.slice(1)) ev.push(makeEvidence(ref, 'runtime', `Started a program: ${e.target}`, `${src}; strace`));
  for (const e of r.activity.network) ev.push(makeEvidence(ref, 'runtime', `Network: ${e.call} ${e.target} (${e.result}${e.error ? `: ${e.error}` : ''})`, `${src}; strace`));
  for (const c of r.windows?.registry ?? []) ev.push(makeEvidence(ref, 'runtime', `Registry ${c.change}: ${c.key}${c.value ? ` "${c.value}"` : ''}${c.after !== undefined ? ` = ${c.after}` : ''}`, `${src}; ${r.windows!.wine}`));
  if (r.windows?.dlls.length) ev.push(makeEvidence(ref, 'runtime', `Windows DLLs loaded: ${r.windows.dlls.join(', ')}`, `${src}; strace`));
  return ev;
}
export async function recordedRun(path: string, o: { args?: string[]; steps?: unknown; seconds?: number; cols?: number; rows?: number; allowNetwork?: boolean; inputFiles?: string[]; name?: string; confirmed?: boolean }) {
  if (!o.confirmed) throw new Error('This runs the program (in the sandbox). Set i_understand_this_runs_the_program to true (CLI: --yes-run-it).');
  const r = await recordRun(path, { args: o.args, steps: parseSteps(o.steps), seconds: o.seconds, cols: o.cols, rows: o.rows, allowNetwork: o.allowNetwork, inputFiles: o.inputFiles, name: o.name });
  const { transcript, ...rest } = r;
  return { report: { ...rest, transcript: transcript.slice(-8000) }, evidence: await runEvidence(r) };
}
export function recordedRuns() { return { report: { runs: listRuns() }, evidence: [] }; }
export function recordedRunShow(id: string) { return { report: loadRun(id), evidence: [] }; }
export function recordedRunsCompare(a: string, b: string) { return { report: compareRuns(loadRun(a), loadRun(b)), evidence: [] }; }

/** Desktop programs' windows (AT-SPI): list, read a running one, walkthroughs in the sandbox, compare. */
export async function desktopApps() { return { report: { apps: await listDesktopApps() }, evidence: [] }; }
export async function desktopWindows(pid: number, o: { picturesDir?: string; maxNodes?: number } = {}) {
  const t = await readDesktopUi(pid, o.maxNodes ?? 4000);
  const pictures = o.picturesDir ? await desktopPictures(pid, o.picturesDir) : [];
  const count = t.apps.reduce((k, a) => k + a.nodes.length, 0);
  return { report: { ...t, count, text: uiTreeText(t), pictures }, evidence: [] };
}
async function walkthroughEvidence(w: Walkthrough): Promise<Evidence[]> {
  const ref = (await identify(w.program)).ref, src = `desktop walkthrough ${w.id} (sandbox; accessibility interface)`;
  const ev = [makeEvidence(ref, 'runtime', `Walkthrough: ${w.steps.length} step(s), ${w.steps.filter((s) => s.result.ok).length} succeeded; ${w.after.apps.reduce((k, a) => k + a.nodes.length, 0)} window parts at the end; ${w.stillRunning ? 'still running at the end (stopped by File Lens)' : w.signal ? `killed by ${w.signal}` : `exit code ${w.exitCode}`}${w.note ? `; ${w.note}` : ''}`, src)];
  w.steps.forEach((s, i) => { if (s.press !== undefined || s.set_text !== undefined || s.wait_for !== undefined) ev.push(makeEvidence(ref, 'runtime', `Step ${i + 1} "${stepText(s)}": ${s.result.ok ? 'done' : 'failed'}${s.result.note ? ` (${s.result.note})` : ''}`, src)); });
  for (const c of w.changes.slice(0, 200)) ev.push(makeEvidence(ref, 'runtime', `Window ${c.kind}: ${c.role}${c.name ? ` "${c.name}"` : ''}${c.what ? `: ${c.what}` : ''}`, src));
  for (const f of w.files) ev.push(makeEvidence(ref, 'runtime', `File ${f.change}: ${f.path}${f.size !== undefined ? ` (${f.size} bytes, sha256 ${f.sha256?.slice(0, 16)}…)` : ''}`, src));
  return ev;
}
export async function desktopWalkthrough(path: string, o: { args?: string[]; steps?: unknown; seconds?: number; allowNetwork?: boolean; name?: string; confirmed?: boolean }) {
  if (!o.confirmed) throw new Error('This runs the program (in the sandbox, with its windows on your screen). Set i_understand_this_runs_the_program to true (CLI: --yes-run-it).');
  const w = await recordWalkthrough(path, { args: o.args, steps: parseUiSteps(o.steps), seconds: o.seconds, allowNetwork: o.allowNetwork, name: o.name });
  return { report: { ...w, before: uiTreeText(w.before), after: uiTreeText(w.after) }, evidence: await walkthroughEvidence(w) };
}
export function walkthroughs() { return { report: { walkthroughs: listWalkthroughs() }, evidence: [] }; }
export function walkthroughShow(id: string) { const w = loadWalkthrough(id); return { report: { ...w, before: uiTreeText(w.before), after: uiTreeText(w.after) }, evidence: [] }; }
export function walkthroughsCompare(a: string, b: string) { return { report: compareWalkthroughs(loadWalkthrough(a), loadWalkthrough(b)), evidence: [] }; }

export async function rizinDebugEnd(id: string) { await rizinDebugSessions.get(id).end(); return { report: { ended: id }, evidence: [] }; }
import { crashDumpEvidence } from '../src/features/start/crashDumpEvidence';
import { hex64 } from '../src/core/coreDump';

/** Crash dump (ELF core): reason, process, every thread's registers and call chain (own DWARF unwinder), modules. */
export async function crashDump(path: string, threadLimit = 64) {
  const o = await identify(path);
  const c = readCoreDumpFromDisk(path);
  const threads = c.threads.slice(0, threadLimit).map((t) => ({ ...t, siginfo: undefined, registers: Object.fromEntries(t.registers.map(([k, v]) => [k, hex64(v, c.bits)])), frames: t.frames.map((f) => ({ ...f, pc: hex64(f.pc, c.bits), sp: hex64(f.sp, c.bits) })) }));
  return { target: o.ref, report: { ...c, threads, threadCount: c.threads.length }, evidence: [...o.evidence, ...crashDumpEvidence(o.ref, c)] };
}
export { extractFirmware };
import { kernelModuleEvidence } from '../src/features/start/kernelModuleEvidence';
import { elfInternalsEvidence } from '../src/features/start/elfInternalsEvidence';
import { NeedMoreBytes, readModel, readSafetensors } from '../src/core/model';
import { modelEvidence } from '../src/features/start/modelEvidence';
import { gpuEvidence } from '../src/features/start/gpuEvidence';
import { zstdDecompressSync, gunzipSync } from 'node:zlib';
import { v8CacheEvidence } from '../src/features/start/v8CacheEvidence';
import { beamEvidence } from '../src/features/start/beamEvidence';
import { readZip, readZipEntry } from '../electron/deeplens/plugins/zip-entries';
import { pycEvidence } from '../src/features/start/pycEvidence';
import { godotReport, godotEvidence, godotScript, godotExtract, godotPicture } from './godot';
import { writeFileSync as writePicture } from 'node:fs';
import { mkdirSync as mkdirOut, writeFileSync as writeOut } from 'node:fs';
import { programEvidence } from '../src/features/start/programEvidence';
import { linuxEvidence } from '../src/features/start/linuxEvidence';
import { parseApk } from '../src/features/apk-lens/lib/parseApk';
import { inspectElectronApp } from '../electron/electronInspect';
import { decompileType, findIlspy } from '../electron/ilspy';
import { androidSource, findVineflower, inspectJava as inspectJavaFile, javaSource as javaSourceOf } from '../electron/javaInspect';
import { runSandboxed } from '../electron/sandboxRun';
import * as Adb from '../electron/adb';
import { makeTraceableCopy, fridaTools, setFridaDir } from '../electron/fridaGadget';
import { inspectPdf as inspectPdfBytes } from '../src/core/pdf';
import { pdfEvidence } from '../src/features/start/pdfEvidence';
import { inspectOffice as inspectOfficeBytes } from '../src/core/office';
import { parseLnk } from '../src/core/lnk';
import { lnkEvidence, officeEvidence } from '../src/features/start/officeEvidence';
import { inspectWasm as inspectWasmBytes } from '../src/core/wasm';
import { wasmEvidence } from '../src/features/start/wasmEvidence';
import { electronEvidence } from '../src/features/start/electronEvidence';
import type { CodeOverview } from '../src/core/code';
import { exportBundle, importBundle, listBundles, verifyBundle as bundleVerifyRaw } from './envBundle';
import { compareFunctionSets } from '../src/core/fnCompare';
import { buildLedger, checkLedger, ledgerClaim, ledgerPath, ledgerShow, listLedgers, markLedger } from './ledger';
import { listRuntimeTargets, listWatches, loadWatch, watchesDir, watchRuntime } from './jsRuntime';
import { compareEndpoints, matchRuntimeCode, summariseWatch } from '../src/core/jsRuntime';
import { buildStandinFolder, showStandins, startStandin, stopStandins } from './standin';
import { answersFromHar, backendMarkdown, mapBackend } from '../src/core/backend';
import { capturesDir, compareSavedCaptures, compareScreenshotFiles, listCaptures, loadCapture } from './webCompare';
import { askedByTheSite } from '../src/core/website';
import { createHash } from 'node:crypto';

export const MAX_DEEP_BYTES = 1024 * 1024 * 1024;

export type Opened = { ref: TargetRef; triage: Triage; evidence: Evidence[]; entries?: string[]; /** Which exact file the fingerprint belongs to (stampOf). */ stamp?: string };

// ── Open targets: several at once, one active. "active" or a target id (t1, t2, …) can stand for a path. ──
type OpenTarget = { id: string; path: string; name: string; kind: TargetRef['kind']; sha256: string; size?: number; opened: string };
const openTargets = new Map<string, OpenTarget>(); let activeTarget: string | null = null; let nextTarget = 1;
function targetPath(path: string): string | null {
  const w = path.trim(); if (w === 'active') { if (!activeTarget) throw new Error('No target is active: open one with filelens_open.'); return openTargets.get(activeTarget)!.path; }
  return /^t\d+$/.test(w) ? (openTargets.get(w)?.path ?? (() => { throw new Error(`No open target ${w} (see filelens_targets).`); })()) : null;
}
function absolute(path: string): string {
  if (typeof path !== 'string' || !path.trim()) throw new Error('A path is required.');
  const byId = targetPath(path); if (byId) return byId;
  const p = isAbsolute(path) ? path : resolve(process.cwd(), path);
  if (!existsSync(p)) throw new Error(`Not found: ${p}`);
  return p;
}

function triageEvidence(ref: TargetRef, triage: Triage, source: string): Evidence[] {
  return [makeEvidence(ref, 'triage', `Identified as: ${triage.label}`, source, 'derived'), ...triage.facts.filter((f) => f.value !== NOT_LOOKED_AT.value).map((f) => makeEvidence(ref, 'triage', `${f.label}: ${f.value}`, source))];
}

/** What is this file, folder or website? */
export async function identify(target: string): Promise<Opened> {
  if (/^https?:\/\//i.test(target)) {
    const w = await inspectUrl(target, { clean: cleanRoomOn() });
    const ref: TargetRef = { name: w.finalUrl, kind: 'website', sha256: w.sha256, size: w.bytes, path: w.finalUrl };
    const triage = identifyWebsite(w);
    return { ref, triage, evidence: triageEvidence(ref, triage, `HTTP response from ${w.finalUrl}`) };
  }
  const clean = cleanRoomOn(), x = await inspectPath(absolute(target), clean);
  if (x.kind === 'folder') {
    const ref: TargetRef = { name: x.name, kind: 'folder', sha256: x.sha256, path: x.path };
    const all = identifyFolder({ name: x.name, entries: x.entries }), triage = clean ? fromOutside(all, 'folder') : all;
    return { ref, triage, evidence: triageEvidence(ref, triage, `folder listing (${x.entries.length} items${x.truncated ? ', truncated' : ''})`), entries: x.entries };
  }
  const ref: TargetRef = { name: x.name, kind: 'file', sha256: x.sha256, size: x.size, path: x.path };
  if ('outside' in x) return { ref, stamp: x.stamp, triage: x.outside, evidence: triageEvidence(ref, x.outside, 'file header (first 64 KiB)') };
  const triage = identifyFile({ name: x.name, size: x.size, head: new Uint8Array(x.head), tail: x.tail && new Uint8Array(x.tail), zipEntries: x.zipEntries });
  return { ref, stamp: x.stamp, triage, evidence: triageEvidence(ref, triage, x.zipEntries ? 'file header and ZIP central directory' : 'file header (first 64 KiB)') };
}

function readWhole(ref: TargetRef): Uint8Array {
  if (!ref.path) throw new Error('No file path.');
  if ((ref.size ?? statSync(ref.path).size) > MAX_DEEP_BYTES) throw new Error('The file is over 1 GB; deep inspection is limited to 1 GB.');
  return new Uint8Array(readFileSync(ref.path));
}

/** Windows (PE) or Linux (ELF) program: headers, protections, signature, imports, findings. */
export async function inspectProgram(path: string) {
  const o = await identify(path);
  const b = readWhole(o.ref);
  if (o.triage.kind.startsWith('pe-') || o.triage.kind.startsWith('dotnet-')) {
    const report = inspectPe(b);
    const signature = await verifyAuthenticode(b, report.signatureLayout);
    const findings = programFindings(report, signature);
    const { icon: _icon, signatureLayout: _layout, dotnetMeta, ...rest } = report;
    void _icon; void _layout;
    const dotnet = dotnetMeta && {
      runtime: dotnetMeta.runtime, assembly: dotnetMeta.assembly, references: dotnetMeta.references, types: dotnetMeta.types.length, methods: dotnetMeta.methodCount,
      pinvoke: dotnetMeta.pinvoke, resources: dotnetMeta.resources, userStrings: dotnetMeta.userStringCount, note: 'Use filelens_dotnet_types and filelens_dotnet_source for types and C# source.',
    };
    return { target: o.ref, kind: 'windows-program', report: { ...rest, exports: { ...rest.exports, table: undefined }, dotnet }, signature, findings, evidence: [...o.evidence, ...programEvidence(o.ref, report, signature, findings)] };
  }
  if (o.triage.kind.startsWith('elf-')) {
    const full = inspectElf(b); const { exportTable: _et, ...report } = full; void _et;
    const findings = elfFindings(full);
    return { target: o.ref, kind: 'linux-program', report, findings, evidence: [...o.evidence, ...linuxEvidence(o.ref, full, findings)] };
  }
  throw new Error(`Not a Windows or Linux program: ${o.triage.label}.`);
}

/** Rust program: compiler, crates and versions, cargo-auditable list, own source files (Windows or Linux). */
export async function inspectRustProgram(path: string) {
  const o = await identify(path);
  const b = readWhole(o.ref);
  const sections = o.triage.kind.startsWith('elf-') ? inspectElf(b).sections
    : (o.triage.kind.startsWith('pe-') || o.triage.kind.startsWith('dotnet-')) ? inspectPe(b).sections.map((s) => ({ name: s.name, offset: s.rawOffset, size: s.rawSize }))
      : [];
  const r = inspectRust(b, sections);
  if (!r.isRust) throw new Error(`No sign of Rust in ${o.ref.name} (${o.triage.label}).`);
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(o.ref, 'rust', obs, src, conf);
  const evidence = [...o.evidence];
  if (r.rustcVersion) evidence.push(ev(`Rust compiler: rustc ${r.rustcVersion}`, '"rustc version" text (.comment)'));
  for (const c of r.rustcCommits) evidence.push(ev(`Rust compiler commit ${c}`, '/rustc/<commit>/ source path in the file', 'derived'));
  if (r.auditable) for (const p of r.auditable.packages) evidence.push(ev(`Crate ${p.name} ${p.version} (${p.kind}, ${p.source}${p.root ? ', the program itself' : ''})`, '.dep-v0 cargo-auditable section'));
  for (const c of r.crates) evidence.push(ev(`Crate ${c.name} ${c.version} (${c.source})`, 'build path left in the file (~/.cargo/…/<crate>-<version>/)', 'derived'));
  for (const w of r.workspaceCrates) evidence.push(ev(`Program's own crate: ${w}`, 'own source paths (crates/<name>/src/…)', 'derived'));
  return { target: o.ref, report: r, evidence };
}

/** Go program: Go version, main module, dependencies with versions and checksums, build settings, and every function
 *  and source file from the function table (works on stripped programs). query filters the function list. */
export async function inspectGoProgram(path: string, query = '', limit = 500) {
  const o = await identify(path);
  const r = readGoBinary(readWhole(o.ref));
  if (!r.goVersion && !r.table) throw new Error(`No sign of Go in ${o.ref.name} (${o.triage.label}).`);
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(o.ref, 'go', obs, src, conf);
  const evidence = [...o.evidence];
  if (r.goVersion) evidence.push(ev(`Go version: ${r.goVersion}`, 'Go build information block ("\\xff Go buildinf:")'));
  if (r.path) evidence.push(ev(`Main package path: ${r.path}`, 'build information: path line'));
  if (r.main) evidence.push(ev(`Main module: ${r.main.path} ${r.main.version}`, 'build information: mod line'));
  for (const d of r.deps) evidence.push(ev(`Dependency ${d.path} ${d.version}${d.replacedBy ? ` (replaced by ${d.replacedBy.path} ${d.replacedBy.version})` : ''}`, 'build information: dep line'));
  for (const s of r.settings) evidence.push(ev(`Build setting ${s.key}=${s.value}`, 'build information: build line'));
  if (r.table) evidence.push(ev(`Function table (Go ${r.table.version}+ layout) at file offset 0x${r.table.at.toString(16)}: ${r.table.functions} functions, ${r.table.files} source files`, 'pclntab'));
  const q = query.toLowerCase();
  const functions = r.functions.filter((f) => !q || f.name.toLowerCase().includes(q));
  return { target: o.ref, report: { ...r, functions: functions.slice(0, limit), files: r.files }, functionsMatched: functions.length, evidence };
}

/** Firmware map: every recognised region (boot headers, kernels, file systems, device trees, compressed parts, programs,
 *  partition tables, U-Boot environment, certificates) with validated headers, nesting, entropy, CPU guess and version
 *  strings. A wholly compressed image (.img.gz etc.) is unpacked first. */
export async function firmwareMap(path: string, maxRegions = 500) {
  const o = await identify(path);
  let b: Uint8Array = readWhole(o.ref);
  let unpacked: string | undefined;
  const c = compressionAt(b);
  if (c && c !== 'lzma') { const u = await nodeUnpack(c, b); if (u) { b = u; unpacked = c; } }
  const m = scanFirmware(b, { maxRegions: 5000 });
  const step = Math.max(1, Math.ceil(m.entropy.values.length / 100));
  return {
    target: o.ref,
    report: { unpackedFrom: unpacked, size: m.size, regionCount: m.regions.length, regions: m.regions.slice(0, maxRegions), arch: m.arch, strings: m.strings, entropy: { blockSize: m.entropy.blockSize * step, values: m.entropy.values.filter((_, i) => i % step === 0) }, notes: m.notes },
    evidence: [...o.evidence, ...firmwareEvidence(o.ref, m, unpacked)],
  };
}

/** Flattened device tree (.dtb/.dtbo): summary (board, CPUs, memory, devices, aliases, overlay fragments and parameters)
 *  and the source (.dts) with &label references. query keeps only source lines containing it. */
/** Network captures (pcap / pcapng): File Lens's own decoder; tshark fields when installed. */
export async function inspectCapture(path: string, maxPackets = 200_000) {
  const o = await identify(path);
  const c = readCapture(readWhole(o.ref), { maxPackets });
  const s = summariseCapture(c);
  return { target: o.ref, report: { ...s, conversations: s.conversations.slice(0, 500), endpoints: s.endpoints.slice(0, 500), dns: s.dns.slice(0, 1000), conversationCount: s.conversations.length, endpointCount: s.endpoints.length }, evidence: [...o.evidence, ...captureEvidence(o.ref, c)] };
}
export async function capturePackets(path: string, filter = '', offset = 0, limit = 200) {
  const o = await identify(path);
  const c = readCapture(readWhole(o.ref));
  const hits = filterPackets(c, filter);
  const page = hits.slice(offset, offset + Math.min(5000, limit)).map(({ l4, ...p }) => { void l4; return { ...p, flowApp: p.flow ? c.flows[p.flow - 1].app : undefined }; });
  return { target: o.ref, report: { filter, matched: hits.length, offset, shown: page.length, packets: page }, evidence: [] };
}
export function captureTsharkFields(path: string, fields: string[], o: { filter?: string; decodeAs?: string[]; twoPass?: boolean; limit?: number }) { return { report: tsharkFields(path, fields, o), evidence: [] }; }
export function tsharkFieldCatalog(kind: 'protocols' | 'fields', query = '', protocol = '') { return { report: tsharkCatalog(kind, query, protocol), evidence: [] }; }
export function tsharkCheck() { return { report: tsharkInfo(), evidence: [] }; }

/** SQLite databases: File Lens's own reader (no SQL run); the -wal file beside it is read too. */
function sqliteOpen(path: string, ref: TargetRef, useWal: boolean) {
  const wal = existsSync(`${path}-wal`) ? readFileSync(`${path}-wal`) : undefined;
  return openSqlite(readWhole(ref), { wal: wal ? new Uint8Array(wal) : undefined, useWal });
}
export async function inspectSqlite(path: string, useWal = true) {
  const o = await identify(path);
  const db = sqliteOpen(path, o.ref, useWal); const counts = tableCounts(db); const freed = freedData(db);
  return { target: o.ref, report: { header: db.header, usingWal: db.usingWal, wal: db.wal, tables: counts, schema: db.schema.map(({ columns, ...s }) => ({ ...s, columns })), freePages: freed.freePages.length, deletedRowsReadable: freed.rows.length, notes: db.notes }, evidence: [...o.evidence, ...sqliteEvidence(o.ref, db, counts, freed)] };
}
export async function sqliteRows(path: string, table: string, o: { offset?: number; limit?: number; useWal?: boolean; contains?: string } = {}) {
  const t = await identify(path);
  const db = sqliteOpen(path, t.ref, o.useWal !== false);
  const all = tableRows(db, table, { offset: 0, limit: 10_000_000 });
  const q = o.contains?.toLowerCase();
  const hit = q ? all.rows.filter((r) => r.values.some((v) => showValue(v, 1_000_000).toLowerCase().includes(q))) : all.rows;
  const offset = o.offset ?? 0, limit = Math.min(5000, o.limit ?? 100);
  const page = hit.slice(offset, offset + limit).map((r) => ({ rowid: r.rowid === undefined ? undefined : String(r.rowid), values: Object.fromEntries(r.values.map((v, i) => [all.columns[i] ?? `column ${i + 1}`, showValue(v, 4000)])) }));
  return { target: t.ref, report: { table: all.table, columns: all.columns, withoutRowid: all.withoutRowid, total: all.total, matched: hit.length, offset, shown: page.length, usingWal: db.usingWal, rows: page }, evidence: [] };
}
export async function sqliteDeleted(path: string, limit = 500) {
  const t = await identify(path);
  const db = sqliteOpen(path, t.ref, true); const f = freedData(db, limit);
  return { target: t.ref, report: { trunkPages: f.trunkPages.length, freePages: f.freePages.length, rows: f.rows.map((r) => ({ page: r.page, rowid: String(r.rowid), likelyTable: r.table, values: r.values.map((v) => showValue(v, 400)) })), note: f.note }, evidence: [] };
}

/** Saved web traffic (HAR, mitmproxy, Fiddler SAZ, qlog, Playwright trace): read here, nothing contacted. */
const webDecoder: Decoder = (e, b, most) => {
  try { if (e === 'br') return new Uint8Array(zlib.brotliDecompressSync(b, { maxOutputLength: most })); const z = (zlib as unknown as { zstdDecompressSync?: (x: Uint8Array, o: { maxOutputLength: number }) => Buffer }).zstdDecompressSync; if (e === 'zstd' && z) return new Uint8Array(z(b, { maxOutputLength: most })); } catch { /* left as is */ }
  return undefined;
};
async function webRec(path: string) { const o = await identify(path); return { o, rec: await readWebRecording(readWhole(o.ref), o.ref.name, { decoder: webDecoder }) }; }
const webRow = (e: WebEntry, secrets: boolean) => ({ n: e.n, method: e.method, url: secrets ? e.url : maskUrl(e.url), status: e.status, error: e.error, kind: e.protocol, mime: e.resBody?.mime, size: e.resBody?.size, time: e.time === undefined ? undefined : Math.round(e.time * 10) / 10, start: e.start === undefined ? undefined : new Date(e.start).toISOString(), serverIp: e.serverIp, process: e.process });
export async function inspectWebRecording(path: string) {
  const { o, rec } = await webRec(path); const s = summariseRecording(rec);
  return { target: o.ref, report: { ...s, notRead: rec.unread, from: s.from === undefined ? undefined : new Date(s.from).toISOString(), to: s.to === undefined ? undefined : new Date(s.to).toISOString(), api: apiSurface(rec.entries).map(({ entries, ...r }) => ({ ...r, avgTime: r.avgTime === undefined ? undefined : Math.round(r.avgTime), entries: entries.slice(0, 20) })), quic: rec.quic, trace: rec.trace, actions: rec.actions?.map(({ source, ...a }) => ({ ...a, start: a.start === undefined ? undefined : new Date(a.start).toISOString(), end: undefined, source })), console: rec.console?.slice(0, 500) }, evidence: [...o.evidence, ...webRecordingEvidence(o.ref, rec)] };
}
export async function webRecordingRequests(path: string, o: { filter?: string; offset?: number; limit?: number; showSecrets?: boolean } = {}) {
  const { o: t, rec } = await webRec(path); const hit = filterEntries(rec.entries, o.filter ?? ''); const off = o.offset ?? 0, lim = Math.min(2000, o.limit ?? 100);
  return { target: t.ref, report: { total: rec.entries.length, matched: hit.length, offset: off, requests: hit.slice(off, off + lim).map((e) => webRow(e, !!o.showSecrets)), notRead: rec.unread }, evidence: [] };
}
export async function webRecordingRequest(path: string, n: number, o: { showSecrets?: boolean; maxBody?: number } = {}) {
  const { o: t, rec } = await webRec(path); const e = rec.entries.find((x) => x.n === n); if (!e) throw new Error(`No request ${n}; the recording has ${rec.entries.length}.`);
  const h = (x: [string, string][]) => x.map(([k, v]) => [k, o.showSecrets ? v : maskHeader(k, v)]);
  const body = (b?: typeof e.resBody) => (b ? { size: b.size, wireSize: b.wireSize, mime: b.mime, note: b.note, resource: b.sha1, content: showBody(b, o.maxBody ?? 20000) } : undefined);
  return { target: t.ref, report: { ...webRow(e, !!o.showSecrets), source: e.source, httpVersion: e.httpVersion, statusText: e.statusText, timings: e.timings, clientIp: e.clientIp, resourceType: e.resourceType, page: e.page, query: h(e.query), requestHeaders: h(e.reqHeaders), responseHeaders: h(e.resHeaders), requestBody: body(e.reqBody), responseBody: body(e.resBody), messages: e.messages?.slice(0, 500), producer: e.producer }, evidence: [] };
}

/** Radio recordings: File Lens's own reading of the signal, plus rtl_433 (sandboxed) when installed. */
type RadioOpts = { format?: IqFormat; rate?: number; centerHz?: number };
function radioSetup(path: string, o: RadioOpts) {
  const sig = /\.sigmf-(meta|data)$/i.test(path);
  const info = sig ? iqFromSigmf(readFileSync(path.replace(/\.sigmf-(meta|data)$/i, '.sigmf-meta'), 'utf8')) : iqFromName(path);
  const dataPath = sig ? path.replace(/\.sigmf-(meta|data)$/i, '.sigmf-data') : path;
  const format = o.format ?? info.format, rate = o.rate ?? info.rate, centerHz = o.centerHz ?? info.centerHz;
  return { info, dataPath, format, rate, centerHz };
}
export async function inspectRadio(path: string, o: RadioOpts & { decode?: boolean } = {}) {
  const id = await identify(path); const s = radioSetup(path, o);
  if (!s.format || !s.rate) throw new Error('Say the sample format (cu8, cs8, cs16, cf32, am.s16, fm.s16) and the sample rate: the file name does not.');
  const r = analyseIq(new Uint8Array(readFileSync(s.dataPath)), { format: s.format, rate: s.rate, centerHz: s.centerHz });
  let rtl: ReturnType<typeof rtl433Decode> | undefined; let rtlNote: string | undefined;
  if (o.decode !== false && rtl433Info().rtl433) { try { rtl = rtl433Decode(s.dataPath, { format: s.format, rate: s.rate, centerHz: s.centerHz }); } catch (e) { rtlNote = (e as Error).message; } }
  else if (o.decode !== false) rtlNote = rtl433Info().note;
  const step = Math.max(1, Math.ceil(r.envelope.length / 200)); const envelope = r.envelope.filter((_, i) => i % step === 0);
  return { target: id.ref, report: { ...r, envelope, envelopeStep: r.envelopeStep * step, from: s.info.from, infoNotes: s.info.notes, rtl433: rtl ? { messages: rtl.messages, version: rtl.version } : undefined, rtl433Note: rtlNote }, evidence: [...id.evidence, ...radioEvidence(id.ref, s.info, r, rtl?.messages)] };
}
export async function radioDecode(path: string, o: RadioOpts & { decoders?: number[] | 'all'; flex?: string[]; analyze?: boolean } = {}) {
  const id = await identify(path); const s = radioSetup(path, o);
  return { target: id.ref, report: rtl433Decode(s.dataPath, { format: s.format, rate: s.rate, centerHz: s.centerHz, decoders: o.decoders, flex: o.flex, analyze: o.analyze }), evidence: [] };
}
export function radioDecoders(query = '') { return rtl433Decoders(query); }

/** What of a ZIP was not read, to stand beside a result that would otherwise look whole. */
const leftOut = (...read: { unread?: string[] }[]) => { const u = read.flatMap((x) => x.unread ?? []); return u.length ? { notRead: u } : {}; };
/** JavaScript read without running it: one script (with its .map), a .map, a folder, a ZIP or an app.asar. */
async function jsTarget(path: string, o: { packages?: boolean } = {}) {
  if (!isAbsolute(path) || !existsSync(path)) throw new Error(`${path}: give the full path of an existing file or folder.`);
  const id = await identify(path); const files = await collectJs(path, o);
  if (!files.scripts.length && !files.maps.length) throw new Error(['No JavaScript (.js, .mjs, .cjs) or source maps (.map) found here.', ...named(files.unread ?? [], 3)].join(' '));
  return { id, files, graph: buildGraph(files.scripts) };
}
type MapRead = { name: string; map: SourceMap } | { name: string; error: string };
const mapsOf = (f: { maps: { path: string; text: string }[] }) => f.maps.flatMap((m): MapRead[] => { try { return [{ name: m.path, map: parseSourceMap(m.text) }]; } catch (e) { return [{ name: m.path, error: (e as Error).message }]; } });
export async function inspectJsApp(path: string, o: { packages?: boolean } = {}) {
  const { id, files, graph: g } = await jsTarget(path, o);
  const maps = mapsOf(files); const ok = maps.filter((m): m is { name: string; map: SourceMap } => 'map' in m);
  const inline = files.scripts.flatMap((s) => { const r = mapReference(s.text); if (!r?.inline) return []; try { return [{ name: `${s.path} (inline)`, map: parseSourceMap(r.inline) }]; } catch { return []; } });
  const summaries = [...ok, ...inline].map((m) => ({ name: m.name, summary: summariseMap(m.map) }));
  return { target: id.ref, report: { input: files.kind, totals: g.totals, bundlers: g.bundlers, libraries: g.libraries, packages: g.packages, endpoints: g.endpoints.slice(0, 500), routes: g.routes, env: g.env, webmcp: g.webmcp,
    files: g.files.map((f) => ({ path: f.path, bytes: f.bytes, kind: f.kind, parsed: f.parsed, error: f.error, functions: f.functions.length, modules: f.modules.length, imports: f.imports.length, exports: [...f.exports.esm, ...f.exports.cjs].slice(0, 40), moduleExports: f.exports.moduleExports, sourceMap: f.sourceMap })).slice(0, 1000),
    sourceMaps: summaries.map((m) => ({ name: m.name, ...m.summary, ownPaths: m.summary.ownPaths.slice(0, 100) })), unreadableMaps: maps.filter((m) => 'error' in m), notes: [...files.notes, ...g.notes] },
    evidence: [...id.evidence, ...jsAppEvidence(id.ref, g, summaries)] };
}
export async function jsFunctions(path: string, query: string, o: { packages?: boolean } = {}) {
  const { id, files, graph } = await jsTarget(path, o); return { target: id.ref, report: { query, functions: explainFunctions(graph, query), notRead: files.unread }, evidence: [] };
}
export async function jsModules(path: string, file = '', o: { packages?: boolean } = {}) {
  const { id, files: read, graph } = await jsTarget(path, o); const fs = graph.files.filter((f) => !file || f.path.includes(file));
  // A website capture's scripts folder: each file's address is in MANIFEST.json, so imports resolve to addresses.
  const urls = new Map<string, string>(); const sha = new Map<string, string>();
  try { const man = JSON.parse(readFileSync(join(path, 'MANIFEST.json'), 'utf8')) as { scripts?: { url: string; file?: string; sha256?: string }[] }; for (const x of man.scripts ?? []) if (x.file) { urls.set(x.file.replace(/^scripts\//, ''), x.url); if (x.sha256) sha.set(x.file.replace(/^scripts\//, ''), x.sha256); } } catch { /* not a capture folder */ }
  const byUrl = new Map([...urls].map(([f, u]) => [u.split('#')[0], f]));
  const resolveImport = (from: string, spec: string) => { const base = urls.get(from); if (!base || !/^(\.{0,2}\/|https?:)/.test(spec)) return undefined; try { const u = new URL(spec, base).toString(); return { url: u, saved: byUrl.get(u) }; } catch { return undefined; } };
  return { target: id.ref, report: { capture: urls.size > 0, notRead: read.unread, files: fs.slice(0, 200).map((f) => ({ path: f.path, url: urls.get(f.path), sha256: sha.get(f.path), bundler: f.bundler, imports: f.imports.map((i) => ({ ...i, resolved: resolveImport(f.path, i.from) })), exports: f.exports, modules: f.modules.slice(0, 2000) })) }, evidence: [] };
}
/** Write readable files into a new folder (never an existing one). */
export async function jsRestore(path: string, out: string, o: { packages?: boolean } = {}) {
  if (!isAbsolute(out)) throw new Error('out must be a full path.'); if (existsSync(out)) throw new Error(`${out} already exists: give a new folder.`);
  const { id, files } = await jsTarget(path, o); const r = restoreSources(files.scripts, files.maps, { includePackages: o.packages });
  const root = resolve(out);
  for (const f of r.files) { const dest = resolve(root, f.path); if (!dest.startsWith(`${root}/`)) throw new Error(`Refused a path outside the folder: ${f.path}`); mkdirOut(dirname(dest), { recursive: true }); writeOut(dest, f.text); }
  mkdirOut(root, { recursive: true });
  const notes = [...(files.unread ?? []), ...r.notes];
  const manifest = { from: path, files: r.files.map((f) => ({ path: f.path, from: f.from, origin: f.origin, bytes: f.text.length })), missing: r.missing, notes };
  writeOut(join(root, 'MANIFEST.json'), JSON.stringify(manifest, null, 1));
  const by = (k: string) => r.files.filter((f) => f.from === k).length;
  return { target: id.ref, report: { folder: root, written: r.files.length, fromSourceMaps: by('source map'), fromModuleTables: by('module table'), scriptsAsIs: by('script'), missing: r.missing.length, notes, sample: r.files.slice(0, 40).map((f) => f.path) }, evidence: [] };
}
/** A generated position back to the original file (or an original line to generated positions). */
export async function jsLocate(path: string, o: { line: number; column?: number; source?: string; context?: number }) {
  const { id, files } = await jsTarget(path); const maps = mapsOf(files).filter((m): m is { name: string; map: SourceMap } => 'map' in m);
  const inline = files.scripts.map((s) => mapReference(s.text)?.inline).find(Boolean); if (inline) maps.unshift({ name: 'inline', map: parseSourceMap(inline) });
  if (!maps.length) throw new Error(['No source map for this script (no sourceMappingURL file next to it, no inline map, no <script>.map).', ...named(files.unread ?? [], 3)].join(' '));
  const m = maps[0];
  if (o.source) { const s = m.map.sources.find((x) => x.path.endsWith(o.source!) || x.url.endsWith(o.source!)); if (!s) throw new Error(`${o.source} is not in the source map.`); return { target: id.ref, report: { map: m.name, source: s.path, line: o.line, generated: generatedPositionsFor(m.map, s.index, o.line).slice(0, 200) }, evidence: [] }; }
  const pos = originalPositionFor(m.map, o.line, o.column ?? 0); if (!pos) return { target: id.ref, report: { map: m.name, found: false, note: 'Nothing in the map covers that position.' }, evidence: [] };
  const src = m.map.sources.find((s) => s.url === pos.source); const ctx = Math.min(20, o.context ?? 3);
  const around = src?.content?.split('\n').map((t, i) => ({ line: i + 1, text: t })).slice(Math.max(0, pos.line - 1 - ctx), pos.line + ctx);
  return { target: id.ref, report: { map: m.name, found: true, source: pos.source, path: pos.path, line: pos.line, column: pos.column, name: pos.name, generatedColumn: pos.generatedColumn, around }, evidence: [] };
}
export async function jsCompare(a: string, b: string, o: { packages?: boolean } = {}) {
  const x = await jsTarget(a, o), y = await jsTarget(b, o);
  const r = compareGraphs(x.graph, y.graph), left = leftOut(x.files, y.files);
  return { target: x.id.ref, report: { before: a, after: b, ...r, summary: left.notRead ? `Not everything was compared. ${r.summary}` : r.summary, ...left }, evidence: [] };
}
/** Saved website captures: list them, compare two (pages, requests, scripts, cookies, screenshots pixel by pixel), any two screenshots. */
/** The back end behind a saved website capture (servers, API calls and answers, outside companies, AI providers and models, prices); writes BACKEND.md. */
export function websiteBackend(ref: string) {
  const c = loadCapture(ref);
  const scripts: Array<{ file: string; text: string }> = []; let total = 0;
  for (const s of c.scripts) { if (!s.file || total > 120 * 1024 * 1024) continue; try { const t = readFileSync(join(c.folder, s.file), 'utf8'); total += t.length; scripts.push({ file: s.file, text: t }); } catch { /* not saved */ } }
  let answers: ReturnType<typeof answersFromHar> = [];
  // The recorded answers give each call's answer shape; a very large recording is skipped (it does not fit in memory).
  const har = c.network ? join(c.folder, c.network.file) : '';
  if (har && existsSync(har) && statSync(har).size < 400 * 1024 * 1024) try { answers = answersFromHar(JSON.parse(readFileSync(har, 'utf8')), c.startUrl); } catch { /* without answers */ }
  const map = mapBackend({ startUrl: c.startUrl, requests: c.requests, scripts, answers });
  const markdown = backendMarkdown(map); const file = join(c.folder, 'BACKEND.md'); writeFileSync(file, markdown);
  return { report: { file, apiCalls: map.api.length, aiModels: map.aiModels.length, services: map.services.length, answersRead: answers.length, map, markdown }, evidence: [] };
}
export function websiteCaptures() { return { report: { captures: listCaptures() }, evidence: [] }; }
export async function websiteCompare(a: string, b: string, o: { tolerance?: number; out?: string } = {}) {
  const r = compareSavedCaptures(a, b, o); const ref = (await identify(join(r.b.folder, 'capture.json'))).ref; const src = `website capture compare (${r.a.startUrl} ${r.a.startedAt} vs ${r.b.startUrl} ${r.b.startedAt})`;
  const ev = r.summary.map((s) => makeEvidence(ref, 'derived', s, src));
  for (const p of r.pages.changed) for (const c of p.changes) ev.push(makeEvidence(ref, 'observed', `${p.path}: ${c.what}${c.before !== undefined ? ` was "${c.before.slice(0, 120)}" now "${(c.after ?? '').slice(0, 120)}"` : ''}${c.added?.length ? ` +${c.added.length}` : ''}${c.removed?.length ? ` −${c.removed.length}` : ''}`, src));
  for (const s of r.screenshots) if (!s.report.identical) ev.push(makeEvidence(ref, 'observed', `${s.page} ${s.view} ${s.kind}: ${s.report.changed + s.report.extra} pixels differ (${(s.report.changedRatioAll * 100).toFixed(2)}%), ${s.report.regions.length} area(s)${s.report.shift ? `; content from y=${s.report.shift.fromY} moved ${s.report.shift.dy > 0 ? 'down' : 'up'} ${Math.abs(s.report.shift.dy)} px` : ''}`, `${src}; pixels`));
  return { target: ref, report: r, evidence: ev.slice(0, 400) };
}
/** Environment bundles: export, verify, import, list. */
export async function bundleExport(capture: string, o: { out?: string; name?: string; zip?: boolean } = {}) {
  const r = await exportBundle(capture, o); const ref = (await identify(join(r.folder, 'MANIFEST.json'))).ref;
  return { target: ref, report: r, evidence: [makeEvidence(ref, 'derived', `Environment bundle of ${r.site} (captured ${r.captured}): ${r.files} file(s), ${r.tasks} rebuild task(s), plays offline with run.py`, 'environment bundle export')] };
}
export async function bundleVerify(bundle: string) { const r = await bundleVerifyRaw(bundle); const { manifest: _m, ...rest } = r; void _m; return { report: rest, evidence: [] }; }
export async function bundleImport(bundle: string) { return { report: await importBundle(bundle), evidence: [] }; }
export function bundlesList() { return { report: { bundles: listBundles() }, evidence: [] }; }
/** Rebuild ledger: build, check a rebuild, mark by hand, coverage, claim check. */
export async function ledgerBuild(source: string, o: { name?: string } = {}) {
  const r = await buildLedger(source, o); const ref = (await identify(r.file)).ref; const src = `rebuild ledger from ${r.ledger.source.label}`;
  return { target: ref, report: { name: r.ledger.name, file: r.file, source: r.ledger.source, coverage: r.coverage }, evidence: [makeEvidence(ref, 'derived', `Rebuild ledger ${r.ledger.name}: ${r.coverage.inScope} item(s) a rebuild must match (${r.coverage.layers.map((x) => `${x.total} ${x.layer}`).join(', ')})`, src)] };
}
export async function ledgerCheckRebuild(ledger: string, rebuild: string) {
  const r = await checkLedger(ledger, rebuild); const ref = (await identify(r.file)).ref;
  return { target: ref, report: r, evidence: [makeEvidence(ref, 'derived', `Checked against ${rebuild}: ${r.proven} proven, ${r.failed} not found; ledger now ${r.coverage.percent}% proven (${r.coverage.proven} of ${r.coverage.inScope})`, 'rebuild ledger check')] };
}
export async function ledgerMarkItems(ledger: string, ids: string[], status: string, o: { reason?: string; evidence?: string } = {}) {
  if (!['open', 'proven', 'failed', 'out of scope'].includes(status)) throw new Error('status must be open, proven, failed or "out of scope".');
  return { report: markLedger(ledger, ids, status as 'open', o), evidence: [] };
}
export function ledgerShowOne(ledger: string) { return { report: ledgerShow(ledger), evidence: [] }; }
export function ledgersList() { return { report: { ledgers: listLedgers() }, evidence: [] }; }
export async function ledgerClaimCheck(ledger: string) {
  const r = ledgerClaim(ledger); const ref = (await identify(ledgerPath(ledger))).ref;
  return { target: ref, report: r, evidence: [makeEvidence(ref, 'derived', `Claim check of ${r.name}: ${r.verdict} (${r.coverage}% proven)`, 'rebuild claim check')] };
}
/** JavaScript while it runs: list inspectable targets, watch one, match what ran with the files, compare endpoints. */
export async function jsRuntimes(endpoint?: string) { return { report: await listRuntimeTargets(endpoint), evidence: [] }; }
export async function jsWatch(endpoint: string | undefined, o: { target?: string; seconds?: number; coverage?: boolean; onProgress?: (s: string) => void } = {}) {
  const w = await watchRuntime(endpoint, o); const ref = w.folder ? (await identify(join(w.folder, 'watch.json'))).ref : undefined; const src = `JavaScript watch of ${w.target.type} ${w.target.url || w.target.title} (${w.endpoint})`;
  const ev = ref ? [...summariseWatch(w).map((x) => makeEvidence(ref, 'runtime', x, src)),
    ...w.exceptions.slice(0, 40).map((x) => makeEvidence(ref, 'runtime', `Error at ${(x.at / 1000).toFixed(1)} s: ${x.text.split('\n')[0].slice(0, 200)}${x.where ? ` (${x.where})` : ''}`, src)),
    ...[...new Set(w.requests.map((r) => `${r.method} ${r.url.split('?')[0]}`))].slice(0, 80).map((r) => makeEvidence(ref, 'runtime', `Request: ${r}`, src)),
    ...w.websockets.slice(0, 20).map((x) => makeEvidence(ref, 'runtime', `WebSocket ${x.url}: ${x.sent} sent, ${x.received} received`, src))] : [];
  return { target: ref, report: { ...w, summary: summariseWatch(w) }, evidence: ev.slice(0, 300) };
}
export function jsWatches() { return { report: { watches: listWatches() }, evidence: [] }; }
export async function jsRuntimeMatch(watchRef: string, path: string) {
  const w = loadWatch(watchRef); const { id, files } = await jsTarget(path);
  const r = matchRuntimeCode(w, files.scripts.map((f) => ({ path: f.path, sha256: createHash('sha256').update(f.text).digest('hex') })));
  const src = `static files vs JavaScript watch ${w.started}`;
  const ev = [makeEvidence(id.ref, 'derived', `Of ${r.totals.files} file(s): ${r.totals.sameCode} ran with the same code, ${r.totals.differentCode} ran with different code, ${r.totals.notLoaded} not loaded during the watch; ${r.totals.onlyAtRuntime} script(s) only seen while it ran`, src),
    ...r.rows.filter((x) => x.status === 'different code').slice(0, 40).map((x) => makeEvidence(id.ref, 'observed', `${x.file} ran with different code (${x.runtimeUrl})`, src))];
  return { target: id.ref, report: { watch: { folder: w.folder, target: w.target, started: w.started }, ...r, ...leftOut(files) }, evidence: ev };
}
/** Addresses found in the code against requests made: from a watch, a website capture or a web recording. */
export async function endpointsCompare(path: string, observedRef: string) {
  const { id, files, graph } = await jsTarget(path); let observed: { method?: string; url: string }[]; let from: string, recorded: { unread?: string[] } = {};
  if (existsSync(join(observedRef, 'watch.json')) || observedRef.endsWith('watch.json') || existsSync(join(watchesDir(), observedRef, 'watch.json'))) { const w = loadWatch(observedRef); observed = w.requests; from = `watch ${w.started}`; }
  else if (existsSync(join(observedRef, 'capture.json')) || observedRef.endsWith('capture.json') || existsSync(join(capturesDir(), observedRef, 'capture.json'))) { const c = loadCapture(observedRef); observed = askedByTheSite(c.requests); from = `website capture ${c.startUrl} ${c.startedAt}`; }
  else { const { rec } = await webRec(observedRef); recorded = rec; observed = rec.entries.map((e) => ({ method: e.method, url: e.url })); from = `recording ${observedRef}`; }
  const r = compareEndpoints(graph.endpoints, observed); const src = `code endpoints vs ${from}`;
  const ev = [makeEvidence(id.ref, 'derived', `${r.totals.static} address(es) in the code: ${r.totals.confirmed} seen in use, ${r.totals.staticOnly} not seen; ${r.totals.observedOnly} request kind(s) not found in the code`, src),
    ...r.observedOnly.slice(0, 40).map((o) => makeEvidence(id.ref, 'observed', `Made but not in the code: ${o.request} ×${o.count}`, src))];
  return { target: id.ref, report: { from, ...r, ...leftOut(files, recorded) }, evidence: ev };
}
/** Stand-in servers: build from a recording or capture, start (answers on this computer only), show, stop. */
export async function standinBuild(ref: string, o: { out?: string; mainOrigin?: string } = {}) {
  const r = await buildStandinFolder(ref, o); const ref2 = (await identify(join(r.folder, 'standin.json'))).ref; const src = `stand-in built from ${r.source}`;
  const ev = [makeEvidence(ref2, 'derived', `Stand-in for ${r.mainOrigin}: ${r.answers} recorded answers on ${r.routes} routes from ${r.origins.length} site(s)${r.withoutBody ? `; ${r.withoutBody} without body` : ''}${r.skipped ? `; ${r.skipped} not playable` : ''}`, src)];
  for (const a of r.apiRoutes.slice(0, 60)) ev.push(makeEvidence(ref2, 'observed', `Route ${a.method} ${a.origin}${a.template}: ${a.answers} answer(s), status ${Object.entries(a.statuses).map(([k, v]) => `${k}×${v}`).join(' ')}`, src));
  return { target: ref2, report: r, evidence: ev };
}
export async function standinStart(ref: string, o: { port?: number; host?: string; rewrite?: boolean; cors?: boolean } = {}) {
  const r = await startStandin(ref, o); const ref2 = (await identify(join(r.folder, 'standin.json'))).ref;
  return { target: ref2, report: r, evidence: [makeEvidence(ref2, 'runtime', `Stand-in ${r.id} answering at ${r.url} for ${r.mainOrigin} (${r.answers} recorded answers)`, 'File Lens stand-in server')] };
}
export function standinShow(o: { id?: string; unanswered?: boolean; offset?: number; limit?: number } = {}) { return { report: { standins: showStandins(o) }, evidence: [] }; }
export async function standinStop(id?: string) { return { report: { stopped: await stopStandins(id) }, evidence: [] }; }
export async function screenshotsCompare(a: string, b: string, o: { tolerance?: number; out?: string } = {}) {
  if (!isAbsolute(a) || !isAbsolute(b)) throw new Error('Give the full paths of two PNG pictures.');
  const r = compareScreenshotFiles(a, b, o); const ref = (await identify(b)).ref;
  return { target: ref, report: r, evidence: [makeEvidence(ref, 'observed', r.identical ? `Pixel-identical to ${a}` : `${r.changed + r.extra} pixels differ from ${a} (${(r.changedRatioAll * 100).toFixed(3)}%; ${r.regions.length} area(s); largest channel change ${Math.max(r.maxDelta.r, r.maxDelta.g, r.maxDelta.b)})`, 'pixel comparison')] };
}
export async function jsSourceCompare(path: string, sourceFolder: string) {
  const { id, files } = await jsTarget(path); if (!isAbsolute(sourceFolder) || !statSync(sourceFolder).isDirectory()) throw new Error('source must be the full path of a folder.');
  const maps = mapsOf(files).filter((m): m is { name: string; map: SourceMap } => 'map' in m); if (!maps.length) throw new Error(['No source map to compare against.', ...named(files.unread ?? [], 3)].join(' '));
  const src: { path: string; text: string }[] = []; const walk = (d: string, depth: number) => { if (depth > 30 || src.length > 20000) return; for (const n of readdirSync(d)) { if (n === 'node_modules' || n === '.git') continue; const f = join(d, n); const l = statSync(f); if (l.isDirectory()) walk(f, depth + 1); else if (l.size < 5_000_000 && /\.(m?[jt]sx?|cjs|vue|svelte|css|scss)$/.test(n)) src.push({ path: f.slice(sourceFolder.length + 1), text: readFileSync(f, 'utf8') }); } }; walk(sourceFolder, 0);
  return { target: id.ref, report: maps.map((m) => ({ map: m.name, ...compareSourceToMap(src, m.map), ...leftOut(files) })), evidence: [] };
}

/** NTFS: a $MFT, a $J change journal (each may be paired with the other), or a volume image. */
async function loadNtfs(path: string, o: { mft?: string; journal?: string } = {}): Promise<{ id: Awaited<ReturnType<typeof identify>>; s: NtfsStudy }> {
  const id = await identify(path); const head = Buffer.alloc(65536); const fd = openSync(path, 'r');
  try {
    const n = readSync(fd, head, 0, 65536, 0); const kind = ntfsKind(new Uint8Array(head.subarray(0, n)), id.ref.name);
    if (!kind) throw new Error('Not an NTFS $MFT, change journal ($J) or NTFS volume image.');
    const extra = (p?: string) => { if (!p) return undefined; if (!isAbsolute(p) || !existsSync(p)) throw new Error(`${p}: give the full path of an existing file.`); return new Uint8Array(readFileSync(p)); };
    const read = (off: number, len: number) => { const b = Buffer.alloc(len); const got = readSync(fd, b, 0, len, off); return new Uint8Array(b.subarray(0, got)); };
    const s = await openNtfs(kind, { read, bytes: kind === 'image' ? undefined : readWhole(id.ref) }, { mft: extra(o.mft), usn: extra(o.journal) });
    return { id, s };
  } finally { closeSync(fd); }
}
const when = (t: { created?: number; modified?: number; mftModified?: number; accessed?: number }) => ({ created: fmtWhen(t.created), modified: fmtWhen(t.modified), recordChanged: fmtWhen(t.mftModified), accessed: fmtWhen(t.accessed) });
export async function inspectNtfs(path: string, o: { mft?: string; journal?: string } = {}) {
  const { id, s } = await loadNtfs(path, o); const m = s.mft;
  return { target: id.ref, report: { kind: s.kind, boot: s.boot, notes: s.notes,
    mft: m && { records: m.entries.length, recordSize: m.recordSize, files: m.entries.filter((e) => !e.dir).length, deleted: m.entries.filter((e) => !e.inUse).length, unreadable: m.bad, hiddenStreams: m.entries.filter((e) => e.streams.length && e.record > 26).slice(0, 50).map((e) => ({ path: e.path, streams: e.streams })), timesChanged: m.entries.filter((e) => e.notes.length).slice(0, 50).map((e) => ({ path: e.path, shown: fmtWhen(e.si.created), recorded: fmtWhen(e.fn.created) })) },
    journal: s.summary && { ...s.summary, from: fmtWhen(s.summary.from), to: fmtWhen(s.summary.to), renames: s.summary.renames.slice(0, 100).map((r) => ({ ...r, time: fmtWhen(r.time) })), skippedEmptyBytes: s.usnSkipped } },
    evidence: [...id.evidence, ...ntfsEvidence(id.ref, s)] };
}
export async function ntfsFiles(path: string, o: { query?: string; deletedOnly?: boolean; limit?: number; offset?: number; mft?: string; journal?: string } = {}) {
  const { id, s } = await loadNtfs(path, o); if (!s.mft) throw new Error('This file is a change journal: give mft (the $MFT of the same volume) to list files.');
  const q = (o.query ?? '').toLowerCase(); const all = s.mft.entries.filter((e) => (!o.deletedOnly || !e.inUse) && (!q || (e.path ?? '').toLowerCase().includes(q) || e.streams.some((x) => x.name.toLowerCase().includes(q))));
  const off = o.offset ?? 0, lim = Math.min(5000, o.limit ?? 200);
  return { target: id.ref, report: { total: all.length, offset: off, files: all.slice(off, off + lim).map((e) => ({ record: e.record, sequence: e.seq, path: e.path, folder: e.dir, deleted: !e.inUse, size: e.size, streams: e.streams, attributes: attrNames(e.attributes ?? 0), times: when(e.si), nameTimes: when(e.fn), names: e.names.length > 1 ? e.names : undefined, notes: e.notes.length ? e.notes : undefined })) }, evidence: [] };
}
export async function ntfsJournal(path: string, o: { query?: string; reason?: string; limit?: number; offset?: number; mft?: string; journal?: string } = {}) {
  const { id, s } = await loadNtfs(path, o); if (!s.usn) throw new Error('No change journal here: give journal (the $J of the same volume).');
  const bit = o.reason ? REASONS.find(([, n]) => n === o.reason!.toLowerCase())?.[0] : 0; if (bit === undefined) throw new Error(`reason is one of: ${REASONS.map(([, n]) => n).join(', ')}.`);
  const q = (o.query ?? '').toLowerCase(); const all = s.usn.filter((r) => (!bit || (r.reasons & bit) >>> 0 === bit) && (!q || (r.path ?? r.name).toLowerCase().includes(q)));
  const off = o.offset ?? 0, lim = Math.min(5000, o.limit ?? 200);
  return { target: id.ref, report: { total: all.length, offset: off, records: all.slice(off, off + lim).map((r) => ({ time: fmtWhen(r.time), usn: r.usn, version: r.version, path: r.path ?? r.name, file: r.file, parent: r.parent, reasons: reasonNames(r.reasons), attributes: attrNames(r.attributes), extents: r.extents, note: r.pathNote, offset: r.offset })) }, evidence: [] };
}

/** Logic-analyser recordings: File Lens's own reader and UART/I²C/SPI decoders; sigrok-cli for the rest when installed. */
export async function inspectLogic(path: string) {
  const id = await identify(path); const cap = await readLogic(readWhole(id.ref), id.ref.name);
  return { target: id.ref, report: { format: cap.format, rate: cap.rate, seconds: cap.seconds, meta: cap.meta, channels: channelStats(cap), analog: cap.analog, guesses: guessBuses(cap), notes: cap.notes, sigrok: sigrokInfo() }, evidence: [...id.evidence, ...logicEvidence(id.ref, cap)] };
}
export async function logicDecode(path: string, o: { decoder: string; channels?: Record<string, string>; baud?: number; mode?: number; parity?: 'none' | 'even' | 'odd'; bits?: number; stack?: string; annotations?: string; limit?: number }) {
  const id = await identify(path); const lim = Math.min(20000, o.limit ?? 500);
  if (o.decoder === 'sigrok') return { target: id.ref, report: sigrokDecode(path, o.stack ?? '', o.annotations ?? ''), evidence: [] };
  const cap = await readLogic(readWhole(id.ref), id.ref.name); const ch = o.channels ?? {};
  const pick = () => { const g = guessBuses(cap).find((x) => x.decoder === o.decoder); if (!g) throw new Error(`Say which channels: File Lens did not find ${o.decoder.toUpperCase()} by itself.`); return g.channels; };
  const c = Object.keys(ch).length ? ch : pick(), left = cap.unread ? { notRead: cap.unread } : {};
  if (o.decoder === 'uart') { const u = decodeUart(cap, { channel: c.rx ?? c.channel, baud: o.baud, parity: o.parity, bits: o.bits }); return { target: id.ref, report: { ...u, ...left, frames: u.frames.slice(0, lim), total: u.frames.length, errors: u.frames.filter((f) => f.error).length }, evidence: [] }; }
  if (o.decoder === 'i2c') { const x = decodeI2c(cap, { scl: c.scl, sda: c.sda }); return { target: id.ref, report: { ...x, ...left, frames: x.frames.slice(0, lim), total: x.frames.length }, evidence: [] }; }
  if (o.decoder === 'spi') { const x = decodeSpi(cap, { clk: c.clk, mosi: c.mosi, miso: c.miso, cs: c.cs, mode: o.mode, bits: o.bits }); return { target: id.ref, report: { ...x, ...left, frames: x.frames.slice(0, lim), total: x.frames.length }, evidence: [] }; }
  throw new Error('decoder is uart, i2c, spi, or sigrok (with stack).');
}
export function logicDecoders(id = '') {
  const own = [{ id: 'uart', name: 'UART (serial): rx; baud found by itself; bits, parity' }, { id: 'i2c', name: 'I²C: scl, sda; address, read/write, bytes, ACKs' }, { id: 'spi', name: 'SPI: clk, mosi, miso, cs; mode 0-3, bits, bit order' }];
  const info = sigrokInfo();
  return { own, sigrok: info.sigrokCli ? sigrokDecoders(id) : undefined, sigrokNote: info.note };
}

export async function inspectDeviceTree(path: string, query = '', maxLines = 4000) {
  const o = await identify(path);
  const t = readDeviceTree(readWhole(o.ref));
  const lines = toDts(t).split('\n');
  const q = query.toLowerCase();
  const picked = q ? lines.filter((l) => l.toLowerCase().includes(q)) : lines;
  return {
    target: o.ref,
    report: { header: t.header, overlay: t.overlay, nodes: t.nodeCount, properties: t.propCount, labels: t.labels.size, reservations: t.reservations.map((r) => ({ address: '0x' + r.address.toString(16), size: '0x' + r.size.toString(16) })), summary: summariseDt(t), source: picked.slice(0, maxLines).join('\n'), sourceLines: lines.length, shownLines: Math.min(picked.length, maxLines), notes: t.notes },
    evidence: [...o.evidence, ...deviceTreeEvidence(o.ref, t)],
  };
}

/** Linux kernel image (bzImage, ARM64 Image, zImage, vmlinux, compressed) or build config (.config, config.gz, configs.ko):
 *  header facts, the unpacked kernel's version banner (builder, compiler, date), embedded config with a security summary.
 *  query filters config options. */
export async function inspectKernelImage(path: string, query = '', limit = 500) {
  const o = await identify(path);
  const r = await readKernelImage(readWhole(o.ref), nodeUnpack);
  const q = query.toLowerCase();
  const config = r.config && { ...r.config, options: r.config.options.filter(([k, v]) => !q || k.toLowerCase().includes(q) || v.toLowerCase().includes(q)).slice(0, limit), optionCount: r.config.options.length };
  return { target: o.ref, report: { ...r, config }, evidence: [...o.evidence, ...kernelImageEvidence(o.ref, r)] };
}

/** Linux kernel module (.ko, .ko.zst, .ko.gz, .ko.xz): module info, parameters, device ids, exports with CRCs and
 *  namespaces, imports with CRCs, init/exit, signature. query filters exports/imports/aliases by name. */
export async function inspectKernelModule(path: string, query = '', limit = 500) {
  const o = await identify(path);
  let b: Uint8Array = readWhole(o.ref);
  if (b[0] === 0x28 && b[1] === 0xb5) b = new Uint8Array(zstdDecompressSync(b, { maxOutputLength: 1 << 30 }));
  else if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(gunzipSync(b, { maxOutputLength: 1 << 30 }));
  else if (b[0] === 0xfd && b[1] === 0x37) b = new Uint8Array(execFileSync('xz', ['-dc', path], { maxBuffer: 1 << 30 }));
  const r = readKernelModule(b);
  const q = query.toLowerCase();
  const f = <T extends { name: string }>(xs: T[]) => xs.filter((x) => !q || x.name.toLowerCase().includes(q)).slice(0, limit);
  return {
    target: o.ref,
    report: { ...r, exports: f(r.exports), imports: f(r.imports), aliases: r.aliases.filter((a) => !q || a.toLowerCase().includes(q)).slice(0, limit).map((a) => ({ alias: a, meaning: describeAlias(a) })), counts: { exports: r.exports.length, imports: r.imports.length, aliases: r.aliases.length } },
    evidence: [...o.evidence, ...kernelModuleEvidence(o.ref, r)],
  };
}

/** ELF notes (build id, ABI, properties, package metadata, probes, core-dump process info and mapped files) and unwind
 *  ranges from .eh_frame/.eh_frame_hdr. query filters functions by name or hex address. */
export async function inspectElfInternals(path: string, query = '', limit = 500) {
  const o = await identify(path);
  const r = readElfInternals(readWhole(o.ref));
  const q = query.toLowerCase();
  const fdes = (r.unwind?.fdes ?? []).filter((f) => !q || (f.name ?? '').toLowerCase().includes(q) || f.start.toString(16).includes(q.replace(/^0x/, '')));
  return { target: o.ref, report: { notes: r.notes, unwind: r.unwind && { ...r.unwind, fdes: fdes.slice(0, limit), fdeCount: r.unwind.fdes.length, matching: fdes.length } }, evidence: [...o.evidence, ...elfInternalsEvidence(o.ref, r)] };
}

/** Reads only the header of a model file (as many bytes as it needs). */
function readModelFile(p: string) {
  const fd = openSync(p, 'r');
  try {
    const size = fstatSync(fd).size;
    let n = Math.min(size, 4 * 1024 * 1024);
    for (;;) {
      const buf = Buffer.alloc(n); readSync(fd, buf, 0, n, 0);
      try { return readModel(new Uint8Array(buf.buffer, buf.byteOffset, n), size, p); } catch (e) {
        if (e instanceof NeedMoreBytes && e.bytes > n && e.bytes <= 1024 * 1024 * 1024) { n = Math.min(size, e.bytes); continue; }
        throw e;
      }
    }
  } finally { closeSync(fd); }
}

/** AI model file (GGUF, safetensors, or model.safetensors.index.json, whose shards next to it are read too): metadata,
 *  architecture, tokenizer, tensors (query filters by name or type) and byte-range checks. Header only, nothing run. */
export async function inspectModel(path: string, query = '', limit = 500) {
  const o = await identify(path);
  const r = readModelFile(o.ref.path!);
  if (r.format === 'safetensors-index' && r.shards) {
    // Fill in shapes, types and sizes from the shards beside the index.
    const dir = dirname(o.ref.path!), byName = new Map<string, ReturnType<typeof readSafetensors>['tensors'][number]>();
    for (const s of r.shards) {
      try { for (const t of readModelFile(join(dir, s.file)).tensors) byName.set(t.name, { ...t, file: s.file }); }
      catch (e) { r.notes.push(`${s.file}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    r.tensors = r.tensors.map((t) => byName.get(t.name) ?? t);
    r.params = r.tensors.reduce((a, t) => a + t.params, 0);
    const bytes = r.tensors.reduce((a, t) => a + (t.bytes ?? 0), 0);
    const total = Number(r.metadata.find((m) => m.key === 'total_size')?.value);
    r.summary.push(['Parameters', r.params.toLocaleString()]);
    r.checks.push({ ok: byName.size === r.tensors.length, text: `${byName.size} of ${r.tensors.length} tensors found in the shards` });
    if (!Number.isNaN(total)) r.checks.push({ ok: total === bytes, text: total === bytes ? `Shard tensors add up to total_size (${bytes.toLocaleString()} bytes)` : `Shard tensors add up to ${bytes.toLocaleString()} bytes, index says ${total.toLocaleString()}` });
  }
  const q = query.toLowerCase();
  const tensors = r.tensors.filter((t) => !q || t.name.toLowerCase().includes(q) || t.type.toLowerCase() === q);
  return { target: o.ref, report: { ...r, tensors: tensors.slice(0, limit), tensorCount: r.tensors.length, matching: tensors.length }, evidence: [...o.evidence, ...modelEvidence(o.ref, r)] };
}

/** GPU code (CUDA / HIP) in a program, library, .cubin, .fatbin, .ptx, AMDGPU code object or offload bundle: kernels
 *  with parameters and per-target resources, code objects, targets. query filters kernels; ptx returns one PTX text. */
export async function inspectGpuCode(path: string, query = '', limit = 300, ptx?: number) {
  const o = await identify(path);
  const r = await readGpuCode(readWhole(o.ref), (d) => zstdDecompressSync(d, { maxOutputLength: 256 * 1024 * 1024 }));
  const q = query.toLowerCase();
  const kernels = r.kernels.filter((k) => !q || k.demangled.toLowerCase().includes(q) || k.name.toLowerCase().includes(q));
  const objects = r.objects.map(({ text, ...x }) => ({ ...x, ptxCharacters: text?.length }));
  return {
    target: o.ref,
    report: { ...r, objects, kernels: kernels.slice(0, limit), kernelCount: r.kernels.length, matching: kernels.length, ptxText: ptx !== undefined ? r.objects[ptx]?.text : undefined },
    evidence: [...o.evidence, ...gpuEvidence(o.ref, r)],
  };
}

/** V8 code cache (bytenode .jsc, vm.Script cached data, Chromium Code Cache entry): header, which V8 made it,
 *  source length, and the strings stored in it (query filters them), with a secrets scan. */
export async function inspectV8CodeCache(path: string, query = '', limit = 500) {
  const o = await identify(path);
  const r = readV8Cache(readWhole(o.ref));
  const q = query.toLowerCase();
  const strings = r.strings.filter((s) => !q || s.text.toLowerCase().includes(q));
  return { target: o.ref, report: { ...r, strings: strings.slice(0, limit), stringCount: r.strings.length, matching: strings.length }, evidence: [...o.evidence, ...v8CacheEvidence(o.ref, r)] };
}

/** Solana program (sBPF) or Linux kernel eBPF object: version, syscalls/helpers, functions, instruction names,
 *  error texts, panic locations, security.txt, crates. listing=true adds instructions (from/count pick a range). */
export async function inspectBpfProgram(path: string, listing = false, from = 0, count = 2000) {
  const o = await identify(path);
  const r = readSbpf(readWhole(o.ref), { listing });
  const { listing: all, ...report } = r;
  return {
    target: o.ref, report,
    listing: all ? all.slice(from, from + count).map((x) => `${x.address.toString(16)} ${x.mnemonic}${x.operands ? ' ' + x.operands : ''}`) : undefined,
    evidence: [...o.evidence, ...sbpfEvidence(o.ref, r)],
  };
}

/** Ethereum contract bytecode (raw or hex file): deploy or runtime code, compiler metadata, public functions with
 *  their entry points and payability, known names, events, calls to other contracts; listing=true adds instructions. */
export async function inspectEvmContract(path: string, listing = false) {
  const o = await identify(path);
  const raw = readWhole(o.ref), r = readEvm(raw);
  if (!r.instructions) throw new Error(`No EVM bytecode in ${o.ref.name}.`);
  const all = evmBytes(raw), code = r.runtime ? all.subarray(r.runtime.offset, r.runtime.offset + r.runtime.bytes) : all;
  return { target: o.ref, report: r, listing: listing ? evmDisassemble(code).map((x) => `${x.pc} ${x.op}${x.arg ? ' 0x' + x.arg : ''}`) : undefined, evidence: [...o.evidence, ...evmEvidence(o.ref, r)] };
}

/** Erlang/Elixir compiled module (.beam), or a folder of them (an ebin folder or a release): per module the name,
 *  language, exports, local functions, calls into other modules, attributes, compile info, docs and chunks. */
export async function inspectBeamModules(path: string, query = '') {
  const o = await identify(path);
  if (statSync(o.ref.path!).isDirectory()) {
    const found: string[] = [];
    const walk = (d: string, depth: number) => { if (depth > 8 || found.length > 20000) return; for (const f of readdirSync(d)) { const p = join(d, f); const st = statSync(p); if (st.isDirectory()) walk(p, depth + 1); else if (f.endsWith('.beam')) found.push(p); } };
    walk(o.ref.path!, 0);
    const modules = found.map((p) => { const r = readBeam(new Uint8Array(readFileSync(p))); return { path: p, module: r.module, language: r.language, exports: r.exports.length, locals: r.locals.length, callsInto: new Set(r.imports.map((i) => i.module)).size, behaviours: r.behaviours, compiler: r.compilerVersion, debugInfo: r.debugInfo, error: r.error }; })
      .filter((m) => !query || (m.module ?? '').toLowerCase().includes(query.toLowerCase()));
    return { target: o.ref, kind: 'folder', modules, evidence: [...o.evidence, makeEvidence(o.ref, 'beam', `${modules.length} BEAM modules in the folder`, 'files ending .beam', 'observed')] };
  }
  const r = readBeam(readWhole(o.ref));
  if (!r.module) throw new Error(`Not a BEAM module: ${o.triage.label}.`);
  return { target: o.ref, kind: 'module', report: r, evidence: [...o.evidence, ...beamEvidence(o.ref, r)] };
}

/** Flutter app: an APK (per ABI: libapp.so and libflutter.so with SHA-256, Dart version, snapshot hash and build
 *  features, engine build id) or a libapp.so on its own; plus every Dart library name, grouped by package. */
export async function inspectFlutterApp(path: string, query = '') {
  const o = await identify(path);
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(o.ref, 'flutter', obs, src, conf);
  const evidence = [...o.evidence];
  const filter = (libs: string[]) => libs.filter((l) => !query || l.toLowerCase().includes(query.toLowerCase()));
  const b = readWhole(o.ref);
  const aot = readDartAot(b);
  if (aot) {
    if (aot.versionHash) evidence.push(ev(`Dart snapshot version hash ${aot.versionHash}`, '_kDartIsolateSnapshotData header'));
    evidence.push(ev(`Build features: ${aot.features.join(' ')}`, 'snapshot header'));
    if (aot.ownPackage) evidence.push(ev(`The app's own Dart package: ${aot.ownPackage}`, `package:${aot.ownPackage}/main.dart in the snapshot`, 'derived'));
    return { target: o.ref, kind: 'libapp', aot: { ...aot, libraries: filter(aot.libraries) }, evidence };
  }
  const entries = readZip(o.ref.path!).entries;
  const app = await flutterFromPaths(entries.map((e) => e.name), async (p) => { const e = entries.find((x) => x.name === p); return e ? new Uint8Array(readZipEntry(o.ref.path!, e, 1 << 30)) : undefined; });
  if (!app) throw new Error(`No Flutter code in ${o.ref.name} (no lib/<abi>/libapp.so).`);
  if (app.dartVersion) evidence.push(ev(`Dart ${app.dartVersion}`, 'version line in libflutter.so'));
  for (const a of app.abis) {
    if (a.libapp) evidence.push(ev(`${a.abi}/libapp.so SHA-256 ${a.libapp.sha256}${a.aot?.versionHash ? `, snapshot hash ${a.aot.versionHash}` : ''}`, `lib/${a.abi}/libapp.so`));
    if (a.engine?.buildId) evidence.push(ev(`${a.abi}/libflutter.so build id ${a.engine.buildId}`, 'GNU build-id note'));
  }
  if (app.ownPackage) evidence.push(ev(`The app's own Dart package: ${app.ownPackage}`, `package:${app.ownPackage}/main.dart in the snapshot`, 'derived'));
  return { target: o.ref, kind: 'apk', app: { ...app, libraries: filter(app.libraries) }, evidence };
}

/** Python compiled file (.pyc): version, source time/size or hash, imports, and every class and function (as a flat
 *  list; tree=true keeps the nested code objects with their names, constants and docstrings). */
export async function inspectPycFile(path: string, tree = false) {
  const o = await identify(path);
  const r = readPyc(readWhole(o.ref));
  if (!r.version) throw new Error(`Not a Python compiled file: ${o.triage.label}.`);
  const strip = (c: PyCode): unknown => ({ ...c, children: c.children.map(strip) });
  return { target: o.ref, report: { ...r, module: tree && r.module ? strip(r.module) : undefined }, evidence: [...o.evidence, ...pycEvidence(o.ref, r)] };
}

/** Godot game: engine version, package format, every file with its project path, MD5 check, contents by kind. */
export async function inspectGodot(path: string, query?: string) {
  const r = godotReport(path, query);
  const o = await identify(r.package);
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(o.ref, 'godot', obs, src, conf);
  const evidence = [...o.evidence, ...godotEvidence(r).map((e) => ev(e.observation, e.source, e.confidence))];
  return { target: o.ref, ...r, evidence };
}

export { godotScript, godotExtract };
export { unrealReport, unrealExtract, unrealTextures } from './unreal';
export { findEngines } from '../electron/engines';
export { unityReport, unityClasses, unityObjects, unityClassSource, unityExport } from './unityApp';

/** Writes one Godot texture as a picture file (PNG or WebP, whichever is stored). */
export async function godotPictureFile(path: string, texture: string, out: string) {
  const p = godotPicture(path, texture);
  if (!p.ok) return { texture: p.texture, width: p.width, height: p.height, written: null, reason: p.reason };
  const file = resolve(out.endsWith('.' + p.type) ? out : `${out}.${p.type}`);
  writePicture(file, p.bytes);
  return { texture: p.texture, width: p.width, height: p.height, written: file, how: p.how };
}

/** Android APK: manifest, permissions, code summary, security findings with call sites, secrets. */
export async function inspectApk(path: string) {
  const o = await identify(path);
  if (o.triage.kind !== 'apk' && !o.ref.name.toLowerCase().endsWith('.apk')) throw new Error(`Not an APK: ${o.triage.label}.`);
  const b = readWhole(o.ref);
  const name = o.ref.name.toLowerCase().endsWith('.apk') ? o.ref.name : `${o.ref.name}.apk`;
  const r = await parseApk(new File([b as Uint8Array<ArrayBuffer>], name));
  const m = r.manifest, notRead = r.security.findings.find((f) => f.id === 'not-read')?.locations;
  const findings = r.security.findings.map((f) => ({ severity: f.severity, category: f.category, title: f.title, detail: f.detail, locations: f.locations.slice(0, 20), moreLocations: Math.max(0, f.locations.length - 20) }));
  const evidence = [...o.evidence, ...r.security.findings.map((f) => makeEvidence(o.ref, 'apk-inspection', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'APK contents', 'derived'))];
  if (m.packageName) evidence.push(makeEvidence(o.ref, 'apk-inspection', `Package ${m.packageName} version ${m.versionName ?? '?'} (${m.versionCode ?? '?'})`, 'AndroidManifest.xml'));
  return {
    target: o.ref,
    package: { name: m.packageName, versionName: m.versionName, versionCode: m.versionCode, minSdk: m.minSdkVersion, targetSdk: m.targetSdkVersion },
    permissions: r.permissions.map((p) => p.name),
    permissionsByTier: r.security.permissionsByTier,
    components: m.components.map((c) => ({ kind: c.kind, name: c.name, exported: c.exported ?? null, permission: c.permission ?? null })),
    code: { dexFiles: r.dex.files.length, classes: r.dex.decodedFiles.reduce((n, f) => n + f.classCount, 0), methods: r.dex.decodedFiles.reduce((n, f) => n + f.methodCount, 0), skipped: r.dex.decodedFiles.filter((f) => f.status !== 'decoded').map((f) => `${f.fileName}: ${f.error ?? f.status}`), obfuscation: r.security.obfuscationVerdict },
    nativeLibraries: { architectures: r.nativeLibraries.architectures, files: r.nativeLibraries.files.map((f) => f.path) },
    riskScore: r.security.riskScore,
    ...(notRead ? { notRead } : {}),
    findings,
    warnings: r.warnings,
    evidence,
  };
}

/** Installed Electron app (folder) or app.asar: package, Electron version, fuses, risky settings, IPC. */
export async function inspectElectron(path: string) {
  const o = await identify(path);
  if (!['electron-app', 'asar'].includes(o.triage.kind)) throw new Error(`Not an Electron app or app.asar: ${o.triage.label}.`);
  const r = inspectElectronApp(o.ref.path!);
  const { topLevel, unpackedFiles, ...rest } = r;
  return { target: o.ref, ...rest, topLevel: topLevel.slice(0, 30), unpackedFiles: unpackedFiles.slice(0, 50), evidence: [...o.evidence, ...electronEvidence(o.ref, r)] };
}

async function dotnetOf(path: string) {
  const o = await identify(path);
  const r = inspectPe(readWhole(o.ref));
  if (!r.dotnetMeta) throw new Error('Not a .NET assembly.');
  return { o, m: r.dotnetMeta };
}

/** .NET types (search by name), with kinds and member counts; or members the code refers to. */
export async function dotnetTypes(path: string, opts: { query?: string; offset?: number; limit?: number; references?: boolean } = {}) {
  const { o, m } = await dotnetOf(path);
  const q = (opts.query ?? '').toLowerCase();
  const offset = Math.max(0, opts.offset ?? 0), limit = Math.min(1000, Math.max(1, opts.limit ?? 200));
  if (opts.references) {
    const refs = m.memberRefs.filter((x) => !q || x.toLowerCase().includes(q));
    return { target: o.ref, total: refs.length, offset, memberRefs: refs.slice(offset, offset + limit) };
  }
  const types = m.types.filter((t) => !q || t.fullName.toLowerCase().includes(q));
  return { target: o.ref, total: types.length, offset, types: types.slice(offset, offset + limit) };
}

/** Every .NET type name (for comparisons). */
export async function dotnetAllTypes(path: string): Promise<string[]> {
  const { m } = await dotnetOf(path);
  return m.types.map((t) => t.fullName);
}

/** C# source of one .NET type through ILSpy (nested types come with their outer type). */
export async function dotnetSource(path: string, typeName: string) {
  const { o, m } = await dotnetOf(path);
  const ilspy = findIlspy();
  if (!ilspy) throw new Error('ILSpy (ilspycmd) is not installed. Install it with: dotnet tool install -g ilspycmd');
  const t = m.types.find((x) => x.fullName === typeName) ?? m.types.find((x) => x.fullName.endsWith(`.${typeName}`) || x.name === typeName);
  if (!t) throw new Error(`No type named "${typeName}". Use filelens_dotnet_types to search.`);
  const r = await decompileType({ ilspy, path: o.ref.path!, sha256: o.ref.sha256, typeName: t.fullName });
  return { target: o.ref, type: r.type, code: r.code, note: 'Decompiled C#; names of local variables and some constructs are reconstructed.', evidence: [makeEvidence(o.ref, 'dotnet-decompile', `C# source of ${r.type} (${r.code.split('\n').length} lines) from ILSpy`, `ilspycmd -t ${r.type}`, 'derived')] };
}

/** Java archive or class file: manifest, classes, packages, Java versions, findings. */
export async function inspectJava(path: string, opts: { query?: string; limit?: number } = {}) {
  const o = await identify(path);
  if (!['jar', 'java-class'].includes(o.triage.kind)) throw new Error(`Not a JAR or Java class: ${o.triage.label}.`);
  const r = await inspectJavaFile(o.ref.path!);
  const q = (opts.query ?? '').toLowerCase();
  const classes = r.classes.filter((c) => !q || c.name.toLowerCase().includes(q));
  const evidence = [...o.evidence, ...r.findings.map((f) => makeEvidence(o.ref, 'java', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'class files', 'derived'))];
  return { target: o.ref, manifest: r.manifest, javaVersions: r.javaVersions, packages: r.packages.slice(0, 100), classCount: r.classes.length, classes: classes.slice(0, Math.min(2000, opts.limit ?? 300)), matching: classes.length, findings: r.findings, failed: r.failed, evidence };
}

/** The jadx chosen in the settings, the one that comes with File Lens, or one on PATH. */
function findJadx(): string | null {
  const here = dirname(fileURLToPath(import.meta.url)), own = ['bin', process.platform === 'win32' ? 'jadx.bat' : 'jadx'], resources = (process as { resourcesPath?: string }).resourcesPath;
  const places = [settingsIn(settingsPath())?.jadxPath, join(here, '..', 'jadx', ...own), join(here, '..', 'vendor', 'jadx', ...own), resources && join(resources, 'jadx', ...own)];
  return places.find((p): p is string => typeof p === 'string' && !!p && existsSync(p)) ?? findTool('jadx');
}
/** Java source of one class (and its inner classes): jadx for an Android app, Vineflower for a JAR or class file. */
export async function javaSource(path: string, className: string) {
  const o = await identify(path);
  if (['apk', 'apk-set', 'aab', 'dex'].includes(o.triage.kind)) {
    const jadx = findJadx(); if (!jadx) throw new Error('jadx was not found. It comes with the File Lens app; without the app, put jadx on PATH or set jadxPath.');
    const r = await androidSource({ path: o.ref.path!, sha256: o.ref.sha256, className, jadx });
    return { target: o.ref, className: r.className, code: r.code, evidence: [makeEvidence(o.ref, 'java-decompile', `Java source of ${r.className} (${r.code.split('\n').length} lines) from jadx`, `jadx --single-class ${r.className}`, 'derived')] };
  }
  const vf = findVineflower();
  if (!vf) throw new Error('Vineflower was not found (vineflower*.jar in /opt/re-tools or ~/tools).');
  const r = await javaSourceOf({ path: o.ref.path!, sha256: o.ref.sha256, className, vineflower: vf });
  return { target: o.ref, className: r.className, code: r.code, evidence: [makeEvidence(o.ref, 'java-decompile', `Java source of ${r.className} (${r.code.split('\n').length} lines) from Vineflower`, `vineflower ${r.className}`, 'derived')] };
}

/** Runs a Linux program in the bubblewrap sandbox under strace. Only with explicit confirmation. */
export async function runInSandbox(path: string, opts: { args?: string[]; seconds?: number; allowNetwork?: boolean; confirmed: boolean }) {
  if (opts.confirmed !== true) throw new Error('This runs the program. Pass i_understand_this_runs_the_program: true only if the person asked for it to be run.');
  const o = await identify(path);
  if (!o.triage.kind.startsWith('elf-')) throw new Error(`Only Linux programs can be run in the sandbox (this is: ${o.triage.label}).`);
  const r = await runSandboxed({ program: o.ref.path!, args: opts.args, seconds: opts.seconds, allowNetwork: opts.allowNetwork });
  const src = `bubblewrap sandbox + strace (${r.sandbox.join(', ')})`;
  const evidence = [makeEvidence(o.ref, 'runtime', `Ran with "${r.args.join(' ')}": ${r.timedOut ? `stopped after ${r.seconds} s` : `exit code ${r.exitCode ?? '?'}`}; ${r.executed.length} program start(s), ${r.filesWritten.length} file write(s), ${r.network.length} network attempt(s)`, src)];
  for (const n of r.network) evidence.push(makeEvidence(o.ref, 'runtime', `Network: ${n.target} (${n.result}${n.error ? `, ${n.error}` : ''})`, src));
  return { target: o.ref, ...r, filesRead: r.filesRead.slice(0, 300), evidence };
}

/** PDF: JavaScript (code shown), launch actions, embedded files, forms, links, encryption, object streams. */
export async function inspectPdf(path: string) {
  const o = await identify(path);
  if (o.triage.kind !== 'pdf') throw new Error(`Not a PDF: ${o.triage.label}.`);
  const r = await inspectPdfBytes(readWhole(o.ref));
  return { target: o.ref, ...r, evidence: [...o.evidence, ...pdfEvidence(o.ref, r)] };
}

/** WebAssembly module: imports, exports, functions, memory, producers, data text, findings. */
export async function inspectWasm(path: string) {
  const o = await identify(path);
  if (o.triage.kind !== 'wasm') throw new Error(`Not a WebAssembly module: ${o.triage.label}.`);
  const r = inspectWasmBytes(readWhole(o.ref));
  return { target: o.ref, ...r, evidence: [...o.evidence, ...wasmEvidence(o.ref, r)] };
}

/** Website first look (headers, redirects, technology) without a browser. */
export async function checkWebsite(url: string) {
  const o = await identify(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  return { target: o.ref, label: o.triage.label, summary: o.triage.plainEnglish, facts: o.triage.facts, nextSteps: o.triage.nextSteps, evidence: o.evidence };
}

// ── Code (rizin + Ghidra) ───────────────────────────────────────────────────

function findTool(name: string): string | null {
  for (const d of [...(process.env.PATH ?? '').split(':'), '/usr/local/bin', '/usr/bin']) if (d && existsSync(join(d, name))) return join(d, name);
  return null;
}

/** Which engine read the program, for evidence records. */
const engineName = (e: { session: CodeSession }) => (e.session.engine === 'rizin' ? 'rizin' : 'File Lens built-in engine');
type CodeEntry = { session: CodeSession; overview: CodeOverview; ref: TargetRef; /** Which exact file it was read from. */ stamp?: string; used: number };
const stampAt = (p: string) => stampOf(statSync(p));
const sessions = new Map<string, Promise<CodeEntry>>();
const MAX_SESSIONS = 4;

async function code(path: string): Promise<CodeEntry> {
  const p = absolute(path);
  const existing = sessions.get(p);
  if (existing) {
    const e = await existing; e.used = Date.now();
    if (stampAt(p) === e.stamp) return e;
    // Something was written there since: the same contents again, or another program. What is open must be what is there now.
    const { ref, stamp } = await identify(p);
    if (ref.sha256 === e.ref.sha256) { e.stamp = stamp; return e; }
    if (sessions.get(p) === existing) { sessions.delete(p); e.session.close(); }
    return code(p);
  }
  // File Lens's own engine needs no outside program; rizin is used when installed (FILELENS_CODE_ENGINE chooses).
  const rizin = findTool('rizin');
  const made = (async () => {
    const o = await identify(p);
    if (o.ref.kind !== 'file') throw new Error('Code needs a file.');
    const session = openCodeSession(p, rizin);
    try {
      const overview = await session.analyse(() => {});
      if (stampAt(p) !== o.stamp) throw new Error(`${o.ref.name} was changed or replaced while it was being read. Try again.`);
      // Your names from earlier (desktop app or here) are put back.
      const notes = loadCodeNotes(o.ref.sha256, p); await session.applyNames(Object.entries(notes.names).map(([a, v]) => ({ addr: parseInt(a, 16), name: v.name })));
      return { session, overview, ref: o.ref, stamp: o.stamp, used: Date.now() };
    } catch (e) { session.close(); throw e; }
  })();
  sessions.set(p, made);
  made.catch(() => sessions.delete(p));
  if (sessions.size > MAX_SESSIONS) {
    const all = await Promise.allSettled([...sessions.entries()].map(async ([k, v]) => [k, await v] as const));
    const oldest = all.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : [])).filter(([k]) => k !== p).sort((a, b) => a[1].used - b[1].used)[0];
    if (oldest) { oldest[1].session.close(); sessions.delete(oldest[0]); }
  }
  return made;
}

/** Two builds of a native program, function by function. */
export async function compareFunctions(oldPath: string, newPath: string, o: { status?: string; offset?: number; limit?: number } = {}) {
  const [a, b] = await Promise.all([code(oldPath), code(newPath)]);
  const [pa, pb] = await Promise.all([a.session.functionPrints(), b.session.functionPrints()]);
  const r = compareFunctionSets(pa.prints, pb.prints);
  if (pa.cut || pb.cut) r.notes.push(`Only the first 60000 functions of each build were compared (${pa.cut} old and ${pb.cut} new left out).`);
  if (a.overview.arch !== b.overview.arch || a.overview.bits !== b.overview.bits) r.notes.push(`The builds are for different processors (${a.overview.arch} ${a.overview.bits}-bit and ${b.overview.arch} ${b.overview.bits}-bit), so almost nothing will match.`);
  const named = (x: CodeEntry) => x.overview.functions.filter((f) => !f.isImport && !/^(fcn|sub)\./.test(f.name)).length;
  if (!named(a) || !named(b)) r.notes.push('At least one build has no function names (stripped), so functions were paired by their code only.');
  const want = o.status ? r.pairs.filter((p) => p.status.startsWith(o.status!)) : r.pairs; const offset = Math.max(0, o.offset ?? 0), limit = Math.min(500, Math.max(1, o.limit ?? 60));
  const t = r.totals; const list = (s: string) => r.pairs.filter((p) => p.status === s).map((p) => (p.new ?? p.old)!.name);
  const evidence = [makeEvidence(b.ref, 'derived', `Compared with ${basename(oldPath)} function by function: ${r.summary}`, `${engineName(a)} functions and instructions, addresses masked`),
    ...(t.changed ? [makeEvidence(b.ref, 'derived', `Functions changed since ${basename(oldPath)}: ${list('changed').slice(0, 30).join(', ')}${t.changed > 30 ? ' …' : ''}`, 'function compare')] : []),
    ...(t.added ? [makeEvidence(b.ref, 'derived', `Functions new since ${basename(oldPath)}: ${list('added').slice(0, 30).join(', ')}${t.added > 30 ? ' …' : ''}`, 'function compare')] : [])];
  return { target: b.ref, report: { old: oldPath, new: newPath, summary: r.summary, totals: t, notes: r.notes, shown: { offset, count: Math.min(limit, Math.max(0, want.length - offset)), of: want.length }, pairs: want.slice(offset, offset + limit) }, evidence };
}

/** Feature find: text → strings, imports, function names → the code using them → the functions involved and how they are reached. */
export async function featureFind(path: string, query: string, o: { limit?: number } = {}) {
  const e = await code(path); const r = await findFeature(e, query, o);
  const evidence = [makeEvidence(e.ref, 'derived', `Feature "${query}": ${r.summary}${r.functions.length ? ` Main functions: ${r.functions.slice(0, 8).map((f) => `${f.name}@${f.address}`).join(', ')}` : ''}`, `${engineName(e)}: strings, imports, functions, references to each match, direct-call graph`)];
  return { target: e.ref, report: r, evidence };
}
/** The shortest chain of direct calls from one function to another ("start" = the program's start). */
export async function callPath(path: string, from: string, to: string, o: { maxDepth?: number; all?: boolean; maxChains?: number } = {}) {
  const e = await code(path); const r = await findCallPath(e, from, to, (w) => resolveAddress(e, w), o);
  return { target: e.ref, report: r, evidence: [makeEvidence(e.ref, 'derived', r.summary, 'direct-call graph from rizin aflj callrefs, breadth-first search')] };
}

/**
 * What changed between two versions, in plain words: runs every comparison that fits them (the files' facts and
 * contents, a native program function by function, a JavaScript app's files and functions, two website captures,
 * two recorded runs) and puts the headlines together, most telling first.
 */
export async function changesSummary(oldRef: string, newRef: string, o: { deep?: boolean } = {}) {
  const sections: { kind: string; headline: string; details: string[] }[] = []; const notes: string[] = []; const evidence: Evidence[] = [];
  const tryIt = async (kind: string, f: () => Promise<void>) => { try { await f(); } catch (err) { notes.push(`${kind}: ${(err as Error).message}`); } };
  const isCap = (r: string) => existsSync(join(r, 'capture.json')) || r.endsWith('capture.json') || (!isAbsolute(r) && existsSync(join(capturesDir(), r, 'capture.json')));
  let target: TargetRef | undefined;
  if (isCap(oldRef) && isCap(newRef)) {
    await tryIt('Website captures', async () => { const w = await websiteCompare(oldRef, newRef); target = w.target; evidence.push(...w.evidence.slice(0, 40));
      sections.push({ kind: 'website', headline: w.report.summary[0] ?? 'Captures compared.', details: w.report.summary.slice(1, 25) }); });
  } else if (!isAbsolute(oldRef) && !isAbsolute(newRef)) {
    await tryIt('Recorded runs', async () => { const a = loadRun(oldRef), b = loadRun(newRef); const r = compareRuns(a, b) as unknown as Record<string, unknown>;
      const lines = Object.entries(r).filter(([, v]) => v && typeof v === 'object' && ('onlyA' in (v as object))).map(([k, v]) => { const d = v as { onlyA: unknown[]; onlyB: unknown[] }; return d.onlyA.length || d.onlyB.length ? `${k}: ${d.onlyB.length} only in the newer run, ${d.onlyA.length} only in the older` : ''; }).filter(Boolean);
      sections.push({ kind: 'run', headline: lines.length ? `The two runs differ in ${lines.length} way(s).` : 'The two runs did the same things.', details: lines }); });
  } else {
    const a = absolute(oldRef), b = absolute(newRef);
    if (!existsSync(a) || !existsSync(b)) throw new Error('Give two versions: files or folders on disk (full paths), two website captures, or two recorded runs.');
    const isFile = (p: string) => statSync(p).isFile();
    if (isFile(a) && isFile(b)) await tryIt('Files', async () => { const c = await compare(a, b); target = (await identify(b)).ref; evidence.push(...c.evidence.slice(0, 30));
      if (c.identical) { sections.push({ kind: 'file', headline: 'The two files are identical (same SHA-256).', details: [] }); return; }
      const ch = c.diffs.filter((d) => d.added.length || d.removed.length);
      sections.push({ kind: 'file', headline: `${c.sameKind ? `Both are ${c.a.label}` : `Different kinds: ${c.a.label} → ${c.b.label}`}; ${c.facts.length} fact(s) and ${ch.length} list(s) changed.`,
        details: [...c.facts.slice(0, 15).map((f) => `${f.label}: ${f.a} → ${f.b}`), ...ch.slice(0, 15).map((d) => `${d.facet}: +${d.added.length} −${d.removed.length}${d.added.length ? ` (new: ${d.added.slice(0, 5).join(', ')}${d.added.length > 5 ? ' …' : ''})` : ''}`)] }); });
    const magic = (p: string) => { if (!isFile(p)) return ''; const fd = openSync(p, 'r'); const buf = Buffer.alloc(4); readSync(fd, buf, 0, 4, 0); closeSync(fd); return buf.toString('latin1'); };
    const native = (m: string) => m === '\x7fELF' || m.startsWith('MZ') || ['\xcf\xfa\xed\xfe', '\xce\xfa\xed\xfe', '\xca\xfe\xba\xbe'].includes(m);
    if (native(magic(a)) && native(magic(b)) && (o.deep ?? true) && findTool('rizin')) await tryIt('Functions', async () => { const f = await compareFunctions(a, b, { limit: 500 }); evidence.push(...f.evidence); target = f.target;
      const t = f.report.totals as Record<string, number>; const changed = (f.report.pairs as { status: string; new?: { name: string }; old?: { name: string }; numbersOnly?: boolean }[]).filter((p) => p.status !== 'same' && !p.status.startsWith('same code'))
        .sort((x, y) => { const r = (p: { status: string; numbersOnly?: boolean }) => (p.status === 'changed' && !p.numbersOnly ? 0 : p.status === 'added' ? 1 : p.status === 'removed' ? 2 : 3); return r(x) - r(y); });
      sections.unshift({ kind: 'program code', headline: f.report.summary, details: [...f.report.notes, ...changed.slice(0, 25).map((p) => `${p.status}${p.numbersOnly ? ' (numbers only)' : ''}: ${(p.new ?? p.old)!.name}`)] }); void t; });
    if (!isFile(a) && !isFile(b)) await tryIt('Folders', async () => {
      const list = (root: string) => { const m = new Map<string, { size: number; sha: string }>(); const walk = (d: string, depth: number) => { if (depth > 25 || m.size > 50_000) return; for (const n of readdirSync(d, { withFileTypes: true })) { if (n.name === 'node_modules' || n.name === '.git') continue; const f = join(d, n.name); if (n.isDirectory()) walk(f, depth + 1); else if (n.isFile()) { const st = statSync(f); m.set(f.slice(root.length + 1), { size: st.size, sha: st.size < 300_000_000 ? createHash('sha256').update(readFileSync(f)).digest('hex') : `size ${st.size}` }); } } }; walk(root, 0); return m; };
      const x = list(a), y = list(b); const added = [...y.keys()].filter((k) => !x.has(k)).sort(), removed = [...x.keys()].filter((k) => !y.has(k)).sort(), changed = [...x.keys()].filter((k) => y.has(k) && y.get(k)!.sha !== x.get(k)!.sha).sort();
      sections.push({ kind: 'folder', headline: `${changed.length} file(s) changed, ${added.length} added, ${removed.length} removed, ${x.size - removed.length - changed.length} the same.`,
        details: [...changed.slice(0, 30).map((k) => `changed ${k} (${x.get(k)!.size.toLocaleString()} → ${y.get(k)!.size.toLocaleString()} bytes)`), ...added.slice(0, 20).map((k) => `added ${k}`), ...removed.slice(0, 20).map((k) => `removed ${k}`)] });
      if (changed.length && changed.length <= 3) for (const k of changed) { const sub = await changesSummary(join(a, k), join(b, k), o).catch(() => null); if (sub) for (const sc of sub.report.sections) sections.push({ ...sc, kind: `${sc.kind} — ${k}` }); }
    });
    await tryIt('JavaScript app', async () => { const [x, y] = await Promise.all([collectJs(a), collectJs(b)]); if (x.scripts.length < 1 || y.scripts.length < 1) { notes.push(...(x.unread ?? []), ...(y.unread ?? [])); return; }
      if (isFile(a) && !/\.(m?js|cjs|asar|zip)$/i.test(a)) return;
      const c = compareGraphs(buildGraph(x.scripts), buildGraph(y.scripts));
      const d: string[] = [...(x.unread ?? []).map((w) => `old version, ${w}`), ...(y.unread ?? []).map((w) => `new version, ${w}`), ...c.moved.map((m) => `moved ${m.from} → ${m.to}`), ...c.renamed.map((m) => `renamed ${m.from} → ${m.to}`), ...c.files.added.slice(0, 10).map((f) => `new file ${f}`), ...c.files.removed.slice(0, 10).map((f) => `file gone ${f}`),
        ...c.functionChanges.slice(0, 15).flatMap((f) => [...f.changed.slice(0, 4).map((x2) => `${f.file}: ${x2.name} ${x2.how.join('; ')}`), ...f.added.slice(0, 3).map((n2) => `${f.file}: new function ${n2}`), ...f.removed.slice(0, 3).map((n2) => `${f.file}: function gone ${n2}`)]),
        ...c.endpoints.added.slice(0, 10).map((u) => `now calls ${u}`), ...c.endpoints.removed.slice(0, 10).map((u) => `no longer calls ${u}`), ...c.libraries.map((l) => `library ${l.name} ${l.from ?? '(none)'} → ${l.to ?? '(none)'}`)];
      sections.unshift({ kind: 'javascript app', headline: c.summary, details: d.slice(0, 40) }); });
  }
  if (!sections.length) throw new Error(notes.join(' ') || 'Nothing could be compared.');
  const headline = sections.map((x) => `${x.kind}: ${x.headline}`).join(' ');
  return { target: target ?? null, report: { old: oldRef, new: newRef, headline, sections, notes }, evidence: [...evidence.slice(0, 80)] };
}

/** Your names for functions and addresses: set several at once (an empty name takes yours back). */
export async function namesSet(path: string, list: { where: string; name: string }[]) {
  const e = await code(path); const out: { address: string; name: string | null; was?: string }[] = [];
  const resolved = await Promise.all(list.map(async (x) => ({ ...(await resolveAddress(e, x.where)), name: x.name })));
  const r = await setNames(e.ref.sha256, absolute(path), resolved.map((x) => ({ addr: x.addr, name: x.name, was: e.overview.functions.find((f) => f.addr === x.addr)?.name ?? x.label })));
  out.push(...r.changed);
  // a name taken back: the original name returns
  await e.session.applyNames(out.map((c) => ({ addr: parseInt(c.address, 16), name: c.name ?? c.was ?? null })));
  return { target: e.ref, report: { changed: out }, evidence: out.filter((c) => c.name).map((c) => makeEvidence(e.ref, 'derived', `Named ${c.address} ${c.name}${c.was ? ` (was ${c.was})` : ''}`, 'your name (File Lens code notes)')) };
}
/** Your names, comments and bookmarks for a program (or for every program with notes when no path is given). */
export async function codeNotesShow(path?: string, o: { kind?: string; where?: string } = {}) {
  if (!path) return { report: { programs: listCodeNotes() }, evidence: [] };
  const e = await code(path); const n = loadCodeNotes(e.ref.sha256, absolute(path));
  if (o.where) { const { addr, label } = await resolveAddress(e, o.where); const k = hex(addr); const fn = e.session.containing(addr);
    return { target: e.ref, report: { address: k, label, inFunction: fn ? { name: fn.name, address: hex(fn.addr) } : null, name: n.names[k] ?? null, comment: n.comments[k] ?? null, inline: n.inline[k] ?? null, bookmark: n.bookmarks[k] ?? null, problem: n.problem }, evidence: [] }; }
  const pick = (k: string) => !o.kind || o.kind === k;
  const where = (a: string) => { const fn = e.session.containing(parseInt(a, 16)); return fn ? `${fn.name}${fn.addr === parseInt(a, 16) ? '' : `+0x${(parseInt(a, 16) - fn.addr).toString(16)}`}` : null; };
  return { target: e.ref, report: { file: n.file, updated: n.updated, problem: n.problem,
    names: pick('names') ? Object.entries(n.names).map(([a, v]) => ({ address: a, ...v })) : undefined,
    comments: pick('comments') ? [...Object.entries(n.comments).map(([a, v]) => ({ address: a, where: where(a), kind: 'above', ...v })), ...Object.entries(n.inline).map(([a, v]) => ({ address: a, where: where(a), kind: 'end of line', ...v }))] : undefined,
    bookmarks: pick('bookmarks') ? Object.entries(n.bookmarks).map(([a, v]) => ({ address: a, where: where(a), ...v })) : undefined }, evidence: [] };
}
export async function commentSet(path: string, where: string, text: string, o: { inline?: boolean } = {}) {
  const e = await code(path); const { addr } = await resolveAddress(e, where); const { address, inline, text: kept } = await setComment(e.ref.sha256, absolute(path), addr, text, o.inline), r = { address, inline, text: kept };
  return { target: e.ref, report: r, evidence: r.text ? [makeEvidence(e.ref, 'derived', `Comment at ${r.address}: ${r.text.slice(0, 200)}`, 'your comment (File Lens code notes)')] : [] };
}
export async function bookmarkSet(path: string, where: string, label: string | null) {
  const e = await code(path); const { addr, label: l } = await resolveAddress(e, where); const { address, label: kept } = await setBookmark(e.ref.sha256, absolute(path), addr, label === null ? null : label || l); return { target: e.ref, report: { address, label: kept }, evidence: [] };
}

/** The investigation notebook of a target (file, folder, …), shared with the desktop app. */
async function notebookOf(target: string) { const { ref } = await identify(target); return { ref, key: notebookKey(ref), about: { name: ref.name, path: ref.path, kind: ref.kind } }; }
/** Every change is made to the notebook as it is on disk at that moment, so nothing the window or another tool wrote is lost. */
async function changeNotes(target: string, change: (n: Notebook) => Notebook) {
  const { ref, key, about } = await notebookOf(target);
  const n = await changeNotebook(key, (there) => change({ ...(there ?? emptyNotebook(key)), target: about }));
  return { target: ref, report: { status: notebookStatus(n) }, evidence: [] as Evidence[] };
}
export async function notebookShow(target?: string, o: { full?: boolean; journal?: number; goOnFrom?: string } = {}) {
  if (!target) return { report: { notebooks: listNotebooks() }, evidence: [] };
  const { ref, key, about } = await notebookOf(target); if (o.goOnFrom) await goOnWith(key, o.goOnFrom, about); const n = { ...notebookOrEmpty(key), target: about };
  const earlier = isEmpty(n) ? earlierNotebooks(key, ref.path ?? '') : [];
  return { target: ref, report: { status: notebookStatus(n), ...(earlier.length ? { earlier, note: 'This page has changed since the last notes about its address, so it has a new, empty notebook. go_on_from takes over an earlier one (its key).' } : {}), ...(o.full ? { notebook: { ...n, journal: undefined } } : {}), ...(o.journal ? { journal: (n.journal ?? []).slice(-o.journal) } : {}) }, evidence: [] };
}
export const notebookBrief = (target: string, text: string) => changeNotes(target, (n) => writeBrief(n, text));
export async function notebookFinding(target: string, text: string, evidenceIds: string[] = [], remove?: string) {
  if (remove) return changeNotes(target, (n) => logged(removeFinding(n, remove), `finding ${remove} removed`));
  if (!text.trim()) throw new Error('Give the finding.');
  return changeNotes(target, (n) => logged(addFinding(n, text, evidenceIds), `finding: ${text.trim()}${evidenceIds.length ? ` [${evidenceIds.join(', ')}]` : ''}`));
}
export async function notebookQuestion(target: string, a: { id?: string; text?: string; settle?: string; answer?: string; evidenceIds?: string[]; status?: string; replace?: boolean }) {
  const { id, text } = a;
  if (!id) { if (!text?.trim()) throw new Error('Give the question.'); return changeNotes(target, (n) => addQuestionFull(n, text, a.settle)); }
  return changeNotes(target, (n) => editQuestion(n, id, { text, settle: a.settle, answer: a.answer, evidenceIds: a.evidenceIds, status: a.status as 'open' | 'answered' | 'dropped' | undefined, replace: a.replace }));
}
export async function notebookIdea(target: string, a: { id?: string; claim?: string; prediction?: string; status?: string; support?: string[]; against?: string[]; note?: string; replace?: boolean }) {
  const { id, claim } = a;
  if (!id) { if (!claim?.trim()) throw new Error('Give the idea (the claim being tested).'); return changeNotes(target, (n) => addIdea(n, claim, { prediction: a.prediction, support: a.support, against: a.against })); }
  return changeNotes(target, (n) => updateIdea(n, id, { claim, prediction: a.prediction, status: a.status as 'testing' | 'confirmed' | 'refuted' | 'dropped' | undefined, support: a.support, against: a.against, note: a.note, replace: a.replace }));
}
export const notebookPlan = (target: string, a: { steps?: string[]; add?: string[]; done?: string[]; undone?: string[]; remove?: string[] }) => changeNotes(target, (n) => updatePlan(n, a));
export async function notebookHandoff(target: string, text: string) { if (!text.trim()) throw new Error('Write the handoff: where we are, what is next, traps to avoid.'); return changeNotes(target, (n) => writeHandoff(n, text)); }
/** Start the notebook over; the old one is kept beside it. */
export async function notebookReset(target: string) {
  const { ref, key, about } = await notebookOf(target); const { kept, notebook } = await resetNotebook(key, about);
  return { target: ref, report: { keptOld: kept ?? undefined, status: notebookStatus(notebook) }, evidence: [] };
}

/** Where the reader is in each open program: an address and the way back and forward (like a browser). */
const cursors = new WeakMap<CodeEntry, { trail: number[]; at: number }>();
function cursorOf(e: CodeEntry) { let c = cursors.get(e); if (!c) { c = { trail: [], at: -1 }; cursors.set(e, c); } return c; }
/** An address, or a place in the file ("offset:0x200" or offset given). */
async function placeOf(e: CodeEntry, where: string, fileOffset?: boolean): Promise<{ addr: number; label: string }> {
  const w = where.trim(); const off = /^(offset|file):\s*(0x[0-9a-f]+|\d+)$/i.exec(w);
  if (off || fileOffset) { const n = off ? Number(off[2]) : Number(w); const a = await e.session.addressOfOffset(n); if (a === null) throw new Error(`File offset ${hex(n)} is not loaded into memory (a header or extra data).`); return { addr: a, label: `file offset ${hex(n)}` }; }
  return resolveAddress(e, w);
}
/** Everything about one address: section, file offset, the function it is in, your notes, and the code around it. */
async function placeContext(e: CodeEntry, addr: number, around = 8) {
  const w = await e.session.whereIs(addr); const fn = e.session.containing(addr); const n = loadCodeNotes(e.ref.sha256); const k = hex(addr);
  const ops = await e.session.opsAround(addr, around, around + 1);
  const line = (o: { addr: number; text: string }) => `${o.addr === addr ? '▶ ' : '  '}${hex(o.addr)}  ${o.text}${n.inline[hex(o.addr)] ? `  ; ${n.inline[hex(o.addr)].text}` : ''}`;
  return { address: k, section: w.section ?? null, permissions: w.perm ?? null, fileOffset: w.fileOffset === null ? null : hex(w.fileOffset), inFunction: fn ? { name: fn.name, address: hex(fn.addr), plus: addr - fn.addr } : null,
    yourName: n.names[k]?.name ?? null, comment: n.comments[k]?.text ?? null, inline: n.inline[k]?.text ?? null, bookmark: n.bookmarks[k]?.label ?? null, notesProblem: n.problem,
    code: ops.map(line) };
}
/** Go to an address (or name, or a file offset); it becomes the current place, with back/forward. */
export async function codeGoto(path: string, where: string, o: { fileOffset?: boolean; around?: number } = {}) {
  const e = await code(path); const { addr, label } = await placeOf(e, where, o.fileOffset); const c = cursorOf(e);
  c.trail = [...c.trail.slice(0, c.at + 1), addr].slice(-200); c.at = c.trail.length - 1;
  return { target: e.ref, report: { went: label, ...(await placeContext(e, addr, Math.min(40, o.around ?? 8))), back: c.at, forward: c.trail.length - 1 - c.at }, evidence: [] };
}
/** The current place, or move: back / forward (the trail), next / previous function. */
export async function codeCursor(path: string, action: 'show' | 'back' | 'forward' | 'next' | 'previous' = 'show') {
  const e = await code(path); const c = cursorOf(e);
  if (action === 'back') { if (c.at <= 0) throw new Error('Nothing to go back to.'); c.at--; }
  else if (action === 'forward') { if (c.at >= c.trail.length - 1) throw new Error('Nothing to go forward to.'); c.at++; }
  else if (action === 'next' || action === 'previous') {
    const fns = e.overview.functions.filter((f) => !f.isImport); const cur = c.at >= 0 ? c.trail[c.at] : fns[0]?.addr ?? 0;
    const to = action === 'next' ? fns.find((f) => f.addr > cur) : [...fns].reverse().find((f) => f.addr < (e.session.containing(cur)?.addr ?? cur));
    if (!to) throw new Error(`No ${action} function.`); c.trail = [...c.trail.slice(0, c.at + 1), to.addr]; c.at = c.trail.length - 1;
  }
  if (c.at < 0) return { target: e.ref, report: { address: null, note: 'No current place yet: go to an address first.', back: 0, forward: 0 }, evidence: [] };
  return { target: e.ref, report: { ...(await placeContext(e, c.trail[c.at])), back: c.at, forward: c.trail.length - 1 - c.at }, evidence: [] };
}
/** Address ↔ file offset, section and function, for an address, a name or "offset:0x…". */
export async function codeAddressInfo(path: string, where: string, o: { fileOffset?: boolean } = {}) {
  const e = await code(path); const { addr, label } = await placeOf(e, where, o.fileOffset); const w = await e.session.whereIs(addr); const fn = e.session.containing(addr);
  return { target: e.ref, report: { asked: label, address: hex(addr), fileOffset: w.fileOffset === null ? null : hex(w.fileOffset), section: w.section ?? null, permissions: w.perm ?? null, inFunction: fn ? `${fn.name}${addr === fn.addr ? '' : `+0x${(addr - fn.addr).toString(16)}`}` : null, sections: (await e.session.sections()).map((x) => ({ name: x.name, address: hex(x.vaddr), memorySize: x.vsize, fileOffset: hex(x.paddr), fileSize: x.size, permissions: x.perm })) }, evidence: [] };
}
/** Bytes at an address: a hex dump and what the first bytes read as (numbers of each size, both byte orders, text). */
export async function codeBytes(path: string, where: string, o: { length?: number; fileOffset?: boolean } = {}) {
  const e = await code(path); const { addr, label } = await placeOf(e, where, o.fileOffset); const b = await e.session.readBytes(addr, o.length ?? 128); const buf = Buffer.from(b);
  const dump: string[] = []; for (let i = 0; i < buf.length; i += 16) { const row = buf.subarray(i, i + 16); dump.push(`${hex(addr + i).padEnd(12)} ${[...row].map((x) => x.toString(16).padStart(2, '0')).join(' ').padEnd(48)} ${[...row].map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')}`); }
  const num = (f: (b: Buffer) => number | bigint, size: number) => (buf.length >= size ? String(f(buf)) : null);
  const asData = { u8: num((x) => x.readUInt8(0), 1), i8: num((x) => x.readInt8(0), 1), u16le: num((x) => x.readUInt16LE(0), 2), u16be: num((x) => x.readUInt16BE(0), 2), i16le: num((x) => x.readInt16LE(0), 2), u32le: num((x) => x.readUInt32LE(0), 4), u32be: num((x) => x.readUInt32BE(0), 4), i32le: num((x) => x.readInt32LE(0), 4), u64le: num((x) => x.readBigUInt64LE(0), 8), f32le: num((x) => x.readFloatLE(0), 4), f64le: num((x) => x.readDoubleLE(0), 8),
    pointer: buf.length >= (e.overview.bits === 64 ? 8 : 4) ? hex(Number(e.overview.bits === 64 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0)))) : null,
    text: (() => { const z = buf.indexOf(0); const t = buf.subarray(0, z < 0 ? Math.min(buf.length, 120) : z).toString('latin1'); return /^[\x20-\x7e\t\r\n]{2,}$/.test(t) ? t : null; })() };
  const w = await e.session.whereIs(addr);
  return { target: e.ref, report: { at: label, address: hex(addr), fileOffset: w.fileOffset === null ? null : hex(w.fileOffset), section: w.section ?? null, length: buf.length, dump, asData, hex: buf.toString('hex') }, evidence: [makeEvidence(e.ref, 'observed', `${buf.length} byte(s) at ${hex(addr)}${w.section ? ` (${w.section})` : ''}: ${buf.subarray(0, 32).toString('hex')}${buf.length > 32 ? '…' : ''}`, `${engineName(e)} bytes @ ${hex(addr)}`)] };
}
/** Find bytes (hex with ?? for any byte) or text in the program; each hit with its section and function. */
export async function codeBytesFind(path: string, o: { hex?: string; text?: string; limit?: number }) {
  const e = await code(path); const pattern = o.text ? Buffer.from(o.text, 'utf8').toString('hex') : o.hex; if (!pattern) throw new Error('Give hex bytes (?? for any byte) or text to find.');
  const limit = Math.min(5000, Math.max(1, o.limit ?? 200)); const hits = await e.session.findBytes(pattern, limit + 1);
  const rows = await Promise.all(hits.slice(0, limit).map(async (a) => { const w = await e.session.whereIs(a); const fn = e.session.containing(a); return { address: hex(a), fileOffset: w.fileOffset === null ? null : hex(w.fileOffset), section: w.section ?? null, inFunction: fn ? `${fn.name}+0x${(a - fn.addr).toString(16)}` : null }; }));
  return { target: e.ref, report: { pattern: o.text ? `text "${o.text}"` : o.hex, found: rows.length, more: hits.length > limit, hits: rows }, evidence: rows.length ? [makeEvidence(e.ref, 'observed', `${o.text ? `Text "${o.text}"` : `Bytes ${o.hex}`} found at ${rows.length}${hits.length > limit ? '+' : ''} place(s): ${rows.slice(0, 10).map((r) => r.address).join(', ')}`, 'rizin /x')] : [] };
}
/** One rizin command that only reads (for anything File Lens has no tool for). */
/** A rizin session next to File Lens's own engine, for raw rizin commands (opened once per file, when rizin is installed). */
const rizinFor = new Map<string, Promise<CodeSession>>();
async function rizinOf(e: CodeEntry): Promise<CodeSession> {
  if (e.session.engine === 'rizin') return e.session;
  const rz = findTool('rizin'); if (!rz) throw new Error("Raw rizin commands need rizin, which is not installed. File Lens's own engine answers the same questions through the code tools (functions, disassembly, references, flow map, C code).");
  const key = e.ref.sha256; let s = rizinFor.get(key);
  if (!s) {
    s = (async () => { const r = openCodeSession(e.ref.path!, rz, undefined, 'rizin'); await r.analyse(() => {}); const notes = loadCodeNotes(e.ref.sha256, e.ref.path!); await r.applyNames(Object.entries(notes.names).map(([a, v]) => ({ addr: parseInt(a, 16), name: v.name }))); return r; })();
    rizinFor.set(key, s); s.catch(() => rizinFor.delete(key));
    if (rizinFor.size > 2) { const [k0, v0] = rizinFor.entries().next().value!; rizinFor.delete(k0); void v0.then((x) => x.close(), () => {}); }
  }
  return s;
}
export async function codeRizin(path: string, command: string) { const e = await code(path); const out = await (await rizinOf(e)).readOnlyCommand(command); return { target: e.ref, report: { command, output: out.length > 200_000 ? `${out.slice(0, 200_000)}\n… (cut at 200000 characters)` : out }, evidence: [] }; }

/** Kept evidence: every target with records, or one target's records (search text, operation), newest last. */
export async function evidenceBrowse(target?: string, o: { query?: string; operation?: string; offset?: number; limit?: number } = {}) {
  if (!target) return { report: { targets: evidenceTargets() }, evidence: [] };
  const sha = /^[0-9a-f]{64}$/.test(target) ? target : (await identify(target)).ref.sha256; const q = (o.query ?? '').toLowerCase();
  const all = readEvidence(sha).filter((e) => (!q || `${e.observation} ${e.source}`.toLowerCase().includes(q)) && (!o.operation || e.operation === o.operation));
  const offset = Math.max(0, o.offset ?? 0), limit = Math.min(1000, Math.max(1, o.limit ?? 100));
  const ops: Record<string, number> = {}; for (const e of all) ops[e.operation] = (ops[e.operation] ?? 0) + 1;
  return { report: { sha256: sha, total: all.length, operations: ops, offset, records: all.slice(offset, offset + limit) }, evidence: [] };
}
export function evidenceShow(id: string) { const e = findEvidence(id); if (!e) throw new Error(`No kept evidence ${id}.`); return { report: { record: e, idMatches: idMatches(e) }, evidence: [] }; }
/** Export kept evidence (a target's, or chosen ids) to one JSON file with a fingerprint. */
export async function evidenceExport(out: string, o: { target?: string; ids?: string[] } = {}) {
  if (!isAbsolute(out)) throw new Error('Give the full path of the file to write.');
  let recs: Evidence[] = [];
  if (o.target) recs = readEvidence(/^[0-9a-f]{64}$/.test(o.target) ? o.target : (await identify(o.target)).ref.sha256);
  if (o.ids?.length) { const want = new Set(o.ids); const pool = recs.length ? recs : evidenceTargets().flatMap((t) => readEvidence(t.sha256)); recs = pool.filter((e) => want.has(e.id)); const missing = o.ids.filter((i) => !recs.some((e) => e.id === i)); if (missing.length) throw new Error(`Not kept: ${missing.join(', ')}.`); }
  if (!recs.length) throw new Error('Nothing to export: give a target with kept evidence, or evidence ids.');
  return { report: exportEvidence(recs, out, FILE_LENS_VERSION), evidence: [] };
}
export function evidenceImport(file: string) { return { report: importEvidence(file), evidence: [] }; }
/** Compare two evidence exports (or a target's kept evidence, by path or SHA-256). */
export async function evidenceCompare(a: string, b: string) {
  const load = async (x: string): Promise<{ label: string; recs: Evidence[]; problem?: string | null }> => {
    if (x.endsWith('.json') && existsSync(x)) { const r = readExport(x); return { label: x, recs: r.exp.records, problem: r.problem }; }
    const sha = /^[0-9a-f]{64}$/.test(x) ? x : (await identify(x)).ref.sha256; return { label: `kept evidence of ${x}`, recs: readEvidence(sha) };
  };
  const [A, B] = await Promise.all([load(a), load(b)]); const c = compareEvidence(A.recs, B.recs);
  const notes = [A, B].filter((x) => x.problem).map((x) => `${x.label}: ${x.problem}.`);
  return { report: { a: A.label, b: B.label, notes, summary: `${c.same} the same, ${c.changed.length} changed, ${c.onlyA.length} only in A, ${c.onlyB.length} only in B.`, ...c }, evidence: [] };
}

/** Open a file, folder or website as a target (it becomes the active one); code: true also starts the code analysis. */
export async function targetOpen(path: string, o: { code?: boolean } = {}) {
  const o2 = await identify(path); const p = o2.ref.path ?? path;
  let t = [...openTargets.values()].find((x) => x.path === p && x.sha256 === o2.ref.sha256);
  if (!t) { t = { id: `t${nextTarget++}`, path: p, name: o2.ref.name, kind: o2.ref.kind, sha256: o2.ref.sha256, size: o2.ref.size, opened: new Date().toISOString() }; openTargets.set(t.id, t); }
  activeTarget = t.id; let functions: number | undefined;
  if (o.code) functions = (await code(p)).overview.functions.length;
  return { report: { ...t, active: true, functions, hint: `Use "${t.id}" or "active" in place of the path in any tool.` }, evidence: [] };
}
async function codeOpen(p: string) { try { return (await sessions.get(p))?.stamp === stampAt(p); } catch { return false; } }
export async function targetsList() {
  const list = await Promise.all([...openTargets.values()].map(async (t) => ({ ...t, active: t.id === activeTarget, codeAnalysed: await codeOpen(t.path) })));
  return { report: { active: activeTarget, targets: list }, evidence: [] };
}
export function targetSelect(id: string) {
  const t = openTargets.get(id) ?? [...openTargets.values()].find((x) => x.path === id || x.name === id);
  if (!t) throw new Error(`No open target ${id} (see filelens_targets).`); activeTarget = t.id; return { report: { ...t, active: true }, evidence: [] };
}
/** Close a target (default the active one): its code analysis is stopped; kept evidence, names and notebook stay. */
export function targetClose(id?: string) {
  const t = id ? openTargets.get(id) ?? [...openTargets.values()].find((x) => x.path === id) : activeTarget ? openTargets.get(activeTarget) : undefined;
  if (!t) throw new Error(id ? `No open target ${id}.` : 'No target is active.');
  const s = sessions.get(t.path); if (s) { s.then((e) => e.session.close(), () => {}); sessions.delete(t.path); }
  openTargets.delete(t.id); if (activeTarget === t.id) activeTarget = [...openTargets.keys()].pop() ?? null;
  return { report: { closed: t.id, name: t.name, active: activeTarget, kept: 'Evidence, your names and comments, and the notebook stay on disk.' }, evidence: [] };
}
/** The session: active target, open targets, code analyses running, File Lens version and helper programs found. */
export async function sessionShow() {
  const t = (await targetsList()).report; const d = setupDoctor({ versions: false });
  return { report: { fileLens: FILE_LENS_VERSION, active: t.active ? t.targets.find((x) => x.id === t.active) : null, targets: t.targets.length, codeAnalyses: sessions.size, maxCodeAnalyses: MAX_SESSIONS, helpers: d.summary, essentialMissing: d.essentialMissing }, evidence: [] };
}

/** A Windows program's signature followed to its root; online: true fetches missing issuers and checks revocation. */
export async function signatureChainOf(path: string, o: { online?: boolean } = {}) {
  const op = await identify(path); const b = readWhole(op.ref);
  if (!(op.triage.kind.startsWith('pe-') || op.triage.kind.startsWith('dotnet-'))) throw new Error(`${op.ref.name} is not a Windows program.`);
  const pe = inspectPe(b); const sig = await verifyAuthenticode(b, pe.signatureLayout);
  if (!sig.present) return { target: op.ref, report: { signed: false, verdict: 'Not signed.' }, evidence: [makeEvidence(op.ref, 'signature-chain', 'The program has no Authenticode signature.', 'PE certificate table (data directory 4) is empty')] };
  const certs = signatureCertificates(b, pe.signatureLayout.certTable);
  const t = sig.timestamp?.time ? new Date(sig.timestamp.time) : undefined;
  const r = await signatureChain(certs, { signerSerial: sig.signer?.serial, at: t && !Number.isNaN(t.getTime()) ? t : undefined, online: o.online });
  const report = { signed: true, fileHashMatches: sig.fileHashMatches, signatureValid: sig.signatureValid, timestamp: sig.timestamp ?? null, certificatesInSignature: certs.length, ...r };
  return { target: op.ref, report, evidence: [makeEvidence(op.ref, 'signature-chain', `${r.verdict} Chain: ${r.chain.map((c) => c.name).join(' ← ')}.`, `Authenticode PKCS#7 certificates, ${trustListName()}${o.online ? ', CA Issuers and CRL downloads' : ''}`, 'derived')] };
}
const trustListName = () => 'this computer\'s trust list (/etc/ssl/certs)';

/** Ends everything that was opened or started here. The answer is there once Ghidra has ended too (null: it was not running). */
export function closeAll(): Promise<void> | null {
  openTargets.clear(); activeTarget = null;
  for (const s of sessions.values()) s.then((e) => e.session.close(), () => {});
  sessions.clear();
  void gdbSessions.endAll();
  void rizinDebugSessions.endAll();
  void fridaPcSessions.endAll();
  return stopGhidra();
}

const hex = (n: number) => '0x' + n.toString(16);

/** Accepts 0x-hex, decimal, or a function/import name. */
async function resolveAddress(e: CodeEntry, where: string | number): Promise<{ addr: number; label: string }> {
  if (typeof where === 'number') return { addr: where, label: hex(where) };
  const w = String(where).trim();
  if (/^0x[0-9a-f]+$/i.test(w)) return { addr: parseInt(w, 16), label: w };
  if (/^\d+$/.test(w)) return { addr: Number(w), label: hex(Number(w)) };
  const fn = e.overview.functions.find((f) => f.name === w) ?? e.overview.functions.find((f) => f.name.endsWith('.' + w));
  if (fn) return { addr: fn.addr, label: fn.name };
  const notes = loadCodeNotes(e.ref.sha256), mine = Object.entries(notes.names).find(([, v]) => v.name === w); if (mine) return { addr: parseInt(mine[0], 16), label: w };
  const imp = e.overview.imports.find((i) => i.name === w);
  if (imp) return { addr: imp.addr, label: `${imp.name}${imp.library ? ` (${imp.library})` : ''}` };
  throw new Error(`No function or import named "${w}". Use filelens_functions to search names.${notes.problem ? ` ${notes.problem}` : ''}`);
}

export async function codeOverview(path: string) {
  const e = await code(path);
  const o = e.overview;
  return {
    target: e.ref, format: o.format, arch: o.arch, bits: o.bits, baseAddress: hex(o.baseAddress), analysis: o.analysis, seconds: o.seconds,
    functions: o.functions.filter((f) => !f.isImport).length, imports: o.imports.length, strings: o.strings.length,
    decompiledWithGhidra: readDecompileCache(ghidraCacheRoot(), e.ref.sha256)?.decompiled ?? 0,
  };
}

export async function listFunctions(path: string, opts: { query?: string; sort?: 'address' | 'size' | 'callers' | 'name'; offset?: number; limit?: number } = {}) {
  const e = await code(path);
  const q = (opts.query ?? '').toLowerCase();
  let fns = e.overview.functions.filter((f) => !f.isImport && (!q || f.name.toLowerCase().includes(q)));
  const by = { address: (a: typeof fns[0], b: typeof fns[0]) => a.addr - b.addr, size: (a: typeof fns[0], b: typeof fns[0]) => b.size - a.size, callers: (a: typeof fns[0], b: typeof fns[0]) => b.callers - a.callers, name: (a: typeof fns[0], b: typeof fns[0]) => a.name.localeCompare(b.name) };
  fns = [...fns].sort(by[opts.sort ?? 'address']);
  const offset = Math.max(0, opts.offset ?? 0), limit = Math.min(1000, Math.max(1, opts.limit ?? 200));
  return { total: fns.length, offset, functions: fns.slice(offset, offset + limit).map((f) => ({ address: hex(f.addr), name: f.name, size: f.size, blocks: f.blocks, callers: f.callers, callees: f.callees })) };
}

export async function listImports(path: string, opts: { query?: string } = {}) {
  const e = await code(path);
  const q = (opts.query ?? '').toLowerCase();
  return { imports: e.overview.imports.filter((i) => !q || i.name.toLowerCase().includes(q) || i.library.toLowerCase().includes(q)).map((i) => ({ address: hex(i.addr), name: i.name, library: i.library })) };
}

export async function findStrings(path: string, opts: { query?: string; offset?: number; limit?: number } = {}) {
  const e = await code(path);
  const q = (opts.query ?? '').toLowerCase();
  const all = e.overview.strings.filter((s) => !q || s.text.toLowerCase().includes(q));
  const offset = Math.max(0, opts.offset ?? 0), limit = Math.min(1000, Math.max(1, opts.limit ?? 200));
  return { total: all.length, offset, strings: all.slice(offset, offset + limit).map((s) => ({ address: hex(s.addr), text: s.text, section: s.section })) };
}

/**
 * A function's control-flow map: its blocks (straight runs of instructions) and where each can go next, with the
 * branches, loops (a jump back to an earlier block) and exits, and its complexity (edges − blocks + 2).
 */
export async function flowMap(path: string, where: string | number) {
  const e = await code(path);
  const { addr } = await resolveAddress(e, where);
  const m = await e.session.flowMap(addr);
  const n = m.blocks.length; const loops = m.blocks.flatMap((b) => b.next.filter((t) => t <= b.addr).map((t) => ({ from: hex(b.addr), back_to: hex(t) })));
  const branches = m.blocks.filter((b) => b.kind === 'branch').length; const exits = m.blocks.filter((b) => b.kind === 'return' || b.kind === 'end').length;
  const complexity = n ? m.edges - n + 2 : 0;
  const summary = `${m.fn.name} at ${hex(m.fn.addr)}: ${n} blocks, ${m.edges} edges, ${branches} branches, ${loops.length} loop(s), ${exits} exit(s), complexity ${complexity}`;
  const evidence = [makeEvidence(e.ref, 'code-function', `Control flow of ${summary}`, `${engineName(e)} blocks @ ${hex(m.fn.addr)}`)];
  return {
    function: { address: hex(m.fn.addr), name: m.fn.name, size: m.fn.size }, engine: m.engine, summary,
    blocks: m.blocks.map((b) => ({ address: hex(b.addr), size: b.size, instructions: b.ops, kind: b.kind, ...(b.jump !== undefined ? { jump: hex(b.jump) } : {}), ...(b.fail !== undefined ? { otherwise: hex(b.fail) } : {}), next: b.next.map(hex) })),
    loops, complexity, evidence,
  };
}
export async function disassemble(path: string, where: string | number, opts: { maxInstructions?: number } = {}) {
  const e = await code(path);
  const { addr } = await resolveAddress(e, where);
  const d = await e.session.functionDetail(addr, Math.min(20000, opts.maxInstructions ?? 3000));
  const evidence = [makeEvidence(e.ref, 'code-function', `Function ${d.fn.name} at ${hex(d.fn.addr)} (${d.ops.length} instructions) is called from ${d.callers.length} place(s) and calls: ${d.callees.map((x) => x.fn ?? hex(x.to)).slice(0, 25).join(', ') || 'nothing'}`, `${engineName(e)} instructions, callers and calls @ ${hex(d.fn.addr)}`)];
  return {
    function: { address: hex(d.fn.addr), name: d.fn.name, size: d.fn.size, blocks: d.fn.blocks },
    instructions: (() => {
      // A note at an address inside an instruction shows on that instruction.
      const n = loadCodeNotes(e.ref.sha256); const at = (box: Record<string, { text?: string; label?: string }>, i: number) => { const lo = d.ops[i].addr, hi = d.ops[i + 1]?.addr ?? lo + Math.max(1, d.ops[i].bytes.length / 2); return Object.entries(box).filter(([a]) => { const v = parseInt(a, 16); return v >= lo && v < hi; }).map(([, v]) => v.text ?? v.label ?? ''); };
      return [...(n.problem ? [`; ${n.problem}`] : []), ...d.ops.flatMap((o, i) => [...at(n.comments, i).flatMap((t) => t.split('\n').map((l) => `; ${l}`)), ...at(n.bookmarks, i).map((l) => `; ★ ${l}`), `${hex(o.addr)}  ${o.text}${o.target ? `  ; → ${o.target}` : ''}${at(n.inline, i).map((t) => `  ; ${t}`).join('')}`])];
    })(),
    truncated: d.truncated,
    calledFrom: d.callers.map((r) => ({ at: hex(r.from), function: r.fn ?? null, kind: r.type })),
    calls: d.callees.map((r) => ({ address: hex(r.to), name: r.fn ?? null })),
    evidence,
  };
}

export async function whoUses(path: string, what: string | number, opts: { isString?: boolean } = {}) {
  const e = await code(path);
  let addr: number, label: string;
  if (opts.isString) {
    const s = e.overview.strings.find((x) => x.text === what) ?? e.overview.strings.find((x) => x.text.includes(String(what)));
    if (!s) throw new Error(`No string containing "${what}" was found.`);
    addr = s.addr; label = `"${s.text.slice(0, 120)}"`;
  } else ({ addr, label } = await resolveAddress(e, what));
  const refs = await e.session.xrefsTo(addr);
  const evidence = [makeEvidence(e.ref, 'code-xrefs', `${label} at ${hex(addr)} is referenced from ${refs.length} place(s): ${refs.slice(0, 12).map((r) => `${r.fn ?? '?'}@${hex(r.from)}`).join(', ')}${refs.length > 12 ? ', …' : ''}`, `${engineName(e)} references @ ${hex(addr)}`)];
  return { target: label, address: hex(addr), uses: refs.map((r) => ({ at: hex(r.from), kind: r.type, function: r.fn ?? null, functionAddress: r.fnAddr !== undefined ? hex(r.fnAddr) : null, instruction: r.text ?? null })), evidence };
}

export function ghidraCacheRoot(): string {
  // Same folder as the desktop app, so a decompile done in either is reused by both.
  return join(homedir(), 'Documents', 'File Lens', 'Ghidra projects');
}

function ghidraScriptDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const c of [join(here, 'ghidra'), join(here, '..', 'electron', 'ghidra')]) if (existsSync(join(c, 'FileLensDecompile.java'))) return c;
  throw new Error('The File Lens Ghidra script is missing.');
}

/** File Lens's own decompiler works from File Lens's own analysis: the session's, or one made for it when rizin read the program. */
const builtinFor = new Map<string, Promise<BuiltinSession>>();
async function builtinOf(e: CodeEntry): Promise<BuiltinSession> {
  if (e.session.engine === 'built-in') return e.session;
  const key = e.ref.sha256; let s = builtinFor.get(key);
  if (!s) {
    s = (async () => { const b = new BuiltinSession(e.ref.path!); await b.analyse(() => {}); const notes = loadCodeNotes(e.ref.sha256, e.ref.path!); await b.applyNames(Object.entries(notes.names).map(([a, v]) => ({ addr: parseInt(a, 16), name: v.name }))); return b; })();
    builtinFor.set(key, s); s.catch(() => builtinFor.delete(key));
  }
  return s;
}
const BUILTIN_NOTE = "File Lens's own decompiler: control flow, calls, strings and arithmetic are read from the machine code; names (param_1, local_10) and types are guesses, and goto marks flow it could not put into if/while/switch. The disassembly is the ground truth.";

/** Where Ghidra finds a function: the file, the address File Lens gives its first byte, the function's address and name. */
type GhidraPlace = { ref: TargetRef; base: number; addr: number; name?: string };
/**
 * A function's place from the program's own table of names, with the names you gave. Working through a whole big library first takes minutes,
 * and Ghidra does that again by itself. Null when the table doesn't say for certain which one is meant, or File Lens's own decompiler is used:
 * then the whole program is analysed as usual.
 */
async function placeByName(path: string, where: string | number, asked: boolean): Promise<GhidraPlace | null> {
  const p = absolute(path); if (sessions.has(p)) return null;
  let img: Image, stamp: string; try { stamp = stampAt(p); img = loadImage(new Uint8Array(readFileSync(p))); } catch { return null; }
  if (img.arch === 'x86' && !asked) return null;
  const { ref, stamp: read } = await identify(p); if (read !== stamp) return null; // replaced in between
  const mine = new Map(Object.entries(loadCodeNotes(ref.sha256, p).names).map(([a, v]) => [parseInt(a, 16), v.name]));
  const runs = (a: number) => img.sections.some((s) => s.exec && a >= s.addr && a < s.addr + s.size); // a library can also hand out data by name
  const table = img.symbols.filter((s) => s.kind !== 'object' && runs(s.addr)).map((s) => ({ addr: s.addr, name: mine.get(s.addr) ?? s.name }));
  const w = String(where).trim(), at = typeof where === 'number' ? where : /^(0x[0-9a-f]+|\d+)$/i.test(w) ? Number(w) : null;
  const named = [...table, ...[...mine].map(([addr, name]) => ({ addr, name })), ...img.imports.map((i) => ({ addr: i.slot, name: i.name }))];
  const those = (is: (name: string) => boolean) => new Set(named.filter((s) => is(s.name)).map((s) => s.addr));
  let found = at !== null ? new Set([at]) : those((n) => n === w); if (!found.size) found = those((n) => n.endsWith(`.${w}`));
  const f = found.size === 1 ? table.find((s) => found.has(s.addr)) : undefined;
  return f ? { ref, base: img.base, ...f } : null;
}
/** Ghidra works for minutes in a process of its own. Is File Lens told to end meanwhile, then Ghidra ends first instead of working on unseen. */
async function ghidraRun(o: Parameters<typeof runGhidra>[0]) {
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const, end = (s: NodeJS.Signals) => void Promise.resolve(stopGhidra()).then(() => process.exit(s === 'SIGINT' ? 130 : 143));
  for (const s of signals) process.on(s, end);
  try { return await runGhidra(o); } finally { for (const s of signals) process.off(s, end); }
}
/** C-like code from Ghidra for one function. The first time per file takes minutes; after that it is kept. */
async function ghidraCode(ghidra: string, p: GhidraPlace, onProgress: (s: string) => void) {
  let cache = readDecompileCache(ghidraCacheRoot(), p.ref.sha256);
  const have = () => cache?.functions.find((f) => f.entry === p.addr);
  if (!have()) cache = await ghidraRun({ analyzeHeadless: ghidra, scriptDir: ghidraScriptDir(), cacheRoot: ghidraCacheRoot(), path: p.ref.path!, sha256: p.ref.sha256, baseAddress: p.base, addresses: [p.addr], limit: 100_000, onProgress });
  const f = have(); if (!f) throw new Error(`Ghidra has no function at ${hex(p.addr)}.`);
  const name = p.name ?? f.name;
  return {
    function: { address: hex(f.entry), name, ghidraName: f.name }, code: f.code ?? null, error: f.error ?? null, engine: 'Ghidra',
    note: "Ghidra's reconstruction: names, types and some logic are guesses; the disassembly is the ground truth.",
    evidence: f.code ? [makeEvidence(p.ref, 'code-decompile', `Ghidra C code for ${name} at ${hex(f.entry)} (${f.code.split('\n').length} lines; Ghidra name ${f.name})`, `Ghidra decompiler @ ${hex(f.entry)}`, 'derived')] : [],
  };
}

/** C-like code for one function (or "all"): File Lens's own decompiler by default for x86 and x86-64; Ghidra when asked or for other processors. */
export async function decompile(path: string, where: string | number, onProgress: (s: string) => void = () => {}, engine?: string) {
  const ghidra = findTool('analyzeHeadless');
  const want = (engine ?? '').toLowerCase();
  if (want && !['built-in', 'builtin', 'filelens', 'ghidra'].includes(want)) throw new Error('engine is "built-in" or "ghidra".');
  const named = ghidra && where !== 'all' && (!want || want === 'ghidra') ? await placeByName(path, where, want === 'ghidra') : null;
  if (named) return ghidraCode(ghidra!, named, onProgress);
  const e = await code(path);
  const useBuiltin = want === 'ghidra' ? false : want ? true : e.overview.arch === 'x86' || !ghidra;
  if (useBuiltin) {
    const b = await builtinOf(e);
    if (!b.canDecompile) throw new Error(`File Lens's own decompiler reads x86 and x86-64 code; this program is ${e.overview.arch}${e.overview.bits === 64 ? ' 64-bit' : ''}.${ghidra ? ' Use engine "ghidra".' : ' Install Ghidra for C code, or use the disassembly and flow map.'}`);
    if (where === 'all') {
      let ok = 0, failed = 0; const t0 = Date.now();
      for (const f of e.overview.functions) { if (f.isImport) continue; try { b.decompile(f.addr); ok++; } catch { failed++; } }
      return { decompiled: ok, failed, engine: 'File Lens built-in decompiler', seconds: Math.round((Date.now() - t0) / 100) / 10 };
    }
    const addr = (await resolveAddress(e, where)).addr;
    const d = b.decompile(addr);
    const name = e.overview.functions.find((x) => x.addr === d.addr)?.name ?? d.name;
    return {
      function: { address: hex(d.addr), name }, code: d.code, error: null, engine: 'File Lens built-in decompiler', blocks: d.blocks, gotos: d.gotos,
      note: BUILTIN_NOTE,
      evidence: [makeEvidence(e.ref, 'code-decompile', `C code for ${name} at ${hex(d.addr)} (${d.code.split('\n').length} lines, ${d.blocks} blocks${d.gotos ? `, ${d.gotos} goto` : ''})`, `File Lens built-in decompiler @ ${hex(d.addr)}`, 'derived')],
    };
  }
  if (!ghidra) throw new Error("Ghidra is not installed (analyzeHeadless not found on PATH).");
  if (where === 'all') {
    const cache = await ghidraRun({ analyzeHeadless: ghidra, scriptDir: ghidraScriptDir(), cacheRoot: ghidraCacheRoot(), path: e.ref.path!, sha256: e.ref.sha256, baseAddress: e.overview.baseAddress, addresses: e.overview.functions.filter((f) => !f.isImport).map((f) => f.addr), limit: 100_000, onProgress });
    return { decompiled: cache.decompiled, failed: cache.functions.filter((f) => f.error).length, cacheFolder: join(ghidraCacheRoot(), e.ref.sha256) };
  }
  const { addr } = await resolveAddress(e, where), fn = e.overview.functions.find((f) => f.addr === addr) ?? e.session.containing(addr);
  return ghidraCode(ghidra, { ref: e.ref, base: e.overview.baseAddress, addr: fn?.addr ?? addr, name: fn?.name }, onProgress);
}

/** What an installed app or game folder is made with, its main program, and the tools to use next. */
export async function appFolder(path: string) {
  const o = await identify(path); if (o.ref.kind !== 'folder') throw new Error(`${o.ref.name} is not a folder.`);
  const r = explainAppFolder(o.ref.path ?? path);
  return { target: o.ref, report: r, evidence: r.whatItIs.map((w) => makeEvidence(o.ref, 'app-folder', `${w.kind} (${w.confidence}): ${w.why.join('; ')}`, 'file names, sizes and first bytes in the folder', w.confidence === 'certain' ? 'observed' : 'derived')) };
}
/** Every function of a program as C, one file each, plus index.md (Ghidra's work is cached, so a second run is quick). */
export async function decompileToFolder(path: string, outDir: string, onProgress: (s: string) => void = () => {}, engine?: string) {
  if (!isAbsolute(outDir)) throw new Error('Give the full path of the folder to write into.');
  const e = await code(path);
  const want = (engine ?? '').toLowerCase();
  if (want !== 'ghidra' && (want || e.overview.arch === 'x86' || !findTool('analyzeHeadless'))) {
    const b = await builtinOf(e);
    if (!b.canDecompile) throw new Error(`File Lens's own decompiler reads x86 and x86-64 code; this program is ${e.overview.arch}. Use engine "ghidra".`);
    mkdirSync(outDir, { recursive: true }); const used = new Set<string>(); const rows: string[] = []; let written = 0, failed = 0;
    const fns = e.overview.functions.filter((f) => !f.isImport);
    for (const [i, f] of fns.entries()) {
      if (i % 200 === 0) onProgress(`${i.toLocaleString('en-US')} of ${fns.length.toLocaleString('en-US')} functions`);
      let file = `${hex(f.addr).slice(2).padStart(8, '0')}_${f.name.replace(/[^\w.-]+/g, '_').slice(0, 80)}.c`;
      for (let k = 2; used.has(file); k++) file = file.replace(/(_\d+)?\.c$/, `_${k}.c`); used.add(file);
      try { const d = b.decompile(f.addr); writeFileSync(join(outDir, file), `// ${f.name} at ${hex(f.addr)} in ${e.ref.name} (sha256 ${e.ref.sha256})\n// ${BUILTIN_NOTE}\n\n${d.code}\n`); written++; rows.push(`| ${hex(f.addr)} | ${f.name} | [${file}](${file}) |`); }
      catch (err) { failed++; rows.push(`| ${hex(f.addr)} | ${f.name} | not decompiled: ${String((err as Error).message).slice(0, 80)} |`); }
    }
    writeFileSync(join(outDir, 'index.md'), `# ${e.ref.name}: C code for every function\n\nSHA-256 ${e.ref.sha256}. File Lens built-in decompiler. ${written} functions written, ${failed} not decompiled.\n\n| Address | Function | File |\n|---|---|---|\n${rows.join('\n')}\n`);
    return { target: e.ref, report: { outDir, written, failed, index: join(outDir, 'index.md'), engine: 'File Lens built-in decompiler' }, evidence: [makeEvidence(e.ref, 'code-decompile-all', `C code for ${written} functions written to ${outDir}`, 'File Lens built-in decompiler, every function', 'derived')] };
  }
  const r = await decompile(path, 'all', onProgress, 'ghidra') as { decompiled: number; failed: number };
  const cache = readDecompileCache(ghidraCacheRoot(), e.ref.sha256); if (!cache) throw new Error('Ghidra wrote no results.');
  mkdirSync(outDir, { recursive: true }); const used = new Set<string>(); const rows: string[] = []; let written = 0;
  const nameAt = new Map(e.overview.functions.map((f) => [f.addr, f.name]));
  for (const f of [...cache.functions].sort((a, b) => a.entry - b.entry)) {
    const name = nameAt.get(f.entry) ?? f.name; let file = `${hex(f.entry).slice(2).padStart(8, '0')}_${name.replace(/[^\w.-]+/g, '_').slice(0, 80)}.c`;
    for (let k = 2; used.has(file); k++) file = file.replace(/(_\d+)?\.c$/, `_${k}.c`); used.add(file);
    if (f.code) { writeFileSync(join(outDir, file), `// ${name} at ${hex(f.entry)} in ${e.ref.name} (sha256 ${e.ref.sha256})\n// Ghidra's reconstruction: names, types and some logic are guesses; the disassembly is the ground truth.\n\n${f.code}`); written++; }
    rows.push(`| ${hex(f.entry)} | ${name} | ${f.code ? `[${file}](${file})` : `failed: ${String(f.error ?? '').slice(0, 80)}`} |`);
  }
  writeFileSync(join(outDir, 'index.md'), `# ${e.ref.name}: C code for every function\n\nSHA-256 ${e.ref.sha256}. ${written} functions written, ${cache.functions.length - written} failed.\n\n| Address | Function | File |\n|---|---|---|\n${rows.join('\n')}\n`);
  return { target: e.ref, report: { outDir, written, failed: cache.functions.length - written, index: join(outDir, 'index.md'), engine: 'Ghidra', ghidraRan: r.decompiled }, evidence: [makeEvidence(e.ref, 'code-decompile-all', `C code for ${written} functions written to ${outDir}`, 'Ghidra decompiler, every function', 'derived')] };
}

/** What a program or library offers to others, read from its tables without analysing it. */
export async function exportsOf(path: string, o: { query?: string; offset?: number; limit?: number } = {}) {
  const op = await identify(path); const b = readWhole(op.ref); const q = (o.query ?? '').toLowerCase();
  const offset = Math.max(0, o.offset ?? 0), limit = Math.min(5000, Math.max(1, o.limit ?? 500));
  if (op.triage.kind.startsWith('pe-') || op.triage.kind.startsWith('dotnet-')) {
    const pe = inspectPe(b); const base = BigInt(pe.imageBase); const t = (pe.exports.table ?? []).filter((x) => !q || `${x.name ?? ''} ${x.forwarder ?? ''}`.toLowerCase().includes(q));
    const rows = t.slice(offset, offset + limit).map((x) => ({ ordinal: x.ordinal, name: x.name ?? null, address: x.forwarder ? null : `0x${(base + BigInt(x.rva)).toString(16)}`, rva: `0x${x.rva.toString(16)}`, forwardedTo: x.forwarder ?? null }));
    const fwd = (pe.exports.table ?? []).filter((x) => x.forwarder).length, unnamed = (pe.exports.table ?? []).filter((x) => !x.name).length;
    return { target: op.ref, report: { format: 'Windows', dllName: pe.exports.dllName ?? null, ordinalBase: pe.exports.ordinalBase ?? null, total: pe.exports.table?.length ?? 0, matched: t.length, forwarded: fwd, byOrdinalOnly: unnamed, offset, exports: rows },
      evidence: [makeEvidence(op.ref, 'exports', `${pe.exports.table?.length ?? 0} exported function(s) (${fwd} forwarded, ${unnamed} by ordinal only)${pe.exports.dllName ? ` from ${pe.exports.dllName}` : ''}`, 'PE export directory (data directory 0)')] };
  }
  if (op.triage.kind.startsWith('elf-')) {
    const e = inspectElf(b); const t = e.exportTable.filter((x) => !q || x.name.toLowerCase().includes(q));
    return { target: op.ref, report: { format: 'Linux', soname: e.soname ?? null, total: e.exportTable.length, matched: t.length, functions: e.exportTable.filter((x) => x.kind !== 'data').length, data: e.exportTable.filter((x) => x.kind === 'data').length, offset,
      exports: t.slice(offset, offset + limit).map((x) => ({ name: x.name, address: `0x${x.address.toString(16)}`, size: x.size, kind: x.kind, weak: x.weak })) },
      evidence: [makeEvidence(op.ref, 'exports', `${e.exportTable.length} exported symbol(s)${e.soname ? ` from ${e.soname}` : ''}`, 'ELF dynamic symbol table (.dynsym)')] };
  }
  throw new Error(`${op.ref.name} is not a Windows or Linux program or library.`);
}

/** Follow a feature through a JavaScript app (Electron or website) from text, an IPC channel, a function, a file or an address. */
export async function featureFollow(path: string, value: string, o: { kind?: SeedKind; depth?: number; limit?: number } = {}) {
  const ref = (await identify(path)).ref; const js = await collectJs(absolute(path));
  if (!js.scripts.length) throw new Error([`No JavaScript found in ${ref.name}.`, ...named(js.unread ?? [], 3)].join(' '));
  const r = followFeature(js.scripts, buildGraph(js.scripts), { kind: o.kind, value }, o);
  return { target: ref, report: { ...r, notes: [...r.notes, ...js.notes] }, evidence: [makeEvidence(ref, 'derived', r.summary, 'JavaScript parsed with Babel; IPC, bridges, calls and imports read from the code')] };
}

/** TypeScript to JavaScript with the same positions (Node's own type stripper), or null when it cannot. */
function stripTypes(text: string): string | null {
  const strip = (nodeModule as unknown as { stripTypeScriptTypes?: (t: string) => string }).stripTypeScriptTypes; if (!strip) return null;
  const warn = process.emitWarning; process.emitWarning = (() => undefined) as typeof process.emitWarning;
  try { return strip(text); } catch { return null; } finally { process.emitWarning = warn; }
}

/** A project's own source folder: every file (hash, language, lines), by language, build files, and its JavaScript/TypeScript code graph. */
export async function sourceImport(path: string, o: { query?: string; offset?: number; limit?: number; hash?: boolean } = {}) {
  const dir = absolute(path);
  // In a git working copy, committed files count even when .gitignore matches them.
  let tracked: Set<string> | undefined;
  if (existsSync(join(dir, '.git')) && findTool('git')) { try { tracked = new Set(execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8').split('\0').filter(Boolean)); } catch { tracked = undefined; } }
  const r = importSourceFolder(dir, { hash: o.hash, tracked });
  const code = r.files.filter((f) => /\.(m?[jt]s|c[jt]s)$/i.test(f.path) && f.bytes <= 2_000_000 && !/\.d\.ts$/.test(f.path)).slice(0, 3000);
  const scripts: { path: string; text: string }[] = []; let notStripped = 0;
  for (const f of code) { const t = readFileSync(join(dir, f.path), 'utf8'); if (/\.[cm]?ts$/i.test(f.path)) { const js = stripTypes(t); if (js === null) { notStripped++; continue; } scripts.push({ path: f.path, text: js }); } else scripts.push({ path: f.path, text: t }); }
  const g = scripts.length ? buildGraph(scripts) : null;
  const q = (o.query ?? '').toLowerCase(); const list = r.files.filter((f) => !q || f.path.toLowerCase().includes(q) || f.language.toLowerCase() === q);
  const offset = Math.max(0, o.offset ?? 0), limit = Math.min(5000, Math.max(1, o.limit ?? 200));
  const top = r.languages.slice(0, 4).map((l) => `${l.language} ${l.lines.toLocaleString()} lines`).join(', ');
  const summary = `${r.totals.files.toLocaleString()} file(s), ${r.totals.lines.toLocaleString()} lines (${top}); ${r.skippedIgnored} ignored by .gitignore or node_modules${r.cut ? '; listing stopped at its limit' : ''}.`;
  const notes = [...(notStripped ? [`${notStripped} TypeScript file(s) could not be read (TSX, or a Node without type stripping).`] : []), ...(g?.notes ?? [])];
  return { target: { path: dir, name: basename(dir) }, report: { folder: dir, summary, totals: r.totals, languages: r.languages, buildFiles: r.manifests, ignoreFiles: r.ignoreFiles, skipped: { ignored: r.skippedIgnored, hidden: r.skippedHidden }, listingCut: r.cut,
      code: g ? { files: g.totals.files, parsed: g.totals.parsed, functions: g.totals.functions, endpoints: g.endpoints.slice(0, 100), libraries: [...new Map(g.libraries.map((l) => [l.name, l])).values()].slice(0, 100), routes: g.routes.slice(0, 100), env: g.env.slice(0, 100), packages: g.packages.slice(0, 100) } : null,
      matched: list.length, offset, files: list.slice(offset, offset + limit), notes },
    evidence: [makeEvidence({ path: dir, name: basename(dir) } as TargetRef, 'derived', summary, 'folder walk honouring .gitignore; SHA-256 per file; JavaScript/TypeScript parsed with acorn after Node type stripping')] };
}

/** Two versions of a program and a recorded run of each: which run differences the code changes explain, and which code changes the runs never showed. */
export async function runtimeCorrelate(oldPath: string, newPath: string, runA: string, runB: string, o: { limit?: number } = {}) {
  const a = absolute(oldPath), b = absolute(newPath);
  for (const p of [a, b]) if (!existsSync(p) || !statSync(p).isFile()) throw new Error(`${p} is not a file: give the old and new program.`);
  const ra = loadRun(runA), rb = loadRun(runB); const c = compareRuns(ra, rb);
  const ta = textsIn(readFileSync(a)), tb = textsIn(readFileSync(b));
  const added = [...tb].filter((x) => !ta.has(x)), removed = [...ta].filter((x) => !tb.has(x));
  const sources: Record<string, { added: number; removed: number }> = { text: { added: added.length, removed: removed.length } };
  const cmp = await compare(a, b).catch(() => null);
  for (const d of cmp?.diffs ?? []) if ((d.added.length || d.removed.length) && /^(Web addresses|Remote pages|Imports|Exports|Dependencies|Packages|Classes|Permissions|Components)$/.test(d.facet)) { sources[d.facet] = { added: d.added.length, removed: d.removed.length }; added.push(...d.added); removed.push(...d.removed); }
  const files = c.files as { onlyA: string[]; onlyB: string[] };
  // The program itself has a different name in each run (v1, v2): that is not a difference in what it did.
  const self = (list: string[], name: string) => list.map((x) => x.split(name).join('(the program)'));
  const pa = self([...c.programsStarted.onlyA], basename(a)), pb = self([...c.programsStarted.onlyB], basename(b));
  const programs = { onlyA: pa.filter((x) => !pb.includes(x)), onlyB: pb.filter((x) => !pa.includes(x)) };
  const r = correlate({ added, removed, sources }, { output: c.output.map((x) => ({ op: x.op, text: x.line })), programs, network: c.network, files: { onlyA: files.onlyA, onlyB: files.onlyB }, filesRead: c.filesRead, differences: c.differences, transcriptA: ra.transcript, transcriptB: rb.transcript }, o);
  const ref = (await identify(b)).ref;
  return { target: ref, report: { old: a, new: b, runA: ra.id, runB: rb.id, ...r },
    evidence: [makeEvidence(ref, 'derived', r.summary, `text and facet differences of the two programs matched against compareRuns(${ra.id}, ${rb.id})`)] };
}

/** Software packages read without installing anything: .deb, .vsix, .nupkg, Maven/Gradle metadata, OCI image layouts. */
export async function packageInspect(kind: 'deb' | 'vsix' | 'nupkg' | 'maven' | 'oci', path: string, o: { query?: string; offset?: number; limit?: number; verify?: boolean } = {}) {
  const p = absolute(path); if (!existsSync(p)) throw new Error(`${p} does not exist.`);
  const isDir = statSync(p).isDirectory(); if (kind === 'oci' ? !isDir : isDir) throw new Error(kind === 'oci' ? 'Give the image layout folder.' : 'Give a file, not a folder.');
  const ref = isDir ? ({ path: p, name: basename(p) } as TargetRef) : (await identify(p)).ref;
  const r = kind === 'deb' ? inspectDeb(p, o) : kind === 'vsix' ? inspectVsix(p, o) : kind === 'nupkg' ? inspectNupkg(p, o) : kind === 'maven' ? inspectMavenGradle(p) : inspectOciLayout(p, o);
  const x = r as Record<string, unknown>;
  const what = kind === 'deb' ? `Debian package ${x.package} ${x.version} (${x.architecture}), ${(x.files as { total: number }).total} files, ${(x.maintainerScripts as unknown[]).length} maintainer script(s)`
    : kind === 'vsix' ? `VS Code extension ${x.id} ${x.version}, activates on ${(x.activationEvents as string[]).length} event(s)` : kind === 'nupkg' ? `NuGet package ${x.id} ${x.version}, ${(x.frameworks as string[]).length} framework(s)`
    : kind === 'maven' ? `${x.kind}: ${x.groupId ?? x.group}:${x.artifactId ?? x.module}:${x.version}` : `OCI image layout, ${(x.images as unknown[]).length} image(s), ${(x.blobs as { wrongDigest: string[] }).wrongDigest.length} blob(s) with a wrong digest`;
  return { target: ref, report: { summary: what, ...x }, evidence: [makeEvidence(ref, 'derived', what, `${kind} read from the file's own structure; nothing installed or fetched`)] };
}

/** Program details read from its own tables (REA 7.0 additions): overlay, unwind ranges, needed versions, debug link, DWARF units, YARA. */
export async function programExtra(kind: 'overlay' | 'unwind' | 'dependencies' | 'debuglink' | 'dwarf' | 'yara', path: string, o: { query?: string; offset?: number; limit?: number; rules?: string[] } = {}) {
  const op = await identify(path); const p = absolute(path);
  const r = kind === 'overlay' ? peOverlay(p) : kind === 'unwind' ? peUnwindRanges(p, o) : kind === 'dependencies' ? elfDependencies(p) : kind === 'debuglink' ? elfDebugLink(p) : kind === 'dwarf' ? dwarfUnits(p, o) : yaraMatches(p, (o.rules ?? []).map((x) => absolute(x)));
  const x = r as Record<string, unknown>;
  const summary = kind === 'overlay' ? `${x.overlayBytes} byte(s) after the sections${x.signed ? ', signature included' : ''}; ${(x.regions as unknown[]).length} region(s)`
    : kind === 'unwind' ? `${x.total} unwind range(s), ${x.withHandlers ?? 0} with handlers` : kind === 'dependencies' ? `${(x.needed as string[]).length} needed librar(ies); newest glibc ${x.newestGlibc ?? 'none'}`
    : kind === 'debuglink' ? `Debug link ${(x.debugLink as { file?: string } | null)?.file ?? 'none'}, build id ${x.buildId ?? 'none'}; ${(x.found as unknown[]).length} debug file(s) found here`
    : kind === 'dwarf' ? `${x.units} DWARF compile unit(s)` : `${x.matched} YARA rule(s) matched`;
  return { target: op.ref, report: { summary, ...x }, evidence: [makeEvidence(op.ref, 'derived', summary, kind === 'dwarf' ? 'readelf --debug-dump=info --dwarf-depth=1' : kind === 'yara' ? 'yara -s -m with the given rule files' : 'read from the program\'s own headers and sections')] };
}

/** Firmware details (REA 7.0 additions): vector tables, ESP32 settings storage, UEFI volumes/files/sections, taking UEFI parts out, UEFI variables. */
export async function firmwareExtra(kind: 'vectors' | 'nvs' | 'uefi' | 'uefi-extract' | 'uefi-vars', path: string, o: { arch?: 'arm-m' | 'riscv' | 'auto'; offset?: number; size?: number; loadAddress?: number; entries?: number; outDir?: string; select?: string; what?: 'pe32' | 'file' | 'raw'; query?: string; includeDeleted?: boolean } = {}) {
  const op = await identify(path); const p = absolute(path);
  if (kind === 'uefi-extract' && (!o.outDir || !isAbsolute(o.outDir))) throw new Error('Give the full path of the folder to write into.');
  const r = (kind === 'vectors' ? vectorTable(p, o) : kind === 'nvs' ? espNvs(p, o) : kind === 'uefi' ? uefiMap(p) : kind === 'uefi-extract' ? uefiExtract(p, o.outDir!, o) : uefiNvram(p, o)) as Record<string, unknown>;
  const t = r.totals as Record<string, number> | undefined;
  const summary = kind === 'vectors' ? `${r.arch} vector table: ${kind === 'vectors' && r.arch === 'RISC-V' ? `${r.entries} entr(ies)` : `reset ${r.reset}, stack ${r.initialStack}, ${r.interrupts} interrupt(s)`}`
    : kind === 'nvs' ? `${(r.values as unknown[]).length} setting(s) in ${(r.namespaces as unknown[]).length} namespace(s), ${(r.pages as unknown[]).length} page(s)`
    : kind === 'uefi' ? `${t!.volumes} firmware volume(s), ${t!.files} file(s) (${t!.named} named)` : kind === 'uefi-extract' ? `${r.written} part(s) written to ${r.outDir}` : `${t!.variables} variable(s) in ${t!.stores} store(s); ${t!.nvarEntries} AMI NVAR entr(ies)`;
  return { target: op.ref, report: { summary, ...r }, evidence: [makeEvidence(op.ref, 'derived', summary, kind === 'uefi' || kind === 'uefi-extract' ? 'UEFI firmware volumes, FFS files and sections (LZMA unpacked with xz)' : 'read from the image\'s own structures')] };
}

export function toolVersions() {
  const v = (cmd: string, args: string[]) => { try { return execFileSync(cmd, args, { timeout: 10000 }).toString().split('\n')[0].trim(); } catch { return null; } };
  return { rizin: findTool('rizin') ? v('rizin', ['-v']) : null, ghidra: findTool('analyzeHeadless'), node: process.version };
}

export { basename };

// ── Android phone over ADB ──────────────────────────────────────────────────

async function pickSerial(serial?: string): Promise<string> {
  const ready = (await Adb.listDevices()).filter((d) => d.state === 'device');
  if (serial) { if (!ready.some((d) => d.serial === serial)) throw new Error(`Phone ${serial} is not connected and ready.`); return serial; }
  if (!ready.length) throw new Error('No Android phone is connected and ready (USB debugging on, this computer allowed).');
  if (ready.length > 1) throw new Error(`Several phones are connected; pass serial (${ready.map((d) => d.serial).join(', ')}).`);
  return ready[0].serial;
}
const phoneRef = (pkg: string, version: string | undefined, serial: string): TargetRef => ({ name: pkg, kind: 'file', sha256: `android-app:${pkg}@${version ?? '?'}`, path: `adb://${serial}/${pkg}` });

export async function androidDevices() {
  const devices = await Adb.listDevices();
  const ready = devices.filter((d) => d.state === 'device');
  return { devices, details: await Promise.all(ready.map((d) => Adb.getDeviceInfo(d.serial))) };
}

export async function androidApps(opts: { serial?: string; system?: boolean; query?: string; app?: string }) {
  const serial = await pickSerial(opts.serial);
  if (opts.app) return { serial, app: await Adb.appRecord(serial, opts.app) };
  const apps = (await Adb.listApps(serial, opts.system === true)).filter((a) => !opts.query || a.name.includes(opts.query));
  return { serial, total: apps.length, apps };
}

export async function androidPullApp(pkg: string, opts: { serial?: string } = {}) {
  const serial = await pickSerial(opts.serial);
  const r = await Adb.pullApp(serial, pkg);
  const inspection = await inspectApk(r.base);
  return { serial, ...r, inspection, evidence: [makeEvidence(phoneRef(pkg, r.record.versionName, serial), 'device-pull', `Copied ${r.files.length} APK file(s) of ${pkg} from the phone to ${r.dir}`, `adb pull (pm path ${pkg})`), ...inspection.evidence] };
}

/** Where the Frida trace script and runner are: next to the source in development, in resources/frida when installed. */
export function fridaResources(): { script: string; runner: string } {
  const here = dirname(fileURLToPath(import.meta.url));
  const dirs = [join(here, '..', 'electron', 'frida'), join(here, '..', 'frida'), join(here, 'frida'), join((process as { resourcesPath?: string }).resourcesPath ?? '', 'frida')];
  const dir = dirs.find((d) => existsSync(join(d, 'trace.bundle.js')) && existsSync(join(d, 'runner.py')));
  if (!dir) throw new Error('The Frida trace script is missing (run npm run agent:build).');
  setFridaDir(dir);
  return { script: join(dir, 'trace.bundle.js'), runner: join(dir, 'runner.py') };
}

/** Makes the traceable copy (Frida gadget added, re-signed) of an app on the phone or of APK files. */
export async function androidMakeTraceable(target: string, opts: { serial?: string } = {}) {
  let files: string[];
  let abis: string[];
  if (/\.apk$/i.test(target) || existsSync(target)) {
    const p = resolve(target);
    files = statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.apk')).sort((a, b) => (a === 'base.apk' ? -1 : b === 'base.apk' ? 1 : a.localeCompare(b))).map((f) => join(p, f)) : [p];
    let serial: string | undefined;
    try { serial = await pickSerial(opts.serial); } catch { /* no phone: use arm64 */ }
    abis = serial ? (await Adb.getDeviceInfo(serial)).abis : ['arm64-v8a', 'armeabi-v7a'];
  } else {
    const serial = await pickSerial(opts.serial);
    const pulled = await Adb.pullApp(serial, target);
    files = [pulled.base, ...pulled.files.filter((f) => f !== pulled.base)];
    abis = (await Adb.getDeviceInfo(serial)).abis;
  }
  fridaResources();
  const copy = await makeTraceableCopy(files, abis);
  return { ...copy, originals: files, tools: await fridaTools() };
}

/** Installs APK files on the phone; replace removes an app installed with a different signature first (deletes its data). */
export async function androidInstall(files: string[], opts: { serial?: string; replace?: boolean; confirmed: boolean }) {
  if (opts.confirmed !== true) throw new Error('Installing changes the phone. Pass i_understand_this_changes_the_phone: true only if the person asked for it.');
  const serial = await pickSerial(opts.serial);
  const paths = files.map((f) => resolve(f));
  // Clean room doesn't open the app, not for its name either: which one it was, the phone says.
  if (cleanRoomOn()) return { serial, ...await Adb.installReplacing(serial, null, paths, opts.replace === true) };
  const { decodeAndroidManifest } = await import('../src/features/apk-lens/lib/decodeAndroidManifest');
  // Only the manifest is read, for the package name (under 1 MB in real apps).
  const zip = await Zip.open(readFileSync(paths.find((p) => p.endsWith('base.apk')) ?? paths[0]), 16 * 1024 * 1024);
  const manifest = await zip.bytes(zip.file('AndroidManifest.xml')!, 16 * 1024 * 1024).catch((e: Error) => { throw new Error(`${e.message} Nothing was installed.`); });
  const pkg = decodeAndroidManifest(manifest.buffer as ArrayBuffer).packageName;
  if (!pkg) throw new Error('Could not read the package name.');
  const r = await Adb.installReplacing(serial, pkg, paths, opts.replace === true);
  return { serial, ...r, traceable: await Adb.hasGadget(serial, pkg) };
}

export async function androidRunAndWatch(pkg: string, opts: { serial?: string; seconds?: number; explore?: number; confirmed: boolean; trace?: boolean }) {
  if (opts.confirmed !== true) throw new Error('This starts the app on the phone. Pass i_understand_this_starts_the_app: true only if the person asked for it.');
  const serial = await pickSerial(opts.serial);
  const r = await Adb.observeApp({ serial, pkg, seconds: opts.seconds, explore: opts.explore, trace: opts.trace ? fridaResources() : undefined });
  const ref = phoneRef(pkg, r.versionName, serial);
  const src = `run and watch, ${r.seconds} s${r.explore ? `, ${r.explore} random taps` : ''}`;
  const evidence = [makeEvidence(ref, 'runtime', `Ran ${pkg}: ${r.windows.length} window(s), ${r.connections.length} connection(s), ${r.crashes.length} crash(es)`, src)];
  for (const c of r.connections) evidence.push(makeEvidence(ref, 'runtime', `Network: ${c.proto} ${c.remote}:${c.port}${c.hostname ? ` (reverse name ${c.hostname})` : ''}${c.note ? ` — ${c.note}` : ''}`, `${src}; /proc/net, uid ${r.uid}`));
  for (const c of r.crashes) evidence.push(makeEvidence(ref, 'runtime', `Crash: ${c.split('\n').slice(0, 3).join(' | ')}`, `${src}; logcat`));
  for (const e of r.trace?.events ?? []) evidence.push(traceEvidence(ref, e, src));
  return { ...r, screens: r.screens.map((s) => ({ at: s.at, window: s.window, file: s.file, texts: s.ui.texts.slice(0, 60), elements: s.ui.elements.slice(0, 80) })), appLog: r.appLog.slice(-200), evidence };
}

/** One Frida trace event as evidence: what the app called, with what, how often, and from where in its code. */
export function traceEvidence(ref: TargetRef, e: { kind: string; api: string; detail: string; count: number; first: number; stack: string[]; caller?: string; value?: string }, src: string): Evidence {
  const where = e.stack[0] ? ` from ${e.stack[0]}` : e.caller ? ` (called from ${e.caller})` : '';
  return makeEvidence(ref, 'runtime', `${e.kind}: ${e.api} ${e.detail}${e.value ? ` [${e.value}]` : ''} ×${e.count}, first at ${(e.first / 1000).toFixed(1)} s${where}`, `${src}; Frida trace`);
}

const OFFICE_KINDS = ['office-docx', 'office-xlsx', 'office-pptx', 'opendocument', 'ole-doc', 'ole', 'rtf', 'office-xml'];

/** Office document: VBA and Excel 4 macros (with code), DDE, external links, embedded objects, encryption. */
export async function inspectOfficeDocument(path: string, opts: { module?: string } = {}) {
  const o = await identify(path);
  if (!OFFICE_KINDS.includes(o.triage.kind)) throw new Error(`Not an Office document: ${o.triage.label}.`);
  const r = await inspectOfficeBytes(readWhole(o.ref), o.ref.name);
  const modules = r.vba.flatMap((v) => v.modules.map((m) => ({ project: v.path, ...m })));
  const pick = opts.module ? modules.filter((m) => m.name.toLowerCase() === opts.module!.toLowerCase() || m.filename.toLowerCase() === opts.module!.toLowerCase()) : modules;
  if (opts.module && !pick.length) throw new Error(`No module named ${opts.module}. Modules: ${modules.map((m) => m.filename).join(', ') || 'none'}.`);
  return { target: o.ref, format: r.format, container: r.container, encrypted: r.encrypted, findings: r.findings, modules: pick.map((m) => ({ project: m.project, name: m.filename, stream: m.stream, lines: m.code.split(/\r?\n/).length, code: m.code })), macroFlags: r.macroFlags, xlm: r.xlm, autoOpen: r.autoOpen, dde: r.dde, external: r.external, embedded: r.embedded, activeX: r.activeX, warnings: r.warnings, evidence: [...o.evidence, ...officeEvidence(o.ref, r)] };
}

/** Windows shortcut (.lnk): target, arguments, icon, window, tracker (computer it was made on), findings. */
export async function inspectShortcut(path: string) {
  const o = await identify(path);
  if (o.triage.kind !== 'lnk') throw new Error(`Not a Windows shortcut: ${o.triage.label}.`);
  const r = parseLnk(readWhole(o.ref));
  const { target: runs, ...rest } = r;
  return { target: o.ref, runs, ...rest, evidence: [...o.evidence, ...lnkEvidence(o.ref, r)] };
}
