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

export function ApkPermissionsPanel({ report }: Props) {
  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">{tr("Permissions")}</h2>
      {report.manifest.decodeStatus === 'decoded' ? (
        <>
          <p className="mt-3 text-sm text-slate-300">{report.permissions.length}{" " + tr("permissions decoded from AndroidManifest.xml.")}</p>
          {report.permissions.length > 0 ? (
            <ul className="mt-4 divide-y divide-slate-700 text-sm">
              {report.permissions.map((permission) => (
                <li key={permission.name} className="grid gap-1 py-2 sm:grid-cols-[1fr_auto]">
                  <span className="break-all font-mono text-xs text-cyan-100">{permission.name}</span>
                  <span className="text-slate-400">{tr("AndroidManifest.xml")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-400">{tr("No uses-permission entries were decoded.")}</p>
          )}
        </>
      ) : (
        <p className="mt-3 text-sm text-slate-300">{tr("Permission extraction unavailable until the manifest decodes successfully.")}</p>
      )}
    </Card>
  );
}
