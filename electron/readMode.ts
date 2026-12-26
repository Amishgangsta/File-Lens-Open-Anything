/**
 * How closely File Lens may look at a target:
 * - deep: every tool File Lens has, including reading inside (code, scripts, decompiling, tracing).
 * - clean: only what can be seen from outside — screenshots, layout, words, behaviour, network
 *   addresses, file name/size/hash. Nothing inside a target is read, and the builder gets nothing from inside.
 *
 * The guard sits in the main process in front of every action that reads inside a target, so no
 * screen can go around it.
 */

export type ReadMode = 'deep' | 'clean';

/** Actions that read inside a target, with what each one reads. */
export const DEEP_ONLY: Record<string, string> = {
  'dialog:openApk': "reads the app package's contents",
  'target:readFile': "reads the file's contents to inspect them",
  'explain:open': "reads the file's contents to explain them",
  'jadx:decompile': 'decompiles Android code',
  'jadx:readSource': 'reads decompiled Android code',
  'code:open': "opens a program's machine code",
  'code:function': "reads a program's function",
  'code:xrefs': "reads a program's references",
  'code:decompile': "decompiles a program's function",
  'electron-app:inspect': "reads a desktop app's code",
  'dotnet:decompile': 'decompiles .NET code',
  'java:inspect': 'reads Java classes',
  'java:source': 'decompiles Java code',
  'compare:run': 'compares the insides of two versions',
  'device:makeTraceable': "changes an app's code to trace it",
  'xray:read': "reads a game disc's file table, program and data packages",
  'xray:extract': 'copies files out of a game disc',
  'xray:convert': "decodes a game's sound and video files",
  'xray:rebuildModules': "turns a game's program modules into assembly source",
  'xray:rebuildProgram': "turns a game's program into assembly source",
  'rom:reassemble': "turns a cartridge's machine code into assembly source",
};

export function cleanRoomRefusal(channel: string): string {
  return `Clean room is on: this ${DEEP_ONLY[channel] ?? 'reads inside the target'}, so it is not done. Switch to Deep in the title bar to allow it.`;
}

/** Arguments that make an otherwise outside-only action read inside (Frida tracing a phone app). */
export function readsInside(channel: string, args: unknown[]): boolean {
  if (channel in DEEP_ONLY) return true;
  if (channel === 'device:observe') return !!(args[0] as { trace?: boolean } | undefined)?.trace;
  return false;
}

type Handle = (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => void;

/**
 * Wraps ipcMain.handle so that, in clean room, actions that read inside a target are refused with a
 * plain reason (thrown, so every caller sees it). Must run before any handler is registered.
 */
export function guardReadMode(ipc: { handle: Handle }, mode: () => ReadMode): void {
  const original = ipc.handle.bind(ipc);
  ipc.handle = (channel, listener) => original(channel, (event, ...args) => {
    if (mode() === 'clean' && readsInside(channel, args)) throw new Error(cleanRoomRefusal(channel));
    return listener(event, ...args);
  });
}
