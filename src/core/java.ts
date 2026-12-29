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
 * Java class files (JVM spec chapter 4) and JAR archives: each class's name, superclass,
 * interfaces, methods, the methods it calls (constant pool references) and its string
 * constants; and findings across a JAR.
 */

export type JavaClass = {
  name: string;
  superName?: string;
  interfaces: string[];
  version: number;
  javaVersion: string;
  access: string[];
  fields: number;
  methods: Array<{ name: string; descriptor: string }>;
  /** "pkg.Class.method" for every method reference in the constant pool. */
  calls: string[];
  strings: string[];
};

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** Java's modified UTF-8 (NUL as C0 80, supplementary characters as surrogate pairs). */
function mutf8(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length;) {
    const x = b[i];
    if (x < 0x80) { s += String.fromCharCode(x); i++; }
    else if ((x & 0xe0) === 0xc0) { s += String.fromCharCode(((x & 0x1f) << 6) | (b[i + 1] & 0x3f)); i += 2; }
    else { s += String.fromCharCode(((x & 0x0f) << 12) | ((b[i + 1] & 0x3f) << 6) | (b[i + 2] & 0x3f)); i += 3; }
  }
  return s;
}

const dots = (internal: string) => internal.replace(/\//g, '.');

export function parseClass(b: Uint8Array): JavaClass {
  if (b.length < 10 || u32(b, 0) !== 0xcafebabe) throw new Error('Not a Java class file.');
  const major = u16(b, 6);
  const count = u16(b, 8);
  type Entry = { tag: number; a?: number; b?: number; text?: string };
  const cp: Entry[] = new Array(count);
  let o = 10;
  for (let i = 1; i < count; i++) {
    const tag = b[o];
    switch (tag) {
      case 1: { const len = u16(b, o + 1); cp[i] = { tag, text: mutf8(b.subarray(o + 3, o + 3 + len)) }; o += 3 + len; break; }
      case 3: case 4: cp[i] = { tag }; o += 5; break;
      case 5: case 6: cp[i] = { tag }; o += 9; i++; break; // takes two slots
      case 7: case 8: case 16: case 19: case 20: cp[i] = { tag, a: u16(b, o + 1) }; o += 3; break;
      case 9: case 10: case 11: case 12: case 17: case 18: cp[i] = { tag, a: u16(b, o + 1), b: u16(b, o + 3) }; o += 5; break;
      case 15: cp[i] = { tag, a: b[o + 1], b: u16(b, o + 2) }; o += 4; break;
      default: throw new Error(`Unknown constant pool tag ${tag} at entry ${i}.`);
    }
  }
  const utf = (i: number) => cp[i]?.text ?? '';
  const className = (i: number) => dots(utf(cp[i]?.a ?? 0));
  const access = u16(b, o);
  const name = className(u16(b, o + 2));
  const superIdx = u16(b, o + 4);
  const nIf = u16(b, o + 6);
  const interfaces = Array.from({ length: nIf }, (_, k) => className(u16(b, o + 8 + k * 2)));
  o += 8 + nIf * 2;
  const skipMembers = (collect?: (name: string, desc: string) => void) => {
    const n = u16(b, o);
    o += 2;
    for (let k = 0; k < n; k++) {
      collect?.(utf(u16(b, o + 2)), utf(u16(b, o + 4)));
      const attrs = u16(b, o + 6);
      o += 8;
      for (let a = 0; a < attrs; a++) o += 6 + u32(b, o + 2);
    }
    return n;
  };
  const fields = skipMembers();
  const methods: JavaClass['methods'] = [];
  skipMembers((n, d) => methods.push({ name: n, descriptor: d }));

  const calls = new Set<string>(), strings: string[] = [];
  for (let i = 1; i < count; i++) {
    const e = cp[i];
    if (!e) continue;
    if (e.tag === 10 || e.tag === 11) {
      const owner = className(e.a!);
      const nat = cp[e.b!];
      calls.add(`${owner}.${utf(nat?.a ?? 0)}`);
    } else if (e.tag === 8) strings.push(utf(e.a!));
  }
  const flags: Array<[number, string]> = [[0x1, 'public'], [0x10, 'final'], [0x200, 'interface'], [0x400, 'abstract'], [0x2000, 'annotation'], [0x4000, 'enum'], [0x8000, 'module']];
  return {
    name, superName: superIdx ? className(superIdx) : undefined, interfaces, version: major,
    javaVersion: major >= 49 ? String(major - 44) : major === 48 ? '1.4' : major === 47 ? '1.3' : major === 46 ? '1.2' : '1.1',
    access: flags.filter(([bit]) => access & bit).map(([, n]) => n), fields, methods, calls: [...calls].sort(), strings,
  };
}

// ── JAR ─────────────────────────────────────────────────────────────────────

export type JavaFinding = { id: string; severity: 'high' | 'medium' | 'low' | 'info'; title: string; detail: string; locations: string[] };

const JAVA_CAPS: Array<{ id: string; title: string; severity: JavaFinding['severity']; detail: string; any: RegExp }> = [
  { id: 'java-exec', title: 'Runs system commands', severity: 'medium', detail: 'Runtime.exec or ProcessBuilder starts other programs.', any: /^java\.lang\.(Runtime\.exec|ProcessBuilder\.start)$/ },
  { id: 'java-classloader', title: 'Loads classes at run time', severity: 'medium', detail: 'Defines classes from bytes or loads code from URLs, which can bring in code that is not in the JAR.', any: /^java\.(lang\.ClassLoader\.defineClass|net\.URLClassLoader\.<init>|lang\.invoke\.MethodHandles\$Lookup\.defineClass)$/ },
  { id: 'java-deserialize', title: 'Reads serialized Java objects', severity: 'medium', detail: 'ObjectInputStream.readObject on untrusted data is a classic remote-code-execution risk.', any: /^java\.io\.ObjectInputStream\.readObject$/ },
  { id: 'java-jndi', title: 'Looks up names through JNDI', severity: 'medium', detail: 'JNDI lookups with attacker-controlled names were the core of the Log4Shell attack.', any: /^javax\.naming\.(InitialContext|Context|directory\.InitialDirContext)\.lookup$/ },
  { id: 'java-native', title: 'Loads native libraries (JNI)', severity: 'info', detail: 'System.loadLibrary / System.load runs native code outside the JVM.', any: /^java\.lang\.(System|Runtime)\.(loadLibrary|load)$/ },
  { id: 'java-reflection', title: 'Calls methods by reflection', severity: 'info', detail: 'Method.invoke and Class.forName hide which code is called.', any: /^java\.lang\.(reflect\.Method\.invoke|Class\.forName)$/ },
  { id: 'java-network', title: 'Network access', severity: 'info', detail: 'Opens sockets or URL connections.', any: /^java\.net\.(URL\.openConnection|URL\.openStream|Socket\.<init>|http\.HttpClient\.send\w*)$/ },
  { id: 'java-crypto', title: 'Uses encryption', severity: 'info', detail: 'Uses javax.crypto ciphers.', any: /^javax\.crypto\.Cipher\./ },
  { id: 'java-script-engine', title: 'Runs scripts', severity: 'low', detail: 'Evaluates scripts with the Java scripting engine.', any: /^javax\.script\.ScriptEngine\.eval$/ },
];

export type JarReport = {
  manifest: Record<string, string>;
  classes: Array<Pick<JavaClass, 'name' | 'superName' | 'javaVersion' | 'access'> & { methods: number; path: string }>;
  packages: Array<{ name: string; classes: number }>;
  javaVersions: Record<string, number>;
  failed: string[];
  findings: JavaFinding[];
  strings: string[];
};

export function parseManifest(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  let key = '';
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith(' ') && key) { out[key] += raw.slice(1); continue; }
    const i = raw.indexOf(':');
    if (i > 0) { key = raw.slice(0, i).trim(); out[key] = raw.slice(i + 1).trim(); }
    else if (!raw.trim()) key = '';
    if (Object.keys(out).length > 200) break;
  }
  return out;
}

