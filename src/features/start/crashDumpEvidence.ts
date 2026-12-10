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
import type { CoreDump } from '../../core/coreDump';

/** Evidence for a crash dump: the reason, the crashing thread's call chain, the process. */
export function crashDumpEvidence(target: TargetRef, c: CoreDump): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'crash-dump', obs, src, conf);
  const out: Evidence[] = [ev(c.summary, 'signal record and registers in the dump', 'derived')];
  if (c.process.args) out.push(ev(`Command line: ${c.process.args}`, 'process info (NT_PRPSINFO)'));
  if (c.signal.number) out.push(ev(`Signal ${c.signal.number} (${c.signal.name ?? '?'}): ${c.signal.reason ?? ''}${c.signal.address !== undefined ? `, address 0x${c.signal.address.toString(16)}` : ''}${c.signal.senderPid ? `, sent by process ${c.signal.senderPid}` : ''}`, 'signal info (NT_SIGINFO)'));
  const t = c.threads[0];
  if (t) out.push(ev(`Call chain of thread ${t.tid}: ${t.frames.map((f) => f.symbol ?? `0x${f.pc.toString(16)}`).join(' ← ')}`, 'File Lens unwinder (DWARF call-frame tables, frame pointers)', 'derived'));
  out.push(ev(`${c.threads.length} thread(s), ${c.mappings.length} mapped file ranges, ${c.segments.length} memory segments (${c.segments.reduce((n, s) => n + s.saved, 0).toLocaleString()} bytes saved)`, 'program headers and NT_FILE'));
  return out;
}
