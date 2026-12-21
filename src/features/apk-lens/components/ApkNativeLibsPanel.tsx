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
import type { ApkReport, ElfFileSummary } from '../types/apkTypes';
import { formatBytes } from '../lib/formatBytes';

type Props = { report: ApkReport };

function ElfDetail({ elf }: { elf: ElfFileSummary }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded border border-slate-700/60 bg-slate-800/30 p-3">
      <button className="flex w-full items-start justify-between gap-2 text-left" onClick={() => setOpen(o => !o)}>
        <div className="min-w-0 flex-1">
          <p className="break-all font-mono text-xs text-cyan-100">{elf.path}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {elf.status === 'decoded' ? (
              <>
                <span className="rounded bg-slate-700 px-1.5 py-px text-[10px] text-slate-300">{elf.arch}</span>
                <span className="rounded bg-slate-700 px-1.5 py-px text-[10px] text-slate-300">{elf.bits}{tr("-bit")}</span>
                {elf.dangerousImports.length > 0 && (
                  <span className="rounded bg-red-900/70 px-1.5 py-px text-[10px] font-bold text-red-300">
                    {elf.dangerousImports.length}{" " + tr("dangerous import")}{elf.dangerousImports.length > 1 ? 's' : ''}
                  </span>
                )}
                <span className="rounded bg-slate-700/60 px-1.5 py-px text-[10px] text-slate-400">
                  {elf.importedSymbols.length}{" " + tr("imports ·") + " "}{elf.exportedSymbols.length}{" " + tr("exports")}</span>
              </>
            ) : (
              <span className="text-[10px] text-slate-500">{elf.arch}</span>
            )}
          </div>
        </div>
        <span className="mt-1 shrink-0 text-[10px] text-slate-500">{open ? '▾' : '▸'}</span>
      </button>
      {open && elf.status === 'decoded' && (
        <div className="mt-3 space-y-3">
          {elf.dangerousImports.length > 0 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-red-400">{tr("Dangerous Imports")}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {elf.dangerousImports.map(s => (
                  <span key={s} className="rounded bg-red-950/60 px-1.5 py-px font-mono text-[10px] text-red-300">{s}</span>
                ))}
              </div>
            </div>
          )}
          {elf.exportedSymbols.length > 0 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{tr("Exported Symbols (")}{elf.exportedSymbols.length})</p>
              <div className="mt-1 flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {elf.exportedSymbols.map(s => (
                  <span key={s} className="rounded bg-slate-800 px-1.5 py-px font-mono text-[10px] text-slate-300">{s}</span>
                ))}
              </div>
            </div>
          )}
          {elf.rodataStrings.length > 0 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{tr("Strings from .rodata (")}{elf.rodataStrings.length})</p>
              <div className="mt-1 max-h-32 overflow-y-auto rounded bg-slate-950 p-2">
                {elf.rodataStrings.slice(0, 100).map((s, i) => (
                  <p key={i} className="font-mono text-[10px] text-slate-400 leading-relaxed break-all">{s}</p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ApkNativeLibsPanel({ report }: Props) {
  const { nativeLibraries } = report;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-50">{tr("Native Libraries")}</h2>
      <p className="mt-1 text-sm text-slate-400">{tr("Compiled .so files for specific CPU architectures. Symbols and strings are extracted from ELF section headers.")}</p>
      {nativeLibraries.architectures.length > 0 && (
        <p className="mt-2 text-sm text-slate-300">{tr("ABIs:") + " "}{nativeLibraries.architectures.join(', ')}
        </p>
      )}
      {nativeLibraries.files.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">{tr("No native libraries found.")}</p>
      ) : (
        <div className="mt-4 space-y-3">
          {nativeLibraries.elfFiles.length > 0
            ? nativeLibraries.elfFiles.map(elf => <ElfDetail key={elf.path} elf={elf} />)
            : nativeLibraries.files.map(entry => (
                <div key={entry.path} className="flex justify-between gap-4 py-2 text-sm border-b border-slate-700">
                  <span className="break-all font-mono text-xs text-cyan-100">{entry.path}</span>
                  <span className="shrink-0 text-slate-400">{formatBytes(entry.size)}</span>
                </div>
              ))
          }
        </div>
      )}
    </Card>
  );
}
