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
