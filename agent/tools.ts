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
 * The File Lens tool list, shared by the MCP server and the command line.
 * Names and wording are File Lens's own.
 */
import { rebuildActivity, rebuildCheck, rebuildNote, rebuildNoteWithdraw, rebuildStart, rebuildStatus, rebuildStop } from './rebuildControl';
import { keyRemove, keySet, keyStatus } from './assetKeys';
import { projectAdd, projectDuplicate, projectForget, projectOpenFolder, projectRename, projectShow, projectsList } from '../electron/projects';
import { aiChoice, aiModels, aiModelSet, extraSlot, settingsSet, settingsShow } from './settingsStore';
import { aiAsk, askHistory } from './ai/ask';
import { serverCommand } from './agentConnect';
import { connectApply, connectCheck, connectPlan, connectRemove } from './agentConnect';
import { setupApply, setupDoctor, setupPlan } from './setupCheck';
import * as E from './engine';
import type { SeedKind } from './featureFollow';
import { rebuildQuestionAsk, rebuildQuestions } from './buildQuestions';
import { assetTools } from './assetTools';
import { gameTools } from './gameTools';
import { compare } from './compare';
import * as BC from './buildComputer';
import { readFileSync } from 'node:fs';

type Schema = { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
export type Tool = { name: string; cli: string; title: string; description: string; inputSchema: Schema; run: (a: Record<string, unknown>, progress: (s: string) => void) => Promise<unknown> };

const path = { type: 'string', description: 'Absolute path of the file (relative paths are resolved from the working folder).' };
const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'integer', description });
const s = (a: Record<string, unknown>, k: string) => (a[k] === undefined || a[k] === null ? undefined : String(a[k]));
const n = (a: Record<string, unknown>, k: string) => (a[k] === undefined || a[k] === null || a[k] === '' ? undefined : Number(a[k]));
const req = (a: Record<string, unknown>, k: string) => { const v = s(a, k); if (!v) throw new Error(`"${k}" is required.`); return v; };

