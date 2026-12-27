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
/**
 * The Games tab (Game Enhancement): your games as cards with their picture, Play enhanced / Play original,
 * the rendering quality settings per system and the controllers connected. Works with the mouse, the keyboard (arrows,
 * Enter = play enhanced, O = original) and a game controller (stick or d-pad, Cross/A = play enhanced,
 * Square/X = original). During a game the PS button closes it and File Lens comes back.
 */
import { tr } from '../../locales/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setQuiet, useHolo } from '../../workshop/holo';
import type { HoloData } from '../../workshop/model';
import { Card } from '../../components/Card';

type Report = NonNullable<Extract<Awaited<ReturnType<NonNullable<Window['electron']>['gamesList']>>, { ok: true }>['result']>;
type Status = NonNullable<Report['playing']>;

const btn = 'rounded border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-40';
const primary = 'rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40';
const LEVELS: Record<string, { label: string; choices: [number, string][] }> = {
  gamecube: { label: 'GameCube', choices: [[1, '1x (original)'], [2, '2x'], [3, '3x (1080p)'], [4, '4x'], [6, '6x (4K)']] },
  wii: { label: 'Wii', choices: [[1, '1x (original)'], [2, '2x'], [3, '3x (1080p)'], [4, '4x'], [6, '6x (4K)']] },
  snes: { label: 'Super Nintendo', choices: [[1, 'xBRZ smoothing']] },
  ps1: { label: 'PlayStation', choices: [[1, 'original'], [2, '2x resolution']] },
};
const SHOT = 'Additional controller inputs while playing: PS = close and come back · touchpad = original / enhanced look · Share = quick save · L3 + R3 = quick load.';

