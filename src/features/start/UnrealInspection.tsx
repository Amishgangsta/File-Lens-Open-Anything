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
import type { UnrealReport } from '../../../agent/unreal';

const btn = 'rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40';
const viewable = (p: string) => /\.(ini|json|uproject|uplugin|txt|csv|xml|md|html|po|cfg|png|jpe?g|bmp|gif)$/i.test(p) || /(^|\/)T_[^/]*\.uasset$/i.test(p);

/** An Unreal Engine game (its folder, program, or a .pak/.utoc): engine, modules, packages, files, extract. */
export function UnrealInspection({ target, onEvidence }: { target: TargetRef; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: UnrealReport }>({ loading: true });
  const [key, setKey] = useState('');
  const [usedKey, setUsedKey] = useState<string | undefined>();
  const [q, setQ] = useState('');
  const [view, setView] = useState<{ path: string; text?: string; dataUrl?: string; head?: string; info: string; error?: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const api = window.electron;
    const run = api && target.path ? api.unrealInspect(target.path, usedKey) : Promise.resolve({ ok: false as const, error: 'Unreal inspection needs the desktop app and a file or folder opened from disk.' });
    run.then((x) => {
      if (!alive) return;
      if (!x.ok) { setState({ loading: false, error: x.error }); return; }
      const r = x.result;
      setState({ loading: false, r });
      const ev = [makeEvidence(target, 'unreal', `Unreal Engine ${r.engineVersion ?? '(version not found)'} game ${r.game}${r.platform ? ` for ${r.platform}` : ''}`, r.engineBuild ? `"${r.engineBuild}" in ${r.program}` : 'game folder layout'),
        makeEvidence(target, 'unreal', `${r.totalFiles} files in ${r.packages.length} packages (${r.packages.map((p) => `${p.kind} v${p.version ?? '?'}`).join(', ')})`, 'package indexes', 'derived')];
      if (r.ownModules.length) ev.push(makeEvidence(target, 'unreal', `Game code module: ${r.ownModules.join(', ')} (of ${r.modules.length} modules named in the program)`, `/Script/ names in ${r.program}`, 'derived'));
      onEvidence(ev);
    });
    return () => { alive = false; };
    // Inspect once per target and key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256, usedKey]);
  const files = useMemo(() => state.r?.files.filter((f) => !q || f.path.toLowerCase().includes(q.toLowerCase())) ?? [], [state.r, q]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the Unreal packages…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const needsKey = r.packages.some((p) => p.encrypted !== 'no');
  const open = async (path: string) => {
    setView({ path, info: 'Reading…' });
    const x = await window.electron!.unrealFile(target.path!, path, usedKey);
    if (!x.ok) { setView({ path, info: '', error: x.error }); return; }
    setView({ path, text: x.result.text, dataUrl: x.result.dataUrl, head: x.result.head, info: x.result.texture ?? `${x.result.size.toLocaleString()} bytes${x.result.checked ? ' · matches its stored SHA-1' : ''}` });
  };
  const extract = async (query: string) => {
    setSaved('Writing the files…');
    const x = await window.electron!.unrealExtract(target.path!, query, usedKey);
    setSaved(x.ok ? `${x.result.written.toLocaleString()} files written to ${x.result.folder} (${x.result.checked.toLocaleString()} checked against their stored SHA-1)${x.result.reasons.length ? ` · not written: ${x.result.reasons.map((y) => `${y.count} (${y.reason})`).join('; ')}` : ''}` : x.error);
  };
  const pictures = async (query: string) => {
    setSaved('Saving the textures as pictures…');
    const x = await window.electron!.unrealTextures(target.path!, query, usedKey);
    setSaved(x.ok ? `${x.result.saved.toLocaleString()} pictures written to ${x.result.folder}${x.result.reasons.length ? ` · not written: ${x.result.reasons.map((y) => `${y.count} (${y.reason})`).join('; ')}` : ''}${x.result.note ? ` · ${x.result.note}` : ''}` : x.error);
  };
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{r.game}{" " + tr("· Unreal Engine") + " "}{r.engineVersion ?? '(version not found)'}</h3>
      <p className="mt-1 text-xs text-slate-300">{r.platform ?? 'Platform unknown'}{r.engineBuild ? ` · ${r.engineBuild}` : ''} · {r.totalFiles.toLocaleString()}{" " + tr("files")}</p>
      {r.program && <p className="break-all font-mono text-[10px] text-slate-500">{r.program}</p>}
      {r.modules.length > 0 && <p className="mt-1 text-[11px] text-slate-400">{tr("Code modules (")}{r.modules.length}): {r.ownModules.map((m) => <b key={m} className="text-cyan-200">{m} </b>)}<span className="text-slate-500">{r.modules.filter((m) => !r.ownModules.includes(m)).slice(0, 30).join(', ')}{r.modules.length > 31 ? ', …' : ''}</span></p>}
      <table className="mt-2 text-left text-[11px]"><tbody>{r.packages.map((p) => (
        <tr key={p.file} className="border-t border-slate-800"><td className="py-0.5 pr-3 font-mono text-slate-300">{p.file}</td><td className="pr-3 text-slate-400">{p.kind} v{p.version ?? '?'}</td><td className="pr-3 text-right text-slate-200">{p.files.toLocaleString()}{" " + tr("files")}</td><td className="pr-3 text-slate-400">{p.compression.join(', ') || 'not compressed'}</td><td className="pr-3 text-slate-400">{tr("encrypted:") + " "}{p.encrypted}</td><td className="text-amber-300">{p.note}</td></tr>
      ))}</tbody></table>
      {r.oodleNote && <p className="mt-1 text-[11px] text-amber-300">{r.oodleFiles.toLocaleString()}{" " + tr("files:") + " "}{r.oodleNote}</p>}
      {needsKey && <div className="mt-2 flex items-center gap-2 text-[11px]"><input value={key} onChange={(e) => setKey(e.target.value)} placeholder={tr("AES key (64 hex characters or base64)")} className="w-96 rounded bg-slate-900 px-2 py-1 font-mono text-slate-100" /><button className={btn} onClick={() => { setState({ loading: true }); setUsedKey(key.trim() || undefined); }}>{tr("Use key")}</button></div>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button className={btn} onClick={() => extract('')}>{tr("Extract all files…")}</button>
        <button className={btn} disabled={!q} onClick={() => extract(q)}>{tr("Extract files matching the search…")}</button>
        <button className={btn} onClick={() => pictures(q)}>{tr("Save textures as pictures")}{q ? " " + tr("(matching the search)") : ''}…</button>
        {saved && <span className="text-[11px] text-slate-400">{saved}</span>}
      </div>
      <table className="mt-3 text-left text-[11px]"><tbody>{r.kinds.slice(0, 14).map((k) => (
        <tr key={k.kind} className="border-t border-slate-800"><td className="py-0.5 pr-4 text-slate-300">{k.kind}</td><td className="pr-4 text-right text-slate-200">{k.count.toLocaleString()}</td><td className="text-right text-slate-500">{k.bytes.toLocaleString()}{" " + tr("bytes")}</td></tr>
      ))}</tbody></table>
      <div className="mt-3 grid gap-3 lg:grid-cols-[420px_1fr]">
        <div className="rounded border border-slate-700/60 p-2 text-xs">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search files")} className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100" />
          <p className="mt-1 text-[10px] text-slate-500">{files.length.toLocaleString()}{" " + tr("files")}{files.length > 1000 ? " " + tr("(showing 1,000)") : ''}</p>
          <ul className="mt-1 max-h-[480px] overflow-y-auto font-mono text-[10px]">{files.slice(0, 1000).map((f) => (
            <li key={f.package + f.path} title={`${f.path} · ${f.size.toLocaleString()} bytes${f.packed ? ` · ${f.packed}` : ''}`}>
              <button className={`w-full truncate rounded px-1 text-left hover:bg-slate-800 ${view?.path === f.path ? 'text-cyan-200' : viewable(f.path) ? 'text-slate-300' : 'text-slate-500'}`} onClick={() => open(f.path)}>{f.path} <span className="text-slate-600">{f.size.toLocaleString()}</span></button>
            </li>
          ))}</ul>
        </div>
        <div className="min-w-0 rounded border border-slate-700/60 p-2 text-xs">
          {!view && <p className="text-slate-400">{tr("Pick a file to see it: settings and text as text, pictures as pictures, anything else as its first bytes.")}</p>}
          {view && (<>
            <p className="break-all font-mono text-slate-100">{view.path}</p>
            <p className="text-[10px] text-slate-500">{view.info}</p>
            {view.error && <p className="text-red-300">{view.error}</p>}
            {view.dataUrl && <img src={view.dataUrl} alt={view.path} className="mt-2 max-h-[440px] max-w-full border border-slate-700 bg-[repeating-conic-gradient(#334155_0_25%,#1e293b_0_50%)] bg-[length:16px_16px]" />}
            {view.text !== undefined && <pre className="mt-1 max-h-[480px] overflow-auto rounded bg-slate-950 p-2 text-[11px] leading-4 text-slate-200">{view.text}</pre>}
            {view.head && <pre className="mt-1 whitespace-pre-wrap break-all rounded bg-slate-950 p-2 font-mono text-[10px] text-slate-300">{view.head}</pre>}
          </>)}
        </div>
      </div>
    </Card>
  );
}
