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
 * AI model files, read from their headers only (weights are never loaded, nothing is run):
 *  - GGUF v1–v3 (llama.cpp, Ollama, LM Studio): every metadata key, the architecture settings, the tokenizer
 *    (vocabulary size, special tokens, chat template) and every tensor with shape, type, byte range and size.
 *  - safetensors (Hugging Face): the JSON header (dtype, shape, byte range per tensor) and __metadata__, plus
 *    sharded index files (model.safetensors.index.json).
 * The tensor byte ranges are checked against the file: each tensor's size follows from its shape and type, the
 * tensors must not overlap, and together they must fill the data area exactly.
 */

export class NeedMoreBytes extends Error { constructor(public bytes: number) { super(`The header needs the first ${bytes.toLocaleString()} bytes`); } }

export interface ModelTensor { name: string; shape: number[]; type: string; offset: number; bytes?: number; params: number; file?: string }
export interface ModelCheck { ok: boolean; text: string }
export interface ModelReport {
  format: 'gguf' | 'safetensors' | 'safetensors-index';
  version?: number;
  architecture?: string;
  name?: string;
  summary: [string, string][];
  metadata: { key: string; type: string; value: string; count?: number }[];
  tokenizer?: { model?: string; tokens?: number; special: [string, string][]; chatTemplate?: string; preview: string[] };
  tensors: ModelTensor[];
  params: number;
  byType: { type: string; tensors: number; params: number; bytes: number }[];
  layers?: number;
  dataStart: number;
  checks: ModelCheck[];
  shards?: { file: string; tensors: number }[];
  notes: string[];
}

// ggml tensor types: [name, elements per block, bytes per block]
const GGML: Record<number, [string, number, number]> = {
  0: ['F32', 1, 4], 1: ['F16', 1, 2], 2: ['Q4_0', 32, 18], 3: ['Q4_1', 32, 20], 6: ['Q5_0', 32, 22], 7: ['Q5_1', 32, 24],
  8: ['Q8_0', 32, 34], 9: ['Q8_1', 32, 36], 10: ['Q2_K', 256, 84], 11: ['Q3_K', 256, 110], 12: ['Q4_K', 256, 144],
  13: ['Q5_K', 256, 176], 14: ['Q6_K', 256, 210], 15: ['Q8_K', 256, 292], 16: ['IQ2_XXS', 256, 66], 17: ['IQ2_XS', 256, 74],
  18: ['IQ3_XXS', 256, 98], 19: ['IQ1_S', 256, 50], 20: ['IQ4_NL', 32, 18], 21: ['IQ3_S', 256, 110], 22: ['IQ2_S', 256, 82],
  23: ['IQ4_XS', 256, 136], 24: ['I8', 1, 1], 25: ['I16', 1, 2], 26: ['I32', 1, 4], 27: ['I64', 1, 8], 28: ['F64', 1, 8],
  29: ['IQ1_M', 256, 56], 30: ['BF16', 1, 2], 34: ['TQ1_0', 256, 54], 35: ['TQ2_0', 256, 66], 39: ['MXFP4', 32, 17],
};
// general.file_type (llama_ftype)
const FTYPE: Record<number, string> = {
  0: 'all F32', 1: 'mostly F16', 2: 'mostly Q4_0', 3: 'mostly Q4_1', 7: 'mostly Q8_0', 8: 'mostly Q5_0', 9: 'mostly Q5_1',
  10: 'mostly Q2_K', 11: 'mostly Q3_K_S', 12: 'mostly Q3_K_M', 13: 'mostly Q3_K_L', 14: 'mostly Q4_K_S', 15: 'mostly Q4_K_M',
  16: 'mostly Q5_K_S', 17: 'mostly Q5_K_M', 18: 'mostly Q6_K', 19: 'mostly IQ2_XXS', 20: 'mostly IQ2_XS', 21: 'mostly Q2_K_S',
  22: 'mostly IQ3_XS', 23: 'mostly IQ3_XXS', 24: 'mostly IQ1_S', 25: 'mostly IQ4_NL', 26: 'mostly IQ3_S', 27: 'mostly IQ3_M',
  28: 'mostly IQ2_S', 29: 'mostly IQ2_M', 30: 'mostly IQ4_XS', 31: 'mostly IQ1_M', 32: 'mostly BF16', 36: 'mostly TQ1_0',
  37: 'mostly TQ2_0', 38: 'mostly MXFP4',
};
// safetensors dtypes: bits per element
const ST_BITS: Record<string, number> = {
  BOOL: 8, U8: 8, I8: 8, F8_E5M2: 8, F8_E4M3: 8, F8_E8M0: 8, I16: 16, U16: 16, F16: 16, BF16: 16, I32: 32, U32: 32, F32: 32,
  F64: 64, I64: 64, U64: 64, F4: 4, F6_E2M3: 6, F6_E3M2: 6,
};

