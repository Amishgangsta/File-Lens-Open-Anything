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
 * How closely File Lens may look at a target:
 * - deep: every tool File Lens has, including reading inside (code, scripts, decompiling, tracing).
 * - clean (Clean room): only what can be seen from outside: screenshots, layout, words, behaviour, network addresses, file name, size and
 *   fingerprint. Nothing inside a target is read, what was read there earlier is not handed out, and the builder gets nothing from inside.
 *
 * The guard sits in the main process in front of every action the window can ask for, so no screen can go around it. Every action is sorted
 * here by name. One that isn't is refused, and readMode.test.ts fails until it has been sorted. (The tools: agent/cleanRoom.ts.)
 */
import { captureFolderFromOutside, DEEP_BUILD, DEEP_CAPTURE, DEEP_LEDGER, ledgerFromOutside } from '../agent/cleanRoom.js';
import { withoutScripts, type Survey } from '../src/core/survey.js';
import { buildFromOutside } from './projects.js';

export type ReadMode = 'deep' | 'clean';

/** Works with what can be seen from outside, or with no target at all. ("tools:run" is here because every tool is looked at by itself.) */
export const FROM_OUTSIDE: ReadonlySet<string> = new Set(`
  settings:get settings:readMode settings:set shell:openExternal engines:install assets:keys assets:setKey ai:status ai:set ai:extra explain:status plainsight:status
  target:pickFile target:pickFolder target:inspectPath target:inspectUrl notebook:load notebook:save notebook:setAside notebook:earlier notebook:goOn evidence:keep tools:list tools:run
  website:capture website:captures website:compare website:history survey:run survey:list survey:load bundle:export appreport:build appreport:pick appreport:show
  ledger:build ledger:check ledger:claim ledger:forCapture firefox:address firefox:close firefox:mine firefox:open firefox:setup firefox:status
  builder:check builder:chooseFolder builder:defaultFolder builder:engines builder:openCopy builder:openFolder builder:overlay builder:previewStart builder:previewStop builder:start builder:stop
  rebuild:check rebuild:matchRounds rebuild:matchStop games:level games:list games:play games:stop
  sandbox:run sandbox:tools run:compare run:list run:load run:record ui:apps ui:compare ui:list ui:load ui:tree ui:walk
  device:app device:apps device:fridaTools device:info device:install device:installReplacing device:list device:observe device:pickApks device:pull device:screenshot device:uninstall
  jadx:browsePath jadx:detect jadx:version code:tools dotnet:tools xray:tools tshark:info tshark:catalog radio:decoders
  code:close code:stopGhidra gdb:end fridapc:end standin:stop
`.trim().split(/\s+/));

