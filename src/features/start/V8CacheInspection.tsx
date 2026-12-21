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
import type { Evidence, TargetRef } from '../../core/evidence';
import { readV8Cache, type V8CacheReport } from '../../core/v8cache';
import { v8CacheEvidence } from './v8CacheEvidence';

async function readBytes(target: TargetRef, file?: File): Promise<Uint8Array> {
  if (file) return new Uint8Array(await file.arrayBuffer());
  const read = target.path && window.electron ? await window.electron.targetReadFile(target.path) : null;
  if (!read) throw new Error('The file is not available.');
  return new Uint8Array(read.buffer);
}
const hx = (n: number) => '0x' + n.toString(16).padStart(8, '0');
const KINDS: [string, string][] = [['all', 'All'], ['name', 'Names'], ['url', 'URLs'], ['path', 'Paths'], ['text', 'Text']];

/** V8 code caches: bytenode .jsc, vm.Script cached data, Chromium/Electron Code Cache entries. */
export function V8CacheInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: V8CacheReport }>({ loading: true });
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = readV8Cache(await readBytes(target, file));
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(v8CacheEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the code cache…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r, ql = q.toLowerCase();
  const shown = r.strings.filter((s) => (kind === 'all' || s.kind === kind) && s.text.toLowerCase().includes(ql));
  const rows: [string, string][] = [
    ['Magic', `${hx(r.magic)} (${r.externalReferences} external references in this V8 build)`],
    ['Version hash', `${hx(r.versionHash)}`],
    ['Source', `${r.sourceLength.toLocaleString()} characters${r.wrapped ? ', compiled as a function body (vm.compileFunction)' : ''}${r.module ? ', ES module' : ''} (source hash ${hx(r.sourceHash)})`],
    ['Flags hash', hx(r.flagHash)],
    ...(r.readOnlyChecksum !== undefined ? [['Read-only snapshot checksum', hx(r.readOnlyChecksum)] as [string, string]] : []),
    ['Payload', `${r.payloadLength.toLocaleString()} bytes after a ${r.headerBytes}-byte header${r.checksum ? `, checksum ${hx(r.checksum)}` : ', no checksum (release build)'}`],
  ];
  return (
    <Card className="space-y-3 p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("V8 code cache")}{r.container === 'chromium' ? " " + tr("· Chromium cache entry") : ''}</h3>
      {r.url && <p>{tr("Script:") + " "}<span className="break-all font-mono text-cyan-300">{r.url}</span></p>}
      <div className="rounded border border-slate-700/60 p-3">
        <p className="font-semibold text-slate-200">{tr("Made by")}</p>
        {r.version?.length ? r.version.map((v) => <p key={v.v8 + v.scheme}><span className="text-slate-100">V8 {v.v8}</span> — {v.usedBy} <span className="text-slate-500">({v.scheme})</span></p>)
          : <p className="text-amber-300">{tr("Not identified: the version hash matches no V8 version used by a Node or Electron release (Chrome, a custom build such as VS Code's, or a newer release).")}</p>}
        <p className="mt-1 text-slate-500">{tr("A code cache only loads in the exact V8 build (and flags) that made it. Nothing was run; the payload is V8 bytecode and heap data, not source.")}</p>
      </div>
      <table className="w-full text-[11px]"><tbody>{rows.map(([k, v]) => <tr key={k} className="border-t border-slate-800"><td className="w-56 py-0.5 pr-3 text-slate-400">{k}</td><td className="font-mono text-slate-100">{v}</td></tr>)}</tbody></table>
      {r.secrets.length > 0 && <div className="rounded border border-red-700/60 p-3"><p className="font-semibold text-red-300">{tr("Possible secrets (")}{r.secrets.length})</p>
        <ul className="mt-1 font-mono text-[11px]">{r.secrets.map((s, i) => <li key={i}>{s.label}: {s.match}</li>)}</ul></div>}
      <div className="rounded border border-slate-700/60 p-3">
        <div className="flex items-center gap-2"><p className="font-semibold text-slate-200">{tr("Strings stored in the cache (")}{r.strings.length})</p>
          {KINDS.map(([k, label]) => <button key={k} onClick={() => setKind(k)} className={`rounded px-2 py-0.5 ${kind === k ? 'bg-amber-500 text-slate-950' : 'bg-slate-800'}`}>{label} {k === 'all' ? '' : `(${r.strings.filter((s) => s.kind === k).length})`}</button>)}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filter…")} className="ml-auto w-48 rounded bg-slate-900 px-2 py-1" /></div>
        <p className="mt-1 text-slate-500">{tr("Each string is read with the length V8 stored for it: names of functions and variables, property names, text and URLs from the script.")}</p>
        <table className="mt-2 w-full font-mono text-[11px]"><tbody>{shown.slice(0, 2000).map((s) => <tr key={s.offset} className="border-t border-slate-800">
          <td className="w-20 pr-3 text-slate-500">{s.offset}</td><td className="w-12 pr-3 text-slate-500">{s.kind}</td><td className="break-all text-slate-100">{s.text.length > 400 ? <>{s.text.slice(0, 400)}<span className="text-slate-500">… ({s.text.length.toLocaleString()}{" " + tr("characters)")}</span></> : s.text}{s.twoByte && <span className="text-slate-500">{" " + tr("(UTF-16)")}</span>}</td></tr>)}</tbody></table>
      </div>
      {r.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
    </Card>
  );
}
