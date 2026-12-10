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
 * Compiled GDScript (.gdc, Godot 4.0 to 4.7) back to readable GDScript.
 * The file is Godot's token list: names, constants, the line each statement started on, and the tokens.
 * Code comes back token for token, on its original line numbers; comments and blank-line spacing inside
 * a line are not stored by Godot, so they cannot come back.
 * Format written from Godot's own source (modules/gdscript/gdscript_tokenizer_buffer.cpp, MIT licence).
 */

/** Token names in order, for tokenizer format 101 (Godot 4.3+). Format 100 (4.0 to 4.2) has no WHEN. */
const TOKENS_101 = [
  '', '@', 'ID', 'LIT', '<', '<=', '>', '>=', '==', '!=', 'and', 'or', 'not', '&&', '||', '!', '&', '|', '~', '^', '<<', '>>',
  '+', '-', '*', '**', '/', '%', '=', '+=', '-=', '*=', '**=', '/=', '%=', '<<=', '>>=', '&=', '|=', '^=',
  'if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'pass', 'return', 'match', 'when',
  'as', 'assert', 'await', 'breakpoint', 'class', 'class_name', 'const', 'enum', 'extends', 'func', 'in', 'is', 'namespace',
  'preload', 'self', 'signal', 'static', 'super', 'trait', 'var', 'void', 'yield',
  '[', ']', '{', '}', '(', ')', ',', ';', '.', '..', '...', ':', '$', '->', '_',
  'NEWLINE', 'INDENT', 'DEDENT', 'PI', 'TAU', 'INF', 'NAN', 'VCS', '`', '?', 'ERROR', 'EOF',
];
const TOKENS_100 = TOKENS_101.filter((t) => t !== 'when');

export type GdcInfo = { version: number; compressedSize: number; decompressedSize: number };

/** Reads the 12-byte header; returns the token data still compressed (zstd) when decompressedSize > 0. */
export function gdcHeader(b: Uint8Array): GdcInfo & { body: Uint8Array } {
  if (b.length < 12 || String.fromCharCode(...b.subarray(0, 4)) !== 'GDSC') throw new Error('Not compiled GDScript (no GDSC header).');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = v.getUint32(4, true);
  if (version !== 100 && version !== 101) throw new Error(`Compiled GDScript format ${version} is not known (known: 100 for Godot 4.0-4.2, 101 for 4.3-4.7; Godot 3 scripts use another format).`);
  return { version, compressedSize: b.length - 12, decompressedSize: v.getUint32(8, true), body: b.subarray(12) };
}

type Lit = { t: 'nil' } | { t: 'bool'; v: boolean } | { t: 'int'; v: bigint } | { t: 'float'; v: number } | { t: 'str' | 'sname' | 'npath'; v: string };

function readVariant(v: DataView, b: Uint8Array, p: number): [Lit, number] {
  const head = v.getUint32(p, true), type = head & 0xff, is64 = (head & (1 << 16)) !== 0;
  p += 4;
  const str = (q: number): [string, number] => { const n = v.getUint32(q, true); return [new TextDecoder().decode(b.subarray(q + 4, q + 4 + n)), q + 4 + n + ((4 - (n % 4)) % 4)]; };
  switch (type) {
    case 0: return [{ t: 'nil' }, p];
    case 1: return [{ t: 'bool', v: v.getUint32(p, true) !== 0 }, p + 4];
    case 2: return is64 ? [{ t: 'int', v: v.getBigInt64(p, true) }, p + 8] : [{ t: 'int', v: BigInt(v.getInt32(p, true)) }, p + 4];
    case 3: return is64 ? [{ t: 'float', v: v.getFloat64(p, true) }, p + 8] : [{ t: 'float', v: v.getFloat32(p, true) }, p + 4];
    case 4: case 21: { const [s, q] = str(p); return [{ t: type === 4 ? 'str' : 'sname', v: s }, q]; }
    case 22: {
      const first = v.getUint32(p, true);
      if (!(first & 0x80000000)) { const [s, q] = str(p); return [{ t: 'npath', v: s }, q]; }
      const names = first & 0x7fffffff, flags = v.getUint32(p + 8, true);
      let subs = v.getUint32(p + 4, true) + ((flags & 2) ? 1 : 0), q = p + 12;
      const parts: string[] = [], subParts: string[] = [];
      for (let i = 0; i < names + subs; i++) { const [s, n] = str(q); q = n; (i < names ? parts : subParts).push(s); }
      subs = 0;
      return [{ t: 'npath', v: ((flags & 1) ? '/' : '') + parts.join('/') + (subParts.length ? ':' + subParts.join(':') : '') }, q];
    }
    default: throw new Error(`Constant of Godot value type ${type} is not expected in a script.`);
  }
}

