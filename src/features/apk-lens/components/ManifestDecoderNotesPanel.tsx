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

const notes = [
  ['Binary XML chunks', 'Android stores the manifest as structured binary chunks. File Lens reads the chunk headers first and refuses offsets that point outside the file.'],
  ['String pools', 'Most names and values live in a shared string table. The decoder supports UTF-8 and UTF-16 pools, then uses indexes to recover tag and attribute text.'],
  ['Start tags', 'The useful manifest facts are on start tags such as manifest, uses-sdk, and uses-permission. File Lens walks those tags only.'],
  ['Typed values', 'Some attributes are numbers or references instead of strings. File Lens shows direct integers and safe placeholders for unresolved references.'],
  ['resources.arsc', 'Resource references (e.g. @0x7f010001) point into a compiled resource table. File Lens decodes resources.arsc — it reads the global string pool, type string pools, key string pools, and entry values. The Resources tab shows all decoded entries grouped by type.']
];

export function ManifestDecoderNotesPanel({ report }: Props) {
  const warnings = [...report.manifest.decodeWarnings, ...(report.manifest.error ? [report.manifest.error] : [])];

  return (
    <Card className="border-cyan-400/20 bg-cyan-950/20">
      <h2 className="text-lg font-semibold text-slate-50">{tr("Manifest Decoder Notes")}</h2>
      <p className="mt-2 text-sm text-slate-300">{tr("A beginner-friendly map of how File Lens turns inert AndroidManifest.xml bytes into readable metadata.")}</p>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {notes.map(([title, body]) => (
          <div key={title} className="rounded-md border border-slate-700/80 bg-slate-950/50 p-3">
            <h3 className="text-sm font-semibold text-cyan-200">{title}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-300">{body}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-md border border-slate-700 bg-slate-950/60 p-3">
        <h3 className="text-sm font-semibold text-slate-100">{tr("Current decoder limits")}</h3>
        <p className="mt-1 text-sm leading-6 text-slate-300">{tr("File Lens extracts package/version/SDK fields and uses-permission names. It does not decode app components, icons, labels, DEX code, signatures, certificates, malware indicators, or resource table references.")}</p>
      </div>
      <div className="mt-4 rounded-md border border-amber-400/30 bg-amber-950/20 p-3">
        <h3 className="text-sm font-semibold text-amber-200">{tr("Active warnings from this APK")}</h3>
        {warnings.length > 0 ? (
          <ul className="mt-2 space-y-1 text-sm text-amber-100">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-slate-300">{tr("No manifest decode warnings for the currently loaded APK.")}</p>
        )}
      </div>
    </Card>
  );
}
