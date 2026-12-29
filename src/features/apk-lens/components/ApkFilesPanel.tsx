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
import { useEffect, useState } from 'react';
import type { ApkFileEntry, ApkReport } from '../types/apkTypes';
import { ApkDetailPanel } from './ApkDetailPanel';
import { ApkFileTree } from './ApkFileTree';

type Props = {
  report: ApkReport;
  jumpToPath?: string | null;
};

export function ApkFilesPanel({ report, jumpToPath }: Props) {
  const [selectedEntry, setSelectedEntry] = useState<ApkFileEntry | null>(report.entries[0] ?? null);

  useEffect(() => {
    if (!jumpToPath) return;
    const match = report.entries.find(e => e.path === jumpToPath);
    if (match) setSelectedEntry(match);
  }, [jumpToPath, report.entries]);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
      <ApkFileTree
        entries={report.entries}
        selectedPath={selectedEntry?.path ?? null}
        onSelect={setSelectedEntry}
      />
      <ApkDetailPanel entry={selectedEntry} />
    </div>
  );
}