export function GamesPlate() {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(api ? null : 'Games need the File Lens desktop app (it starts the emulators on this computer).');
  const [playing, setPlaying] = useState<Status | null>(null);
  const [last, setLast] = useState<Status | null>(null);
  const [sel, setSel] = useState(0);
  const root = useRef<HTMLDivElement | null>(null);

  const load = useCallback(() => {
    if (!api) return;
    void api.gamesList().then((r) => { if (r.ok) { setReport(r.result); setPlaying(r.result.playing); } else setError(r.error); });
  }, [api]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => api?.onGameEnded((s) => { setPlaying(null); setLast(s); load(); }), [api, load]);

  const play = useCallback(async (id: string, mode: 'enhanced' | 'original') => {
    if (!api || playing) return;
    setError(null);
    const r = await api.gamesPlay(id, mode);
    if (r.ok) setPlaying(r.result); else setError(r.error);
  }, [api, playing]);

  const games = useMemo(() => report?.games ?? [], [report]);
  useHolo('games', useMemo<HoloData | null>(() => (games.length ? { kind: 'items', items: games.map((g) => ({ id: g.id, label: g.title, ok: g.present, picture: g.picture ?? undefined })) } : null), [games]),
    (id) => { const i = games.findIndex((g) => g.id === id); if (i < 0) return; setSel(i); root.current?.querySelectorAll('[data-grid] > *')[i]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  useEffect(() => { setQuiet(!!playing); return () => setQuiet(false); }, [playing]);
  const cols = () => { const el = root.current?.querySelector('[data-grid]') as HTMLElement | null; return el ? Math.max(1, getComputedStyle(el).gridTemplateColumns.split(' ').length) : 3; };
  const move = useCallback((dx: number, dy: number) => setSel((i) => Math.min(Math.max(0, i + dx + dy * cols()), Math.max(0, games.length - 1))), [games.length]);

  // Keyboard, while the tab is shown and no text box has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (playing || !root.current?.offsetParent || (e.target as HTMLElement)?.closest?.('input,select,textarea')) return;
      const g = games[sel];
      if (e.key === 'ArrowRight') move(1, 0); else if (e.key === 'ArrowLeft') move(-1, 0);
      else if (e.key === 'ArrowDown') move(0, 1); else if (e.key === 'ArrowUp') move(0, -1);
      else if (e.key === 'Enter' && g) void play(g.id, 'enhanced');
      else if ((e.key === 'o' || e.key === 'O') && g) void play(g.id, 'original');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [games, sel, playing, move, play]);

  // Game controller (the browser's Gamepad API), only while the window has focus and no game runs.
  useEffect(() => {
    let raf = 0; let prev: boolean[] = []; let held = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (playing || !document.hasFocus() || !root.current?.offsetParent) return;
      const pad = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
      if (!pad) return;
      const b = pad.buttons.map((x) => x.pressed);
      const press = (i: number) => b[i] && !prev[i];
      const x = pad.axes[0] ?? 0; const y = pad.axes[1] ?? 0;
      const dir: [number, number] = b[15] || x > 0.6 ? [1, 0] : b[14] || x < -0.6 ? [-1, 0] : b[13] || y > 0.6 ? [0, 1] : b[12] || y < -0.6 ? [0, -1] : [0, 0];
      if (dir[0] || dir[1]) { if (t - held > 220) { move(dir[0], dir[1]); held = t; } } else held = 0;
      const g = games[sel];
      if (g && press(0)) void play(g.id, 'enhanced');
      if (g && press(2)) void play(g.id, 'original');
      prev = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [games, sel, playing, move, play]);

  const setLevel = async (system: string, level: number) => {
    const r = await api!.gamesLevel(system, level);
    if (r.ok) load(); else setError(r.error);
  };

  if (!report) return error ? <Card className="p-6 text-sm text-red-300">{error}</Card> : <p className="text-xs text-slate-500">{tr("Looking for your games…")}</p>;
  const systems = [...new Set(games.map((g) => g.system))];
  return (
    <div ref={root} className="space-y-4">
      <Card className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4 text-xs text-slate-300">
        <span>🎮 {report.controllers.length ? report.controllers.map((c) => c.label).join(', ') : tr("No controller connected: the keyboard plays (pair a PS4/PS5 or Xbox controller by Bluetooth, or plug it in).")}</span>
        <span className={report.emulators.dolphin ? '' : 'text-amber-300'}>{tr("Dolphin") + " "}{report.emulators.dolphin ? '✓' : tr("missing (flatpak install flathub org.DolphinEmu.dolphin-emu)")}</span>
        <span className={report.emulators.retroarch ? '' : 'text-amber-300'}>{tr("RetroArch") + " "}{report.emulators.retroarch ? '✓' : tr("missing (flatpak install flathub org.libretro.RetroArch)")}</span>
        {!report.keySender && <span className="text-amber-300">{tr("Save/load buttons in Dolphin need xautomation (sudo apt install xautomation).")}</span>}
        <button type="button" className={btn} onClick={load}>{tr("Look again")}</button>
      </Card>
      {playing && (
        <Card className="flex items-center justify-between gap-4 border-cyan-600 p-4 text-sm">
          <span>{tr("▶ Playing") + " "}<b>{playing.title}</b> · {playing.picture} · {playing.controller}</span>
          <button type="button" className={btn} onClick={() => void api!.gamesStop()}>{tr("Close game")}</button>
        </Card>
      )}
      {last && !playing && <p className="text-xs text-slate-400">{tr("Back from") + " "}{last.title}.{last.jobs.length ? ` Additional controller inputs used: ${last.jobs.map((j) => j.job).join(', ')}.` : ''}</p>}
      {error && <Card className="p-3 text-xs text-red-300">{error}</Card>}
      {!games.length && <Card className="p-6 text-sm text-slate-300">{tr("No games set up yet. They are listed in") + " "}{report.catalogFile}{tr("; game files go in") + " "}{report.gamesDir}.</Card>}
      <div data-grid className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
        {games.map((g, i) => (
          <div key={g.id} onMouseEnter={() => setSel(i)} className={`overflow-hidden rounded-lg border bg-slate-900 ${i === sel ? 'border-cyan-400 ring-2 ring-cyan-400/60' : 'border-slate-700'}`}>
            {g.picture ? <img src={g.picture} alt="" className="aspect-video w-full object-cover" /> : <div className="flex aspect-video items-center justify-center bg-slate-800 text-3xl">🎮</div>}
            <div className="space-y-2 p-3">
              <div className="text-sm font-semibold text-slate-100">{g.title}</div>
              <div className="text-[11px] text-slate-400">{g.systemName}{g.present ? '' : " " + tr("· game file not found")}</div>
              <div className="flex gap-2">
                <button type="button" className={primary} disabled={!!playing || !g.present} onClick={() => void play(g.id, 'enhanced')}>{tr("Play enhanced")}</button>
                <button type="button" className={btn} disabled={!!playing || !g.present} onClick={() => void play(g.id, 'original')}>{tr("Original")}</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <Card className="space-y-2 p-4 text-xs text-slate-300">
        <div className="font-semibold text-slate-200">{tr("Rendering quality settings on this computer")}</div>
        <div className="flex flex-wrap gap-4">
          {systems.map((s) => (
            <label key={s} className="flex items-center gap-2">{LEVELS[s]?.label ?? s}
              <select className="rounded border border-slate-600 bg-slate-900 px-2 py-1" value={report.levels[s] ?? 1} disabled={(LEVELS[s]?.choices.length ?? 0) < 2} onChange={(e) => void setLevel(s, Number(e.target.value))}>
                {(LEVELS[s]?.choices ?? [[report.levels[s] ?? 1, String(report.levels[s] ?? 1)]]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          ))}
        </div>
        <p className="text-slate-500">{tr("Higher levels need a stronger graphics chip. Enhanced also turns on 8x texture filtering (GameCube/Wii). Saves are shared with the plain emulators; the game files are never changed.")}</p>
        <p className="text-slate-500">{SHOT}</p>
      </Card>
    </div>
  );
}
