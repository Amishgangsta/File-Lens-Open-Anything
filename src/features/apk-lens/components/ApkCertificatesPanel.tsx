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
import { formatBytes } from '../lib/formatBytes';

type Props = {
  report: ApkReport;
};

export function ApkCertificatesPanel({ report }: Props) {
  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">{tr("Certificates and META-INF")}</h2>
      <p className="mt-2 text-sm text-slate-400">{report.certificates.note}</p>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {report.certificates.details.map((detail) => (
          <article key={detail.path} className="rounded-md border border-slate-700 bg-slate-950/45 p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="break-all font-mono text-xs font-semibold text-cyan-100">{detail.path}</h3>
              <span className="shrink-0 text-xs text-slate-400">{formatBytes(detail.size)}</span>
            </div>
            <dl className="mt-3 space-y-2 text-xs">
              <div>
                <dt className="text-slate-500">{tr("File type")}</dt>
                <dd className="text-slate-200">{detail.fileType}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{tr("Signer name")}</dt>
                <dd className="text-slate-200">{detail.signerName ?? 'Pending PKCS#7/X.509 parser'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{tr("Validity")}</dt>
                <dd className="text-slate-200">{detail.validFrom && detail.validTo ? `${detail.validFrom} to ${detail.validTo}` : tr("Pending PKCS#7/X.509 parser")}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{tr("Signature algorithm")}</dt>
                <dd className="text-slate-200">{detail.signatureAlgorithm ?? 'Pending PKCS#7/X.509 parser'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">SHA-1</dt>
                <dd className="break-all font-mono text-cyan-100">{detail.sha1 ?? 'Unavailable'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">SHA-256</dt>
                <dd className="break-all font-mono text-cyan-100">{detail.sha256 ?? 'Unavailable'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{tr("Certificate chain")}</dt>
                <dd className="text-slate-200">{detail.chainInfo}</dd>
              </div>
            </dl>
            {detail.warning ? <p className="mt-3 rounded border border-amber-400/30 bg-amber-950/20 p-2 text-xs text-amber-100">{detail.warning}</p> : null}
          </article>
        ))}
      </div>
      {report.certificates.details.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">{tr("No META-INF certificate files found.")}</p>
      ) : null}
    </Card>
  );
}
