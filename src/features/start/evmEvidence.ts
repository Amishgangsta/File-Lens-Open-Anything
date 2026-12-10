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
import type { EvmReport } from '../../core/evm';

/** Evidence for Ethereum contract bytecode. */
export function evmEvidence(target: TargetRef, r: EvmReport): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'evm', obs, src, conf);
  const out: Evidence[] = [ev(`${r.library ? 'Solidity library, ' : ''}${r.kind}, ${r.bytes} bytes`, r.kind === 'deploy code' ? 'CODECOPY … RETURN copying out the runtime' : 'bytecode start', 'derived')];
  if (r.metadata?.compiler) out.push(ev(`Compiler: ${r.metadata.compiler}`, 'CBOR metadata at the end of the code'));
  if (r.metadata?.ipfs) out.push(ev(`Source metadata on IPFS: ${r.metadata.ipfs}`, 'CBOR metadata: ipfs'));
  if (r.metadata?.swarm) out.push(ev(`Source metadata on Swarm: ${r.metadata.swarm}`, 'CBOR metadata: bzzr'));
  for (const f of r.functions) out.push(ev(`Function 0x${f.selector}${f.name ? ` = ${f.name}` : ''}, starts at ${f.target}${f.payable === false ? ', refuses payments' : f.payable ? ', accepts payments' : ''}`, 'dispatcher: PUSH4 selector, EQ, PUSH target, JUMPI', 'derived'));
  for (const e of r.events) out.push(ev(`Emits ${e.name}`, `event topic 0x${e.topic} (PUSH32)`, 'derived'));
  for (const c of r.callsOut) out.push(ev(`Calls ${c.name} on another contract`, `selector 0x${c.selector}`, 'derived'));
  for (const f of r.features) out.push(ev(`Uses ${f}`, 'instruction present'));
  return out;
}
