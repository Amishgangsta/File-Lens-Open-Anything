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
import type { JarReport } from '../../core/java';

const sev = { high: 'bg-red-900/60 text-red-200', medium: 'bg-amber-900/60 text-amber-200', low: 'bg-sky-900/60 text-sky-200', info: 'bg-slate-700 text-slate-200' } as const;
const btn = 'rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700';

export function JavaInspection({ target, onEvidence, onAddEvidence }: { target: TargetRef; onEvidence: (e: Evidence[]) => void; onAddEvidence: (e: Evidence[]) => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; r?: JarReport & { kind: 'jar' | 'class' } }>({ loading: true });
  const [q, setQ] = useState('');
  const [src, setSrc] = useState<{ name: string; loading: boolean; code?: string; error?: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const api = window.electron;
    const run = api && target.path ? api.javaInspect(target.path) : Promise.resolve({ ok: false as const, error: 'Java inspection needs the desktop app and a file opened from disk.' });
    run.then((x) => {
      if (!alive) return;
      if (!x.ok) { setState({ loading: false, error: x.error }); return; }
      setState({ loading: false, r: x.result });
      const ev = x.result.findings.map((f) => makeEvidence(target, 'java', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'class files', 'derived'));
      if (x.result.manifest['Main-Class']) ev.push(makeEvidence(target, 'java', `Main class ${x.result.manifest['Main-Class']}`, 'META-INF/MANIFEST.MF'));
      ev.push(makeEvidence(target, 'java', `${x.result.classes.length} classes; Java versions ${Object.entries(x.result.javaVersions).map(([v, n]) => `${v}×${n}`).join(', ')}`, 'class file headers'));
      onEvidence(ev);
    });
    return () => { alive = false; };
    // Inspect once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);
  const classes = useMemo(() => state.r?.classes.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase())) ?? [], [state.r, q]);
  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("Reading the Java classes…")}</p></Card>;
  if (state.error || !state.r) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;
  const r = state.r;
  const open = async (name: string) => {
    setSrc({ name, loading: true });
    const x = await window.electron!.javaSource(target.path!, target.sha256, name);
    setSrc(x.ok ? { name: x.result.className, loading: false, code: x.result.code } : { name, loading: false, error: x.error });
  };
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{r.manifest['Implementation-Title'] ?? r.manifest['Implementation-Name'] ?? r.manifest['Bundle-Name'] ?? (r.kind === 'class' ? 'Java class' : 'Java archive')} {r.manifest['Implementation-Version'] && <span className="text-xs font-normal text-slate-400">{r.manifest['Implementation-Version']}</span>}</h3>
      <p className="mt-1 text-xs text-slate-300">{r.classes.length.toLocaleString()}{" " + tr("classes in") + " "}{r.packages.length}{" " + tr("packages · Java") + " "}{Object.entries(r.javaVersions).map(([v, n]) => `${v} (${n})`).join(', ')}{r.manifest['Main-Class'] ? ` · runs ${r.manifest['Main-Class']}` : ''}</p>
      {r.failed.length > 0 && <p className="text-[10px] text-amber-300">{r.failed.slice(0, 3).join(' · ')}</p>}
      <ul className="mt-3 space-y-2">{r.findings.map((f) => (
        <li key={f.id} className="rounded border border-slate-700/60 p-3 text-xs">
          <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev[f.severity]}`}>{f.severity}</span><span className="font-semibold text-slate-100">{f.title}</span></div>
          <p className="mt-1 text-slate-400">{f.detail}</p>
          <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{f.locations.join(' · ')}</p>
        </li>))}</ul>
      <div className="mt-3 grid gap-3 lg:grid-cols-[340px_1fr]">
        <div className="rounded border border-slate-700/60 p-2 text-xs">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search classes")} className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100" />
          <p className="mt-1 text-[10px] text-slate-500">{classes.length.toLocaleString()}{" " + tr("classes")}{classes.length > 500 ? " " + tr("(showing 500)") : ''}</p>
          <ul className="mt-1 max-h-[480px] overflow-y-auto font-mono text-[10px]">{classes.slice(0, 500).map((c) => (
            <li key={c.path}><button title={c.name} className={`w-full truncate rounded px-1 text-left hover:bg-slate-800 ${src?.name === c.name.split('$')[0] ? 'text-cyan-200' : 'text-slate-300'}`} onClick={() => open(c.name)}>{c.name} <span className="text-slate-600">{c.methods}m</span></button></li>
          ))}</ul>
        </div>
        <div className="min-w-0 rounded border border-slate-700/60 p-2 text-xs">
          {!src && <p className="text-slate-400">{tr("Pick a class to see its Java source (Vineflower).")}</p>}
          {src?.loading && <p className="text-amber-300">{tr("Vineflower is decompiling") + " "}{src.name}…</p>}
          {src?.error && <p className="text-red-300">{src.error}</p>}
          {src?.code && (<>
            <div className="flex items-center justify-between"><p className="font-mono text-slate-100">{src.name}</p><button className={btn} onClick={() => onAddEvidence([makeEvidence(target, 'java-decompile', `Java source of ${src.name} (${src.code!.split('\n').length} lines) from Vineflower`, `vineflower ${src.name}`, 'derived')])}>{tr("Add to evidence")}</button></div>
            <pre className="mt-1 max-h-[480px] overflow-auto rounded bg-slate-950 p-2 text-[11px] leading-4 text-slate-200">{src.code}</pre>
          </>)}
        </div>
      </div>
    </Card>
  );
}
