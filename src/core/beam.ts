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
 * Erlang and Elixir compiled modules (.beam): every chunk with its size, the module name, exported and local functions,
 * calls into other modules, lambdas, literals, attributes (behaviours, version), compile information (compiler,
 * options, source path) and the documentation chunk (module and function docs, EEP 48). Nothing is run. Written from
 * the published BEAM file and external term formats.
 */
import { inflateWithin, MB } from './inflate';

/** Both say how far they unpack, and no real module comes near this. */
const TERM_MOST = 256 * MB;

export interface BeamFunction { name: string; arity: number; label?: number }
export interface BeamDoc { kind: string; name: string; arity: number; signature?: string; doc?: string; hidden?: boolean }
export interface BeamReport {
  module?: string; language: 'Erlang' | 'Elixir' | 'other';
  chunks: { id: string; size: number; meaning: string }[];
  atoms: number; exports: BeamFunction[]; locals: BeamFunction[]; imports: { module: string; name: string; arity: number }[];
  lambdas: number; literals?: number; strings: number;
  code?: { instructionSet: number; opcodeMax: number; labels: number; functions: number };
  attributes: { key: string; value: string }[]; behaviours: string[];
  compile: { key: string; value: string }[]; source?: string; compilerVersion?: string;
  debugInfo?: string; moduleDoc?: string; docs: BeamDoc[]; error?: string;
}

const MEANING: Record<string, string> = {
  AtU8: 'atoms (names), UTF-8', Atom: 'atoms (names), Latin-1', Code: 'the compiled code', StrT: 'string table', ImpT: 'calls into other modules',
  ExpT: 'exported functions', LocT: 'local functions', FunT: 'lambdas (anonymous functions)', LitT: 'literal values', Attr: 'module attributes',
  CInf: 'compile information', Dbgi: 'debug information (lets the source be rebuilt)', Abst: 'old-style abstract code (debug info)', Line: 'line numbers',
  Docs: 'documentation (EEP 48)', ExCk: 'Elixir checker data', Type: 'type information', Meta: 'metadata', ExDp: 'Elixir deprecations', ExDc: 'old Elixir docs',
};

type Term = number | bigint | string | Term[] | { atom: string } | { tuple: Term[] } | { bin: Uint8Array } | { map: [Term, Term][] } | { other: string };

