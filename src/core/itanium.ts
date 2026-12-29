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
 * C++ name demangling (Itanium C++ ABI, used by GCC, Clang, NVCC and HIP), written from the ABI's mangling grammar.
 * demangleCpp returns the readable name, or the input unchanged when it cannot be read completely.
 */

type T =
  | { k: 'name'; s: string }
  | { k: 'ptr'; t: T; op: string }
  | { k: 'cv'; t: T; q: string }
  | { k: 'fn'; ret?: T; params: T[]; q: string }
  | { k: 'arr'; t: T; dim: string }
  | { k: 'pm'; cls: T; t: T }
  | { k: 'pack'; t: T }
  | { k: 'list'; items: T[] };

const BUILTIN: Record<string, string> = {
  v: 'void', w: 'wchar_t', b: 'bool', c: 'char', a: 'signed char', h: 'unsigned char', s: 'short', t: 'unsigned short', i: 'int',
  j: 'unsigned int', l: 'long', m: 'unsigned long', x: 'long long', y: 'unsigned long long', n: '__int128', o: 'unsigned __int128',
  f: 'float', d: 'double', e: 'long double', g: '__float128', z: '...',
};
const BUILTIN_D: Record<string, string> = {
  d: 'decimal64', e: 'decimal128', f: 'decimal32', h: 'half', i: 'char32_t', s: 'char16_t', u: 'char8_t', a: 'auto', c: 'decltype(auto)', n: 'decltype(nullptr)',
};
const STD_SHORT: Record<string, [string, string]> = {
  a: ['std::allocator', 'std::allocator'],
  b: ['std::basic_string', 'std::basic_string'],
  s: ['std::string', 'std::basic_string<char, std::char_traits<char>, std::allocator<char> >'],
  i: ['std::istream', 'std::basic_istream<char, std::char_traits<char> >'],
  o: ['std::ostream', 'std::basic_ostream<char, std::char_traits<char> >'],
  d: ['std::iostream', 'std::basic_iostream<char, std::char_traits<char> >'],
};
/** Operator codes: [spelling, operand count] (operand count is used in expressions). */
const OPS: Record<string, [string, number]> = {
  nw: ['new', 3], na: ['new[]', 3], dl: ['delete', 1], da: ['delete[]', 1], ps: ['+', 1], ng: ['-', 1], ad: ['&', 1], de: ['*', 1],
  co: ['~', 1], pl: ['+', 2], mi: ['-', 2], ml: ['*', 2], dv: ['/', 2], rm: ['%', 2], an: ['&', 2], or: ['|', 2], eo: ['^', 2],
  aS: ['=', 2], pL: ['+=', 2], mI: ['-=', 2], mL: ['*=', 2], dV: ['/=', 2], rM: ['%=', 2], aN: ['&=', 2], oR: ['|=', 2], eO: ['^=', 2],
  ls: ['<<', 2], rs: ['>>', 2], lS: ['<<=', 2], rS: ['>>=', 2], eq: ['==', 2], ne: ['!=', 2], lt: ['<', 2], gt: ['>', 2], le: ['<=', 2],
  ge: ['>=', 2], ss: ['<=>', 2], nt: ['!', 1], aa: ['&&', 2], oo: ['||', 2], pp: ['++', 1], mm: ['--', 1], cm: [',', 2], pm: ['->*', 2],
  pt: ['->', 2], cl: ['()', 2], ix: ['[]', 2], qu: ['?', 3], st: ['sizeof ', 1], sz: ['sizeof ', 1], at: ['alignof ', 1], az: ['alignof ', 1],
};

class Fail extends Error {}

/**
 * A short mangled name can stand for one that doubles with every few bytes. No readable name is longer than the first, and all the text and steps
 * that go into making one stay below the second. Counted anew by every demangleCpp, which runs from start to end without a break.
 */
const LONGEST = 1 << 20, WORK_MOST = 16 << 20;
let work = 0;
const tick = (n = 1) => { if ((work += n) > WORK_MOST) throw new Fail('too long'); };
const held = (s: string) => { if (s.length > LONGEST) throw new Fail('too long'); tick(s.length + 1); return s; };

