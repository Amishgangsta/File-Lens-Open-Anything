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
import { tr } from '../../../locales/ui';
import { createContext, useContext, useMemo, useState } from 'react';
import { smaliFor } from '../lib/smaliOnDemand';
import { Card } from '../../../components/Card';
import type { ApkReport, DexClass, DexFileSummary } from '../types/apkTypes';
import { formatBytes } from '../lib/formatBytes';

type Props = {
  report: ApkReport;
  apkPath: string | null;
};

// ── Method row ──────────────────────────────────────────────────────────────

const DexFileName = createContext('');

function MethodRow({ m }: { m: DexClass['directMethods'][0] }) {
  const fileName = useContext(DexFileName);
  const [smali, setSmali] = useState<{ open: boolean; lines?: string[]; error?: string }>({ open: false });
  const hasCode = (m.codeOffset ?? 0) > 0;
  const toggle = () => {
    if (smali.open) { setSmali({ ...smali, open: false }); return; }
    if (smali.lines || smali.error) { setSmali({ ...smali, open: true }); return; }
    try { setSmali({ open: true, lines: smaliFor(fileName, m.codeOffset ?? 0) }); }
    catch (e) { setSmali({ open: true, error: e instanceof Error ? e.message : String(e) }); }
  };
  return (
    <li className="font-mono text-xs">
      <div className="flex flex-wrap items-baseline gap-x-2">
        {m.accessFlagsLabel && <span className="text-purple-400">{m.accessFlagsLabel}</span>}
        <span className="text-cyan-300">{m.returnType}</span>
        <span className="text-slate-100">{m.signature}</span>
        {hasCode ? (
          <button
            className="ml-1 rounded bg-slate-700 px-1.5 py-px text-[10px] text-slate-300 hover:bg-slate-600"
            onClick={toggle}
          >
            {smali.open ? tr("hide smali") : tr("smali")}
          </button>
        ) : (
          <span className="text-[10px] italic text-slate-600">{tr("no code (abstract or native)")}</span>
        )}
      </div>
      {smali.open && (
        <pre className="mb-2 mt-1 overflow-x-auto rounded border border-slate-700 bg-slate-950 p-2 text-[11px] leading-5 text-green-300">
          {smali.error ?? (smali.lines && smali.lines.length > 0 ? smali.lines.join('\n') : 'No instructions could be read for this method.')}
        </pre>
      )}
    </li>
  );
}

function MethodList({ methods, label }: { methods: DexClass['directMethods']; label: string }) {
  if (methods.length === 0) return null;
  return (
    <div className="mt-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <ul className="mt-1 space-y-1">
        {methods.map((m, i) => <MethodRow key={i} m={m} />)}
      </ul>
    </div>
  );
}

// ── Class row ───────────────────────────────────────────────────────────────

type ClassRowProps = { cls: DexClass; filter: string; jadxOutputDir: string | null };

