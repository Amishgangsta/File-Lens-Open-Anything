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
import { tr } from '../../locales/ui';
import { useEffect, useState } from 'react';
import type { TargetRef } from '../../core/evidence';

import { PLAINSIGHT_TYPES } from '../../core/plainSightTypes';
export { PLAINSIGHT_TYPES };

/** "View in PlainSight": shown for C++, JavaScript, JSON and HAR files when PlainSight is installed on this computer. */
export function ViewInPlainSight({ target }: { target: TargetRef }) {
  const [installed, setInstalled] = useState(false);
  const [note, setNote] = useState('');
  const fits = target.kind === 'file' && !!target.path && PLAINSIGHT_TYPES.test(target.name);
  useEffect(() => {
    let live = true;
    setNote('');
    if (fits && window.electron?.plainsightStatus) void window.electron.plainsightStatus().then((r) => { if (live) setInstalled(!!r.result?.installed); }).catch(() => undefined);
    return () => { live = false; };
  }, [fits, target.path]);
  if (!fits || !installed) return null;
  const open = async () => {
    const r = await window.electron!.plainsightOpen(target.path!);
    setNote(r.ok ? 'Opening in PlainSight…' : r.error ?? 'PlainSight could not be opened.');
  };
  return (
    <div className="mt-3 flex items-center gap-3">
      <button className="rounded border border-cyan-700 px-2.5 py-1 text-xs text-cyan-200 hover:bg-cyan-950" title={tr("Explain this file in everyday English, beside the source")} onClick={() => void open()}>{tr("View in PlainSight")}</button>
      <span className="text-xs text-slate-400">{note || 'Opens the original file in a separate window.'}</span>
    </div>
  );
}
