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
 * Clean room for the command line, the AI tools and "All tools" in the window. While the switch in the title bar says Clean room, nothing
 * inside a target is read, and nothing that was read there earlier is handed out. Every tool is sorted here by name. One that isn't is
 * refused, and cleanRoom.test.ts fails until it has been sorted. (The window's own actions: electron/readMode.ts.)
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildFromOutside } from '../electron/projects';
import { madeInCleanRoom, type WebsiteCapture } from '../src/core/website';
import { loadLedger } from './ledger';
import { cleanRoomOn } from './settingsStore';
import { loadCapture } from './webCompare';

/** Works with what can be seen from outside, or with no target at all. */
export const FROM_OUTSIDE: ReadonlySet<string> = new Set([...`
  identify open targets target_select target_close session check_website
  settings_show settings_set setup_check setup_plan setup_apply connect_check connect_plan connect_apply connect_remove ai_models ai_model_set
  notebook notebook_brief notebook_reset finding_record question idea plan_update handoff_write toolsets toolset_enable guide guide_search
  projects project_add project_show project_rename project_duplicate project_open_folder project_forget
  rebuild_start rebuild_status rebuild_stop rebuild_activity rebuild_note rebuild_note_withdraw rebuild_question rebuild_questions rebuild_check
  asset_budget asset_keys asset_key_set asset_key_remove generate_image generate_model engines games game_level game_plan game_play game_stop
  android_devices android_apps android_install android_run_and_watch
  desktop_apps desktop_windows desktop_walkthrough walkthroughs_list walkthrough_show walkthroughs_compare
  run_in_sandbox run_recorded runs_list run_show runs_compare gdb_session_end rizin_debug_end frida_pc_end standin_stop
  build_computers build_computer_start build_act build_capture_start build_capture_stop build_checkpoint build_check build_close build_consent build_export build_measure
  compare_screenshots website_captures website_backend compare_website_captures bundles bundle_export
  ledgers ledger_build ledger_show ledger_mark ledger_check ledger_claim_check
  tshark_catalog tshark_check logic_decoders radio_decoders
`.trim().split(/\s+/).map((n) => `filelens_${n}`), 'deeplens_plugins', 'deeplens_recipes']);

/** Reads inside a target, or hands out what was read there. */
export const INSIDE = new RegExp(`^(deeplens_(?!plugins$|recipes$)\\w+|filelens_(${`
  inspect_\\w+ evidence\\w* ai_ask code_\\w+ signature_chain app_folder source_import feature_\\w+ changes_summarize compare functions_compare endpoints_compare runtime_correlate
  functions strings imports exports disassemble decompile\\w* flow_map call_path who_uses goto cursor address_info bytes bytes_find name_set comment_set bookmark_set
  rizin rizin_debug_(begin|command|show) gdb_session_(begin|command|show) frida_pc_(begin|command|show) yara pe_\\w+ elf_\\w+ dwarf_\\w+
  js_\\w+ bundle_(verify|import) standin_(build|start|show) web_recording_\\w+ capture_\\w+ android_pull_app android_make_traceable
  godot\\w* unity\\w* unreal\\w* dotnet_\\w+ java_\\w+ firmware_\\w+ uefi_\\w+ esp_nvs sqlite_\\w+ ntfs_\\w+ logic_decode radio_decode deb nupkg vsix oci_layout maven_gradle
`.trim().split(/\s+/).join('|')}))$`);

type Args = Record<string, unknown>;
const on = (v: unknown) => v === true || v === 'true';
/** A website capture made in Deep holds what was read inside the site. One that can't be read counts as one of those. */
export function captureFromOutside(ref: unknown): boolean { try { return madeInCleanRoom(loadCapture(String(ref))); } catch { return false; } }
export function captureFolderFromOutside(folder: unknown): boolean { try { return madeInCleanRoom(JSON.parse(readFileSync(join(resolve(String(folder)), 'capture.json'), 'utf8')) as WebsiteCapture); } catch { return false; } }
/** So does a rebuild ledger made from such a capture, or from code. */
export function ledgerFromOutside(ref: unknown): boolean { try { const s = loadLedger(String(ref)).source; return s.kind === 'website capture' && captureFromOutside(s.ref); } catch { return false; } }
export const DEEP_CAPTURE = 'uses a website capture that was made in Deep and holds what was read inside the site', DEEP_LEDGER = 'uses a rebuild ledger that was made from what was read inside';
export const DEEP_BUILD = 'looks at a build that was worked on in Deep, and its folder can hold what was read inside the original';
const capture = (...keys: string[]) => (a: Args) => (keys.every((k) => captureFromOutside(a[k])) ? null : DEEP_CAPTURE);
const ledger = (a: Args) => (ledgerFromOutside(a.ledger) ? null : DEEP_LEDGER);
const build = (a: Args) => (buildFromOutside(String(a.projectDir)) ? null : DEEP_BUILD);
/** Tools that work from outside or not, depending on what they are asked: what would be read inside, or null. */
const DEPENDS: Record<string, (a: Args) => string | null> = {
  filelens_open: (a) => (on(a.code) ? "analyses a program's code" : null),
  filelens_android_run_and_watch: (a) => (on(a.trace) ? 'traces an app from the inside' : null),
  filelens_website_backend: capture('capture'), filelens_bundle_export: capture('capture'), filelens_compare_website_captures: capture('a', 'b'),
  filelens_ledger_build: capture('source'), filelens_ledger_show: ledger, filelens_ledger_mark: ledger, filelens_ledger_claim_check: ledger,
  filelens_ledger_check: (a) => ledger(a) ?? capture('rebuild')(a),
  filelens_rebuild_start: (a) => (a.briefFile ? 'takes the brief from a file, and that can hold what was read inside (give the text itself)' : null),
  filelens_rebuild_status: build, filelens_rebuild_activity: build, filelens_rebuild_question: build, filelens_rebuild_questions: build, filelens_rebuild_check: build,
};

type AnyTool = { name: string; title: string; run: (args: Args, progress: (message: string) => void) => unknown };
/** Why a tool isn't used in Clean room, or null when it works from outside. */
export function refusedInCleanRoom(tool: { name: string; title: string }, args: Args): string | null {
  const why = FROM_OUTSIDE.has(tool.name) ? DEPENDS[tool.name]?.(args) ?? null : INSIDE.test(tool.name) ? 'reads inside a target, or shows what was read there earlier' : 'is not on the list of what may be used in Clean room';
  return why && `Clean room is on: "${tool.title}" ${why}, so it is not done. Only the person switches to Deep, in the title bar of File Lens.`;
}
/** Every tool is run through here, whoever asks: the command line, an AI, "All tools". What was begun in Deep isn't handed out any more once Clean room is on. */
export async function runTool(tool: AnyTool, args: Args, progress: (message: string) => void = () => {}, clean = cleanRoomOn()): Promise<unknown> {
  const no = clean && refusedInCleanRoom(tool, args); if (no) throw new Error(no);
  const heldBack = () => !clean && cleanRoomOn() && !!refusedInCleanRoom(tool, args);
  try { const answer = await tool.run(args, (message) => { if (clean || !cleanRoomOn()) progress(message); }); if (!heldBack()) return answer; } catch (err) { if (!heldBack()) throw err; }
  throw new Error(`Clean room was turned on while "${tool.title}" was running, so its answer is not given. Only the person switches to Deep, in the title bar of File Lens.`);
}
