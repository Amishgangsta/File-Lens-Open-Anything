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
 * Game engines and native toolchains the builder can build with: Rust (cargo), Godot 4, Unity and Unreal Engine.
 * Finds each one on this computer (installed directly, as a Flatpak, or in its usual install folders) so the
 * builder is only given commands that exist here, and the panel can say plainly what is missing.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { installedGodot } from './engineInstall';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';

export type EngineId = 'rust' | 'godot' | 'unity' | 'unreal';
export type EngineFound = { id: EngineId; found: boolean; command?: string[]; version?: string; where?: string; get: string };

const onPath = (names: string[]): string | undefined => {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) for (const n of names) { const p = join(dir, n); if (existsSync(p)) return p; }
  for (const p of names.map((n) => join(homedir(), '.cargo', 'bin', n))) if (existsSync(p)) return p;
  return undefined;
};
const version = (cmd: string[], args: string[]): string | undefined => {
  const r = spawnSync(cmd[0], [...cmd.slice(1), ...args], { encoding: 'utf8', timeout: 20000 });
  return r.status === 0 ? (r.stdout || r.stderr).trim().split('\n')[0].slice(0, 80) : undefined;
};

export function findEngines(): EngineFound[] {
  const out: EngineFound[] = [];
  const cargo = onPath(['cargo']);
  out.push({ id: 'rust', found: !!cargo, command: cargo ? [cargo] : undefined, version: cargo ? version([cargo], ['--version']) : undefined, where: cargo, get: 'Install Rust from https://rustup.rs (free).' });
  let godot: string[] | undefined;
  const gb = onPath(['godot4', 'godot']);
  const own = installedGodot();
  if (gb) godot = [gb];
  else if (own) godot = [own];
  else if (spawnSync('flatpak', ['info', 'org.godotengine.Godot'], { timeout: 20000 }).status === 0) godot = ['flatpak', 'run', 'org.godotengine.Godot'];
  out.push({ id: 'godot', found: !!godot, command: godot, version: godot ? version(godot, ['--headless', '--version']) : undefined, where: godot?.join(' '), get: 'Install Godot 4 (free): flatpak install flathub org.godotengine.Godot, or from https://godotengine.org.' });
  const unity = findUnity();
  out.push({ id: 'unity', found: !!unity, command: unity ? [unity.program] : undefined, version: unity?.version, where: unity?.program, get: 'Install the Unity Editor with Unity Hub (about 10 GB; free for personal use with a Unity account): https://unity.com/download' });
  const ue = findUnreal();
  out.push({ id: 'unreal', found: !!ue, command: ue ? [ue.program] : undefined, version: ue?.version, where: ue?.program, get: 'Install Unreal Engine 5 (very large; free with an Epic Games account; on Linux from https://www.unrealengine.com/linux or built from source).' });
  return out;
}

/** Builder instructions for a project in `app/` with the given engine, and the commands it may run here. */
export function engineStack(id: EngineId, e: EngineFound): { label: string; instructions: string; tools: string[] } {
  const run = e.command ? e.command.map((x) => (x.includes(' ') ? `"${x}"` : x)).join(' ') : '';
  const allow = (cmd: string[] | undefined) => (cmd ? [`Bash(${cmd.join(' ')} *)`] : []);
  const common = ['Use only local, made-up sample data, so everything works without a server.', 'Work only in the folder `app/`. Shell commands run one at a time from this folder: no `cd`, `&&`, `;` or pipes.'];
  if (id === 'rust') return {
    label: 'Rust (desktop app or game, cargo)',
    instructions: ['Build it in Rust as a Cargo project in `app/` (`app/Cargo.toml`, `app/src/main.rs`), for a desktop window: use `macroquad` for a game or `eframe` (egui) for an app.',
      ...common, e.found ? `Build and fix every error with \`${run} build --release --manifest-path app/Cargo.toml\`.` : 'This computer has no Rust toolchain: write code that builds with stable Rust on the first try.'].join('\n'),
    tools: [...allow(e.command), 'Bash(ls *)', 'Bash(mkdir *)', 'Bash(cat *)'],
  };
  if (id === 'godot') return {
    label: 'Godot 4 (scenes and GDScript)',
    instructions: ['Build it as a Godot 4 project in `app/`: `app/project.godot`, scenes (`.tscn`) and GDScript (`.gd`), with the main scene set in project.godot. Write text-format scenes and resources only.',
      ...common, e.found ? `Check it loads with \`${run} --headless --path app --import\` and runs with \`${run} --headless --path app --quit-after 120\`, and fix every error or warning it prints.` : 'Godot is not on this computer: write a project that opens in Godot 4.3 without errors.'].join('\n'),
    tools: [...allow(e.command), 'Bash(ls *)', 'Bash(mkdir *)', 'Bash(cat *)'],
  };
  if (id === 'unity') return {
    label: 'Unity (C#)',
    instructions: ['Build it as a Unity project in `app/` (Unity 2022.3 LTS or newer): `Assets/` with C# scripts and scenes, `Packages/manifest.json` and `ProjectSettings/`. Build scenes from code where possible (an editor script that creates and saves the scene), so the project does not depend on hand-made binary assets.',
      ...common, e.found ? `Compile it with \`${run} -batchmode -nographics -quit -projectPath app -logFile -\` and fix every error.` : 'The Unity Editor is not on this computer: write C# that compiles in Unity 2022.3 on the first try.'].join('\n'),
    tools: [...allow(e.command), 'Bash(ls *)', 'Bash(mkdir *)', 'Bash(cat *)'],
  };
  return {
    label: 'Unreal Engine 5 (C++)',
    instructions: ['Build it as an Unreal Engine 5 C++ project in `app/`: `App.uproject`, a game module in `Source/App/` (App.Build.cs, the module, a GameMode, Pawn/Character and the gameplay classes) and `Source/App.Target.cs` / `AppEditor.Target.cs`. Build levels and actors from C++ where possible.',
      ...common, e.found ? `Compile it with Unreal's build tool (\`${run} app/App.uproject -run=Compile\` or the engine's Build.sh) and fix every error.` : 'Unreal Engine is not on this computer: write C++ that compiles with Unreal Engine 5.4 on the first try.'].join('\n'),
    tools: [...allow(e.command), 'Bash(ls *)', 'Bash(mkdir *)', 'Bash(cat *)'],
  };
}

