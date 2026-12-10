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
 * Source maps (version 3, also index maps with sections), read by File Lens itself: which original files a
 * bundle was built from, their text when the map carries it, and where any position in the bundled code came
 * from. Pure functions; nothing is fetched or run.
 */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64V = new Int8Array(128).fill(-1); for (let i = 0; i < 64; i++) B64V[B64.charCodeAt(i)] = i;

/** One mapping: generated column, then (when present) source index, original line (0-based), original column, name index. */
export type Segment = [number] | [number, number, number, number] | [number, number, number, number, number];

/** The "mappings" string to segments per generated line (columns absolute, all indexes absolute). */
export function decodeMappings(m: string): Segment[][] {
  const lines: Segment[][] = []; let line: Segment[] = []; let src = 0, sl = 0, sc = 0, nm = 0, gc = 0;
  const vals: number[] = []; let v = 0, shift = 0;
  const flush = () => {
    if (!vals.length) return;
    gc += vals[0];
    if (vals.length >= 4) { src += vals[1]; sl += vals[2]; sc += vals[3]; if (vals.length >= 5) { nm += vals[4]; line.push([gc, src, sl, sc, nm]); } else line.push([gc, src, sl, sc]); }
    else line.push([gc]);
    vals.length = 0;
  };
  for (let i = 0; i < m.length; i++) {
    const c = m.charCodeAt(i);
    if (c === 59) { flush(); line.sort((a, b) => a[0] - b[0]); lines.push(line); line = []; gc = 0; continue; } // ;
    if (c === 44) { flush(); continue; } // ,
    const d = c < 128 ? B64V[c] : -1; if (d < 0) throw new Error(`Bad character in mappings at ${i}.`);
    v += (d & 31) << shift; shift += 5;
    if (!(d & 32)) { vals.push(v & 1 ? -(v >>> 1) : v >>> 1); v = 0; shift = 0; }
  }
  flush(); line.sort((a, b) => a[0] - b[0]); lines.push(line);
  return lines;
}

export interface MapSource { index: number; url: string; path: string; content?: string; ignored: boolean; pkg?: string }
export interface SourceMap { file?: string; sources: MapSource[]; names: string[]; lines: Segment[][]; sections?: number; notes: string[] }

