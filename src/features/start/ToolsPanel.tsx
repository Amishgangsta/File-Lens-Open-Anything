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
 * "All tools": every File Lens tool (the same list the command line and AI tools use), grouped, with a form built
 * from each tool's own description of its inputs, a Run button, progress, and the result as text and pictures.
 */
import { tr } from '../../locales/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FromInside, useCleanRoom } from '../../app/CleanRoom';
import { Card } from '../../components/Card';

const btn = 'rounded border border-slate-600 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500 disabled:opacity-40';
const input = 'w-full rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none';
const PATHY = /^(path|file|folder|directory|out_dir|out|bundle|project_dir|a|b|old_path|new_path)$/;

type Prop = { type?: string; description?: string; enum?: string[]; items?: { type?: string } };

/** The form's text values turned into the tool's arguments (numbers, yes/no, lists, JSON objects). */
function toArgs(props: Record<string, Prop>, values: Record<string, string | boolean>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(props)) {
    const v = values[k]; if (v === undefined || v === '') continue;
    if (p.type === 'boolean') { if (v === true) out[k] = true; continue; }
    const s = String(v).trim(); if (!s) continue;
    if (p.type === 'number' || p.type === 'integer') { const n = Number(s); if (Number.isNaN(n)) throw new Error(`${k} must be a number`); out[k] = n; }
    else if (p.type === 'array') { try { const j = JSON.parse(s) as unknown; out[k] = Array.isArray(j) ? j : [j]; } catch { out[k] = s.split(p.items?.type === 'string' || !p.items ? /\s*,\s*|\n/ : /\n/).filter(Boolean).map((x) => (p.items?.type === 'number' ? Number(x) : x)); } }
    else if (p.type === 'object') { try { out[k] = JSON.parse(s); } catch { throw new Error(`${k} must be JSON, e.g. {"command": "mousepad"}`); } }
    else out[k] = s;
  }
  return out;
}

