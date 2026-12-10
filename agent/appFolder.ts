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
 * "What is this folder?" for an installed app or game: walks it (bounded), recognises what it is made with (Unity,
 * Unreal, Godot, Electron, .NET, Java, Python, Flutter, a website, plain programs), names the main program, and says
 * which File Lens tools to use next. Nothing is run; only names, sizes and the first bytes of files are read.
 */
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative } from 'node:path';

interface Item { rel: string; size: number }
function walk(root: string, maxItems = 40_000, maxDepth = 8): { items: Item[]; cut: boolean } {
  const items: Item[] = []; let cut = false;
  const go = (d: string, depth: number) => {
    if (depth > maxDepth || cut) return; let names: string[]; try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      if (items.length >= maxItems) { cut = true; return; }
      if (n === 'node_modules' || n === '.git') continue; const f = join(d, n); let s; try { s = statSync(f); } catch { continue; }
      if (s.isDirectory()) { items.push({ rel: relative(root, f) + '/', size: 0 }); go(f, depth + 1); } else items.push({ rel: relative(root, f), size: s.size });
    }
  };
  go(root, 0); return { items, cut };
}
function head(f: string, n = 64): Buffer { const b = Buffer.alloc(n); let fd = -1; try { fd = openSync(f, 'r'); const k = readSync(fd, b, 0, n, 0); return b.subarray(0, k); } catch { return Buffer.alloc(0); } finally { if (fd >= 0) closeSync(fd); } }
function tail(f: string, size: number, n = 16): Buffer { const b = Buffer.alloc(n); let fd = -1; try { fd = openSync(f, 'r'); readSync(fd, b, 0, n, Math.max(0, size - n)); return b; } catch { return Buffer.alloc(0); } finally { if (fd >= 0) closeSync(fd); } }
const isPe = (b: Buffer) => b[0] === 0x4d && b[1] === 0x5a; const isElf = (b: Buffer) => b.subarray(0, 4).toString('latin1') === '\x7fELF';