function ClassRow({ cls, filter, jadxOutputDir }: ClassRowProps) {
  const [open, setOpen] = useState(false);
  const [javaSource, setJavaSource] = useState<string | null>(null);
  const [javaStatus, setJavaStatus] = useState<'idle' | 'loading' | 'ok' | 'missing'>('idle');
  const [showJava, setShowJava] = useState(false);

  const allMethods = [...cls.directMethods, ...cls.virtualMethods];
  const methodCount = allMethods.length;
  const isElectron = typeof window !== 'undefined' && !!window.electron?.isElectron;

  const lf = filter.toLowerCase();
  const nameMatch = cls.name.toLowerCase().includes(lf);
  const methodMatch = allMethods.some((m) => m.signature.toLowerCase().includes(lf));
  if (filter && !nameMatch && !methodMatch) return null;

  async function handleJavaToggle() {
    if (showJava) { setShowJava(false); return; }
    if (javaSource !== null) { setShowJava(true); return; }
    if (!jadxOutputDir || !isElectron) return;
    setJavaStatus('loading');
    const result = await window.electron!.jadxReadSource(jadxOutputDir, cls.name);
    if (result.ok && result.source) {
      setJavaSource(result.source);
      setJavaStatus('ok');
      setShowJava(true);
    } else {
      setJavaStatus('missing');
    }
  }

  const canJava = isElectron && !!jadxOutputDir;

  return (
    <div className="border-b border-slate-700/60 last:border-0">
      <div className="flex w-full items-center gap-2 py-2">
        <button className="flex flex-1 items-center gap-2 text-left" onClick={() => setOpen((o) => !o)}>
          <span className="select-none text-slate-500">{open ? '▾' : '▸'}</span>
          <span className="flex-1 break-all font-mono text-xs text-slate-100">{cls.name}</span>
          {cls.accessFlagsLabel && (
            <span className="shrink-0 rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] text-purple-300">
              {cls.accessFlagsLabel}
            </span>
          )}
          <span className="shrink-0 text-xs text-slate-500">
            {methodCount}{" " + tr("method")}{methodCount !== 1 ? 's' : ''}
          </span>
        </button>

        {canJava && (
          <button
            onClick={handleJavaToggle}
            disabled={javaStatus === 'loading'}
            className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
              javaStatus === 'missing'
                ? 'bg-slate-800 text-slate-600 cursor-default'
                : showJava
                ? 'bg-amber-700 text-amber-100 hover:bg-amber-600'
                : 'bg-amber-900/60 text-amber-300 hover:bg-amber-800'
            }`}
          >
            {javaStatus === 'loading' ? '…' : javaStatus === 'missing' ? tr("no java") : showJava ? tr("hide java") : tr("java")}
          </button>
        )}
      </div>

      {showJava && javaSource && (
        <pre className="mb-3 ml-4 overflow-x-auto rounded border border-amber-800/40 bg-slate-950 p-3 text-[11px] leading-5 text-amber-100">
          {javaSource}
        </pre>
      )}

      {open && !showJava && (
        <div className="mb-3 ml-4 rounded border border-slate-700/50 bg-slate-900/60 p-3">
          {cls.superclass && cls.superclass !== 'java.lang.Object' && (
            <p className="text-xs text-slate-400">{tr("extends") + " "}<span className="font-mono text-cyan-200">{cls.superclass}</span>
            </p>
          )}
          {cls.interfaces.length > 0 && (
            <p className="text-xs text-slate-400">{tr("implements")}{' '}
              {cls.interfaces.map((iface, i) => (
                <span key={i} className="font-mono text-cyan-200">
                  {iface}{i < cls.interfaces.length - 1 ? ', ' : ''}
                </span>
              ))}
            </p>
          )}
          {cls.sourceFile && <p className="text-xs text-slate-500">{tr("source:") + " "}{cls.sourceFile}</p>}
          <MethodList methods={cls.directMethods} label={tr("Direct / Constructor")} />
          <MethodList methods={cls.virtualMethods} label={tr("Virtual / Override")} />
          {methodCount === 0 && <p className="text-xs text-slate-500">{tr("No methods.")}</p>}
        </div>
      )}
    </div>
  );
}

// ── DEX file section ────────────────────────────────────────────────────────

type DexSectionProps = { dex: DexFileSummary; jadxOutputDir: string | null };

// Large apps have 20,000+ classes in one DEX file; rendering them all at once freezes the
// window, so classes are shown a page at a time.
const CLASS_PAGE_SIZE = 300;

function DexFileSection({ dex, jadxOutputDir }: DexSectionProps) {
  const [filter, setFilter] = useState('');
  const [showStrings, setShowStrings] = useState(false);
  const [visibleCount, setVisibleCount] = useState(CLASS_PAGE_SIZE);

  const matchingClasses = useMemo(() => {
    if (!filter) return dex.classes;
    const lf = filter.toLowerCase();
    return dex.classes.filter((cls) =>
      cls.name.toLowerCase().includes(lf) ||
      cls.directMethods.some((m) => m.signature.toLowerCase().includes(lf)) ||
      cls.virtualMethods.some((m) => m.signature.toLowerCase().includes(lf)));
  }, [dex.classes, filter]);
  const shownClasses = matchingClasses.slice(0, visibleCount);

  const visibleStrings = dex.likelyStrings.filter(
    (s) => !filter || s.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
        <span>DEX {dex.version}</span>
        <span>{formatBytes(dex.fileSize)}</span>
        <span>{dex.classCount}{" " + tr("classes")}</span>
        <span>{dex.methodCount}{" " + tr("methods")}</span>
        <span>{dex.stringCount}{" " + tr("strings")}</span>
        <span>{dex.typeCount}{" " + tr("types")}</span>
      </div>

      {dex.status !== 'decoded' && (
        <p className="mb-3 rounded bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {dex.error ?? 'Decode failed.'}
        </p>
      )}
      {dex.warnings.map((w, i) => (
        <p key={i} className="mb-1 rounded bg-amber-950/30 px-2 py-1 text-xs text-amber-300">{w}</p>
      ))}

      {dex.status === 'decoded' && (
        <>
          <input
            type="text"
            value={filter}
            onChange={(e) => { setFilter(e.target.value); setVisibleCount(CLASS_PAGE_SIZE); }}
            placeholder={tr("Filter classes or methods…")}
            className="mb-3 w-full rounded border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />

          <p className="mb-1 text-[11px] text-slate-500">{tr("Showing") + " "}{shownClasses.length.toLocaleString()}{" " + tr("of") + " "}{matchingClasses.length.toLocaleString()}
            {filter ? " " + tr("matching") : ''}{" " + tr("classes (")}{dex.classes.length.toLocaleString()}{" " + tr("decoded of") + " "}{dex.classCount.toLocaleString()}{" " + tr("declared)")}</p>
          <div className="rounded border border-slate-700 bg-slate-950/40">
            {shownClasses.map((cls) => (
              <ClassRow key={cls.descriptor} cls={cls} filter={filter} jadxOutputDir={jadxOutputDir} />
            ))}
            {matchingClasses.length === 0 && (
              <p className="p-3 text-xs text-slate-500">{dex.classes.length === 0 ? tr("No classes found.") : tr("No classes match the filter.")}</p>
            )}
          </div>
          {matchingClasses.length > shownClasses.length && (
            <button
              className="mt-2 rounded bg-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-600"
              onClick={() => setVisibleCount((n) => n + CLASS_PAGE_SIZE)}
            >{tr("Show") + " "}{Math.min(CLASS_PAGE_SIZE, matchingClasses.length - shownClasses.length).toLocaleString()}{" " + tr("more (")}{(matchingClasses.length - shownClasses.length).toLocaleString()}{" " + tr("left)")}</button>
          )}

          <div className="mt-4">
            <button
              className="flex items-center gap-2 text-xs text-slate-400 hover:text-slate-200"
              onClick={() => setShowStrings((s) => !s)}
            >
              <span>{showStrings ? '▾' : '▸'}</span>
              <span>{tr("String literals (")}{visibleStrings.length}{filter ? " " + tr("matching") : ''})</span>
            </button>
            {showStrings && (
              <div className="mt-2 max-h-64 overflow-y-auto rounded border border-slate-700 bg-slate-950/40 p-2">
                {visibleStrings.length === 0 ? (
                  <p className="text-xs text-slate-500">{tr("No matching string literals.")}</p>
                ) : (
                  <ul className="space-y-0.5">
                    {visibleStrings.map((s, i) => (
                      <li key={i} className="break-all font-mono text-xs text-green-300">{s}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ── JADX decompile bar ──────────────────────────────────────────────────────

type DecompileStatus = 'idle' | 'running' | 'ok' | 'error' | 'not-configured' | 'no-path';

function JadxBar({ apkPath, onOutputDir }: { apkPath: string | null; onOutputDir: (dir: string) => void }) {
  const [status, setStatus] = useState<DecompileStatus>('idle');
  const [msg, setMsg] = useState<string | null>(null);
  const isElectron = typeof window !== 'undefined' && !!window.electron?.isElectron;
  if (!isElectron) return null;

  async function handleDecompile() {
    if (!apkPath) { setStatus('no-path'); setMsg('APK was not opened from disk — drag-and-drop does not provide a file system path for JADX. Use the native Open APK button.'); return; }
    setStatus('running');
    setMsg(null);
    const result = await window.electron!.jadxDecompile(apkPath);
    if (result.status === 'ok' && result.outputDir) {
      setStatus('ok');
      setMsg(`Sources written to ${result.outputDir}`);
      onOutputDir(result.outputDir);
    } else if (result.status === 'not-configured') {
      setStatus('not-configured');
      setMsg('JADX is not configured. Go to the Settings tab to set the path.');
    } else {
      setStatus('error');
      setMsg(result.error ?? 'JADX failed.');
    }
  }

  return (
    <div className="mb-4 rounded border border-slate-700/60 bg-slate-900/60 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <p className="text-xs font-semibold text-slate-200">{tr("JADX — Java decompiler")}</p>
          <p className="text-xs text-slate-500">
            {status === 'ok' ? tr("Decompiled. Click \"java\" on any class to view source.") : tr("Decompile this APK to Java source using your local JADX installation.")}
          </p>
        </div>
        <button
          onClick={handleDecompile}
          disabled={status === 'running' || status === 'ok'}
          className={`shrink-0 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
            status === 'ok'
              ? 'bg-emerald-900/50 text-emerald-300 cursor-default'
              : status === 'running'
              ? 'bg-slate-700 text-slate-400 cursor-wait'
              : 'bg-amber-700 text-white hover:bg-amber-600'
          }`}
        >
          {status === 'running' ? tr("Decompiling…") : status === 'ok' ? tr("✓ Decompiled") : tr("Decompile with JADX")}
        </button>
      </div>
      {msg && (
        <p className={`mt-2 text-xs ${
          status === 'ok' ? 'text-emerald-400' : status === 'error' || status === 'not-configured' || status === 'no-path' ? 'text-red-300' : 'text-slate-400'
        }`}>
          {msg}
        </p>
      )}
    </div>
  );
}

// ── Root panel ──────────────────────────────────────────────────────────────

export function ApkDexPanel({ report, apkPath }: Props) {
  const [activeTab, setActiveTab] = useState(0);
  const [jadxOutputDir, setJadxOutputDir] = useState<string | null>(null);
  const { dex } = report;

  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">{tr("DEX Files")}</h2>
      <p className="mt-1 text-sm text-slate-400">{tr("Compiled Android bytecode — classes, methods, Smali, and (with JADX) Java source. Total DEX size:") + " "}{formatBytes(dex.totalSize)}.
      </p>

      {dex.files.length === 0 && <p className="mt-4 text-sm text-slate-400">{tr("No DEX files found.")}</p>}

      {dex.files.length > 0 && dex.decodedFiles.length === 0 && (
        <ul className="mt-4 divide-y divide-slate-700 text-sm">
          {dex.files.map((entry) => (
            <li key={entry.path} className="flex justify-between gap-4 py-2">
              <span className="break-all font-mono text-xs text-cyan-100">{entry.path}</span>
              <span className="shrink-0 text-slate-400">{formatBytes(entry.size)}</span>
            </li>
          ))}
        </ul>
      )}

      {dex.decodedFiles.length > 0 && (
        <div className="mt-4">
          <JadxBar apkPath={apkPath} onOutputDir={setJadxOutputDir} />

          {dex.decodedFiles.length > 1 && (
            <div className="mb-4 flex gap-2 overflow-x-auto">
              {dex.decodedFiles.map((d, i) => (
                <button
                  key={i}
                  onClick={() => setActiveTab(i)}
                  className={`shrink-0 rounded px-3 py-1 text-xs font-medium transition-colors ${
                    activeTab === i ? 'bg-cyan-600 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                  }`}
                >
                  {d.fileName}
                </button>
              ))}
            </div>
          )}

          <DexFileName.Provider value={(dex.decodedFiles[activeTab] ?? dex.decodedFiles[0]).fileName}>
            <DexFileSection
              dex={dex.decodedFiles[activeTab] ?? dex.decodedFiles[0]}
              jadxOutputDir={jadxOutputDir}
            />
          </DexFileName.Provider>
        </div>
      )}
    </Card>
  );
}
