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
 * Tool groups and how-to guides. 176+ tools are a lot for an AI agent to read at once: the server can list only the
 * essentials (`filelens mcp --essentials`, or FILELENS_TOOLSETS=essentials) and turn other groups on when needed
 * (filelens_toolset_enable). The guides are short step-by-step recipes for common jobs, naming the tools to use.
 */
export interface Group { id: string; title: string; about: string; match: RegExp }
export const GROUPS: Group[] = [
  { id: 'essentials', title: 'Essentials', about: 'Identify and open targets, the session, kept evidence, the notebook, setup, tool groups and guides.', match: /^filelens_(identify|open|targets|target_\w+|session|evidence\w*|notebook\w*|finding_record|question|idea|plan_update|handoff_write|setup_\w+|connect_\w+|settings_\w+|toolsets?|toolset_enable|guide|guide_search)$/ },
  { id: 'build', title: 'Rebuilding', about: 'The builder\'s projects (list, show, rename, copy, open, take off the list), which AI tears down and which builds (your subscriptions or the extra slot), and asking the AI to tear a target down.', match: /^filelens_(rebuild_question|rebuild_questions|projects|project_\w+|ai_models?|ai_model_\w+|ai_ask|rebuild_\w+)$/ },
  { id: 'code', title: 'Program code', about: 'Native programs: overview, functions, strings, imports, disassembly, control-flow maps, C code, cross-references, going to places, bytes, names and comments, feature find, call paths, comparing builds.', match: /^filelens_(inspect_program|code_overview|functions|imports|strings|disassemble|decompile|who_uses|goto|cursor|address_info|bytes|bytes_find|rizin|name_set|comment_set|bookmark_set|code_notes|feature_find|call_path|flow_map|functions_compare|changes_summarize|compare|inspect_go|inspect_rust|inspect_crash|inspect_elf_notes|signature_chain|decompile_to_folder|app_folder|exports|source_import|pe_overlay|pe_unwind|elf_dependencies|elf_debug_link|dwarf_units|yara)$/ },
  { id: 'games', title: 'Game engines', about: 'Godot, Unity, Unreal: scripts, classes, objects, pictures, export; .NET and Java code.', match: /^filelens_(godot\w*|unity\w*|unreal\w*|engines|dotnet_\w+|inspect_java|java_source)$/ },
  { id: 'running', title: 'Running and watching', about: 'Run programs in the sandbox (Linux and Windows through Wine), build computers (Docker desktops for capturing and checking tasks), record what they do, debuggers (GDB, rizin), Frida, desktop walkthroughs.', match: /^filelens_(build_\w+|runtime_correlate|run_\w+|runs_\w+|gdb_\w+|rizin_debug_\w+|frida_pc_\w+|desktop_\w+|walkthrough\w*|walkthroughs_\w+)$/ },
  { id: 'web', title: 'Websites and JavaScript apps', about: 'Website captures and comparisons, JavaScript and Electron apps, runtime watches, stand-ins, rebuild ledgers, bundles.', match: /^filelens_(check_website|website_captures|website_backend|compare_website_captures|inspect_js_app|js_\w+|endpoints_compare|standin_\w+|compare_screenshots|ledger\w*|bundle\w*|inspect_web_recording|web_recording_\w+|inspect_electron_app|inspect_wasm|feature_follow)$/ },
  { id: 'android', title: 'Android', about: 'APK files and phones over ADB.', match: /^filelens_(inspect_apk|android_\w+|inspect_flutter)$/ },
  { id: 'data', title: 'Data and documents', about: 'SQLite, network captures, Office, PDF, shortcuts, Python bytecode, software packages (.deb, .vsix, .nupkg, Maven, container images).', match: /^filelens_(deb|vsix|nupkg|maven_gradle|oci_layout|inspect_sqlite|sqlite_\w+|inspect_capture|capture_\w+|tshark_\w+|inspect_office|inspect_pdf|inspect_shortcut|inspect_pyc|inspect_v8_cache)$/ },
  { id: 'firmware', title: 'Firmware and Linux internals', about: 'Firmware regions and extraction, device trees, kernels and modules, BPF.', match: /^filelens_(firmware_\w+|uefi_\w+|esp_nvs|inspect_devicetree|inspect_kernel\w*|inspect_bpf)$/ },
  { id: 'other', title: 'Set aside for now', about: 'NTFS, logic analyser, radio, AI model files, GPU code, contracts, Erlang.', match: /^filelens_(inspect_ntfs|ntfs_\w+|inspect_logic|logic_\w+|inspect_radio|radio_\w+|inspect_model|inspect_gpu|inspect_evm|inspect_beam)$/ },
  { id: 'assets', title: 'Making pictures and 3D models', about: 'Generate images and 3D models for a build, within a budget.', match: /^filelens_(generate_\w+|asset_\w+)$/ },
  { id: 'play', title: 'Playing games (Game Enhancement)', about: 'Your games in Dolphin and RetroArch, enhanced or original: list, rendering quality settings, what starting does, play, close.', match: /^filelens_game(s|_\w+)$/ },
  { id: 'deeplens', title: 'Deep Lens (forensics)', about: 'Cases, read-only copies, custody log, drives, deleted files, hidden data, malware leads.', match: /^deeplens_/ },
];
export function groupOf(name: string): string { return GROUPS.find((g) => g.match.test(name))?.id ?? 'other'; }

