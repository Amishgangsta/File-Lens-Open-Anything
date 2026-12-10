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
 * Turning shipped JavaScript back into readable files, and checking it against source code: original files
 * from source maps (their own text), else one file per module from the bundle's module table, else the
 * script itself. Pure: it returns the files; the caller writes them into a new folder.
 */
import { readScript } from './jsapp';
import { cleanSourcePath, mapReference, parseSourceMap, type SourceMap } from './sourcemap';

export interface Restored { path: string; text: string; from: 'source map' | 'module table' | 'script'; origin: string }
export interface RestoreResult { files: Restored[]; missing: { source: string; map: string }[]; notes: string[] }

/** scripts: path + text; maps: path + text (paired by sourceMappingURL name or "<script>.map"). */
export function restoreSources(scripts: { path: string; text: string }[], maps: { path: string; text: string }[] = [], o: { includePackages?: boolean } = {}): RestoreResult {
  const files: Restored[] = []; const missing: RestoreResult['missing'] = []; const notes: string[] = []; const taken = new Set<string>(); let leftOut = 0;
  const put = (path: string, text: string, from: Restored['from'], origin: string) => { let p = path, n = 1; while (taken.has(p)) p = path.replace(/(\.[^./]+)?$/, (e) => `~${++n}${e}`); taken.add(p); files.push({ path: p, text, from, origin }); };
  const base = (p: string) => p.split('/').pop() ?? p;
  const mapFor = (s: { path: string; text: string }): { map?: SourceMap; name?: string } => {
    const ref = mapReference(s.text);
    try {
      if (ref?.inline) return { map: parseSourceMap(ref.inline), name: `${base(s.path)} (inline)` };
      const want = ref?.url ? base(ref.url.split(/[?#]/)[0]) : `${base(s.path)}.map`;
      const m = maps.find((x) => base(x.path) === want) ?? maps.find((x) => base(x.path) === `${base(s.path)}.map`);
      if (m) return { map: parseSourceMap(m.text), name: m.path };
    } catch (e) { notes.push(`${s.path}: its source map could not be read (${(e as Error).message}).`); }
    return {};
  };
  for (const s of scripts) {
    const { map, name } = mapFor(s);
    if (map && map.sources.length) {
      for (const src of map.sources) {
        if (src.pkg && !o.includePackages) { leftOut++; continue; }
        if (src.content === undefined) { missing.push({ source: src.url, map: name! }); continue; }
        put(`sources/${src.path}`, src.content, 'source map', name!);
      }
      continue;
    }
    const js = readScript(s.path, s.text);
    if (js.modules.length >= 2) {
      for (const m of js.modules) put(`modules/${cleanSourcePath(base(s.path).replace(/\.[cm]?js$/, ''))}/${cleanSourcePath(m.path ?? `${m.id}.js`).replace(/^(?!.*\.[cm]?[jt]sx?$)(.*)$/, '$1.js')}`, `// module ${m.id} of ${s.path} (bytes ${m.start}-${m.end})${m.requires.length ? `\n// requires: ${m.requires.join(', ')}` : ''}\n${s.text.slice(m.start, m.end)}\n`, 'module table', s.path);
      continue;
    }
    put(`scripts/${cleanSourcePath(s.path)}`, s.text, 'script', s.path);
  }
  const pk = leftOut ? `${leftOut} npm package file(s) (node_modules) left out; ask for packages to include them.` : '';
  if (missing.length) notes.push(`${missing.length} original file(s) are named in source maps without their text (the map has no sourcesContent).`);
  if (pk) notes.push(pk);
  return { files, missing, notes };
}

/** Lines that differ between two texts (simple line-set count, for a quick "same or changed"). */
function changedLines(a: string, b: string) {
  if (a === b) return 0;
  const la = a.replace(/\r\n/g, '\n').split('\n'), lb = b.replace(/\r\n/g, '\n').split('\n'); const cnt = new Map<string, number>();
  for (const l of la) cnt.set(l, (cnt.get(l) ?? 0) + 1); let common = 0;
  for (const l of lb) { const c = cnt.get(l) ?? 0; if (c) { common++; cnt.set(l, c - 1); } }
  return Math.max(la.length, lb.length) - common;
}
/** Source files (e.g. a git checkout) against what a source map says was shipped. */
export function compareSourceToMap(source: { path: string; text: string }[], map: SourceMap) {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\//, '');
  const byTail = (p: string) => { const parts = norm(p).split('/'); for (let k = parts.length; k >= 1; k--) { const tail = parts.slice(-k).join('/'); const hit = source.filter((s) => norm(s.path) === tail || norm(s.path).endsWith(`/${tail}`)); if (hit.length === 1) return hit[0]; if (hit.length > 1 && k === parts.length) return hit[0]; } return undefined; };
  const rows: { shipped: string; source?: string; status: 'same' | 'changed' | 'not in source' | 'no text in map'; changedLines?: number }[] = []; const used = new Set<string>();
  for (const s of map.sources) {
    if (s.pkg) continue;
    const f = byTail(s.path); if (f) used.add(f.path);
    if (!f) rows.push({ shipped: s.path, status: 'not in source' });
    else if (s.content === undefined) rows.push({ shipped: s.path, source: f.path, status: 'no text in map' });
    else { const c = changedLines(f.text, s.content); rows.push({ shipped: s.path, source: f.path, status: c ? 'changed' : 'same', changedLines: c || undefined }); }
  }
  const notShipped = source.filter((s) => !used.has(s.path) && /\.(m?[jt]sx?|vue|svelte|cjs)$/.test(s.path)).map((s) => s.path);
  const count = (st: string) => rows.filter((r) => r.status === st).length;
  return { same: count('same'), changed: count('changed'), notInSource: count('not in source'), noText: count('no text in map'), notShipped, rows };
}
