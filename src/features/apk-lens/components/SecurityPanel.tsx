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
import { useState } from 'react';
import { Card } from '../../../components/Card';
import type { ApkReport, SecurityFinding, SecurityFindingSeverity } from '../types/apkTypes';

type Props = { report: ApkReport };

/** Merge stringRefs across all decoded DEX files into a single Record. */
function buildCombinedStringRefs(report: ApkReport): Record<string, string[]> {
  const combined: Record<string, string[]> = {};
  for (const dex of report.dex.decodedFiles) {
    for (const [str, classes] of Object.entries(dex.stringRefs)) {
      const existing = combined[str];
      if (!existing) {
        combined[str] = [...classes];
      } else {
        for (const cls of classes) {
          if (!existing.includes(cls) && existing.length < 20) existing.push(cls);
        }
      }
    }
  }
  return combined;
}

const SEVERITY_ORDER: Record<SecurityFindingSeverity, number> = { high: 0, medium: 1, low: 2, info: 3 };

const SEVERITY_STYLE: Record<SecurityFindingSeverity, string> = {
  high:   'bg-red-900/60 text-red-300 border-red-700/50',
  medium: 'bg-amber-900/50 text-amber-300 border-amber-700/50',
  low:    'bg-blue-900/40 text-blue-300 border-blue-700/40',
  info:   'bg-slate-800/60 text-slate-300 border-slate-600/40',
};

const SEVERITY_BADGE: Record<SecurityFindingSeverity, string> = {
  high:   'bg-red-800 text-red-200',
  medium: 'bg-amber-800 text-amber-200',
  low:    'bg-blue-800 text-blue-200',
  info:   'bg-slate-700 text-slate-300',
};

function scoreColor(score: number): string {
  if (score >= 60) return 'text-red-400';
  if (score >= 30) return 'text-amber-400';
  return 'text-emerald-400';
}

function scoreBg(score: number): string {
  if (score >= 60) return 'border-red-700/50 bg-red-950/30';
  if (score >= 30) return 'border-amber-700/50 bg-amber-950/20';
  return 'border-emerald-700/40 bg-emerald-950/20';
}