const prod = (s: number[]) => s.reduce((a, x) => a * x, 1);
const layerOf = (name: string) => { const m = /(?:^|\.)(?:blk|layers?|h|blocks?|block)\.(\d+)\./.exec(name); return m ? Number(m[1]) : -1; };
const fmtNum = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} billion` : n >= 1e6 ? `${(n / 1e6).toFixed(2)} million` : n.toLocaleString());

function totals(tensors: ModelTensor[]) {
  const by = new Map<string, { type: string; tensors: number; params: number; bytes: number }>();
  for (const t of tensors) {
    const e = by.get(t.type) ?? { type: t.type, tensors: 0, params: 0, bytes: 0 };
    e.tensors++; e.params += t.params; e.bytes += t.bytes ?? 0; by.set(t.type, e);
  }
  const layers = Math.max(-1, ...tensors.map((t) => layerOf(t.name))) + 1;
  return { params: tensors.reduce((a, t) => a + t.params, 0), byType: [...by.values()].sort((a, b) => b.bytes - a.bytes), layers: layers || undefined };
}

/** Checks that tensor byte ranges do not overlap and exactly fill [start, end) (allowing alignment padding). */
function rangeChecks(tensors: ModelTensor[], start: number, end: number, align: number): ModelCheck[] {
  const out: ModelCheck[] = [];
  const known = tensors.filter((t) => t.bytes !== undefined).sort((a, b) => a.offset - b.offset);
  if (known.length < tensors.length) out.push({ ok: false, text: `${tensors.length - known.length} tensors have a type whose size File Lens does not know` });
  let pos = start, gaps = 0, overlaps = 0;
  for (const t of known) {
    if (t.offset < pos) overlaps++;
    else if (t.offset - pos >= align) gaps++;
    pos = Math.max(pos, t.offset + (t.bytes ?? 0));
  }
  out.push({ ok: overlaps === 0, text: overlaps ? `${overlaps} tensors overlap another tensor` : 'No tensors overlap' });
  out.push({ ok: gaps === 0, text: gaps ? `${gaps} unexplained gaps between tensors` : 'Tensors follow each other with no unexplained gaps' });
  const tail = end - pos;
  out.push({ ok: tail >= 0 && tail < align, text: tail < 0 ? `The tensors need ${(-tail).toLocaleString()} bytes more than the file has (file cut short)` : tail < align ? 'The tensor data ends at the end of the file' : `${tail.toLocaleString()} bytes after the last tensor are not part of any tensor` });
  return out;
}

// ── GGUF ──────────────────────────────────────────────────────────────────

type GVal = number | bigint | boolean | string | GVal[];
const GTYPE = ['u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'f32', 'bool', 'string', 'array', 'u64', 'i64', 'f64'];

export function readGguf(b: Uint8Array, fileSize = b.length): ModelReport {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'GGUF') throw new Error('Not a GGUF file');
  const version = dv.getUint32(4, true);
  if (version > 0xffff) throw new Error('Big-endian GGUF is not supported');
  let i = 8;
  const need = (n: number) => { if (i + n > b.length) throw new NeedMoreBytes(Math.min(fileSize, Math.max(b.length * 2, i + n + 1024 * 1024))); };
  const u32 = () => { need(4); const v = dv.getUint32(i, true); i += 4; return v; };
  const u64 = () => { need(8); const v = Number(dv.getBigUint64(i, true)); i += 8; return v; };
  const count = () => (version === 1 ? u32() : u64());
  const str = () => { const n = count(); need(n); const s = new TextDecoder().decode(b.subarray(i, i + n)); i += n; return s; };
  const scalar = (t: number): GVal => {
    switch (t) {
      case 0: need(1); return b[i++];
      case 1: need(1); return dv.getInt8(i++);
      case 2: { need(2); const v = dv.getUint16(i, true); i += 2; return v; }
      case 3: { need(2); const v = dv.getInt16(i, true); i += 2; return v; }
      case 4: return u32();
      case 5: { need(4); const v = dv.getInt32(i, true); i += 4; return v; }
      case 6: { need(4); const v = dv.getFloat32(i, true); i += 4; return v; }
      case 7: need(1); return b[i++] !== 0;
      case 8: return str();
      case 10: return u64();
      case 11: { need(8); const v = Number(dv.getBigInt64(i, true)); i += 8; return v; }
      case 12: { need(8); const v = dv.getFloat64(i, true); i += 8; return v; }
      default: throw new Error(`Unknown GGUF value type ${t}`);
    }
  };
  const value = (t: number): GVal => {
    if (t !== 9) return scalar(t);
    const et = u32(), n = count();
    if (et === 9) { const out: GVal[] = []; for (let k = 0; k < n; k++) out.push(value(9)); return out; }
    const out: GVal[] = new Array(n);
    for (let k = 0; k < n; k++) out[k] = scalar(et);
    return out;
  };
  const nTensors = count(), nKv = count();
  const kv = new Map<string, GVal>();
  const metadata: ModelReport['metadata'] = [];
  for (let k = 0; k < nKv; k++) {
    const key = str(), t = u32();
    const v = value(t);
    kv.set(key, v);
    let type = GTYPE[t] ?? String(t), shown: string, cnt: number | undefined;
    if (Array.isArray(v)) {
      cnt = v.length; const el = (v as GVal[]).slice(0, 8).map((x) => (typeof x === 'string' ? JSON.stringify(x) : String(x)));
      type = `array of ${v.length.toLocaleString()}`; shown = `[${el.join(', ')}${v.length > 8 ? ', …' : ''}]`;
    } else shown = typeof v === 'string' ? (v.length > 400 ? v.slice(0, 400) + ` … (${v.length.toLocaleString()} characters)` : v) : String(v);
    metadata.push({ key, type, value: shown, count: cnt });
  }
  const tensors: ModelTensor[] = [];
  for (let k = 0; k < nTensors; k++) {
    const name = str(), nd = u32(); const shape: number[] = [];
    for (let d = 0; d < nd; d++) shape.push(u64());
    const ty = u32(), off = u64();
    const g = GGML[ty], params = prod(shape);
    tensors.push({ name, shape, type: g?.[0] ?? `type ${ty}`, offset: off, params, bytes: g ? (params / g[1]) * g[2] : undefined });
  }
  const align = Number(kv.get('general.alignment') ?? 32) || 32;
  const dataStart = Math.ceil(i / align) * align;
  for (const t of tensors) t.offset += dataStart;
  const arch = typeof kv.get('general.architecture') === 'string' ? (kv.get('general.architecture') as string) : undefined;
  const g = (k: string) => kv.get(arch ? `${arch}.${k}` : k);
  const tok = kv.get('tokenizer.ggml.tokens') as string[] | undefined;
  const special: [string, string][] = [];
  for (const [label, key] of [['Start (BOS)', 'bos'], ['End (EOS)', 'eos'], ['End of turn (EOT)', 'eot'], ['Padding', 'padding'], ['Unknown', 'unknown'], ['Separator', 'seperator']]) {
    const id = kv.get(`tokenizer.ggml.${key}_token_id`);
    if (typeof id === 'number' && id !== 0xffffffff && id !== -1) special.push([label, `${id}${tok?.[id] !== undefined ? ` = ${JSON.stringify(tok[id])}` : ''}`]);
  }
  const tpl = kv.get('tokenizer.chat_template');
  const tokenizer = kv.has('tokenizer.ggml.model') || tok ? {
    model: kv.get('tokenizer.ggml.model') as string | undefined, tokens: tok?.length, special,
    chatTemplate: typeof tpl === 'string' ? tpl : undefined, preview: (tok ?? []).slice(0, 40),
  } : undefined;
  const t = totals(tensors);
  const ft = kv.get('general.file_type');
  const summary: [string, string][] = [];
  const add = (label: string, v: GVal | undefined, f: (x: GVal) => string = String) => { if (v !== undefined) summary.push([label, f(v)]); };
  add('Name', kv.get('general.name')); add('Architecture', arch); add('Size label', kv.get('general.size_label'));
  add('Organization', kv.get('general.organization')); add('Fine-tune', kv.get('general.finetune'));
  add('Weights', ft, (x) => FTYPE[Number(x)] ?? `file type ${x}`); add('License', kv.get('general.license'));
  add('Quantized by', kv.get('general.quantized_by')); add('Context length', g('context_length'), (x) => Number(x).toLocaleString() + ' tokens');
  add('Embedding size', g('embedding_length')); add('Layers (blocks)', g('block_count')); add('Feed-forward size', g('feed_forward_length'));
  add('Attention heads', g('attention.head_count')); add('Key/value heads', g('attention.head_count_kv'));
  add('Experts', g('expert_count')); add('Experts used per token', g('expert_used_count')); add('RoPE base', g('rope.freq_base'));
  add('Vision/audio projector', kv.get('clip.projector_type'));
  if (kv.has('split.count')) add('Split file', `${Number(kv.get('split.no')) + 1} of ${kv.get('split.count')} (${kv.get('split.tensors.count')} tensors in all)`);
  for (const k of ['general.source.url', 'general.url', 'general.repo_url', 'general.source.huggingface.repository']) add('Source', kv.get(k));
  summary.push(['Parameters', `${fmtNum(t.params)} (${t.params.toLocaleString()})`]);
  const checks = rangeChecks(tensors, dataStart, fileSize, align);
  const notes = kv.has('split.count') && Number(kv.get('split.count')) > 1 ? ['This is one part of a split model; the other parts hold the remaining tensors.'] : [];
  return { format: 'gguf', version, architecture: arch, name: kv.get('general.name') as string | undefined, summary, metadata, tokenizer, tensors, params: t.params, byType: t.byType, layers: t.layers, dataStart, checks, notes };
}

// ── safetensors ───────────────────────────────────────────────────────────

/** Guesses the model family from tensor names (safetensors has no architecture field). */
function guessFamily(names: string[]): string | undefined {
  const has = (re: RegExp) => names.some((n) => re.test(n));
  if (has(/^(model\.)?language_model\./) && has(/vision/)) return 'vision-language model';
  if (has(/transformer\.h\.\d+\.attn\.c_attn/)) return 'GPT-2 style';
  if (has(/(^|\.)encoder\.layer\.\d+\.attention\.self\.query/)) return 'BERT style encoder';
  if (has(/model\.layers\.\d+\.self_attn\.q_proj/)) return has(/block_sparse_moe|mlp\.experts/) ? 'Llama/Mistral style (mixture of experts)' : 'Llama/Mistral/Qwen style decoder';
  if (has(/down_blocks|up_blocks/) && has(/unet|conv_in/)) return 'diffusion UNet';
  if (has(/^(model\.)?(decoder|encoder)\.layers\.\d+/)) return 'encoder-decoder transformer';
  return undefined;
}

export function readSafetensors(b: Uint8Array, fileSize = b.length): ModelReport {
  if (b.length < 8) throw new NeedMoreBytes(8);
  const n = Number(new DataView(b.buffer, b.byteOffset, 8).getBigUint64(0, true));
  if (n <= 0 || n > 100 * 1024 * 1024 || 8 + n > fileSize) throw new Error('Not a safetensors file (header length is not possible)');
  if (8 + n > b.length) throw new NeedMoreBytes(8 + n);
  const head = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))) as Record<string, { dtype: string; shape: number[]; data_offsets: [number, number] } | Record<string, string>>;
  const meta = (head.__metadata__ ?? {}) as Record<string, string>;
  const dataStart = 8 + n;
  const tensors: ModelTensor[] = [];
  const checks: ModelCheck[] = [];
  let sizeErrors = 0;
  for (const [name, v] of Object.entries(head)) {
    if (name === '__metadata__') continue;
    const t = v as { dtype: string; shape: number[]; data_offsets: [number, number] };
    const params = prod(t.shape), bits = ST_BITS[t.dtype];
    const declared = t.data_offsets[1] - t.data_offsets[0];
    if (bits !== undefined && Math.ceil((params * bits) / 8) !== declared) sizeErrors++;
    tensors.push({ name, shape: t.shape, type: t.dtype, offset: dataStart + t.data_offsets[0], bytes: declared, params });
  }
  tensors.sort((a, x) => a.offset - x.offset);
  checks.push({ ok: sizeErrors === 0, text: sizeErrors ? `${sizeErrors} tensors have a byte range that does not match their shape and type` : 'Every tensor\'s byte range matches its shape and type' });
  checks.push(...rangeChecks(tensors, dataStart, fileSize, 1));
  const t = totals(tensors);
  const family = guessFamily(tensors.map((x) => x.name));
  const summary: [string, string][] = [];
  if (family) summary.push(['Model family (from tensor names)', family]);
  if (t.layers) summary.push(['Layers (blocks)', String(t.layers)]);
  summary.push(['Parameters', `${fmtNum(t.params)} (${t.params.toLocaleString()})`]);
  summary.push(['Types', t.byType.map((x) => x.type).join(', ')]);
  for (const [k, v] of Object.entries(meta)) summary.push([`Metadata: ${k}`, v.length > 200 ? v.slice(0, 200) + '…' : v]);
  return {
    format: 'safetensors', architecture: family, summary, metadata: Object.entries(meta).map(([key, value]) => ({ key, type: 'string', value })),
    tensors, params: t.params, byType: t.byType, layers: t.layers, dataStart, checks, notes: [],
  };
}

/** model.safetensors.index.json: which shard holds each tensor. */
export function readSafetensorsIndex(text: string): ModelReport {
  const j = JSON.parse(text) as { metadata?: Record<string, unknown>; weight_map: Record<string, string> };
  if (!j.weight_map || typeof j.weight_map !== 'object') throw new Error('Not a safetensors index (no weight_map)');
  const shards = new Map<string, number>();
  for (const f of Object.values(j.weight_map)) shards.set(f, (shards.get(f) ?? 0) + 1);
  const total = Number(j.metadata?.total_size ?? NaN);
  const family = guessFamily(Object.keys(j.weight_map));
  const summary: [string, string][] = [['Tensors', Object.keys(j.weight_map).length.toLocaleString()], ['Shards', String(shards.size)]];
  if (family) summary.push(['Model family (from tensor names)', family]);
  if (!Number.isNaN(total)) summary.push(['Total weight bytes', total.toLocaleString()]);
  const layers = Math.max(-1, ...Object.keys(j.weight_map).map(layerOf)) + 1;
  if (layers) summary.push(['Layers (blocks)', String(layers)]);
  return {
    format: 'safetensors-index', architecture: family, summary, metadata: Object.entries(j.metadata ?? {}).map(([key, v]) => ({ key, type: typeof v, value: String(v) })),
    tensors: Object.entries(j.weight_map).map(([name, file]) => ({ name, shape: [], type: '', offset: 0, params: 0, file })),
    params: 0, byType: [], layers: layers || undefined, dataStart: 0, checks: [], shards: [...shards].map(([file, tensors]) => ({ file, tensors })).sort((a, b) => a.file.localeCompare(b.file)),
    notes: ['Open each shard (or ask the agent tool with the index path) for shapes, types and parameter counts.'],
  };
}

export function isGguf(b: Uint8Array) { return b.length >= 8 && b[0] === 0x47 && b[1] === 0x47 && b[2] === 0x55 && b[3] === 0x46; }
export function isSafetensors(b: Uint8Array, fileSize: number) {
  if (b.length < 16 || b[8] !== 0x7b) return false;
  const n = Number(new DataView(b.buffer, b.byteOffset, 8).getBigUint64(0, true));
  if (n < 2 || n > 100 * 1024 * 1024 || 8 + n > fileSize) return false;
  const head = new TextDecoder().decode(b.subarray(8, Math.min(b.length, 8 + 4096)));
  return /"(dtype|__metadata__)"/.test(head);
}

/** Reads a model header. When the header is longer than b, throws NeedMoreBytes with the size to read. */
export function readModel(b: Uint8Array, fileSize: number, fileName = ''): ModelReport {
  if (isGguf(b)) return readGguf(b, fileSize);
  if (/\.safetensors\.index\.json$/i.test(fileName) || (b[0] === 0x7b && /"weight_map"/.test(new TextDecoder().decode(b.subarray(0, 65536))))) return readSafetensorsIndex(new TextDecoder().decode(b));
  return readSafetensors(b, fileSize);
}
