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
 * Custody log: append-only JSON lines. Each entry stores the SHA-256 of the previous entry and its
 * own hash, so editing, removing or reordering any line breaks the chain and `verify` reports where.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { userInfo, hostname } from 'node:os';
import { sha256Text } from './hash';
import { DEEP_LENS_VERSION } from './evidence';

export type CustodyEntry = {
  seq: number;
  at: string;
  who: string;
  tool: string;
  action: string;
  detail: Record<string, unknown>;
  prev: string;
  hash: string;
};

const GENESIS = '0'.repeat(64);

function entryHash(e: Omit<CustodyEntry, 'hash'>): string {
  return sha256Text(JSON.stringify([e.seq, e.at, e.who, e.tool, e.action, e.detail, e.prev]));
}

export function readCustody(path: string): CustodyEntry[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

export function appendCustody(path: string, action: string, detail: Record<string, unknown>): CustodyEntry {
  const all = readCustody(path);
  const last = all[all.length - 1];
  const base = {
    seq: all.length + 1,
    at: new Date().toISOString(),
    who: `${userInfo().username}@${hostname()}`,
    tool: `Deep Lens ${DEEP_LENS_VERSION}`,
    action,
    detail,
    prev: last ? last.hash : GENESIS,
  };
  const entry: CustodyEntry = { ...base, hash: entryHash(base) };
  appendFileSync(path, JSON.stringify(entry) + '\n');
  return entry;
}

export type CustodyCheck = { ok: boolean; entries: number; problem?: string };

export function verifyCustody(path: string): CustodyCheck {
  let lines: string[];
  try { lines = readFileSync(path, 'utf8').split('\n').filter(Boolean); }
  catch { return { ok: false, entries: 0, problem: 'custody log missing' }; }
  let prev = GENESIS;
  for (let i = 0; i < lines.length; i++) {
    let e: CustodyEntry;
    try { e = JSON.parse(lines[i]); } catch { return { ok: false, entries: lines.length, problem: `line ${i + 1} is not valid JSON` }; }
    if (e.seq !== i + 1) return { ok: false, entries: lines.length, problem: `line ${i + 1}: sequence ${e.seq}, expected ${i + 1}` };
    if (e.prev !== prev) return { ok: false, entries: lines.length, problem: `line ${i + 1}: chain broken (previous hash does not match)` };
    const { hash, ...rest } = e;
    if (entryHash(rest) !== hash) return { ok: false, entries: lines.length, problem: `line ${i + 1}: content changed after it was written` };
    prev = hash;
  }
  return { ok: true, entries: lines.length };
}