export const TOOLS: Tool[] = [
  {
    name: 'filelens_identify', cli: 'identify', title: 'Identify a file, folder or website',
    description: 'Says what a file, folder or website is (60+ kinds: Android APK, Windows EXE/DLL, Linux ELF, archives, Office, disk images, websites…), with its SHA-256, key facts, suggested next steps and evidence records.',
    inputSchema: { type: 'object', properties: { target: str('Path to a file or folder, or an http(s) address.') }, required: ['target'] },
    run: async (a) => { const o = await E.identify(req(a, 'target')); return { target: o.ref, kind: o.triage.kind, label: o.triage.label, summary: o.triage.plainEnglish, facts: o.triage.facts, nextSteps: o.triage.nextSteps, folderItems: o.entries?.slice(0, 500), evidence: o.evidence }; },
  },
  {
    name: 'filelens_inspect_program', cli: 'program', title: 'Inspect a Windows or Linux program',
    description: 'Deep inspection of a Windows (PE, including .NET) or Linux (ELF) program or library: protections, digital signature check (Windows), imports and exports, needed libraries, sections and entropy, version info, embedded addresses and secrets, and findings with severity and locations.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.inspectProgram(req(a, 'path')),
  },
  {
    name: 'filelens_godot', cli: 'godot', title: 'Inspect a Godot game (package, files, versions)',
    description: 'For a Godot game (its folder, its .pck file, or a game program with the package built in): Godot version, package format, every file with its project path and size, an MD5 check of each file, and contents by kind (scripts, scenes, textures, sounds, translations…). Optional query filters the file list. Nothing is run.',
    inputSchema: { type: 'object', properties: { path, query: str('Only files whose path contains this text.') }, required: ['path'] },
    run: (a) => E.inspectGodot(req(a, 'path'), a.query as string | undefined),
  },
  {
    name: 'filelens_godot_script', cli: 'godot-script', title: 'Read a Godot game\'s GDScript (compiled scripts turned back to text)',
    description: 'Returns one GDScript file of a Godot game as text, by its project path (e.g. src/Main.gd) or package path; compiled .gdc scripts (Godot 4.0 to 4.7) are turned back into GDScript on their original line numbers (comments are not stored by Godot). script "all" with out_dir writes every script into that folder.',
    inputSchema: { type: 'object', properties: { path, script: str('Project path such as src/Main.gd, a package path, or "all".'), out_dir: str('Folder for script "all".') }, required: ['path', 'script'] },
    run: (a) => E.godotScript(req(a, 'path'), req(a, 'script'), a.out_dir as string | undefined),
  },
  {
    name: 'filelens_godot_extract', cli: 'godot-extract', title: 'Copy files out of a Godot game\'s package',
    description: 'Writes the files inside a Godot package into a folder, under their package paths (query limits it to matching paths). Textures are also written as pictures and compiled scripts as GDScript, under the project\'s own names. Encrypted files are skipped.',
    inputSchema: { type: 'object', properties: { path, out_dir: str('Folder to write into.'), query: str('Only files whose path contains this text.') }, required: ['path', 'out_dir'] },
    run: (a) => E.godotExtract(req(a, 'path'), req(a, 'out_dir'), a.query as string | undefined),
  },
  {
    name: 'filelens_godot_picture', cli: 'godot-picture', title: 'Save a Godot texture as a picture',
    description: 'Writes one texture of a Godot game (.ctex, by package path or project path such as assets/graphics/cursor.png) as a picture file: the PNG or WebP stored inside it, or raw pixels written as PNG. Textures compressed for graphics cards are named but not decoded.',
    inputSchema: { type: 'object', properties: { path, texture: str('Project path such as assets/graphics/cursor.png, or a package path ending .ctex.'), out: str('Picture file to write (the right extension is added).') }, required: ['path', 'texture', 'out'] },
    run: (a) => E.godotPictureFile(req(a, 'path'), req(a, 'texture'), req(a, 'out')),
  },
  {
    name: 'filelens_unity', cli: 'unity', title: 'Inspect a Unity game (version, code, scenes, assets)',
    description: 'For a Unity game (its folder, its <Name>_Data folder, a file inside, or an Android app file .apk): product and company, Unity version, platform, code type (IL2CPP or Mono), assemblies, class/method/field counts, how many methods were matched to addresses in GameAssembly (Android: libil2cpp.so), scenes, every data file and asset bundle with its objects by kind, and the scripts (MonoScript) the data uses. Nothing is run.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.unityReport(req(a, 'path')),
  },
  {
    name: 'filelens_unity_classes', cli: 'unity-classes', title: 'Unity game classes as C# signatures (IL2CPP)',
    description: 'Classes of a Unity game (folder or .apk) matching a query (class, namespace or assembly name). IL2CPP games: each as C#-like text with fields and their types, properties, methods with parameters and return types, and each method\'s address in GameAssembly or, on Android, libil2cpp.so (use it with the Code view or a disassembler). Mono games: the class list (get C# source with filelens_unity_source). By default only the game\'s own assemblies; all=true includes Unity and .NET.',
    inputSchema: { type: 'object', properties: { path, query: str('Part of a class, namespace or assembly name.'), all: { type: 'boolean', description: 'Include Unity and .NET classes.' }, limit: { type: 'number', description: 'Most classes to return (default 200).' } }, required: ['path'] },
    run: async (a) => E.unityClasses(req(a, 'path'), (a.query as string) ?? '', !a.all, (a.limit as number) ?? 200),
  },
  {
    name: 'filelens_unity_source', cli: 'unity-source', title: 'C# source of a Unity game class (Mono games)',
    description: 'For a Unity game (folder or .apk) that keeps its code as .NET assemblies (Mono): the C# source of one class, decompiled with ILSpy. Give the assembly (e.g. Assembly-CSharp.dll) and the full class name as filelens_unity_classes lists it. IL2CPP games have no C# to decompile; use filelens_unity_classes for their signatures and addresses.',
    inputSchema: { type: 'object', properties: { path, assembly: str('Assembly file, e.g. Assembly-CSharp.dll.'), type: str('Full class name, e.g. Game.PlayerMove.') }, required: ['path', 'assembly', 'type'] },
    run: (a) => E.unityClassSource(req(a, 'path'), req(a, 'assembly'), req(a, 'type')),
  },
  {
    name: 'filelens_unity_objects', cli: 'unity-objects', title: 'Named objects in a Unity game\'s data',
    description: 'Textures, meshes, sounds, materials, shaders, animations, scripts, game objects and other named objects in the data files and asset bundles of a Unity game (folder or .apk), filtered by name and/or kind (e.g. Texture2D, AudioClip, Mesh, GameObject).',
    inputSchema: { type: 'object', properties: { path, query: str('Part of the object name.'), kind: str('Unity class, e.g. Texture2D.') }, required: ['path'] },
    run: (a) => E.unityObjects(req(a, 'path'), (a.query as string) ?? '', (a.kind as string) ?? ''),
  },
  {
    name: 'filelens_unity_export', cli: 'unity-export', title: 'Take pictures, sounds, models and text out of a Unity game',
    description: 'Writes the assets of a Unity game (folder or .apk) as normal files into a folder, one subfolder per kind: Texture2D -> .png, AudioClip -> .ogg/.wav/.mp3 (FMOD banks it cannot convert are kept as .fsb), Mesh -> .obj, TextAsset -> .txt/.bytes. Narrow it with query (name or project path) and kind. Returns counts and, for anything not taken out, why.',
    inputSchema: { type: 'object', properties: { path, out_dir: str('Folder to write into (created if missing).'), query: str('Part of the name or project path.'), kind: str('Texture2D, AudioClip, Mesh or TextAsset.'), limit: { type: 'number', description: 'At most this many objects.' } }, required: ['path', 'out_dir'] },
    run: (a) => E.unityExport(req(a, 'path'), req(a, 'out_dir'), { query: (a.query as string) ?? '', kind: (a.kind as string) ?? '', limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_unreal', cli: 'unreal', title: 'Inspect an Unreal Engine game (version, modules, .pak and IoStore files)',
    description: 'For an Unreal Engine game (its folder, its program, or a .pak/.utoc file): engine version and build, platform, the code modules named in the program (the game\'s own first), every .pak file and IoStore container (.utoc/.ucas) with its version, file count, compression and encryption, files by kind, and the files themselves (filter with query). Packages with an encrypted file list need the game\'s AES key. Nothing is run.',
    inputSchema: { type: 'object', properties: { path, query: str('Part of a file path inside the packages.'), key: str('The game\'s AES key, if its packages are encrypted: 64 hex characters or base64.') }, required: ['path'] },
    run: async (a) => E.unrealReport(req(a, 'path'), (a.query as string) ?? '', a.key as string | undefined),
  },
  {
    name: 'filelens_unreal_extract', cli: 'unreal-extract', title: 'Copy files out of an Unreal Engine game\'s packages',
    description: 'Writes the files inside an Unreal game\'s .pak files and IoStore containers into a folder, keeping their paths. Each .pak file is first checked against the SHA-1 Unreal stored for it. Narrow it with query (part of the path). Zlib, Gzip and LZ4 are unpacked; files packed with Oodle (Epic\'s closed compressor) are listed as not taken out. Returns counts and the reasons for anything not written.',
    inputSchema: { type: 'object', properties: { path, out_dir: str('Folder to write into (created if missing).'), query: str('Part of a file path.'), key: str('The game\'s AES key, if its packages are encrypted: 64 hex characters or base64.') }, required: ['path', 'out_dir'] },
    run: async (a) => E.unrealExtract(req(a, 'path'), req(a, 'out_dir'), (a.query as string) ?? '', a.key as string | undefined),
  },
  {
    name: 'filelens_unreal_textures', cli: 'unreal-textures', title: 'Save an Unreal Engine game\'s textures as pictures',
    description: 'Writes the Texture2D objects in an Unreal game\'s .pak files as PNG pictures, keeping their folders (the largest level whose pixels are in the game). Decodes DXT1/3/5, BC4, BC5 (normal maps, blue rebuilt), BGRA8, RGBA8, G8, half/float and ETC; BC7 and ASTC are listed as not decoded. Narrow it with query (part of the path). IoStore (Unreal 5) packages are not read for pictures yet.',
    inputSchema: { type: 'object', properties: { path, out_dir: str('Folder to write into (created if missing).'), query: str('Part of a file path.'), key: str('The game\'s AES key, if its packages are encrypted: 64 hex characters or base64.'), limit: { type: 'number', description: 'At most this many pictures.' } }, required: ['path', 'out_dir'] },
    run: async (a) => E.unrealTextures(req(a, 'path'), req(a, 'out_dir'), (a.query as string) ?? '', a.key as string | undefined, n(a, 'limit')),
  },
  {
    name: 'filelens_engines', cli: 'engines', title: 'Game engines and toolchains on this computer',
    description: 'Which of Rust (cargo), Godot 4, the Unity Editor and Unreal Engine are installed here, with version and place, and how to get the missing ones. Looks on the PATH, in Unity Hub and Epic Games folders, source builds, Flatpak, and engines File Lens installed itself. Installing Godot or Rust is done in the desktop app (Tools & helpers), after the person confirms.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.findEngines(),
  },
  {
    name: 'filelens_inspect_go', cli: 'go', title: 'Inspect a Go program (version, modules, functions)',
    description: 'For a Windows or Linux program written in Go (32- or 64-bit, x86 or ARM, stripped or not): the Go version, main module, every dependency with its version and checksum, build settings, and every function name with its address and every source file name from the function table. query filters the functions by name; limit caps how many are returned (default 500). Nothing is run.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectGoProgram(req(a, 'path'), (a.query as string) ?? '', (a.limit as number) ?? 500),
  },
  {
    name: 'filelens_firmware_regions', cli: 'fwmap', title: 'Firmware map',
    description: 'Signature scan of a firmware image, flash dump or disk image with File Lens\'s own engine; every hit is validated (header CRCs, sane fields) and nested by containment. Finds U-Boot uImage (CRC-checked, with CPU/OS/compression), FIT images (each kernel/fdt/ramdisk and where its data is), device trees, SquashFS/CramFS/JFFS2/UBI/UBIFS/ext2-4/FAT/ISO 9660/romfs, MBR/GPT, cpio/tar/zip, gzip/xz/zstd/LZMA/bzip2/LZ4 streams, ELF and PE programs, Linux kernels (bzImage, ARM64 Image, zImage), Android boot/sparse images, TRX and TP-Link (incl. safeloader) headers, UEFI volumes, Intel flash descriptors, U-Boot environments (CRC-checked), PEM certificates/keys, and version strings (U-Boot, Linux, BusyBox, OpenWrt, OpenSSL, Dropbear). Also entropy per block and a CPU guess (from headers and from instruction patterns in raw code). A wholly compressed image (.img.gz, .bin.xz) is unpacked first.',
    inputSchema: { type: 'object', properties: { path, maxRegions: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.firmwareMap(req(a, 'path'), typeof a.maxRegions === 'number' ? a.maxRegions : 500),
  },
  {
    name: 'filelens_gdb_session_begin', cli: 'gdb', title: 'Debugger (GDB): start a session',
    description: 'Starts a GDB session (machine interface; no init files, auto-loaded scripts off, pagination off) with a Linux program loaded, optional stop points (function, file:line, or an address as the Code view shows it, e.g. 0x1360), and starts it: "main" (default, stops at main), "first" (stops at the first instruction), "run" (runs to the first stop point or the end) or "no" (load only). Starting RUNS the program on this computer, so i_understand_this_runs_the_program must be true. Returns the session id, where it stopped (running and Code-view addresses), the call chain and disassembly. The session stays open for filelens_gdb_session_command until filelens_gdb_session_end.',
    inputSchema: { type: 'object', properties: { path, args: { type: 'array', items: { type: 'string' }, description: 'Program arguments.' }, start: str('main | first | run | no'), breakpoints: { type: 'array', items: { type: 'string' }, description: 'Stop points: function names, file:line, or 0x… Code-view addresses.' }, script: str('Optional: GDB commands separated by ";" to run at once; the session then ends (one-shot use).'), i_understand_this_runs_the_program: { type: 'boolean' } }, required: ['path'] },
    run: (a) => E.gdbBegin(req(a, 'path'), { args: Array.isArray(a.args) ? a.args.map(String) : typeof a.args === 'string' ? a.args.split(/\s+/).filter(Boolean) : [], start: (a.start as 'first' | 'main' | 'run' | 'no' | undefined), breakpoints: (Array.isArray(a.breakpoints) ? a.breakpoints.map(String) : typeof a.breakpoints === 'string' ? a.breakpoints.split(/[,\s]+/).filter(Boolean) : []).map((b) => (/^0x[0-9a-f]+$/i.test(b) ? parseInt(b, 16) : b)), confirmed: a.i_understand_this_runs_the_program === true || a.i_understand_this_runs_the_program === 'true', script: a.script as string | undefined }),
  },
  {
    name: 'filelens_gdb_session_command', cli: 'gdb-do', title: 'Debugger (GDB): one step or command',
    description: 'In an open GDB session: action continue | step | next | stepi | finish (waits up to wait_ms for the next stop), break (where: function, file:line or 0x… Code-view address), registers, memory (address, length ≤ 65536), backtrace, disassemble, status; or command: any GDB command line (e.g. "info sharedlibrary", "x/8gx $sp", "print var"). GDB commands can run shell commands, change the program and read or write files: use them as you would at a gdb prompt. Returns the result and the session status (state, stop reason with signal, frame with running and Code-view addresses, stop points, program output).',
    inputSchema: { type: 'object', properties: { session: str('Session id from filelens_gdb_session_begin.'), action: str('continue | step | next | stepi | finish | break | registers | memory | backtrace | disassemble | status'), command: str('A GDB command line (used when action is omitted or "command").'), where: str('For break.'), address: str('For memory (e.g. $sp or 0x7ffe…).'), length: { type: 'number' }, wait_ms: { type: 'number' }, i_understand_this_runs_the_program: { type: 'boolean' } }, required: ['session'] },
    run: (a) => E.gdbCommand(req(a, 'session'), { command: a.command as string | undefined, action: a.action as string | undefined, where: a.where as string | undefined, address: a.address as string | undefined, length: n(a, 'length'), wait_ms: n(a, 'wait_ms'), confirmed: a.i_understand_this_runs_the_program === true || a.i_understand_this_runs_the_program === 'true' }),
  },
  {
    name: 'filelens_gdb_session_show', cli: 'gdb-show', title: 'Debugger (GDB): show sessions',
    description: 'Shows one GDB session (or all): whether GDB is alive, the program and its state (not started, running, stopped, exited), the last stop (reason, signal, frame, exit code), stop points with hit counts, the load offset, the program\'s recent output and recent commands.',
    inputSchema: { type: 'object', properties: { session: str('Session id (omit for all).') } },
    run: async (a) => E.gdbShow(a.session as string | undefined),
  },
  {
    name: 'filelens_gdb_session_end', cli: 'gdb-end', title: 'Debugger (GDB): end a session',
    description: 'Ends a GDB session: asks GDB to quit, then stops GDB and the program it started.',
    inputSchema: { type: 'object', properties: { session: str('Session id.') }, required: ['session'] },
    run: (a) => E.gdbEnd(req(a, 'session')),
  },
  {
    name: 'filelens_rizin_debug_begin', cli: 'rzdbg', title: 'Debugger (Rizin): start a session',
    description: 'Starts a Rizin debugger session (rizin -d) on a Linux program, a second debugger next to GDB that works by instruction. The program\'s input is empty and its output goes to a file shown in the status. Optional stop points (function or import name, or an address as the Code view shows it, e.g. 0x1360). start: "main" (default: stops at main), "first" (stops at the very first instruction, in the loader) or "run" (runs to the first stop point or the end). Rizin creates the process to debug it, so i_understand_this_runs_the_program must be true. Optional script: rizin commands separated by ";" run once, then the session ends. Returns the session id, where it stopped (running and Code-view addresses), the call chain and disassembly.',
    inputSchema: { type: 'object', properties: { path: str('Linux program.'), args: { type: 'array', items: { type: 'string' } }, start: str('main | first | run'), breakpoints: { type: 'array', items: { type: 'string' } }, script: str('One-shot: rizin commands separated by ";".'), i_understand_this_runs_the_program: { type: 'boolean' } }, required: ['path'] },
    run: (a) => E.rizinDebugBegin(req(a, 'path'), { args: Array.isArray(a.args) ? a.args.map(String) : typeof a.args === 'string' ? a.args.split(/\s+/).filter(Boolean) : [], start: a.start as 'first' | 'main' | 'run' | undefined, breakpoints: (Array.isArray(a.breakpoints) ? a.breakpoints.map(String) : typeof a.breakpoints === 'string' ? a.breakpoints.split(/[,\s]+/).filter(Boolean) : []).map((b) => (/^0x[0-9a-f]+$/i.test(b) ? parseInt(b, 16) : b)), confirmed: a.i_understand_this_runs_the_program === true || a.i_understand_this_runs_the_program === 'true', script: a.script as string | undefined }),
  },
  {
    name: 'filelens_rizin_debug_command', cli: 'rzdbg-do', title: 'Debugger (Rizin): one step or command',
    description: 'In an open Rizin debugger session: action continue | stepi (one instruction) | over (one instruction, calls run through) | finish (runs to the return address) | break (where: name or 0x… Code-view address) | registers | memory (address, length ≤ 4096; default the stack pointer) | backtrace | disassemble | maps | status; or command: any rizin command line (e.g. "dmj", "pxq 64 @ rsp", "drr"). Rizin commands can run shell commands and write files: use them as you would at a rizin prompt. After a crash signal, continue lets the signal end the program. Returns the result and the session status.',
    inputSchema: { type: 'object', properties: { session: str('Session id from filelens_rizin_debug_begin.'), action: str('continue | stepi | over | finish | break | registers | memory | backtrace | disassemble | maps | status'), command: str('A rizin command line.'), where: str('For break.'), address: str('For memory (0x…).'), length: { type: 'number' } }, required: ['session'] },
    run: (a) => E.rizinDebugCommand(req(a, 'session'), { command: a.command as string | undefined, action: a.action as string | undefined, where: a.where as string | undefined, address: a.address as string | undefined, length: n(a, 'length') }),
  },
  {
    name: 'filelens_rizin_debug_show', cli: 'rzdbg-show', title: 'Debugger (Rizin): show sessions',
    description: 'Shows one Rizin debugger session (or all): the program, process id, state, last stop (reason, signal, function, running and Code-view addresses, exit code), stop points, load offset, the program\'s output and rizin\'s recent messages.',
    inputSchema: { type: 'object', properties: { session: str('Session id (omit for all).') } },
    run: async (a) => E.rizinDebugShow(a.session as string | undefined),
  },
  {
    name: 'filelens_rizin_debug_end', cli: 'rzdbg-end', title: 'Debugger (Rizin): end a session',
    description: 'Ends a Rizin debugger session: stops the program and rizin and removes the session\'s files.',
    inputSchema: { type: 'object', properties: { session: str('Session id.') }, required: ['session'] },
    run: (a) => E.rizinDebugEnd(req(a, 'session')),
  },
  {
    name: 'filelens_frida_pc_begin', cli: 'frida-pc', title: 'Frida on this computer: start or attach',
    description: 'Frida on PC programs (Linux), not only phones. Starts the program paused under Frida (or attaches to process pid), loads File Lens\'s trace script, then lets it run. The trace reports, counted and with where in the program each was called from (Code-view addresses): files opened and changed, network (connect, bind, name lookups, sendto), commands (exec, system, popen, spawn, fork), code loading (dlopen, dlsym, memory made executable), environment reads, ptrace (anti-debugging), and the exit code. hooks: functions to log (by name, or a Code-view address like 0x1309), each call with its first four arguments and return value; "name=1" also CHANGES what it returns (to 1). script: your own Frida JavaScript loaded too (send() messages are collected). The program\'s output is captured. seconds: watch that long (or until it ends), then end and return the report with evidence; without it the session stays open for filelens_frida_pc_command until filelens_frida_pc_end. Runs the program\'s code on this computer, so i_understand_this_runs_the_program must be true. Attaching to a process File Lens did not start needs kernel.yama.ptrace_scope 0.',
    inputSchema: { type: 'object', properties: { path: str('Linux program to start.'), pid: { type: 'number', description: 'Or a running process to attach to.' }, args: { type: 'array', items: { type: 'string' } }, hooks: { type: 'array', items: { type: 'string' }, description: 'e.g. ["secret_check=1", "0x1309", "strcmp"]' }, watch: { type: 'boolean', description: 'File Lens trace on (default true).' }, script: str('Frida JavaScript to load as well.'), seconds: { type: 'number', description: 'One-shot: watch this long, then end (0–600).' }, i_understand_this_runs_the_program: { type: 'boolean' } } },
    run: (a) => E.fridaPcBegin({ path: a.path as string | undefined, pid: a.pid !== undefined ? Number(a.pid) : undefined, args: Array.isArray(a.args) ? a.args.map(String) : typeof a.args === 'string' ? a.args.split(/\s+/).filter(Boolean) : [], hooks: E.parseFridaHooks(a.hooks), watch: a.watch === undefined ? undefined : a.watch === true || a.watch === 'true', script: a.script as string | undefined, seconds: a.seconds !== undefined ? Number(a.seconds) : undefined, confirmed: a.i_understand_this_runs_the_program === true || a.i_understand_this_runs_the_program === 'true' }),
  },
  {
    name: 'filelens_frida_pc_command', cli: 'frida-pc-do', title: 'Frida on this computer: script or status',
    description: 'In an open Frida PC session: action status (events so far, program output), load_script (script: Frida JavaScript; returns script_id; it can read and change the program\'s memory and calls), unload_script (script_id), call (script_id, method, args: a function the script exports through rpc.exports). Without a session: action processes (running processes Frida sees) or devices (Frida devices: this computer, USB phones, remote).',
    inputSchema: { type: 'object', properties: { session: str('Session id (not needed for processes/devices).'), action: str('status | load_script | unload_script | call | processes | devices'), script: str('For load_script.'), script_id: str('For unload_script and call.'), method: str('For call.'), args: { type: 'array' } } },
    run: (a) => E.fridaPcCommand(a.session as string | undefined, { action: a.action as string | undefined, script: a.script as string | undefined, script_id: a.script_id as string | undefined, method: a.method as string | undefined, args: Array.isArray(a.args) ? a.args : undefined }),
  },
  {
    name: 'filelens_frida_pc_show', cli: 'frida-pc-show', title: 'Frida on this computer: show sessions',
    description: 'Shows one Frida PC session (or all): the program, pid, started or attached, running or ended (why, crash summary, exit code), hooks set and any not found, trace events with counts and Code-view addresses, the program\'s output, scripts loaded with their messages and errors.',
    inputSchema: { type: 'object', properties: { session: str('Session id (omit for all).') } },
    run: (a) => E.fridaPcShow(a.session as string | undefined),
  },
  {
    name: 'filelens_frida_pc_end', cli: 'frida-pc-end', title: 'Frida on this computer: end a session',
    description: 'Ends a Frida PC session: scripts are unloaded; a program Frida started is stopped, an attached one is left running. Returns the final report with every trace event as evidence.',
    inputSchema: { type: 'object', properties: { session: str('Session id.') }, required: ['session'] },
    run: (a) => E.fridaPcEnd(req(a, 'session')),
  },
  {
    name: 'filelens_run_recorded', cli: 'record', title: 'Recorded run: terminal, typed input, screen, exit, files',
    description: 'RUNS a Linux program, or a Windows console program (.exe) under Wine, in the bubblewrap sandbox (system read-only, its own empty home and /tmp, no network unless allowed) under a real terminal and strace. Windows programs get their own Wine folder made from File Lens\'s template (C:\\windows mounted read-only; no screen, so console programs), and the run also lists registry keys and values added, changed and removed, and the Windows DLLs loaded; file paths are shown as C:\\…. It runs following a timeline of steps, and saves the run (in ~/.config/filelens/runs) so it can be compared later. steps: lines "wait <regex>" (or "wait 5s <regex>"), "type <text>" (\\n \\r \\t \\e \\xNN), "line <text>" (text + Enter), "key <enter|tab|up|down|left|right|escape|backspace|ctrl-c|…>", "pause <ms>", "resize <cols>x<rows>", "signal <SIGINT|SIGTERM|…>", "end-input"; or a JSON array of {wait_for, timeout_ms}|{send}|{key}|{wait_ms}|{resize:[c,r]}|{signal}|{close_input}. Ctrl+C and signals reach only the program. Returns each step\'s result, the exit (code, signal or time limit), the final screen as a person would see it, the output, the files it created, changed or deleted (copies kept up to 1 MiB), programs it started, network attempts, files read and deleted, and an asciinema recording (recording.cast). input_files are copied into its home first. Only when the person asked to run it; i_understand_this_runs_the_program must be true.',
    inputSchema: { type: 'object', properties: { path, args: { type: 'array', items: { type: 'string' } }, steps: { description: 'Step lines (one per line) or a JSON array.' }, seconds: num('Time limit, 1–600 (default 30).'), cols: num('Terminal width (default 100).'), rows: num('Terminal height (default 30).'), allow_network: { type: 'boolean' }, input_files: { type: 'array', items: { type: 'string' } }, name: str('A short name for the run.'), i_understand_this_runs_the_program: { type: 'boolean' } }, required: ['path'] },
    run: (a) => E.recordedRun(req(a, 'path'), { args: Array.isArray(a.args) ? a.args.map(String) : typeof a.args === 'string' ? a.args.split(/\s+/).filter(Boolean) : [], steps: a.steps, seconds: n(a, 'seconds'), cols: n(a, 'cols'), rows: n(a, 'rows'), allowNetwork: a.allow_network === true || a.allow_network === 'true', inputFiles: Array.isArray(a.input_files) ? a.input_files.map(String) : typeof a.input_files === 'string' ? [a.input_files] : undefined, name: a.name as string | undefined, confirmed: a.i_understand_this_runs_the_program === true || a.i_understand_this_runs_the_program === 'true' }),
  },
  {
    name: 'filelens_runs_list', cli: 'runs', title: 'Recorded runs: list',
    description: 'Lists saved recorded runs (newest first): id, program, arguments, when, exit, steps and how many failed, files changed.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.recordedRuns(),
  },
  {
    name: 'filelens_run_show', cli: 'run-show', title: 'Recorded runs: show one',
    description: 'Shows a saved recorded run in full: steps with results and times, exit, final screen, output, files changed, activity (programs started, network, files read and deleted) and its folder (recording.cast for asciinema, screen.txt, kept files).',
    inputSchema: { type: 'object', properties: { run: str('Run id (from filelens_runs_list) or its folder.') }, required: ['run'] },
    run: async (a) => E.recordedRunShow(req(a, 'run')),
  },
  {
    name: 'filelens_runs_compare', cli: 'run-compare', title: 'Recorded runs: compare two',
    description: 'Compares two recorded runs: exit, which steps succeeded, final screen and output (line differences), files (only in one, different content, same), programs started, network, files read and deleted. Says plainly whether they behaved the same.',
    inputSchema: { type: 'object', properties: { a: str('First run id.'), b: str('Second run id.') }, required: ['a', 'b'] },
    run: async (a) => E.recordedRunsCompare(req(a, 'a'), req(a, 'b')),
  },
  {
    name: 'filelens_inspect_capture', cli: 'pcap', title: 'Network capture (pcap / pcapng): summary',
    description: 'Reads a saved pcap or pcapng capture with File Lens\'s own decoder (nothing installed, nothing contacted): format, interfaces (link type, name, time resolution, packets each), recorder (pcapng), packet and byte counts, time span, protocols, endpoints (with names learnt from DNS answers and pcapng name blocks), conversations (TCP/UDP flows: who started, packets and bytes each way, app), DNS questions with answers, TLS server names (SNI), ALPN, chosen TLS version and cipher, HTTP requests (method, host, path, User-Agent, status), DHCP (device names, addresses), comments and notes (cut-short captures). TLS and HTTP are read from each TCP stream in order, so split hellos still read.',
    inputSchema: { type: 'object', properties: { path, max_packets: num('Most packets to decode (default 200000; all are counted).') }, required: ['path'] },
    run: async (a) => E.inspectCapture(req(a, 'path'), n(a, 'max_packets') ?? 200_000),
  },
  {
    name: 'filelens_capture_packets', cli: 'pcap-packets', title: 'Network capture: packets, filtered and paged',
    description: 'Decoded packets of a pcap/pcapng capture, paged: number, time (exact, ns where recorded), interface, length, protocol layers, addresses and ports, conversation id and its app, IP TTL, TCP flags/seq/ack/window/payload, VLAN ids, fragments, DNS/DHCP details, a summary line and pcapng packet comments. filter: words that must all match: a protocol (tcp, udp, dns, http, tls, arp, icmp, dhcp, quic, mdns), an address, port:N, flow:N, src:addr, dst:addr, host:addr, or text in the summary line.',
    inputSchema: { type: 'object', properties: { path, filter: str('e.g. "tls port:443" or "dns example.com"'), offset: num('First match to return (default 0).'), limit: num('How many (default 200, at most 5000).') }, required: ['path'] },
    run: async (a) => E.capturePackets(req(a, 'path'), typeof a.filter === 'string' ? a.filter : '', n(a, 'offset') ?? 0, n(a, 'limit') ?? 200),
  },
  {
    name: 'filelens_capture_tshark_fields', cli: 'pcap-fields', title: 'Network capture: chosen tshark fields',
    description: 'Wireshark\'s tshark (if installed) on a saved capture: the chosen fields of each matching packet (every value when a field repeats), with a display filter, decode-as rules (e.g. "tcp.port==8888,http") and two-pass analysis for reassembly-dependent filters. Runs with name lookups off and, with bubblewrap, without network. Find field names with filelens_tshark_catalog.',
    inputSchema: { type: 'object', properties: { path, fields: { description: 'Field names (array or comma/space separated), e.g. ip.src, dns.qry.name, tls.handshake.extensions_server_name, http.request.full_uri.' }, filter: str('Display filter, e.g. "dns && ip.dst==8.8.8.8".'), decode_as: { type: 'array', items: { type: 'string' } }, two_pass: { type: 'boolean' }, limit: num('Most rows (default 1000).') }, required: ['path', 'fields'] },
    run: async (a) => E.captureTsharkFields(req(a, 'path'), Array.isArray(a.fields) ? a.fields.map(String) : String(a.fields ?? '').split(/[\s,]+/).filter(Boolean), { filter: typeof a.filter === 'string' && a.filter ? a.filter : undefined, decodeAs: Array.isArray(a.decode_as) ? a.decode_as.map(String) : typeof a.decode_as === 'string' ? [a.decode_as] : undefined, twoPass: a.two_pass === true || a.two_pass === 'true', limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_tshark_catalog', cli: 'tshark-fields', title: 'tshark: protocols and fields it knows',
    description: 'Lists the protocols the installed tshark decodes (kind "protocols"), or its fields (kind "fields"), optionally of one protocol (its short filter name, e.g. "tls") and/or containing a word. Reads no capture.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['protocols', 'fields'] }, query: str('A word to look for.'), protocol: str('Only fields of this protocol (e.g. dns, tls, http).') } },
    run: async (a) => E.tsharkFieldCatalog(a.kind === 'protocols' ? 'protocols' : 'fields', typeof a.query === 'string' ? a.query : '', typeof a.protocol === 'string' ? a.protocol : ''),
  },
  {
    name: 'filelens_tshark_check', cli: 'tshark', title: 'tshark and capinfos: installed?',
    description: 'Says whether Wireshark\'s tshark and capinfos are installed, where, which version, and how File Lens runs them (sandbox). Reads no capture. File Lens reads captures itself without them.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.tsharkCheck(),
  },
  {
    name: 'filelens_inspect_sqlite', cli: 'sqlite', title: 'SQLite database: header, schema, tables',
    description: 'Reads a SQLite 3 database with File Lens\'s own reader: no SQL is run and the file is not changed. Header (page size and count, text encoding, SQLite version that last wrote it, change counter, user_version, application id with known names, WAL mode, free pages), the schema (tables with columns, indexes, views, triggers, their SQL and root pages; WITHOUT ROWID and INTEGER PRIMARY KEY noted), row counts of every table, the -wal file beside it (frames, committed transactions, pages newer than the main file, unfinished transactions; by default the committed frames are applied so it shows the newest state, as SQLite would), and how many deleted rows are still readable.',
    inputSchema: { type: 'object', properties: { path, use_wal: { type: 'boolean', description: 'Apply the committed -wal frames (default true).' } }, required: ['path'] },
    run: async (a) => E.inspectSqlite(req(a, 'path'), a.use_wal !== false && a.use_wal !== 'false'),
  },
  {
    name: 'filelens_sqlite_rows', cli: 'sqlite-rows', title: 'SQLite database: rows of a table',
    description: 'Rows of one table (or WITHOUT ROWID table), read from its B-tree with overflow pages, in rowid/key order, paged; the INTEGER PRIMARY KEY column gets the rowid; blobs shown as size + hex start; contains keeps rows with a value containing the text. No SQL is run.',
    inputSchema: { type: 'object', properties: { path, table: str('Table name (see filelens_inspect_sqlite).'), offset: num('First row (default 0).'), limit: num('Rows (default 100, at most 5000).'), contains: str('Only rows with a value containing this text.'), use_wal: { type: 'boolean' } }, required: ['path', 'table'] },
    run: async (a) => E.sqliteRows(req(a, 'path'), req(a, 'table'), { offset: n(a, 'offset'), limit: n(a, 'limit'), contains: typeof a.contains === 'string' && a.contains ? a.contains : undefined, useWal: a.use_wal !== false && a.use_wal !== 'false' }),
  },
  {
    name: 'filelens_sqlite_deleted', cli: 'sqlite-deleted', title: 'SQLite database: deleted rows still readable',
    description: 'The free-page list and the rows still readable on freed pages that were table pages: deleted data SQLite has not overwritten yet (unless the database used secure_delete or was vacuumed). Each row with its page and rowid; which table it came from is not stored, so match by columns. Long values may be cut off.',
    inputSchema: { type: 'object', properties: { path, limit: num('Most rows (default 500).') }, required: ['path'] },
    run: async (a) => E.sqliteDeleted(req(a, 'path'), n(a, 'limit') ?? 500),
  },
  {
    name: 'filelens_inspect_js_app', cli: 'js-app', title: 'JavaScript app: application graph (not run)',
    description: 'Reads JavaScript without running it: one script (its .map next to it is used), a source map, a folder (a web build, an unpacked Electron app), a ZIP or an Electron app.asar. Every script is parsed: bundler (webpack, esbuild, vite, parcel, browserify, SystemJS, AMD), bundled module tables, imports, exports (ES and CommonJS, and what module.exports is), functions, network addresses used (fetch, XMLHttpRequest, axios-style clients, WebSocket, EventSource, sendBeacon, address strings), routes, build-time settings (process.env / import.meta.env), libraries named in licence banners, npm packages imported, WebMCP tools declared (navigator.modelContext). Source maps: original files, own vs npm packages, languages, whether their text is included. npm packages (node_modules) are skipped unless packages is true.',
    inputSchema: { type: 'object', properties: { path, packages: { type: 'boolean', description: 'Also read node_modules.' } }, required: ['path'] },
    run: async (a) => E.inspectJsApp(req(a, 'path'), { packages: a.packages === true }),
  },
  {
    name: 'filelens_js_functions', cli: 'js-functions', title: 'JavaScript app: functions, their calls and callers',
    description: 'Functions whose name contains the query, each with its file and line, parameters, the calls it makes, and the functions that call it (matched by name across files).',
    inputSchema: { type: 'object', properties: { path, query: str('Part of a function name.') }, required: ['path', 'query'] },
    run: async (a) => E.jsFunctions(req(a, 'path'), req(a, 'query')),
  },
  {
    name: 'filelens_js_modules', cli: 'js-modules', title: 'JavaScript app: imports, exports and bundled modules per file',
    description: 'For each script (or those whose path contains file): its imports (static, dynamic, require), exports, re-exports, and the modules a bundler packed into it (id, original path when the bundle names it, byte range, what each requires). On the scripts folder of a website capture (scripts/ with MANIFEST.json) each file has its address and SHA-256, and every relative or absolute import is resolved to an address, saying whether that script was saved too.',
    inputSchema: { type: 'object', properties: { path, file: str('Only files whose path contains this.') }, required: ['path'] },
    run: async (a) => E.jsModules(req(a, 'path'), typeof a.file === 'string' ? a.file : ''),
  },
  {
    name: 'filelens_js_restore', cli: 'js-restore', title: 'JavaScript app: write readable files to a new folder',
    description: 'Turns shipped JavaScript back into readable files in a new folder (never an existing one): every original file a source map carries the text of (sources/...), else one file per bundled module (modules/...; webpack, esbuild, browserify tables), else the script as it is (scripts/...). Paths are cleaned so nothing lands outside the folder. Writes MANIFEST.json listing where each file came from and the originals a map names without their text.',
    inputSchema: { type: 'object', properties: { path, out: str('Full path of a new folder.'), packages: { type: 'boolean', description: 'Include npm packages (node_modules).' } }, required: ['path', 'out'] },
    run: async (a) => E.jsRestore(req(a, 'path'), req(a, 'out'), { packages: a.packages === true }),
  },
  {
    name: 'filelens_js_locate', cli: 'js-locate', title: 'JavaScript: bundled position to original file and line',
    description: 'Through the script\'s source map (file next to it, inline, or a .map given as path): a generated line (1-based) and column (0-based), e.g. from an error stack, to the original file, line, column and name, with the original lines around it. With source, the other way: an original file and line to the generated positions.',
    inputSchema: { type: 'object', properties: { path, line: num('Line (1-based).'), column: num('Column (0-based, default 0).'), source: str('Original file (end of its path) to go the other way.'), context: num('Original lines to show around it (default 3).') }, required: ['path', 'line'] },
    run: async (a) => E.jsLocate(req(a, 'path'), { line: n(a, 'line') ?? 1, column: n(a, 'column'), source: typeof a.source === 'string' ? a.source : undefined, context: n(a, 'context') }),
  },
  {
    name: 'filelens_website_captures', cli: 'captures', title: 'Saved website captures',
    description: 'Lists the website captures the desktop app saved (full website inspections): name, start address, time, pages, folder. Use a name with filelens_compare_website_captures.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.websiteCaptures(),
  },
  {
    name: 'filelens_website_backend', cli: 'backend', title: 'Website: map the back end behind it',
    description: 'From a saved website capture: the site\'s own servers, every API call it made grouped (tRPC, GraphQL, REST) with each answer\'s shape and an example (personal values hidden), the outside companies it uses (payments, sign-in, age check, bot check, storage, hosting, analytics, monitoring), the AI providers, models, routes and costs named in its scripts, and its prices and coin packs. Every item says where it was found. Writes BACKEND.md in the capture folder. New captures include it already.',
    inputSchema: { type: 'object', properties: { capture: str('A website capture: name from filelens_website_captures, its folder or its capture.json.') }, required: ['capture'] },
    run: async (a) => E.websiteBackend(req(a, 'capture')),
  },
  {
    name: 'filelens_compare_website_captures', cli: 'capture-compare', title: 'Compare two website captures',
    description: 'Compares two saved website captures (two times, or a test site and the live site: pages are matched by path and the other host counts as the same site). Per page: status, title, headings, text lines, menu links, links, forms, buttons, pictures, colours, fonts, response headers (changing ones like date left out), event listeners, AI agent tools (WebMCP) and code used. Then requests (new hosts, new and gone addresses, different answers, size changes), scripts (new, gone, changed contents by SHA-256, source maps now readable, new possible secrets), cookies (new, gone, settings) and web fonts. Every page\'s screenshots (normal and "plain") are compared pixel by pixel with File Lens\'s own PNG reader: exact changed pixels, change per colour, the changed areas, and whether content below a point only moved up or down; difference pictures are saved in a new folder.',
    inputSchema: { type: 'object', properties: { a: str('First capture: a name from filelens_website_captures, its folder or its capture.json.'), b: str('Second capture.'), tolerance: num('Colour difference (0–255) to ignore per channel (default 0: exact).'), out: str('Folder for the difference pictures (default: a new folder in File Lens\'s compares).') }, required: ['a', 'b'] },
    run: async (a) => E.websiteCompare(req(a, 'a'), req(a, 'b'), { tolerance: a.tolerance === undefined ? undefined : Number(a.tolerance), out: a.out as string | undefined }),
  },
  {
    name: 'filelens_bundle_export', cli: 'bundle-export', title: 'Environment bundle: save everything to redo it elsewhere',
    description: 'Saves a website capture as an environment bundle (a folder and a ZIP) that redoes the study and the rebuild on another machine: the capture (pages, screenshots, scripts, recorded traffic), its offline stand-in, the rebuild checklists made from it, tasks.json (what a rebuild must match), MANIFEST.json with every file\'s SHA-256, and run.py, which plays the site offline and checks the files with only Python 3 (no File Lens needed).',
    inputSchema: { type: 'object', properties: { capture: str('A website capture: name from filelens_website_captures or its folder.'), out: str('Folder to put the bundle in (default ~/.config/filelens/bundles).'), name: str('Bundle name.'), zip: { type: 'boolean', description: 'Also write a ZIP (default true).' } }, required: ['capture'] },
    run: async (a) => E.bundleExport(req(a, 'capture'), { out: a.out as string | undefined, name: a.name as string | undefined, zip: a.zip as boolean | undefined }),
  },
  {
    name: 'filelens_bundle_verify', cli: 'bundle-verify', title: 'Environment bundle: is it intact?',
    description: 'Checks an environment bundle (folder or ZIP) against its MANIFEST: every file present with the SHA-256 it had when exported; lists missing, changed and extra files.',
    inputSchema: { type: 'object', properties: { bundle: str('Full path of the bundle folder or ZIP.') }, required: ['bundle'] },
    run: async (a) => E.bundleVerify(req(a, 'bundle')),
  },
  {
    name: 'filelens_bundle_import', cli: 'bundle-import', title: 'Environment bundle: bring it into File Lens',
    description: 'Imports an environment bundle (folder or ZIP) made on another machine: after checking that no file is missing or changed, its capture (with the offline stand-in) joins the saved website captures and its rebuild checklists join the ledgers, pointed at the imported capture. Refused if the bundle is not intact.',
    inputSchema: { type: 'object', properties: { bundle: str('Full path of the bundle folder or ZIP.') }, required: ['bundle'] },
    run: async (a) => E.bundleImport(req(a, 'bundle')),
  },
  {
    name: 'filelens_bundles', cli: 'bundles', title: 'Environment bundles: list',
    description: 'Lists exported environment bundles with their site, capture time, file and task counts.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.bundlesList(),
  },
  {
    name: 'filelens_ledger_build', cli: 'ledger-build', title: 'Rebuild ledger: what a rebuild must match',
    description: 'Builds a rebuild ledger: every item a clean rebuild must match, each with what proof it needs. From a website capture: pages (path and title), forms with their fields, buttons, menu links, the site\'s own API calls, tools offered to AI agents (WebMCP) and web fonts. From a JavaScript app (script, folder, ZIP or app.asar): network addresses, routes, build-time settings and WebMCP tools in the code. Saved by name; items start open.',
    inputSchema: { type: 'object', properties: { source: str('A website capture (name from filelens_website_captures or its folder) or the full path of a JavaScript app.'), name: str('Name for the ledger (default from the source and date).') }, required: ['source'] },
    run: async (a) => E.ledgerBuild(req(a, 'source'), { name: a.name as string | undefined }),
  },
  {
    name: 'filelens_ledger_check', cli: 'ledger-check', title: 'Rebuild ledger: check a rebuild',
    description: 'Checks a rebuild against a ledger and ticks off what it proves: a capture of the rebuilt site (pages, forms, buttons, menu links, API calls, AI agent tools, fonts) or the rebuilt code (addresses, routes, settings, tools). Found items become proven, with the capture or code and its fingerprint as proof; items not found become failed with the reason. The latest check counts, so something that went missing again shows as failed.',
    inputSchema: { type: 'object', properties: { ledger: str('Ledger name from filelens_ledgers, its folder or ledger.json.'), rebuild: str('A website capture of the rebuild (name or folder) or the full path of the rebuilt code.') }, required: ['ledger', 'rebuild'] },
    run: async (a) => E.ledgerCheckRebuild(req(a, 'ledger'), req(a, 'rebuild')),
  },
  {
    name: 'filelens_ledger_mark', cli: 'ledger-mark', title: 'Rebuild ledger: mark items by hand',
    description: 'Marks ledger items by hand: out of scope (with a reason), open again, failed, or proven. Proven needs an evidence file (its fingerprint is kept, so the claim check notices if it changes or disappears); a reason alone is never proof.',
    inputSchema: { type: 'object', properties: { ledger: str('Ledger name, folder or ledger.json.'), ids: str('Item ids, comma-separated (from filelens_ledger_show).'), status: str('open, proven, failed or out of scope.'), reason: str('Why.'), evidence: str('Full path of an evidence file (needed for proven).') }, required: ['ledger', 'ids', 'status'] },
    run: async (a) => E.ledgerMarkItems(req(a, 'ledger'), req(a, 'ids').split(',').map((x) => x.trim()).filter(Boolean), req(a, 'status'), { reason: a.reason as string | undefined, evidence: a.evidence as string | undefined }),
  },
  {
    name: 'filelens_ledger_show', cli: 'ledger-show', title: 'Rebuild ledger: coverage and gaps',
    description: 'Shows a ledger: the share of in-scope items proven, counts by layer (proven, failed, open), the checks run so far, and every gap with what it still needs.',
    inputSchema: { type: 'object', properties: { ledger: str('Ledger name, folder or ledger.json.') }, required: ['ledger'] },
    run: async (a) => E.ledgerShowOne(req(a, 'ledger')),
  },
  {
    name: 'filelens_ledgers', cli: 'ledgers', title: 'Rebuild ledgers: list',
    description: 'Lists saved rebuild ledgers with their source and how much is proven.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.ledgersList(),
  },
  {
    name: 'filelens_ledger_claim_check', cli: 'ledger-claim', title: 'Rebuild ledger: is it really done?',
    description: 'The rebuild claim check: "done" only if every in-scope item is proven and every proof still stands (its capture, code or evidence file exists and has the fingerprint it had). Otherwise lists each item that lacks sound proof and why: never checked, failed, a note only, proof gone, or proof changed.',
    inputSchema: { type: 'object', properties: { ledger: str('Ledger name, folder or ledger.json.') }, required: ['ledger'] },
    run: async (a) => E.ledgerClaimCheck(req(a, 'ledger')),
  },
  {
    name: 'filelens_js_runtimes', cli: 'js-runtimes', title: 'JavaScript while it runs: what can be watched',
    description: 'Lists the inspectable targets of a program on this computer started with --inspect (Node, Electron main process) or a browser / Electron window started with --remote-debugging-port: pages, workers, iframes and Node programs with their ids, kinds, titles and addresses, plus the browser or Node version. Only loopback addresses are accepted.',
    inputSchema: { type: 'object', properties: { endpoint: str('Inspector address or port on this computer (default 127.0.0.1:9229; browsers usually 9222).') } },
    run: async (a) => E.jsRuntimes(a.endpoint as string | undefined),
  },
  {
    name: 'filelens_js_watch', cli: 'js-watch', title: 'JavaScript while it runs: watch',
    description: 'Attaches to one running Node/Electron program or browser page on this computer and watches it for a set time without changing it (nothing is evaluated, paused, clicked or navigated): every script it loads (address, size, module or not, source map) with its code saved and fingerprinted (SHA-256), contexts, console lines, errors with where they happened, network requests with status, WebSocket messages (samples); optionally which functions ran (coverage, which resets the program\'s counters). Saved as a watch folder whose scripts open with the JavaScript tools.',
    inputSchema: { type: 'object', properties: { endpoint: str('Inspector address or port (default 127.0.0.1:9229).'), target: str('Target id, address or title from filelens_js_runtimes (default: the first page, else the first Node program).'), seconds: num('How long to watch, 1–600 (default 10).'), coverage: { type: 'boolean', description: 'Also record which functions ran.' } } },
    run: async (a, progress) => E.jsWatch(a.endpoint as string | undefined, { target: a.target as string | undefined, seconds: a.seconds === undefined ? undefined : Number(a.seconds), coverage: a.coverage === true || a.coverage === 'true', onProgress: progress }),
  },
  {
    name: 'filelens_js_watches', cli: 'js-watches', title: 'JavaScript while it runs: saved watches',
    description: 'Lists saved JavaScript watches (newest first) with what was watched and how many scripts and requests each recorded.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.jsWatches(),
  },
  {
    name: 'filelens_js_runtime_match', cli: 'js-runtime-match', title: 'JavaScript: what ran against the files',
    description: 'Matches a saved watch against a JavaScript app on disk (script, folder, ZIP or app.asar): each file ran with the same code (SHA-256), ran with different code (same path, other contents: patched, rebuilt or served differently), or was not loaded during the watch; plus scripts only seen while it ran (eval, inline, downloaded at runtime).',
    inputSchema: { type: 'object', properties: { watch: str('A saved watch: name from filelens_js_watches, its folder or watch.json.'), path } , required: ['watch', 'path'] },
    run: async (a) => E.jsRuntimeMatch(req(a, 'watch'), req(a, 'path')),
  },
  {
    name: 'filelens_endpoints_compare', cli: 'endpoints-compare', title: 'JavaScript: addresses in the code against requests made',
    description: 'Compares the network addresses found in a JavaScript app\'s code (fetch, XHR, axios, WebSocket and other calls; ${…} and :id parts treated as placeholders) with the requests actually made, from a saved watch, a website capture or a web recording (HAR, mitmproxy, .saz, Playwright trace): seen in use, in the code but not seen, and requests made that are not in the code.',
    inputSchema: { type: 'object', properties: { path, observed: str('A saved watch, a website capture (name or folder) or a recording file.') }, required: ['path', 'observed'] },
    run: async (a) => E.endpointsCompare(req(a, 'path'), req(a, 'observed')),
  },
  {
    name: 'filelens_standin_build', cli: 'standin-build', title: 'Stand-in: build from a recording',
    description: 'Turns a recorded site into a stand-in folder (standin.json + bodies/) that File Lens can serve offline: from a network recording (HAR, mitmproxy, Fiddler .saz, Playwright trace) or a File Lens website capture (its network.har). Lists every recorded answer (method, site, path, query, status, headers, body file), the routes (path templates with ids as {n}, {uuid}…), which answers were recorded without a body, and what cannot be played back (failed requests, WebSockets).',
    inputSchema: { type: 'object', properties: { source: str('A recording file (full path), a website capture (name from filelens_website_captures or its folder).'), out: str('Folder for the stand-in (default: a new folder in File Lens\'s standins).'), main_origin: str('The site to serve at the stand-in\'s root, e.g. https://shop.example (default: the first page\'s site).') }, required: ['source'] },
    run: async (a) => E.standinBuild(req(a, 'source'), { out: a.out as string | undefined, mainOrigin: a.main_origin as string | undefined }),
  },
  {
    name: 'filelens_standin_start', cli: 'standin-start', title: 'Stand-in: answer requests on this computer',
    description: 'Starts a local web server that answers from a stand-in (or builds one first from a recording or capture), and returns its address, to open in a browser or point a rebuilt front end at. Listens on 127.0.0.1 only unless host is given. Matching, best first: same address and query (repeats answered in recorded order), closest query, same path on another recorded site, same path template (/api/users/7 answered by the recorded /api/users/42), page with or without index.html; otherwise 404 and logged. Addresses of the recorded sites inside pages, scripts, styles, JSON and redirects are rewritten to the stand-in (other recorded sites live under /__origin/<host>/), cookies work on http, browser cross-site checks (CORS) are answered. Nothing is sent to the internet.',
    inputSchema: { type: 'object', properties: { source: str('A stand-in folder, a recording file or a website capture.'), port: num('Port (default: any free port).'), host: str('Address to listen on (default 127.0.0.1).'), rewrite: { type: 'boolean', description: 'Rewrite recorded site addresses to the stand-in (default true).' }, cors: { type: 'boolean', description: 'Answer cross-site browser checks (default true).' } }, required: ['source'] },
    run: async (a) => E.standinStart(req(a, 'source'), { port: a.port === undefined ? undefined : Number(a.port), host: a.host as string | undefined, rewrite: a.rewrite === undefined ? undefined : a.rewrite !== false && a.rewrite !== 'false', cors: a.cors === undefined ? undefined : a.cors !== false && a.cors !== 'false' }),
  },
  {
    name: 'filelens_standin_show', cli: 'standin-show', title: 'Stand-in: requests it answered',
    description: 'Lists the running stand-ins with the requests they answered (newest first: method, address, status, how it was matched, which recorded answer) and the requests that had no recorded answer, grouped by address with counts: the parts a copied or rebuilt site still needs.',
    inputSchema: { type: 'object', properties: { id: str('Stand-in id (default: all running).'), unanswered: { type: 'boolean', description: 'Only requests with no recorded answer.' }, offset: num('Skip this many (newest first).'), limit: num('How many requests (default 100).') } },
    run: async (a) => E.standinShow({ id: a.id as string | undefined, unanswered: a.unanswered === true || a.unanswered === 'true', offset: a.offset === undefined ? undefined : Number(a.offset), limit: a.limit === undefined ? undefined : Number(a.limit) }),
  },
  {
    name: 'filelens_standin_stop', cli: 'standin-stop', title: 'Stand-in: stop',
    description: 'Stops a running stand-in (by id) or all of them, frees the port, and returns how many requests each answered and missed.',
    inputSchema: { type: 'object', properties: { id: str('Stand-in id (default: all).') } },
    run: async (a) => E.standinStop(a.id as string | undefined),
  },
  {
    name: 'filelens_compare_screenshots', cli: 'screenshot-compare', title: 'Compare two screenshots pixel by pixel',
    description: 'Compares two PNG pictures pixel by pixel (File Lens\'s own PNG reader: every colour type and bit depth, interlaced too): sizes, exactly how many pixels differ (optionally ignoring small colour differences), mean and largest change per channel, a box around all changes and boxes around each changed area, whether the lower part only moved up or down, and a saved difference picture (unchanged faded, changes red, area only one has blue).',
    inputSchema: { type: 'object', properties: { a: str('Full path of the first PNG.'), b: str('Full path of the second PNG.'), tolerance: num('Colour difference (0–255) to ignore per channel (default 0).'), out: str('Folder for the difference picture.') }, required: ['a', 'b'] },
    run: (a) => E.screenshotsCompare(req(a, 'a'), req(a, 'b'), { tolerance: a.tolerance === undefined ? undefined : Number(a.tolerance), out: a.out as string | undefined }),
  },
  {
    name: 'filelens_js_compare', cli: 'js-compare', title: 'JavaScript app: compare two versions',
    description: 'Compares two JavaScript apps (scripts, folders, ZIPs or app.asar files): files added, removed and changed (hashed bundle names matched), exports per module added/removed and module.exports kind changes, network addresses, routes, build-time settings, npm packages, library versions, WebMCP tools.',
    inputSchema: { type: 'object', properties: { path, other: str('Full path of the other version.') }, required: ['path', 'other'] },
    run: async (a) => E.jsCompare(req(a, 'path'), req(a, 'other')),
  },
  {
    name: 'filelens_js_source_compare', cli: 'js-source-compare', title: 'JavaScript: source code against what was shipped',
    description: 'Matches a source folder (e.g. a git checkout of a release) to the original files a shipped bundle\'s source map carries: same, changed (with a count of changed lines), shipped but not in the source, in the source but not shipped.',
    inputSchema: { type: 'object', properties: { path, source: str('Full path of the source folder.') }, required: ['path', 'source'] },
    run: async (a) => E.jsSourceCompare(req(a, 'path'), req(a, 'source')),
  },
  {
    name: 'filelens_inspect_ntfs', cli: 'ntfs', title: 'NTFS: file table and change journal',
    description: 'Reads NTFS evidence with File Lens\'s own reader: a master file table ($MFT), a change journal ($UsnJrnl:$J, USN records V2, V3, V4), or an NTFS volume image (both are taken straight out of it, without mounting). A $MFT and a $J of the same volume can be paired (mft / journal) for full paths. Returns record counts, deleted entries still listed, hidden named streams, files whose visible created time is earlier than NTFS\'s own name time (times may have been changed), and for the journal: time span, counts of each kind of change, creates, deletes, renames (and renames that changed the extension), most changed paths.',
    inputSchema: { type: 'object', properties: { path, mft: str('Full path of the $MFT to pair with a journal.'), journal: str('Full path of the $J to pair with an MFT.') }, required: ['path'] },
    run: async (a) => E.inspectNtfs(req(a, 'path'), { mft: typeof a.mft === 'string' ? a.mft : undefined, journal: typeof a.journal === 'string' ? a.journal : undefined }),
  },
  {
    name: 'filelens_ntfs_files', cli: 'ntfs-files', title: 'NTFS: files in the MFT',
    description: 'Lists files and folders from a $MFT or NTFS volume image: record and sequence numbers, full path, deleted or not, size, named streams, attributes, the four $STANDARD_INFORMATION times and the four $FILE_NAME times (UTC), other names (hard links, short names). Filter by path text, deleted only; page with offset/limit.',
    inputSchema: { type: 'object', properties: { path, query: str('Text in the path or a stream name.'), deletedOnly: { type: 'boolean', description: 'Only deleted entries.' }, limit: num('Most rows (default 200).'), offset: num('Skip this many.') }, required: ['path'] },
    run: async (a) => E.ntfsFiles(req(a, 'path'), { query: typeof a.query === 'string' ? a.query : undefined, deletedOnly: a.deletedOnly === true, limit: n(a, 'limit'), offset: n(a, 'offset') }),
  },
  {
    name: 'filelens_ntfs_journal', cli: 'ntfs-journal', title: 'NTFS: change journal records',
    description: 'Lists change-journal (USN) records, oldest first: time (UTC), USN, full path (from the paired $MFT, or names learnt from the journal), what changed (file create, data extend, rename old/new name, file delete, close …), attributes, and a note when the MFT record was reused or deleted. Filter by path text or one kind of change; page with offset/limit. Works on a $J (pair mft), a $MFT (pair journal) or a volume image.',
    inputSchema: { type: 'object', properties: { path, mft: str('Full path of the $MFT of the same volume.'), journal: str('Full path of the $J, when path is the $MFT.'), query: str('Text in the path.'), reason: str('One kind of change, e.g. "file delete", "rename new name".'), limit: num('Most rows (default 200).'), offset: num('Skip this many.') }, required: ['path'] },
    run: async (a) => E.ntfsJournal(req(a, 'path'), { mft: typeof a.mft === 'string' ? a.mft : undefined, journal: typeof a.journal === 'string' ? a.journal : undefined, query: typeof a.query === 'string' ? a.query : undefined, reason: typeof a.reason === 'string' ? a.reason : undefined, limit: n(a, 'limit'), offset: n(a, 'offset') }),
  },
  {
    name: 'filelens_inspect_logic', cli: 'logic', title: 'Logic-analyser recording: channels and buses',
    description: 'Reads a logic-analyser recording with File Lens\'s own reader: sigrok/PulseView sessions (.sr), Value Change Dumps (.vcd) and digital CSV exports (Saleae and others). Returns the sample rate, length, session details, every channel (number of level changes, resting level, shortest level, rough frequency, time high), and which channels look like UART, I²C or SPI (with why), ready for filelens_logic_decode. Says whether sigrok-cli is installed.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: async (a) => E.inspectLogic(req(a, 'path')),
  },
  {
    name: 'filelens_logic_decode', cli: 'logic-decode', title: 'Logic-analyser recording: decode a bus',
    description: 'Decodes bytes from a logic recording. decoder uart (channels rx; baud found by itself unless given; bits, parity), i2c (scl, sda: address, read/write, bytes, ACK/NACK), spi (clk, mosi, miso, cs; mode 0-3) with File Lens\'s own decoders — channels may be left out to use File Lens\'s guess — or decoder sigrok with a sigrok-cli stack (e.g. "i2c:scl=D1:sda=D2,eeprom24xx") and annotations, when sigrok-cli is installed (sandboxed, no network). Each frame has its time.',
    inputSchema: { type: 'object', properties: { path, decoder: str('uart, i2c, spi or sigrok.'), channels: str('Roles to channels, e.g. "rx=D0" or "scl=D1,sda=D2" or "clk=D3,mosi=D4,miso=D5,cs=D6".'), baud: num('UART baud (default: found).'), parity: str('none, even, odd.'), bits: num('Data bits / SPI word bits.'), mode: num('SPI mode 0-3.'), stack: str('sigrok-cli decoder stack.'), annotations: str('sigrok-cli annotations, e.g. uart=rx-data.'), limit: num('Most frames (default 500).') }, required: ['path', 'decoder'] },
    run: async (a) => E.logicDecode(req(a, 'path'), { decoder: req(a, 'decoder'), channels: typeof a.channels === 'string' && a.channels.trim() ? Object.fromEntries(a.channels.split(',').map((p) => p.split('=').map((x) => x.trim()) as [string, string])) : undefined, baud: n(a, 'baud'), parity: ['even', 'odd'].includes(String(a.parity)) ? a.parity as 'even' | 'odd' : undefined, bits: n(a, 'bits'), mode: n(a, 'mode'), stack: typeof a.stack === 'string' ? a.stack : undefined, annotations: typeof a.annotations === 'string' ? a.annotations : undefined, limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_logic_decoders', cli: 'logic-decoders', title: 'Logic decoders: File Lens\'s own and sigrok-cli\'s',
    description: 'File Lens\'s own logic decoders (UART, I²C, SPI) and, when sigrok-cli is installed, its protocol decoders; with an id, that sigrok decoder\'s channels and options.',
    inputSchema: { type: 'object', properties: { id: str('A sigrok decoder id for its help, e.g. i2c.') } },
    run: async (a) => ({ report: E.logicDecoders(typeof a.id === 'string' ? a.id : ''), evidence: [] }),
  },
  {
    name: 'filelens_inspect_radio', cli: 'radio', title: 'Radio recording (I/Q): signal, bursts, bits, rtl_433',
    description: 'Reads a saved software-defined-radio recording with File Lens\'s own reader: sample format, rate and centre frequency from the file name (rtl_433/rtl_sdr style, GQRX) or SigMF metadata (or given here); length, noise and signal level; every burst of on/off signal with its pulse and gap timings; a guess of the coding (PWM, PPM, PCM) with the bits of each row (rtl_433 style {bits}hex) and an rtl_433 flex decoder spec to try. When rtl_433 is installed it also runs its default device decoders on the file (sandboxed, no network). Formats: cu8, cs8, cs16, cf32, am.s16, fm.s16.',
    inputSchema: { type: 'object', properties: { path, format: str('cu8, cs8, cs16, cf32, am.s16 or fm.s16, when the name does not say.'), rate: num('Samples per second, when the name does not say.'), center_hz: num('Centre frequency in Hz (optional).'), decode: { type: 'boolean', description: 'Also run rtl_433 (default true).' } }, required: ['path'] },
    run: async (a) => E.inspectRadio(req(a, 'path'), { format: typeof a.format === 'string' && a.format ? a.format as never : undefined, rate: n(a, 'rate'), centerHz: n(a, 'center_hz'), decode: a.decode !== false && a.decode !== 'false' }),
  },
  {
    name: 'filelens_radio_decode', cli: 'radio-decode', title: 'Radio recording: decode with rtl_433',
    description: 'Runs rtl_433 on a saved radio recording (sandboxed, no network): its default decoders, chosen decoder numbers, or every decoder including the off-by-default ones; plus flex decoder specs (e.g. from filelens_inspect_radio) and its pulse analysis. Returns each decoded message with time in the file, device model, decoder number and values (ids, temperatures, codes, signal level).',
    inputSchema: { type: 'object', properties: { path, decoders: str('Decoder numbers separated by commas, or "all".'), flex: str('Flex decoder spec(s), separated by " ; ".'), analyze: { type: 'boolean', description: 'Add rtl_433\'s pulse analysis.' }, format: str('Sample format override.'), rate: num('Sample rate override.') }, required: ['path'] },
    run: async (a) => E.radioDecode(req(a, 'path'), { decoders: a.decoders === 'all' ? 'all' : typeof a.decoders === 'string' && a.decoders.trim() ? a.decoders.split(',').map((x) => Number(x.trim())) : undefined, flex: typeof a.flex === 'string' && a.flex.trim() ? a.flex.split(' ; ').map((x) => x.trim()) : undefined, analyze: a.analyze === true || a.analyze === 'true', format: typeof a.format === 'string' && a.format ? a.format as never : undefined, rate: n(a, 'rate') }),
  },
  {
    name: 'filelens_radio_decoders', cli: 'radio-decoders', title: 'rtl_433 device decoders',
    description: 'The device protocols the installed rtl_433 can decode: number, name, and whether it runs by default (the others run only when asked for). query filters by name.',
    inputSchema: { type: 'object', properties: { query: str('Part of a name, e.g. acurite, tpms, oregon.') } },
    run: async (a) => ({ report: E.radioDecoders(typeof a.query === 'string' ? a.query : ''), evidence: [] }),
  },
  {
    name: 'filelens_inspect_web_recording', cli: 'webrec', title: 'Saved web traffic: HAR, mitmproxy, Fiddler SAZ, qlog, Playwright trace',
    description: 'Reads a saved web recording with File Lens\'s own reader, without contacting any recorded address: HAR 1.2 (browsers, proxies), mitmproxy flow files, Fiddler .saz archives, qlog (QUIC/HTTP-3, JSON or JSON-SEQ) and Playwright trace ZIPs. Returns the maker, time span, hosts with server addresses, answers, methods, kinds, the API surface (grouped by method + origin + path template with ids replaced, query keys, JSON request/response bodies as outlines without values, statuses, average time), credentials sent and cookies set (values hidden), failed and slowest requests, the programs that made them (Fiddler), WebSocket counts, QUIC connections (packets, losses, version, ALPN, close reason), and for Playwright the test actions with times and errors and the console. Every request keeps where it came from in the file.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: async (a) => E.inspectWebRecording(req(a, 'path')),
  },
  {
    name: 'filelens_web_recording_requests', cli: 'webrec-requests', title: 'Saved web traffic: list requests',
    description: 'Requests in a saved web recording, filtered and paged: number, method, address (secret query values hidden unless show_secrets), status or error, type, size, time, start, server address, program. Filter: words that must all match, plus host:, status: (404 or 4xx), method:, type: (api, page, script, style, image, font, media, other), mime:.',
    inputSchema: { type: 'object', properties: { path, filter: str('Filter, e.g. "type:api status:4xx".'), offset: num('First (default 0).'), limit: num('How many (default 100, at most 2000).'), show_secrets: { type: 'boolean', description: 'Show tokens/keys in addresses (default false).' } }, required: ['path'] },
    run: async (a) => E.webRecordingRequests(req(a, 'path'), { filter: typeof a.filter === 'string' ? a.filter : undefined, offset: n(a, 'offset'), limit: n(a, 'limit'), showSecrets: a.show_secrets === true || a.show_secrets === 'true' }),
  },
  {
    name: 'filelens_web_recording_request', cli: 'webrec-request', title: 'Saved web traffic: one request in full',
    description: 'One request from a saved web recording: where it is in the file, headers (credentials and cookies hidden unless show_secrets), query, timings, request and response bodies (compression undone, JSON pretty, binary as hex), WebSocket messages and the recording tool\'s own extra fields.',
    inputSchema: { type: 'object', properties: { path, n: num('Request number (from the list).'), show_secrets: { type: 'boolean' }, max_body: num('Most characters per body (default 20000).') }, required: ['path', 'n'] },
    run: async (a) => E.webRecordingRequest(req(a, 'path'), n(a, 'n') ?? 1, { showSecrets: a.show_secrets === true || a.show_secrets === 'true', maxBody: n(a, 'max_body') }),
  },
  {
    name: 'filelens_desktop_apps', cli: 'ui-apps', title: 'Desktop programs showing windows',
    description: 'Lists the programs on this Linux desktop (X11) that show windows to the accessibility interface (AT-SPI): name, process id, number of windows. Reading only.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.desktopApps(),
  },
  {
    name: 'filelens_desktop_windows', cli: 'ui-tree', title: 'Read a running program\'s windows',
    description: 'Reads every window of a running desktop program (and its child processes) through the accessibility interface (AT-SPI): each window, menu, button, field, check box and label with its role, name, text, value, states (checked, focused, enabled, showing…), place on screen, what can be done to it, and a path (#a/b/c) to point at it. pictures_dir also saves a picture of each window. Reading only; nothing is clicked. GTK and Qt programs answer; Electron/Chromium ones only when started with --force-renderer-accessibility.',
    inputSchema: { type: 'object', properties: { pid: num('Process id (see filelens_desktop_apps).'), pictures_dir: str('Folder for window pictures (optional).'), max_nodes: num('Most parts to read (default 4000).') }, required: ['pid'] },
    run: async (a) => E.desktopWindows(Number(req(a, 'pid')), { picturesDir: typeof a.pictures_dir === 'string' && a.pictures_dir ? a.pictures_dir : undefined, maxNodes: n(a, 'max_nodes') }),
  },
  {
    name: 'filelens_desktop_walkthrough', cli: 'walkthrough', title: 'Desktop walkthrough: press, type, pictures, what changed',
    description: 'RUNS a Linux desktop program (X11) in the bubblewrap sandbox (system read-only, its own empty home and /tmp, no network unless allowed; it gets the screen and the accessibility bus only, not the desktop\'s message bus), waits for its window, then follows steps and saves the walkthrough (in ~/.config/filelens/walkthroughs). steps, one per line: "press <what>" (clicks it on screen like a person, or uses its accessibility action if hidden), "set <what> = <text>", "type <text>", "key <Return|Tab|Escape|…>", "focus <what>", "wait <what> [5s]", "pause <ms>", "picture [name]"; <what> is a name ("Greet"), "role:name" ("check box:Shout") or a path ("#0/0/0/3"); or a JSON array. Returns each step\'s result, the window tree before and after, what appeared, went away or changed (text, checked, focused…), pictures of the windows at the start, at each "picture" step and at the end, the files it created or changed, and its output. The program is stopped at the end. Only when the person asked to run it; i_understand_this_runs_the_program must be true.',
    inputSchema: { type: 'object', properties: { path, args: { type: 'array', items: { type: 'string' } }, steps: { description: 'Step lines (one per line) or a JSON array.' }, seconds: num('Time limit, 5–900 (default 60).'), allow_network: { type: 'boolean' }, name: str('A short name for the walkthrough.'), i_understand_this_runs_the_program: { type: 'boolean' } }, required: ['path'] },
    run: (a) => E.desktopWalkthrough(req(a, 'path'), { args: Array.isArray(a.args) ? a.args.map(String) : typeof a.args === 'string' ? a.args.split(/\s+/).filter(Boolean) : [], steps: a.steps, seconds: n(a, 'seconds'), allowNetwork: a.allow_network === true || a.allow_network === 'true', name: a.name as string | undefined, confirmed: a.i_understand_this_runs_the_program === true || a.i_understand_this_runs_the_program === 'true' }),
  },
  {
    name: 'filelens_walkthroughs_list', cli: 'walkthroughs', title: 'Desktop walkthroughs: list',
    description: 'Lists saved desktop walkthroughs (newest first): id, program, when, steps and how many failed, window changes, pictures, files.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => E.walkthroughs(),
  },
  {
    name: 'filelens_walkthrough_show', cli: 'walkthrough-show', title: 'Desktop walkthroughs: show one',
    description: 'Shows a saved desktop walkthrough: steps with results, window tree before and after, what changed, pictures (in its folder), files, output.',
    inputSchema: { type: 'object', properties: { walkthrough: str('Walkthrough id or folder.') }, required: ['walkthrough'] },
    run: async (a) => E.walkthroughShow(req(a, 'walkthrough')),
  },
  {
    name: 'filelens_walkthroughs_compare', cli: 'walkthrough-compare', title: 'Desktop walkthroughs: compare two',
    description: 'Compares two desktop walkthroughs: steps that went differently, how the final windows differ (parts that are only in one, changed text or states), and files. Says plainly whether they behaved the same.',
    inputSchema: { type: 'object', properties: { a: str('First walkthrough id.'), b: str('Second walkthrough id.') }, required: ['a', 'b'] },
    run: async (a) => E.walkthroughsCompare(req(a, 'a'), req(a, 'b')),
  },
  {
    name: 'filelens_inspect_crash', cli: 'crash', title: 'Crash dump: why and where it crashed',
    description: 'Reads a Linux ELF core dump (x86-64, ARM64; x86/ARM registers): the signal with its reason code and faulting address (or who sent it), the process (name, command line, ids), every thread\'s registers and call chain, the program and libraries with build ids, the saved memory segments, mapped files and start-up values (auxv). Call chains come from File Lens\'s own DWARF call-frame unwinder (.eh_frame via .eh_frame_hdr, with DWARF expressions), reading code from the dump or from the files on disk, else the frame-pointer chain; function names from symbol tables and separate debug files found by build id (/usr/lib/debug, debuginfod cache). Nothing is run, no debugger is needed.',
    inputSchema: { type: 'object', properties: { path, threadLimit: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.crashDump(req(a, 'path'), typeof a.threadLimit === 'number' ? a.threadLimit : 64),
  },
  {
    name: 'filelens_firmware_extract', cli: 'fwextract', title: 'Take the parts out of a firmware image',
    description: 'Writes every region of a firmware image, flash dump or disk image into a NEW folder (it must not exist yet; default "<file> (parts)" next to it), with a MAP.txt of what came from where. Packed parts (gzip, xz, LZMA, Zstandard, bzip2, LZ4) are unpacked and scanned again, up to 3 levels deep (e.g. router image → LZMA kernel → device tree and initramfs). FIT images give one named file per image; uImage payloads are written without their header; SquashFS is opened with unsquashfs (if installed); cpio archives and FAT partitions with File Lens\'s own readers; stretches nothing recognises are saved as "unknown" files (one-byte padding is only noted). Never writes outside the folder; links and device files are listed, not created; nothing from the image is run.',
    inputSchema: { type: 'object', properties: { path, out_dir: str('New folder to write into (must not exist).') }, required: ['path'] },
    run: async (a) => { const r = await E.extractFirmware(req(a, 'path'), typeof a.out_dir === 'string' && a.out_dir ? a.out_dir : undefined); return { report: r, evidence: [] }; },
  },
  {
    name: 'filelens_inspect_devicetree', cli: 'dtb', title: 'Device tree (.dtb / .dtbo)',
    description: 'Read a flattened device tree (FDT v1–17) or overlay without external tools: header, memory reservations, board model and compatible, CPUs, memory, boot arguments and console, every device with compatible and status, aliases, overlay fragments with their targets (resolved through __fixups__) and RPi-style parameters (__overrides__), plus the full source (.dts) with phandle references written as &label (split using each provider\'s #…-cells). query keeps only source lines containing it.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, maxLines: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectDeviceTree(req(a, 'path'), typeof a.query === 'string' ? a.query : '', typeof a.maxLines === 'number' ? a.maxLines : 4000),
  },
  {
    name: 'filelens_inspect_kernel', cli: 'kernel', title: 'Linux kernel image or build config',
    description: 'Read a Linux kernel image without booting it: x86 bzImage (boot protocol, flags, EFI stub, payload), ARM64 Image (text offset, size, page size), ARM zImage, vmlinux ELF, or a gzip/xz/zstd/lz4/lzma/bzip2-compressed kernel. Unpacks it to read the version banner (version, build number, date, who built it on which machine, compiler and linker) and the embedded build config (CONFIG_IKCONFIG). Also reads build configs on their own: /boot/config-*, .config, /proc/config.gz, configs.ko. Configs get counts (built in / modules / off) and a security summary (KASLR, stack protector, module signing, lockdown, LSMs, CFI/IBT/BTI/PAC, /dev/mem). query filters config options.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectKernelImage(req(a, 'path'), typeof a.query === 'string' ? a.query : '', (n(a, 'limit') ?? 500)),
  },
  {
    name: 'filelens_inspect_kernel_module', cli: 'kmod', title: 'Linux kernel module',
    description: 'Read a Linux kernel module (.ko, or compressed .ko.zst / .ko.gz / .ko.xz) without loading it: module name, description, licence, authors, vermagic (kernel it was built for), dependencies, imported namespaces, parameters with types and descriptions, device ids it binds to (aliases, decoded: PCI/USB vendor and device, device-tree compatible, ACPI ids), firmware files it loads, exported symbols (GPL or not, CRC, namespace), imported kernel symbols with CRCs, init/exit functions, and the appended signature (signer, key id, hash, signature). query filters exports, imports and aliases.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectKernelModule(req(a, 'path'), typeof a.query === 'string' ? a.query : '', (n(a, 'limit') ?? 500)),
  },
  {
    name: 'filelens_inspect_elf_notes', cli: 'elfnotes', title: 'ELF notes and unwind ranges',
    description: 'For a Linux/Android ELF program, library, object or core dump: every note (GNU build id, ABI tag, program properties such as IBT/SHSTK/BTI/PAC and x86 ISA level, FDO package metadata naming the distribution package, dlopen metadata, SystemTap probes, Go build id, Android API level, core-dump process name, command line and mapped files) and the unwind table: every function range in .eh_frame with its name, exception table (LSDA) and personality, checked against .eh_frame_hdr, plus which named functions lack unwind info. query filters functions by name or hex address.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectElfInternals(req(a, 'path'), typeof a.query === 'string' ? a.query : '', (n(a, 'limit') ?? 500)),
  },
  {
    name: 'filelens_inspect_model', cli: 'model', title: 'Inspect an AI model file (GGUF / safetensors)',
    description: 'For a GGUF (llama.cpp, Ollama, LM Studio), safetensors file, or model.safetensors.index.json (its shards beside it are read too): every metadata key, the architecture and its settings (context length, embedding size, layers, heads, experts), weight type, parameter count, tokenizer (vocabulary size, special tokens, chat template), and every tensor with shape, type, byte offset and size; checks that tensor byte ranges match shapes and types, do not overlap and fill the file. query filters tensors by name or type. Reads the header only: weights are not loaded and the model is not run.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectModel(req(a, 'path'), typeof a.query === 'string' ? a.query : '', (n(a, 'limit') ?? 500)),
  },
  {
    name: 'filelens_inspect_gpu', cli: 'gpu', title: 'Inspect GPU code (CUDA / HIP)',
    description: 'GPU code in a Linux or Windows program/library (.nv_fatbin, __nv_relfatbin, .hip_fatbin sections), or a standalone .cubin, .fatbin, .ptx, AMDGPU code object (.hsaco/.co) or Clang offload bundle. Reads NVIDIA fat binaries (LZ4 and zstd entries), CUBIN, PTX, HIP offload bundles and compressed bundles (CCOB). Returns every kernel with its C++ name (demangled), parameters (offset, size, PTX type or AMD kind/type) and, per GPU target (sm_xx / gfxNNNN), registers (or SGPR/VGPR/AGPR), shared memory, stack or private memory, code size and thread limit; the code objects with where they are, compression and CUDA/PTX/code-object versions. query filters kernels; ptx (an object number) returns that PTX text. GPU machine code is not disassembled and nothing is run.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, limit: { type: 'number' }, ptx: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectGpuCode(req(a, 'path'), typeof a.query === 'string' ? a.query : '', (n(a, 'limit') ?? 300), n(a, 'ptx')),
  },
  {
    name: 'filelens_inspect_v8_cache', cli: 'jsc', title: 'Inspect a V8 code cache (.jsc / Code Cache entry)',
    description: 'For a bytenode .jsc file, Node vm.Script cached data or a Chromium/Electron "Code Cache" entry: the script URL (cache entries), the header (magic and external-reference count, version hash, source length, function-body and module flags, flags hash, read-only snapshot checksum, payload length), which V8 version made it and which Node/Electron/Chrome releases use that V8, and every string stored in the payload read by its exact length (names, URLs, paths, text; query filters) with a secrets scan. Nothing is run; the payload is V8 bytecode, not source.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectV8CodeCache(req(a, 'path'), typeof a.query === 'string' ? a.query : '', (n(a, 'limit') ?? 500)),
  },
  {
    name: 'filelens_inspect_bpf', cli: 'bpf', title: 'Inspect a Solana program (sBPF) or Linux eBPF object',
    description: 'For an ELF with machine BPF (247) or SBF (263): the sBPF version from e_flags (v0–v4) or Linux kernel eBPF, sections and relocations, every syscall (Solana) or kernel helper it calls and how often, functions found from the entry point, symbols, call targets and function pointers (works on stripped programs), the "Instruction: …" names it handles, its log and error messages, Rust panic locations (source file:line:column), security.txt, Rust crates, framework (Anchor or native). listing=true adds the instruction listing with resolved jump and call targets (from/count pick a range). Nothing is run.',
    inputSchema: { type: 'object', properties: { path, listing: { type: 'boolean' }, from: { type: 'number' }, count: { type: 'number' } }, required: ['path'] },
    run: async (a) => E.inspectBpfProgram(req(a, 'path'), a.listing === true, (n(a, 'from') ?? 0), (n(a, 'count') ?? 2000)),
  },
  {
    name: 'filelens_inspect_evm', cli: 'evm', title: 'Inspect Ethereum contract bytecode (EVM)',
    description: 'For a file holding EVM bytecode (raw bytes or hex text, deploy or runtime code): whether it is deploy or runtime code (and where the runtime sits), the compiler and IPFS/Swarm hash from the metadata, every public function selector with where the dispatcher sends it and whether it refuses payments, names for common functions and events (ERC-20/721/1155, Ownable, AccessControl, proxies, Uniswap), functions it calls on other contracts, notable instructions (DELEGATECALL, SELFDESTRUCT, CREATE2…), and with listing=true the full instruction listing. Nothing is run and no network is used.',
    inputSchema: { type: 'object', properties: { path, listing: { type: 'boolean' } }, required: ['path'] },
    run: async (a) => E.inspectEvmContract(req(a, 'path'), a.listing === true),
  },
  {
    name: 'filelens_inspect_beam', cli: 'beam', title: 'Inspect an Erlang/Elixir module (.beam) or a folder of them',
    description: 'For a .beam file: module name and language (Erlang or Elixir), exported and local functions, every call into other modules, lambdas, literal count, attributes (behaviours, vsn), compile information (compiler version, options, source path), whether debug info is kept (so the source can be rebuilt), module and function docs (EEP 48) and every chunk with its size. For a folder (ebin, release): one line per module. query filters module names in a folder. Nothing is run.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' } }, required: ['path'] },
    run: async (a) => E.inspectBeamModules(req(a, 'path'), (a.query as string) ?? ''),
  },
  {
    name: 'filelens_inspect_flutter', cli: 'flutter', title: 'Inspect a Flutter app (Dart version, snapshot, libraries)',
    description: 'For an APK built with Flutter, or a libapp.so on its own: per ABI the libapp.so and libflutter.so with size and SHA-256, the Dart version and build date from the engine, the engine build id and compiler, the Dart AOT snapshot symbols, version hash and build features (CPU, compressed pointers, null safety), and every Dart library name the app was built from, grouped into the app\'s own package, Flutter, Dart and other packages. query filters the library list. Nothing is run.',
    inputSchema: { type: 'object', properties: { path, query: { type: 'string' } }, required: ['path'] },
    run: async (a) => E.inspectFlutterApp(req(a, 'path'), (a.query as string) ?? ''),
  },
  {
    name: 'filelens_inspect_pyc', cli: 'pyc', title: 'Inspect a Python compiled file (.pyc)',
    description: 'For a CPython .pyc (2.7 and 3.0 to 3.14): the Python version from its magic number, how it ties to its source (modification time and size, or a source hash and whether Python checks it), the source file name, every import (from the bytecode), and every class and function with its line. tree=true adds the nested code objects (arguments, local and global names, constants, docstrings, bytecode size). Nothing is run.',
    inputSchema: { type: 'object', properties: { path, tree: { type: 'boolean' } }, required: ['path'] },
    run: async (a) => E.inspectPycFile(req(a, 'path'), a.tree === true),
  },
  {
    name: 'filelens_inspect_rust', cli: 'rust', title: 'Inspect a Rust program (compiler, crates, own code)',
    description: 'For a Windows or Linux program written in Rust: the compiler version and commit, the crates it was built with and their versions (cargo-auditable list when embedded, and build paths left in the file), the program\'s own source files and workspace crates, and mangled symbol counts. Nothing is run.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.inspectRustProgram(req(a, 'path')),
  },
  {
    name: 'filelens_inspect_apk', cli: 'apk', title: 'Inspect an Android APK',
    description: 'Android APK inspection: package and versions, permissions by risk tier, components and which are exported, code size, native libraries, embedded secrets, and security findings backed by exact call sites.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.inspectApk(req(a, 'path')),
  },
  {
    name: 'filelens_inspect_electron_app', cli: 'electron', title: 'Inspect an Electron desktop app',
    description: 'Inspects an installed Electron app folder (or its app.asar): package.json, Electron and Chromium versions, fuses (security switches in the Electron binary), risky window settings (nodeIntegration, contextIsolation, sandbox, webSecurity), remote pages, IPC channels, secrets and source maps in the app\'s own code.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Absolute path of the app folder or of app.asar.' } }, required: ['path'] },
    run: (a) => E.inspectElectron(req(a, 'path')),
  },
  {
    name: 'filelens_dotnet_types', cli: 'dotnet-types', title: 'List .NET types or referenced members',
    description: 'Lists the types in a .NET assembly (kind, visibility, method and field counts, base type), searchable by name; or, with references: true, the framework and library members its code calls (e.g. System.Diagnostics.Process::Start).',
    inputSchema: { type: 'object', properties: { path, query: str('Part of a type or member name.'), references: { type: 'boolean', description: 'List referenced members instead of types.' }, offset: num('Start position.'), limit: num('How many (default 200).') }, required: ['path'] },
    run: (a) => E.dotnetTypes(req(a, 'path'), { query: s(a, 'query'), references: a.references === true || a.references === 'true', offset: n(a, 'offset'), limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_dotnet_source', cli: 'dotnet-source', title: 'C# source of a .NET type (ILSpy)',
    description: 'Decompiles one type of a .NET assembly to C# with ILSpy (about 10 seconds the first time; saved afterwards). Nested types come with their outer type.',
    inputSchema: { type: 'object', properties: { path, type: str('Full type name (Namespace.Type) or just the type name.') }, required: ['path', 'type'] },
    run: (a) => E.dotnetSource(req(a, 'path'), req(a, 'type')),
  },
  {
    name: 'filelens_inspect_java', cli: 'java', title: 'Inspect a JAR or Java class',
    description: 'Reads a Java archive or class file: manifest (main class, version), every class with its superclass and method count, packages, Java versions, and findings (system commands, run-time class loading, deserialization, JNDI lookups, native libraries, reflection, network, crypto, obfuscation) naming the calling classes. Search classes with query.',
    inputSchema: { type: 'object', properties: { path, query: str('Part of a class name.'), limit: num('How many classes to list (default 300).') }, required: ['path'] },
    run: (a) => E.inspectJava(req(a, 'path'), { query: s(a, 'query'), limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_java_source', cli: 'java-source', title: 'Java source of a class',
    description: 'Decompiles one class (with its inner classes) to Java: from an Android app (.apk, .aab, .xapk, .apkm, .apks) or DEX file with jadx, from a JAR or class file with Vineflower. A big app takes about 20 seconds. Saved after the first time.',
    inputSchema: { type: 'object', properties: { path, class: str('Full class name, e.g. com.example.Main.') }, required: ['path', 'class'] },
    run: (a) => E.javaSource(req(a, 'path'), req(a, 'class')),
  },
  {
    name: 'filelens_compare', cli: 'compare', title: 'Compare two versions',
    description: 'Compares two files or folders of the same kind (APKs, Windows or Linux programs, .NET assemblies, JARs, Electron apps): changed facts (version, signer, SDK…) and, for each part (permissions, imports, exports, classes, IPC channels, findings…), what was added and removed. Old version first.',
    inputSchema: { type: 'object', properties: { old: str('Path of the older version.'), new: str('Path of the newer version.') }, required: ['old', 'new'] },
    run: (a) => compare(req(a, 'old'), req(a, 'new')),
  },
  {
    name: 'filelens_functions_compare', cli: 'fn-compare', title: 'Compare two builds function by function',
    description: 'Compares two builds of a native program (Windows .exe/.dll, Linux, Android .so, game executables…) function by function. Pairs each old function with a new one by name, then by identical code (renamed or moved), then by similar code; reports which are the same, changed, removed or added, and for each changed one the instructions and calls that differ (addresses masked, so code that only moved counts as the same). Old build first. Works on stripped programs too (pairs by code).',
    inputSchema: { type: 'object', properties: { old: str('Path of the older build.'), new: str('Path of the newer build.'), status: str('Show only: changed, added, removed, same.'), offset: num('Skip this many rows.'), limit: num('Rows to show (default 60, max 500).') }, required: ['old', 'new'] },
    run: (a) => E.compareFunctions(req(a, 'old'), req(a, 'new'), { status: s(a, 'status'), offset: n(a, 'offset'), limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_run_in_sandbox', cli: 'run', title: 'Run a Linux program in a sandbox and watch it',
    description: 'RUNS the program (Linux ELF only) inside a bubblewrap sandbox under strace: system read-only, home folders and drives hidden, no network unless allowed, stopped after a time limit. Reports programs started, files written/deleted/read, files it looked for, and network attempts. Only call this when the person explicitly asked to run the program, and set i_understand_this_runs_the_program to true.',
    inputSchema: { type: 'object', properties: { path, args: { type: 'array', items: { type: 'string' }, description: 'Command-line arguments.' }, seconds: num('Time limit, 1–120 (default 15).'), allow_network: { type: 'boolean', description: 'Let it use the network (default false).' }, i_understand_this_runs_the_program: { type: 'boolean', description: 'Must be true.' } }, required: ['path', 'i_understand_this_runs_the_program'] },
    run: (a) => E.runInSandbox(req(a, 'path'), { args: Array.isArray(a.args) ? a.args.map(String) : typeof a.args === 'string' ? a.args.split(/\s+/).filter(Boolean) : [], seconds: n(a, 'seconds'), allowNetwork: a.allow_network === true || a.allow_network === 'true', confirmed: a.i_understand_this_runs_the_program === true || a.i_understand_this_runs_the_program === 'true' }),
  },
  {
    name: 'filelens_android_devices', cli: 'phones', title: 'Connected Android phones',
    description: 'Lists Android phones connected over ADB with model, Android version, security patch level, CPU types, root state and storage.',
    inputSchema: { type: 'object', properties: {} },
    run: () => E.androidDevices(),
  },
  {
    name: 'filelens_android_apps', cli: 'phone-apps', title: 'Apps installed on a connected Android phone',
    description: 'Lists installed apps (user apps by default, or system apps) with their user id and installer; with app, returns that app\'s install record: version, SDK levels, install dates, APK parts, debuggable/backup flags and granted and denied permissions.',
    inputSchema: { type: 'object', properties: { serial: str('Phone serial (only needed when several are connected).'), system: { type: 'boolean', description: 'List system apps instead.' }, query: str('Filter by package name.'), app: str('Package name for one app\'s record.') } },
    run: (a) => E.androidApps({ serial: a.serial as string | undefined, system: a.system === true || a.system === 'true', query: a.query as string | undefined, app: a.app as string | undefined }),
  },
  {
    name: 'filelens_android_pull_app', cli: 'phone-pull', title: 'Copy an app from the phone and inspect it',
    description: 'Copies an installed app\'s APK files (base and splits) from the phone to Documents/File Lens/Device apps and runs the full APK inspection on the base APK.',
    inputSchema: { type: 'object', properties: { app: str('Package name.'), serial: str('Phone serial (optional).') }, required: ['app'] },
    run: (a) => E.androidPullApp(req(a, 'app'), { serial: a.serial as string | undefined }),
  },
  {
    name: 'filelens_android_run_and_watch', cli: 'phone-run', title: 'Run an app on the phone and watch it',
    description: 'STARTS the app on the connected phone and records, for the given time: windows shown (screenshot and interface text each), network connections it opens (from the kernel socket tables by the app\'s user id, with reverse host names), its processes, log warnings, crashes and files changed on shared storage. Optional random taps inside the app. Only call when the person asked for the app to be run; set i_understand_this_starts_the_app to true.',
    inputSchema: { type: 'object', properties: { app: str('Package name.'), serial: str('Phone serial (optional).'), seconds: num('How long to watch, 5–300 (default 30).'), random_taps: num('Random taps and swipes inside the app (default 0).'), trace: { type: 'boolean', description: 'Also trace the app with Frida (the traceable copy must be installed): network requests with URLs, DNS, connections, files, commands, code loading, crypto with keys, device data, WebView and messages to other apps, each with where in the app\'s code it came from.' }, i_understand_this_starts_the_app: { type: 'boolean', description: 'Must be true.' } }, required: ['app', 'i_understand_this_starts_the_app'] },
    run: (a) => E.androidRunAndWatch(req(a, 'app'), { serial: a.serial as string | undefined, seconds: n(a, 'seconds'), explore: n(a, 'random_taps'), trace: a.trace === true || a.trace === 'true', confirmed: a.i_understand_this_starts_the_app === true || a.i_understand_this_starts_the_app === 'true' }),
  },
  {
    name: 'filelens_android_make_traceable', cli: 'phone-traceable', title: 'Make a traceable copy of an Android app (Frida gadget)',
    description: 'Makes a copy of an app with the Frida gadget added and loaded at startup, re-signed with a File Lens key, so it can be traced on a phone that is not rooted. target is a package name on the connected phone (its APK files are copied first) or an APK file or folder of APK files. Nothing on the phone changes; install it with filelens_android_install.',
    inputSchema: { type: 'object', properties: { target: str('Package name, APK file, or folder of APK files.'), serial: str('Phone serial (optional).') }, required: ['target'] },
    run: (a) => E.androidMakeTraceable(req(a, 'target'), { serial: a.serial as string | undefined }),
  },
  {
    name: 'filelens_android_install', cli: 'phone-install', title: 'Install APK files on the phone',
    description: 'INSTALLS APK files (base first, then splits) on the connected phone. If the app is installed with a different signature (original versus traceable copy), it is only replaced when replace is true, which removes the installed app and DELETES ITS DATA on the phone. Only call when the person asked; set i_understand_this_changes_the_phone to true.',
    inputSchema: { type: 'object', properties: { files: { type: 'array', items: { type: 'string' }, description: 'APK files.' }, serial: str('Phone serial (optional).'), replace: { type: 'boolean', description: 'Remove an app installed with a different signature first (deletes its data).' }, i_understand_this_changes_the_phone: { type: 'boolean', description: 'Must be true.' } }, required: ['files', 'i_understand_this_changes_the_phone'] },
    run: (a) => E.androidInstall(Array.isArray(a.files) ? a.files.map(String) : String(a.files ?? '').split(/\s+/).filter(Boolean), { serial: a.serial as string | undefined, replace: a.replace === true || a.replace === 'true', confirmed: a.i_understand_this_changes_the_phone === true || a.i_understand_this_changes_the_phone === 'true' }),
  },
  {
    name: 'filelens_inspect_office', cli: 'office', title: 'Inspect an Office document for macros and other active content',
    description: 'Reads Word, Excel and PowerPoint files (old .doc/.xls/.ppt and new .docx/.xlsm/… formats), OpenDocument, RTF and 2003 XML: VBA macros with their full source and flagged lines (auto-run entry points, shell, downloads, file writes, Windows API, obfuscation, addresses), Excel 4 macro sheets with decoded formulas and Auto_Open, DDE fields and links, remote templates and linked OLE objects, embedded objects (package files with original names, shortcuts, Equation Editor), ActiveX controls and encryption. Pass module to get only that module\'s code.',
    inputSchema: { type: 'object', properties: { path, module: str('Only this VBA module (name or file name, e.g. Module1 or ThisDocument.cls).') }, required: ['path'] },
    run: (a) => E.inspectOfficeDocument(req(a, 'path'), { module: a.module as string | undefined }),
  },
  {
    name: 'filelens_inspect_shortcut', cli: 'lnk', title: 'Inspect a Windows shortcut (.lnk)',
    description: 'Reads a .lnk file: the program it runs and its arguments, working folder, icon, window state, hotkey, volume and network share of the target, target timestamps, the computer it was made on and the network card address from its tracker data, and data appended after the shortcut; flags hidden or encoded commands, downloads, padded arguments and document icons on programs.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.inspectShortcut(req(a, 'path')),
  },
  {
    name: 'filelens_inspect_pdf', cli: 'pdf', title: 'Inspect a PDF for risky content',
    description: 'Reads a PDF including compressed streams and object streams: JavaScript (with its code), actions run on open, launch actions, embedded files (programs flagged), form submissions, links, XFA, rich media, encryption and hidden (#xx-escaped) keywords.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.inspectPdf(req(a, 'path')),
  },
  {
    name: 'filelens_inspect_wasm', cli: 'wasm', title: 'Inspect a WebAssembly module',
    description: 'Reads a .wasm module: imports (what the host must provide, e.g. WASI calls), exports, function count, memory, start function, producers (language and compiler), debug names, source map, addresses and secrets in its data, and miner signs.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.inspectWasm(req(a, 'path')),
  },
  {
    name: 'filelens_check_website', cli: 'website', title: 'First look at a website',
    description: 'Fetches a website address (following redirects) and reports server, security headers and technology hints. The full browser capture (scripts, cookies, trackers, screenshots) is in the desktop app.',
    inputSchema: { type: 'object', properties: { url: str('Website address, e.g. example.com or https://example.com/page.') }, required: ['url'] },
    run: (a) => E.checkWebsite(req(a, 'url')),
  },
  {
    name: 'filelens_code_overview', cli: 'code', title: 'Analyse a program\'s code',
    description: 'Runs rizin on a Windows or Linux program to find its functions, imports and strings (seconds for most programs, minutes for very large ones). Later code tools on the same file reuse this analysis.',
    inputSchema: { type: 'object', properties: { path }, required: ['path'] },
    run: (a) => E.codeOverview(req(a, 'path')),
  },
  {
    name: 'filelens_functions', cli: 'functions', title: 'List or search functions',
    description: 'Lists the program\'s functions with address, size, basic blocks and caller/callee counts. Search by part of a name; sort by address, size, callers or name; page with offset and limit.',
    inputSchema: { type: 'object', properties: { path, query: str('Part of a function name to match.'), sort: { type: 'string', enum: ['address', 'size', 'callers', 'name'] }, offset: num('Start position (default 0).'), limit: num('How many to return (default 200, at most 1000).') }, required: ['path'] },
    run: (a) => E.listFunctions(req(a, 'path'), { query: s(a, 'query'), sort: s(a, 'sort') as 'address', offset: n(a, 'offset'), limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_imports', cli: 'imports', title: 'List imported functions',
    description: 'Lists imported functions with the address that code uses to reach them (PLT stub on Linux, import table slot on Windows) and their library.',
    inputSchema: { type: 'object', properties: { path, query: str('Part of an import or library name.') }, required: ['path'] },
    run: (a) => E.listImports(req(a, 'path'), { query: s(a, 'query') }),
  },
  {
    name: 'filelens_strings', cli: 'strings', title: 'Search strings in the program',
    description: 'Searches the text strings found in the program\'s data sections, with their addresses. Use filelens_who_uses with is_string to find the code that uses one.',
    inputSchema: { type: 'object', properties: { path, query: str('Text to search for (case-insensitive).'), offset: num('Start position.'), limit: num('How many (default 200).') }, required: ['path'] },
    run: (a) => E.findStrings(req(a, 'path'), { query: s(a, 'query'), offset: n(a, 'offset'), limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_disassemble', cli: 'disasm', title: 'Disassemble a function',
    description: 'Shows the machine instructions of one function, with the places that call it and the functions it calls. Give an address (0x…) or a function name.',
    inputSchema: { type: 'object', properties: { path, function: str('Function address (0x…) or name, e.g. main.'), max_instructions: num('Cap on instructions returned (default 3000).') }, required: ['path', 'function'] },
    run: (a) => E.disassemble(req(a, 'path'), req(a, 'function'), { maxInstructions: n(a, 'max_instructions') }),
  },
  {
    name: 'filelens_flow_map', cli: 'flow-map', title: 'Control-flow map of a function',
    description: 'The blocks of one function (straight runs of instructions) and where each can go next: branches, loops, exits and complexity. Works with no outside program (File Lens\'s built-in engine), or with rizin when installed. Give an address (0x…) or a function name.',
    inputSchema: { type: 'object', properties: { path, function: str('Function address (0x…) or name, e.g. main.') }, required: ['path', 'function'] },
    run: (a) => E.flowMap(req(a, 'path'), req(a, 'function')),
  },
  {
    name: 'filelens_who_uses', cli: 'uses', title: 'Find where something is used',
    description: 'Finds every place in the code that refers to a function, an import, an address or a string, with the function each use is in and the instruction.',
    inputSchema: { type: 'object', properties: { path, what: str('Function or import name, an address (0x…), or text of a string.'), is_string: { type: 'boolean', description: 'Treat "what" as text of a string in the program.' } }, required: ['path', 'what'] },
    run: (a) => E.whoUses(req(a, 'path'), req(a, 'what'), { isString: a.is_string === true || a.is_string === 'true' }),
  },
  {
    name: 'filelens_notebook', cli: 'notebook', title: 'The investigation notebook',
    description: 'What we are trying to find out about a target and where it stands: brief, findings, open questions (with what would settle each), ideas being tested, the plan, the handoff note. The same notebook as the desktop app. With no target, every notebook. full: everything; journal: the last N changes. A website whose page has changed gets a new notebook: `earlier` then lists those of the same address, and go_on_from takes one over.',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), full: { type: 'boolean' }, journal: num('Show the last N changes.'), go_on_from: str('Key of an earlier notebook of the same website address, to go on with it here (only into an empty notebook; the earlier one is kept).') } },
    run: (a) => E.notebookShow(a.target ? String(a.target) : undefined, { full: a.full === true || a.full === 'true', journal: n(a, 'journal'), goOnFrom: a.go_on_from as string | undefined }),
  },
  {
    name: 'filelens_notebook_brief', cli: 'nb-brief', title: 'Write the brief',
    description: 'What we are trying to find out (replaces the brief).',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), text: str('The brief.') }, required: ['target', 'text'] },
    run: (a) => E.notebookBrief(req(a, 'target'), req(a, 'text')),
  },
  {
    name: 'filelens_finding_record', cli: 'nb-finding', title: 'Record a finding',
    description: 'A finding, linked to the evidence ids that show it (from any File Lens result). remove: a finding id to take out.',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), text: str('The finding.'), evidence_ids: { type: 'array', items: { type: 'string' } }, remove: str('Finding id to remove.') }, required: ['target'] },
    run: (a) => E.notebookFinding(req(a, 'target'), String(a.text ?? ''), (a.evidence_ids as string[] | undefined) ?? [], a.remove as string | undefined),
  },
  {
    name: 'filelens_question', cli: 'nb-question', title: 'Open question',
    description: 'Add an open question with what would settle it, or (with id) change it: answer it with evidence ids, drop it or open it again. An answer that is there already stays beside yours, unless you say replace.',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), id: str('Question id, to change one.'), text: str('The question.'), settle: str('What would settle it.'), answer: str('The answer.'), evidence_ids: { type: 'array', items: { type: 'string' } }, status: { type: 'string', enum: ['open', 'answered', 'dropped'] }, replace: { type: 'boolean', description: 'Take away the answer that is there (it stays in the journal).' } }, required: ['target'] },
    run: (a) => E.notebookQuestion(req(a, 'target'), { id: a.id as string | undefined, text: a.text as string | undefined, settle: a.settle as string | undefined, answer: a.answer as string | undefined, evidenceIds: a.evidence_ids as string[] | undefined, status: a.status as string | undefined, replace: a.replace === true || a.replace === 'true' }),
  },
  {
    name: 'filelens_idea', cli: 'nb-idea', title: 'Idea being tested',
    description: 'Record a claim being tested and the prediction that would confirm or refute it, or (with id) update it: evidence ids for or against, a note, or settle it. Confirmed needs evidence for it; refuted needs evidence against. A note that is there already stays beside yours, unless you say replace.',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), id: str('Idea id, to update one.'), claim: str('The claim.'), prediction: str('What would confirm or refute it.'), status: { type: 'string', enum: ['testing', 'confirmed', 'refuted', 'dropped'] }, support: { type: 'array', items: { type: 'string' }, description: 'Evidence ids for it.' }, against: { type: 'array', items: { type: 'string' }, description: 'Evidence ids against it.' }, note: str('A note.'), replace: { type: 'boolean', description: 'Put your note in place of the one that is there, or drop or reopen a settled idea.' } }, required: ['target'] },
    run: (a) => E.notebookIdea(req(a, 'target'), { id: a.id as string | undefined, claim: a.claim as string | undefined, prediction: a.prediction as string | undefined, status: a.status as string | undefined, support: a.support as string[] | undefined, against: a.against as string[] | undefined, note: a.note as string | undefined, replace: a.replace === true || a.replace === 'true' }),
  },
  {
    name: 'filelens_plan_update', cli: 'nb-plan', title: 'Update the plan',
    description: 'The plan: replace it (steps), add steps, tick (done) or untick (undone) steps by id or text, or remove them.',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), steps: { type: 'array', items: { type: 'string' } }, add: { type: 'array', items: { type: 'string' } }, done: { type: 'array', items: { type: 'string' } }, undone: { type: 'array', items: { type: 'string' } }, remove: { type: 'array', items: { type: 'string' } } }, required: ['target'] },
    run: (a) => E.notebookPlan(req(a, 'target'), { steps: a.steps as string[] | undefined, add: a.add as string[] | undefined, done: a.done as string[] | undefined, undone: a.undone as string[] | undefined, remove: a.remove as string[] | undefined }),
  },
  {
    name: 'filelens_handoff_write', cli: 'nb-handoff', title: 'Write the handoff note',
    description: 'Rewrite the handoff: where we are, what is next, traps to avoid. Write it at the end of a session so the next one (or another agent, or the desktop app) picks up from there.',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), text: str('The handoff.') }, required: ['target', 'text'] },
    run: (a) => E.notebookHandoff(req(a, 'target'), req(a, 'text')),
  },
  {
    name: 'filelens_notebook_reset', cli: 'nb-reset', title: 'Start the notebook over',
    description: 'Start a target\'s notebook over. The old one is kept in a file beside it.',
    inputSchema: { type: 'object', properties: { target: str('The file, folder or capture the notebook is about (full path).'), confirmed: { type: 'boolean', description: 'Must be true.' } }, required: ['target', 'confirmed'] },
    run: (a) => { if (a.confirmed !== true && a.confirmed !== 'true') throw new Error('Starting over needs confirmed: true.'); return E.notebookReset(req(a, 'target')); },
  },
  {
    name: 'filelens_setup_check', cli: 'setup', title: 'Which helper programs are installed',
    description: 'Every helper program File Lens uses (rizin, Ghidra, Wine, tshark, jadx, ILSpy, Frida, …): found or not, where, its version, what in File Lens needs it, and how to install it.',
    inputSchema: { type: 'object', properties: { versions: { type: 'boolean', description: 'Ask each for its version (default true).' } } },
    run: async (a) => ({ report: setupDoctor({ versions: a.versions === undefined ? true : a.versions === true || a.versions === 'true' }), evidence: [] }),
  },
  {
    name: 'filelens_setup_plan', cli: 'setup-plan', title: 'How to install missing helpers',
    description: 'The commands that would install the missing helpers (or the chosen ones by id). Nothing is run.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Helper ids from filelens_setup_check (default: everything missing).' } } },
    run: async (a) => ({ report: setupPlan(a.ids as string[] | undefined), evidence: [] }),
  },
  {
    name: 'filelens_setup_apply', cli: 'setup-apply', title: 'Install missing helpers',
    description: 'Install missing helpers with apt (Debian, Ubuntu, Mint). Changes this computer: needs confirmed: true, and sudo that does not ask for a password; otherwise it says the command to run yourself.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, confirmed: { type: 'boolean', description: 'Must be true.' } }, required: ['confirmed'] },
    run: async (a) => ({ report: setupApply(a.ids as string[] | undefined, a.confirmed === true || a.confirmed === 'true'), evidence: [] }),
  },
  {
    name: 'filelens_connect_plan', cli: 'connect-plan', title: 'Connect File Lens to agent apps: plan',
    description: 'What registering File Lens\'s tool server in coding-agent apps (Claude Code, Codex, Cursor, Claude Desktop) would change in each settings file. Nothing is written. remove: true plans taking it out.',
    inputSchema: { type: 'object', properties: { apps: { type: 'array', items: { type: 'string' }, description: 'claude-code, codex, cursor, claude-desktop (default: those installed).' }, remove: { type: 'boolean' } } },
    run: async (a) => ({ report: connectPlan(a.apps as string[] | undefined, a.remove === true || a.remove === 'true'), evidence: [] }),
  },
  {
    name: 'filelens_connect_apply', cli: 'connect-apply', title: 'Connect File Lens to agent apps',
    description: 'Register File Lens\'s tool server in the apps\' settings files (each backed up first). Changes other apps\' files: needs confirmed: true.',
    inputSchema: { type: 'object', properties: { apps: { type: 'array', items: { type: 'string' } }, confirmed: { type: 'boolean' } }, required: ['confirmed'] },
    run: async (a) => ({ report: connectApply(a.apps as string[] | undefined, a.confirmed === true || a.confirmed === 'true'), evidence: [] }),
  },
  {
    name: 'filelens_connect_remove', cli: 'connect-remove', title: 'Disconnect File Lens from agent apps',
    description: 'Take File Lens\'s entry out of the apps\' settings files (each backed up first). Needs confirmed: true.',
    inputSchema: { type: 'object', properties: { apps: { type: 'array', items: { type: 'string' } }, confirmed: { type: 'boolean' } }, required: ['confirmed'] },
    run: async (a) => ({ report: connectRemove(a.apps as string[] | undefined, a.confirmed === true || a.confirmed === 'true'), evidence: [] }),
  },
  {
    name: 'filelens_connect_check', cli: 'connect-check', title: 'Is File Lens connected',
    description: 'For each agent app: installed, connected, pointing at this File Lens; and whether the File Lens tool server starts and answers.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => ({ report: await connectCheck(), evidence: [] }),
  },
  {
    name: 'filelens_open', cli: 'open', title: 'Open a target',
    description: 'Open a file, folder or website as a target; it becomes the active one. Several can be open; afterwards "active" or its id (t1, t2, …) can be given in place of the path in any tool. code: true also starts the code analysis.',
    inputSchema: { type: 'object', properties: { path: str('The file, folder or website.'), code: { type: 'boolean', description: 'Also analyse the program\'s code now.' } }, required: ['path'] },
    run: (a) => E.targetOpen(req(a, 'path'), { code: a.code === true || a.code === 'true' }),
  },
  { name: 'filelens_targets', cli: 'targets', title: 'Open targets', description: 'Every open target: id, kind, SHA-256, which is active, whether its code is analysed.', inputSchema: { type: 'object', properties: {} }, run: () => E.targetsList() },
  { name: 'filelens_target_select', cli: 'target-select', title: 'Make a target active', description: 'Make another open target the active one (by id, path or name).', inputSchema: { type: 'object', properties: { id: str('t1, a path or a name.') }, required: ['id'] }, run: async (a) => E.targetSelect(req(a, 'id')) },
  { name: 'filelens_target_close', cli: 'target-close', title: 'Close a target', description: 'Close a target (default: the active one) and stop its code analysis. Kept evidence, names, comments and the notebook stay.', inputSchema: { type: 'object', properties: { id: str('t1 or a path.') } }, run: async (a) => E.targetClose(a.id ? String(a.id) : undefined) },
  { name: 'filelens_session', cli: 'session', title: 'Session', description: 'The active target, how many are open, code analyses running, File Lens version and whether helper programs are found. Starts nothing.', inputSchema: { type: 'object', properties: {} }, run: () => E.sessionShow() },
  { name: 'filelens_settings_show', cli: 'settings', title: 'File Lens settings', description: 'Every setting with its value and what it does (the same file the desktop app uses). Picture/3D keys: only whether each is saved.', inputSchema: { type: 'object', properties: {} }, run: async () => ({ report: settingsShow(), evidence: [] }) },
  { name: 'filelens_settings_set', cli: 'settings-set', title: 'Change a setting', description: 'Set one setting (jadxPath, readMode, aiInspectWith, aiInspectModel, aiBuildWith, aiBuildModel, aiExtraName, aiExtraAddress, aiExtraModel); null clears it.', inputSchema: { type: 'object', properties: { key: str('Setting name.'), value: str('New value, or null.') }, required: ['key', 'value'] }, run: async (a) => ({ report: await settingsSet(req(a, 'key'), a.value), evidence: [] }) },
  { name: 'filelens_ai_models', cli: 'ai-models', title: 'The AIs File Lens can use', description: 'Every AI File Lens can use: the subscription programs (Claude Code, Codex, Grok Build, Gemini CLI, OpenCode: installed? signed in?) and the extra slot (OpenRouter or any address that speaks the Anthropic API), with the two choices: which AI tears a target down and inspects it, and which puts it back together.', inputSchema: { type: 'object', properties: {} }, run: async () => ({ report: aiModels(), evidence: [] }) },
  { name: 'filelens_ai_model_set', cli: 'ai-model-set', title: 'Choose the AI for tearing down or building', description: 'Choose which AI (and model) tears targets down and inspects them (role inspect) or puts them back together (role build).', inputSchema: { type: 'object', properties: { role: str('inspect or build.'), ai: str('claude, codex, grok, gemini, opencode or extra.'), model: str('Model name (empty or null: that AI\'s own default).') }, required: ['role', 'ai'] }, run: async (a) => ({ report: await aiModelSet(req(a, 'role'), req(a, 'ai'), (a.model as string | null | undefined) ?? null), evidence: [] }) },
  { name: 'filelens_ai_ask', cli: 'ask', title: 'Tear down and inspect with AI', description: 'The AI chosen for inspecting takes a file, folder, program, app or website apart with every File Lens tool and answers a question about it in plain words, citing the evidence. It only reads. Without a question: the questions asked so far and their answers.', inputSchema: { type: 'object', properties: { target: str('Full path or http(s) address.'), question: str('The question.'), ai: str('This time only: claude, codex, grok, gemini, opencode or extra.'), model: str('This time only: the model.') } },
    run: async (a) => {
      if (!a.question) return { report: { questions: askHistory() }, evidence: [] };
      const chosen = aiChoice('inspect'); const choice = a.ai ? { harness: String(a.ai) as typeof chosen.harness, ...(a.model ? { model: String(a.model) } : {}) } : { ...chosen, ...(a.model ? { model: String(a.model) } : {}) };
      return { report: await aiAsk(req(a, 'target'), req(a, 'question'), { choice, mcp: serverCommand(), extra: extraSlot() }), evidence: [] };
    } },
  { name: 'filelens_projects', cli: 'projects', title: 'Build projects', description: 'The builder\'s project folders File Lens knows: name, app, stack, when started, last check and its layout match.', inputSchema: { type: 'object', properties: {} }, run: async () => ({ report: { projects: projectsList() }, evidence: [] }) },
  { name: 'filelens_project_show', cli: 'project', title: 'One build project', description: 'A project\'s request (app, stack, model, budget), size, last check and recent builder activity.', inputSchema: { type: 'object', properties: { project: str('Folder, name or app name.') }, required: ['project'] }, run: async (a) => ({ report: projectShow(req(a, 'project')), evidence: [] }) },
  { name: 'filelens_project_add', cli: 'project-add', title: 'Add a build folder', description: 'Put a build folder made by File Lens (it has REQUEST.json) on the projects list.', inputSchema: { type: 'object', properties: { dir: str('Full path of the build folder.'), name: str('A name for it.') }, required: ['dir'] }, run: async (a) => ({ report: projectAdd(req(a, 'dir'), a.name as string | undefined), evidence: [] }) },
  { name: 'filelens_project_rename', cli: 'project-rename', title: 'Rename a project', description: 'A new name on the list; the folder and the build are not changed.', inputSchema: { type: 'object', properties: { project: str('Folder, name or app name.'), name: str('New name.') }, required: ['project', 'name'] }, run: async (a) => ({ report: projectRename(req(a, 'project'), req(a, 'name')), evidence: [] }) },
  { name: 'filelens_project_duplicate', cli: 'project-copy', title: 'Copy a project', description: 'Copy a project to a new folder (without node_modules, build output and .git), for trying something without touching the original.', inputSchema: { type: 'object', properties: { project: str('Folder, name or app name.'), to: str('Full path of the new folder.') }, required: ['project', 'to'] }, run: async (a) => ({ report: projectDuplicate(req(a, 'project'), req(a, 'to')), evidence: [] }) },
  { name: 'filelens_project_forget', cli: 'project-forget', title: 'Take a project off the list', description: 'Take a project off the list. moveToBin: true also moves its folder to the bin (restorable there); that needs confirmed: true.', inputSchema: { type: 'object', properties: { project: str('Folder, name or app name.'), moveToBin: { type: 'boolean' }, confirmed: { type: 'boolean' } }, required: ['project'] }, run: async (a) => ({ report: projectForget(req(a, 'project'), { moveToBin: a.moveToBin === true || a.moveToBin === 'true', confirmed: a.confirmed === true || a.confirmed === 'true' }), evidence: [] }) },
  { name: 'filelens_project_open_folder', cli: 'project-open', title: 'Open a project folder', description: 'Open the project\'s folder in the file manager.', inputSchema: { type: 'object', properties: { project: str('Folder, name or app name.') }, required: ['project'] }, run: async (a) => ({ report: projectOpenFolder(req(a, 'project')), evidence: [] }) },
  { name: 'filelens_signature_chain', cli: 'signature-chain', title: 'Windows signature chain', description: 'Follow a Windows program\'s signature from the signer to its root: each certificate, whether each issued the next, valid when signed, and whether the root is trusted here. online: true fetches missing issuers and checks each certificate\'s revocation list.', inputSchema: { type: 'object', properties: { path, online: { type: 'boolean', description: 'Fetch missing issuers and revocation lists (contacts the certificate authorities).' } }, required: ['path'] }, run: (a) => E.signatureChainOf(req(a, 'path'), { online: a.online === true || a.online === 'true' }) },
  { name: 'filelens_asset_keys', cli: 'asset-keys', title: 'Picture/3D provider keys', description: 'Where each provider\'s key is (app, keys.env, environment). Keys are never shown.', inputSchema: { type: 'object', properties: {} }, run: async () => ({ report: keyStatus(), evidence: [] }) },
  { name: 'filelens_asset_key_set', cli: 'asset-key-set', title: 'Save a provider key', description: 'Save a fal, openai or meshy key in ~/.config/filelens/keys.env (readable only by you); builds and the generator use it.', inputSchema: { type: 'object', properties: { provider: str('fal, openai or meshy.'), key: str('The key.') }, required: ['provider', 'key'] }, run: async (a) => ({ report: keySet(req(a, 'provider'), req(a, 'key')), evidence: [] }) },
  { name: 'filelens_asset_key_remove', cli: 'asset-key-remove', title: 'Remove a provider key', description: 'Remove a provider\'s key from keys.env and the app\'s saved keys.', inputSchema: { type: 'object', properties: { provider: str('fal, openai or meshy.') }, required: ['provider'] }, run: async (a) => ({ report: await keyRemove(req(a, 'provider')), evidence: [] }) },
  { name: 'filelens_rebuild_start', cli: 'rebuild-start', title: 'Start a rebuild', description: 'Start the builder (the AI chosen for building: Claude Code, Codex, Grok Build, Gemini CLI, OpenCode or the extra slot) on a new build from a brief, or a round of improvements on an earlier one (refine: true; your notes are given to it). Starts the AI: needs confirmed: true. The AI and model come from settings unless given.', inputSchema: { type: 'object', properties: { projectDir: str('Full path of the build folder (new and empty, or an earlier build to improve).'), brief: str('What the app is and does (or briefFile).'), briefFile: str('Full path of a brief file.'), appName: str('The app\'s name.'), stack: str('web, apple, rust, godot, unity or unreal (default web).'), sourceKind: str('What is being rebuilt: "website", "Android app"…'), ai: str('This build only: claude, codex, grok, gemini, opencode or extra.'), model: str('AI model.'), refine: { type: 'boolean' }, wait: { type: 'boolean', description: 'Wait until the build ends (the command line always does).' }, confirmed: { type: 'boolean' } }, required: ['projectDir', 'confirmed'] },
    run: async (a) => ({ report: await rebuildStart({ projectDir: req(a, 'projectDir'), brief: a.brief as string | undefined, briefFile: a.briefFile as string | undefined, appName: a.appName as string | undefined, stack: a.stack as string | undefined, sourceKind: a.sourceKind as string | undefined, ai: a.ai as string | undefined, model: a.model as string | undefined, refine: a.refine === true || a.refine === 'true', wait: a.wait === true || a.wait === 'true' || !!process.env.FILELENS_CLI, confirmed: a.confirmed === true || a.confirmed === 'true' }), evidence: [] }) },
  { name: 'filelens_rebuild_status', cli: 'rebuild-status', title: 'How a rebuild is going', description: 'Running or not, its plan, recent steps, result (cost, turns, minutes) and your notes.', inputSchema: { type: 'object', properties: { projectDir: str('Build folder.') }, required: ['projectDir'] }, run: async (a) => ({ report: rebuildStatus(req(a, 'projectDir')), evidence: [] }) },
  { name: 'filelens_rebuild_stop', cli: 'rebuild-stop', title: 'Stop a rebuild', description: 'Stop a build started from this tool server.', inputSchema: { type: 'object', properties: { projectDir: str('Build folder.') }, required: ['projectDir'] }, run: async (a) => ({ report: rebuildStop(req(a, 'projectDir')), evidence: [] }) },
  { name: 'filelens_rebuild_activity', cli: 'rebuild-activity', title: 'Rebuild activity', description: 'The last lines of the builder\'s activity log.', inputSchema: { type: 'object', properties: { projectDir: str('Build folder.'), lines: num('How many (default 60).') }, required: ['projectDir'] }, run: async (a) => ({ report: rebuildActivity(req(a, 'projectDir'), n(a, 'lines')), evidence: [] }) },
  { name: 'filelens_build_computer_start', cli: 'build-start', title: 'Build computer: start', description: 'Start a throwaway Linux desktop (Ubuntu 24.04, 1280×800) in Docker (on this computer, or on the one set in ~/.config/filelens/build-computer.json, e.g. R over SSH) and install the app: Ubuntu packages, an extra apt repository, or a .deb address. Or give source.bundle (an exported bundle folder) to run it as exported, with its smoke check. Returns computer_id and a first screenshot. The app starts with build-capture.', inputSchema: { type: 'object', properties: { source: { type: 'object', description: '{ packages?: ["mousepad"], apt_repository?: { line, key_url }, deb_url?: "https://….deb", command: "mousepad", arguments?: [], electron?: true (adds --no-sandbox) } or { bundle: "/full/path" }' }, packages: { type: 'array', items: { type: 'string' }, description: 'Shortcut for source.packages.' }, command: str('Shortcut for source.command.'), bundle: str('Shortcut for source.bundle.'), screenshot: { type: 'object', description: '{ format: png|jpeg, quality, region: [x, y, w, h] }' } } }, run: (a, progress) => { const s = (a.source ?? {}) as Record<string, unknown>; if (a.packages) s.packages = a.packages; if (a.command) s.command = a.command; if (a.bundle) s.bundle = a.bundle; if (!s.command && !s.bundle) throw new Error('Give source.command (the program to run) or source.bundle.'); return BC.startBuildComputer(s, { screenshot: a.screenshot as never }, progress); } },
  { name: 'filelens_build_act', cli: 'build-act', title: 'Build computer: act', description: 'Act on a running build computer: screenshot, click, drag, scroll, type, type_secret, key, wait, reset (back to the seed, app relaunched). Points are the latest screenshot\'s pixels (or space "norm" on 0..norm_scale); give frame_id to refuse a stale frame. keys name one chord ("ctrl+s" or ["Control", "s"]). type_secret types the file ~/.config/filelens/build-secrets/<handle> without recording it. Each action returns a fresh screenshot unless screenshot is false.', inputSchema: { type: 'object', properties: { computer_id: str('The id build-start returned.'), action: { type: 'string', enum: ['screenshot', 'click', 'drag', 'scroll', 'type', 'type_secret', 'key', 'wait', 'reset'] }, x: num('X in the latest frame.'), y: num('Y in the latest frame.'), space: { type: 'string', enum: ['frame', 'norm'] }, norm_scale: num('Scale for space norm (default 1).'), frame_id: str('Refuse if this is not the latest frame.'), button: { type: 'string', enum: ['left', 'right', 'middle'] }, count: num('2 double-clicks.'), path: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'Drag points [[x, y], …], 2 to 50.' }, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: num('Scroll steps.'), text: str('Text to type.'), secret: str('Secret handle for type_secret.'), keys: { type: 'array', items: { type: 'string' } }, modifiers: { type: 'array', items: { type: 'string' } }, repeat: num('Press the keys this many times.'), ms: num('Wait this long.'), screenshot: { type: 'boolean' }, format: { type: 'string', enum: ['png', 'jpeg'] }, quality: num('JPEG quality.'), region: { type: 'array', items: { type: 'number' }, description: '[x, y, w, h] of the latest frame.' } }, required: ['computer_id', 'action'] }, run: (a) => BC.actOnBuildComputer(req(a, 'computer_id'), buildAct(a)) },
  { name: 'filelens_build_capture_start', cli: 'build-capture', title: 'Build computer: start the app under capture', description: 'Launch the app on a build computer and start capturing (say early exits, with the end of its output). Then: save the seed through the app, build-checkpoint seed, make and save the change, build-checkpoint end, build-capture-stop. Documents are found from window titles; give state_paths when titles name something else.', inputSchema: { type: 'object', properties: { computer_id: str('The computer.'), arguments: { type: 'array', items: { type: 'string' }, description: 'Extra arguments, e.g. a document path under /home/user.' }, state_paths: { type: 'array', items: { type: 'string' }, description: 'Files/folders under the home folder that hold the app\'s state.' } }, required: ['computer_id'] }, run: (a) => BC.startBuildCapture(req(a, 'computer_id'), { arguments: a.arguments as string[] | undefined, state_paths: a.state_paths as string[] | undefined }) },
  { name: 'filelens_build_checkpoint', cli: 'build-checkpoint', title: 'Build computer: checkpoint', description: 'Checkpoint the capture under a unique name (seed, end, end-<task>, near-<task>, pre-sign-in, post-sign-in): the home folder is kept, and the files changed since the last checkpoint are listed (window-title documents first, caches last).', inputSchema: { type: 'object', properties: { computer_id: str('The computer.'), name: str('seed, end, end-<task>, near-<task>, …') }, required: ['computer_id', 'name'] }, run: (a) => BC.markBuildCheckpoint(req(a, 'computer_id'), req(a, 'name')) },
  { name: 'filelens_build_capture_stop', cli: 'build-capture-stop', title: 'Build computer: stop the capture (drafts)', description: 'Close the app and finish the capture: checkpoints, packages and where they came from, and a draft between seed and end (and one per later end-<task>): changed files, before/after values for JSON and INI-style files, added/removed lines for text, suggested checks and optional guards. No drafts after a secret was typed.', inputSchema: { type: 'object', properties: { computer_id: str('The computer.') }, required: ['computer_id'] }, run: (a) => BC.stopBuildCapture(req(a, 'computer_id')) },
  { name: 'filelens_build_export', cli: 'build-export', title: 'Build computer: export a bundle', description: 'Export the stopped capture and tasks as a self-contained bundle folder: Dockerfile, seed, tasks/<name>.json, eval.json, checker (verify.py), data/reset and data/get, README, consent.json. Refuses when a check already passes on the seed, the checks fail at the end, a near miss passes every check, or a typed secret appears anywhere (plain, UTF-16, hex, base64, URL, gzip). Sign-in/licence files (changed between pre-sign-in and post-sign-in, or named in withhold) are left out and become environment settings.', inputSchema: { type: 'object', properties: { computer_id: str('The computer.'), directory: str('A new or empty folder (full path).'), tasks: { type: 'array', items: { type: 'object' }, description: '[{ name, prompt, end?: "end", checks: [{ kind: contains|not_contains|exists|absent|equals_text|sha256|json|ini|sqlite|screen_judge, file, text?, path?, equals?, query?, question?, guard? }] }]' }, name: str('The environment\'s name.'), withhold: { type: 'array', items: { type: 'string' } }, seed_sign_in: { type: 'boolean', description: 'Keep sign-in state in the seed (needs a seed_sign_in consent).' } }, required: ['computer_id', 'directory', 'tasks'] }, run: (a) => BC.exportBuildEnvironment(req(a, 'computer_id'), { tasks: a.tasks as BC.Task[], directory: req(a, 'directory'), name: a.name as string | undefined, withhold: a.withhold as string[] | undefined, seed_sign_in: a.seed_sign_in === true }) },
  { name: 'filelens_build_check', cli: 'build-check', title: 'Build computer: check a task', description: 'Check a task on a running computer: waits for the files to settle (read every 0.5 s, 3 s stable, at most 15 s), runs the bundle\'s own checker, and asks Claude three times for screen_judge questions. Witness stages in order: seed (give a new folder; must fail a check), after_edit (all pass), near_miss (must fail one), after_reset (same results as the seed); writes witness.json and the screenshots.', inputSchema: { type: 'object', properties: { computer_id: str('The computer.'), task: { type: 'object', description: 'The task (as in the bundle\'s tasks/<name>.json).' }, stage: { type: 'string', enum: ['none', 'seed', 'after_edit', 'near_miss', 'after_reset'] }, directory: str('Seed stage: a new or empty folder for the record.') }, required: ['computer_id', 'task'] }, run: (a) => BC.checkBuildTask(req(a, 'computer_id'), (typeof a.task === 'string' ? JSON.parse(readFileSync(a.task, 'utf8')) : a.task) as BC.Task, { stage: a.stage as never, directory: a.directory as string | undefined }) },
  { name: 'filelens_build_measure', cli: 'build-measure', title: 'Build computer: measure a task\'s difficulty', description: 'How hard an exported task is for a model: Claude Code solves it on fresh computers from the bundle 3 times, then 2 more unless none or all passed; in band when 1 to 3 of 5 pass. Unfinished solves are rerun (at most twice) and not counted. Stops before a solve that could pass budget_usd. Writes difficulty.json and a README section.', inputSchema: { type: 'object', properties: { bundle: str('The bundle folder.'), task: str('The task name.'), model: str('e.g. claude-sonnet-5-5 or anthropic/claude-haiku-5-5'), budget_usd: num('The most to spend on solves.'), agent: { type: 'string', enum: ['claude-code'] } }, required: ['bundle', 'task', 'model', 'budget_usd'] }, run: (a, progress) => BC.measureBuildTask({ bundle: req(a, 'bundle'), task: req(a, 'task'), model: req(a, 'model'), budget_usd: Number(a.budget_usd), agent: a.agent as string | undefined, cli: process.argv[1] }, progress) },
  { name: 'filelens_build_close', cli: 'build-close', title: 'Build computer: close', description: 'Tear down a build computer and discard its state (its container, by name and label). Says when teardown is not confirmed, so it can be tried again.', inputSchema: { type: 'object', properties: { computer_id: str('The computer.') }, required: ['computer_id'] }, run: (a) => BC.closeBuildComputer(req(a, 'computer_id')) },
  { name: 'filelens_build_consent', cli: 'build-consent', title: 'Build computer: record a consent', description: 'Record a consent the person gave in their own words after being asked: licence (they accepted the app\'s licence, which is then accepted for them) or seed_sign_in (the bundle may keep their sign-in/licence state). Never record one they did not give. Exported into consent.json.', inputSchema: { type: 'object', properties: { computer_id: str('The computer.'), kind: { type: 'string', enum: ['licence', 'seed_sign_in'] }, subject: str('What it is about.'), words: str('Their words.'), url: str('The licence address.') }, required: ['computer_id', 'kind', 'subject', 'words'] }, run: (a) => BC.recordBuildConsent(req(a, 'computer_id'), { kind: req(a, 'kind') as 'licence', subject: req(a, 'subject'), words: req(a, 'words'), url: a.url as string | undefined }) },
  { name: 'filelens_build_computers', cli: 'build-computers', title: 'Build computers: list', description: 'The build computers File Lens has running, with their app, capture state and checkpoints.', inputSchema: { type: 'object', properties: {} }, run: async () => ({ computers: BC.listComputers(), host: BC.buildHost() }) },
  { name: 'filelens_firmware_vector_table', cli: 'vectors', title: 'Firmware: interrupt vector table', description: 'The start of a microcontroller firmware image: ARM Cortex-M (initial stack, reset, fault and system handlers, every interrupt, the shared default handler) or RISC-V (vectored jump table targets, or an address table). Give the load address (e.g. 0x08000000 for STM32) to check handlers fall inside the image.', inputSchema: { type: 'object', properties: { path, arch: { type: 'string', enum: ['auto', 'arm-m', 'riscv'] }, offset: num('Where the table starts in the file (default 0).'), load_address: num('The address the image is loaded at.'), entries: num('Read exactly this many entries.') }, required: ['path'] }, run: (a) => E.firmwareExtra('vectors', req(a, 'path'), { arch: a.arch as 'auto' | undefined, offset: n(a, 'offset'), loadAddress: n(a, 'load_address'), entries: n(a, 'entries') }) },
  { name: 'filelens_esp_nvs', cli: 'nvs', title: 'ESP32 settings storage (NVS)', description: 'The settings an ESP32 keeps in its NVS partition: namespaces, keys and values (numbers, strings, blobs joined from their chunks), page states, and every page, entry and data CRC checked.', inputSchema: { type: 'object', properties: { path, offset: num('Where the NVS partition starts in a full flash dump.'), size: num('The partition size.') }, required: ['path'] }, run: (a) => E.firmwareExtra('nvs', req(a, 'path'), { offset: n(a, 'offset'), size: n(a, 'size') }) },
  { name: 'filelens_uefi_firmware', cli: 'uefi', title: 'UEFI firmware: volumes, files, sections', description: 'A UEFI flash image (BIOS dump, OVMF): every firmware volume with its header checked, the files in it (type, GUID, name: PEI/DXE drivers, applications) and their sections (PE32, names, versions, dependencies, nested volumes), LZMA-compressed parts unpacked. Gaps (Tiano, Brotli) are listed.', inputSchema: { type: 'object', properties: { path }, required: ['path'] }, run: (a) => E.firmwareExtra('uefi', req(a, 'path')) },
  { name: 'filelens_uefi_extract', cli: 'uefi-extract', title: 'UEFI firmware: take parts out', description: 'Write the drivers (PE32/TE) or whole files out of a UEFI image, chosen by name or GUID (or all), with provenance.json saying where every part came from, including which compressed section it was unpacked from.', inputSchema: { type: 'object', properties: { path, out_dir: str('Folder to write into (full path).'), select: str('A file name (part of it) or GUID; all when left out.'), what: { type: 'string', enum: ['pe32', 'file'], description: 'Drivers (default) or whole FFS files.' } }, required: ['path', 'out_dir'] }, run: (a) => E.firmwareExtra('uefi-extract', req(a, 'path'), { outDir: req(a, 'out_dir'), select: a.select as string | undefined, what: a.what as 'pe32' | undefined }) },
  { name: 'filelens_uefi_nvram', cli: 'uefi-vars', title: 'UEFI variables (NVRAM)', description: 'The UEFI variables stored in a flash image or variables file: EDK2/OVMF stores (name, vendor GUID, attributes, size, state, text when readable: Boot####, PK, KEK, db, dbx, SecureBoot…) and AMI NVAR entries.', inputSchema: { type: 'object', properties: { path, query: str('Only variables whose name contains this.'), include_deleted: { type: 'boolean', description: 'Also old and deleted copies.' } }, required: ['path'] }, run: (a) => E.firmwareExtra('uefi-vars', req(a, 'path'), { query: a.query as string | undefined, includeDeleted: a.include_deleted === true }) },
  { name: 'filelens_pe_overlay', cli: 'pe-overlay', title: 'Windows program: appended data', description: 'Bytes after a Windows program\'s last section, split into data before the signature, the signature table (its entries) and anything after it (not covered by the signature): size, entropy, SHA-256 and what each looks like (ZIP, 7-Zip, cabinet, NSIS, Inno, MSI, …).', inputSchema: { type: 'object', properties: { path }, required: ['path'] }, run: (a) => E.programExtra('overlay', req(a, 'path')) },
  { name: 'filelens_pe_unwind', cli: 'pe-unwind', title: 'Windows program: unwind ranges', description: 'The x64/ARM64 exception directory (.pdata): every function\'s start and end and its unwind information (prolog size, frame register, exception or termination handler, chained), with checks for order and overlaps. A reliable list of function boundaries without analysis.', inputSchema: { type: 'object', properties: { path, query: str('Only starts containing this (0x…).'), offset: num('Skip this many.'), limit: num('At most this many.') }, required: ['path'] }, run: (a) => E.programExtra('unwind', req(a, 'path'), { query: a.query as string | undefined, offset: n(a, 'offset'), limit: n(a, 'limit') }) },
  { name: 'filelens_elf_dependencies', cli: 'elf-deps', title: 'Linux program: needed libraries and versions', description: 'The libraries a Linux program or library needs, where they are looked for (RPATH, RUNPATH, interpreter), the symbol versions it needs from each (e.g. GLIBC_2.34) and which functions need them, and the newest glibc it requires.', inputSchema: { type: 'object', properties: { path }, required: ['path'] }, run: (a) => E.programExtra('dependencies', req(a, 'path')) },
  { name: 'filelens_elf_debug_link', cli: 'elf-debuglink', title: 'Linux program: separate debug file', description: 'Where a Linux program\'s separate debug file is: its .gnu_debuglink (name and CRC32), alternate debug link, build id, whether it carries its own DWARF, the places looked in (/usr/lib/debug, .build-id, debuginfod cache) and the debug files found, with the CRC checked.', inputSchema: { type: 'object', properties: { path }, required: ['path'] }, run: (a) => E.programExtra('debuglink', req(a, 'path')) },
  { name: 'filelens_dwarf_units', cli: 'dwarf-units', title: 'DWARF compile units', description: 'The DWARF compile units in a program built with debug information: each source file\'s name, the compiler and flags that built it, language, build folder and address; totals by language and compiler.', inputSchema: { type: 'object', properties: { path, query: str('Only units whose name or compiler contains this.'), offset: num('Skip this many.'), limit: num('At most this many.') }, required: ['path'] }, run: (a) => E.programExtra('dwarf', req(a, 'path'), { query: a.query as string | undefined, offset: n(a, 'offset'), limit: n(a, 'limit') }) },
  { name: 'filelens_yara', cli: 'yara', title: 'YARA with your own rules', description: 'Scan a file with your own YARA rule files (the installed yara command): each matching rule with its metadata and the matched strings with offsets. Deep Lens\'s pattern scan uses its own and public rule packs; this uses yours.', inputSchema: { type: 'object', properties: { path, rules: { type: 'array', items: { type: 'string' }, description: 'YARA rule files (full paths).' } }, required: ['path', 'rules'] }, run: (a) => E.programExtra('yara', req(a, 'path'), { rules: Array.isArray(a.rules) ? a.rules.map(String) : typeof a.rules === 'string' ? [a.rules] : [] }) },
  { name: 'filelens_deb', cli: 'deb', title: 'Debian package (.deb)', description: 'A .deb without installing it or running its scripts: name, version, architecture, maintainer, dependencies, the maintainer scripts (interpreter, what they run: systemctl, useradd, curl, …), config files, setuid files and every file it would install.', inputSchema: { type: 'object', properties: { path, query: str('Only files whose path contains this.'), offset: num('Skip this many files.'), limit: num('At most this many files (default 300).') }, required: ['path'] }, run: (a) => E.packageInspect('deb', req(a, 'path'), { query: a.query as string | undefined, offset: n(a, 'offset'), limit: n(a, 'limit') }) },
  { name: 'filelens_vsix', cli: 'vsix', title: 'VS Code extension (.vsix)', description: 'A VS Code extension without installing it: id, version, VS Code version, entry points, when it activates, what it adds (commands, settings, views, …), dependencies, native code inside, signature, and its files.', inputSchema: { type: 'object', properties: { path, offset: num('Skip this many files.'), limit: num('At most this many files (default 300).') }, required: ['path'] }, run: (a) => E.packageInspect('vsix', req(a, 'path'), { offset: n(a, 'offset'), limit: n(a, 'limit') }) },
  { name: 'filelens_nupkg', cli: 'nupkg', title: 'NuGet package (.nupkg)', description: 'A NuGet package without restoring it: id, version, authors, licence, repository, dependency groups per framework, frameworks and runtimes inside, install scripts, signature, and its files.', inputSchema: { type: 'object', properties: { path, offset: num('Skip this many files.'), limit: num('At most this many files (default 300).') }, required: ['path'] }, run: (a) => E.packageInspect('nupkg', req(a, 'path'), { offset: n(a, 'offset'), limit: n(a, 'limit') }) },
  { name: 'filelens_maven_gradle', cli: 'maven', title: 'Maven POM / Gradle module metadata', description: 'A Maven .pom or Gradle .module file without running Maven or Gradle: coordinates, parent, dependencies with scope, managed dependencies, modules, licences, repositories, plugins; Gradle variants with attributes, dependencies and files.', inputSchema: { type: 'object', properties: { path }, required: ['path'] }, run: (a) => E.packageInspect('maven', req(a, 'path')) },
  { name: 'filelens_oci_layout', cli: 'oci', title: 'Container image layout (OCI)', description: 'An OCI image-layout folder (docker save / skopeo / buildah output) without unpacking layers or contacting a registry: images per platform, entrypoint, command, user, environment, ports, labels, layers and history; every blob checked against its digest.', inputSchema: { type: 'object', properties: { path, verify: { type: 'boolean', description: 'Check each blob against its digest (default true).' } }, required: ['path'] }, run: (a) => E.packageInspect('oci', req(a, 'path'), { verify: a.verify === false || a.verify === 'false' ? false : undefined }) },
  { name: 'filelens_rebuild_question', cli: 'rebuild-ask', title: 'Ask about a build', description: 'Ask a question about a build ("where are the latest files?", "why this engine?", "what is left to do?"). The AI chosen for inspecting answers from the build folder, only reading: no build or round is started and nothing is changed. The answer is kept with the project.', inputSchema: { type: 'object', properties: { projectDir: str('The build folder (full path).'), question: str('The question.'), model: str('AI model (default: the inspecting model in settings).') }, required: ['projectDir', 'question'] }, run: async (a) => ({ report: await rebuildQuestionAsk(req(a, 'projectDir'), req(a, 'question'), { model: a.model as string | undefined }), evidence: [] }) },
  { name: 'filelens_rebuild_questions', cli: 'rebuild-questions', title: 'Questions asked about a build', description: 'The questions asked about a build and their answers, oldest first (the newest 200), with what they cost.', inputSchema: { type: 'object', properties: { projectDir: str('The build folder (full path).') }, required: ['projectDir'] }, run: async (a) => ({ report: rebuildQuestions(req(a, 'projectDir')), evidence: [] }) },
  { name: 'filelens_rebuild_note', cli: 'rebuild-note', title: 'Note for the builder', description: 'Leave a note for the next round of improvements (given to the builder when it starts).', inputSchema: { type: 'object', properties: { projectDir: str('Build folder.'), text: str('The note.') }, required: ['projectDir', 'text'] }, run: async (a) => ({ report: rebuildNote(req(a, 'projectDir'), req(a, 'text')), evidence: [] }) },
  { name: 'filelens_rebuild_note_withdraw', cli: 'rebuild-note-withdraw', title: 'Take a note back', description: 'Take back a note not yet given to a build.', inputSchema: { type: 'object', properties: { projectDir: str('Build folder.'), id: str('Note id (n1, n2…).') }, required: ['projectDir', 'id'] }, run: async (a) => ({ report: rebuildNoteWithdraw(req(a, 'projectDir'), req(a, 'id')), evidence: [] }) },
  { name: 'filelens_rebuild_check', cli: 'rebuild-check', title: 'Check a build', description: 'Install and build the app and read what the builder says it built (FEATURES.md). Look and layout are compared in the desktop app.', inputSchema: { type: 'object', properties: { projectDir: str('Build folder.') }, required: ['projectDir'] }, run: async (a, progress) => ({ report: await rebuildCheck(req(a, 'projectDir'), progress), evidence: [] }) },
  { name: 'filelens_app_folder', cli: 'app-folder', title: 'What is this app folder', description: 'For an installed app or game folder: what it is made with (Unity, Unreal, Godot, Electron, .NET, Java, Python, Flutter, website, plain programs), the main program, the biggest file types, and which tools to use next. Nothing is run.', inputSchema: { type: 'object', properties: { path: str('The folder (full path).') }, required: ['path'] }, run: async (a) => E.appFolder(req(a, 'path')) },
  { name: 'filelens_decompile_to_folder', cli: 'decompile-folder', title: 'Whole program as C files', description: 'Decompile every function of a program and write each to its own .c file in a folder, with an index. x86 and x86-64 programs use File Lens\'s own decompiler by default (seconds, no outside program); engine "ghidra" uses Ghidra (cached per file, so running again reuses its work).', inputSchema: { type: 'object', properties: { path, out_dir: str('Folder to write into (created if missing).'), engine: str('"built-in" (default for x86/x86-64) or "ghidra".') }, required: ['path', 'out_dir'] }, run: (a, progress) => E.decompileToFolder(req(a, 'path'), req(a, 'out_dir'), progress, a.engine === undefined ? undefined : String(a.engine)) },
  { name: 'filelens_exports', cli: 'exports', title: 'What a library offers', description: 'Every function and data a Windows DLL/EXE or Linux library offers to other programs, read from its tables without analysing it: Windows ordinal, name, address and forwarding; Linux name, address, size, kind, weak.', inputSchema: { type: 'object', properties: { path, query: str('Part of a name.'), offset: num('Skip this many.'), limit: num('At most this many (default 500).') }, required: ['path'] }, run: (a) => E.exportsOf(req(a, 'path'), { query: a.query as string | undefined, offset: n(a, 'offset'), limit: n(a, 'limit') }) },
  { name: 'filelens_feature_follow', cli: 'feature-follow', title: 'Follow a feature through a JavaScript app', description: 'From some text on screen, an IPC channel, a function, a file or an address the app talks to: where it appears, the functions it is in, and from there who calls them, what they call, the other side of IPC channels (page, preload, main), the files that import them and the addresses reached. Electron apps (.asar, app folder) and websites (saved scripts). Read from the code; nothing is run.', inputSchema: { type: 'object', properties: { path, seed: str('Where to start: text, channel name, function name, file name or address.'), kind: { type: 'string', enum: ['auto', 'text', 'channel', 'function', 'file', 'endpoint', 'route'], description: 'What the seed is (default: worked out).' }, depth: num('How many steps to follow (default 3, at most 6).'), limit: num('At most this many places and functions (default 120).') }, required: ['path', 'seed'] }, run: (a) => E.featureFollow(req(a, 'path'), req(a, 'seed'), { kind: a.kind as SeedKind | undefined, depth: n(a, 'depth'), limit: n(a, 'limit') }) },
  { name: 'filelens_source_import', cli: 'source-import', title: 'Read a source folder', description: 'A project\'s own source folder (reference code): every file with SHA-256, language, size and lines, honouring .gitignore (skips .git, hidden files, node_modules); totals by language; build files (package.json, Cargo.toml, .csproj, project.godot, …); and for JavaScript/TypeScript the functions, addresses, libraries, routes and environment names used. Nothing is run or built.', inputSchema: { type: 'object', properties: { path, query: str('Only files whose path contains this, or of this language.'), offset: num('Skip this many files.'), limit: num('At most this many files (default 200).'), hash: { type: 'boolean', description: 'SHA-256 of each file (default true).' } }, required: ['path'] }, run: (a) => E.sourceImport(req(a, 'path'), { query: a.query as string | undefined, offset: n(a, 'offset'), limit: n(a, 'limit'), hash: a.hash === false || a.hash === 'false' ? false : undefined }) },
  { name: 'filelens_runtime_correlate', cli: 'runtime-correlate', title: 'Code changes next to run changes', description: 'Two versions of a program and a recorded run of each (filelens_run_record): each difference between the runs (output, programs started, network, files) matched to the change in the program that explains it (a message, address, file name or command added or removed), the run differences no code change explains, and the code changes that look like behaviour but never showed in the new run.', inputSchema: { type: 'object', properties: { old: str('The older program (full path).'), new: str('The newer program (full path).'), run_a: str('Recorded run of the older program (id or folder).'), run_b: str('Recorded run of the newer program.'), limit: num('At most this many per list (default 100).') }, required: ['old', 'new', 'run_a', 'run_b'] }, run: (a) => E.runtimeCorrelate(req(a, 'old'), req(a, 'new'), req(a, 'run_a'), req(a, 'run_b'), { limit: n(a, 'limit') }) },
  {
    name: 'filelens_evidence', cli: 'evidence', title: 'Kept evidence',
    description: 'Every evidence record File Lens has handed out is kept per target. With no target: the targets that have some. With a target (path or SHA-256): its records, searchable (query) and by operation.',
    inputSchema: { type: 'object', properties: { target: str('The file (path) or its SHA-256.'), query: str('Text to look for.'), operation: str('Only this operation (e.g. code-xrefs).'), offset: num('Skip this many.'), limit: num('At most this many (default 100).') } },
    run: (a) => E.evidenceBrowse(a.target ? String(a.target) : undefined, { query: a.query as string | undefined, operation: a.operation as string | undefined, offset: n(a, 'offset'), limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_evidence_show', cli: 'evidence-show', title: 'One evidence record',
    description: 'One kept evidence record by id, and whether its id still matches its contents.',
    inputSchema: { type: 'object', properties: { id: str('Evidence id (ev_…).') }, required: ['id'] },
    run: async (a) => E.evidenceShow(req(a, 'id')),
  },
  {
    name: 'filelens_evidence_export', cli: 'evidence-export', title: 'Export evidence',
    description: 'Write kept evidence (a target\'s, or chosen ids) to one JSON file with a fingerprint, to keep or give to someone.',
    inputSchema: { type: 'object', properties: { out: str('Full path of the file to write.'), target: str('The file (path) or its SHA-256.'), ids: { type: 'array', items: { type: 'string' } } }, required: ['out'] },
    run: (a) => E.evidenceExport(req(a, 'out'), { target: a.target as string | undefined, ids: a.ids as string[] | undefined }),
  },
  {
    name: 'filelens_evidence_import', cli: 'evidence-import', title: 'Import evidence',
    description: 'Import an evidence export. Refused if the file or any record in it was changed after export (each record\'s id is checked against its contents); records already kept are skipped.',
    inputSchema: { type: 'object', properties: { file: str('The export file (full path).') }, required: ['file'] },
    run: async (a) => E.evidenceImport(req(a, 'file')),
  },
  {
    name: 'filelens_evidence_compare', cli: 'evidence-compare', title: 'Compare evidence',
    description: 'Compare two evidence exports, or the kept evidence of two targets: the same, changed (same operation and place, different observation), only in one.',
    inputSchema: { type: 'object', properties: { a: str('Export file or target.'), b: str('Export file or target.') }, required: ['a', 'b'] },
    run: (a) => E.evidenceCompare(req(a, 'a'), req(a, 'b')),
  },
  {
    name: 'filelens_goto', cli: 'goto', title: 'Go to a place in the code',
    description: 'Go to an address, a function or your name for it, or a place in the file ("offset:0x400"). Shows its section, file offset, the function it is in, your notes there, and the instructions around it. It becomes the current place (filelens_cursor goes back and forward).',
    inputSchema: { type: 'object', properties: { path, where: str('0x address, name, or offset:0x… for a place in the file.'), around: num('Instructions to show before and after (default 8).') }, required: ['path', 'where'] },
    run: (a) => E.codeGoto(req(a, 'path'), req(a, 'where'), { around: n(a, 'around') }),
  },
  {
    name: 'filelens_cursor', cli: 'cursor', title: 'Current place: back, forward, next, previous',
    description: 'The current place in the code (set by filelens_goto), or move: back / forward along the places visited, next / previous function.',
    inputSchema: { type: 'object', properties: { path, action: { type: 'string', enum: ['show', 'back', 'forward', 'next', 'previous'] } }, required: ['path'] },
    run: (a) => E.codeCursor(req(a, 'path'), (a.action as 'show' | 'back' | 'forward' | 'next' | 'previous' | undefined) ?? 'show'),
  },
  {
    name: 'filelens_address_info', cli: 'address', title: 'Address and file offset',
    description: 'For an address, a name or "offset:0x…": the address in memory, the place in the file, the section, the function; and every section\'s memory address and file offset.',
    inputSchema: { type: 'object', properties: { path, where: str('0x address, name, or offset:0x….') }, required: ['path', 'where'] },
    run: (a) => E.codeAddressInfo(req(a, 'path'), req(a, 'where')),
  },
  {
    name: 'filelens_bytes', cli: 'bytes', title: 'Read bytes',
    description: 'Bytes at an address, name or "offset:0x…": a hex dump, and what the first bytes read as (8/16/32/64-bit numbers in both byte orders, floats, a pointer, text).',
    inputSchema: { type: 'object', properties: { path, where: str('0x address, name, or offset:0x….'), length: num('How many bytes (default 128, at most 65536).') }, required: ['path', 'where'] },
    run: (a) => E.codeBytes(req(a, 'path'), req(a, 'where'), { length: n(a, 'length') }),
  },
  {
    name: 'filelens_bytes_find', cli: 'bytes-find', title: 'Find bytes or text',
    description: 'Find a byte pattern (hex, ?? for any byte, e.g. "6a ?? e8") or text in the program; each hit with its file offset, section and function.',
    inputSchema: { type: 'object', properties: { path, hex: str('Bytes in hex, ?? for any byte.'), text: str('Text to find (UTF-8).'), limit: num('Most hits (default 200).') }, required: ['path'] },
    run: (a) => E.codeBytesFind(req(a, 'path'), { hex: a.hex as string | undefined, text: a.text as string | undefined, limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_rizin', cli: 'rizin', title: 'Run one rizin command (read only)',
    description: 'One rizin command on the program as File Lens analysed it, for anything there is no tool for (e.g. "afi @ main", "iEj", "pdg"). Only commands that read: no !, |, >, ;, writing, opening, running, debugging or changing settings.',
    inputSchema: { type: 'object', properties: { path, command: str('The rizin command.') }, required: ['path', 'command'] },
    run: (a) => E.codeRizin(req(a, 'path'), req(a, 'command')),
  },
  {
    name: 'filelens_name_set', cli: 'name', title: 'Name a function or address',
    description: 'Give a function or address your own name (e.g. fcn.004023a0 → load_save_file). The name is kept for this file (by its SHA-256), shown everywhere File Lens lists code (disassembly, calls, feature find) and in the desktop app. Several at once with "names". An empty name takes yours back.',
    inputSchema: { type: 'object', properties: { path, where: str('Function name or 0x address.'), name: str('Your name: letters, digits, _ . : - (no spaces).'), names: { type: 'array', items: { type: 'object', properties: { where: { type: 'string' }, name: { type: 'string' } }, required: ['where', 'name'] }, description: 'Several names at once.' } }, required: ['path'] },
    run: (a) => E.namesSet(req(a, 'path'), Array.isArray(a.names) ? (a.names as { where: string; name: string }[]) : [{ where: req(a, 'where'), name: String(a.name ?? '') }]),
  },
  {
    name: 'filelens_comment_set', cli: 'comment', title: 'Comment on an instruction',
    description: 'Write your comment at an address: above the instruction (default) or at the end of its line (inline). Shown in disassembly here and in the desktop app. Empty text removes it.',
    inputSchema: { type: 'object', properties: { path, where: str('Function name or 0x address.'), text: str('The comment.'), inline: { type: 'boolean', description: 'At the end of the line instead of above.' } }, required: ['path', 'where'] },
    run: (a) => E.commentSet(req(a, 'path'), req(a, 'where'), String(a.text ?? ''), { inline: a.inline === true || a.inline === 'true' }),
  },
  {
    name: 'filelens_bookmark_set', cli: 'bookmark', title: 'Bookmark a place in the code',
    description: 'Bookmark an address with a label to come back to (remove: true takes it away).',
    inputSchema: { type: 'object', properties: { path, where: str('Function name or 0x address.'), label: str('What it is.'), remove: { type: 'boolean' } }, required: ['path', 'where'] },
    run: (a) => E.bookmarkSet(req(a, 'path'), req(a, 'where'), a.remove === true || a.remove === 'true' ? null : String(a.label ?? '')),
  },
  {
    name: 'filelens_code_notes', cli: 'notes', title: 'Your names, comments and bookmarks',
    description: 'Your names, comments and bookmarks for a program, or what is at one address ("where"); with no path, every program that has some.',
    inputSchema: { type: 'object', properties: { path: str('The program (leave out to list every program with notes).'), kind: { type: 'string', enum: ['names', 'comments', 'bookmarks'] }, where: str('One address or name: show its name, comments and bookmark.') } },
    run: (a) => E.codeNotesShow(a.path ? String(a.path) : undefined, { kind: a.kind as string | undefined, where: a.where as string | undefined }),
  },
  {
    name: 'filelens_changes_summarize', cli: 'changes', title: 'What changed between two versions',
    description: 'Plain-words summary of what changed between two versions: runs every comparison that fits (file facts and contents; a native program function by function; a JavaScript app\'s files, functions, addresses, routes and libraries; two website captures; two recorded runs) and puts the headlines together. Give two full paths, two capture names or two run ids.',
    inputSchema: { type: 'object', properties: { old: str('The older version.'), new: str('The newer version.'), deep: { type: 'boolean', description: 'Compare native programs function by function (default true; slow for big programs).' } }, required: ['old', 'new'] },
    run: (a) => E.changesSummary(req(a, 'old'), req(a, 'new'), { deep: a.deep === undefined ? undefined : a.deep === true || a.deep === 'true' }),
  },
  {
    name: 'filelens_feature_find', cli: 'feature', title: 'Find a feature in the code',
    description: 'From text to code: give words from a feature (a message, a menu item, a file name, an API such as CreateFileW). Finds the matching strings, imports and function names, the functions that use them (ranked: the more matches, the higher), functions that tie two or more of them together, and for each the chain of calls from the program\'s start. Native programs (rizin). Only direct calls are followed.',
    inputSchema: { type: 'object', properties: { path, query: str('Words to look for; several words must all appear.'), limit: num('Most functions to list (default 40).') }, required: ['path', 'query'] },
    run: (a) => E.featureFind(req(a, 'path'), req(a, 'query'), { limit: n(a, 'limit') }),
  },
  {
    name: 'filelens_call_path', cli: 'call-path', title: 'Chain of calls between two functions',
    description: 'The shortest chain of direct calls from one function to another (names or 0x addresses; "start" for the program\'s start), or says there is none and whether one runs the other way. Calls through pointers or tables are not seen.',
    inputSchema: { type: 'object', properties: { path, from: str('Start function: name, 0x address, or "start".'), to: str('Goal function: name or 0x address.'), max_depth: num('Longest chain to try (default 40 calls).'), all: { type: 'boolean', description: 'List every shortest chain (not just one), and the functions every chain goes through.' }, max_chains: num('With all: at most this many chains (default 20, at most 200).') }, required: ['path', 'from', 'to'] },
    run: (a) => E.callPath(req(a, 'path'), req(a, 'from'), req(a, 'to'), { maxDepth: n(a, 'max_depth'), all: a.all === true || a.all === 'true', maxChains: n(a, 'max_chains') }),
  },
  {
    name: 'filelens_decompile', cli: 'decompile', title: 'C-like code for a function',
    description: 'C-like code for one function (give its address or name), or for every function ("all"). For x86 and x86-64 programs File Lens\'s own decompiler is used by default: instant, with no outside program (if/else, loops, switch, calls with their arguments, strings). engine "ghidra" uses Ghidra instead (also for ARM and other processors); its first run on a file imports and analyses it (about a minute for small programs, much longer for large ones), and results are saved and shared with the desktop app.',
    inputSchema: { type: 'object', properties: { path, function: str('Function address (0x…) or name, or "all".'), engine: str('"built-in" (default for x86/x86-64) or "ghidra".') }, required: ['path', 'function'] },
    run: (a, progress) => E.decompile(req(a, 'path'), req(a, 'function'), progress, a.engine === undefined ? undefined : String(a.engine)),
  },
  ...assetTools(),
  ...gameTools(),
];

/** The command line's short forms for build-act: click X Y, drag X1 Y1 X2 Y2 …, scroll DIR [N] [X Y], type TEXT, key CHORD, wait MS. */
function buildAct(a: Record<string, unknown>): BC.Act {
  const p = (a._pos as string[] | undefined) ?? []; const nums = p.map(Number); const act = { ...a } as Record<string, unknown>; delete act._pos; delete act.computer_id;
  for (const k of ['x', 'y', 'count', 'amount', 'repeat', 'ms', 'quality', 'norm_scale']) if (typeof act[k] === 'string') act[k] = Number(act[k]);
  if (p.length) switch (a.action) {
    case 'click': act.x = nums[0]; act.y = nums[1]; break;
    case 'drag': { const pts: number[][] = []; for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]); act.path = pts; break; }
    case 'scroll': act.direction = p[0]; if (p[1]) act.amount = nums[1]; if (p[3]) { act.x = nums[2]; act.y = nums[3]; } break;
    case 'type': act.text = p.join(' ').replace(/\\n/g, '\n'); break;
    case 'type_secret': act.secret = p[0]; break;
    case 'key': act.keys = p; break;
    case 'wait': act.ms = nums[0]; break;
  }
  if (typeof act.keys === 'string') act.keys = [act.keys];
  return act as unknown as BC.Act;
}
