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
import { Card } from '../../../components/Card';
import type { ApkReport } from '../types/apkTypes';

type Props = {
  report: ApkReport;
};

export function ApkManifestPanel({ report }: Props) {
  const manifest = report.manifest;

  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">{tr("Manifest")}</h2>
      <p className="mt-3 text-sm text-slate-300">
        {manifest.exists
          ? tr("AndroidManifest.xml exists in this APK.")
          : tr("AndroidManifest.xml was not found in this APK.")}
      </p>
      <p className="mt-3 rounded-md border border-amber-400/30 bg-amber-950/30 p-3 text-sm text-amber-100">{manifest.note}</p>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-400">{tr("Decode status")}</dt>
          <dd className="font-medium text-slate-50">{manifest.decodeStatus ?? manifest.status}</dd>
        </div>
        <div>
          <dt className="text-slate-400">{tr("Package")}</dt>
          <dd className="break-all font-medium text-slate-50">{manifest.packageName ?? 'Not decoded'}</dd>
        </div>
        <div>
          <dt className="text-slate-400">{tr("Version code")}</dt>
          <dd className="font-medium text-slate-50">{manifest.versionCode ?? 'Not decoded'}</dd>
        </div>
        <div>
          <dt className="text-slate-400">{tr("Version name")}</dt>
          <dd className="font-medium text-slate-50">{manifest.versionName ?? 'Not decoded'}</dd>
        </div>
        <div>
          <dt className="text-slate-400">{tr("Min SDK")}</dt>
          <dd className="font-medium text-slate-50">{manifest.minSdkVersion ?? 'Not decoded'}</dd>
        </div>
        <div>
          <dt className="text-slate-400">{tr("Target SDK")}</dt>
          <dd className="font-medium text-slate-50">{manifest.targetSdkVersion ?? 'Not decoded'}</dd>
        </div>
      </dl>
      {manifest.error ? (
        <p className="mt-4 rounded-md border border-red-400/30 bg-red-950/30 p-3 text-sm text-red-100">{manifest.error}</p>
      ) : null}
      {manifest.decodeWarnings.length > 0 ? (
        <div className="mt-4 rounded-md border border-amber-400/30 bg-amber-950/30 p-3 text-sm text-amber-100">
          {manifest.decodeWarnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      ) : null}
      {manifest.decodedXmlText ? (
        <pre className="mt-4 max-h-80 overflow-auto rounded-md bg-slate-950 p-3 text-xs text-slate-100">
          {manifest.decodedXmlText}
        </pre>
      ) : null}
    </Card>
  );
}
