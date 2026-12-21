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
import type { Evidence, TargetRef } from '../../core/evidence';
import { NeedMoreBytes, readModel, type ModelReport } from '../../core/model';
import { modelEvidence } from './modelEvidence';

/** Reads only as much of the file as the header needs (model files are often many GB). */
async function loadModel(target: TargetRef, file?: File): Promise<ModelReport> {
  const name = target.name ?? file?.name ?? '';
  let n = 4 * 1024 * 1024;
  for (let tries = 0; tries < 12; tries++) {
    let bytes: Uint8Array, size: number;
    if (file) { size = file.size; bytes = new Uint8Array(await file.slice(0, n).arrayBuffer()); }
    else {
      const r = target.path && window.electron ? await window.electron.targetReadRange(target.path, 0, n) : null;
      if (!r) throw new Error('The file is not available.');
      bytes = r.bytes; size = r.size;
    }
    try { return readModel(bytes, size, name); } catch (e) {
      if (e instanceof NeedMoreBytes && e.bytes > bytes.length) { n = e.bytes; continue; }
      throw e;
    }
  }
  throw new Error('The model header is too large to read.');
}

const human = (n: number) => (n >= 1 << 30 ? `${(n / 2 ** 30).toFixed(2)} GiB` : n >= 1 << 20 ? `${(n / 2 ** 20).toFixed(1)} MiB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} B`);

/** AI model files: GGUF, safetensors and sharded safetensors indexes. */
export function ModelInspection({ target, file, onEvidence }: { target: TargetRef; file?: File; onEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: ModelReport }>({ loading: true });
  const [view, setView] = useState<'tensors' | 'metadata' | 'tokenizer'>('tensors');
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await loadModel(target, file);
        if (!alive) return;
        setState({ loading: false, r });
        onEvidence(modelEvidence(target, r));
      } catch (e) { if (alive) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const r = state.r;
  const shown = useMemo(() => { const lq = q.toLowerCase(); return (r?.tensors ?? []).filter((t) => !lq || t.name.toLowerCase().includes(lq) || t.type.toLowerCase() === lq); }, [r, q]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the model header…")}</p></Card>;
  if (state.error || !r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const fmt = r.format === 'gguf' ? `GGUF v${r.version}` : r.format === 'safetensors' ? 'safetensors' : 'safetensors shard index';
  const views: [typeof view, string][] = [['tensors', `Tensors (${r.tensors.length})`], ['metadata', `Metadata (${r.metadata.length})`], ...(r.tokenizer ? [['tokenizer', 'Tokenizer'] as [typeof view, string]] : [])];
  return (
    <Card className="space-y-3 p-5 text-xs text-slate-300">
      <h3 className="text-sm font-semibold text-slate-100">{tr("AI model ·") + " "}{fmt}{r.architecture ? ` · ${r.architecture}` : ''}</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <table className="text-[11px]"><tbody>{r.summary.map(([k, v]) => <tr key={k} className="border-t border-slate-800"><td className="w-44 py-0.5 pr-3 text-slate-400">{k}</td><td className="break-all text-slate-100">{v}</td></tr>)}</tbody></table>
        <div className="space-y-2">
          {r.byType.length > 0 && <table className="w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Weight type")}</th><th className="text-right">{tr("Tensors")}</th><th className="text-right">{tr("Parameters")}</th><th className="text-right">{tr("Size")}</th></tr></thead>
            <tbody>{r.byType.map((x) => <tr key={x.type} className="border-t border-slate-800"><td className="font-mono text-cyan-300">{x.type}</td><td className="text-right">{x.tensors}</td><td className="text-right">{x.params.toLocaleString()}</td><td className="text-right">{human(x.bytes)}</td></tr>)}</tbody></table>}
          {r.shards && <table className="w-full text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Shard")}</th><th className="text-right">{tr("Tensors")}</th></tr></thead><tbody>{r.shards.map((s) => <tr key={s.file} className="border-t border-slate-800"><td className="font-mono">{s.file}</td><td className="text-right">{s.tensors}</td></tr>)}</tbody></table>}
          <ul>{r.checks.map((c) => <li key={c.text} className={c.ok ? 'text-emerald-300' : 'text-amber-300'}>{c.ok ? '✓' : '✗'} {c.text}</li>)}</ul>
          <p className="text-slate-500">{tr("Only the header was read. Weights were not loaded and the model was not run.")}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {views.map(([v, label]) => <button key={v} onClick={() => setView(v)} className={`rounded px-2 py-0.5 ${view === v ? 'bg-amber-500 text-slate-950' : 'bg-slate-800'}`}>{label}</button>)}
        {view === 'tensors' && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filter tensors (name or type)…")} className="ml-auto w-64 rounded bg-slate-900 px-2 py-1" />}
      </div>
      {view === 'tensors' && (
        <table className="w-full font-mono text-[11px]"><thead className="text-slate-500"><tr><th className="text-left">{tr("Name")}</th><th className="text-left">{tr("Shape")}</th><th className="text-left">{tr("Type")}</th><th className="text-right">{tr("Parameters")}</th><th className="text-right">{tr("Byte")}</th><th className="text-right">{tr("Size")}</th></tr></thead>
          <tbody>{shown.slice(0, 3000).map((t) => <tr key={t.name} className="border-t border-slate-800 text-slate-200"><td className="break-all pr-3">{t.name}</td><td className="pr-3">{t.shape.length ? `[${t.shape.join(' × ')}]` : t.file ?? ''}</td><td className="pr-3 text-cyan-300">{t.type}</td>
            <td className="text-right">{t.params ? t.params.toLocaleString() : ''}</td><td className="text-right text-slate-500">{t.offset ? t.offset.toLocaleString() : ''}</td><td className="text-right">{t.bytes !== undefined ? human(t.bytes) : t.file ? '' : '?'}</td></tr>)}</tbody></table>
      )}
      {view === 'metadata' && (
        <table className="w-full text-[11px]"><tbody>{r.metadata.map((m) => <tr key={m.key} className="border-t border-slate-800"><td className="w-72 py-0.5 pr-3 font-mono text-slate-400">{m.key}</td><td className="w-28 pr-3 text-slate-500">{m.type}</td><td className="break-all font-mono text-slate-100">{m.value}</td></tr>)}</tbody></table>
      )}
      {view === 'tokenizer' && r.tokenizer && (
        <div className="space-y-2">
          <p>{r.tokenizer.model ?? 'Tokenizer'} · {r.tokenizer.tokens?.toLocaleString() ?? '?'}{" " + tr("tokens")}</p>
          <ul>{r.tokenizer.special.map(([a, b]) => <li key={a}><span className="text-slate-400">{a}:</span> <span className="font-mono text-slate-100">{b}</span></li>)}</ul>
          <p className="text-slate-400">{tr("First tokens:") + " "}<span className="font-mono text-slate-200">{r.tokenizer.preview.map((x) => JSON.stringify(x)).join(' ')}</span></p>
          {r.tokenizer.chatTemplate && <><p className="font-semibold text-slate-200">{tr("Chat template (how conversations are turned into text for this model)")}</p>
            <pre className="max-h-96 overflow-auto rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-300">{r.tokenizer.chatTemplate}</pre></>}
        </div>
      )}
      {r.notes.map((n) => <p key={n} className="text-amber-300">{n}</p>)}
    </Card>
  );
}
