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
 * The File Lens workbench ("light-table" design, New UI/DESIGN.md): case strip, rail of plates,
 * one plate at a time, the ledger (evidence, notebook, activity) and a command line.
 *
 * Existing panels are wrapped in <Plate>: each registers itself in the rail and stays mounted when
 * another plate is shown, so running jobs and results are kept. Panels with their own tabs call
 * usePlateTabs() so the tabs appear in the rail under their plate.
 */
import { LanguageMenu } from '../locales/LanguageMenu';
import { tr } from '../locales/ui';
import { AiPanel } from '../features/start/AiPanel';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CleanRoom, useInSight } from './CleanRoom';
import { growFor, roomFor, Workshop } from '../workshop/Workshop';
import '../workshop/workshop.css';

export type PlateGroup = 'case' | 'intake' | 'live' | 'workbench' | 'system';
export const GROUP_TITLE: Record<PlateGroup, string> = { case: 'Study plates', intake: 'Intake', live: 'Live', workbench: 'Workbench', system: 'System' };
const GROUP_ORDER: PlateGroup[] = ['case', 'intake', 'live', 'workbench', 'system'];
/** The look: the 3D workshop, or the flat light-table ("Normal"). The same panels either way. */
export type Look = '3d' | 'normal';
export type Mode = 'static' | 'live' | 'build';

type PlateInfo = { id: string; title: string; group: PlateGroup; order: number; intro?: string; mode?: Mode };
type TabSet = { plate: string; items: { id: string; label: string; count?: number }[]; active: string; select: (id: string) => void };
export type CaseInfo = { name: string; kind: string; sha256: string; evidence: number; path?: string } | null;
export type Activity = { at: string; text: string };
export type Command = { id: string; label: string; hint: string; run: (arg: string) => void; takesArg?: boolean };

/** How closely File Lens may look at a target: Deep, or Clean room (nothing inside is read). */
export type ReadMode = 'deep' | 'clean';
type Ctx = {
  plates: PlateInfo[]; tabs: Record<string, TabSet>; active: string;
  show: (id: string, tab?: string) => void;
  register: (p: PlateInfo) => void; unregister: (id: string) => void;
  setTabs: (t: TabSet | null, plate: string) => void;
  caseInfo: CaseInfo; setCase: (c: CaseInfo) => void;
  ledger: { evidence: HTMLElement | null; notebook: HTMLElement | null };
  activity: Activity[]; log: (text: string) => void;
  /** What is being opened at this moment: the command line says so, on whatever plate you are. */
  opening: string | null; setOpening: (what: string | null) => void;
  look: Look; setLook: (l: Look) => void; readMode: ReadMode; checkReadMode: () => void; all: boolean; setAll: (v: boolean) => void;
  commands: Command[]; setCommands: (owner: string, c: Command[]) => void;
};
const WorkbenchContext = createContext<Ctx | null>(null);
export const useWorkbench = () => useContext(WorkbenchContext);

