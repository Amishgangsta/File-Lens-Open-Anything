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
 * Smali for one method at a time. Producing Smali for every method up front used over
 * 1 GB on large apps (removed in dc067d8), so File Lens keeps each DEX file's bytes
 * (outside the report, so exports stay small) and disassembles a method when asked.
 */
import { readDexHeaderTables } from './decodeDex';
import { disassembleCodeItem, type DexDisassembleContext } from './disassembleDex';

const dexBytes = new Map<string, ArrayBuffer>();
const contexts = new Map<string, DexDisassembleContext>();

export function clearDexBytes() {
  dexBytes.clear();
  contexts.clear();
}

export function registerDexBytes(fileName: string, buffer: ArrayBuffer) {
  dexBytes.set(fileName, buffer);
  contexts.delete(fileName);
}

export function hasDexBytes(fileName: string): boolean {
  return dexBytes.has(fileName);
}

/** Smali lines for the method whose code item starts at codeOffset in the named DEX file. */
export function smaliFor(fileName: string, codeOffset: number): string[] {
  if (!codeOffset) return [];
  let ctx = contexts.get(fileName);
  if (!ctx) {
    const buf = dexBytes.get(fileName);
    if (!buf) throw new Error(`The bytes of ${fileName} are not loaded; open the APK again.`);
    const view = new DataView(buf);
    ctx = { view, ...readDexHeaderTables(view) };
    contexts.set(fileName, ctx);
  }
  return disassembleCodeItem(ctx, codeOffset);
}
