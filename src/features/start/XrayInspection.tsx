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
import { useEffect, useMemo, useState } from 'react';
import { Card } from '../../components/Card';
import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { DiscReport, DolInfo } from '../../core/gamecube';
import { parseGdi, type GdiTrack } from '../../core/dreamcast';
import type { PspAudio, PspDisc } from '../../core/psp';

type XrayResult = { kind: 'disc'; report: DiscReport } | { kind: 'dol'; program: DolInfo; size: number } | { kind: 'psp'; disc: PspDisc; size: number };

const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;
const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

function xrayEvidence(ref: TargetRef, x: XrayResult): Evidence[] {
  if (x.kind === 'psp') {
    const d = x.disc;
    const out = [makeEvidence(ref, 'xray', `PSP disc: ${d.title}${d.discId ? ` (${d.discId}${d.version ? `, version ${d.version}` : ''})` : ''}, ${d.files.length} files`, 'PARAM.SFO and the ISO 9660 file system')];
    if (d.audio.length) out.push(makeEvidence(ref, 'xray', `${d.audio.length} music/sound tracks: ${[...new Set(d.audio.map((a) => a.codec))].join(', ')}; ${mmss(d.audio.reduce((t, a) => t + a.seconds, 0))} in all`, 'RIFF/WAVE headers of the tracks'));
    return out;
  }
  if (x.kind === 'dol') return [makeEvidence(ref, 'xray', `GameCube/Wii program: ${x.program.sections.filter((s) => s.kind === 'text').length} code and ${x.program.sections.filter((s) => s.kind === 'data').length} data sections, entry ${hex(x.program.entry)}`, 'program header')];
  const r = x.report, h = r.header;
  const out = [makeEvidence(ref, 'xray', `${h.console} disc: ${h.title} (${h.gameId}, ${h.region}, ${h.maker})${h.nkit ? ', NKit image' : ''}`, 'disc header')];
  if (r.banner) out.push(makeEvidence(ref, 'xray', `Banner: ${r.banner.fullName || r.banner.gameName} — ${r.banner.description.replace(/\n/g, ' ')}`, 'opening.bnr'));
  if (r.files.length) out.push(makeEvidence(ref, 'xray', `${r.files.length} files on the disc: ${r.kinds.slice(0, 6).map((k) => `${k.count} .${k.ext}`).join(', ')}`, 'disc file table (FST)'));
  if (r.program) out.push(makeEvidence(ref, 'xray', `Main program: ${mb(r.program.fileSize)}, ${r.program.sections.length} sections, entry ${hex(r.program.entry)}`, 'program header on the disc'));
  if (r.paks?.length) {
    const tot = new Map<string, number>();
    for (const p of r.paks) for (const t of p.contents.byType) tot.set(t.type, (tot.get(t.type) ?? 0) + t.count);
    out.push(makeEvidence(ref, 'xray', `Game data packages: ${[...tot.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${v} ${k}`).join(', ')}`, 'package indexes (.pak)', 'derived'));
  }
  return out;
}

/** X-ray: a game disc (GameCube/Wii) or a GameCube program, read in small pieces; files can be copied off. */
export function XrayInspection({ target, onEvidence, onOpenPath }: { target: TargetRef; onEvidence: (e: Evidence[]) => void; onOpenPath?: (p: string) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [state, setState] = useState<{ loading: boolean; error?: string; x?: XrayResult }>({ loading: true });
  const [showFiles, setShowFiles] = useState(false);
  const [filter, setFilter] = useState('');
  const [extract, setExtract] = useState<{ busy: boolean; text?: string; error?: string; dir?: string }>({ busy: false });

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!api?.xrayRead || !target.path) { setState({ loading: false, error: 'X-ray needs the desktop app and a file on this computer.' }); return; }
      const r = await api.xrayRead(target.path);
      if (!alive) return;
      if (r.ok) { setState({ loading: false, x: r.result }); onEvidence(xrayEvidence(target, r.result)); } else setState({ loading: false, error: r.error });
    })();
    return () => { alive = false; };
    // Read once per target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256]);

  const [rebuild, setRebuild] = useState<{ busy: boolean; stage?: string; error?: string; r?: import('../../../electron/ppcReassemble').PpcRebuildResult }>({ busy: false });
  useEffect(() => api?.onXrayRebuildProgress?.((s) => setRebuild((v) => ({ ...v, stage: s }))), [api]);
  const [mods, setMods] = useState<{ busy: boolean; error?: string; r?: { dir: string; modules: number; identical: number; instructions: number; rawWords: number; notIdentical: string[] } }>({ busy: false });
  const runModules = async () => {
    if (!api?.xrayRebuildModules || !target.path) return;
    setMods({ busy: true }); setRebuild((v) => ({ ...v, stage: undefined }));
    const res = await api.xrayRebuildModules(target.path);
    setMods(res.ok ? { busy: false, r: res.result } : { busy: false, error: res.error });
  };
  const runRebuild = async () => {
    if (!api?.xrayRebuildProgram || !target.path) return;
    setRebuild({ busy: true, stage: 'Starting…' });
    const res = await api.xrayRebuildProgram(target.path);
    setRebuild(res.ok ? { busy: false, r: res.result } : { busy: false, error: res.error });
  };
  const [convert, setConvert] = useState<{ busy: boolean; text?: string; error?: string; skipped?: string[] }>({ busy: false });
  useEffect(() => api?.onXrayConvertProgress?.((p) => setConvert((s) => (s.busy ? { ...s, text: `Converting ${p.done + 1 > p.total ? p.total : p.done + 1} of ${p.total} — ${p.file}` } : s))), [api]);
  const runConvert = async () => {
    if (!api || !target.path) return;
    setConvert({ busy: true, text: 'Starting…' });
    const r = await api.xrayConvert(target.path);
    if (!r.ok) { setConvert({ busy: false, error: r.error }); return; }
    const snd = r.result.converted.filter((c) => c.kind === 'sound').length, vid = r.result.converted.filter((c) => c.kind === 'video').length;
    setConvert({ busy: false, text: `Converted ${snd} sound file(s) to WAV and ${vid} video(s) to MP4, in ${r.result.dir}`, skipped: r.result.skipped.map((s) => `${s.file}: ${s.why}`) });
  };

  useEffect(() => api?.onXrayProgress?.((p) => setExtract((s) => (s.busy ? { ...s, text: `Copying ${p.done} of ${p.total} files (${mb(p.bytes)}) — ${p.file}` } : s))), [api]);

  const files = useMemo(() => {
    if (state.x?.kind !== 'disc') return [];
    const q = filter.trim().toLowerCase();
    return state.x.report.files.filter((f) => !q || f.path.toLowerCase().includes(q));
  }, [state.x, filter]);

  const run = async (which: 'all' | 'program', choose = false) => {
    if (!api || !target.path) return;
    setExtract({ busy: true, text: 'Starting…' });
    const r = await api.xrayExtract(target.path, which, choose);
    if (!r.ok) { setExtract({ busy: false, error: r.error }); return; }
    setExtract({ busy: false, dir: r.result.dir, text: `Copied ${r.result.files} file(s), ${mb(r.result.bytes)}, to ${r.result.dir}` });
    if (which === 'program' && onOpenPath && r.result.written[0]) onOpenPath(r.result.written[0]);
  };

  if (state.loading) return <Card className="p-5"><p className="text-sm text-slate-400">{tr("X-ray is reading the disc…")}</p></Card>;
  if (state.error || !state.x) return <Card className="p-5"><p className="text-sm text-red-300">{state.error}</p></Card>;

  const btn = 'rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700 disabled:opacity-40';
  const section = (title: string, children: React.ReactNode, note?: string) => (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
      {note && <p className="mt-1 text-xs text-slate-400">{note}</p>}
      <div className="mt-3">{children}</div>
    </Card>
  );
  const programTable = (p: DolInfo) => (
    <table className="w-full text-xs">
      <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Section")}</th><th className="pr-3">{tr("Loads at")}</th><th className="pr-3">{tr("Size")}</th><th>{tr("Place in the file")}</th></tr></thead>
      <tbody>{p.sections.map((s) => <tr key={`${s.kind}${s.index}`} className="border-t border-slate-800 text-slate-200"><td className="py-1 pr-3">{s.kind === 'text' ? tr("code") : tr("data")} {s.index}</td><td className="pr-3 font-mono">{hex(s.address)}</td><td className="pr-3">{mb(s.size)}</td><td className="font-mono">{hex(s.fileOffset)}</td></tr>)}</tbody>
    </table>
  );

  const rebuildPanel = (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{tr("X-ray — rebuild the main program from source")}</h3>
      <p className="mt-1 text-xs text-slate-400">{tr("File Lens turns the game's main program into PowerPC (Gekko) assembly source with a label at every branch target, assembles and links it at the original addresses, and compares the rebuilt program with the original word by word. Needs the PowerPC tools (binutils-powerpc-linux-gnu). The source goes into a folder next to the file.")}</p>
      <button className="mt-3 rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700 disabled:opacity-40" disabled={rebuild.busy} onClick={runRebuild}>{rebuild.busy ? tr("Rebuilding…") : tr("Rebuild the main program from source")}</button>
      {state.x?.kind === 'disc' && state.x.report.files.some((f) => /\.rel$/i.test(f.path)) && (
        <button className="ml-2 mt-3 rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700 disabled:opacity-40" disabled={mods.busy || rebuild.busy} onClick={runModules}>{mods.busy ? tr("Rebuilding modules…") : `Rebuild the ${state.x.report.files.filter((f) => /\.rel$/i.test(f.path)).length} program modules (.rel) from source`}</button>
      )}
      {(rebuild.busy || mods.busy) && rebuild.stage && <span className="ml-3 text-xs text-amber-300">{rebuild.stage}</span>}
      {mods.error && <p className="mt-2 text-xs text-red-300">{mods.error}</p>}
      {mods.r && (
        <div className="mt-3 space-y-1 text-xs text-slate-200">
          <p className={mods.r.identical === mods.r.modules ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>{mods.r.identical}{" " + tr("of") + " "}{mods.r.modules}{" " + tr("program modules rebuilt identical to the original, byte for byte.")}</p>
          <p>{mods.r.instructions.toLocaleString()}{" " + tr("instructions ·") + " "}{mods.r.rawWords}{" " + tr("words kept as raw words · source in") + " "}<span className="font-mono">{mods.r.dir}</span></p>
          {mods.r.notIdentical.length > 0 && <ul className="text-amber-300">{mods.r.notIdentical.slice(0, 20).map((s) => <li key={s}>{s}</li>)}</ul>}
        </div>
      )}
      {rebuild.error && <p className="mt-2 text-xs text-red-300">{rebuild.error}</p>}
      {rebuild.r && (
        <div className="mt-3 space-y-1 text-xs text-slate-200">
          <p className={rebuild.r.identical ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>{rebuild.r.identical ? tr("Rebuilt program is identical to the original, byte for byte (same SHA-256).") : rebuild.r.assembled ? `Rebuilt program differs in ${rebuild.r.differingWords} word(s).` : `Not rebuilt. ${rebuild.r.note ?? ''}`}</p>
          <p>{rebuild.r.instructions.toLocaleString()}{" " + tr("instructions ·") + " "}{rebuild.r.labels.toLocaleString()}{" " + tr("labels ·") + " "}{rebuild.r.sections}{" " + tr("sections ·") + " "}{rebuild.r.rawWords + rebuild.r.rejectedByAssembler}{" " + tr("words kept as raw words ·") + " "}{rebuild.r.seconds} s</p>
          <p className="font-mono text-slate-400">{tr("original") + " "}{rebuild.r.originalSha256}{rebuild.r.rebuiltSha256 ? <><br />rebuilt&nbsp; {rebuild.r.rebuiltSha256}</> : null}</p>
          <p>{tr("Folder:") + " "}<span className="font-mono">{rebuild.r.dir}</span>{" " + tr("(main.s, main.ld, build.sh, rebuilt.dol)")}</p>
        </div>
      )}
    </Card>
  );

  if (state.x.kind === 'dol') {
    const p = state.x.program;
    return <div className="space-y-4">{rebuildPanel}{section('X-ray — GameCube/Wii program', programTable(p), `PowerPC program, ${mb(state.x.size)}. Starts at ${hex(p.entry)}. Uninitialised data: ${mb(p.bssSize)} at ${hex(p.bssAddress)}. The code view below lists its functions.`)}</div>;
  }

  if (state.x.kind === 'psp') return <PspXray disc={state.x.disc} size={state.x.size} btn={btn} section={section} />;

  const r = state.x.report, h = r.header;
  const totals = new Map<string, { count: number; what: string }>();
  for (const pk of r.paks ?? []) for (const t of pk.contents.byType) { const g = totals.get(t.type) ?? { count: 0, what: t.what }; g.count += t.count; totals.set(t.type, g); }

  return (
    <div className="space-y-4">
      {section(`X-ray — ${h.title}`, (
        <div className="space-y-2 text-xs text-slate-200">
          {r.banner && <p><span className="text-slate-400">{tr("Banner:")}</span> <b>{r.banner.fullName || r.banner.gameName}</b> · {r.banner.fullCompany || r.banner.company}<br /><span className="whitespace-pre-line text-slate-300">{r.banner.description}</span></p>}
          <p>{h.console}{" " + tr("disc · game ID") + " "}<b>{h.gameId}</b> · {h.region} · {h.maker}{" " + tr("· disc") + " "}{h.discNumber}{h.version ? `, version ${h.version}` : ''} · {mb(r.size)}{h.nkit ? " " + tr("· NKit image") : ''}</p>
          {r.notes.map((n, i) => <p key={i} className="text-slate-400">{n}</p>)}
          {h.console === 'GameCube' && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button className={btn} disabled={extract.busy} onClick={() => run('all')}>{tr("Extract all files")}</button>
              <button className={btn} disabled={extract.busy} onClick={() => run('all', true)}>{tr("Extract all files to…")}</button>
              {r.program && <button className={btn} disabled={extract.busy} onClick={() => run('program')}>{tr("Open the main program in the code view")}</button>}
              {extract.text && <span className={extract.busy ? 'text-amber-300' : 'text-emerald-300'}>{extract.text}</span>}
              {extract.error && <span className="text-red-300">{extract.error}</span>}
            </div>
          )}
          {h.console === 'GameCube' && (
            <div className="flex flex-wrap items-center gap-2">
              <button className={btn} disabled={convert.busy || extract.busy} onClick={runConvert} title={tr("After extracting: sound (.dsp) to WAV, videos (.thp) to MP4, into a separate folder")}>{tr("Convert to easier formats (sound → WAV, video → MP4)")}</button>
              {convert.text && <span className={convert.busy ? 'text-amber-300' : 'text-emerald-300'}>{convert.text}</span>}
              {convert.error && <span className="text-red-300">{convert.error}</span>}
              {!!convert.skipped?.length && <details className="w-full text-slate-400"><summary>{convert.skipped.length}{" " + tr("file(s) not converted")}</summary><ul>{convert.skipped.slice(0, 50).map((s) => <li key={s}>{s}</li>)}</ul></details>}
            </div>
          )}
        </div>
      ), 'Read from the disc in small pieces (header, file table, package indexes); the disc is never loaded whole.')}

      {r.kinds.length > 0 && section(`What the game is made of — ${r.files.length} files`, (
        <table className="w-full text-xs">
          <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Type")}</th><th className="pr-3">{tr("Files")}</th><th className="pr-3">{tr("Size")}</th><th>{tr("What it is")}</th></tr></thead>
          <tbody>{r.kinds.map((k) => <tr key={k.ext} className="border-t border-slate-800 text-slate-200"><td className="py-1 pr-3 font-mono">.{k.ext}</td><td className="pr-3">{k.count}</td><td className="pr-3">{mb(k.bytes)}</td><td className="text-slate-300">{k.what || (k.ext === 'dol' ? 'the main program (PowerPC)' : '')}</td></tr>)}</tbody>
        </table>
      ))}

      {totals.size > 0 && section(`Inside the game's data packages — ${r.paks!.length} packages, ${[...totals.values()].reduce((s, g) => s + g.count, 0).toLocaleString()} resources`, (
        <>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Resource")}</th><th className="pr-3">{tr("Count")}</th><th>{tr("What it is")}</th></tr></thead>
            <tbody>{[...totals.entries()].sort((a, b) => b[1].count - a[1].count).map(([type, g]) => <tr key={type} className="border-t border-slate-800 text-slate-200"><td className="py-1 pr-3 font-mono">{type}</td><td className="pr-3">{g.count.toLocaleString()}</td><td className="text-slate-300">{g.what}</td></tr>)}</tbody>
          </table>
          <details className="mt-3 text-xs text-slate-300"><summary className="cursor-pointer text-slate-400">{tr("Per package")}</summary>
            <ul className="mt-2 space-y-1">{r.paks!.map((p) => <li key={p.path}><span className="font-mono">{p.path}</span> — {mb(p.size)}, {p.contents.resources.toLocaleString()}{" " + tr("resources")}{p.contents.named.length ? ` · named: ${p.contents.named.slice(0, 4).map((n) => n.name).join(', ')}${p.contents.named.length > 4 ? '…' : ''}` : ''}</li>)}</ul>
          </details>
        </>
      ), 'From each package\'s index (Retro Studios package format, Metroid Prime 1–2).')}

      {r.program && h.console === 'GameCube' && rebuildPanel}
      {r.program && section('Main program', programTable(r.program), `PowerPC program on the disc, ${mb(r.program.fileSize)}, starts at ${hex(r.program.entry)}.`)}

      {r.files.length > 0 && section('Every file on the disc', (
        <>
          <div className="flex items-center gap-2">
            <button className={btn} onClick={() => setShowFiles((v) => !v)}>{showFiles ? tr("Hide the list") : `Show all ${r.files.length} files`}</button>
            {showFiles && <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={tr("Filter by name")} className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-slate-100" />}
          </div>
          {showFiles && (
            <table className="mt-3 w-full text-xs">
              <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Path")}</th><th className="pr-3">{tr("Size")}</th><th>{tr("Place on the disc")}</th></tr></thead>
              <tbody>{files.slice(0, 2000).map((f) => <tr key={f.path} className="border-t border-slate-800 text-slate-200"><td className="py-1 pr-3 font-mono">{f.path}</td><td className="pr-3">{mb(f.size)}</td><td className="font-mono">{hex(f.offset)}</td></tr>)}</tbody>
            </table>
          )}
        </>
      ))}
    </div>
  );
}

