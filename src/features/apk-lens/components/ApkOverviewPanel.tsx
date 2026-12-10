import { Card } from '../../../components/Card';
import type { ApkReport } from '../types/apkTypes';
import { formatBytes } from '../lib/formatBytes';

type Props = {
  report: ApkReport;
};

const notes = [
  ['AndroidManifest.xml', 'Declares core app metadata. File Lens decodes a focused set of safe manifest fields.'],
  ['classes.dex', 'Compiled Android bytecode for app code. APKs can contain multiple classes*.dex files.'],
  ['lib/', 'Native shared libraries grouped by CPU architecture, such as arm64-v8a or x86_64.'],
  ['assets/', 'Raw bundled files the app can read at runtime.'],
  ['res/', 'Android resources such as layouts, drawables, strings, and compiled resource data.'],
  ['META-INF/', 'Signing metadata and certificate-related files.'],
  ['Certificates', 'APK signing files help verify package integrity. Detailed parsing is pending.']
];

export function ApkOverviewPanel({ report }: Props) {
  const resourceFiles = report.entries.filter((entry) => entry.category === 'resource');
  const previewableResources = resourceFiles.filter((entry) => entry.preview?.kind === 'image' || entry.preview?.kind === 'text');
  const compiledResources = report.entries.some((entry) => entry.path.toLowerCase() === 'resources.arsc');

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1fr_1fr]">
      <Card>
        <h2 className="text-lg font-semibold text-slate-50">Archive Summary</h2>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Filename</dt>
            <dd className="font-medium text-slate-50">{report.fileName}</dd>
          </div>
          <div>
            <dt className="text-slate-400">APK size</dt>
            <dd className="font-medium text-slate-50">{formatBytes(report.fileSize)}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Files</dt>
            <dd className="font-medium text-slate-50">{report.fileCount}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Manifest</dt>
            <dd className="font-medium text-slate-50">{report.manifest.exists ? 'Detected' : 'Missing'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">DEX files</dt>
            <dd className="font-medium text-slate-50">{report.dex.files.length}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Native libraries</dt>
            <dd className="font-medium text-slate-50">{report.nativeLibraries.files.length}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Parser warnings</dt>
            <dd className="font-medium text-slate-50">{report.warnings.length}</dd>
          </div>
        </dl>
        {report.warnings.length > 0 ? (
          <div className="mt-4 rounded-md border border-amber-400/30 bg-amber-950/30 p-3 text-sm text-amber-100">
            {report.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        ) : null}
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-slate-50">APK Learning Notes</h2>
        <div className="mt-4 space-y-3 text-sm">
          {notes.map(([label, body]) => (
            <p key={label}>
              <span className="font-semibold text-cyan-200">{label}:</span>{' '}
              <span className="text-slate-300">{body}</span>
            </p>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-slate-50">Resources Summary</h2>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Resource files</dt>
            <dd className="font-medium text-slate-50">{resourceFiles.length}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Previewable</dt>
            <dd className="font-medium text-slate-50">{previewableResources.length}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Compiled table</dt>
            <dd className="font-medium text-slate-50">{compiledResources ? 'Detected' : 'Not found'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Resource size</dt>
            <dd className="font-medium text-slate-50">{formatBytes(report.sizeReport.resourceSize)}</dd>
          </div>
        </dl>
        <p className="mt-4 text-sm leading-6 text-slate-300">
          File Lens previews safe inline image and text resources. Compiled resource table decoding is intentionally separate.
        </p>
      </Card>
    </div>
  );
}