/** Reads inside a target, or hands out what was read there: what each one does. */
export const INSIDE: Readonly<Record<string, string>> = {
  'dialog:openApk': "reads the app package's contents",
  'target:readFile': "reads the file's contents to inspect them",
  'target:readRange': "reads a part of the file's contents",
  'util:unpack': "unpacks a part of the file's contents",
  'util:zstdDecompress': "unpacks a part of the file's contents",
  'explain:open': "reads the file's contents to explain them",
  'plainsight:open': "opens the file's contents in PlainSight",
  'deeplens:open': 'opens Deep Lens, which examines targets from the inside',
  'ai:ask': 'has an AI take the target apart',
  'ai:joint': 'has two AIs take the target apart',
  'ai:askHistory': 'shows what an AI found inside targets',
  'ai:jointHistory': 'shows what two AIs found inside targets',
  'jadx:decompile': 'decompiles Android code',
  'jadx:readSource': 'reads decompiled Android code',
  'device:hasGadget': "looks for the tracing part inside an app's package",
  'device:makeTraceable': "changes an app's code to trace it",
  'code:open': "opens a program's machine code",
  'code:function': "reads a program's function",
  'code:xrefs': "reads a program's references",
  'code:decompile': "decompiles a program's function",
  'code:builtinC': "decompiles a program's function",
  'code:bytes': "reads a program's bytes",
  'code:callPath': "follows the calls in a program's code",
  'code:feature': "looks for a feature in a program's code",
  'code:place': "looks up a place in a program's code",
  'code:notes': "shows notes on a program's code",
  'code:name': "names a place in a program's code",
  'code:comment': "comments on a place in a program's code",
  'code:bookmark': "marks a place in a program's code",
  'core:read': "reads a crash dump's contents",
  'gdb:begin': 'looks into a running program',
  'gdb:do': 'looks into a running program',
  'fridapc:begin': 'looks into a running program',
  'fridapc:script': 'looks into a running program',
  'fridapc:show': 'shows what was seen inside a running program',
  'js:runtimes': 'looks into running JavaScript',
  'js:watch': 'looks into running JavaScript',
  'electron-app:inspect': "reads a desktop app's code",
  'dotnet:decompile': 'decompiles .NET code',
  'java:inspect': 'reads Java classes',
  'java:source': 'decompiles Java code',
  'compare:run': 'compares the insides of two versions',
  'compare:functions': 'compares the code of two versions',
  'compare:apps': 'compares the code of two versions',
  'godot:inspect': "reads a Godot game's package",
  'godot:script': "reads a Godot game's scripts",
  'godot:picture': "reads a Godot game's pictures",
  'godot:save': 'copies files out of a Godot game',
  'unity:inspect': "reads a Unity game's data",
  'unity:classes': "reads a Unity game's classes",
  'unity:source': "decompiles a Unity game's code",
  'unity:objects': "reads a Unity game's data",
  'unity:asset': "reads a Unity game's data",
  'unity:saveAsset': 'copies something out of a Unity game',
  'unity:export': "copies a Unity game's contents out",
  'unreal:inspect': "reads an Unreal game's packages",
  'unreal:file': "reads an Unreal game's files",
  'unreal:textures': "reads an Unreal game's pictures",
  'unreal:extract': "copies an Unreal game's files out",
  'xray:read': "reads a game disc's file table, program and data packages",
  'xray:extract': 'copies files out of a game disc',
  'xray:convert': "decodes a game's sound and video files",
  'xray:rebuildModules': "turns a game's program modules into assembly source",
  'xray:rebuildProgram': "turns a game's program into assembly source",
  'rom:reassemble': "turns a cartridge's machine code into assembly source",
  'firmware:extract': 'copies the parts out of a firmware image',
  'tshark:fields': 'reads the packets of a saved recording',
  'radio:decode': 'reads a radio recording',
  'standin:start': "plays back a site's saved answers",
  'standin:open': "plays back a site's saved answers",
  'standin:show': "shows what a site's saved answers were asked for",
  'website:held': 'shows a website scan that was begun in Deep',
};

const capture = (...folders: unknown[]) => (folders.every(captureFolderFromOutside) ? null : DEEP_CAPTURE);
const build = (folder: unknown) => (buildFromOutside(String(folder)) ? null : DEEP_BUILD);
const PICTURE = /\.(png|jpe?g|webp|gif|bmp)$/i;
/** Actions that work from outside or not, depending on what they are asked: what would be read inside, or null. */
const DEPENDS: Record<string, (args: unknown[]) => string | null> = {
  'device:observe': (a) => ((a[0] as { trace?: boolean } | undefined)?.trace ? 'traces an app from the inside' : null),
  'rebuild:check': (a) => build(a[0]), 'rebuild:matchRounds': (a) => build(a[0]),
  'website:compare': (a) => capture(a[0], a[1]),
  'bundle:export': (a) => capture(a[0]),
  'ledger:build': (a) => capture(a[0]),
  'ledger:forCapture': (a) => capture(a[0]),
  'ledger:claim': (a) => (ledgerFromOutside(a[0]) ? null : DEEP_LEDGER),
  'ledger:check': (a) => (ledgerFromOutside(a[0]) ? capture(a[1]) : DEEP_LEDGER),
  'appreport:build': (a) => (a[0] ? capture(a[0]) : null) ?? (((a[1] as unknown[] | undefined) ?? []).every((f) => PICTURE.test(String(f))) ? null : 'reads the contents of the chosen files'),
};
/** What an action would read inside a target, or null when it works from outside. */
export function readsInside(channel: string, args: unknown[]): string | null {
  return FROM_OUTSIDE.has(channel) ? DEPENDS[channel]?.(args) ?? null : INSIDE[channel] ?? 'is not on the list of what may be done in Clean room';
}

