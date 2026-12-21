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
import { useEffect, useRef, useState } from 'react';

export type PlanStep = { text: string; state: 'todo' | 'doing' | 'done' };

const W = 1366, H = 900;

/** Scales a fixed-size page view (1366×900) to the width it is given. */
function Scaled({ children }: { children: (scale: number) => React.ReactNode }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.max(0.1, e.contentRect.width / W)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  return <div ref={box} className="relative w-full overflow-hidden rounded border border-slate-700 bg-white" style={{ height: H * scale }}>{children(scale)}</div>;
}

const clock = (ms: number) => `${Math.floor(ms / 60000)}m ${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}s`;

/**
 * Progress of a build as it happens: the builder's own plan with ticks, time so far, and a live
 * preview of the copy (its development server, reloading as files are saved) next to the original.
 */
export function BuildProgress({ folder, running, startedAt, steps, original, saves = 0 }: { folder: string; running: boolean; startedAt: number | null; steps: PlanStep[]; original?: string; /** Files the builder has saved so far: the live copy reloads a few seconds after each. */ saves?: number }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [preview, setPreview] = useState<{ url?: string; note: string }>({ note: 'Starting the preview when the app is set up…' });
  const [now, setNow] = useState(() => Date.now());
  const [reloadKey, setReloadKey] = useState(0);
  // The live copy reloads by itself 3 s after the builder saves files (a page that failed while half-written stays blank otherwise).
  useEffect(() => { if (!saves) return; const t = setTimeout(() => setReloadKey((k) => k + 1), 3000); return () => clearTimeout(t); }, [saves]);
  const [mode, setMode] = useState<'off' | 'overlay' | 'difference'>('off');
  const [opacity, setOpacity] = useState(50);
  const [wide, setWide] = useState(false);
  const [overlayNote, setOverlayNote] = useState('');

  // The original laid over the copy inside the preview. Re-applied every two seconds, because the
  // copy reloads itself while the builder saves files.
  useEffect(() => {
    if (!api?.builderOverlay || !preview.url) return;
    const url = preview.url;
    let alive = true;
    const apply = async () => {
      const r = await api.builderOverlay(url, { mode, opacity, width: W }, original);
      if (alive) setOverlayNote(r.ok ? '' : r.error ?? '');
    };
    void apply();
    if (mode === 'off') return () => { alive = false; };
    const t = setInterval(() => { void apply(); }, 2000);
    return () => { alive = false; clearInterval(t); };
  }, [api, preview.url, mode, opacity, original, reloadKey]);

  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [running]);

  // Keep trying to start the preview until the copy can be served.
  useEffect(() => {
    if (!api || !folder || preview.url) return;
    let alive = true;
    const tryStart = async () => {
      const r = await api.builderPreviewStart(folder);
      if (!alive) return;
      if (r.ok) setPreview({ url: r.url, note: 'Live: reloads by itself as the builder saves files.' });
      else setPreview({ note: r.waiting ?? r.error ?? 'Not ready yet.' });
    };
    void tryStart();
    const t = setInterval(() => { void tryStart(); }, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [api, folder, preview.url]);

  useEffect(() => () => { void api?.builderPreviewStop(); }, [api]);

  const done = steps.filter((s) => s.state === 'done').length;
  const doing = steps.find((s) => s.state === 'doing');

  return (
    <div className="mt-3 rounded border border-slate-700 p-3 text-xs text-slate-300">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="font-semibold text-slate-100">{tr("Build progress")}</p>
        {startedAt && <span className="text-slate-400">{tr("Time:") + " "}{clock((running ? now : now) - startedAt)}</span>}
        {steps.length > 0 && <span className="text-slate-400">{tr("Step") + " "}{Math.min(done + (doing ? 1 : 0), steps.length)}{" " + tr("of") + " "}{steps.length}{doing ? `: ${doing.text}` : done === steps.length ? " " + tr("— all done") : ''}</span>}
      </div>
      {steps.length > 0 && (
        <>
          <div className="mt-2 h-1.5 w-full rounded bg-slate-800"><div className="h-1.5 rounded bg-cyan-500" style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></div>
          <ul className="mt-2 grid gap-0.5 md:grid-cols-2">
            {steps.map((s, i) => (
              <li key={i} className={s.state === 'done' ? 'text-emerald-300' : s.state === 'doing' ? 'text-amber-300' : 'text-slate-500'}>
                {s.state === 'done' ? '✓' : s.state === 'doing' ? '▸' : '○'} {s.text}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className={`mt-3 grid gap-3 ${wide ? '' : 'md:grid-cols-2'}`}>
        <div className={wide ? 'hidden' : ''}>
          <p className="mb-1 text-slate-400">{tr("Original (1366 wide)")}</p>
          <Scaled>{(scale) => original
            ? <img src={original} alt={tr("Original page")} style={{ width: W * scale, display: 'block' }} />
            : <p className="p-3 text-slate-500">{tr("No original screenshot.")}</p>}</Scaled>
        </div>
        <div>
          <p className="mb-1 flex items-center gap-2 text-slate-400">
            <span>{tr("Copy, live (1366 wide)")}</span>
            {preview.url && <button className="rounded border border-slate-600 px-1.5 text-[10px] text-slate-200 hover:bg-slate-800" onClick={() => setReloadKey((k) => k + 1)}>{tr("Reload")}</button>}
            <button className="rounded border border-slate-600 px-1.5 text-[10px] text-slate-200 hover:bg-slate-800" onClick={() => setWide((x) => !x)}>{wide ? tr("Side by side") : tr("Wide view")}</button>
          </p>
          {preview.url && original && (
            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300" aria-label={tr("Original over the copy")}>
              <span className="text-slate-400">{tr("Original on top:")}</span>
              {(['off', 'overlay', 'difference'] as const).map((m) => (
                <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}
                  title={m === 'overlay' ? 'The original laid over the copy at the same size; slide to see through it' : m === 'difference' ? 'Parts that match turn black; differences stand out' : 'Copy only'}
                  className={`rounded border px-1.5 ${mode === m ? 'border-cyan-500 bg-cyan-900/50 text-cyan-100' : 'border-slate-600 hover:bg-slate-800'}`}>
                  {m === 'off' ? tr("Off") : m === 'overlay' ? tr("Overlay") : tr("Difference")}
                </button>
              ))}
              {mode === 'overlay' && (
                <label className="flex items-center gap-1">{tr("see-through")}<input type="range" min={0} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} aria-label={tr("Original transparency")} />
                  <span className="w-8 tabular-nums">{opacity}%</span>
                </label>
              )}
              {overlayNote && mode !== 'off' && <span className="text-amber-300">{overlayNote}</span>}
            </div>
          )}
          <Scaled>{(scale) => preview.url
            ? <iframe key={reloadKey} title={tr("Copy, live")} src={preview.url} style={{ width: W, height: H, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'absolute', left: 0, top: 0 }} />
            : <p className="p-3 text-slate-600">{preview.note}</p>}</Scaled>
          {preview.url && <p className="mt-1 text-[10px] text-slate-500">{preview.note}{" " + tr("Scroll inside it to see the whole page.")}</p>}
        </div>
      </div>
    </div>
  );
}
