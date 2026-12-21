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
import { useState } from 'react';
import { Card } from '../../../components/Card';
import type { ApkReport, ResourceEntry, ResourceValueKind } from '../types/apkTypes';

type Props = {
  report: ApkReport;
};

const KIND_COLOR: Record<ResourceValueKind, string> = {
  string: 'text-emerald-300',
  boolean: 'text-purple-300',
  integer: 'text-blue-300',
  color: 'text-pink-300',
  reference: 'text-amber-300',
  float: 'text-cyan-300',
  dimension: 'text-cyan-300',
  other: 'text-slate-400'
};

function ColorSwatch({ value }: { value: string }) {
  const hex = value.startsWith('#') ? value : null;
  if (!hex) return null;
  return (
    <span
      className="inline-block h-3 w-3 rounded-sm border border-slate-600 align-middle mr-1"
      style={{ backgroundColor: hex }}
    />
  );
}

function EntryRow({ entry }: { entry: ResourceEntry }) {
  return (
    <li className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-0.5 py-1.5 text-xs border-b border-slate-800 last:border-0">
      <span className="font-mono text-slate-300 break-all">{entry.keyName}</span>
      <span className={`font-mono text-right ${KIND_COLOR[entry.kind]} shrink-0`}>
        {entry.kind === 'color' && <ColorSwatch value={entry.value} />}
        {entry.value}
      </span>
    </li>
  );
}

type TypeGroupProps = {
  typeName: string;
  entries: ResourceEntry[];
  filter: string;
};

function TypeGroup({ typeName, entries, filter }: TypeGroupProps) {
  const [open, setOpen] = useState(typeName === 'string');
  const filtered = filter
    ? entries.filter(
        (e) =>
          e.keyName.toLowerCase().includes(filter) ||
          e.value.toLowerCase().includes(filter)
      )
    : entries;

  if (filter && filtered.length === 0) return null;

  return (
    <div className="border border-slate-700 rounded-md overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-3 py-2 bg-slate-800/60 hover:bg-slate-800 text-sm text-left"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="font-semibold text-slate-200">{typeName}</span>
        <span className="text-slate-400 text-xs">
          {filter ? `${filtered.length} of ` : ''}{entries.length}{" " + tr("entr")}{entries.length !== 1 ? tr("ies") : 'y'}
          <span className="ml-2">{open ? '▲' : '▼'}</span>
        </span>
      </button>
      {open && (
        <ul className="px-3 divide-y divide-slate-800 max-h-72 overflow-y-auto">
          {filtered.map((entry) => (
            <EntryRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function ApkResourcesPanel({ report }: Props) {
  const [filter, setFilter] = useState('');
  const res = report.resources;

  if (res.status !== 'decoded') {
    return (
      <Card>
        <h2 className="text-lg font-semibold text-slate-50">{tr("Resources")}</h2>
        <p className="mt-3 text-sm text-slate-300">
          {res.status === 'unsupported'
            ? tr("resources.arsc format is not supported by this decoder.")
            : tr("resources.arsc could not be decoded.")}
        </p>
        {res.error ? (
          <p className="mt-3 rounded-md border border-amber-400/30 bg-amber-950/30 p-3 text-sm text-amber-100">
            {res.error}
          </p>
        ) : null}
      </Card>
    );
  }

  const lowerFilter = filter.toLowerCase().trim();
  const totalEntries = res.packages.reduce((sum, p) => sum + p.entryCount, 0);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-50">{tr("Resources")}</h2>
        <span className="text-sm text-slate-400">
          {totalEntries.toLocaleString()}{" " + tr("entries across") + " "}{res.packageCount}{" " + tr("package")}{res.packageCount !== 1 ? 's' : ''}
        </span>
      </div>

      <input
        type="text"
        placeholder={tr("Filter by key or value…")}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="mt-4 w-full rounded-md border border-slate-600 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
      />

      {res.packages.map((pkg) => {
        const typeNames = Array.from(new Set(pkg.entries.map((e) => e.typeName))).sort();
        return (
          <div key={pkg.packageId} className="mt-5">
            <p className="mb-3 text-xs text-slate-400">
              <span className="font-mono text-cyan-300">
                0x{pkg.packageId.toString(16).padStart(2, '0')}
              </span>
              {' '}{pkg.packageName || '(unnamed)'}
              {' '}— {pkg.typeCount}{" " + tr("types,") + " "}{pkg.keyCount}{" " + tr("keys")}</p>
            <div className="space-y-2">
              {typeNames.map((typeName) => {
                const group = pkg.entries.filter((e) => e.typeName === typeName);
                return (
                  <TypeGroup
                    key={typeName}
                    typeName={typeName}
                    entries={group}
                    filter={lowerFilter}
                  />
                );
              })}
            </div>
          </div>
        );
      })}

      {res.warnings.length > 0 ? (
        <div className="mt-4 rounded-md border border-amber-400/30 bg-amber-950/30 p-3 text-sm text-amber-100">
          {res.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
