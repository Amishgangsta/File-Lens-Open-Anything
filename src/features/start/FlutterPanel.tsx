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
import { useMemo, useState } from 'react';
import type { DartAot, DartPackage, FlutterApp } from '../../core/flutter';

const KIND: Record<DartPackage['kind'], string> = { own: "the app's own code", flutter: 'Flutter', dart: 'Dart', dependency: 'other packages' };

/** Snapshot facts for one libapp.so. */
function Snapshot({ aot }: { aot: Omit<DartAot, 'libraries' | 'packages'> }) {
  return (
    <div className="text-[11px]">
      <p>{aot.machine} {aot.bits}{tr("-bit · Dart version hash") + " "}<span className="font-mono text-slate-100">{aot.versionHash ?? '?'}</span>{aot.buildId && <>{" " + tr("· build id") + " "}<span className="font-mono">{aot.buildId}</span></>}
        {' · '}{aot.compressedPointers ? tr("compressed pointers") : tr("full pointers")}{aot.soundNullSafety !== undefined && ` · ${aot.soundNullSafety ? 'sound null safety' : 'no null safety'}`}</p>
      <p className="break-all font-mono text-slate-500">{aot.features.join(' ')}</p>
      <ul className="mt-1 font-mono text-slate-400">{aot.snapshots.map((s) => <li key={s.symbol}>{s.symbol} · {s.size.toLocaleString()}{" " + tr("bytes at 0x")}{s.offset.toString(16)}{s.kind ? ` · ${s.kind}` : ''}</li>)}</ul>
    </div>
  );
}

/** Library list grouped by package, with a search. */
export function DartLibraries({ libraries, packages }: { libraries: string[]; packages: DartPackage[] }) {
  const [kind, setKind] = useState<'all' | DartPackage['kind']>('own');
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const names = new Set(packages.filter((p) => kind === 'all' || p.kind === kind).map((p) => p.name)), lq = q.toLowerCase();
    return libraries.filter((l) => (kind === 'all' || names.has(l.startsWith('dart:') ? 'dart:' + l.slice(5).split(/[-/]/)[0] : l.slice(8).split('/')[0])) && (!lq || l.toLowerCase().includes(lq)));
  }, [libraries, packages, kind, q]);
  const count = (k: DartPackage['kind']) => packages.filter((p) => p.kind === k).reduce((n, p) => n + p.libraries, 0);
  return (
    <div className="rounded border border-slate-700/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-slate-200">{tr("Dart libraries the app was built from (")}{libraries.length.toLocaleString()})</p>
        {(['own', 'dependency', 'flutter', 'dart', 'all'] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={`rounded px-2 py-0.5 ${kind === k ? 'bg-sky-700 text-white' : 'bg-slate-800 text-slate-300'}`}>{k === 'all' ? tr("All") : `${KIND[k]} (${count(k)})`}</button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search libraries")} className="ml-auto w-52 rounded bg-slate-900 px-2 py-1 text-slate-100" />
      </div>
      <div className="mt-2 grid gap-3 md:grid-cols-[1fr_2fr]">
        <ul className="max-h-80 overflow-y-auto whitespace-nowrap font-mono text-[11px]">{packages.filter((p) => kind === 'all' || p.kind === kind).map((p) => <li key={p.name}><span className="inline-block w-10 text-right text-slate-500">{p.libraries}</span> {p.name}</li>)}</ul>
        <ul className="max-h-80 overflow-y-auto whitespace-nowrap font-mono text-[11px]">{shown.map((l) => <li key={l}>{l}</li>)}</ul>
      </div>
      <p className="mt-2 text-slate-500">{tr("Names as the compiled Dart keeps them; a library the compiler dropped completely is not listed. Class and function names are not read yet.")}</p>
    </div>
  );
}

/** The Flutter tab on the Android app screen. */
export function FlutterPanel({ app }: { app: FlutterApp }) {
  const eng = app.abis.find((a) => a.engine?.dartVersion)?.engine;
  return (
    <div className="space-y-3 p-1 text-xs text-slate-300">
      <p className="text-sm text-slate-100">{tr("Flutter app · Dart") + " "}{eng?.dartVersion ?? 'version not found'}{eng?.channel && ` (${eng.channel})`}{eng?.built && <span className="text-slate-400">{" " + tr("· built") + " "}{eng.built}</span>}{app.ownPackage && <>{" " + tr("· the app's own package:") + " "}<span className="font-mono text-amber-300">{app.ownPackage}</span></>}</p>
      {eng?.compiler && <p className="break-all text-slate-500">{tr("Engine compiled with") + " "}{eng.compiler}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {app.abis.map((a) => (
          <div key={a.abi} className="rounded border border-slate-700/60 p-3">
            <p className="font-semibold text-slate-200">{a.abi}</p>
            {a.libapp && <p className="break-all text-[11px]">{tr("libapp.so (the app's compiled Dart) ·") + " "}{a.libapp.size.toLocaleString()}{" " + tr("bytes · SHA-256") + " "}<span className="font-mono text-slate-400">{a.libapp.sha256}</span></p>}
            {a.libflutter && <p className="break-all text-[11px]">{tr("libflutter.so (the engine) ·") + " "}{a.libflutter.size.toLocaleString()}{" " + tr("bytes")}{a.engine?.buildId && <>{" " + tr("· build id") + " "}<span className="font-mono">{a.engine.buildId}</span></>}{a.engine?.target && ` · ${a.engine.target}`}{" " + tr("· SHA-256") + " "}<span className="font-mono text-slate-400">{a.libflutter.sha256}</span></p>}
            {a.aot && <div className="mt-2"><Snapshot aot={a.aot} /></div>}
          </div>
        ))}
      </div>
      <DartLibraries libraries={app.libraries} packages={app.packages} />
    </div>
  );
}

/** The Dart tab for a libapp.so opened on its own. */
export function DartAotPanel({ aot }: { aot: DartAot }) {
  return (
    <div className="mt-3 space-y-3 text-xs text-slate-300">
      <p className="text-sm text-slate-100">{tr("Compiled Dart code of a Flutter app (AOT snapshot)")}{aot.ownPackage && <>{" " + tr("· the app's own package:") + " "}<span className="font-mono text-amber-300">{aot.ownPackage}</span></>}</p>
      <Snapshot aot={aot} />
      <p className="text-slate-500">{tr("The Dart version itself is printed in libflutter.so next to this file; open the APK to see it.")}</p>
      <DartLibraries libraries={aot.libraries} packages={aot.packages} />
    </div>
  );
}