/** A rail entry and the content shown when it is selected. Hidden (not unmounted) otherwise. */
export function Plate({ id, title, group, order, intro, mode, children }: PlateInfo & { children: ReactNode }) {
  const wb = useWorkbench();
  useEffect(() => {
    if (!wb) return;
    wb.register({ id, title, group, order, intro, mode });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, title, group, order, intro, mode]);
  const unregister = wb?.unregister;
  useEffect(() => () => unregister?.(id), [unregister, id]);
  if (!wb) return <>{children}</>;
  const visible = wb.active === id;
  const n = wb.plates.findIndex((p) => p.id === id) + 1;
  return (
    <div className={visible ? '' : 'hidden'} data-plate={id}>
      <div className="wb-plate-head">
        <div>
          <div className="no">{tr("Plate") + " "}{String(n).padStart(2, '0')} — {tr(GROUP_TITLE[group])}</div>
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

/** Puts a panel's own tabs in the rail under its plate; selecting one in the rail switches the tab. */
export function usePlateTabs(plate: string, items: { id: string; label: string; count?: number }[], active: string, select: (id: string) => void) {
  const wb = useWorkbench(), inSight = useInSight();
  const key = items.map((i) => `${i.id}:${i.label}:${i.count ?? ''}`).join('|');
  const selectRef = useRef(select);
  useEffect(() => { selectRef.current = select; });
  useEffect(() => {
    if (!wb) return;
    wb.setTabs(inSight ? { plate, items, active, select: (id) => selectRef.current(id) } : null, plate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plate, key, active, inSight]);
  useEffect(() => () => wb?.setTabs(null, plate), [plate]); // eslint-disable-line react-hooks/exhaustive-deps
  return !!wb;
}

/** Renders children into the ledger's Evidence or Notebook tab (or in place, outside the workbench). */
export function LedgerPortal({ tab, children }: { tab: 'evidence' | 'notebook'; children: ReactNode }) {
  const wb = useWorkbench();
  const el = wb?.ledger[tab];
  return el ? createPortal(children, el) : <>{children}</>;
}

function readTheme(): 'dark' | 'light' {
  try { return localStorage.getItem('filelens-theme') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
}

function readLook(): Look {
  try { return localStorage.getItem('filelens-look') === 'normal' ? 'normal' : '3d'; } catch { return '3d'; }
}
/** Plates that are mostly reading or wide tables start with the panel wide in 3D. */
const WIDE_FIRST = new Set(['deeplens', 'all-tools', 'app-report', 'manual']);

type Helpers = Record<string, boolean | null>;

export function Workbench({ children }: { children: ReactNode }) {
  const [plates, setPlates] = useState<PlateInfo[]>([]);
  const [tabs, setTabsState] = useState<Record<string, TabSet>>({});
  const [activeState, setActive] = useState(() => (typeof location !== 'undefined' && location.hash === '#games' ? 'games' : 'open'));
  const [caseInfo, setCase] = useState<CaseInfo>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [lt, setLt] = useState<'evidence' | 'notebook' | 'activity'>('evidence');
  const [theme, setTheme] = useState<'dark' | 'light'>(readTheme);
  // Deep / Clean room is kept in the settings and enforced in the main process. An AI tool or another window can switch Clean room on, so it
  // is asked for again when the settings change and when the window comes to the front. As long as it isn't known, nothing inside is read.
  const [asked, setAsked] = useState<{ mode: ReadMode; damaged?: boolean } | null>(() => (window.electron ? null : { mode: 'deep' }));
  const [notSwitched, setNotSwitched] = useState<string | null>(null);
  const readMode = asked?.mode ?? 'clean';
  const asking = useRef(0);
  const checkReadMode = useCallback(() => { const mine = ++asking.current; void window.electron?.readMode().then((m) => { if (asking.current === mine) setAsked(m); }); }, []);
  useEffect(() => { checkReadMode(); const off = window.electron?.onSettingsChanged(checkReadMode); window.addEventListener('focus', checkReadMode); return () => { off?.(); window.removeEventListener('focus', checkReadMode); }; }, [checkReadMode]);
  const turnSwitch = async () => {
    try { await window.electron!.setSettings({ readMode: readMode === 'deep' ? 'clean' : 'deep' }); setNotSwitched(null); } catch (e) { setNotSwitched(e instanceof Error ? e.message : String(e)); }
    checkReadMode();
  };
  const [aiOpen, setAiOpen] = useState(false);
  const [aiWork, setAiWork] = useState<{ busy: boolean; started: number; tools: number } | null>(null);
  const [aiTick, setAiTick] = useState(() => Date.now());
  useEffect(() => { if (!aiWork) return; const t = setInterval(() => setAiTick(Date.now()), 1000); return () => clearInterval(t); }, [aiWork]);
  const [aiSeen, setAiSeen] = useState(false);  // once opened, the AI window stays mounted (hidden) so what was typed is kept
  const [commandsByOwner, setCommandsByOwner] = useState<Record<string, Command[]>>({});
  const [evEl, setEvEl] = useState<HTMLElement | null>(null);
  const [nbEl, setNbEl] = useState<HTMLElement | null>(null);
  const plateRef = useRef<HTMLElement | null>(null);

  const [chosenLook, setChosenLook] = useState<Look>(readLook);
  const [no3d, setNo3d] = useState<string | null>(null);  // why 3D can't run here; the Normal look is used then
  const look: Look = no3d ? 'normal' : chosenLook;
  const setLook = useCallback((l: Look) => { setNo3d(null); setChosenLook(l); try { localStorage.setItem('filelens-look', l); } catch { /* this session only */ } }, []);
  const [all, setAll] = useState(false);
  const [wideFor, setWideFor] = useState<Record<string, boolean>>({});
  const [leftTab, setLeftTab] = useState<'study' | 'ledger'>('study');
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => { const f = () => setSize({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const grow = growFor(size.w, size.h), room = useMemo(() => roomFor(size.w / grow, size.h / grow), [size, grow]);

  useLayoutEffect(() => {
    document.documentElement.dataset.look = look;
    document.documentElement.dataset.theme = look === '3d' ? 'dark' : theme;
    try { localStorage.setItem('filelens-theme', theme); } catch { /* per-viewer convenience only */ }
  }, [theme, look]);

  const register = useCallback((p: PlateInfo) => setPlates((prev) => [...prev.filter((x) => x.id !== p.id), p].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.order - b.order)), []);
  const unregister = useCallback((id: string) => { setPlates((prev) => prev.filter((x) => x.id !== id)); setTabsState((prev) => { const n = { ...prev }; delete n[id]; return n; }); }, []);
  const setTabs = useCallback((t: TabSet | null, plate: string) => setTabsState((prev) => { const n = { ...prev }; if (t) n[plate] = t; else delete n[plate]; return n; }), []);
  const [opening, setOpening] = useState<string | null>(null);
  const log = useCallback((text: string) => setActivity((prev) => [{ at: new Date().toLocaleTimeString(), text }, ...prev].slice(0, 200)), []);
  const tabsRef = useRef(tabs);
  useEffect(() => { tabsRef.current = tabs; }, [tabs]);
  const show = useCallback((id: string, tab?: string) => {
    setActive(id); setAll(false);
    if (tab) tabsRef.current[id]?.select(tab);
    plateRef.current?.scrollTo?.({ top: 0 });
  }, []);
  const setCommands = useCallback((owner: string, c: Command[]) => setCommandsByOwner((prev) => ({ ...prev, [owner]: c })), []);

  // When the shown plate goes away (e.g. the case was closed), show the first case plate or Intake.
  const shown = !plates.length || plates.some((p) => p.id === activeState) ? activeState : plates.find((p) => p.group === 'case')?.id ?? 'open';
  const active = shown;

  const ctx: Ctx = useMemo(() => ({
    plates, tabs, active, show, register, unregister, setTabs, caseInfo, setCase, ledger: { evidence: evEl, notebook: nbEl },
    activity, log, opening, setOpening, setCommands, look, setLook, readMode, checkReadMode, all, setAll,
    commands: [...Object.values(commandsByOwner).flat(),
      { id: 'look-3d', label: '3d', hint: 'The 3D look', run: () => setLook('3d') },
      { id: 'look-normal', label: 'normal', hint: 'The Normal look', run: () => setLook('normal') },
      { id: 'theme', label: 'theme', hint: 'Switch Darkroom / Daylight', run: () => { setTheme((t) => (t === 'dark' ? 'light' : 'dark')); setLook('normal'); } },
      { id: 'static', label: 'static', hint: 'Static mode: reads bytes only', run: () => goModeRef.current('static') },
      { id: 'live', label: 'live', hint: 'Live mode: phone, sandbox (always asks first)', run: () => goModeRef.current('live') },
      { id: 'build', label: 'build', hint: 'Build mode: brief, builder and check', run: () => goModeRef.current('build') }],
  }), [plates, tabs, active, show, register, unregister, setTabs, caseInfo, evEl, nbEl, activity, log, opening, commandsByOwner, setCommands, look, setLook, readMode, checkReadMode, all]);

  const goModeRef = useRef<(m: Mode) => void>(() => {});
  const current = plates.find((p) => p.id === active);
  const activeTab = current ? tabs[current.id]?.active : undefined;
  const mode: Mode = activeTab && /build/i.test(activeTab) ? 'build' : activeTab && /^run$/i.test(activeTab) ? 'live'
    : current?.mode ?? (current?.group === 'live' ? 'live' : current?.group === 'workbench' ? 'build' : 'static');
  const goMode = (m: Mode) => {
    const pick = m === 'static' ? plates.find((p) => p.group === 'case' && (p.mode ?? 'static') === 'static') ?? plates.find((p) => p.id === 'open')
      : m === 'live' ? plates.find((p) => p.mode === 'live') ?? plates.find((p) => p.group === 'live')
        : plates.find((p) => p.mode === 'build') ?? plates.find((p) => p.group === 'workbench');
    if (!pick) return;
    // A build tab inside a case plate (Build Brief) is preferred in Build mode.
    const buildTab = m === 'build' ? Object.values(tabs).find((t) => t.items.some((i) => /build/i.test(i.id))) : undefined;
    if (buildTab) show(buildTab.plate, buildTab.items.find((i) => /build/i.test(i.id))!.id);
    else show(pick.id);
  };
  useEffect(() => { goModeRef.current = goMode; });
  const wide = wideFor[active] ?? WIDE_FIRST.has(active);
  const onFail = useCallback((why: string) => { setNo3d(why); log(`3D is off: ${why}`); }, [log]);
  const in3d = look === '3d';

  return (
    <WorkbenchContext.Provider value={ctx}><CleanRoom value={readMode === 'clean'}>
      <div className="wb" data-wide={in3d ? wide : undefined} data-all={in3d ? all : undefined} data-left={in3d ? leftTab : undefined} data-upright={in3d && room.split ? true : undefined}
        style={in3d ? { '--ws-left': `${room.left}px`, '--ws-right': `${room.right}px`, '--ws-gap': `${room.gap}px`, '--ws-split': `${room.split}px`, ...(grow > 1 ? { zoom: grow, '--u': grow, '--un': 1 / grow } : {}) } as React.CSSProperties : undefined}>
        {in3d && <Workshop room={room} size={size} grow={grow} wide={wide} all={all} setAll={setAll} showLedger={leftTab === 'ledger'} onFail={onFail} />}
        <header className="wb-case">
          <div className="wb-brand">
            <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor"><circle cx="13" cy="13" r="10" /><circle cx="13" cy="13" r="4" stroke="var(--amber)" /><path d="M13 1v5M13 20v5M1 13h5M20 13h5" /></svg>
            <div className="wb-brandname"><b>FILE&nbsp;LENS</b><small>{tr("Open Anything") + " "}<span className="wb-version" title={tr("File Lens version")}>v{__APP_VERSION__}</span></small></div>
          </div>
          <div className="wb-specimen">
            {caseInfo ? (
              <>
                <div className="name" title={caseInfo.name}>{caseInfo.name}</div>
                <div className="wb-stamp" title={caseInfo.kind}>{tr(caseInfo.kind)}</div>
                <div className="wb-kv"><span>SHA-256</span><em title={caseInfo.sha256}>{caseInfo.sha256.length > 20 ? `${caseInfo.sha256.slice(0, 8)}…${caseInfo.sha256.slice(-4)}` : caseInfo.sha256}</em></div>
                <div className="wb-kv"><span>{tr("Evidence")}</span><em>{caseInfo.evidence}</em></div>
              </>
            ) : <div className="empty">{tr("No study open — open a file, a folder, a website or a phone.")}</div>}
          </div>
          <div className="wb-modes">
            <LanguageMenu />
            {(['static', 'live', 'build'] as Mode[]).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => goMode(m)} title={tr(m === 'static' ? 'Reads bytes only. Nothing runs.' : m === 'live' ? 'Runs or visits the target. Always asks first.' : 'Brief, builder and check.')}>{tr(m)}</button>
            ))}
            {window.electron && asked && (
              <button className={`wb-readmode ${readMode}`} onClick={() => void turnSwitch()} aria-pressed={readMode === 'deep'}
                title={readMode === 'deep'
                  ? 'Deep: File Lens reads inside targets with every tool it has (code, scripts, decompiling, tracing). Click for Clean room.'
                  : 'Clean room: nothing inside a target is read; File Lens works from what can be seen from outside (screenshots, layout, words, behaviour, network addresses, file size and hash). Click for Deep.'}>
                {readMode === 'deep' ? tr("◉ Deep") : tr("◌ Clean room")}
              </button>
            )}
            {window.electron && <button onClick={() => { setAiSeen(true); setAiOpen(true); }} title={tr("Which AI tears targets down and which puts them back together (your Claude, Codex, Grok, Gemini or OpenCode subscription, or the extra slot), and ask the AI about this target.")}>{tr("✦ AI")}{aiWork ? ` · working ${Math.floor(Math.max(0, aiTick - aiWork.started) / 60000)}:${String(Math.floor(Math.max(0, aiTick - aiWork.started) / 1000) % 60).padStart(2, '0')} · ${aiWork.tools} tools` : ''}</button>}
            {!in3d && <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title={tr("Darkroom / Daylight")}>◐ {theme === 'dark' ? tr("Daylight") : tr("Darkroom")}</button>}
            <div className="wb-look" role="group" aria-label={tr("Look")}>
              {(['normal', '3d'] as Look[]).map((l) => <button key={l} type="button" aria-pressed={look === l} className={look === l ? 'on' : ''} onClick={() => setLook(l)}
                title={tr(l === '3d' ? 'The 3D look' : 'The Normal look')}>{l === '3d' ? '3D' : tr("Normal")}</button>)}
            </div>
          </div>
        </header>
        {no3d && <p className="wb-no3d" role="status">{tr("3D can't run on this computer right now, so this is the Normal look.")} <small>{no3d}</small> <button type="button" onClick={() => setNo3d(null)}>{tr("Try again")}</button> <button type="button" onClick={() => setLook('normal')}>{tr("Close")}</button></p>}
        {asked?.damaged && <p className="wb-no3d" role="status">{tr("The settings can't be read, so Clean room is on. Switching to Deep starts new settings; the old file is kept.")}</p>}
        {notSwitched && <p className="wb-no3d" role="alert">{tr("The switch couldn't be saved, so it stays as it is.")} <small>{notSwitched}</small> <button type="button" onClick={() => setNotSwitched(null)}>{tr("Close")}</button></p>}
        {aiSeen && <AiPanel open={aiOpen} target={caseInfo?.path} onClose={() => setAiOpen(false)} onBusy={setAiWork} />}

        {!in3d && <nav className="wb-rail" aria-label={tr("Plates")}>
          {GROUP_ORDER.map((g) => {
            const list = plates.filter((p) => p.group === g);
            if (!list.length) return null;
            return (
              <div key={g}>
                <h6><span>{tr(GROUP_TITLE[g])}</span>{g === 'case' && <span>{list.length}</span>}</h6>
                {list.map((p) => {
                  const n = plates.indexOf(p) + 1;
                  const t = tabs[p.id];
                  return (
                    <div key={p.id}>
                      <button className={active === p.id ? 'on' : ''} onClick={() => show(p.id)}><i>{String(n).padStart(2, '0')}</i><span>{p.title}</span></button>
                      {t && active === p.id && t.items.map((it) => (
                        <button key={it.id} className={`sub ${t.active === it.id ? 'on' : ''}`} onClick={() => t.select(it.id)}><i /><span>{tr(it.label)}</span>{it.count !== undefined && <small>{it.count}</small>}</button>
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </nav>}
        {in3d && <>
          <div className="ws-lefttabs" role="group">
            <button type="button" className={leftTab === 'study' ? 'on' : ''} onClick={() => setLeftTab('study')}>{tr("Study")}</button>
            {(['evidence', 'notebook', 'activity'] as const).map((t) => <button key={t} type="button" className={leftTab === 'ledger' && lt === t ? 'on' : ''} onClick={() => { setLeftTab('ledger'); setLt(t); }}>{tr(t)}</button>)}
          </div>
          <button type="button" className="ws-widen" aria-pressed={wide} onClick={() => setWideFor((w) => ({ ...w, [active]: !wide }))} title={wide ? tr("Narrow panel, see the hologram") : tr("Wide panel")} aria-label={wide ? tr("Narrow panel, see the hologram") : tr("Wide panel")}>{wide ? '›' : '‹'}</button>
        </>}

        <main key="plate" className="wb-plate" ref={plateRef}>{children}</main>

        <aside key="ledger" className="wb-ledger">
          <div className="wb-ltabs">
            {(['evidence', 'notebook', 'activity'] as const).map((t) => <button key={t} className={lt === t ? 'on' : ''} onClick={() => setLt(t)}>{tr(t)}</button>)}
          </div>
          <div className="wb-lbody">
            <div ref={setEvEl} className={lt === 'evidence' ? '' : 'hidden'} />
            <div ref={setNbEl} className={lt === 'notebook' ? '' : 'hidden'} />
            <div className={lt === 'activity' ? '' : 'hidden'}>
              {activity.length === 0 && <p className="text-xs text-slate-500">{tr("Nothing yet.")}</p>}
              {activity.map((a, i) => <div key={i} className="wb-entry"><div className="ev"><span>{a.at}</span></div><p>{a.text}</p></div>)}
            </div>
            {!caseInfo && lt !== 'activity' && <p className="text-xs text-slate-500">{tr("Open a study to collect evidence and notes.")}</p>}
          </div>
        </aside>

        <CommandLine key="cmd" />
      </div>
    </CleanRoom></WorkbenchContext.Provider>
  );
}

function CommandLine() {
  const wb = useWorkbench()!;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [helpers, setHelpers] = useState<Helpers>({});
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const api = window.electron;
    if (!api) return;
    let alive = true;
    const set = (k: string, v: boolean | null) => { if (alive) setHelpers((h) => ({ ...h, [k]: v })); };
    api.codeTools().then((t) => { set('rizin', !!t.rizin); set('Ghidra', !!t.ghidra); }).catch(() => set('rizin', null));
    api.getSettings().then((s) => set('JADX', !!(s.jadxPath || s.bundledJadxPath))).catch(() => set('JADX', null));
    api.deviceFridaTools().then((r) => set('Frida', r.ok ? r.result.missing.length === 0 : false)).catch(() => set('Frida', null));
    api.sandboxTools().then((t) => set('sandbox', t.bwrap && t.strace)).catch(() => set('sandbox', null));
    api.deviceList().then((r) => set('phone', r.ok ? r.result.devices.some((d) => d.state === 'device') : false)).catch(() => set('phone', null));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); input.current?.focus(); setOpen(true); }
      if (e.key === 'Escape') { setOpen(false); input.current?.blur(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigation: Command[] = wb.plates.flatMap((p) => [
    { id: `go:${p.id}`, label: `go ${p.title.toLowerCase()}`, hint: `${GROUP_TITLE[p.group]} plate`, run: () => wb.show(p.id) },
    ...(wb.tabs[p.id]?.items ?? []).map((t) => ({ id: `go:${p.id}:${t.id}`, label: `go ${t.label.toLowerCase()}`, hint: `${p.title} ▸ ${t.label}`, run: () => { wb.show(p.id); wb.tabs[p.id]?.select(t.id); } })),
  ]);
  const all = [...wb.commands, ...navigation];
  const [word, ...restWords] = text.trim().split(/\s+/);
  const arg = restWords.join(' ');
  const q = text.trim().toLowerCase();
  const matches = q ? all.filter((c) => c.label.includes(q) || tr(c.hint).toLowerCase().includes(q) || c.hint.toLowerCase().includes(q) || (c.takesArg && c.label.split(' ')[0] === (word ?? '').toLowerCase())) : all;
  const run = (c: Command | undefined) => {
    if (!c) return;
    const a = c.takesArg && c.label.split(' ')[0] === (word ?? '').toLowerCase() ? arg : '';
    wb.log(`› ${c.label}${a ? ` ${a}` : ''}`);
    c.run(a);
    setText(''); setOpen(false); input.current?.blur();
  };

  return (
    <footer className="wb-cmd">
      {wb.look === '3d' && <button type="button" className={`ws-all ${wb.all ? 'on' : ''}`} aria-pressed={wb.all} onClick={() => wb.setAll(!wb.all)}><i /><span>{tr("Show all")}</span></button>}
      <span className="p">{tr("filelens ›")}</span>
      <input ref={input} value={text} aria-busy={!!wb.opening} placeholder={wb.opening ?? tr("type a command or press /  —  e.g. open · website example.com · go code view · theme")}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setText(e.target.value); setSel(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, matches.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); run(matches[sel]); }
        }} />
      <div className="st">
        {Object.entries(helpers).map(([k, v]) => <span key={k} title={v ? `${k} found` : `${k} not found`}><i className={`wb-dot ${v ? '' : 'off'}`} />{k}</span>)}
        <span title={tr("The agent's MCP server: node dist-agent/filelens.mjs mcp")}>{tr("MCP :stdio")}</span>
      </div>
      {open && matches.length > 0 && (
        <div className="wb-palette">
          {matches.slice(0, 40).map((c, i) => (
            <button key={c.id} className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); run(c); }}><b>{c.label}</b><span>{tr(c.hint)}</span></button>
          ))}
        </div>
      )}
    </footer>
  );
}

/** A panel's tab buttons: in the rail inside the workbench, as buttons outside it. */
export function PlateTabs<T extends string>({ plate, items, active, select }: { plate: string; items: { id: T; label: string }[]; active: T; select: (id: T) => void }) {
  const inRail = usePlateTabs(plate, items, active, (id) => select(id as T));
  if (inRail) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1">
      {items.map((t) => (
        <button key={t.id} onClick={() => select(t.id)} className={`px-3 py-1 text-xs ${active === t.id ? 'bg-cyan-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{tr(t.label)}</button>
      ))}
    </div>
  );
}
