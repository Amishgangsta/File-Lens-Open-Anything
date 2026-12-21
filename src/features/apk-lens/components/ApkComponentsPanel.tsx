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
import type { ApkComponent, ApkReport } from '../types/apkTypes';

type Props = {
  report: ApkReport;
};

const KIND_LABEL: Record<ApkComponent['kind'], string> = {
  activity: 'Activity',
  service: 'Service',
  receiver: 'Receiver',
  provider: 'Provider'
};

const KIND_ORDER: ApkComponent['kind'][] = ['activity', 'service', 'receiver', 'provider'];

function ExportedBadge({ exported }: { exported: boolean | undefined }) {
  if (exported === true) {
    return (
      <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-red-900/60 text-red-300 border border-red-700/50">{tr("exported")}</span>
    );
  }
  if (exported === false) {
    return (
      <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-slate-800 text-slate-400 border border-slate-700">{tr("not exported")}</span>
    );
  }
  return (
    <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-amber-900/40 text-amber-400 border border-amber-700/40">{tr("exported?")}</span>
  );
}

export function ApkComponentsPanel({ report }: Props) {
  const manifest = report.manifest;

  if (manifest.decodeStatus !== 'decoded') {
    return (
      <Card>
        <h2 className="text-lg font-semibold text-slate-50">{tr("App Components")}</h2>
        <p className="mt-3 text-sm text-slate-300">{tr("Component extraction requires a successfully decoded AndroidManifest.xml.")}</p>
      </Card>
    );
  }

  const components = manifest.components;
  const application = manifest.application;
  const exportedCount = components.filter((c) => c.exported === true).length;
  const unknownExportedCount = components.filter((c) => c.exported === undefined).length;

  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">{tr("App Components")}</h2>

      {application ? (
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          {application.label != null ? (
            <div>
              <dt className="text-slate-400">{tr("Label")}</dt>
              <dd className="break-all font-mono text-xs text-cyan-100">{application.label}</dd>
            </div>
          ) : null}
          {application.debuggable != null ? (
            <div>
              <dt className="text-slate-400">{tr("Debuggable")}</dt>
              <dd className={`font-medium ${application.debuggable ? 'text-red-300' : 'text-slate-50'}`}>
                {String(application.debuggable)}
              </dd>
            </div>
          ) : null}
          {application.allowBackup != null ? (
            <div>
              <dt className="text-slate-400">{tr("Allow backup")}</dt>
              <dd className={`font-medium ${application.allowBackup ? 'text-amber-300' : 'text-slate-50'}`}>
                {String(application.allowBackup)}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <p className="mt-4 text-sm text-slate-300">
        {components.length}{" " + tr("component")}{components.length !== 1 ? 's' : ''}{" " + tr("decoded.")}{exportedCount > 0 ? (
          <span className="ml-1 text-red-300">{exportedCount}{" " + tr("exported (accessible to other apps).")}</span>
        ) : null}
        {unknownExportedCount > 0 ? (
          <span className="ml-1 text-amber-400">
            {' '}{unknownExportedCount}{" " + tr("with no explicit") + " "}<code className="text-xs">android:exported</code>{" " + tr("declared.")}</span>
        ) : null}
      </p>

      {components.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">{tr("No activities, services, receivers, or providers were found.")}</p>
      ) : (
        KIND_ORDER.map((kind) => {
          const group = components.filter((c) => c.kind === kind);
          if (group.length === 0) return null;
          return (
            <div key={kind} className="mt-5">
              <h3 className="text-sm font-semibold text-slate-300">
                {KIND_LABEL[kind]}s ({group.length})
              </h3>
              <ul className="mt-2 divide-y divide-slate-700">
                {group.map((component) => (
                  <li key={`${component.kind}:${component.name}`} className="py-2">
                    <div className="flex flex-wrap items-start gap-2">
                      <span className="min-w-0 flex-1 break-all font-mono text-xs text-cyan-100">
                        {component.name}
                      </span>
                      <ExportedBadge exported={component.exported} />
                    </div>
                    {component.permission ? (
                      <p className="mt-1 text-xs text-slate-400">{tr("Requires:")}{' '}
                        <span className="font-mono text-slate-300">{component.permission}</span>
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}

      {exportedCount > 0 || unknownExportedCount > 0 ? (
        <p className="mt-4 rounded-md border border-amber-400/30 bg-amber-950/30 p-3 text-xs text-amber-200">{tr("Exported components are entry points accessible to other apps on the device. Components without an explicit") + " "}<code>android:exported</code>{" " + tr("value may be implicitly exported if they declare an") + " "}<code>intent-filter</code>{" " + tr("(behavior changed in Android 12 / API 31).")}</p>
      ) : null}
    </Card>
  );
}