/** Closes a template argument list the way GNU c++filt does ("> >"). */
const angle = (args: string[]) => {
  // An empty parameter pack prints nothing; when it is last, c++filt also leaves out the space before ">".
  const lastEmpty = args.length > 0 && args[args.length - 1] === '';
  const str = args.filter((x) => x !== '').join(', ');
  return held(`<${str}${str.endsWith('>') && !lastEmpty ? ' ' : ''}>`);
};

const render = (t: T, decl = ''): string => held(rendered(t, decl));
function rendered(t: T, decl: string): string {
  switch (t.k) {
    case 'name': return t.s + decl;
    case 'list': return t.items.map((x) => render(x)).join(', ');
    case 'pack': {
      // A pack expansion repeats its pattern for every element of the pack it contains.
      const pack = findList(t.t);
      if (!pack) return render(t.t) + '...' + decl;
      return pack.items.map((item) => render(replaceList(t.t, pack, item))).filter((x) => x !== '').join(', ');
    }
    case 'cv': return render(t.t, t.q + decl);
    case 'ptr': {
      // Reference collapsing: & with & or && gives &, && with && gives &&.
      if (t.op !== '*' && t.t.k === 'ptr' && t.t.op !== '*') return render({ k: 'ptr', t: t.t.t, op: t.op === '&&' && t.t.op === '&&' ? '&&' : '&' }, decl);
      return t.t.k === 'fn' ? render(t.t, `(${t.op}${decl})`) : render(t.t, t.op + decl);
    }
    case 'pm': return t.t.k === 'fn' ? render(t.t, `(${render(t.cls)}::*${decl})`) : t.t.k === 'arr' ? render(t.t, `${render(t.cls)}::*${decl}`) : render(t.t, ` ${render(t.cls)}::*${decl}`);
    case 'arr': return render(t.t, decl ? ` (${decl.trimStart()}) [${t.dim}]` : ` [${t.dim}]`);
    case 'fn': {
      const ps = t.params.length === 1 && t.params[0].k === 'name' && t.params[0].s === 'void' ? '' : t.params.map((p) => render(p)).filter((x) => x !== '').join(', ');
      return `${t.ret ? render(t.ret) + ' ' : ''}${decl}(${ps})${t.q}`;
    }
  }
}
const nameOf = (t: T) => render(t);
function findList(t: T): Extract<T, { k: 'list' }> | undefined {
  tick();
  if (t.k === 'list') return t;
  if (t.k === 'ptr' || t.k === 'cv' || t.k === 'arr') return findList(t.t);
  if (t.k === 'pm') return findList(t.cls) ?? findList(t.t);
  if (t.k === 'fn') { for (const x of [...(t.ret ? [t.ret] : []), ...t.params]) { const f = findList(x); if (f) return f; } }
  return undefined;
}
function replaceList(t: T, list: T, item: T): T {
  tick();
  if (t === list) return item;
  switch (t.k) {
    case 'ptr': case 'cv': case 'arr': return { ...t, t: replaceList(t.t, list, item) };
    case 'pm': return { ...t, cls: replaceList(t.cls, list, item), t: replaceList(t.t, list, item) };
    case 'fn': return { ...t, ret: t.ret && replaceList(t.ret, list, item), params: t.params.map((p) => replaceList(p, list, item)) };
    default: return t;
  }
}

class Parser {
  i = 0;
  subs: T[] = [];
  tmpl: T[] = [];
  constructor(private s: string) {}
  peek(n = 0) { return this.s[this.i + n] ?? ''; }
  eat(p: string) { if (this.s.startsWith(p, this.i)) { this.i += p.length; return true; } return false; }
  need(p: string) { if (!this.eat(p)) throw new Fail(p); }
  number(): number {
    const neg = this.eat('n'); let j = this.i;
    while (/[0-9]/.test(this.s[j] ?? '')) j++;
    if (j === this.i) throw new Fail('number');
    const v = Number(this.s.slice(this.i, j)); this.i = j; return neg ? -v : v;
  }
  /** seq-id: base 36 with digits and capitals, then "_". */
  seq(): number {
    if (this.eat('_')) return 0;
    let v = 0, any = false;
    while (/[0-9A-Z]/.test(this.peek())) { v = v * 36 + parseInt(this.peek(), 36); this.i++; any = true; }
    if (!any) throw new Fail('seq');
    this.need('_'); return v + 1;
  }
  source(): string {
    const n = this.number();
    if (n <= 0 || this.i + n > this.s.length) throw new Fail('source');
    const id = this.s.slice(this.i, this.i + n); this.i += n;
    return id.startsWith('_GLOBAL__N') ? '(anonymous namespace)' : id;
  }