/** Analyses every class in a JAR. Library packages count, but findings name the calling class. */
export function analyzeJar(files: Array<{ path: string; bytes: Uint8Array }>, manifestText?: string): JarReport {
  const classes: JarReport['classes'] = [], failed: string[] = [];
  const callers = new Map<string, string[]>();
  const versions: Record<string, number> = {};
  const strings: string[] = [];
  for (const f of files) {
    try {
      const c = parseClass(f.bytes);
      classes.push({ name: c.name, superName: c.superName, javaVersion: c.javaVersion, access: c.access, methods: c.methods.length, path: f.path });
      versions[c.javaVersion] = (versions[c.javaVersion] ?? 0) + 1;
      for (const call of c.calls) { const l = callers.get(call) ?? []; if (l.length < 20) l.push(c.name); callers.set(call, l); }
      if (strings.length < 50000) strings.push(...c.strings.slice(0, 500));
    } catch (e) { failed.push(`${f.path}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  const pk = new Map<string, number>();
  for (const c of classes) { const p = c.name.includes('.') ? c.name.slice(0, c.name.lastIndexOf('.')) : '(default package)'; pk.set(p, (pk.get(p) ?? 0) + 1); }
  const findings: JavaFinding[] = [];
  for (const cap of JAVA_CAPS) {
    const hits = [...callers.entries()].filter(([call]) => cap.any.test(call));
    if (hits.length) findings.push({ id: cap.id, severity: cap.severity, title: cap.title, detail: cap.detail, locations: hits.flatMap(([call, who]) => who.slice(0, 5).map((w) => `${w} → ${call}`)).slice(0, 12) });
  }
  const short = classes.filter((c) => /(^|\.)[a-z]{1,2}$/i.test(c.name) || /\.[a-z]{1,2}\.[a-z]{1,2}$/i.test(c.name));
  if (classes.length > 30 && short.length / classes.length > 0.3) findings.push({ id: 'java-obfuscated', severity: 'low', title: `Names look obfuscated (${short.length} of ${classes.length} classes)`, detail: 'Very short class names suggest ProGuard or another obfuscator renamed the code.', locations: short.slice(0, 8).map((c) => c.name) });
  return {
    manifest: manifestText ? parseManifest(manifestText) : {},
    classes, packages: [...pk.entries()].map(([name, n]) => ({ name, classes: n })).sort((a, b) => b.classes - a.classes),
    javaVersions: versions, failed, findings, strings,
  };
}
