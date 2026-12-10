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
import type { KernelModule } from '../../core/kernelModule';

/** Evidence for a Linux kernel module. */
export function kernelModuleEvidence(target: TargetRef, r: KernelModule): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'kernel-module', obs, src, conf);
  const out: Evidence[] = [];
  out.push(ev(`Kernel module ${r.name ?? '(no name)'}${r.description ? `: ${r.description}` : ''}`, '.modinfo / .gnu.linkonce.this_module'));
  if (r.vermagic) out.push(ev(`Built for kernel ${r.vermagic.trim()}`, '.modinfo vermagic'));
  if (r.license) out.push(ev(`Licence: ${r.license}`, '.modinfo license'));
  if (r.authors.length) out.push(ev(`Author: ${r.authors.join('; ')}`, '.modinfo author'));
  if (r.depends.length) out.push(ev(`Needs modules: ${r.depends.join(', ')}`, '.modinfo depends'));
  if (r.importNs.length) out.push(ev(`Imports symbol namespaces: ${r.importNs.join(', ')}`, '.modinfo import_ns'));
  if (r.params.length) out.push(ev(`${r.params.length} parameters: ${r.params.slice(0, 30).map((p) => `${p.name}${p.type ? ` (${p.type})` : ''}`).join(', ')}`, '.modinfo parm/parmtype'));
  if (r.aliases.length) out.push(ev(`Binds to ${r.aliases.length} device ids (aliases)`, '.modinfo alias'));
  if (r.firmware.length) out.push(ev(`Loads firmware files: ${r.firmware.slice(0, 30).join(', ')}`, '.modinfo firmware'));
  if (r.exports.length) out.push(ev(`Exports ${r.exports.length} symbols to other modules (${r.exports.filter((e) => e.gpl).length} GPL-only)`, '__ksymtab / __ksymtab_gpl'));
  if (r.imports.length) out.push(ev(`Uses ${r.imports.length} kernel symbols with version CRCs`, '__version_ext_* / __versions'));
  if (r.init || r.exit) out.push(ev(`Start function ${r.init ?? 'none'}, stop function ${r.exit ?? 'none'}`, 'init_module / cleanup_module aliases in the symbol table'));
  out.push(r.signature
    ? ev(`Signed (${r.signature.idType}${r.signature.hash ? `, ${r.signature.hash}` : ''}) by "${r.signature.signer ?? '?'}", key ${r.signature.keyId ?? '?'}`, 'appended module signature (not checked against the kernel keyring)')
    : ev('Not signed: kernels with module signature enforcement (Secure Boot) refuse to load it', 'no "~Module signature appended~" trailer', 'derived'));
  return out;
}
