import { Card } from '../../../components/Card';
import type { ApkReport } from '../types/apkTypes';

type Props = {
  report: ApkReport;
};

export function ApkPermissionsPanel({ report }: Props) {
  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">Permissions</h2>
      {report.manifest.decodeStatus === 'decoded' ? (
        <>
          <p className="mt-3 text-sm text-slate-300">{report.permissions.length} permissions decoded from AndroidManifest.xml.</p>
          {report.permissions.length > 0 ? (
            <ul className="mt-4 divide-y divide-slate-700 text-sm">
              {report.permissions.map((permission) => (
                <li key={permission.name} className="grid gap-1 py-2 sm:grid-cols-[1fr_auto]">
                  <span className="break-all font-mono text-xs text-cyan-100">{permission.name}</span>
                  <span className="text-slate-400">AndroidManifest.xml</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-400">No uses-permission entries were decoded.</p>
          )}
        </>
      ) : (
        <p className="mt-3 text-sm text-slate-300">Permission extraction unavailable until the manifest decodes successfully.</p>
      )}
    </Card>
  );
}
