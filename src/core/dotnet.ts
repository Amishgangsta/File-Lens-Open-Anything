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
 * .NET assembly metadata (ECMA-335 partition II): the assembly's name and version, the
 * assemblies it references, its types and members, calls into native libraries (P/Invoke),
 * embedded resources, and the text strings in its code (#US heap).
 */

export type DotnetType = { namespace: string; name: string; fullName: string; kind: 'class' | 'interface' | 'struct' | 'enum' | 'delegate'; visibility: 'public' | 'internal' | 'nested'; methods: number; fields: number; extends?: string };
export type DotnetReport = {
  runtime: string;
  assembly?: { name: string; version: string; culture: string; publicKey: boolean };
  references: Array<{ name: string; version: string }>;
  types: DotnetType[];
  methodCount: number;
  pinvoke: Array<{ library: string; function: string; method: string; type: string }>;
  resources: string[];
  moduleRefs: string[];
  userStrings: string[];
  userStringCount: number;
  /** Framework and library members the code refers to, as "Namespace.Type::Member". */
  memberRefs: string[];
  warnings: string[];
};

type Col = 'u16' | 'u32' | 'str' | 'guid' | 'blob' | `T${number}` | `C${string}`;

// Column layouts of tables 0x00–0x2C.
const SCHEMA: Col[][] = [
  ['u16', 'str', 'guid', 'guid', 'guid'], // 00 Module
  ['CResolutionScope', 'str', 'str'], // 01 TypeRef
  ['u32', 'str', 'str', 'CTypeDefOrRef', 'T4', 'T6'], // 02 TypeDef
  ['T4'], // 03 FieldPtr
  ['u16', 'str', 'blob'], // 04 Field
  ['T6'], // 05 MethodPtr
  ['u32', 'u16', 'u16', 'str', 'blob', 'T8'], // 06 MethodDef
  ['T8'], // 07 ParamPtr
  ['u16', 'u16', 'str'], // 08 Param
  ['T2', 'CTypeDefOrRef'], // 09 InterfaceImpl
  ['CMemberRefParent', 'str', 'blob'], // 0A MemberRef
  ['u16', 'CHasConstant', 'blob'], // 0B Constant
  ['CHasCustomAttribute', 'CCustomAttributeType', 'blob'], // 0C CustomAttribute
  ['CHasFieldMarshal', 'blob'], // 0D FieldMarshal
  ['u16', 'CHasDeclSecurity', 'blob'], // 0E DeclSecurity
  ['u16', 'u32', 'T2'], // 0F ClassLayout
  ['u32', 'T4'], // 10 FieldLayout
  ['blob'], // 11 StandAloneSig
  ['T2', 'T20'], // 12 EventMap
  ['T20'], // 13 EventPtr
  ['u16', 'str', 'CTypeDefOrRef'], // 14 Event
  ['T2', 'T23'], // 15 PropertyMap
  ['T23'], // 16 PropertyPtr
  ['u16', 'str', 'blob'], // 17 Property
  ['u16', 'T6', 'CHasSemantics'], // 18 MethodSemantics
  ['T2', 'CMethodDefOrRef', 'CMethodDefOrRef'], // 19 MethodImpl
  ['str'], // 1A ModuleRef
  ['blob'], // 1B TypeSpec
  ['u16', 'CMemberForwarded', 'str', 'T26'], // 1C ImplMap
  ['u32', 'T4'], // 1D FieldRVA
  ['u32', 'u32'], // 1E EncLog
  ['u32'], // 1F EncMap
  ['u32', 'u16', 'u16', 'u16', 'u16', 'u32', 'blob', 'str', 'str'], // 20 Assembly
  ['u32'], // 21 AssemblyProcessor
  ['u32', 'u32', 'u32'], // 22 AssemblyOS
  ['u16', 'u16', 'u16', 'u16', 'u32', 'blob', 'str', 'str', 'blob'], // 23 AssemblyRef
  ['u32', 'T35'], // 24 AssemblyRefProcessor
  ['u32', 'u32', 'u32', 'T35'], // 25 AssemblyRefOS
  ['u32', 'str', 'blob'], // 26 File
  ['u32', 'u32', 'str', 'str', 'CImplementation'], // 27 ExportedType
  ['u32', 'u32', 'str', 'CImplementation'], // 28 ManifestResource
  ['T2', 'T2'], // 29 NestedClass
  ['u16', 'u16', 'CTypeOrMethodDef', 'str'], // 2A GenericParam
  ['CMethodDefOrRef', 'blob'], // 2B MethodSpec
  ['T42', 'CTypeDefOrRef'], // 2C GenericParamConstraint
];

const CODED: Record<string, { bits: number; tables: number[] }> = {
  TypeDefOrRef: { bits: 2, tables: [0x02, 0x01, 0x1b] },
  HasConstant: { bits: 2, tables: [0x04, 0x08, 0x17] },
  HasCustomAttribute: { bits: 5, tables: [0x06, 0x04, 0x01, 0x02, 0x08, 0x09, 0x0a, 0x00, 0x0e, 0x17, 0x14, 0x11, 0x1a, 0x1b, 0x20, 0x23, 0x26, 0x27, 0x28, 0x2a, 0x2c, 0x2b] },
  HasFieldMarshal: { bits: 1, tables: [0x04, 0x08] },
  HasDeclSecurity: { bits: 2, tables: [0x02, 0x06, 0x20] },
  MemberRefParent: { bits: 3, tables: [0x02, 0x01, 0x1a, 0x06, 0x1b] },
  HasSemantics: { bits: 1, tables: [0x14, 0x17] },
  MethodDefOrRef: { bits: 1, tables: [0x06, 0x0a] },
  MemberForwarded: { bits: 1, tables: [0x04, 0x06] },
  Implementation: { bits: 2, tables: [0x26, 0x23, 0x27] },
  CustomAttributeType: { bits: 3, tables: [0x06, 0x0a] },
  ResolutionScope: { bits: 2, tables: [0x00, 0x1a, 0x23, 0x01] },
  TypeOrMethodDef: { bits: 1, tables: [0x02, 0x06] },
};

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Compressed unsigned integer used for blob and #US lengths. */
function compressed(b: Uint8Array, o: number): { value: number; size: number } {
  const x = b[o];
  if ((x & 0x80) === 0) return { value: x, size: 1 };
  if ((x & 0xc0) === 0x80) return { value: ((x & 0x3f) << 8) | b[o + 1], size: 2 };
  return { value: ((x & 0x1f) << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3], size: 4 };
}

export function readDotnetMetadata(file: Uint8Array, md: number): DotnetReport {
  const warnings: string[] = [];
  const verLen = u32(file, md + 12);
  const runtime = new TextDecoder().decode(file.subarray(md + 16, md + 16 + verLen)).replace(/\0+$/, '');
  let p = md + 16 + verLen;
  const nStreams = u16(file, p + 2);
  p += 4;
  const streams: Record<string, { off: number; size: number }> = {};
  for (let i = 0; i < nStreams; i++) {
    const off = u32(file, p), size = u32(file, p + 4);
    let e = p + 8;
    while (file[e] !== 0 && e < p + 40) e++;
    const name = new TextDecoder('latin1').decode(file.subarray(p + 8, e));
    streams[name] = { off: md + off, size };
    p = (e + 1 + 3) & ~3;
  }
  const tables = streams['#~'] ?? streams['#-'];
  const strings = streams['#Strings'], blobs = streams['#Blob'], us = streams['#US'];
  const empty: DotnetReport = { runtime, references: [], types: [], methodCount: 0, pinvoke: [], resources: [], moduleRefs: [], userStrings: [], userStringCount: 0, memberRefs: [], warnings };
  if (!tables || !strings) { warnings.push('The metadata tables were not found.'); return empty; }

  const str = (i: number) => {
    let e = strings.off + i;
    const end = strings.off + strings.size;
    while (e < end && file[e] !== 0) e++;
    return new TextDecoder().decode(file.subarray(strings.off + i, e));
  };
  const blob = (i: number): Uint8Array => {
    if (!blobs) return new Uint8Array();
    const c = compressed(file, blobs.off + i);
    return file.subarray(blobs.off + i + c.size, blobs.off + i + c.size + c.value);
  };

  const t = tables.off;
  const heapSizes = file[t + 6];
  const validLo = u32(file, t + 8), validHi = u32(file, t + 12);
  const rows: number[] = new Array(64).fill(0);
  let q = t + 24;
  for (let i = 0; i < 64; i++) {
    const present = i < 32 ? (validLo >>> i) & 1 : (validHi >>> (i - 32)) & 1;
    if (present) { rows[i] = u32(file, q); q += 4; }
  }
  if (heapSizes & 0x40) q += 4; // extra data in uncompressed (#-) streams
  const strSize = heapSizes & 1 ? 4 : 2, guidSize = heapSizes & 2 ? 4 : 2, blobSize = heapSizes & 4 ? 4 : 2;
  const colSize = (c: Col): number => {
    if (c === 'u16') return 2;
    if (c === 'u32') return 4;
    if (c === 'str') return strSize;
    if (c === 'guid') return guidSize;
    if (c === 'blob') return blobSize;
    if (c[0] === 'T') return rows[Number(c.slice(1))] < 0x10000 ? 2 : 4;
    const ci = CODED[c.slice(1)];
    const max = Math.max(...ci.tables.map((x) => rows[x]));
    return max < 1 << (16 - ci.bits) ? 2 : 4;
  };
  const tableStart: number[] = [], rowSize: number[] = [];
  for (let i = 0; i < SCHEMA.length; i++) {
    tableStart[i] = q;
    rowSize[i] = SCHEMA[i].reduce((n, c) => n + colSize(c), 0);
    q += rowSize[i] * rows[i];
  }
  for (let i = SCHEMA.length; i < 64; i++) if (rows[i]) warnings.push(`Unknown metadata table 0x${i.toString(16)} is present; later tables may be misread.`);

  /** Reads row r (1-based) of table n as numbers per column. */
  const row = (n: number, r: number): number[] => {
    let o = tableStart[n] + (r - 1) * rowSize[n];
    return SCHEMA[n].map((c) => { const s = colSize(c); const v = s === 2 ? u16(file, o) : u32(file, o); o += s; return v; });
  };
  const decode = (coded: string, v: number) => {
    const ci = CODED[coded];
    return { table: ci.tables[v & ((1 << ci.bits) - 1)], index: v >>> ci.bits };
  };

  // Type names (with nesting).
  const typeDefs = Array.from({ length: rows[0x02] }, (_, i) => row(0x02, i + 1));
  const typeRefs = Array.from({ length: rows[0x01] }, (_, i) => row(0x01, i + 1));
  const enclosing = new Map<number, number>();
  for (let i = 1; i <= rows[0x29]; i++) { const [nested, outer] = row(0x29, i); enclosing.set(nested, outer); }
  const defName = (i: number, depth = 0): string => {
    const r = typeDefs[i - 1];
    if (!r) return '?';
    const outer = enclosing.get(i);
    if (outer && depth < 20) return `${defName(outer, depth + 1)}+${str(r[1])}`;
    return r[2] ? `${str(r[2])}.${str(r[1])}` : str(r[1]);
  };
  const refName = (i: number): string => { const r = typeRefs[i - 1]; return r ? (r[2] ? `${str(r[2])}.${str(r[1])}` : str(r[1])) : '?'; };
  const typeOrRef = (v: number) => { const { table, index } = decode('TypeDefOrRef', v); return index === 0 ? undefined : table === 0x02 ? defName(index) : table === 0x01 ? refName(index) : '(generic type)'; };

  const types: DotnetType[] = [];
  for (let i = 1; i <= typeDefs.length; i++) {
    const r = typeDefs[i - 1];
    const name = str(r[1]);
    if (i === 1 && name === '<Module>') continue;
    const next = typeDefs[i];
    const methods = (next ? next[5] : rows[0x06] + 1) - r[5];
    const fields = (next ? next[4] : rows[0x04] + 1) - r[4];
    const flags = r[0];
    const ext = typeOrRef(r[3]);
    const kind: DotnetType['kind'] = flags & 0x20 ? 'interface' : ext === 'System.Enum' ? 'enum' : ext === 'System.ValueType' ? 'struct' : ext === 'System.MulticastDelegate' ? 'delegate' : 'class';
    const vis = flags & 7;
    types.push({ namespace: str(r[2]), name, fullName: defName(i), kind, visibility: vis === 1 ? 'public' : vis === 0 ? 'internal' : 'nested', methods: Math.max(0, methods), fields: Math.max(0, fields), extends: ext });
  }

  // Assembly and references.
  let assembly: DotnetReport['assembly'];
  if (rows[0x20]) {
    const a = row(0x20, 1);
    assembly = { name: str(a[7]), version: `${a[1]}.${a[2]}.${a[3]}.${a[4]}`, culture: str(a[8]) || 'neutral', publicKey: blob(a[6]).length > 0 };
  }
  const references = Array.from({ length: rows[0x23] }, (_, i) => { const a = row(0x23, i + 1); return { name: str(a[6]), version: `${a[0]}.${a[1]}.${a[2]}.${a[3]}` }; });

  const moduleRefs = Array.from({ length: rows[0x1a] }, (_, i) => str(row(0x1a, i + 1)[0]));
  // P/Invoke: ImplMap rows point at a method and a ModuleRef (the native library).
  const methodOwner = (m: number) => { let lo = 0, hi = typeDefs.length - 1, best = 0; while (lo <= hi) { const mid = (lo + hi) >> 1; if (typeDefs[mid][5] <= m) { best = mid; lo = mid + 1; } else hi = mid - 1; } return best + 1; };
  const pinvoke: DotnetReport['pinvoke'] = [];
  for (let i = 1; i <= rows[0x1c]; i++) {
    const [, fwd, importName, scope] = row(0x1c, i);
    const { table, index } = decode('MemberForwarded', fwd);
    const method = table === 0x06 && index ? str(row(0x06, index)[3]) : '?';
    pinvoke.push({ library: moduleRefs[scope - 1] ?? '?', function: str(importName), method, type: table === 0x06 && index ? defName(methodOwner(index)) : '?' });
  }

  const resources = Array.from({ length: rows[0x28] }, (_, i) => str(row(0x28, i + 1)[2]));

  // Member references: what the code calls in other assemblies (and generic instances).
  const memberRefs = new Set<string>();
  for (let i = 1; i <= rows[0x0a] && memberRefs.size < 30000; i++) {
    const [parent, name] = row(0x0a, i);
    const { table, index } = decode('MemberRefParent', parent);
    const owner = table === 0x01 ? refName(index) : table === 0x02 ? defName(index) : table === 0x1a ? moduleRefs[index - 1] ?? '?' : table === 0x1b ? '(generic type)' : '?';
    memberRefs.add(`${owner}::${str(name)}`);
  }

  // #US: user strings (text literals in the code).
  const userStrings: string[] = [];
  let userStringCount = 0;
  if (us) {
    let o = us.off + 1;
    const end = us.off + us.size;
    while (o < end) {
      const c = compressed(file, o);
      if (c.value === 0) { o += c.size; continue; }
      const len = c.value - 1; // last byte is a flag
      let s = '';
      for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(u16(file, o + c.size + k));
      userStringCount++;
      if (userStrings.length < 20000) userStrings.push(s);
      o += c.size + c.value;
    }
  }

  return { runtime, assembly, references, types, methodCount: rows[0x06], pinvoke, resources, moduleRefs, userStrings, userStringCount, memberRefs: [...memberRefs].sort(), warnings };
}

// ── Findings ────────────────────────────────────────────────────────────────

export type DotnetFinding = { id: string; severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string; locations: string[] };

const DOTNET_CAPS: Array<{ id: string; title: string; severity: DotnetFinding['severity']; detail: string; any: RegExp }> = [
  { id: 'dn-load-bytes', title: 'Loads .NET code from bytes at run time', severity: 'medium', detail: 'Assembly.Load with a byte array runs code that is not in this file, a common way to hide a payload.', any: /^System\.Reflection\.Assembly::(Load|LoadFrom|LoadFile|UnsafeLoadFrom)$/ },
  { id: 'dn-process', title: 'Starts other programs', severity: 'info', detail: 'Process.Start runs other programs or opens files and links.', any: /^System\.Diagnostics\.Process::Start$/ },
  { id: 'dn-download', title: 'Downloads from the internet', severity: 'info', detail: 'Uses .NET web clients.', any: /^System\.Net\.(WebClient::(Download|Upload)\w*|Http\.HttpClient::(Get|Post|Send)\w*|WebRequest::Create)$/ },
  { id: 'dn-registry', title: 'Reads or writes the Windows registry', severity: 'info', detail: 'Uses Microsoft.Win32.Registry.', any: /^Microsoft\.Win32\.(Registry|RegistryKey)::/ },
  { id: 'dn-crypto', title: 'Uses encryption', severity: 'info', detail: 'Uses .NET cryptography (also used for normal HTTPS and hashing).', any: /^System\.Security\.Cryptography\.(Aes|Rijndael\w*|TripleDES|DES|RSA\w*|CryptoStream|ProtectedData)::/ },
  { id: 'dn-native-pointer', title: 'Calls native code through function pointers', severity: 'medium', detail: 'Marshal.GetDelegateForFunctionPointer turns a raw address into a callable function, used by loaders and by legitimate interop.', any: /^System\.Runtime\.InteropServices\.Marshal::GetDelegateForFunctionPointer/ },
  { id: 'dn-dynamic-code', title: 'Builds and runs code at run time', severity: 'low', detail: 'Reflection.Emit, compiled expressions or code compilers create new code while running.', any: /^System\.Reflection\.Emit\.(DynamicMethod|ILGenerator|AssemblyBuilder|ModuleBuilder|TypeBuilder|MethodBuilder)::|^System\.CodeDom\.Compiler\.(CodeDomProvider|ICodeCompiler|CompilerParameters)::|^Microsoft\.CSharp\.CSharpCodeProvider::|^System\.Linq\.Expressions\.(Expression|LambdaExpression|Expression`1)::Compile$/ },
  { id: 'dn-keyboard', title: 'Watches the keyboard', severity: 'medium', detail: 'Reads key states or installs keyboard hooks.', any: /::(GetAsyncKeyState|SetWindowsHookEx\w*)$/ },
  { id: 'dn-screen', title: 'Can copy the screen', severity: 'info', detail: 'Graphics.CopyFromScreen takes screenshots (also used by normal screenshot tools).', any: /^System\.Drawing\.Graphics::CopyFromScreen$/ },
];

export function dotnetFindings(m: DotnetReport): DotnetFinding[] {
  const out: DotnetFinding[] = [];
  const all = [...m.memberRefs, ...m.pinvoke.map((p) => `${p.library}::${p.function}`)];
  for (const c of DOTNET_CAPS) {
    const hits = all.filter((x) => c.any.test(x));
    if (hits.length) out.push({ id: c.id, severity: c.severity, title: c.title, detail: c.detail, locations: hits.slice(0, 8) });
  }
  if (m.pinvoke.length) {
    const libs = [...new Set(m.pinvoke.map((p) => p.library))];
    out.push({ id: 'dn-pinvoke', severity: 'info', title: `Calls native libraries directly (${m.pinvoke.length} functions in ${libs.length} libraries)`, detail: 'P/Invoke calls go straight to native code outside .NET\'s safety checks.', locations: libs.slice(0, 10) });
  }
  const odd = m.types.filter((t) => !/^[\w<>`.$+-]+$/.test(t.name) || /^[a-zA-Z]{1,2}$/.test(t.name));
  if (m.types.length > 20 && odd.length / m.types.length > 0.3) out.push({ id: 'dn-obfuscated', severity: 'low', title: `Names look obfuscated (${odd.length} of ${m.types.length} types)`, detail: 'Very short or unreadable type names suggest an obfuscator renamed the code.', locations: odd.slice(0, 8).map((t) => t.fullName) });
  return out;
}
