// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// Free to use, copy, change and share, including commercially,
// as long as this copyright notice and the MIT license are kept.
// See the LICENSE file.
// ============================================================
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { ModelReport } from '../../core/model';

/** Evidence for AI model files. */
export function modelEvidence(target: TargetRef, r: ModelReport): Evidence[] {
  const ev = (obs: string, src: string, conf: 'observed' | 'derived' = 'observed') => makeEvidence(target, 'model', obs, src, conf);
  const out: Evidence[] = [];
  const fmt = r.format === 'gguf' ? `GGUF v${r.version}` : r.format === 'safetensors' ? 'safetensors' : 'safetensors shard index';
  out.push(ev(`${fmt} model${r.architecture ? `: ${r.architecture}` : ''}${r.name ? ` (${r.name})` : ''}`, r.format === 'gguf' ? 'GGUF header: general.architecture, general.name' : 'header tensor names', r.format === 'gguf' ? 'observed' : 'derived'));
  for (const [k, v] of r.summary) if (!/^(Name|Architecture)$/.test(k)) out.push(ev(`${k}: ${v}`, r.format === 'gguf' ? 'GGUF metadata' : 'safetensors header', /Parameters|family|Layers/.test(k) ? 'derived' : 'observed'));
  if (r.tensors.length && r.format !== 'safetensors-index') out.push(ev(`${r.tensors.length} weight tensors: ${r.byType.map((x) => `${x.type} ×${x.tensors}`).join(', ')}`, 'tensor table in the header'));
  if (r.tokenizer) out.push(ev(`Tokenizer ${r.tokenizer.model ?? ''}: ${r.tokenizer.tokens?.toLocaleString() ?? '?'} tokens${r.tokenizer.special.length ? `; ${r.tokenizer.special.map(([a, b]) => `${a} ${b}`).join(', ')}` : ''}${r.tokenizer.chatTemplate ? '; has a chat template' : ''}`, 'tokenizer.* metadata'));
  if (r.shards) out.push(ev(`Shards: ${r.shards.map((s) => `${s.file} (${s.tensors} tensors)`).join(', ')}`, 'weight_map of the index'));
  for (const c of r.checks) out.push(ev(`${c.ok ? 'Check passed' : 'Check failed'}: ${c.text}`, 'tensor byte ranges compared with shapes, types and the file size', 'derived'));
  return out;
}
