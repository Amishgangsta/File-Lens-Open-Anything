import { Card } from '../../../components/Card';
import type { ApkReport } from '../types/apkTypes';
import { formatBytes } from '../lib/formatBytes';

type Props = {
  report: ApkReport;
};

export function ApkSizeReportPanel({ report }: Props) {
  const { sizeReport } = report;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <h2 className="text-lg font-semibold text-slate-50">Size Totals</h2>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-400">APK size</dt><dd className="font-medium text-slate-50">{formatBytes(sizeReport.totalSize)}</dd></div>
          <div><dt className="text-slate-400">DEX</dt><dd className="font-medium text-slate-50">{formatBytes(sizeReport.dexSize)}</dd></div>
          <div><dt className="text-slate-400">Native libs</dt><dd className="font-medium text-slate-50">{formatBytes(sizeReport.nativeLibrarySize)}</dd></div>
          <div><dt className="text-slate-400">Assets</dt><dd className="font-medium text-slate-50">{formatBytes(sizeReport.assetSize)}</dd></div>
          <div><dt className="text-slate-400">Resources</dt><dd className="font-medium text-slate-50">{formatBytes(sizeReport.resourceSize)}</dd></div>
          <div><dt className="text-slate-400">META-INF</dt><dd className="font-medium text-slate-50">{formatBytes(sizeReport.certificateSize)}</dd></div>
        </dl>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-slate-50">Size by Top-Level Folder</h2>
        <ul className="mt-4 divide-y divide-slate-700 text-sm">
          {sizeReport.sizeByTopLevelFolder.map((group) => (
            <li key={group.folder} className="flex justify-between gap-4 py-2">
              <span className="text-slate-100">{group.folder}</span>
              <span className="text-slate-400">{group.fileCount} files - {formatBytes(group.totalSize)}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="lg:col-span-2">
        <h2 className="text-lg font-semibold text-slate-50">Largest 20 Files</h2>
        <ul className="mt-4 divide-y divide-slate-700 text-sm">
          {sizeReport.largestFiles.map((entry) => (
            <li key={entry.path} className="grid gap-2 py-2 sm:grid-cols-[1fr_auto_auto]">
              <span className="break-all font-mono text-xs text-cyan-100">{entry.path}</span>
              <span className="text-slate-400">{entry.category}</span>
              <span className="text-slate-400">{formatBytes(entry.size)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