const PF = process.env.ProgramFiles ?? 'C:\\Program Files';

/** Unity Editors installed with Unity Hub (Linux, Windows, macOS) or on the PATH; the newest one. */
export function findUnity(home = homedir(), platform = process.platform): { program: string; version?: string } | undefined {
  const hubs = platform === 'win32' ? [join(PF, 'Unity', 'Hub', 'Editor')] : platform === 'darwin' ? ['/Applications/Unity/Hub/Editor'] : [join(home, 'Unity', 'Hub', 'Editor'), '/opt/unity/Hub/Editor'];
  const inside = platform === 'win32' ? join('Editor', 'Unity.exe') : platform === 'darwin' ? join('Unity.app', 'Contents', 'MacOS', 'Unity') : join('Editor', 'Unity');
  const found: { program: string; version: string }[] = [];
  for (const hub of hubs) if (existsSync(hub)) for (const v of readdirSync(hub)) { const p = join(hub, v, inside); if (existsSync(p)) found.push({ program: p, version: v }); }
  found.sort((a, b) => versionCompare(b.version, a.version));
  if (found[0]) return found[0];
  const p = platform === 'win32' ? undefined : onPath(['unity-editor', 'Unity']);
  return p ? { program: p } : undefined;
}

/** Unreal Editors: Epic launcher folders (UE_5.x), source builds (~/UnrealEngine*), /opt; version from Build.version. */
export function findUnreal(home = homedir(), platform = process.platform): { program: string; version?: string } | undefined {
  const roots: string[] = [];
  const add = (dir: string, re: RegExp) => { if (existsSync(dir)) for (const n of readdirSync(dir)) if (re.test(n)) roots.push(join(dir, n)); };
  if (platform === 'win32') add(join(PF, 'Epic Games'), /^UE_\d/);
  else if (platform === 'darwin') add('/Users/Shared/Epic Games', /^UE_\d/);
  else { add(home, /^UnrealEngine/); add('/opt', /^UnrealEngine|^UE_\d/); }
  const rel = platform === 'win32' ? join('Engine', 'Binaries', 'Win64', 'UnrealEditor.exe') : platform === 'darwin' ? join('Engine', 'Binaries', 'Mac', 'UnrealEditor.app', 'Contents', 'MacOS', 'UnrealEditor') : join('Engine', 'Binaries', 'Linux', 'UnrealEditor');
  const found = roots.map((r) => ({ program: join(r, rel), version: unrealBuildVersion(r) })).filter((x) => existsSync(x.program));
  found.sort((a, b) => versionCompare(b.version ?? '', a.version ?? ''));
  return found[0];
}

/** "5.4.4" from Engine/Build/Build.version. */
export function unrealBuildVersion(root: string): string | undefined {
  try { const j = JSON.parse(readFileSync(join(root, 'Engine', 'Build', 'Build.version'), 'utf8')); return `${j.MajorVersion}.${j.MinorVersion}.${j.PatchVersion}`; } catch { return undefined; }
}

/** Compares "2022.3.10f1"-style versions part by part (numbers as numbers). */
export function versionCompare(a: string, b: string): number {
  const pa = a.split(/[^0-9a-z]+|(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)/i), pb = b.split(/[^0-9a-z]+|(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)/i);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '', y = pb[i] ?? '';
    const d = /^\d+$/.test(x) && /^\d+$/.test(y) ? Number(x) - Number(y) : x.localeCompare(y);
    if (d) return d;
  }
  return 0;
}
