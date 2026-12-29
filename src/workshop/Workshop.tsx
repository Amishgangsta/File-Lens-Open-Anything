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
 * The 3D look's own furniture around the real panels: the workshop picture behind everything, the study dial on the
 * left, the ring of plates at the bottom and the names in "Show all". The panels themselves are the same ones as in
 * the Normal look, so switching keeps everything that is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWebLab, type Mode } from './webLab';
import { address, explainLayer, explainWebItem } from './inspection';
import { tr } from '../locales/ui';
import { useWorkbench } from '../app/Workbench';
import type { WorkshopScene } from './scene';
import { inTurn, shownFor, useHolos, useQuiet, type Holo, type Shown } from './holo';
import { LAYER_SPAN, layerStart, sizeText, STUFF, type Glyph, type HoloData, type HoloPart, type Stuff, type Reader } from './model';

const EMBLEM: Record<string, Glyph> = { open: 'lens', phone: 'phone', compare: 'panes', index: 'panes', manual: 'book', 'all-tools': 'grid', tools: 'grid', games: 'grid', 'app-report': 'report', deeplens: 'cube' };
const emblems = new Map<Glyph, HoloData>();
/** A plate with nothing real to draw yet gets a plain emblem, never invented data. */
function emblem(id: string, website: boolean): HoloData {
  const g = EMBLEM[id] ?? (website ? 'globe' : 'cube');
  if (!emblems.has(g)) emblems.set(g, { kind: 'glyph', glyph: g });
  return emblems.get(g)!;
}
const RING_FIRST = ['open', 'phone', 'all-tools', 'deeplens', 'games', 'app-report', 'tools', 'manual', 'index'];
const RING_MAX = 8;
/** Our own names for parts are translated; names from the file itself are shown as they are. */
const OWN = new Set(['head', 'after']);
const isOwn = (p: HoloPart) => OWN.has(p.id) || p.id.startsWith('@');
const partName = (p: HoloPart) => (isOwn(p) ? tr(p.name) : p.name);
const say = ([n, unit]: [string, string]) => `${n} ${tr(unit)}`;
/** In a website capture: a page, something saved, or an address that was only asked for. */
const webKind = (p: HoloPart) => (p.id.startsWith('page:') ? tr("page") : p.id.startsWith('request:') ? tr("requested") : tr("saved"));

/** split: on a monitor that stands upright the panels are below the hologram, side by side, from this height down (0: they are beside it). */
export type Room = { left: number; right: number; gap: number; split: number };
export function roomFor(width: number, height = 0): Room {
  const gap = Math.round(Math.min(40, width * .02)), left = Math.round(Math.min(302, Math.max(212, width * .16)));
  if (height > width * 1.15) { const side = Math.max(left, Math.round(width * .29)); return { gap, left: side, right: Math.round(width - side - gap * 2 - 34), split: Math.round(height * .53) }; }
  return { gap, left, right: Math.round(Math.min(480, Math.max(330, width * .217))), split: 0 };
}
/** A 4K screen used at its full size would make everything tiny: above 2560 × 1440 the letters and panels grow with the window. */
export const growFor = (w: number, h: number) => Math.max(1, Math.round(Math.min(Math.max(w, h) / 2560, Math.min(w, h) / 1440) * 100) / 100);

type Props = { room: Room; size: { w: number; h: number }; grow: number; wide: boolean; all: boolean; setAll: (v: boolean) => void; showLedger: boolean; onFail: (why: string) => void };

