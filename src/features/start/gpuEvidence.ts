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
import type { GpuReport } from '../../core/gpu';

/** Evidence for GPU code (CUDA / HIP). */
export function gpuEvidence(target: TargetRef, r: GpuReport): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'gpu', obs, src, conf);
  const out: Evidence[] = [];
  const vend = r.vendors.map((v) => (v === 'nvidia' ? 'NVIDIA (CUDA)' : 'AMD (HIP/ROCm)')).join(' and ');
  if (!r.objects.length) return [ev('No GPU code found', r.notes[0] ?? 'GPU sections checked')];
  out.push(ev(`${vend} GPU code: ${r.kernels.length} kernels in ${r.objects.length} code objects`, r.regions.map((x) => `${x.where} at byte ${x.offset}: ${x.format}`).join('; ') || r.container));
  if (r.targets.length) out.push(ev(`Built for GPU targets: ${r.targets.join(', ')}`, 'code object headers (CUBIN e_flags, AMDGPU metadata amdhsa.target, fat binary entries)'));
  const ptx = [...new Set(r.objects.filter((o) => o.kind === 'ptx').map((o) => o.target))];
  if (ptx.length) out.push(ev(`Carries PTX for ${ptx.join(', ')} (can be compiled for newer NVIDIA GPUs when the program runs)`, 'fat binary PTX entries'));
  const cuda = [...new Set(r.objects.map((o) => o.toolkit).filter(Boolean))], isa = [...new Set(r.objects.map((o) => o.ptxVersion).filter(Boolean))];
  if (cuda.length || isa.length) out.push(ev(`Made with ${[cuda.length ? `CUDA ${cuda.join(', ')}` : '', isa.length ? `PTX ISA ${isa.join(', ')}` : ''].filter(Boolean).join(' · ')}`, 'CUBIN .nv.info CUDA API version and PTX .version'));
  const cov = [...new Set(r.objects.map((o) => o.codeObjectVersion).filter(Boolean))];
  if (cov.length) out.push(ev(`AMDGPU code object version ${cov.join(', ')}`, 'ELF ABI version of the AMDGPU objects'));
  const names = r.kernels.slice(0, 25).map((k) => k.demangled);
  if (names.length) out.push(ev(`Kernels: ${names.join('; ')}${r.kernels.length > 25 ? `; and ${r.kernels.length - 25} more` : ''}`, 'CUBIN symbols with STO_CUDA_ENTRY, PTX .entry lines, AMDGPU metadata amdhsa.kernels'));
  const failed = r.objects.filter((o) => !o.decoded);
  if (failed.length) out.push(ev(`${failed.length} code object(s) not read: ${[...new Set(failed.map((o) => o.error ?? o.kind))].join('; ')}`, 'GPU code reader', 'derived'));
  return out;
}
