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
 * Plug-ins (idea from Autopsy's ingest modules). Each plug-in says which targets it handles and
 * returns evidence. Adding a target to a case runs every plug-in that fits; recipes run a chosen list.
 */
import type { Evidence, TargetRef } from './evidence';

export type PluginTarget = {
  ref: TargetRef;
  /** Read-only copy inside the case. Plug-ins read this, never the original. */
  casePath: string;
  /** First bytes of the file, for quick type checks. */
  head: Buffer;
};

export type PluginContext = {
  /** Settings from a recipe step, if any. */
  settings: Record<string, unknown>;
  /** Folder a plug-in may write derived files into (e.g. decompiled source). */
  workDir: string;
};

export type PluginResult = { evidence: Evidence[]; summary: string; skipped?: string };

export type Plugin = {
  id: string;
  name: string;
  version: string;
  /** One plain sentence for the report section. */
  describes: string;
  /** Run automatically on intake (true) or only when a recipe asks for it (false). */
  auto: boolean;
  handles(t: PluginTarget): boolean;
  run(t: PluginTarget, ctx: PluginContext): Promise<PluginResult>;
};

const registry = new Map<string, Plugin>();

export function register(p: Plugin): void {
  if (registry.has(p.id)) throw new Error(`plug-in ${p.id} registered twice`);
  registry.set(p.id, p);
}

export function getPlugin(id: string): Plugin | undefined { return registry.get(id); }
export function allPlugins(): Plugin[] { return [...registry.values()]; }
