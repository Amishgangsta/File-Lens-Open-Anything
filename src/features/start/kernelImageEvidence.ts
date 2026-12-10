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
import type { KernelImage } from '../../core/kernelImage';

/** Evidence for a Linux kernel image or build configuration. */
export function kernelImageEvidence(target: TargetRef, r: KernelImage): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'kernel-image', obs, src, conf);
  const out: Evidence[] = [ev(`Format: ${r.format}${r.arch ? ` for ${r.arch}` : ''}${r.compression ? `, ${r.compression}-compressed` : ''}`, 'image header and magic bytes', 'derived')];
  const b = r.banner;
  if (b) {
    out.push(ev(`Linux ${b.version}${b.build ? ` build ${b.build}` : ''}${b.date ? `, built ${b.date}` : ''}`, '"Linux version" banner inside the kernel'));
    if (b.builder) out.push(ev(`Built by ${b.builder}`, 'banner'));
    if (b.compiler) out.push(ev(`Compiler: ${b.compiler}${b.linker ? `; linker: ${b.linker}` : ''}`, 'banner'));
  }
  for (const [k, v] of r.facts) if (/UEFI|Upstream|Boot protocol/.test(k)) out.push(ev(`${k}: ${v}`, 'image header'));
  const c = r.config;
  if (c) {
    out.push(ev(`Build config${c.header ? ` (${c.header})` : ''}: ${c.counts.y} built in, ${c.counts.m} as modules, ${c.counts.off} off, ${c.counts.value} values`, c.source));
    const weak = c.security.filter((x) => x.good === false);
    if (weak.length) out.push(ev(`Security settings off or weak: ${weak.map((x) => `${x.label} (${x.option}=${x.value})`).join('; ')}`, c.source, 'derived'));
    const good = c.security.filter((x) => x.good && x.value === 'y');
    if (good.length) out.push(ev(`Security settings on: ${good.map((x) => x.label).join(', ')}`, c.source, 'derived'));
  }
  for (const n of r.notes) out.push(ev(n, 'kernel image reader', 'derived'));
  return out;
}