const quote = (s: string) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r') + '"';
function litText(l: Lit): string {
  switch (l.t) {
    case 'nil': return 'null';
    case 'bool': return l.v ? 'true' : 'false';
    case 'int': return l.v.toString();
    case 'float': { if (!Number.isFinite(l.v)) return l.v > 0 ? 'INF' : l.v < 0 ? '-INF' : 'NAN'; const s = String(l.v); return /[.e]/.test(s) ? s : s + '.0'; }
    case 'str': return quote(l.v);
    case 'sname': return '&' + quote(l.v);
    case 'npath': return '^' + quote(l.v);
  }
}

export type GdcTokens = { version: number; identifiers: string[]; constants: string[]; tokens: { kind: string; text: string; line: number; column?: number }[] };

/** Decodes the (already decompressed) token data. */
export function gdcTokens(version: number, data: Uint8Array): GdcTokens {
  const names = version === 100 ? TOKENS_100 : TOKENS_101;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const idCount = v.getUint32(0, true), constCount = v.getUint32(4, true), lineCount = v.getUint32(8, true), tokCount = v.getUint32(12, true);
  let p = 16;
  const identifiers: string[] = [];
  for (let i = 0; i < idCount; i++) {
    const n = v.getUint32(p, true); p += 4;
    let s = '';
    for (let j = 0; j < n; j++) { const c = (v.getUint32(p + j * 4, true) ^ 0xb6b6b6b6) >>> 0; s += String.fromCodePoint(c); }
    identifiers.push(s); p += n * 4;
  }
  const constants: string[] = [];
  for (let i = 0; i < constCount; i++) { const [l, q] = readVariant(v, data, p); constants.push(litText(l)); p = q; }
  // Two tables: token index -> line, then token index -> column, for the first token of each line.
  p += lineCount * 8;
  const columns = new Map<number, number>();
  for (let i = 0; i < lineCount; i++) { columns.set(v.getUint32(p, true), v.getUint32(p + 4, true)); p += 8; }
  const tokens: GdcTokens['tokens'] = [];
  for (let i = 0; i < tokCount; i++) {
    const big = (data[p] & 0x80) !== 0;
    const raw = big ? v.getUint32(p, true) : data[p];
    p += big ? 4 : 1;
    const line = v.getUint32(p, true); p += 4;
    const kind = names[raw & 0x7f] ?? `?${raw & 0x7f}`;
    const idx = raw >>> 8;
    let text = kind;
    if (kind === 'ID') text = identifiers[idx] ?? '?';
    else if (kind === '@') { const a = identifiers[idx] ?? '?'; text = a.startsWith('@') ? a : '@' + a; }
    else if (kind === 'LIT' || kind === 'ERROR') text = constants[idx] ?? '?';
    else if (kind === 'NAN') text = 'NAN';
    tokens.push({ kind, text, line, column: i === 0 ? 1 : columns.get(i) });
  }
  return { version, identifiers, constants, tokens };
}

const NO_SPACE_BEFORE = new Set([')', ']', '}', ',', '.', ':', ';']);
const NO_SPACE_AFTER = new Set(['(', '[', '{', '.', '$', '~', '!']);
const CALLABLE = new Set(['ID', ')', ']', 'LIT', 'preload', 'super', 'self', '@', 'assert', 'PI', 'TAU', 'INF', 'NAN']);
const BEFORE_UNARY = new Set(['<', '<=', '>', '>=', '==', '!=', '&&', '||', '&', '|', '^', '<<', '>>', '+', '-', '*', '**', '/', '%',
  '=', '+=', '-=', '*=', '**=', '/=', '%=', '<<=', '>>=', '&=', '|=', '^=', '->', 'and', 'or', 'not', 'in', 'is', 'as',
  '(', '[', '{', ',', ':', 'return', 'if', 'elif', 'while', 'for', 'assert', 'when', 'match', 'await', '?']);

