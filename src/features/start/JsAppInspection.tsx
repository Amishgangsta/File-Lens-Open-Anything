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
import { tr } from '../../locales/ui';
import { useEffect, useMemo, useState } from 'react';
import { JsWatchPanel } from './JsWatchPanel';
import { Card } from '../../components/Card';
import type { Evidence, TargetRef } from '../../core/evidence';
import { buildGraph, explainFunctions, type JsGraph } from '../../core/jsapp';
import { mapReference, originalPositionFor, parseSourceMap, summariseMap, type SourceMap } from '../../core/sourcemap';
import { jsAppEvidence } from './jsAppEvidence';

const btn = 'rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:border-amber-400 disabled:opacity-40';
const tab = (on: boolean) => `rounded px-3 py-1 text-xs ${on ? 'bg-amber-500 text-slate-950' : 'border border-slate-700 text-slate-300 hover:border-amber-400'}`;
const th = 'py-1 pr-3 text-left font-normal text-slate-500';
const input = 'rounded border border-slate-700 bg-slate-900 px-2 py-1';
type View = 'overview' | 'functions' | 'modules' | 'originals' | 'locate' | 'watch';

export function JsAppInspection({ target, file, onEvidence, onAddEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void; onAddEvidence?: (e: Evidence[]) => void }) {
  const [st, setSt] = useState<{ loading: boolean; error?: string; g?: JsGraph; map?: SourceMap; mapName?: string; mapError?: string }>({ loading: true });
  const [view, setView] = useState<View>('overview'); const [q, setQ] = useState(''); const [pick, setPick] = useState<number | null>(null);
  const [loc, setLoc] = useState({ line: '1', col: '0' });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const text = file ? await file.text() : await (async () => { const r = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null; if (!r) throw new Error('The file is not available.'); return new TextDecoder().decode(r.buffer); })();
        const isMap = /\.map$/i.test(target.name);
        let map: SourceMap | undefined, mapName: string | undefined, mapError: string | undefined;
        try {
          if (isMap) { map = parseSourceMap(text); mapName = target.name; }
          else {
            const ref = mapReference(text);
            if (ref?.inline) { map = parseSourceMap(ref.inline); mapName = 'inline'; }
            else if (target.path && window.electron) {
              const dir = target.path.replace(/[^/\\]+$/, ''); const cands = [ref?.url && !/^[a-z]+:/i.test(ref.url) ? dir + ref.url.split(/[?#]/)[0] : '', `${target.path}.map`].filter(Boolean);
              for (const c of cands) { const r = await window.electron.targetReadFile(c).catch(() => null); if (r) { map = parseSourceMap(new TextDecoder().decode(r.buffer)); mapName = c.split(/[/\\]/).pop(); break; } }
            }
          }
        } catch (e) { mapError = (e as Error).message; }
        const g = buildGraph(isMap ? [] : [{ path: target.name, text }]);
        if (alive) { setSt({ loading: false, g, map, mapName, mapError }); if (isMap) setView('originals'); }
      } catch (e) { if (alive) setSt({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
  }, [target.path, target.sha256, target.name, file]);
  const { g, map } = st;
  const sum = useMemo(() => (map ? summariseMap(map) : undefined), [map]);
  useEffect(() => { if (g) onEvidence(jsAppEvidence(target, g, map && sum ? [{ name: st.mapName ?? 'source map', summary: sum }] : [])); }, [g, map]); // eslint-disable-line react-hooks/exhaustive-deps
  const fns = useMemo(() => (g && q.trim() ? explainFunctions(g, q.trim()) : []), [g, q]);
  if (st.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the JavaScript (it is not run)…")}</p></Card>;
  if (st.error || !g) return <Card className="p-5"><p className="text-sm text-red-300">{st.error}</p></Card>;
  const f = g.files[0]; const t = g.totals;
  const located = map ? originalPositionFor(map, Number(loc.line) || 1, Number(loc.col) || 0) : undefined;
  const src = pick !== null && map ? map.sources[pick] : undefined;
  return (
    <Card className="p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{f ? `JavaScript${g.bundlers.length ? ` · built with ${g.bundlers.join(', ')}` : ''}` : tr("Source map")}</h3>
      {f && <p className="mt-1">{t.bytes.toLocaleString()}{" " + tr("bytes ·") + " "}{f.lines.toLocaleString()}{" " + tr("lines ·") + " "}{t.functions.toLocaleString()}{" " + tr("functions")}{t.modules ? ` · ${t.modules} bundled modules` : ''} · {f.kind === 'module' ? tr("ES module") : tr("classic script")}{f.parsed ? '' : ` · could not be parsed: ${f.error}`}</p>}
      {sum && <p className="mt-1">{tr("Source map") + " "}{st.mapName}: {sum.sources}{" " + tr("original files (")}{sum.ownFiles}{" " + tr("own")}{sum.packages.length ? `, ${sum.packages.length} npm packages` : ''}), {sum.withText}{" " + tr("with their text")}{sum.sections ? `, ${sum.sections} sections` : ''}</p>}
      {st.mapError && <p className="text-amber-300">{tr("The source map could not be read:") + " "}{st.mapError}</p>}
      {f && !map && !st.mapError && <p className="text-slate-500">{tr("No source map found (")}{f.sourceMap ? `it names ${f.sourceMap}, which is not next to it` : tr("none named")}).</p>}
      <p className="text-slate-400">{tr("Read by File Lens itself without running it. The agent tools filelens_js_restore, filelens_js_compare and filelens_js_source_compare also work on folders, ZIPs and app.asar files.")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {f && <button className={tab(view === 'overview')} onClick={() => setView('overview')}>{tr("What it does")}</button>}
        {f && <button className={tab(view === 'functions')} onClick={() => setView('functions')}>{tr("Functions")}</button>}
        {f && <button className={tab(view === 'modules')} onClick={() => setView('modules')}>{tr("Imports, exports, modules")}</button>}
        {map && <button className={tab(view === 'originals')} onClick={() => setView('originals')}>{tr("Original files (")}{map.sources.length})</button>}
        {map && <button className={tab(view === 'locate')} onClick={() => setView('locate')}>{tr("Find the original line")}</button>}
        {f && typeof window !== 'undefined' && window.electron && <button className={tab(view === 'watch')} onClick={() => setView('watch')}>{tr("Watch it run")}</button>}
      </div>
      {view === 'overview' && f && <div className="mt-3 space-y-3">
        {g.libraries.length > 0 && <p>{tr("Libraries:") + " "}{g.libraries.map((l) => `${l.name}${l.version ? ` ${l.version}` : ''}`).join(', ')}</p>}
        {g.packages.length > 0 && <p>{tr("npm packages imported:") + " "}{g.packages.join(', ')}</p>}
        {g.webmcp.length > 0 && <div><h4 className="text-slate-100">{tr("WebMCP tools it offers AI agents")}</h4>{g.webmcp.map((w) => <p key={w.name} className="font-mono">{w.name}{w.description ? ` — ${w.description}` : ''} <span className="text-slate-500">{tr("line") + " "}{w.line}</span></p>)}</div>}
        <div><h4 className="text-slate-100">{tr("Network addresses (")}{g.endpoints.length})</h4>{g.endpoints.length ? <table className="mt-1 w-full font-mono text-[11px]"><thead><tr><th className={th}>{tr("Address")}</th><th className={th}>{tr("Used by")}</th><th className={th}>{tr("Line")}</th></tr></thead><tbody>{g.endpoints.slice(0, 500).map((e, i) => <tr key={i} className="border-t border-slate-800"><td className="pr-3 text-amber-200">{e.url}</td><td className="pr-3">{e.via}</td><td>{e.line}</td></tr>)}</tbody></table> : <p className="text-slate-500">{tr("none found")}</p>}</div>
        {g.routes.length > 0 && <p>{tr("Routes:") + " "}<span className="font-mono">{g.routes.join('  ')}</span></p>}
        {g.env.length > 0 && <p>{tr("Build-time settings:") + " "}<span className="font-mono">{g.env.join('  ')}</span></p>}
      </div>}
      {view === 'functions' && <div className="mt-3"><input className={`${input} w-72`} placeholder={tr("Part of a function name")} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="mt-2 max-h-[32rem] overflow-auto">{q.trim() ? fns.map((fn, i) => <div key={i} className="border-t border-slate-800 py-1 font-mono"><p className="text-amber-200">{fn.name} <span className="text-slate-500">{tr("line") + " "}{fn.line}, {fn.params}{" " + tr("params")}{fn.async ? tr(", async") : ''}</span></p><p>{tr("calls:") + " "}{fn.calls.join(', ') || 'nothing'}</p><p>{tr("called by:") + " "}{fn.callers.map((c) => `${c.name} (line ${c.line})`).join(', ') || 'nothing found'}</p></div>) :
          <table className="w-full font-mono text-[11px]"><tbody>{f?.functions.filter((x) => x.name !== '(anonymous)').slice(0, 1000).map((x, i) => <tr key={i} className="border-t border-slate-800"><td className="pr-3 text-amber-200">{x.name}</td><td className="pr-3">{tr("line") + " "}{x.line}</td><td>{x.calls.slice(0, 8).join(', ')}</td></tr>)}</tbody></table>}</div></div>}
      {view === 'modules' && f && <div className="mt-3 max-h-[32rem] overflow-auto font-mono text-[11px]">
        {f.imports.map((i, k) => <p key={k}>{tr("imports") + " "}{i.from}{i.names.length ? ` { ${i.names.join(', ')} }` : ''}{i.dynamic ? " " + tr("(dynamic)") : ''}{i.require ? " " + tr("(require)") : ''}</p>)}
        {[...f.exports.esm, ...f.exports.cjs].length > 0 && <p>{tr("exports") + " "}{[...f.exports.esm, ...f.exports.cjs].join(', ')}</p>}{f.exports.moduleExports && <p>{tr("module.exports is") + " "}{f.exports.moduleExports}</p>}
        {f.modules.length > 0 && <table className="mt-2 w-full"><thead><tr><th className={th}>{tr("Module")}</th><th className={th}>{tr("Original path")}</th><th className={th}>{tr("Bytes")}</th><th className={th}>{tr("Requires")}</th></tr></thead><tbody>{f.modules.map((m) => <tr key={m.id + m.start} className="border-t border-slate-800"><td className="pr-3">{m.id}</td><td className="pr-3 text-amber-200">{m.path ?? ''}</td><td className="pr-3">{m.bytes.toLocaleString()}</td><td>{m.requires.join(', ')}</td></tr>)}</tbody></table>}
      </div>}
      {view === 'originals' && map && <div className="mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
        <div className="max-h-[32rem] overflow-auto font-mono text-[11px]">{map.sources.map((s) => <p key={s.index} className={`cursor-pointer truncate ${pick === s.index ? 'text-amber-300' : s.pkg ? 'text-slate-500' : ''}`} onClick={() => setPick(s.index)} title={s.url}>{s.path}{s.content === undefined ? " " + tr("(no text)") : ''}</p>)}</div>
        <pre className="max-h-[32rem] overflow-auto whitespace-pre rounded bg-slate-950 p-2 font-mono text-[11px]">{src ? src.content ?? 'The map names this file but does not carry its text.' : 'Pick a file on the left.'}</pre>
      </div>}
      {view === 'locate' && map && <div className="mt-3"><p>{tr("A position in the bundled code (e.g. from an error message) to the original file:")}</p>
        <div className="mt-1 flex items-center gap-2"><label>{tr("line") + " "}<input className={`${input} w-24`} value={loc.line} onChange={(e) => setLoc({ ...loc, line: e.target.value.replace(/\D/g, '') })} /></label><label>{tr("column") + " "}<input className={`${input} w-24`} value={loc.col} onChange={(e) => setLoc({ ...loc, col: e.target.value.replace(/\D/g, '') })} /></label></div>
        {located ? <div className="mt-2 font-mono"><p className="text-amber-200">{located.path}:{located.line}:{located.column}{located.name ? ` (${located.name})` : ''}</p><button className={`${btn} mt-1`} onClick={() => { setPick(map.sources.findIndex((s) => s.url === located.source)); setView('originals'); }}>{tr("Open that file")}</button><pre className="mt-1 whitespace-pre-wrap rounded bg-slate-950 p-2">{located.line_text ?? ''}</pre></div> : <p className="mt-2 text-slate-500">{tr("Nothing in the map covers that position.")}</p>}
      </div>}
      {view === 'watch' && <JsWatchPanel appPath={target.path} target={target} onAddEvidence={onAddEvidence} />}
    </Card>
  );
}