export interface Finding { kind: string; confidence: 'certain' | 'likely'; why: string[]; next: string[] }
export function explainAppFolder(dir: string) {
  if (!isAbsolute(dir) || !existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`${dir}: give the full path of a folder.`);
  const { items, cut } = walk(dir); const files = items.filter((i) => !i.rel.endsWith('/'));
  const has = (re: RegExp) => items.filter((i) => re.test(i.rel));
  const found: Finding[] = []; const add = (kind: string, confidence: Finding['confidence'], why: string[], next: string[]) => found.push({ kind, confidence, why: why.slice(0, 6), next });

  const unityData = has(/(^|\/)[^/]+_Data\/(globalgamemanagers|data\.unity3d|Managed\/|il2cpp_data\/)/);
  if (unityData.length || has(/(^|\/)(UnityPlayer\.(dll|so)|GameAssembly\.(dll|so))$/).length)
    add(`Unity game${has(/GameAssembly\.(dll|so)$|il2cpp_data\//).length ? ' (IL2CPP: C# compiled to machine code)' : has(/Managed\/Assembly-CSharp\.dll$/).length ? ' (Mono: C# as .NET code)' : ''}`, 'certain', [...unityData.slice(0, 3).map((i) => i.rel), ...has(/(UnityPlayer|GameAssembly)\.(dll|so)$/).map((i) => i.rel)], ['filelens_unity (version, classes, scenes, objects)', 'filelens_unity_classes / filelens_unity_source (code)', 'filelens_unity_export (pictures, sounds, meshes)']);
  const paks = has(/\/Content\/Paks\/[^/]+\.(pak|utoc|ucas)$/);
  if (paks.length || has(/-(Win64|Linux)-Shipping(\.exe)?$/).length)
    add('Unreal Engine game', 'certain', [...paks.slice(0, 3).map((i) => i.rel), ...has(/-Shipping(\.exe)?$/).slice(0, 2).map((i) => i.rel)], ['filelens_unreal (version, packages, files)', 'filelens_unreal_extract (files, SHA-1 checked)', 'filelens_unreal_textures (to PNG)']);
  const pck = files.filter((f) => f.rel.endsWith('.pck') && head(join(dir, f.rel), 4).toString('latin1') === 'GDPC');
  const embeddedPck = files.filter((f) => f.size > 1_000_000 && /\.(exe|x86_64|x86_32|arm64)$|^[^.]+$/.test(basename(f.rel)) && tail(join(dir, f.rel), f.size, 4).toString('latin1') === 'GDPC');
  if (pck.length || embeddedPck.length || has(/(^|\/)project\.godot$/).length)
    add('Godot game', 'certain', [...pck.map((f) => `${f.rel} (Godot pack)`), ...embeddedPck.map((f) => `${f.rel} (pack inside the program)`), ...has(/project\.godot$/).map((i) => i.rel)], ['filelens_godot (version, scripts, scenes)', 'filelens_godot_script (GDScript source)', 'filelens_godot_extract / filelens_godot_picture']);
  const asar = has(/(^|\/)resources\/app(\.asar)?(\/|$)|\.asar$/);
  if (asar.length) add('Electron app (a website packaged as a desktop program)', 'certain', asar.slice(0, 3).map((i) => i.rel), ['filelens_inspect_electron_app (versions, fuses, settings)', 'filelens_inspect_js_app on resources/app.asar (code, endpoints)']);
  const flutter = has(/flutter_assets\/|(^|\/)lib(app|flutter)\.(so|dll)$|flutter_windows\.dll$/);
  if (flutter.length) add('Flutter app', 'certain', flutter.slice(0, 3).map((i) => i.rel), ['filelens_inspect_flutter (Dart build, libraries, strings)']);
  const net = has(/\.(runtimeconfig\.json|deps\.json)$|(^|\/)(coreclr|hostfxr|mscorlib)\.(dll|so)$/);
  if (net.length && !found.some((f) => f.kind.startsWith('Unity'))) add('.NET program', net.some((i) => i.rel.endsWith('.runtimeconfig.json')) ? 'certain' : 'likely', net.slice(0, 3).map((i) => i.rel), ['filelens_dotnet_types (classes and methods)', 'filelens_dotnet_source (C# with ILSpy)']);
  const jars = has(/\.jar$/); if (jars.length) add('Java program', jars.length > 2 ? 'certain' : 'likely', jars.slice(0, 3).map((i) => i.rel), ['filelens_inspect_java (classes)', 'filelens_java_source (Java source)']);
  const py = has(/(^|\/)(python3\d*\.(dll|so)|libpython3[\d.]*\.so[\d.]*|base_library\.zip)$|\.pyz$|_internal\/.*\.pyd$/);
  if (py.length) add(`Python program${has(/base_library\.zip$|_internal\//).length ? ' (PyInstaller)' : ''}`, 'likely', py.slice(0, 3).map((i) => i.rel), ['filelens_inspect_pyc on the .pyc files (after unpacking)']);
  const web = has(/(^|\/)index\.html?$/); if (web.length && !asar.length) add('Website files', 'likely', web.slice(0, 2).map((i) => i.rel), ['filelens_inspect_js_app on the folder (scripts, endpoints, routes)']);

  // programs: Windows .exe and Linux ELF files, the biggest first; the main one is the one named like the folder or the largest
  const programs = files.filter((f) => f.size > 4096 && (/\.(exe|dll|so|x86_64)$|\.so\.\d/.test(f.rel) || (!extname(f.rel) && f.size > 50_000)))
    .map((f) => { const b = head(join(dir, f.rel), 4); return { ...f, type: isPe(b) ? 'Windows' : isElf(b) ? 'Linux' : '' }; }).filter((f) => f.type);
  const mains = programs.filter((p) => /\.exe$|\.x86_64$/.test(p.rel) || (p.type === 'Linux' && !/\.so/.test(p.rel))).filter((p) => !/(crash|unins|setup|update|helper|redist|vc_redist|dxsetup|UnityCrashHandler|CrashReport)/i.test(p.rel));
  const want = basename(dir).toLowerCase().replace(/[^a-z0-9]/g, '');
  const shipping = mains.find((p) => /-(Win64|Linux)-Shipping(\.exe)?$/.test(p.rel)); // Unreal: the real game, not the launcher
  const main = shipping ?? [...mains].sort((a, b) => Number(basename(b.rel).toLowerCase().replace(/[^a-z0-9]/g, '').includes(want.slice(0, 6)) && want.length > 2) - Number(basename(a.rel).toLowerCase().replace(/[^a-z0-9]/g, '').includes(want.slice(0, 6)) && want.length > 2) || b.size - a.size)[0];
  if (!found.length && programs.length) add('Native program', 'likely', programs.slice(0, 3).map((p) => `${p.rel} (${p.type})`), ['filelens_inspect_program (protections, signature, imports)', 'filelens_code_overview and the code tools', 'filelens_feature_find (find a feature by its words)']);
  if (main) for (const f of found) if (!f.next.some((n) => n.startsWith('filelens_inspect_program'))) f.next.push(`filelens_inspect_program ${main.rel} (the main program)`);

  const byExt = new Map<string, { files: number; bytes: number }>();
  for (const f of files) { const e = extname(f.rel).toLowerCase() || '(none)'; const x = byExt.get(e) ?? { files: 0, bytes: 0 }; x.files++; x.bytes += f.size; byExt.set(e, x); }
  return {
    folder: dir, files: files.length, folders: items.length - files.length, bytes: files.reduce((s, f) => s + f.size, 0), listingCut: cut,
    whatItIs: found.length ? found : [{ kind: 'Not recognised', confidence: 'likely' as const, why: ['no engine, runtime or program files found'], next: ['filelens_identify on single files inside'] }],
    mainProgram: main ? { path: main.rel, type: main.type, bytes: main.size } : null,
    programs: programs.sort((a, b) => b.size - a.size).slice(0, 15).map((p) => ({ path: p.rel, type: p.type, bytes: p.size })),
    largestTypes: [...byExt.entries()].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 10).map(([ext, v]) => ({ ext, ...v })),
  };
}