type Tok = GdcTokens['tokens'][number];

/** Whether a space goes between a and b (z is the token before a, for unary minus). */
function spaced(z: Tok | undefined, a: Tok, b: Tok): boolean {
  if (NO_SPACE_BEFORE.has(b.kind) || NO_SPACE_AFTER.has(a.kind)) return false;
  if (a.kind === ':' && b.kind === '=') return false;                    // :=
  if ((a.kind === '-' || a.kind === '+') && (!z || BEFORE_UNARY.has(z.kind))) return false;
  if ((b.kind === '(' || b.kind === '[') && CALLABLE.has(a.kind)) return false;
  return true;
}

/** Turns the tokens back into GDScript text on the original line numbers, indented with tabs.
 * Godot stores where each line starts (its column), not indent tokens; indent levels come from those columns. */
export function gdcToText(t: GdcTokens): string {
  const out: string[] = [];
  const stack = [1];                                   // columns of the open indent levels
  let unit = 0;                                        // columns per indent level (Godot counts a tab as its tab width)
  let cur: Tok[] = [], depth = 0, level = 0;
  const levelFor = (col: number) => {
    if (col > stack[stack.length - 1]) { if (!unit && stack.length === 1) unit = col - 1; stack.push(col); }
    else while (stack.length > 1 && col < stack[stack.length - 1]) stack.pop();
    return stack.length - 1;
  };
  const emit = () => {
    if (!cur.length) return;
    while (out.length + 1 < cur[0].line) out.push('');  // keep the original line numbers
    let text = '\t'.repeat(level), lastLine = cur[0].line, inPath = false;
    const open: number[] = [];                           // line each still-open bracket was opened on
    cur.forEach((tok, i) => {
      const closer = tok.kind === ')' || tok.kind === ']' || tok.kind === '}';
      if (i > 0 && tok.line > lastLine) {                // a bracketed expression continued on the next line
        out.push(text); while (out.length + 1 < tok.line) out.push('');
        const still = closer ? open.slice(0, -1) : open;  // a closing bracket lines up with its opening line
        // Godot stored this line's start column: use it when the file's indent width is known; else count open brackets.
        const n = tok.column !== undefined && unit > 0 ? Math.max(level, Math.round((tok.column - 1) / unit)) : level + new Set(still).size;
        text = '\t'.repeat(n) + tok.text; lastLine = tok.line; inPath = false;
      } else {
        const prev = cur[i - 1];
        // $Node/Child/Other: a node path after $ has no spaces.
        if (prev?.kind === '$') inPath = true;
        else if (inPath && !(tok.kind === '/' || (prev?.kind === '/' && (tok.kind === 'ID' || tok.kind === 'LIT')))) inPath = false;
        const sp = i > 0 && !inPath && (spaced(cur[i - 2], prev, tok) || (tok.kind === ':' && cur[i + 1]?.kind === '='));
        text += sp ? ' ' + tok.text : tok.text;
      }
      if (tok.kind === '(' || tok.kind === '[' || tok.kind === '{') open.push(tok.line);
      else if (closer) open.pop();
    });
    out.push(text);
    cur = [];
  };
  for (const tok of t.tokens) {
    if (tok.kind === 'EOF') break;
    if (tok.kind === 'NEWLINE' || tok.kind === 'INDENT' || tok.kind === 'DEDENT') continue;
    if (cur.length && depth === 0 && tok.column !== undefined && tok.line > cur[cur.length - 1].line) emit();
    if (!cur.length) level = levelFor(tok.column ?? stack[stack.length - 1]);
    if (tok.kind === '(' || tok.kind === '[' || tok.kind === '{') depth++;
    if (tok.kind === ')' || tok.kind === ']' || tok.kind === '}') depth = Math.max(0, depth - 1);
    cur.push(tok);
  }
  emit();
  return out.join('\n') + '\n';
}