export function ToolsPanel() {
  const api = window.electron;
  const [groups, setGroups] = useState<{ id: string; title: string; about: string }[]>([]);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [group, setGroup] = useState('all'); const [query, setQuery] = useState(''); const [pick, setPick] = useState<string>('');
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = useState(false); const [progress, setProgress] = useState<string[]>([]);
  const runs = useRef(0); const clean = useCleanRoom(), [ranClean, setRanClean] = useState(clean);
  const [out, setOut] = useState<{ text: string; plain: string; images: { path: string; dataUrl: string }[]; clean: boolean } | null>(null); const [asJson, setAsJson] = useState(false); const [error, setError] = useState('');
  useEffect(() => { void api?.toolsList().then((r) => { if (r.ok) { setGroups(r.result.groups); setTools(r.result.tools); } else setError(r.error); }); }, [api]);
  const shown = useMemo(() => { const q = query.trim().toLowerCase(); return tools.filter((t) => (group === 'all' || t.group === group) && (!q || `${t.title} ${t.name} ${t.cli} ${t.description}`.toLowerCase().includes(q))); }, [tools, group, query]);
  const tool = tools.find((t) => t.name === pick) ?? null; const props = tool?.inputSchema.properties ?? {}; const required = new Set(tool?.inputSchema.required ?? []);
  if (!api) return <p className="text-sm text-slate-400">{tr("The tool list needs the File Lens desktop app.")}</p>;
  const choose = (name: string) => { setPick(name); setValues({}); setOut(null); setError(''); setProgress([]); };
  const browse = async (k: string, folder: boolean) => { const p = folder ? await api.targetPickFolder() : await api.targetPickFile(); if (p) setValues((v) => ({ ...v, [k]: p })); };
  const runIt = async () => {
    if (!tool) return; setError(''); setOut(null); setProgress([]); setRanClean(clean);
    let args: Record<string, unknown>; try { args = toArgs(props, values); } catch (e) { setError((e as Error).message); return; }
    const missing = [...required].filter((k) => args[k] === undefined); if (missing.length) { setError(`Fill in: ${missing.join(', ')}`); return; }
    runs.current += 1; const runId = `${tool.name}-${runs.current}`; const stop = api.onToolsProgress((id, text) => { if (id === runId) setProgress((p) => [...p.slice(-20), text]); });
    setBusy(true); try { const r = await api.toolsRun(runId, tool.name, args); if (r.ok) setOut(r.result); else setError(r.error); } finally { stop(); setBusy(false); }
  };
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(260px,1fr)_2fr]">
      <Card className="min-w-0 p-3">
        <div className="flex gap-2">
          <select value={group} onChange={(e) => setGroup(e.target.value)} className={input} aria-label={tr("Group")}>
            <option value="all">{tr("All groups (")}{tools.length})</option>
            {groups.map((g) => <option key={g.id} value={g.id} title={g.about}>{g.title} ({tools.filter((t) => t.group === g.id).length})</option>)}
          </select>
        </div>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("Search tools, e.g. uefi, yara, build")} className={`${input} mt-2`} />
        <ul className="mt-2 max-h-[60vh] space-y-0.5 overflow-y-auto">
          {shown.map((t) => <li key={t.name}><button onClick={() => choose(t.name)} className={`w-full rounded px-2 py-1 text-left text-xs ${t.name === pick ? 'bg-cyan-900/50 text-cyan-100' : 'text-slate-300 hover:bg-slate-800'}`}>{t.title}<span className="ml-1 font-mono text-[10px] text-slate-500">{t.cli}</span></button></li>)}
        </ul>
      </Card>
      <Card className="min-w-0 p-4">
        {!tool ? <p className="text-sm text-slate-400">{tr("Pick a tool on the left. Its form appears here; the result shows below it, with pictures when the tool takes screenshots.")}</p> : (
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{tool.title}</h3>
            <p className="mt-1 text-xs text-slate-400">{tool.description}</p>
            <p className="mt-1 font-mono text-[10px] text-slate-500">{tr("filelens") + " "}{tool.cli}</p>
            <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void runIt(); }}>
              {Object.entries(props).map(([k, p]) => (
                <label key={k} className="block text-xs text-slate-300">
                  <span>{k.replace(/_/g, ' ')}{required.has(k) ? ' *' : ''}</span>{p.description && <span className="ml-2 text-[11px] text-slate-500">{p.description}</span>}
                  {p.type === 'boolean' ? <div><input type="checkbox" checked={values[k] === true} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.checked }))} /></div>
                    : p.enum ? <select className={input} value={String(values[k] ?? '')} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}><option value="">{tr("(default)")}</option>{p.enum.map((x) => <option key={x}>{x}</option>)}</select>
                    : p.type === 'object' || (p.type === 'array' && p.items?.type !== 'string') ? <textarea rows={3} className={`${input} font-mono`} value={String(values[k] ?? '')} placeholder={p.type === 'object' ? '{ … }' : '[ … ]'} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
                    : <div className="flex gap-1"><input className={input} value={String(values[k] ?? '')} placeholder={p.type === 'array' ? 'comma-separated' : ''} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
                      {PATHY.test(k) && <><button type="button" className={btn} onClick={() => void browse(k, false)}>{tr("File…")}</button><button type="button" className={btn} onClick={() => void browse(k, true)}>{tr("Folder…")}</button></>}</div>}
                </label>
              ))}
              <button className={`${btn} border-cyan-600 text-cyan-100`} disabled={busy}>{busy ? tr("Running…") : tr("Run")}</button>
            </form>
            {(progress.length > 0 || error || out) && <div className="mt-3"><FromInside outside={out ? out.clean : ranClean}>
            {progress.length > 0 && <pre className="max-h-24 overflow-y-auto text-[11px] text-slate-400">{progress.join('\n')}</pre>}
            {error && <p className="whitespace-pre-wrap rounded bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</p>}
            {out && <div className="space-y-2">
              {out.images.map((im) => <img key={im.path} src={im.dataUrl} alt={im.path} title={im.path} className="max-w-full rounded border border-slate-700" />)}
              {out.plain && <div className="flex gap-2 text-[11px]"><button type="button" className={btn} onClick={() => setAsJson(!asJson)}>{asJson ? tr("Show as text") : tr("Show everything (JSON)")}</button></div>}
              <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded bg-slate-950 p-2 text-[11px] text-slate-300">{out.plain && !asJson ? out.plain : out.text}</pre>
            </div>}
            </FromInside></div>}
          </div>
        )}
      </Card>
    </div>
  );
}
