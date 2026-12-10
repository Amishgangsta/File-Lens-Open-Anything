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
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { V8CacheReport } from '../../core/v8cache';

/** Evidence for V8 code caches. */
export function v8CacheEvidence(target: TargetRef, r: V8CacheReport): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'v8cache', obs, src, conf);
  const hx = (n: number) => '0x' + n.toString(16).padStart(8, '0');
  const out: Evidence[] = [];
  if (r.url) out.push(ev(`Chromium code cache entry for ${r.url}`, 'cache entry key'));
  out.push(ev(`V8 code cache: source was ${r.sourceLength.toLocaleString()} characters${r.wrapped ? ', compiled as a function body' : ''}${r.module ? ', an ES module' : ''}; payload ${r.payloadLength.toLocaleString()} bytes`, `header at byte ${r.v8Offset}: source hash ${hx(r.sourceHash)}, payload length`));
  if (r.version?.length) for (const v of r.version) out.push(ev(`Made by V8 ${v.v8} (${v.usedBy})`, `version hash ${hx(r.versionHash)} = V8's Version::Hash() for ${v.v8} (${v.scheme})`, 'derived'));
  else out.push(ev(`V8 version not identified (version hash ${hx(r.versionHash)})`, 'compared with every V8 version used by a Node or Electron release', 'derived'));
  out.push(ev(`Build fingerprint: ${r.externalReferences} external references, flags hash ${hx(r.flagHash)}${r.readOnlyChecksum !== undefined ? `, read-only snapshot ${hx(r.readOnlyChecksum)}` : ''}`, 'header words (a cache only loads in the exact same build)'));
  const by = (k: string) => r.strings.filter((s) => s.kind === k);
  const short = (t: string) => (t.length > 120 ? `${t.slice(0, 117)}… (${t.length.toLocaleString()} characters)` : t);
  if (by('url').length) out.push(ev(`URLs inside: ${[...new Set(by('url').map((s) => short(s.text)))].slice(0, 20).join(', ')}`, 'strings stored in the payload'));
  if (by('path').length) out.push(ev(`Paths inside: ${[...new Set(by('path').map((s) => s.text))].slice(0, 20).join(', ')}`, 'strings stored in the payload'));
  for (const s of r.secrets) out.push(ev(`${s.label}: ${s.match}`, 'secrets scan of the stored strings', 'derived'));
  return out;
}