  // ── names ───────────────────────────────────────────────────────────────
  /** Encoding: a name, then (for functions) its parameter types. */
  encoding(top: boolean, noReturn = false): string {
    if (this.peek() === 'T' || (this.peek() === 'G' && /[VRT]/.test(this.peek(1)))) return this.special();
    const saveT = this.tmpl;
    const n = this.name();
    if (this.i >= this.s.length || this.peek() === 'E' || this.peek() === '.' || (!top && /[0-9_]/.test(this.peek()))) { if (!top) this.tmpl = saveT; return n.text; }
    this.tmpl = n.args ?? this.tmpl;
    let ret: T | undefined;
    if (n.args && !n.ctor) ret = this.type();
    const params: T[] = [];
    while (this.i < this.s.length && this.peek() !== 'E' && this.peek() !== '.') params.push(this.type());
    if (!params.length) throw new Fail('params');
    const ps = params.length === 1 && params[0].k === 'name' && params[0].s === 'void' ? '' : params.map((p) => render(p)).filter((x) => x !== '').join(', ');
    const out = `${ret && !noReturn ? render(ret) + ' ' : ''}${n.text}(${ps})${n.q}`;
    if (!top) this.tmpl = saveT;
    return held(out);
  }
  special(): string {
    const two = this.s.slice(this.i, this.i + 2);
    const simple: Record<string, string> = { TV: 'vtable for ', TT: 'VTT for ', TI: 'typeinfo for ', TS: 'typeinfo name for ' };
    if (simple[two]) { this.i += 2; return simple[two] + nameOf(this.type()); }
    if (two === 'Th' || two === 'Tv') {
      this.i += 2; const v = two === 'Tv';
      this.number(); if (v) { this.need('_'); this.number(); }
      this.need('_');
      return `${v ? 'virtual' : 'non-virtual'} thunk to ${this.encoding(false)}`;
    }
    if (two === 'Tc') {
      this.i += 2;
      for (let k = 0; k < 2; k++) { if (this.eat('h')) { this.number(); this.need('_'); } else { this.need('v'); this.number(); this.need('_'); this.number(); this.need('_'); } }
      return `covariant return thunk to ${this.encoding(false)}`;
    }
    if (two === 'TW') { this.i += 2; return `TLS wrapper function for ${this.name().text}`; }
    if (two === 'TH') { this.i += 2; return `TLS init function for ${this.name().text}`; }
    if (this.s.startsWith('GTt', this.i)) { this.i += 3; return `transaction clone for ${this.encoding(false)}`; }
    if (two === 'GV') { this.i += 2; return `guard variable for ${this.name().text}`; }
    if (two === 'GR') { this.i += 2; const n = this.name().text; if (this.peek() !== 'E' && this.i < this.s.length) { if (this.peek() !== '_') this.seq(); else this.i++; } return `reference temporary #0 for ${n}`; }
    throw new Fail('special');
  }
  /** Returns the printed name, its last template args (for T_ and the return type) and whether it ends in a constructor. */
  name(): { text: string; args?: T[]; ctor: boolean; q: string } {
    const c = this.peek();
    if (c === 'N') return this.nested();
    if (c === 'Z') return { ...this.local(), q: '' };
    let text: string, ctor = false, isSub = false;
    if (c === 'S' && this.peek(1) !== 't') {
      const sub = this.substitution(); text = nameOf(sub); isSub = true;
    } else {
      const std = this.eat('St');
      const u = this.unqualified(''); text = (std ? 'std::' : '') + u.text; ctor = u.ctor;
    }
    if (this.peek() === 'I') {
      if (!isSub) this.subs.push({ k: 'name', s: text });
      const args = this.templateArgs();
      return { text: text + (text.endsWith('<') ? ' ' : '') + angle(args.map((a) => render(a))), args, ctor, q: '' };
    }
    return { text, ctor, q: '' };
  }
  nested(): { text: string; args?: T[]; ctor: boolean; q: string } {
    this.need('N');
    let q = '';
    for (;;) { if (this.eat('r')) q = ' restrict' + q; else if (this.eat('V')) q = ' volatile' + q; else if (this.eat('K')) q = ' const' + q; else break; }
    if (this.eat('R')) q += ' &'; else if (this.eat('O')) q += ' &&';
    let cur = '', last = '', args: T[] | undefined, ctor = false, first = true;
    while (!this.eat('E')) {
      args = undefined; ctor = false;
      const c = this.peek();
      if (c === 'S' && first && this.peek(1) !== 't') {
        const short = STD_SHORT[this.peek(1)];
        if (short && /[CD]/.test(this.peek(2))) { this.i += 2; cur = short[1]; last = short[1].replace(/^std::/, '').replace(/<.*$/, ''); }
        else { const sub = this.substitution(); cur = nameOf(sub); last = cur.replace(/<.*$/, '').split('::').pop() ?? cur; }
      } else if (c === 'S' && this.peek(1) === 't' && first) { this.i += 2; const u = this.unqualified(''); cur = 'std::' + u.text; last = u.text; ctor = u.ctor; this.subs.push({ k: 'name', s: cur }); }
      else if (c === 'T') { const t = this.templateParam(); cur = nameOf(t); last = cur; this.subs.push({ k: 'name', s: cur }); }
      else if (c === 'D' && /[tT]/.test(this.peek(1))) { const t = this.type(); cur = nameOf(t); last = cur; }
      else if (c === 'I') {
        args = this.templateArgs();
        cur = held(cur + (cur.endsWith('<') ? ' ' : '') + angle(args.map((a) => render(a))));
        if (this.peek() !== 'E') this.subs.push({ k: 'name', s: cur });
        first = false; continue;
      } else if (c === 'M') { this.i++; continue; }
      else {
        const u = this.unqualified(last); ctor = u.ctor;
        cur = cur ? `${cur}::${u.text}` : u.text; last = u.text.replace(/\[abi:[^\]]*\]$/, '');
        if (this.peek() !== 'E') this.subs.push({ k: 'name', s: cur });
      }
      if (this.peek() === 'I') {
        args = this.templateArgs();
        cur = held(cur + (cur.endsWith('<') ? ' ' : '') + angle(args.map((a) => render(a))));
        if (this.peek() !== 'E') this.subs.push({ k: 'name', s: cur });
      }
      first = false;
    }
    if (!cur) throw new Fail('nested');
    return { text: cur, args, ctor, q };
  }
  local(): { text: string; args?: T[]; ctor: boolean } {
    this.need('Z');
    const outerSubs = this.subs.length;
    const enc = this.encoding(false, true);
    this.need('E');
    if (this.eat('s')) { this.discriminator(); return { text: `${enc}::string literal`, ctor: false }; }
    if (this.eat('d')) { if (this.peek() !== '_') this.number(); this.need('_'); }
    void outerSubs;
    const n = this.name();
    this.discriminator();
    return { text: held(`${enc}::${n.text}`), args: n.args, ctor: n.ctor };
  }
  discriminator() {
    if (this.peek() !== '_') return;
    if (this.peek(1) === '_') { this.i += 2; this.number(); this.need('_'); }
    else if (/[0-9]/.test(this.peek(1))) { this.i++; this.number(); }
  }
  unqualified(enclosing: string): { text: string; ctor: boolean } {
    const c = this.peek();
    let text: string, ctor = false;
    if (/[0-9]/.test(c)) text = this.source();
    else if (c === 'C' && /[1-5I]/.test(this.peek(1))) {
      this.i++; if (this.eat('I')) { this.i++; this.type(); } else this.i++;
      text = enclosing; ctor = true;
    } else if (c === 'D' && /[0-5]/.test(this.peek(1))) { this.i += 2; text = '~' + enclosing; ctor = true; }
    else if (c === 'U' && this.peek(1) === 't') { this.i += 2; const n = this.peek() === '_' ? 1 : this.number() + 2; this.need('_'); text = `{unnamed type#${n}}`; }
    else if (c === 'U' && this.peek(1) === 'l') {
      this.i += 2; const ps: T[] = [];
      while (!this.eat('E')) ps.push(this.type());
      const n = this.peek() === '_' ? 1 : this.number() + 2; this.need('_');
      const p = ps.length === 1 && ps[0].k === 'name' && ps[0].s === 'void' ? '' : ps.map((x) => render(x)).join(', ');
      text = `{lambda(${p})#${n}}`;
    } else if (c === 'D' && this.peek(1) === 'C') { this.i += 2; const ids: string[] = []; while (!this.eat('E')) ids.push(this.source()); text = `[${ids.join(', ')}]`; }
    else if (c === 'L') { this.i++; text = this.source(); this.discriminator(); }
    else text = this.operator();
    while (this.peek() === 'B') { this.i++; text += `[abi:${this.source()}]`; }
    return { text, ctor };
  }
  operator(): string {
    const two = this.s.slice(this.i, this.i + 2);
    if (two === 'cv') { this.i += 2; return 'operator ' + nameOf(this.type()); }
    if (two === 'li') { this.i += 2; return `operator"" ${this.source()}`; }
    if (this.peek() === 'v' && /[0-9]/.test(this.peek(1))) { this.i += 2; return 'operator ' + this.source(); }
    const op = OPS[two];
    if (!op) throw new Fail('operator ' + two);
    this.i += 2;
    return 'operator' + (/^[a-z]/.test(op[0]) ? ' ' : '') + op[0].trimEnd();
  }

  // ── types ───────────────────────────────────────────────────────────────
  type(): T {
    const c = this.peek();
    if (BUILTIN[c]) { this.i++; return { k: 'name', s: BUILTIN[c] }; }
    if (c === 'D' && BUILTIN_D[this.peek(1)]) { this.i += 2; return { k: 'name', s: BUILTIN_D[this.s[this.i - 1]] }; }
    if (this.s.startsWith('DF16b', this.i)) { this.i += 5; return { k: 'name', s: 'std::bfloat16_t' }; }
    if (c === 'D' && this.peek(1) === 'F') { this.i += 2; const n = this.number(); const x = this.eat('x'); this.eat('_'); return { k: 'name', s: `_Float${n}${x ? 'x' : ''}` }; }
    if (c === 'D' && /[BU]/.test(this.peek(1))) { const u = this.peek(1) === 'U'; this.i += 2; const n = this.number(); this.need('_'); return { k: 'name', s: `${u ? 'unsigned ' : ''}_BitInt(${n})` }; }
    if (c === 'u') { this.i++; const t: T = { k: 'name', s: this.source() }; this.subs.push(t); return t; }
    let t: T;
    if (/[rVK]/.test(c)) {
      let q = '';
      for (;;) { if (this.eat('r')) q = ' restrict' + q; else if (this.eat('V')) q = ' volatile' + q; else if (this.eat('K')) q = ' const' + q; else break; }
      const inner = this.type();
      if (inner.k === 'fn') t = { ...inner, q: inner.q + q };
      else t = { k: 'cv', t: inner, q };
    } else if (c === 'U') {
      this.i++; const q = this.source();
      if (this.peek() === 'I') this.templateArgs();
      const inner = this.type(); t = { k: 'cv', t: inner, q: ' ' + q };
    } else if (c === 'P' || c === 'R' || c === 'O') { this.i++; t = { k: 'ptr', t: this.type(), op: c === 'P' ? '*' : c === 'R' ? '&' : '&&' }; }
    else if (c === 'C' || c === 'G') { this.i++; t = { k: 'cv', t: this.type(), q: c === 'C' ? ' _Complex' : ' _Imaginary' }; }
    else if (c === 'F') t = this.fnType();
    else if (c === 'D' && /[oOwx]/.test(this.peek(1))) {
      // exception specifications on function types
      if (this.eat('Do')) { /* noexcept */ } else if (this.eat('DO')) { this.expression(); this.need('E'); } else if (this.eat('Dw')) { while (!this.eat('E')) this.type(); } else this.eat('Dx');
      const f = this.fnType(); t = { ...f, q: f.k === 'fn' ? f.q + ' noexcept' : '' } as T;
    } else if (c === 'A') {
      this.i++; let dim = '';
      if (/[0-9]/.test(this.peek())) dim = String(this.number()); else if (this.peek() !== '_') dim = this.expression();
      this.need('_'); t = { k: 'arr', t: this.type(), dim };
    } else if (c === 'M') { this.i++; const cls = this.type(); t = { k: 'pm', cls, t: this.type() }; }
    else if (c === 'T') {
      t = this.templateParam(); this.subs.push(t);
      if (this.peek() === 'I') { const args = this.templateArgs(); t = { k: 'name', s: nameOf(t) + angle(args.map((a) => render(a))) }; }
      else return t;
    } else if (c === 'D' && this.peek(1) === 'p') { this.i += 2; t = { k: 'pack', t: this.type() }; }
    else if (c === 'D' && /[tT]/.test(this.peek(1))) { this.i += 2; t = { k: 'name', s: `decltype (${this.expression()})` }; this.need('E'); }
    else if (c === 'S' && this.peek(1) !== 't') {
      const sub = this.substitution();
      if (this.peek() !== 'I') return sub;
      const args = this.templateArgs();
      t = { k: 'name', s: nameOf(sub) + angle(args.map((a) => render(a))) };
    } else {
      // class or enum name (Ts/Tu/Te prefixes are elaborated type specifiers)
      if (c === 'T' && /[sue]/.test(this.peek(1))) this.i += 2;
      t = { k: 'name', s: this.name().text };
    }
    this.subs.push(t);
    return t;
  }
  fnType(): T {
    this.need('F'); this.eat('Y');
    const ret = this.type(); const params: T[] = [];
    let q = '';
    while (!this.eat('E')) {
      if (this.peek() === 'R' && this.peek(1) === 'E') { this.i++; q = ' &'; continue; }
      if (this.peek() === 'O' && this.peek(1) === 'E') { this.i++; q = ' &&'; continue; }
      params.push(this.type());
    }
    return { k: 'fn', ret, params, q };
  }
  templateParam(): T {
    this.need('T');
    const n = this.seq();
    const t = this.tmpl[n];
    if (!t) return { k: 'name', s: `auto:${n + 1}` };
    return t;
  }
  substitution(): T {
    this.need('S');
    const c = this.peek();
    if (STD_SHORT[c]) { this.i++; return { k: 'name', s: STD_SHORT[c][1] }; }
    const n = this.seq();
    const t = this.subs[n];
    if (!t) throw new Fail('substitution');
    return t;
  }
  templateArgs(): T[] {
    this.need('I');
    const out: T[] = [];
    while (!this.eat('E')) out.push(this.templateArg());
    return out;
  }
  templateArg(): T {
    const c = this.peek();
    if (c === 'L') return { k: 'name', s: this.literal() };
    if (c === 'X') { this.i++; const e = this.expression(); this.need('E'); return { k: 'name', s: e }; }
    if (c === 'J') { this.i++; const items: T[] = []; while (!this.eat('E')) items.push(this.templateArg()); return { k: 'list', items }; }
    return this.type();
  }
  literal(): string {
    this.need('L');
    if (this.eat('_Z')) { const e = this.encoding(false); this.need('E'); return e; }
    if (this.peek() === 'Z') { const e = this.encoding(false); this.need('E'); return e; }
    const t = this.type();
    const tn = nameOf(t);
    if (tn === 'decltype(nullptr)') { this.eat('0'); this.need('E'); return 'nullptr'; }
    let j = this.i; while (j < this.s.length && this.s[j] !== 'E') j++;
    let v = this.s.slice(this.i, j); this.i = j + 1;
    if (j >= this.s.length) throw new Fail('literal');
    if (v.startsWith('n')) v = '-' + v.slice(1);
    const suffix: Record<string, string> = { int: '', 'unsigned int': 'u', long: 'l', 'unsigned long': 'ul', 'long long': 'll', 'unsigned long long': 'ull' };
    if (tn === 'bool' && (v === '0' || v === '1')) return v === '1' ? 'true' : 'false';
    if (tn in suffix) return v + suffix[tn];
    return `(${tn})${v}`;
  }
  /** Expressions inside template arguments and decltype (the common forms). */
  expression(): string { return held(this.expressed()); }
  private expressed(): string {
    const two = this.s.slice(this.i, this.i + 2);
    if (this.peek() === 'L') return this.literal();
    if (this.peek() === 'T') return nameOf(this.templateParam());
    if (two === 'fp') { this.i += 2; while (/[rVK]/.test(this.peek())) this.i++; const n = this.peek() === '_' ? 0 : this.number() + 1; this.need('_'); return n ? `{parm#${n + 1}}` : '{parm#1}'; }
    if (two === 'fL') { this.i += 2; this.number(); this.need('p'); while (/[rVK]/.test(this.peek())) this.i++; const n = this.peek() === '_' ? 0 : this.number() + 1; this.need('_'); return `{parm#${n + 1}}`; }
    if (two === 'sr') { this.i += 2; const t = this.type(); const u = this.unqualified(''); let s = `${nameOf(t)}::${u.text}`; if (this.peek() === 'I') s += angle(this.templateArgs().map((a) => render(a))); return s; }
    if (two === 'st' || two === 'at') { this.i += 2; return `${two === 'st' ? 'sizeof' : 'alignof'} (${nameOf(this.type())})`; }
    if (two === 'sZ') { this.i += 2; return `sizeof...(${this.expression()})`; }
    if (two === 'cv') {
      this.i += 2; const t = nameOf(this.type());
      if (this.eat('_')) { const xs: string[] = []; while (!this.eat('E')) xs.push(this.expression()); return `(${t})(${xs.join(', ')})`; }
      return `(${t})(${this.expression()})`;
    }
    if (two === 'cl') { this.i += 2; const f = this.expression(); const xs: string[] = []; while (!this.eat('E')) xs.push(this.expression()); return `${f}(${xs.join(', ')})`; }
    if (two === 'dt' || two === 'pt') { this.i += 2; const a = this.expression(); const u = this.unqualified(''); return `${a}${two === 'dt' ? '.' : '->'}${u.text}`; }
    if (/^[0-9]/.test(this.peek())) { const u = this.unqualified(''); let s = u.text; if (this.peek() === 'I') s += angle(this.templateArgs().map((a) => render(a))); return s; }
    const op = OPS[two];
    if (op) {
      this.i += 2;
      if (op[1] === 1) { const a = this.expression(); return /^(sizeof|alignof)/.test(op[0]) ? `${op[0].trim()} (${a})` : `${op[0]}(${a})`; }
      if (op[1] === 2) { const a = this.expression(), b = this.expression(); return `(${a})${op[0]}(${b})`; }
      const a = this.expression(), b = this.expression(), d = this.expression(); return `(${a})?(${b}):(${d})`;
    }
    throw new Fail('expression ' + two);
  }
}

/** Demangles an Itanium C++ name (_Z…). Clone suffixes such as ".constprop.0" are shown as " [clone .constprop.0]". */
export function demangleCpp(mangled: string): string {
  const m = /^_?_Z/.exec(mangled);
  if (!m) return mangled;
  work = 0;
  try {
    const p = new Parser(mangled.slice(m[0].length));
    let out = p.encoding(true);
    const rest = mangled.slice(m[0].length + p.i);
    if (rest) {
      const clones = /^((\.[A-Za-z_]+(\.\d+)*|\.\d+)+)$/.exec(rest);
      if (!clones) return mangled;
      for (const c of rest.match(/\.[A-Za-z_]+(\.\d+)*|\.\d+/g) ?? []) out += ` [clone ${c}]`;
    }
    return held(out);
  } catch (e) {
    if (e instanceof Fail || e instanceof RangeError) return mangled;
    throw e;
  }
}
