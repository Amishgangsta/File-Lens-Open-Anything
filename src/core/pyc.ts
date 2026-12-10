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
 * Python compiled files (.pyc), CPython 2.7 and 3.0–3.14: the Python version from the magic number, how the file ties
 * to its source (modification time and size, or a source hash), and every code object inside (module, classes,
 * functions, lambdas, comprehensions) with its names, arguments, first line and constants. Nothing is run: the
 * marshal format is read by File Lens itself, written from CPython's published description of it.
 */

// First magic number of each release (Lib/importlib/_bootstrap_external.py).
const RELEASES: [number, string][] = [
  [3000, '3.0'], [3150, '3.2'], [3190, '3.3'], [3250, '3.4'], [3320, '3.5'], [3360, '3.6'], [3390, '3.7'], [3400, '3.8'],
  [3420, '3.9'], [3430, '3.10'], [3450, '3.11'], [3500, '3.12'], [3550, '3.13'], [3600, '3.14'], [3650, '3.15'],
];

export function pythonVersionOfMagic(m: number): string | undefined {
  if (m >= 62160 && m <= 62211) return '2.7';
  if (m >= 20121 && m < 62160) return '2.x';
  let v: string | undefined;
  for (const [n, r] of RELEASES) if (m >= n) v = r;
  return m < 4000 ? v : undefined;
}

export interface PyCode {
  name: string; qualname?: string; kind: 'module' | 'class' | 'function' | 'lambda' | 'comprehension' | 'other';
  firstLine: number; args: number; posOnly: number; kwOnly: number; flags: string[];
  locals: string[]; names: string[]; freevars: string[]; cellvars: string[];
  bytecodeBytes: number; imports: string[]; docstring?: string; strings: string[]; numbers: number; children: PyCode[];
}

export interface PycReport {
  magic: number; version?: string; headerBytes: number;
  source?: { kind: 'time-and-size'; modified: string; size?: number } | { kind: 'hash'; hash: string; checked: boolean };
  filename?: string; module?: PyCode; codeObjects: number; functions: { qualname: string; line: number; kind: string }[];
  imports: string[]; error?: string;
}

type Obj = null | boolean | number | bigint | string | Uint8Array | Obj[] | { ellipsis: true } | { code: PyCode } | { dict: [Obj, Obj][] } | { slice: Obj[] } | { pyset: Obj[] };

const FLAG_NAMES: [number, string][] = [[0x20, 'generator'], [0x80, 'coroutine (async def)'], [0x100, 'iterable coroutine'], [0x200, 'async generator'], [0x4, '*args'], [0x8, '**kwargs'], [0x10, 'nested']];