/** A safe relative path for an original source address: no scheme, no query, no climbing out, no absolute root. */
export function cleanSourcePath(url: string, root = ''): string {
  let s = (root && !/^[a-z][\w+.-]*:/i.test(url) && !url.startsWith('/') ? `${root.replace(/\/?$/, '/')}${url}` : url).replace(/\0/g, '');
  s = s.replace(/^webpack:\/\/[^/]*\//i, '').replace(/^[a-z][\w+.-]*:\/\/\/?/i, '').replace(/^[a-z][\w+.-]*:(?!\/)/i, '');
  s = s.replace(/[?#].*$/, '').replace(/\\/g, '/');
  const out: string[] = [];
  for (const part of s.split('/')) { if (!part || part === '.') continue; if (part === '..') { out.pop(); continue; } /* never above the output folder */ out.push([...part].map((ch) => (ch < ' ' || '<>:"|*'.includes(ch) ? '_' : ch)).join('')); }
  return out.join('/') || 'unnamed';
}
/** The npm package a source belongs to (scoped names kept), from its path. */
export function packageOf(path: string): string | undefined {
  const i = path.lastIndexOf('node_modules/'); if (i < 0) return undefined;
  const rest = path.slice(i + 13).split('/'); return rest[0].startsWith('@') && rest[1] ? `${rest[0]}/${rest[1]}` : rest[0] || undefined;
}

interface RawMap { version?: number; file?: string; sourceRoot?: string; sources?: (string | null)[]; sourcesContent?: (string | null)[]; names?: string[]; mappings?: string; sections?: { offset: { line: number; column: number }; map?: RawMap; url?: string }[]; ignoreList?: number[]; x_google_ignoreList?: number[] }

/** Read a source map (JSON text; the old ")]}'" prefix is allowed). Index maps are flattened into one. */
export function parseSourceMap(text: string): SourceMap {
  const raw = JSON.parse(text.replace(/^\uFEFF/, '').replace(/^\)\]\}'[^\n]*\n/, '')) as RawMap;
  if (raw.version !== 3) throw new Error(`Not a version 3 source map (version ${raw.version ?? 'missing'}).`);
  const notes: string[] = [];
  if (raw.sections) {
    const out: SourceMap = { file: raw.file, sources: [], names: [], lines: [], sections: raw.sections.length, notes };
    for (const sec of raw.sections) {
      if (!sec.map) { notes.push(`A section points to another map (${sec.url ?? 'no address'}); it is not fetched.`); continue; }
      const sub = parseSourceMap(JSON.stringify(sec.map)); const sOff = out.sources.length, nOff = out.names.length;
      out.sources.push(...sub.sources.map((s) => ({ ...s, index: s.index + sOff }))); out.names.push(...sub.names); notes.push(...sub.notes);
      sub.lines.forEach((ln, i) => {
        const gl = sec.offset.line + i; while (out.lines.length <= gl) out.lines.push([]);
        for (const g of ln) { const col = g[0] + (i === 0 ? sec.offset.column : 0); out.lines[gl].push(g.length === 1 ? [col] : g.length === 4 ? [col, g[1] + sOff, g[2], g[3]] : [col, g[1] + sOff, g[2], g[3], g[4] + nOff]); }
      });
    }
    for (const l of out.lines) l.sort((a, b) => a[0] - b[0]);
    return out;
  }
  const ignore = new Set(raw.ignoreList ?? raw.x_google_ignoreList ?? []);
  const sources = (raw.sources ?? []).map((u, i): MapSource => { const url = u ?? `(source ${i})`; const path = cleanSourcePath(url, raw.sourceRoot); const c = raw.sourcesContent?.[i]; return { index: i, url, path, content: typeof c === 'string' ? c : undefined, ignored: ignore.has(i), pkg: packageOf(path) }; });
  // two sources may clean to one path: number the later ones
  const seen = new Map<string, number>(); for (const s of sources) { const n = seen.get(s.path) ?? 0; seen.set(s.path, n + 1); if (n) s.path = s.path.replace(/(\.[^./]+)?$/, (e) => `~${n + 1}${e}`); }
  return { file: raw.file, sources, names: raw.names ?? [], lines: decodeMappings(raw.mappings ?? ''), notes };
}

/** Where a generated position came from (line 1-based, column 0-based), or undefined when nothing maps there. */
export function originalPositionFor(map: SourceMap, line: number, column: number) {
  const segs = map.lines[line - 1]; if (!segs?.length) return undefined;
  let lo = 0, hi = segs.length - 1, at = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (segs[mid][0] <= column) { at = mid; lo = mid + 1; } else hi = mid - 1; }
  if (at < 0) return undefined; const g = segs[at]; if (g.length === 1) return undefined;
  const s = map.sources[g[1]];
  return { source: s?.url, path: s?.path, line: g[2] + 1, column: g[3], name: g.length === 5 ? map.names[g[4]] : undefined, generatedColumn: g[0], line_text: s?.content?.split('\n')[g[2]] };
}
/** Generated positions for an original line (1-based) of one source. */
export function generatedPositionsFor(map: SourceMap, source: number, line: number) {
  const out: { line: number; column: number }[] = [];
  map.lines.forEach((segs, i) => { for (const g of segs) if (g.length > 1 && g[1] === source && g[2] === line - 1) out.push({ line: i + 1, column: g[0] }); });
  return out;
}

/** What the bundle was built from: own files and npm packages, languages, how much text the map carries. */
export function summariseMap(map: SourceMap) {
  const pk = new Map<string, { files: number; bytes: number }>(); const ext = new Map<string, number>(); let own = 0, withText = 0, bytes = 0;
  for (const s of map.sources) {
    if (s.content !== undefined) { withText++; bytes += s.content.length; }
    const e = /\.([a-z0-9]+)$/i.exec(s.path)?.[1]?.toLowerCase() ?? '(none)'; ext.set(e, (ext.get(e) ?? 0) + 1);
    if (s.pkg) { const p = pk.get(s.pkg) ?? { files: 0, bytes: 0 }; p.files++; p.bytes += s.content?.length ?? 0; pk.set(s.pkg, p); } else own++;
  }
  const mapped = map.lines.reduce((n, l) => n + l.filter((g) => g.length > 1).length, 0);
  return { sources: map.sources.length, ownFiles: own, withText, textBytes: bytes, ignored: map.sources.filter((s) => s.ignored).length, mappings: mapped, names: map.names.length, sections: map.sections,
    packages: [...pk].sort((a, b) => b[1].files - a[1].files).map(([name, v]) => ({ name, ...v })),
    languages: [...ext].sort((a, b) => b[1] - a[1]).map(([extension, files]) => ({ extension, files })),
    ownPaths: map.sources.filter((s) => !s.pkg).slice(0, 500).map((s) => s.path) };
}

/** The source map a script names: a sourceMappingURL comment (last one) — inline data: maps decoded here. */
export function mapReference(js: string): { url?: string; inline?: string } | undefined {
  const re = /\/[/*][#@]\s*sourceMappingURL=([^\s'"*]+)\s*(?:\*\/)?/g; let m: RegExpExecArray | null, last: string | undefined;
  while ((m = re.exec(js))) last = m[1];
  if (!last) return undefined;
  const d = /^data:application\/json(?:;charset=[\w-]+)?(;base64)?,(.*)$/i.exec(last);
  if (!d) return { url: last };
  const body = d[1] ? new TextDecoder().decode(Uint8Array.from(atob(d[2]), (c) => c.charCodeAt(0))) : decodeURIComponent(d[2]);
  return { inline: body };
}
