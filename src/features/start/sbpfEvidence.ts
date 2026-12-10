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
import type { SbpfReport } from '../../core/sbpf';

/** Evidence for Solana programs and Linux kernel eBPF objects. */
export function sbpfEvidence(target: TargetRef, r: SbpfReport): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'sbpf', obs, src, conf);
  const out: Evidence[] = [
    ev(`${r.kind === 'solana' ? 'Solana program' : 'Linux kernel eBPF object'}, ${r.version} (${r.versionNote})`, `ELF machine ${r.machine}, e_flags 0x${r.flags.toString(16)}`),
    ev(`${r.instructionCount.toLocaleString()} instructions, ${r.functions.length} functions${r.unknownInstructions ? `, ${r.unknownInstructions} did not decode` : ''}`, 'decoded .text (call targets, symbols, function pointers)', 'derived'),
  ];
  if (r.framework) out.push(ev(`Built with ${r.framework}`, 'crate paths and strings in the file', 'derived'));
  for (const c of r.crates) out.push(ev(`Rust crate ${c.name} ${c.version}`, 'build path left in the file'));
  for (const s of r.syscalls) out.push(ev(`Uses ${s.name}${s.what ? ` (${s.what})` : ''}${s.calls ? `, called from ${s.calls} place${s.calls === 1 ? '' : 's'}` : ''}`, r.kind === 'solana' ? 'R_BPF_64_32 relocation / syscall hash at call instructions' : 'helper number at call instructions', 'derived'));
  if (r.instructionNames.length) out.push(ev(`Handles ${r.instructionNames.length} instructions: ${r.instructionNames.join(', ')}`, '"Instruction: …" log text passed to sol_log_', 'derived'));
  if (r.securityTxt) out.push(ev(`security.txt: ${Object.entries(r.securityTxt).filter(([, v]) => v).map(([k, v]) => `${k} = ${v}`).join('; ')}`, 'BEGIN/END SECURITY.TXT V1 block'));
  if (r.sourceFiles.length) out.push(ev(`Source files named in panic locations: ${r.sourceFiles.filter((f) => !/^(library|\/)/.test(f)).join(', ')}`, 'Rust panic Location records (file, line, column)', 'derived'));
  if (r.license) out.push(ev(`License: ${r.license}`, 'license section'));
  for (const s of r.programSections) out.push(ev(`Program section ${s}`, 'executable section of the object file'));
  return out;
}
