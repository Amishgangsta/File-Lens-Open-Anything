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
import { currentLanguage, tr } from '../locales/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useHolo, useStudy } from '../workshop/holo';
import type { HoloData } from '../workshop/model';
import { ApkLensPage } from '../features/apk-lens/ApkLensPage';
import { StartPage } from '../features/start/StartPage';
import { GamesPlate } from '../features/games/GamesPlate';
import { Card } from '../components/Card';
import { MarkdownView } from '../components/MarkdownView';
import deGuide from '../../docs/README.de.md?raw';
import esGuide from '../../docs/README.es.md?raw';
import pbGuide from '../../docs/README.pt-BR.md?raw';
import frGuide from '../../docs/README.fr.md?raw';
import itGuide from '../../docs/README.it.md?raw';
import plGuide from '../../docs/README.pl.md?raw';
import zhGuide from '../../docs/README.zh-CN.md?raw';
import jaGuide from '../../docs/README.ja.md?raw';
import ruGuide from '../../docs/README.ru.md?raw';
import manual from '../../docs/MANUAL.md?raw';
import { Plate, Workbench, useWorkbench, GROUP_TITLE, type PlateGroup } from './Workbench';

const guides = { en: '', 'de': deGuide, 'es': esGuide, 'pt-BR': pbGuide, 'fr': frGuide, 'it': itGuide, 'pl': plGuide, 'zh-CN': zhGuide, 'ja': jaGuide, 'ru': ruGuide };

type Apk = { path?: string; file?: File; stamp?: string; key: number };

export function AppShell() {
  const language = currentLanguage();
  const guide = guides[language];
  return (
    <Workbench>
      <Cases />
      <Plate id="deeplens" title="Deep Lens" group="workbench" order={9} intro={tr("Forensic studies: targets copied read-only and fingerprinted, every action in a custody log that shows any later edit; drives, deleted files, hidden data, malware leads, a timeline and reports. Studies are kept in ~/DeepLens-cases.")}>
        <DeepLensPlate />
      </Plate>
      <Plate id="games" title={tr("Games")} group="workbench" order={10} intro={tr("Game Enhancement: play your GameCube, Wii, Super Nintendo and PlayStation games remastered (sharper resolution, texture filtering, edge smoothing) or in their original look, with your controller found by itself. Everything stays on this computer.")}>
        <GamesPlate />
      </Plate>
      <Plate id="tools" title={tr("Tools & helpers")} group="system" order={1} intro={tr("The programs File Lens uses on this computer. A missing helper turns its feature off with a note; nothing else breaks.")}>
        <ToolsPlate />
      </Plate>
      <Plate id="index" title={tr("Feature index")} group="system" order={2} intro={tr("Every feature and where it lives. Features that need an open study say what to open first.")}>
        <FeatureIndex />
      </Plate>
      <Plate id="manual" title={tr("Manual")} group="system" order={3} intro={tr("How to use every part of File Lens, step by step. It grows with File Lens: every new or changed feature is written up here.")}>
        <Card className="p-6">
          {guide ? <>
            <MarkdownView markdown={guide.slice(guide.lastIndexOf('## ')).split('\n\n[')[0]} />
            <details className="mt-5"><summary>{tr('Full manual in English')}</summary><MarkdownView markdown={manual} /></details>
          </> : <MarkdownView markdown={manual} />}
        </Card>
      </Plate>
    </Workbench>
  );
}