/** X-ray for a PSP disc: the game's settings, its music and sound tracks (format, length, room for a replacement), and every file. */
function PspXray({ disc: d, size, btn, section }: { disc: PspDisc; size: number; btn: string; section: (t: string, c: React.ReactNode, n?: string) => React.ReactNode }) {
  const [showFiles, setShowFiles] = useState(false);
  const [filter, setFilter] = useState('');
  const folders = new Map<string, PspAudio[]>();
  for (const a of d.audio) { const f = a.path.replace(/\/[^/]*$/, ''); folders.set(f, [...(folders.get(f) ?? []), a]); }
  const music = [...folders.entries()].sort((a, b) => b[1].reduce((t, x) => t + x.seconds, 0) - a[1].reduce((t, x) => t + x.seconds, 0));
  const files = d.files.filter((f) => !filter.trim() || f.path.toLowerCase().includes(filter.trim().toLowerCase()));
  const codecs = [...new Set(d.audio.map((a) => a.codec))];
  return (
    <div className="space-y-4">
      {section(`X-ray — ${d.title}`, (
        <div className="space-y-1 text-xs text-slate-200">
          <p>{tr("PSP disc ·") + " "}{d.discId && <>{tr("disc ID") + " "}<b>{d.discId}</b> · </>}{d.version && <>{tr("version") + " "}{d.version} · </>}{d.params.firmware && <>{tr("needs system software") + " "}{String(d.params.firmware)} · </>}{mb(size)} · {d.files.length}{" " + tr("files")}</p>
          <p>{tr("Main program:") + " "}{d.boot.plain ? <>{tr("an unencrypted copy is on the disc (")}<span className="font-mono">{d.boot.plain}</span>{tr(", MIPS code), so its code can be read.")}</> : d.boot.encrypted ? tr("encrypted (EBOOT.BIN); no unencrypted copy on the disc.") : tr("not found.")}</p>
        </div>
      ), 'Read from the disc in small pieces (settings file and file table); the disc is never loaded whole.')}

      {music.length > 0 && section(`Music and sound — ${d.audio.length} tracks, ${mmss(d.audio.reduce((t, a) => t + a.seconds, 0))} in all`, (
        <div className="space-y-4">
          {music.map(([folder, tracks]) => (
            <div key={folder}>
              <p className="text-xs font-semibold text-slate-300"><span className="font-mono">{folder}/</span> — {tracks.length}{" " + tr("tracks,") + " "}{mmss(tracks.reduce((t, a) => t + a.seconds, 0))}</p>
              <table className="mt-1 w-full text-xs">
                <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Track (file)")}</th><th className="pr-3">{tr("Format")}</th><th className="pr-3">{tr("Length")}</th><th className="pr-3">{tr("Size")}</th><th title={tr("How long a replacement can be at the same bit rate without moving other files on the disc")}>{tr("Longest replacement")}</th></tr></thead>
                <tbody>{tracks.map((a) => (
                  <tr key={a.path} className="border-t border-slate-800 text-slate-200">
                    <td className="py-1 pr-3 font-mono">{a.path.split('/').pop()}</td>
                    <td className="pr-3">{a.codec}, {a.kbps}{" " + tr("kbps,") + " "}{a.channels === 2 ? tr("stereo") : a.channels === 1 ? tr("mono") : `${a.channels} ch`}, {(a.sampleRate / 1000).toFixed(1)}{" " + tr("kHz")}</td>
                    <td className="pr-3">{mmss(a.seconds)}</td><td className="pr-3">{mb(a.size)}</td>
                    <td>{mmss(a.roomSeconds)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ))}
          <div className="rounded border border-slate-700 p-3 text-xs text-slate-200">
            <p className="font-semibold text-slate-100">{tr("How to put your own track in place of one of these")}</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>{tr("Make your edit or remix and save it as a WAV file:") + " "}{[...new Set(d.audio.map((a) => `${(a.sampleRate / 1000).toFixed(1)} kHz`))].join(' / ')}, {d.audio.every((a) => a.channels === 2) ? tr("stereo") : tr("the same channels as the track it replaces")}.</li>
              <li>{tr("Keep it no longer than the track's") + " "}<b>{tr("Longest replacement")}</b>{" " + tr("time above. Longer tracks need the disc rebuilt with more room (not available yet).")}</li>
              <li>{tr("Convert it to the game's format (")}{codecs.join(', ')}). {codecs.includes('ATRAC3plus') ? <>{tr("ATRAC3plus is made with Sony's PSP sound tool (at3tool), which is not freely available. The free encoder atracdenc makes ATRAC3, a related format; whether this game plays ATRAC3 in an ATRAC3plus slot has not been tested yet.")}</> : null}</li>
              <li>{tr("Put it into a copy of the disc, then play the copy in the PSP emulator (PPSSPP). The original disc image is never changed.") + " "}<span className="text-amber-300">{tr("Putting a track into a disc copy from this screen is not available yet; it comes next.")}</span></li>
            </ol>
          </div>
        </div>
      ), 'From each track\'s own header. The game shows its song titles from its own data; the file names are listed here.')}

      {section(`What the game is made of — ${d.files.length} files`, (
        <table className="w-full text-xs">
          <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Type")}</th><th className="pr-3">{tr("Files")}</th><th className="pr-3">{tr("Size")}</th><th>{tr("What it is")}</th></tr></thead>
          <tbody>{d.kinds.map((k) => <tr key={k.ext} className="border-t border-slate-800 text-slate-200"><td className="py-1 pr-3 font-mono">.{k.ext}</td><td className="pr-3">{k.count}</td><td className="pr-3">{mb(k.bytes)}</td><td className="text-slate-300">{k.what}</td></tr>)}</tbody>
        </table>
      ))}

      {section('Every file on the disc', (
        <>
          <div className="flex items-center gap-2">
            <button className={btn} onClick={() => setShowFiles((v) => !v)}>{showFiles ? tr("Hide the list") : `Show all ${d.files.length} files`}</button>
            {showFiles && <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={tr("Filter by name")} className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-slate-100" />}
          </div>
          {showFiles && (
            <table className="mt-3 w-full text-xs">
              <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Path")}</th><th className="pr-3">{tr("Size")}</th><th>{tr("Place on the disc")}</th></tr></thead>
              <tbody>{files.slice(0, 2000).map((f) => <tr key={f.path} className="border-t border-slate-800 text-slate-200"><td className="py-1 pr-3 font-mono">{f.path}</td><td className="pr-3">{mb(f.size)}</td><td className="font-mono">{hex(f.offset)}</td></tr>)}</tbody>
            </table>
          )}
        </>
      ))}
    </div>
  );
}

/** X-ray for a game cartridge: rebuild it as assembly source that assembles back to the same cartridge. */
export function RomReassemble({ target, consoleName }: { target: TargetRef; consoleName: string }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const [s, setS] = useState<{ busy: boolean; error?: string; r?: import('../../../electron/reassembleRom').ReassembleResult }>({ busy: false });
  const go = async () => {
    if (!api?.romReassemble || !target.path) return;
    setS({ busy: true });
    const res = await api.romReassemble(target.path);
    setS(res.ok ? { busy: false, r: res.result } : { busy: false, error: res.error });
  };
  const r = s.r;
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{tr("X-ray — rebuild the game as source code")}</h3>
      <p className="mt-1 text-xs text-slate-400">{tr("File Lens follows the") + " "}{consoleName}{" " + tr("program from where it starts, separates code from data, writes assembly source (ca65) for the whole cartridge, assembles it and compares the result with the original byte for byte. The source goes into a folder next to the cartridge.")}</p>
      {consoleName === 'Atari 5200'
        ? <button className="mt-3 rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700 disabled:opacity-40" disabled={s.busy} onClick={go}>{s.busy ? tr("Reassembling…") : tr("Reassemble into source code")}</button>
        : <p className="mt-3 text-xs text-amber-300">{tr("Reassembling is available for Atari 5200 cartridges so far;") + " "}{consoleName}{" " + tr("comes next.")}</p>}
      {s.error && <p className="mt-2 text-xs text-red-300">{s.error}</p>}
      {r && (
        <div className="mt-3 space-y-1 text-xs text-slate-200">
          <p className={r.identical ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>
            {r.identical ? tr("Rebuilt cartridge is identical to the original, byte for byte (same SHA-256).") : r.assembled ? `Rebuilt cartridge differs in ${r.differingBytes} byte(s).` : `Source written; not assembled. ${r.note ?? ''}`}
          </p>
          <p>{r.instructions.toLocaleString()}{" " + tr("instructions in") + " "}{r.functions}{" " + tr("routines ·") + " "}{r.codeBytes.toLocaleString()}{" " + tr("bytes of code,") + " "}{r.dataBytes.toLocaleString()}{" " + tr("bytes of data (graphics, tables, text) · memory layout:") + " "}{r.layout}</p>
          <p className="font-mono text-slate-400">{tr("original") + " "}{r.originalSha256}{r.rebuiltSha256 ? <><br />rebuilt&nbsp; {r.rebuiltSha256}</> : null}</p>
          <p>{tr("Folder:") + " "}<span className="font-mono">{r.dir}</span> ({r.assembled ? tr("game.s, game.cfg, build.sh, rebuilt.a52") : tr("game.s, game.cfg, build.sh")})</p>
          {!r.assembled && r.olderRebuilt && <p className="text-amber-300">{tr("The rebuilt.a52 in this folder is from an earlier run, not from this one.")}</p>}
        </div>
      )}
    </Card>
  );
}

/**
 * X-ray for a Sega Dreamcast disc: the .gdi track list (every track, with the data tracks openable) or a data
 * track's boot header. Reading the disc's own files (and its main program) is not done yet, and the plate says so.
 */
export function DreamcastXray({ target, kind, facts, onOpenPath }: { target: TargetRef; kind: 'dc-gdi' | 'dc-track'; facts: Array<{ label: string; value: string }>; onOpenPath?: (p: string) => void }) {
  const api = typeof window !== 'undefined' ? window.electron : undefined;
  const readable = kind === 'dc-gdi' && !!api?.targetInspectPath && !!target.path;
  const [read, setTracks] = useState<GdiTrack[] | null | undefined>(undefined);
  const tracks = readable ? read : null;
  useEffect(() => {
    if (!readable || !api?.targetInspectPath || !target.path) return;
    let alive = true;
    void api.targetInspectPath(target.path).then((r) => { if (alive) setTracks(r.ok && r.result.kind === 'file' ? parseGdi(new TextDecoder().decode(new Uint8Array(r.result.head))) : null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sha256, readable]);
  const folder = target.path ? target.path.replace(/[/\\][^/\\]*$/, '') : '';
  const sep = target.path?.includes('\\') && !target.path.includes('/') ? '\\' : '/';
  const btn = 'rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700 disabled:opacity-40';
  const fact = (l: string) => facts.find((f) => f.label === l)?.value;
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-100">{kind === 'dc-gdi' ? tr("X-ray — Sega Dreamcast disc (track list)") : `X-ray — ${fact('Game') || 'Sega Dreamcast disc track'}`}</h3>
      {kind === 'dc-gdi' && (
        <>
          <p className="mt-1 text-xs text-slate-400">{tr("Every track of the disc, each in its own file beside this list. The game is on the data tracks; open the one that starts at sector 45000 (usually Track 03) to see the game's boot header.")}</p>
          {tracks === undefined && <p className="mt-2 text-xs text-slate-400">{tr("Reading the track list…")}</p>}
          {tracks === null && <p className="mt-2 text-xs text-red-300">{tr("The track list could not be read.")}</p>}
          {tracks && (
            <table className="mt-3 w-full text-xs">
              <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">{tr("Track")}</th><th className="pr-3">{tr("Type")}</th><th className="pr-3">{tr("Starts at sector")}</th><th className="pr-3">{tr("File")}</th><th /></tr></thead>
              <tbody>{tracks.map((t) => (
                <tr key={t.number} className="border-t border-slate-800 text-slate-200">
                  <td className="py-1 pr-3">{t.number}</td><td className="pr-3">{t.type === 'data' ? tr("data") : tr("audio")}</td><td className="pr-3 font-mono">{t.startSector}</td><td className="pr-3 font-mono">{t.file}</td>
                  <td>{t.type === 'data' && onOpenPath && folder && <button className={btn} onClick={() => onOpenPath(`${folder}${sep}${t.file}`)}>{tr("Open this track")}</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
      {kind === 'dc-track' && (
        <p className="mt-1 text-xs text-slate-200">
          {[fact('Publisher'), fact('Product number') && `product ${fact('Product number')}`, fact('Version') && `version ${fact('Version')}`, fact('Release date'), fact('Regions')].filter(Boolean).join(' · ')}
          {fact('Main program') ? <><br />{tr("Main program on the disc:") + " "}<span className="font-mono">{fact('Main program')}</span>{" " + tr("(Hitachi SH-4 code)")}</> : null}
        </p>
      )}
      <p className="mt-3 text-xs text-amber-300">{tr("Reading the files on a Dreamcast disc (and opening its main program in the code view) is not available yet; Sega Dreamcast comes next.")}</p>
    </Card>
  );
}