class Reader {
  p: number; refs: Obj[] = [];
  v: DataView;
  constructor(public b: Uint8Array, at: number, public major: number, public minor: number) { this.p = at; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { if (this.p >= this.b.length) throw new Error('file ends early'); return this.b[this.p++]; }
  i32() { if (this.p + 4 > this.b.length) throw new Error('file ends early'); const x = this.v.getInt32(this.p, true); this.p += 4; return x; }
  bytes(n: number) { if (n < 0 || this.p + n > this.b.length) throw new Error('file ends early'); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  text(n: number, latin = false) { return new TextDecoder(latin ? 'latin1' : 'utf-8').decode(this.bytes(n)); }
  /** One marshalled object. Containers take their reference slot before their contents, as CPython does. */
  obj(depth = 0): Obj {
    if (depth > 200) throw new Error('nested too deeply');
    const c = this.u8(), ref = (c & 0x80) !== 0, t = String.fromCharCode(c & 0x7f);
    const slot = ref ? this.refs.push(null) - 1 : -1;
    const done = (o: Obj) => { if (ref) this.refs[slot] = o; return o; };
    switch (t) {
      case '0': return null;
      case 'N': return done(null);
      case 'F': return done(false);
      case 'T': return done(true);
      case 'S': return done('StopIteration');
      case '.': return done({ ellipsis: true });
      case 'i': return done(this.i32());
      case 'I': { const lo = this.v.getUint32(this.p, true), hi = this.v.getInt32(this.p + 4, true); this.p += 8; return done(Number(BigInt(hi) * 2n ** 32n + BigInt(lo))); }
      case 'f': return done(Number(this.text(this.u8(), true)));
      case 'g': { const x = this.v.getFloat64(this.p, true); this.p += 8; return done(x); }
      case 'x': this.text(this.u8(), true); this.text(this.u8(), true); return done(0);
      case 'y': this.p += 16; return done(0);
      case 'l': {
        const n = this.i32(); let x = 0n;
        for (let i = Math.abs(n) - 1, d = this.p + (Math.abs(n) - 1) * 2; i >= 0; i--, d -= 2) x = (x << 15n) | BigInt(this.v.getUint16(d, true));
        this.p += Math.abs(n) * 2;
        return done(n < 0 ? -x : x);
      }
      case 's': { const n = this.i32(); return done(this.bytes(n).slice()); }
      case 't': case 'u': return done(this.major === 2 && t === 't' ? this.text(this.i32(), true) : this.text(this.i32()));
      case 'a': case 'A': return done(this.text(this.i32(), true));
      case 'z': case 'Z': return done(this.text(this.u8(), true));
      case 'r': { const i = this.i32(); if (i < 0 || i >= this.refs.length) throw new Error(`bad back-reference ${i}`); return this.refs[i]; }
      case ')': case '(': case '[': case '<': case '>': {
        const n = t === ')' ? this.u8() : this.i32();
        if (n < 0 || n > this.b.length) throw new Error('bad length');
        const a: Obj[] = []; done(t === '<' || t === '>' ? { pyset: a } : a);
        for (let i = 0; i < n; i++) a.push(this.obj(depth + 1));
        return ref ? this.refs[slot] : t === '<' || t === '>' ? { pyset: a } : a;
      }
      case '{': {
        const d: [Obj, Obj][] = []; done({ dict: d });
        for (;;) { const k = this.peekNull() ? (this.p++, undefined) : this.obj(depth + 1); if (k === undefined) break; d.push([k, this.obj(depth + 1)]); }
        return { dict: d };
      }
      case ':': { const s = [this.obj(depth + 1), this.obj(depth + 1), this.obj(depth + 1)]; return done({ slice: s }); }
      case 'c': { const holder = { code: undefined as unknown as PyCode }; if (ref) this.refs[slot] = holder; holder.code = this.code(depth); return holder; }
      default: throw new Error(`unknown marshal type '${t}' (0x${c.toString(16)}) at byte ${this.p - 1}`);
    }
  }
  peekNull() { return this.b[this.p] === 0x30; }
  code(depth: number): PyCode {
    const ge = (a: number, b: number) => this.major > a || (this.major === a && this.minor >= b);
    const args = this.i32();
    const posOnly = ge(3, 8) ? this.i32() : 0;
    const kwOnly = this.major >= 3 ? this.i32() : 0;
    if (!ge(3, 11)) this.i32();                                          // nlocals
    this.i32();                                                         // stack size
    const flags = this.i32();
    const bc = this.obj(depth + 1);
    const consts = this.obj(depth + 1) as Obj[];
    const names = strs(this.obj(depth + 1));
    let locals: string[], freevars: string[] = [], cellvars: string[] = [];
    if (ge(3, 11)) {
      const lpn = strs(this.obj(depth + 1)), kinds = this.obj(depth + 1);
      const k = kinds instanceof Uint8Array ? kinds : new Uint8Array();
      locals = lpn.filter((_, i) => !(k[i] & 0x60) || (k[i] & 0x20 && !(k[i] & 0x40)));
      cellvars = lpn.filter((_, i) => (k[i] & 0x40) !== 0);
      freevars = lpn.filter((_, i) => (k[i] & 0x80) !== 0);
      locals = lpn.filter((_, i) => !(k[i] & 0xc0));
    } else {
      locals = strs(this.obj(depth + 1)); freevars = strs(this.obj(depth + 1)); cellvars = strs(this.obj(depth + 1));
    }
    const filename = this.obj(depth + 1), name = String(this.obj(depth + 1));
    const qualname = ge(3, 11) ? String(this.obj(depth + 1)) : undefined;
    const firstLine = this.i32();
    this.obj(depth + 1);                                                // line table
    if (ge(3, 11)) this.obj(depth + 1);                                 // exception table
    const children: PyCode[] = [], strings: string[] = [];
    let numbers = 0;
    const walk = (o: Obj) => {
      if (o && typeof o === 'object' && 'code' in o) children.push(o.code);
      else if (typeof o === 'string') strings.push(o);
      else if (typeof o === 'number' || typeof o === 'bigint') numbers++;
      else if (Array.isArray(o)) o.forEach(walk);
      else if (o && typeof o === 'object' && 'pyset' in o) o.pyset.forEach(walk);
    };
    (Array.isArray(consts) ? consts : []).forEach(walk);
    const isClass = names.includes('__qualname__') && names[0] === '__name__' && names[1] === '__module__';
    const kind: PyCode['kind'] = name === '<module>' ? 'module' : name === '<lambda>' ? 'lambda' : /^<(listcomp|dictcomp|setcomp|genexpr)>$/.test(name) ? 'comprehension'
      : isClass ? 'class' : name.startsWith('<') ? 'other' : 'function';
    const first = Array.isArray(consts) ? consts[0] : undefined;
    const docstring = kind !== 'module' && kind !== 'class' && typeof first === 'string' && !(flags & 0x4000000) ? first
      : kind === 'class' && names.includes('__doc__') ? strings.find((s) => s.length > 0 && s !== name) : undefined;
    return {
      name, qualname, kind, firstLine, args, posOnly, kwOnly, flags: FLAG_NAMES.filter(([f]) => flags & f).map(([, n]) => n),
      locals, names, freevars, cellvars, bytecodeBytes: bc instanceof Uint8Array ? bc.length : 0,
      imports: bc instanceof Uint8Array ? importsIn(bc, names, this.major, this.minor) : [],
      docstring: docstring && docstring.length < 4000 ? docstring : undefined, strings, numbers, children,
      ...(typeof filename === 'string' ? { filename } : {}),
    } as PyCode;
  }
}

/** Modules a code object imports: each IMPORT_NAME instruction, with the names an IMPORT_FROM right after it takes
 *  ("os.path", "typing: List, Optional"). Opcode numbers per release come from each CPython's opcode list. */
function importsIn(bc: Uint8Array, names: string[], major: number, minor: number): string[] {
  const [IMPORT_NAME, IMPORT_FROM, EXT] = major === 3 && minor >= 14 ? [73, 72, 69] : major === 3 && minor === 13 ? [75, 74, 71] : [108, 109, major === 2 ? 145 : 144];
  const word = major > 3 || (major === 3 && minor >= 6);
  const out: { mod: string; from: string[] }[] = [];
  let ext = 0;
  for (let i = 0; i < bc.length;) {
    const op = bc[i];
    let arg = 0;
    if (word) { arg = bc[i + 1] | ext; i += 2; }
    else if (op >= 90) { arg = (bc[i + 1] | (bc[i + 2] << 8)) | ext; i += 3; }
    else { i += 1; }
    if (op === EXT) { ext = arg << (word ? 8 : 16); continue; }
    ext = 0;
    if (op === IMPORT_NAME && names[arg] !== undefined) out.push({ mod: names[arg], from: [] });
    else if (op === IMPORT_FROM && out.length && names[arg] !== undefined) out[out.length - 1].from.push(names[arg]);
  }
  return out.map((x) => (x.from.length ? `${x.mod}: ${x.from.join(', ')}` : x.mod));
}

function strs(o: Obj): string[] { return Array.isArray(o) ? o.map((x) => (typeof x === 'string' ? x : x instanceof Uint8Array ? new TextDecoder('latin1').decode(x) : String(x))) : []; }

export function isPyc(b: Uint8Array): boolean { return b.length >= 8 && b[2] === 0x0d && b[3] === 0x0a && !!pythonVersionOfMagic(b[0] | (b[1] << 8)); }

export function readPyc(b: Uint8Array): PycReport {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const magic = v.getUint16(0, true), version = pythonVersionOfMagic(magic);
  if (b[2] !== 0x0d || b[3] !== 0x0a || !version) return { magic, headerBytes: 0, codeObjects: 0, functions: [], imports: [], error: 'Not a Python compiled file (no known magic number).' };
  const [maj, min] = version === '2.x' ? [2, 0] : version.split('.').map(Number);
  let at: number, source: PycReport['source'];
  const time = (s: number) => new Date(s * 1000).toISOString();
  if (maj > 3 || (maj === 3 && min >= 7)) {
    const fl = v.getUint32(4, true);
    at = 16;
    source = fl & 1 ? { kind: 'hash', hash: [...b.subarray(8, 16)].map((x) => x.toString(16).padStart(2, '0')).join(''), checked: (fl & 2) !== 0 }
      : { kind: 'time-and-size', modified: time(v.getUint32(8, true)), size: v.getUint32(12, true) };
  } else if (maj === 3 && min >= 3) { at = 12; source = { kind: 'time-and-size', modified: time(v.getUint32(4, true)), size: v.getUint32(8, true) }; }
  else { at = 8; source = { kind: 'time-and-size', modified: time(v.getUint32(4, true)) }; }
  const base: PycReport = { magic, version, headerBytes: at, source, codeObjects: 0, functions: [], imports: [] };
  try {
    const r = new Reader(b, at, maj, min);
    const top = r.obj();
    if (!top || typeof top !== 'object' || !('code' in top)) return { ...base, error: 'The file does not hold a code object.' };
    const module = top.code;
    const functions: PycReport['functions'] = [];
    let n = 0;
    const walk = (c: PyCode, path: string[]) => {
      n++;
      const q = c.qualname ?? [...path, c.name].join('.');
      if (c.kind === 'class' || c.kind === 'function') functions.push({ qualname: q, line: c.firstLine, kind: c.kind + (c.flags.includes('coroutine (async def)') ? ' (async)' : '') });
      for (const k of c.children) walk(k, c.kind === 'module' ? [] : c.kind === 'function' ? [...path, c.name, '<locals>'] : [...path, c.name]);
    };
    walk(module, []);
    const imports = new Set<string>();
    const look = (c: PyCode) => { c.imports.forEach((x) => imports.add(x)); c.children.forEach(look); };
    look(module);
    return { ...base, filename: (module as PyCode & { filename?: string }).filename, module, codeObjects: n, functions, imports: [...imports] };
  } catch (e) {
    return { ...base, error: `Could not read the code: ${(e as Error).message}` };
  }
}