function Cases() {
  const wb = useWorkbench();
  const [apk, setApk] = useState<Apk | null>(null);
  // 3D draws the very copy the report was made from, whatever happens to the file on disk meanwhile.
  const [inside, setInside] = useState<{ id: string; file: File } | null>(null); const open = useRef(0); const copies = useRef(0);
  const study = useStudy(inside ? { key: `apk:${inside.id}`, file: inside.file } : null, wb?.look === '3d' && wb.readMode === 'deep');
  useHolo('apk', useMemo<HoloData | null>(() => (study ? { kind: 'parts', parts: study.parts } : null), [study]), undefined, study);
  useEffect(() => { if (apk) wb?.show('apk'); }, [apk?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <StartPage onOpenApk={(t) => { const key = Date.now(); open.current = key; setInside(null); setApk({ ...t, key }); wb?.log(`Opened the APK inspection${t.path ? ` for ${t.path}` : ''}`); }} />
      {apk && (
        <Plate id="apk" title={tr("Android app")} group="case" order={4} intro={tr("The full APK inspection: manifest, permissions, components, resources, files, DEX and Smali, native libraries, certificates, network trust, security, size and the Build Brief.")}>
          <ApkLensPage key={apk.key} initial={{ path: apk.path, file: apk.file, stamp: apk.stamp }}
            onFile={(file) => { if (open.current === apk.key) setInside(file && { id: `${apk.key}.${++copies.current}`, file }); }} />
        </Plate>
      )}
    </>
  );
}

/** The Deep Lens tab: Deep Lens's own page, served by the desktop app on this computer only. */
function DeepLensPlate() {
  const [link, setLink] = useState<string | null>(null);
  const look = useWorkbench()?.look; const frame = useRef<HTMLIFrameElement | null>(null);
  const tellLook = () => { if (link) frame.current?.contentWindow?.postMessage({ filelensLook: look }, new URL(link).origin); };
  const loaded = useRef(false);
  useEffect(() => { if (loaded.current) tellLook(); }); // the page itself is told as soon as it has loaded
  const [error, setError] = useState<string | null>(window.electron ? null : 'Deep Lens needs the File Lens desktop app (it reads drives and runs local tools).');
  useEffect(() => {
    const api = window.electron;
    if (!api) return;
    let alive = true;
    api.deepLensOpen().then((r) => { if (!alive) return; if (r.ok) setLink(r.result); else setError(r.error); });
    return () => { alive = false; };
  }, []);
  if (error) return <Card className="p-6 text-sm text-red-300">{error}</Card>;
  if (!link) return <p className="text-xs text-slate-500">{tr("Starting Deep Lens…")}</p>;
  return <iframe ref={frame} onLoad={() => { loaded.current = true; tellLook(); }} title="Deep Lens" src={link} className="h-[calc(100vh-180px)] min-h-[600px] w-full rounded border border-slate-700 bg-white" />;
}

type Row = { name: string; state: string; ok: boolean | null; note?: string; engine?: 'rust' | 'godot' | 'unity' | 'unreal' };

function ToolsPlate() {
  const [busy, setBusy] = useState<Record<string, string>>({});
  const install = async (id: NonNullable<Row['engine']>) => {
    const api = window.electron!;
    setBusy((b) => ({ ...b, [id]: id === 'unity' || id === 'unreal' ? 'Opening the download page…' : 'Waiting for your OK…' }));
    const off = api.onEngineProgress((which, text) => { if (which === id) setBusy((b) => ({ ...b, [id]: text })); });
    const r = await api.engineInstall(id);
    off();
    if (r.ok && (id === 'godot' || id === 'rust')) {
      const eng = await api.builderEngines();
      const e = eng.find((x) => x.id === id);
      if (e) setRows((rs) => rs.map((x) => (x.engine === id ? { ...x, state: e.found ? (e.version ?? 'found') : 'not found', ok: e.found, note: e.found ? `Installed and checked.${e.where ? ` (${e.where})` : ''}` : e.get } : x)));
    }
    setBusy((b) => ({ ...b, [id]: r.ok ? (r.result.opened ? `Opened ${r.result.opened}` : '') : r.error }));
  };
  const [rows, setRows] = useState<Row[]>(() => (window.electron ? [] : [{ name: 'Desktop app', state: 'not running', ok: false, note: 'This is the browser version: helpers, websites, phones and builds need the File Lens desktop app.' }]));
  useHolo('tools', useMemo<HoloData | null>(() => (rows.length ? { kind: 'items', items: rows.map((r) => ({ id: r.name, label: r.name.replace(/ \(.*/, ''), ok: r.ok })) } : null), [rows]));
  useEffect(() => {
    const api = window.electron;
    if (!api) return;
    let alive = true;
    (async () => {
      const out: Row[] = [];
      const safe = async <T,>(f: () => Promise<T>) => { try { return await f(); } catch { return null; } };
      const code = await safe(() => api.codeTools());
      out.push({ name: 'rizin', state: code?.rizin ?? 'not found', ok: !!code?.rizin, note: 'Code view: functions, disassembly, cross-references.' });
      out.push({ name: 'Ghidra (analyzeHeadless)', state: code?.ghidra ?? 'not found', ok: !!code?.ghidra, note: 'C-like code in the code view.' });
      const s = await safe(() => api.getSettings());
      out.push({ name: 'JADX', state: s?.jadxPath ?? s?.bundledJadxPath ?? 'not found', ok: !!(s?.jadxPath || s?.bundledJadxPath), note: 'Java source for Android apps.' });
      out.push({ name: 'Java', state: s?.javaVersion ?? 'not found', ok: !!s?.javaVersion, note: 'Needed by JADX, Vineflower, apksigner and keytool.' });
      const il = await safe(() => api.dotnetTools());
      out.push({ name: 'ILSpy (ilspycmd)', state: il?.ilspy ?? 'not found', ok: !!il?.ilspy, note: '.NET source.' });
      const sb = await safe(() => api.sandboxTools());
      out.push({ name: 'bubblewrap + strace', state: sb ? `${sb.bwrap ? 'bwrap' : 'no bwrap'}, ${sb.strace ? 'strace' : 'no strace'}` : 'unknown', ok: !!(sb?.bwrap && sb?.strace), note: 'Run a Linux program in a sandbox.' });
      const dev = await safe(() => api.deviceList());
      out.push({ name: 'ADB', state: dev?.ok ? (dev.result.adb ?? 'not found') : 'unknown', ok: !!(dev?.ok && dev.result.adb), note: dev?.ok ? `${dev.result.devices.filter((d) => d.state === 'device').length} phone(s) ready` : undefined });
      const fr = await safe(() => api.deviceFridaTools());
      out.push({ name: 'Frida tracing', state: fr?.ok ? (fr.result.missing.length ? `missing: ${fr.result.missing.join('; ')}` : `Frida ${fr.result.frida}`) : 'unknown', ok: !!(fr?.ok && !fr.result.missing.length), note: 'Python frida, smali/baksmali, zipalign, apksigner, keytool.' });
      const cl = await safe(() => api.builderCheck());
      out.push({ name: 'Claude Code (builder)', state: cl?.ok ? `version ${cl.version}` : (cl?.error ?? 'not found'), ok: !!cl?.ok, note: 'Builds copies from a Build Brief.' });
      const xr = await safe(() => api.xrayTools());
      out.push({ name: 'ffmpeg', state: xr?.ffmpeg ? `version ${xr.ffmpeg}` : 'not found', ok: !!xr?.ffmpeg, note: 'X-ray: game videos (THP) to MP4.' });
      const eng = await safe(() => api.builderEngines());
      for (const e of eng ?? []) out.push({ name: { rust: 'Rust (cargo)', godot: 'Godot 4', unity: 'Unity Editor', unreal: 'Unreal Engine 5' }[e.id], state: e.found ? (e.version ?? 'found') : 'not found', ok: e.found, note: e.found ? `Builder target: builds and checks projects with it.${e.where ? ` (${e.where})` : ''}` : e.get, engine: e.id });
      const keys = await safe(() => api.assetKeys());
      out.push({ name: 'Picture / 3D keys', state: keys ? Object.entries(keys).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none saved' : 'unknown', ok: keys ? Object.values(keys).some(Boolean) : null, note: 'fal.ai, OpenAI or Meshy; saved in the builder.' });
      if (alive) setRows(out);
    })();
    return () => { alive = false; };
  }, []);
  return (
    <Card className="p-5">
      <table className="w-full text-left text-xs">
        <thead><tr className="text-slate-500"><th className="py-1.5 pr-3 font-mono uppercase tracking-widest">{tr("Helper")}</th><th className="py-1.5 pr-3 font-mono uppercase tracking-widest">{tr("State")}</th><th className="py-1.5 font-mono uppercase tracking-widest">{tr("Used for")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-slate-800">
              <td className={`border-l-2 py-1.5 pl-2 pr-3 ${r.ok ? 'border-emerald-400' : r.ok === false ? 'border-slate-600' : 'border-amber-400'}`}>{r.name}</td>
              <td className="break-all py-1.5 pr-3 font-mono text-slate-300">{r.state}</td>
              <td className="py-1.5 text-slate-400">{r.note}
                {r.engine && !r.ok && <button className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40" disabled={!!busy[r.engine] && !/^(Opened|Not installed)/.test(busy[r.engine])} onClick={() => install(r.engine!)}>{r.engine === 'godot' || r.engine === 'rust' ? tr("Install…") : tr("Get it…")}</button>}
                {r.engine && busy[r.engine] && <span className="ml-2 text-[11px] text-amber-300">{busy[r.engine]}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="text-xs text-slate-500">{tr("Checking…")}</p>}
      <p className="mt-3 text-[11px] text-slate-500">{tr("Agent access:") + " "}<span className="font-mono">{tr("node dist-agent/filelens.mjs help")}</span>{" " + tr("for the command line,") + " "}<span className="font-mono">{tr("… mcp")}</span>{" " + tr("for the MCP server (the same tools).")}</p>
    </Card>
  );
}

/** Where every feature lives; a feature whose plate is not open says what to open. */
const FEATURES: { group: PlateGroup; label: string; plate?: string; tab?: string; needs?: string }[] = [
  { group: 'intake', label: 'Open a file, folder or website', plate: 'open' },
  { group: 'live', label: 'Android phone: apps, copy & inspect', plate: 'phone' },
  { group: 'live', label: 'Run and watch an app', plate: 'phone' },
  { group: 'live', label: 'Frida trace (traceable copy)', plate: 'phone' },
  { group: 'live', label: 'Run a Linux program in a sandbox', plate: 'case-inspect', tab: 'run', needs: 'a Linux program' },
  { group: 'case', label: 'Identification and evidence', plate: 'case-overview', needs: 'any file' },
  { group: 'case', label: 'Text and Markdown contents (reports shown formatted)', plate: 'case-overview', needs: 'a text or .md file' },
  { group: 'case', label: 'Android app inspection', plate: 'apk', needs: 'an APK (then "Open full APK inspection")' },
  { group: 'case', label: 'Windows program (signature, sections, imports, interface)', plate: 'case-inspect', needs: 'a .exe or .dll' },
  { group: 'case', label: 'Linux program (protections, imports, strings)', plate: 'case-inspect', needs: 'an ELF program' },
  { group: 'case', label: 'Code view (rizin, Ghidra)', plate: 'case-code', needs: 'a Windows or Linux program' },
  { group: 'case', label: 'Website (pages, network, scripts, cookies)', plate: 'case-inspect', needs: 'a website address' },
  { group: 'case', label: 'Website scan in your own Firefox (your VPN, optional sign-in)', plate: 'case-inspect', needs: 'a website address' },
  { group: 'case', label: 'Continue earlier website scans (skip pages already scanned)', plate: 'case-inspect', needs: 'a website address' },
  { group: 'intake', label: 'Application report (HAR, HTML, CSS, screenshots and recorded steps tied together)', plate: 'app-report', needs: 'a saved website scan and/or HAR, HTML, CSS, pictures, Chrome Recorder JSON or a Playwright trace' },
  { group: 'case', label: 'Office macros, Excel 4, DDE, embedded objects', plate: 'case-inspect', needs: 'an Office document' },
  { group: 'case', label: 'PDF scripts, actions, attachments', plate: 'case-inspect', needs: 'a PDF' },
  { group: 'case', label: 'Windows shortcut', plate: 'case-inspect', needs: 'a .lnk file' },
  { group: 'case', label: 'Java classes and source', plate: 'case-inspect', needs: 'a .jar or .class' },
  { group: 'case', label: '.NET types and source', plate: 'case-inspect', tab: 'dotnet', needs: 'a .NET program' },
  { group: 'case', label: 'Electron app (fuses, IPC, secrets)', plate: 'case-inspect', needs: 'an Electron app folder or app.asar' },
  { group: 'case', label: 'WebAssembly', plate: 'case-inspect', needs: 'a .wasm file' },
  { group: 'workbench', label: 'Compare versions', plate: 'compare', needs: 'any file' },
  { group: 'workbench', label: 'Build Brief and builder', plate: 'case-inspect', tab: 'build', needs: 'a website or program (or the APK inspection)' },
  { group: 'workbench', label: 'Check a build', plate: 'case-inspect', tab: 'build', needs: 'a website or program' },
  { group: 'workbench', label: 'Pictures and 3D models for builds', plate: 'case-inspect', tab: 'build', needs: 'a website or program' },
  { group: 'workbench', label: 'Deep Lens: forensic studies, drives, deleted files, hidden data, malware leads', plate: 'deeplens' },
  { group: 'workbench', label: 'Games: play your games remastered or original (Game Enhancement)', plate: 'games' },
  { group: 'intake', label: 'All tools: any File Lens tool with its own form (build computers, firmware, packages, program details)', plate: 'all-tools' },
  { group: 'system', label: 'Tools & helpers', plate: 'tools' },
  { group: 'system', label: 'Agent & MCP (command line)', plate: 'tools' },
];

function FeatureIndex() {
  const wb = useWorkbench();
  const groups = (['intake', 'live', 'case', 'workbench', 'system'] as PlateGroup[]);
  return (
    <div className="wb-idx">
      {groups.map((g) => (
        <section key={g}>
          <h4>{tr(GROUP_TITLE[g])}</h4>
          {FEATURES.filter((f) => f.group === g).map((f) => {
            const open = !!f.plate && !!wb?.plates.some((p) => p.id === f.plate);
            return (
              <button key={f.label} disabled={!open} onClick={() => f.plate && wb?.show(f.plate, f.tab)} className={open ? '' : 'cursor-default opacity-70'}>
                {tr(f.label)}<span>{open ? tr("open") : f.needs ? `${tr('open')} ${tr(f.needs)}` : ''}</span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}
