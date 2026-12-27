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
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApkReport, ResourceEntry } from '../types/apkTypes';

type ResultCategory = 'file' | 'permission' | 'dex-class' | 'dex-string' | 'resource' | 'security';

type SearchResult = {
  id: string;
  category: ResultCategory;
  primary: string;
  secondary?: string;
  tab: string;
  filePath?: string;
};

const CATEGORY_LABEL: Record<ResultCategory, string> = {
  file:       'Files',
  permission: 'Permissions',
  'dex-class':  'DEX Classes',
  'dex-string': 'DEX Strings',
  resource:   'Resources',
  security:   'Security Findings',
};

const CATEGORY_ORDER: ResultCategory[] = ['file', 'security', 'permission', 'dex-class', 'dex-string', 'resource'];

const MAX = 8;
const MIN_LEN = 2;

type Props = {
  report: ApkReport;
  onNavigate: (tab: string, filePath?: string) => void;
  onClose: () => void;
};

export function GlobalSearch({ report, onNavigate, onClose }: Props) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const results = useMemo((): SearchResult[] => {
    const q = query.trim().toLowerCase();
    if (q.length < MIN_LEN) return [];

    const out: SearchResult[] = [];

    // ── Files ───────────────────────────────────────────────────────────────
    let n = 0;
    for (const entry of report.entries) {
      if (n >= MAX) break;
      if (entry.path.toLowerCase().includes(q)) {
        out.push({ id: `file:${entry.path}`, category: 'file', primary: entry.name, secondary: entry.path, tab: 'files', filePath: entry.path });
        n++;
      }
    }

    // ── Security findings ───────────────────────────────────────────────────
    n = 0;
    for (const f of report.security.findings) {
      if (n >= MAX) break;
      if (f.title.toLowerCase().includes(q) || f.detail.toLowerCase().includes(q) || f.locations.some(l => l.toLowerCase().includes(q))) {
        out.push({ id: `sec:${f.id}`, category: 'security', primary: f.title, secondary: f.severity.toUpperCase(), tab: 'security' });
        n++;
      }
    }

    // ── Permissions ─────────────────────────────────────────────────────────
    n = 0;
    for (const p of report.permissions) {
      if (n >= MAX) break;
      if (p.name.toLowerCase().includes(q)) {
        out.push({ id: `perm:${p.name}`, category: 'permission', primary: p.name, tab: 'permissions' });
        n++;
      }
    }

    // ── DEX classes ─────────────────────────────────────────────────────────
    n = 0;
    for (const dex of report.dex.decodedFiles) {
      for (const cls of dex.classes) {
        if (n >= MAX) break;
        if (cls.name.toLowerCase().includes(q)) {
          out.push({ id: `cls:${cls.name}`, category: 'dex-class', primary: cls.name, secondary: cls.accessFlagsLabel || undefined, tab: 'dex' });
          n++;
        }
      }
      if (n >= MAX) break;
    }

    // ── DEX strings ─────────────────────────────────────────────────────────
    n = 0;
    const seen = new Set<string>();
    for (const dex of report.dex.decodedFiles) {
      for (const s of dex.likelyStrings) {
        if (n >= MAX) break;
        if (!seen.has(s) && s.toLowerCase().includes(q)) {
          seen.add(s);
          out.push({ id: `str:${s}`, category: 'dex-string', primary: s, tab: 'dex' });
          n++;
        }
      }
      if (n >= MAX) break;
    }

    // ── Resources ───────────────────────────────────────────────────────────
    if (report.resources.status === 'decoded') {
      n = 0;
      const seenRes = new Set<number>();
      for (const pkg of report.resources.packages) {
        for (const entry of pkg.entries as ResourceEntry[]) {
          if (n >= MAX) break;
          if (!seenRes.has(entry.id) && (
            entry.keyName.toLowerCase().includes(q) ||
            entry.value.toLowerCase().includes(q) ||
            entry.typeName.toLowerCase().includes(q)
          )) {
            seenRes.add(entry.id);
            out.push({ id: `res:${entry.id}`, category: 'resource', primary: entry.value, secondary: `${entry.typeName}/${entry.keyName}`, tab: 'resources' });
            n++;
          }
        }
        if (n >= MAX) break;
      }
    }

    return out;
  }, [query, report]);

  const grouped = useMemo(() => {
    const map = new Map<ResultCategory, SearchResult[]>();
    for (const cat of CATEGORY_ORDER) map.set(cat, []);
    for (const r of results) map.get(r.category)!.push(r);
    return map;
  }, [results]);

  const q = query.trim();

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20 backdrop-blur-sm" onClick={(e) => { if (e.target === e.currentTarget && !window.getSelection()?.toString()) onClose(); }}>
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-600/80 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input */}
        <div className="flex items-center gap-3 border-b border-slate-700/80 px-4 py-3">
          <svg className="h-4 w-4 shrink-0 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Search files, strings, classes, permissions, resources…")}
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 outline-none"
          />
          {query && (
            <button onClick={() => setQuery('')} className="shrink-0 text-xs text-slate-500 hover:text-slate-300">{tr("Clear")}</button>
          )}
          <kbd className="shrink-0 rounded border border-slate-700 bg-slate-800 px-1.5 py-px text-[10px] text-slate-500">
            Esc
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[62vh] overflow-y-auto">
          {q.length < MIN_LEN ? (
            <div className="space-y-2 px-4 py-6 text-center">
              <p className="text-sm text-slate-500">{tr("Search across every layer of the APK simultaneously")}</p>
              <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                {CATEGORY_ORDER.map(c => <span key={c}>{CATEGORY_LABEL[c]}</span>)}
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">{tr("No results for") + " "}<span className="text-slate-300">"{q}"</span>
            </div>
          ) : (
            <div className="py-1">
              {CATEGORY_ORDER.map((cat) => {
                const items = grouped.get(cat) ?? [];
                if (items.length === 0) return null;
                return (
                  <div key={cat}>
                    <div className="sticky top-0 bg-slate-900/95 px-4 py-1.5 backdrop-blur-sm">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                        {CATEGORY_LABEL[cat]}{items.length >= MAX ? ' (8+)' : ` (${items.length})`}
                      </span>
                    </div>
                    {items.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => { onNavigate(r.tab, r.filePath); onClose(); }}
                        className="flex w-full items-start gap-3 px-4 py-2 text-left transition-colors hover:bg-slate-800/70"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-slate-100">{r.primary}</p>
                          {r.secondary && (
                            <p className="truncate font-mono text-[11px] text-slate-500">{r.secondary}</p>
                          )}
                        </div>
                        <span className="mt-0.5 shrink-0 rounded bg-slate-800 px-1.5 py-px text-[9px] uppercase tracking-wide text-slate-500">
                          {r.tab}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-800 px-4 py-2 text-[10px] text-slate-600">
          {results.length > 0
            ? `${results.length} result${results.length !== 1 ? 's' : ''} — click to navigate`
            : tr("Type at least 2 characters · Esc or click outside to close")}
        </div>
      </div>
    </div>,
    document.body,
  );
}