/** Their answer has no place for a reason, so it is thrown. The others all answer { ok: false, error }. */
const THROWN = new Set(['dialog:openApk', 'target:readFile', 'target:readRange', 'util:unpack', 'util:zstdDecompress', 'ai:askHistory', 'ai:jointHistory']);

/** A scan of minutes. Begun in Deep and done once Clean room is on, its answer waits here until Deep is on again. */
const WAITS = new Set(['website:capture']);
const putBy = new Map<string, () => unknown>();
/** What was put by, once. (Its channel is on the INSIDE list, so it is only asked in Deep.) */
export function takePutBy(channel: string): unknown {
  const give = putBy.get(channel); putBy.delete(channel);
  return give ? give() : { ok: false, error: 'Nothing is waiting.' };
}
/** Quick looks whose answer depends on the switch. Begun in Deep and done once Clean room is on, they look once more, as Clean room allows. */
const ONCE_MORE = new Set(['target:inspectPath', 'target:inspectUrl', 'website:history']);
/** What of an answer may be shown in Clean room, when it isn't all of it. It is taken out here, as the last thing before the answer goes to the window. */
const surveyFromOutside = (answer: unknown) => { const a = answer as { ok?: boolean; result?: Survey } | undefined; return a?.ok && a.result ? { ...a, result: withoutScripts(a.result) } : answer; };
const PART: Record<string, (answer: unknown) => unknown> = { 'survey:run': surveyFromOutside, 'survey:load': surveyFromOutside };
/** Work in both modes, and read inside when they are begun in Deep. */
const INSIDE_IN_DEEP = new Set(['website:capture', 'survey:run']);

type Sender = { send: (...a: unknown[]) => void };
/** The same event, but what is sent to the window while `hush` says so doesn't get there. */
function quietly(event: unknown, hush: () => boolean): unknown {
  const sender = (event as { sender?: Sender } | null)?.sender; if (!sender) return event;
  const gate = new Proxy(sender, {
    get(to, key) {
      const v: unknown = Reflect.get(to, key, to); if (typeof v !== 'function') return v;
      // Bound to the real window contents: Electron's own functions don't work on anything else.
      return key === 'send' ? (...a: unknown[]) => { if (!hush()) to.send(...a); } : (v as (...a: unknown[]) => unknown).bind(to);
    },
  });
  return Object.create(event as object, { sender: { value: gate, enumerable: true } });
}

type Handle = (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => void;
/**
 * Wraps ipcMain.handle so that, in Clean room, actions that read inside a target are refused with a plain reason. What was begun in Deep is
 * judged by that: when Clean room is turned on meanwhile, its steps and its answer are not shown. Must run before any handler is registered.
 */
export function guardReadMode(ipc: { handle: Handle }, mode: () => ReadMode): void {
  const original = ipc.handle.bind(ipc);
  ipc.handle = (channel, listener) => original(channel, async (event, ...args) => {
    const reads = () => readsInside(channel, args), clean = () => mode() === 'clean';
    const refuse = (error: string) => { if (THROWN.has(channel)) throw new Error(error); return { ok: false, error }; };
    const deep = !clean(), why = deep ? null : reads();
    if (why) return refuse(`Clean room is on: this ${why}, so it is not done. Switch to Deep in the title bar to allow it.`);
    let from = event;
    if (deep && (INSIDE_IN_DEEP.has(channel) || !FROM_OUTSIDE.has(channel) || DEPENDS[channel])) {
      let inside: boolean | undefined; from = quietly(event, () => clean() && (inside ??= INSIDE_IN_DEEP.has(channel) || !!reads()));
    }
    const look = async (): Promise<() => unknown> => { try { const answer = await listener(from, ...args); return () => answer; } catch (err) { return () => { throw err; }; } };
    putBy.delete(channel); // a new one takes its place
    let give = await look(); const turned = deep && clean();
    if (turned && ONCE_MORE.has(channel)) give = await look();
    if (turned && WAITS.has(channel)) { putBy.set(channel, give); return { ok: false, later: true, error: 'This was begun in Deep. What it found is shown when Deep is on again.' }; }
    if (!clean()) return give();
    const now = reads(); if (now) return refuse(`This ${now}, and Clean room was turned on before it was done. So its answer is not shown: start it again in Deep.`);
    return PART[channel] ? PART[channel](give()) : give();
  });
}
