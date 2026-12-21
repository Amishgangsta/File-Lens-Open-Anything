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
import { useMemo, useState } from 'react';
import { Card } from '../../../components/Card';
import type { ApkReport } from '../types/apkTypes';
import { buildRebuildBrief, rebuildBriefToMarkdown, type BriefSection } from '../lib/buildRebuildBrief';
import { BuildAppSection } from './BuildAppSection';

function download(fileName: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const INITIAL_ITEMS = 12;

function SectionCard({ section }: { section: BriefSection }) {
  const [expanded, setExpanded] = useState(false);
  const items = expanded ? section.items : section.items.slice(0, INITIAL_ITEMS);
  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-100">{section.title}</h3>
        <span className="text-[11px] text-slate-500">
          {section.truncated ? `${section.items.length} of ${section.totalCount}` : section.items.length}{" " + tr("item")}{section.items.length === 1 ? '' : 's'}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-400">{section.summary}</p>
      {section.items.length === 0 ? (
        <p className="mt-3 text-xs italic text-slate-500">{tr("Nothing found.")}</p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {items.map((item, i) => (
            <li key={i} className="text-xs">
              <div className="flex flex-wrap items-baseline gap-x-2">
                {section.id === 'colours' && (
                  <span className="inline-block h-3 w-3 shrink-0 rounded-sm border border-slate-600" style={{ backgroundColor: item.label }} />
                )}
                <span className="break-all text-slate-100">{item.label}</span>
                {item.detail && <span className="break-all text-slate-400">— {item.detail}</span>}
              </div>
              <div className="break-all font-mono text-[10px] text-slate-600">{item.source}</div>
            </li>
          ))}
        </ul>
      )}
      {section.items.length > INITIAL_ITEMS && (
        <button
          className="mt-3 rounded bg-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-600"
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? tr("Show fewer") : `Show all ${section.items.length}`}
        </button>
      )}
    </Card>
  );
}

export function BuildBriefPanel({ report }: { report: ApkReport }) {
  const brief = useMemo(() => buildRebuildBrief(report), [report]);
  const briefMarkdown = useMemo(() => rebuildBriefToMarkdown(brief), [brief]);
  const base = report.fileName.replace(/\.apk$/i, '').replace(/[^a-z0-9._-]+/gi, '-');

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-cyan-400">{tr("Build brief")}</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-100">{brief.appName}</h2>
            <p className="text-xs text-slate-400">
              {brief.packageName}{" " + tr("· version") + " "}{brief.version}{" " + tr("· Android SDK") + " "}{brief.sdk}
            </p>
            <p className="mt-2 max-w-3xl text-xs text-slate-400">{tr("Everything File Lens found that a builder needs to make a copy of this app. Each item shows where it came from in the APK.")}</p>
          </div>
          <div className="flex gap-2">
            <button
              className="rounded border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800"
              onClick={() => download(`${base}-build-brief.md`, briefMarkdown, 'text/markdown')}
            >{tr("Export Markdown")}</button>
            <button
              className="rounded border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800"
              onClick={() => download(`${base}-build-brief.json`, JSON.stringify(brief, null, 2), 'application/json')}
            >{tr("Export JSON")}</button>
          </div>
        </div>
        <div className="mt-3 rounded border border-amber-700/40 bg-amber-950/20 p-3">
          <p className="text-xs font-semibold text-amber-300">{tr("Rules for the builder")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-amber-100/80">
            {brief.rules.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      </Card>

      <BuildAppSection briefMarkdown={briefMarkdown} originalName={brief.appName} />

      <div className="grid gap-4 lg:grid-cols-2">
        {brief.sections.map((s) => <SectionCard key={s.id} section={s} />)}
      </div>

      <Card className="p-4">
        <h3 className="text-sm font-semibold text-slate-100">{tr("What this inspection cannot see")}</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-400">
          {brief.unknowns.map((u, i) => <li key={i}>{u}</li>)}
        </ul>
      </Card>
    </div>
  );
}
