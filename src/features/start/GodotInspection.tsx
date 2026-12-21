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
import { Card } from '../../components/Card';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { GodotReport } from '../../../agent/godot';

const btn = 'rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700';
const isScript = (p: string) => /\.gdc?$/.test(p);
const isTexture = (p: string) => p.endsWith('.ctex');
const shown = (f: { path: string; original?: string }) => (f.original ?? f.path).replace(/\.gdc$/, '.gd');

/** A Godot game (its .pck, a program with the package built in, or its folder): every file, scripts as text, extract. */
export function GodotInspection({ target, onEvidence, onAddEvidence }: { target: TargetRef; onEvidence: (e: Evidence[]) => void; onAddEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: GodotReport }>({ loading: true });
  const [q, setQ] = useState('');
  const [onlyScripts, setOnlyScripts] = useState(true);
  const [src, setSrc] = useState<{ name: string; loading: boolean; code?: string; note?: string; error?: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pic, setPic] = useState<{ name: string; text: string; dataUrl?: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const api = window.electron;
    const run = api && target.path ? api.godotInspect(target.path) : Promise.resolve({ ok: false as const, error: 'Godot inspection needs the desktop app and a file or folder opened from disk.' });
    run.then((x) => {
      if (!alive) return;
      if (!x.ok) { setState({ loading: false, error: x.error }); return; }
      setState({ loading: false, r: x.result });
      const r = x.result;
      const ev = [makeEvidence(target, 'godot', `Godot ${r.godotVersion} package, format ${r.formatVersion}${r.embedded ? ', built into the program' : ''}`, `GDPC header at offset ${r.pckStart} of ${r.package}`),
        makeEvidence(target, 'godot', `${r.totalFiles} files in the package; ${r.md5ok} match their stored MD5${r.md5bad.length ? `, ${r.md5bad.length} do not` : ''}`, 'package file list and file data', 'derived')];
      if (r.directoryEncrypted) ev.push(makeEvidence(target, 'godot', 'The file list is encrypted (exported with an encryption key).', 'package flags'));
      onEvidence(ev);
    });
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const files = useMemo(() => state.r?.files.filter((f) => (!onlyScripts || isScript(f.path) || isTexture(f.path)) && (!q || shown(f).toLowerCase().includes(q.toLowerCase()))) ?? [], [state.r, q, onlyScripts]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the Godot package…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const scripts = r.files.filter((f) => isScript(f.path)).length;
  const open = async (f: GodotReport['files'][number]) => {
    if (isTexture(f.path)) {
      setSrc(null); setPic({ name: shown(f), text: 'Reading the texture…' });
      const x = await window.electron!.godotPicture(target.path!, f.path);
      setPic(x.ok ? { name: x.result.texture, text: `${x.result.width}×${x.result.height} · ${x.result.how}`, dataUrl: x.result.dataUrl } : { name: shown(f), text: x.error });
      return;
    }
    if (!isScript(f.path)) return;
    setPic(null);
    setSrc({ name: shown(f), loading: true });
    const x = await window.electron!.godotScript(target.path!, f.path);
    setSrc(x.ok ? { name: x.result.script, loading: false, code: x.result.code, note: x.result.note } : { name: shown(f), loading: false, error: x.error });
  };
  const save = async (what: 'scripts' | 'files') => {
    setSaved(what === 'scripts' ? 'Writing the scripts…' : 'Writing the files…');
    const x = await window.electron!.godotSave(target.path!, what);
    setSaved(x.ok ? `${x.result.written.toLocaleString()} ${what} written to ${x.result.folder}${x.result.failed.length ? ` · ${x.result.failed.slice(0, 3).join('; ')}` : ''}` : x.error);
  };
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">Godot {r.godotVersion}{" " + tr("game")}</h3>
      <p className="mt-1 text-xs text-slate-300">{tr("Package format") + " "}{r.formatVersion}{r.embedded ? " " + tr("(built into the program)") : ''} · {r.totalFiles.toLocaleString()}{" " + tr("files ·") + " "}{scripts}{" " + tr("scripts · MD5") + " "}{r.md5ok.toLocaleString()}{" " + tr("match")}{r.md5bad.length ? <span className="text-red-300">, {r.md5bad.length}{" " + tr("do not")}</span> : ''}{r.directoryEncrypted ? " " + tr("· file list encrypted") : ''}
      </p>
      <p className="break-all font-mono text-[10px] text-slate-500">{r.package}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button className={btn} onClick={() => save('scripts')} disabled={!scripts}>{tr("Save all scripts as text…")}</button>
        <button className={btn} onClick={() => save('files')}>{tr("Extract all files…")}</button>
        {saved && <span className="text-[11px] text-slate-400">{saved}</span>}
      </div>
      <table className="mt-3 text-left text-[11px]"><tbody>{r.kinds.map((k) => (
        <tr key={k.kind} className="border-t border-slate-800"><td className="py-0.5 pr-4 text-slate-300">{k.kind}</td><td className="pr-4 text-right text-slate-200">{k.count.toLocaleString()}</td><td className="text-right text-slate-500">{k.bytes.toLocaleString()}{" " + tr("bytes")}</td></tr>
      ))}</tbody></table>
      <div className="mt-3 grid gap-3 lg:grid-cols-[380px_1fr]">
        <div className="rounded border border-slate-700/60 p-2 text-xs">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search files")} className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100" />
          <label className="mt-1 flex items-center gap-1 text-[10px] text-slate-400"><input type="checkbox" checked={onlyScripts} onChange={(e) => setOnlyScripts(e.target.checked)} />{" " + tr("scripts and textures only")}</label>
          <p className="mt-1 text-[10px] text-slate-500">{files.length.toLocaleString()}{" " + tr("files")}{files.length > 1000 ? " " + tr("(showing 1,000)") : ''}{r.more ? tr("; the list stops at 5,000") : ''}</p>
          <ul className="mt-1 max-h-[480px] overflow-y-auto font-mono text-[10px]">{files.slice(0, 1000).map((f) => (
            <li key={f.path} title={f.path}>
              {isScript(f.path) || isTexture(f.path)
                ? <button className={`w-full truncate rounded px-1 text-left hover:bg-slate-800 ${src?.name === shown(f) ? 'text-cyan-200' : 'text-slate-300'}`} onClick={() => open(f)}>{shown(f)}</button>
                : <span className="block truncate px-1 text-slate-500">{shown(f)} <span className="text-slate-600">{f.size.toLocaleString()}</span></span>}
            </li>
          ))}</ul>
        </div>
        <div className="min-w-0 rounded border border-slate-700/60 p-2 text-xs">
          {pic && (<>
            <p className="font-mono text-slate-100">{pic.name}</p>
            <p className="text-[10px] text-slate-500">{pic.text}</p>
            {pic.dataUrl && <img src={pic.dataUrl} alt={pic.name} className="mt-2 max-h-[440px] max-w-full border border-slate-700 bg-[repeating-conic-gradient(#334155_0_25%,#1e293b_0_50%)] bg-[length:16px_16px]" style={{ imageRendering: 'pixelated', minWidth: 64 }} />}
          </>)}
          {!src && !pic && <p className="text-slate-400">{tr("Pick a script to read it, or a texture to see it. Compiled scripts are turned back into GDScript on their original line numbers.")}</p>}
          {src?.loading && <p className="text-amber-300">{tr("Reading") + " "}{src.name}…</p>}
          {src?.error && <p className="text-red-300">{src.error}</p>}
          {src?.code !== undefined && !src.loading && !src.error && (<>
            <div className="flex items-center justify-between gap-2"><p className="font-mono text-slate-100">{src.name}</p><button className={btn} onClick={() => onAddEvidence([makeEvidence(target, 'godot-script', `GDScript of ${src.name} (${src.code!.split('\n').length} lines)`, `Godot package, ${src.name}`, 'derived')])}>{tr("Add to evidence")}</button></div>
            <p className="text-[10px] text-slate-500">{src.note}</p>
            <pre className="mt-1 max-h-[480px] overflow-auto rounded bg-slate-950 p-2 text-[11px] leading-4 text-slate-200" style={{ tabSize: 4 }}>{src.code}</pre>
          </>)}
        </div>
      </div>
    </Card>
  );
}
