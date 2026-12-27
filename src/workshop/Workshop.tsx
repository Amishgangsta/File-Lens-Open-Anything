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
import { tr } from '../locales/ui';
import { useWorkbench } from '../app/Workbench';
import type { WorkshopScene } from './scene';
import { shownFor, useHolos, useQuiet, type Holo, type Shown } from './holo';
import { sizeText, STUFF, type Glyph, type HoloData, type HoloPart, type Stuff } from './model';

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
const partName = (p: HoloPart) => (OWN.has(p.id) || p.id.startsWith('@') ? tr(p.name) : p.name);
const say = ([n, unit]: [string, string]) => `${n} ${tr(unit)}`;

export type Room = { left: number; right: number; gap: number };
export function roomFor(width: number): Room {
  return { gap: 16, left: Math.round(Math.min(280, Math.max(206, width * 0.19))), right: Math.round(Math.min(720, Math.max(400, width * 0.4))) };
}

type Props = { room: Room; width: number; wide: boolean; all: boolean; setAll: (v: boolean) => void; showLedger: boolean; onFail: (why: string) => void };

export function Workshop({ room, width, wide, all, setAll, showLedger, onFail }: Props) {
  const wb = useWorkbench()!;
  const every = useHolos(); const quiet = useQuiet();
  // Clean room promises not to look inside: only the games and tools lists stay, everything read from a target goes.
  const deep = wb.readMode === 'deep';
  const holos = useMemo(() => (deep ? every : Object.fromEntries(Object.entries(every).filter(([, h]) => h.data.kind === 'items'))), [every, deep]);
  const { plates, active, show, setCommands } = wb;
  const website = !!wb.caseInfo?.path && /^https?:/.test(wb.caseInfo.path);
  const stage = useRef<HTMLDivElement | null>(null); const tags = useRef<HTMLDivElement | null>(null); const names = useRef<HTMLDivElement | null>(null);
  const [scene, setScene] = useState<WorkshopScene | null>(null); const [round, setRound] = useState(0);
  const [picked, setPicked] = useState<{ plate: string; id: string } | null>(null); const [lens, setLens] = useState<{ plate: string; cell: number } | null>(null);
  const [apart, setApart] = useState(1);
  const now = useRef({ holos, plates, show, setAll, onFail, commands: wb.commands });
  useEffect(() => { now.current = { holos, plates, show, setAll, onFail, commands: wb.commands }; });

  useEffect(() => {
    let alive = true; let made: WorkshopScene | null = null;
    import('./scene').then(({ WorkshopScene: Scene }) => {
      if (!alive || !stage.current || !tags.current) return;
      made = new Scene(stage.current, tags.current, {
        pick: (plate, id) => { setPicked(id === null ? null : { plate, id }); if (id !== null) now.current.holos[plate]?.pick?.(id); },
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
  useEffect(() => { const x = room.gap + room.left; scene?.layout(wide ? { x: 0, w: width } : { x, w: Math.max(120, width - x - room.right - room.gap * 2 - 14) }, wide); }, [scene, room, width, wide]);
  useEffect(() => { scene?.rest(quiet); }, [scene, quiet]);

  const holo = holos[active]; const data = holo?.data;
  const sel = picked && picked.plate === active ? picked.id : null;
  const choose = useCallback((id: string | null) => { setPicked(id === null ? null : { plate: active, id }); scene?.pull(active, id); }, [scene, active]);
  useEffect(() => { scene?.pull(active, sel); }, [scene, active, sel, data]);
  const spread = useCallback((v: number) => { setApart(v); scene?.apart(v); }, [scene]);
  useEffect(() => { scene?.apart(apart); }, [scene, active, data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCommands('workshop', [
      { id: 'ws-all', label: 'show all', hint: 'Every plate at once', run: () => setAll(true) },
      { id: 'ws-apart', label: 'take apart', hint: 'Take it apart', run: () => { choose(null); spread(1); } },
      { id: 'ws-together', label: 'put together', hint: 'Put it back together', run: () => { choose(null); spread(0); } },
      { id: 'ws-spin', label: 'spin', hint: 'Turn the hologram around', run: () => scene?.spin() },
      { id: 'ws-reset', label: 'reset view', hint: 'Back to the first view', run: () => { choose(null); scene?.reset(); } },
    ]);
    return () => setCommands('workshop', []);
  }, [setCommands, setAll, scene, choose, spread]);
  useEffect(() => { if (!all) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setAll(false); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [all, setAll]);

  const plate = plates.find((p) => p.id === active); const tabs = wb.tabs[active];
  return (
    <>
      <div className="ws-stage" ref={stage} aria-hidden="true" data-ready={!!scene} />
      <div className="ws-tags" ref={tags} />
      <div className="ws-names" ref={names} aria-hidden={!all}>
        {plates.map((p) => <button key={p.id} data-id={p.id} type="button" tabIndex={all ? 0 : -1} className={p.id === active ? 'on' : ''} onClick={() => show(p.id)}>{p.title}</button>)}
      </div>
      {!showLedger && (holo && data?.kind !== 'glyph' || !!tabs?.items.length) && <section className="ws-glass ws-left" aria-label={plate?.title}>
        {tabs && tabs.items.length > 0 && <nav className="ws-subs" aria-label={plate?.title}>
          {tabs.items.map((t) => <button key={t.id} type="button" className={tabs.active === t.id ? 'on' : ''} onClick={() => tabs.select(t.id)}><span>{tr(t.label)}</span>{t.count !== undefined && <small>{t.count}</small>}</button>)}
        </nav>}
        {holo && <About key={active} holo={holo} sel={sel} choose={choose} cell={lens?.plate === active ? lens.cell : null} apart={apart} spread={spread} />}
      </section>}
      <Ring all={all} />
    </>
  );
}

/** The facts behind the hologram, and the same choices as buttons for the keyboard. */
function About({ holo, sel, choose, cell, apart, spread }: { holo: Holo; sel: string | null; choose: (id: string | null) => void; cell: number | null; apart: number; spread: (v: number) => void }) {
  const { data, study } = holo;
  if (data.kind === 'parts') {
    const part = data.parts.find((p) => p.id === sel);
    return <>
      <Dial parts={data.parts} sel={sel} choose={choose} total={data.parts[0]?.unit === 'items' ? data.parts.reduce((a, p) => a + p.size, 0) : study?.size ?? data.parts.reduce((a, p) => a + p.size, 0)} />
      <Slide value={apart} set={spread} from={tr('Together')} to={tr('Apart')} />
      {part && <PartFacts part={part} holo={holo} />}
      <PartList parts={data.parts} sel={sel} choose={choose} />
      <Legend kinds={data.parts.map((p) => p.stuff)} />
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

function PartList({ parts, sel, choose }: { parts: HoloPart[]; sel: string | null; choose: (id: string | null) => void }) {
  return <div className="ws-list">{parts.map((p) => <button key={p.id} type="button" style={{ '--k': STUFF[p.stuff].color } as React.CSSProperties} className={sel === p.id ? 'on' : ''} onClick={() => choose(sel === p.id ? null : p.id)}><b>{partName(p)}</b><em>{say(sizeText(p.size, p.unit))}</em></button>)}</div>;
}

function Legend({ kinds }: { kinds: Stuff[] }) {
  const have = (Object.keys(STUFF) as Stuff[]).filter((k) => kinds.includes(k));
  return <div className="ws-legend">{have.map((k) => <span key={k} style={{ '--k': STUFF[k].color } as React.CSSProperties}>{tr(STUFF[k].label)}</span>)}</div>;
}

function Slide({ value, set, from, to }: { value: number; set: (v: number) => void; from: string; to: string }) {
  return <label className="ws-slide"><span>{from}</span><span>{to}</span><input type="range" min={0} max={1} step={0.01} value={value} aria-label={`${from} / ${to}`} onChange={(e) => set(Number(e.target.value))} /></label>;
}

/** What the lens is over: where in the file, how mixed, and the bytes themselves. */
function Slice({ holo, data, cell }: { holo: Holo; data: Extract<HoloData, { kind: 'xray' }>; cell: number }) {
  const c = data.cells[cell]; const read = holo.study?.read; const [hex, setHex] = useState<Shown>({ at: -1, text: '' });
  useEffect(() => {
    if (!read) return; let alive = true;
    const t = setTimeout(() => { void read(c.offset, Math.min(48, data.size - c.offset)).catch(() => null).then((b) => { if (alive) setHex({ read, at: c.offset, text: [...(b ?? [])].map((x) => x.toString(16).padStart(2, '0')).join(' ') }); }); }, 120);
    return () => { alive = false; clearTimeout(t); };
  }, [read, c.offset, data.size]);
  const part = data.parts.find((p) => p.offset !== undefined && c.offset >= p.offset && c.offset < p.offset + p.size);
  return <div className="ws-info ws-slice" style={{ '--k': STUFF[c.stuff].color } as React.CSSProperties}>
    <h3>{part ? partName(part) : tr(STUFF[c.stuff].label)}</h3>
    <dl><dt>{tr('Offset')}</dt><dd>0x{c.offset.toString(16)}</dd><dt>{tr('How mixed up')}</dt><dd>{Math.round(c.mix * 100)}%</dd></dl>
    <pre>{shownFor(hex, read, c.offset)}</pre>
  </div>;
}

/** The whole file as a ring, one arc per part. Small parts are drawn a little bigger so they can be clicked. */
function Dial({ parts, sel, choose, total }: { parts: HoloPart[]; sel: string | null; choose: (id: string | null) => void; total: number }) {
  const arcs = useMemo(() => {
    const w = parts.map((p) => Math.max(p.size / Math.max(1, ...parts.map((x) => x.size)), 0.06)); const sum = w.reduce((a, b) => a + b, 0);
    return parts.map((p, i) => {
      const before = w.slice(0, i).reduce((a, b) => a + b, 0); const a = before / sum * Math.PI * 2 - Math.PI / 2; const b = a + Math.min(w[i] / sum * Math.PI * 2 - 0.05, Math.PI * 1.999);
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
