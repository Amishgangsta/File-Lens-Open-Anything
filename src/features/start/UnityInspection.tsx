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
import { useEffect, useState } from 'react';
import { Card } from '../../components/Card';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { UnityReport } from '../../../agent/unity';

const btn = 'rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700';
type Classes = { code: 'il2cpp' | 'mono'; total: number; shown: number; classes: { name: string; assembly: string; kind: string; methods: number; text: string }[] };
type Objects = { total: number; objects: { file: string; unit?: string; id: string; kind: string; name: string; projectPath?: string }[] };
type Asset = { kind: string; name: string; ext: string; size: number; detail: string; note?: string; dataUrl?: string; text?: string };
const TAKE_OUT = new Set(['Texture2D', 'AudioClip', 'Mesh', 'TextAsset']);

/** A Unity game folder: version, code (classes with methods and addresses), scenes, assets. */
export function UnityInspection({ target, onEvidence, onAddEvidence }: { target: TargetRef; onEvidence: (e: Evidence[]) => void; onAddEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: UnityReport }>({ loading: true });
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [classes, setClasses] = useState<Classes | { error: string } | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [source, setSource] = useState<{ name: string; text?: string; error?: string } | null>(null);
  const [oq, setOq] = useState('');
  const [kind, setKind] = useState('');
  const [objects, setObjects] = useState<Objects | { error: string } | null>(null);
  const [asset, setAsset] = useState<{ o: Objects['objects'][number]; a?: Asset; error?: string } | null>(null);
  const [saved, setSaved] = useState<string>('');
  useEffect(() => {
    let alive = true;
    const api = window.electron;
    const run = api && target.path ? api.unityInspect(target.path) : Promise.resolve({ ok: false as const, error: 'Unity inspection needs the desktop app and a folder opened from disk.' });
    run.then((x) => {
      if (!alive) return;
      if (!x.ok) { setState({ loading: false, error: x.error }); return; }
      setState({ loading: false, r: x.result });
      const r = x.result;
      const ev = [makeEvidence(target, 'unity', `${r.product}${r.company ? ` by ${r.company}` : ''}: Unity ${r.unityVersion}, ${r.platform}, ${r.backend}`, `${r.data} (app.info, globalgamemanagers)`)];
      const c = r.code as { types?: number; methods?: number; assemblies: unknown[] };
      if (c.types) ev.push(makeEvidence(target, 'unity', `${c.types} classes, ${c.methods} methods in ${c.assemblies.length} assemblies${r.program ? `; ${r.program.methodsWithAddress} methods matched to addresses in ${r.program.file}` : ''}`, 'il2cpp_data/Metadata/global-metadata.dat' + (r.program ? ` + ${r.program.file}` : ''), 'derived'));
      ev.push(makeEvidence(target, 'unity', `${r.scenes.length} scenes; ${r.files.length} data files and bundles; ${r.objects.reduce((n, o) => n + o.count, 0)} objects`, 'Unity data files and asset bundles', 'derived'));
      onEvidence(ev);
    });
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const findClasses = async () => {
    const x = await window.electron!.unityClasses(target.path!, q, all);
    setClasses(x.ok ? x.result : { error: x.error }); setPick(null);
  };
  const findObjects = async () => {
    const x = await window.electron!.unityObjects(target.path!, oq, kind);
    setObjects(x.ok ? x.result : { error: x.error });
    setAsset(null); setSaved('');
  };
  const showAsset = async (o: Objects['objects'][number]) => {
    setAsset({ o }); setSaved('');
    const x = await window.electron!.unityAsset(target.path!, o.file, o.id, o.unit);
    setAsset(x.ok ? { o, a: x.result } : { o, error: x.error });
  };
  const saveAsset = async () => {
    if (!asset) return;
    const x = await window.electron!.unitySaveAsset(target.path!, asset.o.file, asset.o.id, asset.o.unit);
    setSaved(x.ok ? `Saved ${x.result.file}` : x.error);
  };
  const exportAll = async () => {
    setSaved('Taking them out…');
    const x = await window.electron!.unityExport(target.path!, oq, TAKE_OUT.has(kind) ? kind : '');
    if (!x.ok) { setSaved(x.error); return; }
    const r = x.result;
    setSaved(`Saved into ${r.outDir}: ${Object.entries(r.saved).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing'}.${r.notes.map((n) => ` ${n.count} × ${n.note}`).join('')}${r.failedBecause.map((f) => ` Not taken out: ${f.count} × ${f.reason}`).join('')}`);
  };
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the Unity game (code, scenes, data files and bundles)…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const code = r.code as { types?: number; methods?: number; ownClasses?: number; assemblies: { name: string }[]; managedFolder?: string };
  const il2cpp = !!code.types;
  const found = classes && 'classes' in classes ? classes.classes.find((c) => c.name === pick) : undefined;
  const shown = found && (found.text ? found : source?.name === found.name && source.text ? { ...found, text: source.text } : undefined);
  const choose = async (c: Classes['classes'][number]) => {
    setPick(c.name);
    if (c.text) return;
    setSource({ name: c.name });
    const x = await window.electron!.unitySource(target.path!, c.assembly, c.name);
    setSource(x.ok ? { name: c.name, text: x.result.code } : { name: c.name, error: x.error });
  };
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{r.product} {r.company && <span className="text-xs font-normal text-slate-400">{tr("by") + " "}{r.company}</span>}</h3>
      <p className="mt-1 text-xs text-slate-300">Unity {r.unityVersion} · {r.platform} · {r.backend}</p>
      {il2cpp && <p className="text-xs text-slate-300">{code.assemblies.length}{" " + tr("assemblies ·") + " "}{code.types?.toLocaleString()}{" " + tr("classes (")}{code.ownClasses}{" " + tr("outside Unity and .NET) ·") + " "}{code.methods?.toLocaleString()}{" " + tr("methods")}{r.program ? ` · ${r.program.methodsWithAddress.toLocaleString()} with an address in ${r.program.file}` : ''}</p>}
      {!il2cpp && code.managedFolder && <p className="text-xs text-slate-300">{code.assemblies.length}{" " + tr(".NET assemblies in") + " "}<span className="font-mono">{code.managedFolder}</span>{tr(": open Assembly-CSharp.dll there for the C# code.")}</p>}
      {r.il2cppError && <p className="text-[11px] text-amber-300">{r.il2cppError}</p>}
      <p className="break-all font-mono text-[10px] text-slate-500">{r.data}</p>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded border border-slate-700/60 p-2 text-xs">
          <p className="font-semibold text-slate-200">{tr("Scenes (")}{r.scenes.length})</p>
          <ul className="mt-1 max-h-40 overflow-y-auto font-mono text-[10px] text-slate-300">{r.scenes.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
        <div className="rounded border border-slate-700/60 p-2 text-xs">
          <p className="font-semibold text-slate-200">{tr("Objects in the data (")}{r.files.length}{" " + tr("files and bundles)")}</p>
          <table className="mt-1 text-[11px]"><tbody>{r.objects.slice(0, 14).map((o) => (
            <tr key={o.kind}><td className="pr-4 text-slate-300"><button className="hover:underline" onClick={() => { setKind(o.kind); setOq(''); void window.electron!.unityObjects(target.path!, '', o.kind).then((x) => setObjects(x.ok ? x.result : { error: x.error })); }}>{o.kind}</button></td><td className="text-right text-slate-200">{o.count.toLocaleString()}</td></tr>
          ))}</tbody></table>
          {r.files.some((f) => f.error) && <p className="mt-1 text-[10px] text-amber-300">{r.files.filter((f) => f.error).map((f) => `${f.file}: ${f.error}`).slice(0, 3).join(' · ')}</p>}
        </div>
      </div>

      {(il2cpp || !!code.managedFolder) && (
        <div className="mt-3 rounded border border-slate-700/60 p-2 text-xs">
          <p className="font-semibold text-slate-200">{tr("Classes") + " "}{!il2cpp && <span className="font-normal text-slate-500">{tr("(Mono: C# source with ILSpy)")}</span>}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void findClasses(); }} placeholder={tr("Class, namespace or assembly (empty: all)")} className="w-72 rounded bg-slate-900 px-2 py-1 text-slate-100" />
            <label className="flex items-center gap-1 text-[10px] text-slate-400"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{" " + tr("include Unity and .NET")}</label>
            <button className={btn} onClick={() => void findClasses()}>{tr("Find")}</button>
          </div>
          {classes && 'error' in classes && <p className="text-red-300">{classes.error}</p>}
          {classes && 'classes' in classes && (
            <div className="mt-2 grid gap-3 lg:grid-cols-[320px_1fr]">
              <div>
                <p className="text-[10px] text-slate-500">{classes.total.toLocaleString()}{" " + tr("classes")}{classes.total > classes.shown ? ` (first ${classes.shown})` : ''}</p>
                <ul className="mt-1 max-h-[420px] overflow-y-auto font-mono text-[10px]">{classes.classes.map((c) => (
                  <li key={c.assembly + c.name}><button title={c.assembly} className={`w-full truncate rounded px-1 text-left hover:bg-slate-800 ${pick === c.name ? 'text-cyan-200' : 'text-slate-300'}`} onClick={() => void choose(c)}>{c.name} <span className="text-slate-600">{c.methods}m</span></button></li>
                ))}</ul>
              </div>
              <div className="min-w-0">
                {!found && <p className="text-slate-400">{il2cpp ? `Pick a class to see its fields and methods. Addresses are in ${r.program?.file ?? 'the game program'}.` : tr("Pick a class to see its C# source (ILSpy).")}</p>}
                {found && !shown && source?.name === found.name && (source.error ? <p className="text-red-300">{source.error}</p> : <p className="text-amber-300">{tr("ILSpy is decompiling") + " "}{found.name}…</p>)}
                {shown && (<>
                  <div className="flex items-center justify-between gap-2"><p className="font-mono text-slate-100">{shown.name}</p><button className={btn} onClick={() => onAddEvidence([makeEvidence(target, 'unity-class', `Class ${shown.name} (${shown.assembly}): ${shown.methods} methods`, 'global-metadata.dat' + (r.program ? ` + ${r.program.file}` : ''), 'derived')])}>{tr("Add to evidence")}</button></div>
                  <pre className="mt-1 max-h-[420px] overflow-auto rounded bg-slate-950 p-2 text-[11px] leading-4 text-slate-200" style={{ tabSize: 4 }}>{shown.text}</pre>
                </>)}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 rounded border border-slate-700/60 p-2 text-xs">
        <p className="font-semibold text-slate-200">{tr("Find objects")}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input value={oq} onChange={(e) => setOq(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void findObjects(); }} placeholder={tr("Name or project path")} className="w-64 rounded bg-slate-900 px-2 py-1 text-slate-100" />
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded bg-slate-900 px-2 py-1 text-slate-100"><option value="">{tr("any kind")}</option>{r.objects.map((o) => <option key={o.kind} value={o.kind}>{o.kind}</option>)}</select>
          <button className={btn} onClick={() => void findObjects()}>{tr("Find")}</button>
          <button className={btn} onClick={() => void exportAll()} title={tr("Pictures as PNG, sounds as OGG/WAV/MP3, models as OBJ, text files; uses the name and kind above")}>{tr("Save pictures, sounds, models and text…")}</button>
        </div>
        {saved && <p className="mt-1 text-[11px] text-amber-200">{saved}</p>}
        {objects && 'error' in objects && <p className="text-red-300">{objects.error}</p>}
        {objects && 'objects' in objects && (<>
          <p className="mt-1 text-[10px] text-slate-500">{objects.total.toLocaleString()}{" " + tr("named objects")}{objects.total > objects.objects.length ? ` (first ${objects.objects.length})` : ''}</p>
          <ul className="mt-1 max-h-72 overflow-y-auto font-mono text-[10px]">{objects.objects.map((o, i) => (
            <li key={i} className={`truncate ${TAKE_OUT.has(o.kind) ? 'cursor-pointer text-slate-200 hover:text-amber-300' : 'text-slate-400'} ${asset?.o === o ? 'text-amber-300' : ''}`} title={TAKE_OUT.has(o.kind) ? `${o.file} — click to look at it` : o.file} onClick={() => { if (TAKE_OUT.has(o.kind)) void showAsset(o); }}><span className="text-slate-500">{o.kind.padEnd(14)}</span> {o.name} <span className="text-slate-600">{o.projectPath ?? ''}</span></li>
          ))}</ul>
        </>)}
        {asset && (
          <div className="mt-2 rounded border border-slate-700/60 p-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-slate-200">{asset.o.kind} · {asset.o.name}{asset.a ? <span className="text-slate-500"> · {asset.a.detail}</span> : null}</p>
              {asset.a && <span className="flex gap-2">
                <button className={btn} onClick={() => void saveAsset()}>{tr("Save .")}{asset.a.ext}…</button>
                <button className={btn} onClick={() => onAddEvidence([makeEvidence(target, 'unity', `${asset.o.kind} "${asset.o.name}": ${asset.a!.detail}`, `${asset.o.file}${asset.o.unit ? ` → ${asset.o.unit}` : ''}, object ${asset.o.id}`)])}>{tr("Add to evidence")}</button>
              </span>}
            </div>
            {!asset.a && !asset.error && <p className="text-amber-300">{tr("Reading…")}</p>}
            {asset.error && <p className="text-red-300">{asset.error}</p>}
            {asset.a?.note && <p className="text-amber-200">{asset.a.note}</p>}
            {asset.a?.dataUrl && asset.a.ext === 'png' && <img src={asset.a.dataUrl} alt={asset.a.name} className="mt-1 max-h-80 max-w-full bg-[repeating-conic-gradient(#333_0_25%,#222_0_50%)] bg-[length:16px_16px] [image-rendering:pixelated]" />}
            {asset.a?.dataUrl && asset.a.ext !== 'png' && <audio controls src={asset.a.dataUrl} className="mt-1 w-full" />}
            {asset.a?.text && <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap text-[10px] text-slate-300">{asset.a.text}</pre>}
          </div>
        )}
      </div>
    </Card>
  );
}