/** External term format (term_to_binary). */
class Etf {
  p = 0; v: DataView;
  constructor(public b: Uint8Array, at = 0) { this.p = at; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { if (this.p >= this.b.length) throw new Error('term ends early'); return this.b[this.p++]; }
  u16() { const x = this.v.getUint16(this.p); this.p += 2; return x; }
  u32() { const x = this.v.getUint32(this.p); this.p += 4; return x; }
  take(n: number) { if (this.p + n > this.b.length) throw new Error('term ends early'); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  top(): Term { return this.open().term(0); }
  /** Positioned at the start of the term (inflating a compressed one). */
  open(): Etf {
    if (this.u8() !== 131) throw new Error('not a term');
    if (this.b[this.p] === 80) { this.p++; const n = this.u32(); const raw = inflateWithin(this.b.subarray(this.p), Math.min(n, TERM_MOST)); if (raw.length !== n) throw new Error('bad compressed term'); return new Etf(raw); }
    return this;
  }
  /** The first k elements of a tuple, without reading the rest. */
  tupleHead(k: number): Term[] {
    const t = this.u8();
    if (t !== 104 && t !== 105) return [];
    const n = t === 104 ? this.u8() : this.u32(), out: Term[] = [];
    for (let i = 0; i < Math.min(n, k); i++) out.push(this.term(0));
    return out;
  }
  term(d: number): Term {
    if (d > 300) throw new Error('term nested too deeply');
    const t = this.u8();
    const text = (n: number) => new TextDecoder().decode(this.take(n));
    switch (t) {
      case 97: return this.u8();
      case 98: { const x = this.v.getInt32(this.p); this.p += 4; return x; }
      case 70: { const x = this.v.getFloat64(this.p); this.p += 8; return x; }
      case 99: return Number(text(31).replace(/\0.*$/, ''));
      case 100: case 118: return { atom: text(this.u16()) };
      case 115: case 119: return { atom: text(this.u8()) };
      case 104: case 105: { const n = t === 104 ? this.u8() : this.u32(); const a: Term[] = []; for (let i = 0; i < n; i++) a.push(this.term(d + 1)); return { tuple: a }; }
      case 106: return [];
      case 107: return [...this.take(this.u16())];
      case 108: { const n = this.u32(); const a: Term[] = []; for (let i = 0; i < n; i++) a.push(this.term(d + 1)); this.term(d + 1); return a; }
      case 109: return { bin: this.take(this.u32()) };
      case 77: { const n = this.u32(); this.u8(); return { bin: this.take(n) }; }
      case 110: case 111: {
        const n = t === 110 ? this.u8() : this.u32(), sign = this.u8(), digits = this.take(n);
        let x = 0n; for (let i = n - 1; i >= 0; i--) x = (x << 8n) | BigInt(digits[i]);
        return sign ? -x : x;
      }
      case 116: { const n = this.u32(); const m: [Term, Term][] = []; for (let i = 0; i < n; i++) m.push([this.term(d + 1), this.term(d + 1)]); return { map: m }; }
      case 88: this.term(d + 1); this.take(12); return { other: 'pid' };
      case 90: { const n = this.u16(); this.term(d + 1); this.take(4 + 4 * n); return { other: 'reference' }; }
      case 113: this.term(d + 1); this.term(d + 1); this.term(d + 1); return { other: 'fun' };
      case 112: { const size = this.u32(); this.p += size - 4; return { other: 'fun' }; }
      case 89: this.term(d + 1); this.take(8); return { other: 'port' };
      default: throw new Error(`unknown term tag ${t}`);
    }
  }
}

const isAtom = (t: Term): t is { atom: string } => typeof t === 'object' && t !== null && 'atom' in t;
const isTuple = (t: Term): t is { tuple: Term[] } => typeof t === 'object' && t !== null && 'tuple' in t;
const isBin = (t: Term): t is { bin: Uint8Array } => typeof t === 'object' && t !== null && 'bin' in t;
const isMap = (t: Term): t is { map: [Term, Term][] } => typeof t === 'object' && t !== null && 'map' in t;

/** Readable text for a term, Erlang style, shortened. */
export function showTerm(t: Term, max = 300): string {
  const s = (x: Term): string => {
    if (typeof x === 'number' || typeof x === 'bigint') return String(x);
    if (typeof x === 'string') return JSON.stringify(x);
    if (Array.isArray(x)) {
      if (x.length && x.every((c) => typeof c === 'number' && c >= 32 && c < 127)) return JSON.stringify(String.fromCharCode(...(x as number[])));
      return `[${x.map(s).join(', ')}]`;
    }
    if (isAtom(x)) return /^[a-z][\w@]*$/.test(x.atom) ? x.atom : `'${x.atom}'`;
    if (isTuple(x)) return `{${x.tuple.map(s).join(', ')}}`;
    if (isBin(x)) { const txt = new TextDecoder('utf-8', { fatal: false }).decode(x.bin); return /^[\P{C}\n\t]*$/u.test(txt) ? `<<${JSON.stringify(txt)}>>` : `<<${x.bin.length} bytes>>`; }
    if (isMap(x)) return `#{${x.map.map(([k, v]) => `${s(k)} => ${s(v)}`).join(', ')}}`;
    return `#${x.other}`;
  };
  const out = s(t);
  return out.length > max ? out.slice(0, max) + '…' : out;
}

const binText = (t: Term | undefined) => (t && isBin(t) ? new TextDecoder().decode(t.bin) : Array.isArray(t) && t.every((c) => typeof c === 'number') ? String.fromCharCode(...(t as number[])) : undefined);

/** Compact term unsigned value (used for atom lengths in OTP 28's atom table). */
function compactUint(b: Uint8Array, p: { at: number }): number {
  const x = b[p.at++];
  if (!(x & 0x08)) return x >> 4;
  if (!(x & 0x10)) return ((x & 0xe0) << 3) | b[p.at++];
  let n = (x >> 5) + 2;
  if (n === 9) n = compactUint(b, p) + 9;
  let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p.at++];
  return v;
}

export function isBeam(b: Uint8Array): boolean { return b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'FOR1' && String.fromCharCode(...b.subarray(8, 12)) === 'BEAM'; }

export function readBeam(b: Uint8Array): BeamReport {
  const r: BeamReport = { language: 'other', chunks: [], atoms: 0, exports: [], locals: [], imports: [], lambdas: 0, strings: 0, attributes: [], behaviours: [], compile: [], docs: [] };
  if (!isBeam(b)) return { ...r, error: 'Not a BEAM file (no FOR1 … BEAM header).' };
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const end = Math.min(b.length, 8 + v.getUint32(4));
  const chunk = new Map<string, Uint8Array>();
  for (let p = 12; p + 8 <= end;) {
    const id = String.fromCharCode(...b.subarray(p, p + 4)), n = v.getUint32(p + 4);
    if (p + 8 + n > b.length) { r.error = `Chunk ${id} runs past the end of the file.`; break; }
    chunk.set(id, b.subarray(p + 8, p + 8 + n));
    r.chunks.push({ id, size: n, meaning: MEANING[id] ?? 'unknown chunk' });
    p += 8 + ((n + 3) & ~3);
  }
  try {
    const atoms: string[] = [''];
    const at = chunk.get('AtU8') ?? chunk.get('Atom');
    if (at) {
      const dv = new DataView(at.buffer, at.byteOffset, at.byteLength);
      const count = dv.getInt32(0), dec = new TextDecoder(chunk.has('AtU8') ? 'utf-8' : 'latin1');
      const p = { at: 4 };
      for (let i = 0; i < Math.abs(count) && p.at < at.length; i++) {
        const n = count < 0 ? compactUint(at, p) : at[p.at++];
        atoms.push(dec.decode(at.subarray(p.at, p.at + n))); p.at += n;
      }
    }
    r.atoms = atoms.length - 1;
    r.module = atoms[1];
    r.language = r.module?.startsWith('Elixir.') ? 'Elixir' : chunk.has('ExCk') || chunk.has('ExDp') ? 'Elixir' : 'Erlang';
    const A = (i: number) => atoms[i] ?? `atom#${i}`;
    const table = (id: string, width: number) => {
      const c = chunk.get(id); if (!c || c.length < 4) return [] as number[][];
      const dv = new DataView(c.buffer, c.byteOffset, c.byteLength), n = dv.getUint32(0), rows: number[][] = [];
      for (let i = 0; i < n && 4 + (i + 1) * width * 4 <= c.length; i++) rows.push(Array.from({ length: width }, (_, k) => dv.getUint32(4 + (i * width + k) * 4)));
      return rows;
    };
    r.imports = table('ImpT', 3).map(([m, f, a]) => ({ module: A(m), name: A(f), arity: a }));
    r.exports = table('ExpT', 3).map(([f, a, l]) => ({ name: A(f), arity: a, label: l }));
    r.locals = table('LocT', 3).map(([f, a, l]) => ({ name: A(f), arity: a, label: l }));
    r.lambdas = table('FunT', 6).length;
    r.strings = chunk.get('StrT')?.length ?? 0;
    const code = chunk.get('Code');
    if (code && code.length >= 20) { const dv = new DataView(code.buffer, code.byteOffset); r.code = { instructionSet: dv.getUint32(4), opcodeMax: dv.getUint32(8), labels: dv.getUint32(12), functions: dv.getUint32(16) }; }
    const lit = chunk.get('LitT');
    if (lit && lit.length >= 4) {
      const n = new DataView(lit.buffer, lit.byteOffset).getUint32(0);
      const raw = n === 0 ? lit.subarray(4) : inflateWithin(lit.subarray(4), Math.min(n, TERM_MOST));
      r.literals = new DataView(raw.buffer, raw.byteOffset).getUint32(0);
    }
    const attr = chunk.get('Attr');
    if (attr?.length) {
      const t = new Etf(attr).top();
      for (const kv of Array.isArray(t) ? t : []) {
        if (!isTuple(kv) || !isAtom(kv.tuple[0])) continue;
        const key = kv.tuple[0].atom, val = kv.tuple[1];
        if ((key === 'behaviour' || key === 'behavior') && Array.isArray(val)) r.behaviours.push(...val.filter(isAtom).map((x) => x.atom));
        r.attributes.push({ key, value: showTerm(val) });
      }
    }
    const cinf = chunk.get('CInf');
    if (cinf?.length) {
      const t = new Etf(cinf).top();
      for (const kv of Array.isArray(t) ? t : []) {
        if (!isTuple(kv) || !isAtom(kv.tuple[0])) continue;
        const key = kv.tuple[0].atom, val = kv.tuple[1];
        if (key === 'source') r.source = binText(val);
        if (key === 'version') r.compilerVersion = binText(val);
        r.compile.push({ key, value: binText(val) ?? showTerm(val, 600) });
      }
    }
    const dbgi = chunk.get('Dbgi');
    if (dbgi?.length) {
      const e = new Etf(dbgi).open(), h = e.tupleHead(2), third = e.b[e.p] === 119 || e.b[e.p] === 115 || e.b[e.p] === 100 || e.b[e.p] === 118 ? e.term(0) : undefined;
      r.debugInfo = h[0] && isAtom(h[0]) ? `${h[0].atom}${h[1] && isAtom(h[1]) ? `, made by ${h[1].atom}` : ''}${third && isAtom(third) && third.atom === 'none' ? ' (empty)' : ''}` : 'present';
    } else if (chunk.has('Abst')) r.debugInfo = 'old abstract code chunk';
    const docs = chunk.get('Docs');
    if (docs?.length) {
      const t = new Etf(docs).top();
      if (isTuple(t) && isAtom(t.tuple[0]) && t.tuple[0].atom === 'docs_v1') {
        const docText = (d: Term) => (isMap(d) ? binText(d.map.find(([k]) => binText(k) === 'en')?.[1] ?? d.map[0]?.[1]) : undefined);
        const md = t.tuple[4];
        r.moduleDoc = isAtom(md) ? (md.atom === 'hidden' ? '(hidden)' : undefined) : docText(md);
        for (const e of Array.isArray(t.tuple[6]) ? t.tuple[6] : []) {
          if (!isTuple(e) || !isTuple(e.tuple[0])) continue;
          const [k, n, a] = e.tuple[0].tuple, sig = e.tuple[2], doc = e.tuple[3];
          r.docs.push({
            kind: isAtom(k) ? k.atom : '?', name: isAtom(n) ? n.atom : showTerm(n), arity: typeof a === 'number' ? a : 0,
            signature: Array.isArray(sig) ? sig.map((x) => binText(x) ?? '').filter(Boolean).join(' | ') || undefined : undefined,
            doc: docText(doc)?.slice(0, 4000), hidden: isAtom(doc) && doc.atom === 'hidden',
          });
        }
      }
    }
  } catch (e) {
    r.error = `Could not read every chunk: ${(e as Error).message}`;
  }
  return r;
}