export function Workshop({ room, size, grow, wide, all, setAll, showLedger, onFail }: Props) {
  const wb = useWorkbench()!;
  const every = useHolos(); const quiet = useQuiet();
  // Clean room promises not to look inside: only the games and tools lists stay, everything read from a target goes.
  const deep = wb.readMode === 'deep';
  const lab = useWebLab(deep ? every['case-inspect'] : undefined);
  const holos = useMemo(() => {
    if (!deep) return Object.fromEntries(Object.entries(every).filter(([, h]) => h.data.kind === 'items'));
    return lab.data ? { ...every, 'case-inspect': { ...every['case-inspect'], data: lab.data } } : every;
  }, [every, deep, lab.data]);
  const { plates, active, show, setCommands } = wb;
  const website = !!wb.caseInfo?.path && /^https?:/.test(wb.caseInfo.path);
  const stage = useRef<HTMLDivElement | null>(null); const tags = useRef<HTMLDivElement | null>(null); const names = useRef<HTMLDivElement | null>(null);
  const [scene, setScene] = useState<WorkshopScene | null>(null); const [round, setRound] = useState(0);
  const [picked, setPicked] = useState<{ plate: string; id: string; data?: HoloData } | null>(null); const [lens, setLens] = useState<{ plate: string; cell: number } | null>(null);
  const [dismissed, dismiss] = useState(false);
  const [motion, setMotion] = useState(() => {
    try {
      const saved = localStorage.getItem('filelens-3d-motion');
      if (saved !== null) return saved === 'on';
    } catch { /* A temporary profile may have storage disabled. */ }
    return !matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => { scene?.setMotion(motion); }, [scene, motion]);
  function toggleMotion() {
    setMotion(!motion);
    try { localStorage.setItem('filelens-3d-motion', motion ? 'off' : 'on'); } catch { /* Keep it for this view. */ }
  }
  const [cursor, setCursor] = useState<{data: HoloData; index: number} | null>(null);
  const [apart, setApart] = useState(1);
  const now = useRef({ holos, plates, show, setAll, onFail, commands: wb.commands });
  useEffect(() => { now.current = { holos, plates, show, setAll, onFail, commands: wb.commands }; });

  useEffect(() => {
    let alive = true; let made: WorkshopScene | null = null;
    import('./scene').then(({ WorkshopScene: Scene }) => {
      if (!alive || !stage.current || !tags.current) return;
      made = new Scene(stage.current, tags.current, {
        pick: (plate, id) => { dismiss(false); setPicked(id === null ? null : { plate, id, data: now.current.holos[plate]?.data }); if (id !== null) now.current.holos[plate]?.pick?.(id); },
        choose: (plate) => now.current.show(plate),
        lens: (plate, cell) => setLens({ plate, cell }),
        empty: (plate) => { if (plate === 'open') now.current.commands.find((c) => c.id === 'open')?.run(''); else made?.spin(); },
        // A graphics chip that resets gets a second chance; after that the Normal look takes over.
        lost: () => { if (round < 1) setRound(round + 1); else now.current.onFail('The graphics chip stopped answering.'); },
      });
      made.on2 = (k) => {
        const host = names.current; if (!host) return;
        host.style.opacity = String(k); host.style.visibility = k > 0.05 ? 'visible' : 'hidden'; if (k <= 0.05) return;
        for (const el of host.children) { const at = made!.spotOf((el as HTMLElement).dataset.id!); (el as HTMLElement).style.visibility = at ? 'inherit' : 'hidden'; if (at) (el as HTMLElement).style.transform = `translate(-50%, -50%) translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`; }
      };
      setScene(made);
    }).catch((e: unknown) => { if (alive) now.current.onFail(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; made?.dispose(); setScene(null); };
  }, [round]);

  const ids = plates.map((p) => p.id).join('|');
  useEffect(() => { scene?.setPlates(ids ? ids.split('|') : []); }, [scene, ids]);
  useEffect(() => { for (const id of ids ? ids.split('|') : []) scene?.setData(id, holos[id]?.data ?? emblem(id, website)); }, [scene, ids, holos, website]);
  useEffect(() => { scene?.show(active, all); }, [scene, active, all, ids]);
  // The part of the window the panels leave free for the hologram, in real pixels.
  useEffect(() => {
    const x = (room.gap + room.left) * grow, top = 112 * grow;
    scene?.layout(room.split ? { x: 0, w: size.w, y: top, h: room.split * grow - top } : wide ? { x: 0, w: size.w } : { x, w: Math.max(120, size.w - x - (room.right + room.gap * 2 + 14) * grow) }, wide, grow);
  }, [scene, room, size, grow, wide]);
  useEffect(() => { scene?.rest(quiet); }, [scene, quiet]);

  const holo = holos[active]; const data = holo?.data;
  const sel = picked && picked.plate === active && picked.data === data ? picked.id : null;
  const selected = data?.kind === 'parts' ? data.parts.find(p => p.id === sel) : undefined;
  const activity = holo?.activity;
  // A finished website capture has three views; while a scan runs there is only what the browser shows.
  const webTools = active === 'case-inspect' && activity?.state !== 'working' && data?.kind === 'parts' && data.web && lab.page;
  const resource = data?.kind === 'parts' ? data.display?.resources.find(r => r.id === sel) : undefined;
  useEffect(() => { scene?.indicate(active, activity); }, [scene, active, activity, data, ids]);
  const choose = useCallback((id: string | null) => { dismiss(false); setPicked(id === null ? null : { plate: active, id, data }); scene?.pull(active, id); }, [scene, active, data]);
  useEffect(() => { scene?.pull(active, sel); }, [scene, active, sel, data]);
  // Escape closes the explanation first and then puts the part back. Not while something is being typed.
  useEffect(() => {
    if (!sel || all) return;
    const escape = (e: KeyboardEvent) => { if (e.key !== 'Escape' || e.defaultPrevented || (e.target as Element).closest?.('input, textarea, select')) return; if (selected && !dismissed) dismiss(true); else choose(null); };
    window.addEventListener('keydown', escape); return () => window.removeEventListener('keydown', escape);
  }, [sel, selected, dismissed, all, choose]);
  const selectedIndex = data?.kind === 'parts' ? data.parts.findIndex(p => p.id === sel) : -1;
  const focus = selectedIndex >= 0 ? selectedIndex : cursor && cursor.data === data ? cursor.index : 0;
  useEffect(() => { scene?.focusLayer(active, focus); }, [scene, active, data, focus]);
  const spread = useCallback((v: number) => { setApart(v); scene?.apart(v); }, [scene]);
  const browse = (index: number) => {
    if (data?.kind !== 'parts') return;
    setCursor({data, index}); choose(null);
    if (apart < .6) spread(1);
  };

  useEffect(() => { scene?.apart(apart); }, [scene, active, data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCommands('workshop', [
      { id: 'ws-all', label: 'show all', hint: 'Every plate at once', run: () => setAll(true) },
      { id: 'ws-apart', label: 'take apart', hint: 'Take it apart', run: () => { choose(null); spread(1); } },
      { id: 'ws-together', label: 'put together', hint: 'Put it back together', run: () => { choose(null); spread(0); } },
      { id: 'ws-spin', label: 'spin', hint: 'Turn the hologram around', run: () => scene?.spin() },
      { id: 'ws-reset', label: 'reset view', hint: 'Back to the first view', run: () => { choose(null); setCursor(null); spread(1); scene?.reset(); } },
    ]);
    return () => setCommands('workshop', []);
  }, [setCommands, setAll, scene, choose, spread]);
  useEffect(() => { if (!all) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setAll(false); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [all, setAll]);

  const plate = plates.find((p) => p.id === active); const tabs = wb.tabs[active];
  return (
    <>
      <div className="ws-stage" ref={stage} aria-hidden="true" data-ready={!!scene} />
      <div className="ws-tags" ref={tags} />
      <button className="ws-motion" type="button" role="switch" aria-checked={motion} onClick={toggleMotion}>
        {tr('Motion')}<span aria-hidden="true" />
      </button>
      <div className="ws-names" ref={names} aria-hidden={!all}>
        {plates.map((p) => <button key={p.id} data-id={p.id} type="button" tabIndex={all ? 0 : -1} className={p.id === active ? 'on' : ''} onClick={() => show(p.id)}>{p.title}</button>)}
      </div>
      {!showLedger && (holo && data?.kind !== 'glyph' || !!tabs?.items.length) && <section className="ws-glass ws-left" aria-label={plate?.title}>
        {tabs && tabs.items.length > 0 && <nav className={`ws-subs ${tabs.items.length > 8 ? 'many' : ''}`} aria-label={plate?.title}>
          {tabs.items.map((t) => <button key={t.id} type="button" className={tabs.active === t.id ? 'on' : ''} onClick={() => tabs.select(t.id)}><span>{tr(t.label)}</span>{t.count !== undefined && <small>{t.count}</small>}</button>)}
        </nav>}
        {holo && <About key={active} holo={holo} sel={sel} choose={choose} focus={focus} browse={browse} cell={lens?.plate === active ? lens.cell : null} apart={apart} spread={spread} />}
      </section>}
      {!all && !wide && webTools && <nav className="ws-web-nav" aria-label={tr("Website views")}>
        {([['Layers', tr("Layers")], ['Devices', tr("Devices")], ['Files', tr("Files")]] as [Mode, string][]).map(([m, name]) => <button key={m} type="button" aria-pressed={lab.mode === m} onClick={() => { choose(null); lab.setMode(m); }}>{name}</button>)}
        {lab.pages.length > 1 && lab.mode !== 'Files' && <select aria-label={tr("Captured page")} value={lab.index} onChange={(e) => { choose(null); lab.setIndex(+e.target.value); }}>
          {lab.pages.map((p, i) => <option key={i} value={i}>{i + 1} · {address(p.url)}</option>)}
        </select>}
      </nav>}
      {!all && !wide && activity && (!webTools || activity.state === 'failed') && <div role="status" className={`ws-activity ${webTools ? 'below' : ''}`} data-state={activity.state}>
        {activity.label}{activity.path && <strong>{activity.path}</strong>}{activity.reason && <p>{activity.reason}</p>}
      </div>}
      {!all && !wide && selected && !dismissed && data?.kind === 'parts' && <aside className="ws-explain" aria-live="polite" aria-label={partName(selected)}>
        <button type="button" aria-label={tr("Close")} onClick={() => dismiss(true)}>×</button>
        <strong>{partName(selected)}</strong>
        {/* First what such a thing is for, then what was found in this one. */}
        {!isOwn(selected) && <p>{data.display?.notes[selected.id] ?? (data.web ? explainWebItem(selected.id, selected.name) : explainLayer(selected.name))}</p>}
        {!data.web && <p>{tr(STUFF[selected.stuff].label)} · {say(sizeText(selected.size, selected.unit))}</p>}
        {activity?.details && Object.hasOwn(activity.details, selected.id) && <p>{activity.details[selected.id]}</p>}
        {resource && <ul>{resource.paths.map((path) => <li key={path}>{path}</li>)}</ul>}
      </aside>}
      <Ring all={all} />
    </>
  );
}

/** The facts behind the hologram, and the same choices as buttons for the keyboard. */
function About({ holo, sel, choose, cell, apart, spread, focus, browse }: { focus: number; browse: (index: number) => void; holo: Holo; sel: string | null; choose: (id: string | null) => void; cell: number | null; apart: number; spread: (v: number) => void }) {
  const { data, study } = holo;
  if (data.kind === 'parts') {
    const { parts, display } = data, n = parts.length, layer = parts[focus], part = parts.find((p) => p.id === sel);
    const toggle = (id: string | null) => { if (id === null) browse(focus); else choose(id); };
    if (display?.mode === 'Live') return <p className="ws-small">{tr("What the browser shows now")}</p>;
    if (display) return <>
      <p className="ws-small">{holo.activity?.label}</p>
      {display.lacks && <p className="ws-small">{display.lacks}</p>}
      {display.mode === 'Layers' && display.spec && <Slide value={apart} set={spread} from={tr('Together')} to={tr('Apart')} />}
      <PartList parts={parts} focus={0} sel={sel} choose={choose} kinds={() => ''} />
    </>;
    const start = layerStart(n, focus);
    return <>
      {data.web ? <><p className="ws-small">{holo.activity?.label}</p><p className="ws-count"><b>{n.toLocaleString()}</b> {tr("items")}</p></>
        : <Dial parts={n > 96 ? parts.slice(start, start + LAYER_SPAN) : parts} sel={sel} choose={toggle} total={parts[0]?.unit === 'items' ? parts.reduce((a, p) => a + p.size, 0) : study?.size ?? parts.reduce((a, p) => a + p.size, 0)} />}
      <Slide value={apart} set={spread} from={tr('Together')} to={tr('Apart')} />
      {n > LAYER_SPAN && layer && <div className="ws-layers">
        <div><button type="button" disabled={!focus} aria-label={tr('Previous')} onClick={() => browse(focus - 1)}>‹</button>
          <button type="button" title={partName(layer)} onClick={() => toggle(part ? null : layer.id)}>{focus + 1} / {n} · {partName(layer)}</button>
          <button type="button" disabled={focus === n - 1} aria-label={tr('Next')} onClick={() => browse(focus + 1)}>›</button></div>
        <input type="range" min={0} max={n - 1} step={1} value={focus} aria-label={tr('Sections')} aria-valuetext={partName(layer)} onChange={(e) => browse(+e.target.value)} />
      </div>}
      {part && !data.web && <PartFacts part={part} holo={holo} />}
      <PartList parts={parts} focus={focus} sel={sel} choose={toggle} kinds={data.web ? webKind : undefined} />
      {!data.web && <Legend kinds={parts.map((p) => p.stuff)} />}
    </>;
  }
  if (data.kind === 'xray') {
    return <>
      <p className="ws-lead">{tr('Each bar is a slice of the file, wound outwards from its first byte. Taller means more mixed up inside.')}</p>
      {cell !== null && data.cells[cell] && <Slice holo={holo} data={data} cell={cell} />}
      <Legend kinds={data.cells.map((c) => c.stuff)} />
      {data.sampled && <p className="ws-small">{tr('This file is big, so an evenly spread sample of it was read.')}</p>}
    </>;
  }
  if (data.kind === 'compare') {
    return <>
      <Slide value={apart} set={spread} from={tr('On top of each other')} to={tr('Side by side')} />
      <div className="ws-list">{data.parts.map((p) => <button key={p.id} type="button" className={sel === p.id ? 'on' : ''} onClick={() => choose(sel === p.id ? null : p.id)}><b>{p.name}</b><em><i className="add">+{p.added}</i> <i className="gone">−{p.removed}</i> · {p.same} {tr('unchanged')}</em></button>)}</div>
    </>;
  }
  if (data.kind === 'graph') return <p className="ws-lead">{tr('Click a name in the hologram to open it.')}</p>;
  if (data.kind === 'items') {
    const n = data.items.filter((x) => x.ok).length;
    return <><p className="ws-count"><b>{n}</b> / {data.items.length}</p><div className="ws-list">{data.items.map((x) => <button key={x.id} type="button" className={sel === x.id ? 'on' : ''} onClick={() => { choose(x.id); holo.pick?.(x.id); }}><b><i className={`wb-dot ${x.ok ? '' : 'off'}`} /> {x.label}</b></button>)}</div></>;
  }
  return null;
}

function PartFacts({ part, holo }: { part: HoloPart; holo: Holo }) {
  const s = holo.study; const cells = s && part.offset !== undefined ? s.xray.cells.filter((c) => c.offset >= part.offset! && c.offset < part.offset! + part.size) : [];
  const mix = cells.length ? cells.reduce((a, c) => a + c.mix, 0) / cells.length : null;
  return <div className="ws-info" style={{ '--k': STUFF[part.stuff].color } as React.CSSProperties}>
    <h3>{partName(part)}</h3>
    <dl>
      <dt>{tr('Size')}</dt><dd>{say(sizeText(part.size, part.unit))}</dd>
      {part.unit === 'bytes' && s && <><dt>{tr('Share of the file')}</dt><dd>{(part.size / s.size * 100).toFixed(part.size / s.size < 0.1 ? 1 : 0)}%</dd></>}
      {part.offset !== undefined && <><dt>{tr('Offset')}</dt><dd>0x{part.offset.toString(16)}</dd></>}
      {mix !== null && <><dt>{tr('How mixed up')}</dt><dd>{Math.round(mix * 100)}%</dd></>}
    </dl>
  </div>;
}

function PartList({ parts, focus, sel, choose, kinds }: { parts: HoloPart[]; focus: number; sel: string | null; choose: (id: string | null) => void; kinds?: (p: HoloPart) => string }) {
  // Keep the full list scrollable. Only mount rows near the viewport on large studies.
  const list = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const row = 42;
  const first = parts.length <= 100 ? 0 : Math.max(0, Math.min(parts.length-32, Math.floor(scroll/row)-8));
  const end = parts.length <= 100 ? parts.length : Math.min(parts.length, first+32);
  useEffect(() => {
    const host = list.current;
    if (!host) return;
    const y = focus * row;
    if (y < host.scrollTop || y+row > host.scrollTop + host.clientHeight) host.scrollTop = Math.max(0, y-host.clientHeight/2+row/2);
  }, [focus,parts]);
  return <div className={`ws-list ws-part-list ${kinds ? 'kinds' : ''}`} ref={list} onScroll={e => setScroll(e.currentTarget.scrollTop)}>
    <div style={{paddingTop:first*row,paddingBottom:(parts.length-end)*row}}>
      {parts.slice(first,end).map((p,i) => <button key={p.id} type="button" title={partName(p)}
        style={{ '--k': STUFF[p.stuff].color } as React.CSSProperties} aria-pressed={sel===p.id}
        className={sel === p.id ? 'on' : first+i === focus && parts.length > LAYER_SPAN ? 'near' : ''}
        onClick={() => choose(sel === p.id ? null : p.id)}><b>{partName(p)}</b><em>{kinds ? kinds(p) : say(sizeText(p.size, p.unit))}</em></button>)}
    </div>
  </div>;
}

function Legend({ kinds }: { kinds: Stuff[] }) {
  const have = (Object.keys(STUFF) as Stuff[]).filter((k) => kinds.includes(k));
  return <div className="ws-legend">{have.map((k) => <span key={k} style={{ '--k': STUFF[k].color } as React.CSSProperties}>{tr(STUFF[k].label)}</span>)}</div>;
}

function Slide({ value, set, from, to }: { value: number; set: (v: number) => void; from: string; to: string }) {
  return <label className="ws-slide"><span>{from}</span><span>{to}</span><input type="range" min={0} max={1} step={0.01} value={value} aria-label={`${from} / ${to}`} onChange={(e) => set(Number(e.target.value))} /></label>;
}

/** What the lens is over: where in the file, how mixed, and the bytes themselves. The lens also wanders on by itself, several places
    a second. The box moves on when the bytes of a place are there, so place and bytes always belong together. */
function Slice({ holo, data, cell }: { holo: Holo; data: Extract<HoloData, { kind: 'xray' }>; cell: number }) {
  const read = holo.study?.read; const [seen, setSeen] = useState<Shown & { cell: number }>({ at: -1, text: '', cell: -1 });
  const [ask] = useState(() => inTurn(async (w: { read: Reader; at: number; long: number; cell: number }) => {
    const b = await w.read(w.at, w.long).catch(() => null);
    setSeen({ read: w.read, at: w.at, cell: w.cell, text: [...(b ?? [])].map((x) => x.toString(16).padStart(2, '0')).join(' ') });
  }));
  const at = data.cells[cell].offset;
  useEffect(() => { if (read) void ask({ read, at, long: Math.min(48, data.size - at), cell }); }, [ask, read, at, cell, data.size]);
  const c = data.cells[seen.read === read && data.cells[seen.cell]?.offset === seen.at ? seen.cell : cell];
  const part = data.parts.find((p) => p.offset !== undefined && c.offset >= p.offset && c.offset < p.offset + p.size);
  return <div className="ws-info ws-slice" style={{ '--k': STUFF[c.stuff].color } as React.CSSProperties}>
    <h3>{part ? partName(part) : tr(STUFF[c.stuff].label)}</h3>
    <dl><dt>{tr('Offset')}</dt><dd>0x{c.offset.toString(16)}</dd><dt>{tr('How mixed up')}</dt><dd>{Math.round(c.mix * 100)}%</dd></dl>
    <pre>{shownFor(seen, read, c.offset)}</pre>
  </div>;
}

/** The whole file as a ring, one arc per part. Small parts are drawn a little bigger so they can be clicked. */
function Dial({ parts, sel, choose, total }: { parts: HoloPart[]; sel: string | null; choose: (id: string | null) => void; total: number }) {
  const arcs = useMemo(() => {
    const biggest = parts.reduce((m,p) => Math.max(m,p.size),1);
    const w = parts.map((p) => Math.max(p.size / biggest, 0.06)); const sum = w.reduce((a, b) => a + b, 0);
    return parts.map((p, i) => {
      const before = w.slice(0, i).reduce((a, b) => a + b, 0); const a = before / sum * Math.PI * 2 - Math.PI / 2; const b = a + Math.min(w[i] / sum * Math.PI * 2 * .94, Math.PI * 1.999);
      const at = (t: number) => `${(100 + 80 * Math.cos(t)).toFixed(2)} ${(100 + 80 * Math.sin(t)).toFixed(2)}`;
      return { p, d: `M${at(a)}A80 80 0 ${b - a > Math.PI ? 1 : 0} 1 ${at(b)}` };
    });
  }, [parts]);
  const part = parts.find((p) => p.id === sel); const [n, unit] = sizeText(part?.size ?? total, parts[0]?.unit);
  return <svg className="ws-dial" viewBox="0 0 200 200" aria-hidden="true">
    <circle cx="100" cy="100" r="94" fill="none" stroke="#7fdcff" strokeWidth="1" strokeDasharray="1.5 4.4" /><circle cx="100" cy="100" r="66" fill="none" stroke="#7fdcff" strokeOpacity=".33" />
    {arcs.map(({ p, d }) => <path key={p.id} d={d} fill="none" stroke={STUFF[p.stuff].color} strokeWidth={p.id === sel ? 21 : 12} opacity={sel && p.id !== sel ? 0.45 : 1} onClick={() => choose(sel === p.id ? null : p.id)}><title>{p.name}</title></path>)}
    <text x="100" y="108">{n}</text><text className="u" x="100" y="128">{tr(unit)}</text>
  </svg>;
}

const P = (rx: number, ry: number, a: number) => `${(550 + rx * Math.cos(a)).toFixed(1)} ${(208 - ry * Math.sin(a)).toFixed(1)}`;
const arc = (rx: number, ry: number, a: number, b: number) => `M${P(rx, ry, Math.PI - a)}A${rx} ${ry} 0 0 1 ${P(rx, ry, Math.PI - b)}`;
/** The plates as the top half of a lit ring. The ones that don't fit are one click away in "Show all". */
function Ring({ all }: { all: boolean }) {
  const { plates, active, show } = useWorkbench()!;
  const list = useMemo(() => {
    const rank = (id: string) => { const p = plates.find((x) => x.id === id)!; if (p.group === 'case') return -2 + p.order / 100; if (id === 'compare') return -1; const i = RING_FIRST.indexOf(id); return i < 0 ? 50 : i; };
    const first = plates.map((p) => p.id).sort((a, b) => rank(a) - rank(b)).slice(0, RING_MAX);
    if (!first.includes(active) && plates.some((p) => p.id === active)) first[first.length - 1] = active;
    return plates.map((p, i) => ({ ...p, n: i + 1 })).filter((p) => first.includes(p.id));
  }, [plates, active]);
  const pitch = (Math.PI * 0.93) / Math.max(1, list.length);
  return <nav className="ws-ring" aria-label={tr('Plates')}><svg viewBox="0 0 1100 196">
    <g className="glow">{[arc(545, 203, 0.09, 3.05), arc(362, 109, 0.2, 2.94)].map((d) => <g key={d}><path className="h2" d={d} /><path className="h1" d={d} /><path d={d} /></g>)}{Array.from({ length: 30 }, (_, i) => <path key={i} className="coil" d={arc(557, 211, 0.12 + i * 0.0975, 0.19 + i * 0.0975)} />)}</g>
    {list.map((p, i) => {
      const a = Math.PI * 0.965 - i * pitch; const b = a - pitch + 0.02; const mid = (a + b) / 2; const x = 550 + 453 * Math.cos(mid); const y = 208 - 157 * Math.sin(mid);
      return <g key={p.id} className={`seg ${p.id === active && !all ? 'on' : ''}`} role="button" tabIndex={0} aria-label={p.title} aria-current={p.id === active ? 'page' : undefined} data-id={p.id} onClick={() => show(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(p.id); } }}>
        <path d={`M${P(534, 196, a)}A534 196 0 0 1 ${P(534, 196, b)}L${P(372, 116, b)}A372 116 0 0 0 ${P(372, 116, a)}Z`} />
        <foreignObject x={x - 66} y={y - 30} width={132} height={60}><div className={`seg-in ${p.title.split(/\s+/).some((x) => x.length > 13) ? 'long' : ''}`}><small>{String(p.n).padStart(2, '0')}</small><span>{p.title}</span></div></foreignObject>
      </g>;
    })}
  </svg></nav>;
}
