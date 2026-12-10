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
 * ProGuard/R8 mapping.txt (written by your own release build) → Tiny v2, which jadx reads with
 * --mappings-path. Gives decompiled code its real class, method and field names back.
 */
const PRIM: Record<string, string> = { void: 'V', boolean: 'Z', byte: 'B', char: 'C', short: 'S', int: 'I', long: 'J', float: 'F', double: 'D' };

type Member = { kind: 'f' | 'm'; type: string; name: string; args?: string[]; obf: string };
type Cls = { orig: string; obf: string; members: Member[] };

export function parseProguard(text: string): Cls[] {
  const out: Cls[] = [];
  let cur: Cls | undefined;
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    if (!raw.startsWith(' ')) {
      const m = /^(\S+) -> (\S+):$/.exec(raw.trim());
      if (m) out.push(cur = { orig: m[1], obf: m[2], members: [] });
      continue;
    }
    if (!cur) continue;
    const line = raw.trim().replace(/^\d+:\d+:/, '');
    let m = /^(\S+) ([^\s(]+)\(([^)]*)\)(?::\d+(?::\d+)?)? -> (\S+)$/.exec(line);
    if (m) { if (!m[2].includes('.') && m[2] !== '<init>' && m[2] !== '<clinit>') cur.members.push({ kind: 'm', type: m[1], name: m[2], args: m[3] ? m[3].split(',') : [], obf: m[4] }); continue; }
    m = /^(\S+) (\S+) -> (\S+)$/.exec(line);
    if (m) cur.members.push({ kind: 'f', type: m[1], name: m[2], obf: m[3] });
  }
  return out;
}

export function proguardToTiny(text: string): { tiny: string; classes: number; renamed: number } {
  const classes = parseProguard(text);
  const toObf = new Map(classes.map((c) => [c.orig, c.obf]));
  const desc = (t: string): string => {
    let dims = 0;
    while (t.endsWith('[]')) { dims++; t = t.slice(0, -2); }
    const base = PRIM[t] ?? `L${(toObf.get(t) ?? t).replace(/\./g, '/')};`;
    return '['.repeat(dims) + base;
  };
  const lines = ['tiny\t2\t0\tofficial\tnamed'];
  let renamed = 0;
  for (const c of classes) {
    lines.push(`c\t${c.obf.replace(/\./g, '/')}\t${c.orig.replace(/\./g, '/')}`);
    if (c.obf !== c.orig) renamed++;
    const seen = new Set<string>();
    for (const m of c.members) {
      if (m.name === m.obf) continue;
      const d = m.kind === 'f' ? desc(m.type) : `(${(m.args ?? []).map(desc).join('')})${desc(m.type)}`;
      const key = `${m.kind}${d}${m.obf}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`\t${m.kind}\t${d}\t${m.obf}\t${m.name}`);
    }
  }
  return { tiny: lines.join('\n') + '\n', classes: classes.length, renamed };
}