function FindingRow({ f, stringRefs }: { f: SecurityFinding; stringRefs: Record<string, string[]> }) {
  const [open, setOpen] = useState(false);
  const [refsOpen, setRefsOpen] = useState(false);

  // Collect all classes that reference any of the finding's location strings.
  // Locations for string-pattern findings are the matched literal values.
  const referencingClasses: string[] = [];
  for (const loc of f.locations) {
    const classes = stringRefs[loc];
    if (classes) {
      for (const cls of classes) {
        if (!referencingClasses.includes(cls)) referencingClasses.push(cls);
      }
    }
  }

  return (
    <div className={`rounded border p-3 ${SEVERITY_STYLE[f.severity]}`}>
      <button className="flex w-full items-start gap-2 text-left" onClick={() => setOpen((o) => !o)}>
        <span className={`mt-0.5 shrink-0 rounded px-1.5 py-px text-[10px] font-bold uppercase ${SEVERITY_BADGE[f.severity]}`}>
          {f.severity}
        </span>
        <span className="flex-1 text-xs font-medium">{f.title}</span>
        <span className="shrink-0 text-[10px] text-slate-500">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 pl-1">
          <p className="text-xs leading-relaxed opacity-80">{f.detail}</p>
          {f.locations.length > 0 && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{tr("Locations")}</p>
              <ul className="mt-0.5 space-y-0.5">
                {f.locations.map((loc, i) => (
                  <li key={i} className="break-all font-mono text-[11px] opacity-70">{loc}</li>
                ))}
              </ul>
            </div>
          )}
          {referencingClasses.length > 0 && (
            <div>
              <button
                className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-cyan-500 hover:text-cyan-400"
                onClick={() => setRefsOpen((o) => !o)}
              >
                <span>{refsOpen ? '▾' : '▸'}</span>
                <span>{tr("Referenced in") + " "}{referencingClasses.length} {referencingClasses.length === 1 ? tr("class") : tr("classes")}</span>
              </button>
              {refsOpen && (
                <ul className="mt-0.5 space-y-0.5">
                  {referencingClasses.map((cls, i) => (
                    <li key={i} className="break-all font-mono text-[11px] text-cyan-300 opacity-80">
                      • {cls}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SecurityPanel({ report }: Props) {
  const { security } = report;
  const sorted = [...security.findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
  );

  const combinedStringRefs = buildCombinedStringRefs(report);

  const highCount = sorted.filter((f) => f.severity === 'high').length;
  const medCount = sorted.filter((f) => f.severity === 'medium').length;
  const lowCount = sorted.filter((f) => f.severity === 'low').length;
  const infoCount = sorted.filter((f) => f.severity === 'info').length;

  const { permissionsByTier: pt } = security;
  // A score under 30 from a part of the app is no clearance for the whole of it.
  const unknown = security.incomplete && security.riskScore < 30;

  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">{tr("Security Analysis")}</h2>
      <p className="mt-1 text-sm text-slate-400">{tr("Static analysis of DEX bytecode, string literals, permissions, and exported components.")}</p>

      {/* Risk score */}
      <div className={`mt-4 flex items-center gap-4 rounded border p-4 ${unknown ? 'border-amber-700/50 bg-amber-950/20' : scoreBg(security.riskScore)}`}>
        <div className="text-center">
          <p className={`text-4xl font-bold tabular-nums ${unknown ? 'text-amber-400' : scoreColor(security.riskScore)}`}>
            {security.riskScore}
          </p>
          <p className="text-xs text-slate-500">/ 100</p>
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-200">{tr("Risk Score")}</p>
          <p className="text-xs text-slate-400">
            {unknown ? tr("Not everything was read, so a low score says nothing.")
              : security.riskScore >= 60 ? tr("High risk — significant suspicious patterns detected.")
              : security.riskScore >= 30 ? tr("Moderate risk — some areas warrant review.")
              : tr("Low risk — no major red flags found.")}
          </p>
          <div className="mt-1 flex flex-wrap gap-2 text-xs">
            {highCount > 0 && <span className="text-red-400">{highCount}{" " + tr("high")}</span>}
            {medCount > 0 && <span className="text-amber-400">{medCount}{" " + tr("medium")}</span>}
            {lowCount > 0 && <span className="text-blue-400">{lowCount}{" " + tr("low")}</span>}
            {infoCount > 0 && <span className="text-slate-400">{infoCount}{" " + tr("info")}</span>}
            {sorted.length === 0 && <span className="text-slate-500">{tr("No findings")}</span>}
          </div>
        </div>
      </div>

      {/* Obfuscation */}
      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{tr("Obfuscation")}</p>
        <div className="mt-1.5 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full transition-all ${
                security.obfuscationVerdict === 'heavy' ? 'bg-red-500'
                : security.obfuscationVerdict === 'partial' ? 'bg-amber-500'
                : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.round(security.obfuscationRatio * 100)}%` }}
            />
          </div>
          <span className="w-16 text-right text-xs text-slate-300">
            {Math.round(security.obfuscationRatio * 100)}%
          </span>
          <span className={`rounded px-1.5 py-px text-[10px] font-bold uppercase ${
            security.obfuscationVerdict === 'heavy' ? 'bg-red-900 text-red-300'
            : security.obfuscationVerdict === 'partial' ? 'bg-amber-900 text-amber-300'
            : 'bg-emerald-900 text-emerald-300'
          }`}>
            {security.obfuscationVerdict}
          </span>
        </div>
      </div>

      {/* Permissions by tier */}
      {(pt.dangerous.length > 0 || pt.signature.length > 0 || pt.normal.length > 0 || pt.unknown.length > 0) && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{tr("Permissions by Tier")}</p>
          <div className="mt-2 space-y-2">
            {pt.dangerous.length > 0 && (
              <div>
                <p className="text-[10px] font-bold uppercase text-red-400">{tr("Dangerous (")}{pt.dangerous.length})</p>
                <ul className="mt-0.5 flex flex-wrap gap-1">
                  {pt.dangerous.map((p) => (
                    <li key={p} className="rounded bg-red-950/50 px-1.5 py-px font-mono text-[10px] text-red-300">{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {pt.signature.length > 0 && (
              <div>
                <p className="text-[10px] font-bold uppercase text-sky-400">{tr("Signature (")}{pt.signature.length})</p>
                <ul className="mt-0.5 flex flex-wrap gap-1">
                  {pt.signature.map((p) => (
                    <li key={p} className="rounded bg-sky-950/50 px-1.5 py-px font-mono text-[10px] text-sky-300">{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {pt.normal.length > 0 && (
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">{tr("Normal (")}{pt.normal.length})</p>
                <ul className="mt-0.5 flex flex-wrap gap-1">
                  {pt.normal.map((p) => (
                    <li key={p} className="rounded bg-slate-800/60 px-1.5 py-px font-mono text-[10px] text-slate-400">{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {pt.unknown.length > 0 && (
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-500">{tr("Custom / Unknown (")}{pt.unknown.length})</p>
                <ul className="mt-0.5 flex flex-wrap gap-1">
                  {pt.unknown.map((p) => (
                    <li key={p} className="rounded bg-slate-800/40 px-1.5 py-px font-mono text-[10px] text-slate-500">{p}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Findings */}
      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{tr("Findings (")}{sorted.length})
        </p>
        {sorted.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">{tr("No findings — clean scan.")}</p>
        ) : (
          <div className="mt-2 space-y-2">
            {sorted.map((f) => <FindingRow key={f.id} f={f} stringRefs={combinedStringRefs} />)}
          </div>
        )}
      </div>

      {/* Go Deeper */}
      <div className="mt-6 rounded border border-slate-700/60 bg-slate-800/20 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-cyan-500">{tr("Go Deeper")}</p>
        <p className="mt-1 text-xs text-slate-500">{tr("Static DEX analysis has limits. These tools reveal what this scan cannot.")}</p>
        <ul className="mt-3 space-y-2.5">
          {[
            {
              tab: 'DEX tab',
              desc: 'Browse decoded classes, method signatures, and smali bytecode. Search for specific class names from the findings above to see exactly where suspicious calls originate.',
            },
            {
              tab: 'Native Libs tab',
              desc: '.so files are compiled machine code — invisible to DEX analysis. They can contain embedded server URLs, encryption keys, obfuscated C++ logic, and secondary payloads. Note the ABI list and library names.',
            },
            {
              tab: 'Files tab → assets/',
              desc: 'Images, videos, HTML pages, config JSON, and bundled databases live here. Select any file to preview it inline. Video files often reveal the actual app UI without needing to install it.',
            },
            {
              tab: 'Resources tab',
              desc: 'Decoded strings from resources.arsc — includes server hostnames, feature flag values, A/B test variants, and configuration baked into the build at compile time.',
            },
            {
              tab: 'Settings → JADX',
              desc: 'Full Java decompilation of DEX bytecode. Copy a suspicious class name from the Locations list above, paste it into JADX, and read the actual source. This is the most powerful analysis step available.',
            },
            {
              tab: 'Manifest tab',
              desc: 'Full decoded AndroidManifest.xml. Check intent-filter actions on exported receivers — these reveal what broadcasts trigger them and from where.',
            },
          ].map(({ tab, desc }) => (
            <li key={tab} className="flex gap-2 text-xs">
              <span className="mt-px shrink-0 font-semibold text-cyan-400">{tab}</span>
              <span className="text-slate-400">{desc}</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