export interface Guide { id: string; title: string; when: string; steps: string[] }
export const GUIDES: Guide[] = [
  { id: 'start', title: 'Starting on anything', when: 'Any new file, folder or website.', steps: ['filelens_open the target (it becomes "active").', 'Read the identify report: what kind it is and which tools fit.', 'filelens_notebook_brief: write down what you want to find out.', 'Record each answer with filelens_finding_record and the evidence ids; open questions with filelens_question.', 'End with filelens_handoff_write so the next session can carry on.'] },
  { id: 'find-feature', title: 'Find where a feature lives in a program', when: 'You know a word the feature shows (a message, menu text, file name) and want its code.', steps: ['filelens_feature_find with that text: matching strings, imports and functions, ranked.', 'filelens_call_path from the program start to the top function: how it is reached.', 'filelens_disassemble / filelens_decompile on the functions; filelens_who_uses on strings.', 'filelens_name_set and filelens_comment_set as you understand them; they are kept for next time.'] },
  { id: 'save-file', title: 'Work out a game\'s save file', when: 'A game writes a save you want to read or change.', steps: ['filelens_identify the save file (format, compression).', 'filelens_feature_find "save" (or the save file\'s name) on the game program.', 'filelens_run_recorded the game to see which files it writes and when.', 'filelens_bytes on the save file around changing values; compare two saves with filelens_compare.', 'Record each field you work out as a finding with evidence.'] },
  { id: 'compare-builds', title: 'What changed between two versions', when: 'An update came out, or you have two builds.', steps: ['filelens_changes_summarize old new: the short list (programs, files, functions).', 'filelens_functions_compare for one program, function by function.', 'filelens_disassemble the changed functions in both.', 'filelens_evidence_export to keep the results with fingerprints.'] },
  { id: 'windows-program', title: 'Watch a Windows program run', when: 'A .exe and you want to see what it does without risk.', steps: ['filelens_setup_check: Wine and bubblewrap must be found.', 'filelens_run_recorded the .exe: files, registry, network and programs started, in a sandbox; C:\\windows is read-only.', 'filelens_runs_compare two runs to see what one action changes.'] },
  { id: 'game-engine', title: 'A game made with Godot, Unity or Unreal', when: 'filelens_identify names the engine.', steps: ['filelens_identify on the game folder: it names the engine. (filelens_engines is something else: it lists the engines installed on this computer.)', 'Godot: filelens_godot, then filelens_godot_script for scripts and filelens_godot_extract for files.', 'Unity: filelens_unity, filelens_unity_classes, filelens_unity_source (C#), filelens_unity_export.', 'Unreal: filelens_unreal, filelens_unreal_extract, filelens_unreal_textures.'] },
  { id: 'website-rebuild', title: 'Rebuild a website or web app and prove it', when: 'You are rebuilding a site and need proof it matches.', steps: ['Capture the original (website capture in the app).', 'filelens_ledger_build from the capture: every page, form, button, API call.', 'Capture the rebuild; filelens_ledger_check it.', 'filelens_ledger_claim_check: "done" only when every item is proven and every proof is intact.'] },
  { id: 'android-app', title: 'An Android app', when: 'An APK, or an app on a phone.', steps: ['filelens_inspect_apk: manifest, permissions, code, libraries.', 'filelens_java_source for classes; native libraries go through the program code tools.', 'With a phone: filelens_android_run_and_watch.'] },
  { id: 'share', title: 'Hand results to someone else', when: 'Another person or computer should check or continue.', steps: ['filelens_evidence_export the target\'s evidence (one file with a fingerprint).', 'filelens_handoff_write in the notebook.', 'They run filelens_evidence_import (edited records are refused) and filelens_evidence_compare.'] },
];
export function guideSearch(text: string) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) throw new Error('Give some words to look for.');
  return GUIDES.map((g) => { const t = `${g.title} ${g.when} ${g.steps.join(' ')}`.toLowerCase(); return { g, score: words.filter((w) => t.includes(w)).length }; })
    .filter((x) => x.score).sort((a, b) => b.score - a.score).map(({ g, score }) => ({ id: g.id, title: g.title, when: g.when, matched: `${score} of ${words.length} words` }));
}
