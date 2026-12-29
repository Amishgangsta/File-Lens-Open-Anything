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
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlutterPanel } from '../start/FlutterPanel';
import { useHolo } from '../../workshop/holo';
import { groupEntries, type HoloData } from '../../workshop/model';
import type { Activity } from '../../workshop/inspection';
import { useWorkbench, usePlateTabs } from '../../app/Workbench';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorPanel } from '../../components/ErrorPanel';
import { FileDropZone } from '../../components/FileDropZone';
import { Tabs } from '../../components/Tabs';
import { ApkCertificatesPanel } from './components/ApkCertificatesPanel';
import { BuildBriefPanel } from './components/BuildBriefPanel';
import { ApkComponentsPanel } from './components/ApkComponentsPanel';
import { ApkDexPanel } from './components/ApkDexPanel';
import { ApkFilesPanel } from './components/ApkFilesPanel';
import { ApkManifestPanel } from './components/ApkManifestPanel';
import { ApkNativeLibsPanel } from './components/ApkNativeLibsPanel';
import { ApkOverviewPanel } from './components/ApkOverviewPanel';
import { ApkPermissionsPanel } from './components/ApkPermissionsPanel';
import { ApkResourcesPanel } from './components/ApkResourcesPanel';
import { ApkSizeReportPanel } from './components/ApkSizeReportPanel';
import { ManifestDecoderNotesPanel } from './components/ManifestDecoderNotesPanel';
import { GlobalSearch } from './components/GlobalSearch';
import { SecurityPanel } from './components/SecurityPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { exportApkReportJson, exportApkReportMarkdown } from './lib/exportApkReport';
import { exportUiSnapshotHtml } from './lib/exportUiSnapshot';
import { formatBytes } from './lib/formatBytes';
import { dexThread } from './lib/dexThread';
import { parseApk } from './lib/parseApk';
import { reportNotes, stepText } from './lib/inspectionNotes';
import type { ApkReport } from './types/apkTypes';

const tabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'manifest', label: 'Manifest' },
  { id: 'decoder-notes', label: 'Decoder Notes' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'components', label: 'Components' },
  { id: 'security', label: 'Security' },
  { id: 'resources', label: 'Resources' },
  { id: 'files', label: 'Files' },
  { id: 'dex', label: 'DEX' },
  { id: 'native-libs', label: 'Native Libs' },
  { id: 'flutter', label: 'Flutter' },
  { id: 'certificates', label: 'Certificates' },
  { id: 'size', label: 'Size Report' },
  { id: 'build-brief', label: 'Build Brief' },
  { id: 'settings', label: 'Settings' },
];

type ApkLensPageProps = {
  /** An APK to open straight away: a desktop path, or a browser File. */
  initial?: { path?: string; file?: File; stamp?: string };
};

/** Waits until the window has drawn what was just set, so a step can be seen while it runs. A window out of sight draws nothing: then a moment is enough. */
const drawn = () => new Promise<void>((resolve) => {
  const enough = setTimeout(resolve, 120);
  requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(enough); resolve(); }));
});

export function ApkLensPage({ initial }: ApkLensPageProps = {}) {
  const run = useRef(0);
  const wb = useWorkbench();
  const live = wb?.look === '3d' && wb.readMode === 'deep';
  const [layout, setLayout] = useState<HoloData | null>(null);
  const [activity, setActivity] = useState<Activity>();
  const fileView = useMemo<HoloData>(() => ({ kind: 'glyph', glyph: 'lens' }), []);
  useHolo('apk', live ? layout ?? fileView : null, undefined, undefined, activity);
  useEffect(() => () => { run.current++; }, []);
  const [report, setReport] = useState<ApkReport | null>(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [apkPath, setApkPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [jumpToFilePath, setJumpToFilePath] = useState<string | null>(null);
  // Inside the workbench the tabs are listed in the rail under the "Android app" plate.
  const shownTabs = tabs.filter((t) => t.id !== 'flutter' || report?.flutter);
  const inRail = usePlateTabs('apk', shownTabs.map((t) => ({ id: t.id, label: t.label })), activeTab, setActiveTab);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f' && report) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [report]);

  useEffect(() => {
    if (!initial || (!initial.path && !initial.file)) return;
    const request = ++run.current;
    let alive = true;
    (async () => {
      if (initial.file) { void handleFileSelected(initial.file); return; }
      const read = await window.electron?.targetReadFile(initial.path!, initial.stamp);
      if (!alive || request !== run.current) return;
      if (!read) { setError(tr('This file has changed since it was opened. Open it again.')); return; }
      void handleFileSelected(new File([new Uint8Array(read.buffer)], read.name, { type: 'application/zip' }), read.path);
    })();
    return () => { alive = false; };
    // Opened once per initial target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial?.path, initial?.file]);

  function handleSearchNavigate(tab: string, filePath?: string) {
    setActiveTab(tab);
    if (filePath) setJumpToFilePath(filePath);
  }

  async function handleFileSelected(file: File, nativePath?: string) {
    setError(null);
    setSelectedFile(file);
    setApkPath(nativePath ?? null);
    setReport(null);
    const id = ++run.current;
    setLayout(null);
    setActivity(undefined);
    setIsParsing(false);

    if (!file.name.toLowerCase().endsWith('.apk')) {
      setError('Invalid file type. Choose a local .apk file.');
      return;
    }

    setIsParsing(true);
    const dex = dexThread();
    try {
      const parsed = await parseApk(file, live ? async step => {
        if (id !== run.current) throw new Error('Superseded inspection');
        if (step.entries) setLayout({ kind: 'parts', parts: groupEntries(step.entries, 'bytes') });
        setActivity({ state: 'working', label: stepText(step), path: step.path });
        await (step.quick ? new Promise<void>(resolve => setTimeout(resolve, 0)) : drawn());
        if (id !== run.current) throw new Error('Superseded inspection');
      } : undefined, dex.read);
      if (id !== run.current) return;
      if (!live) setLayout({ kind: 'parts', parts: groupEntries(parsed.entries.filter(e => !e.isDirectory).map(e => ({ name: e.path, size: e.size })), 'bytes') });
      setActivity({ state: 'ready', ...reportNotes(parsed) });
      setReport(parsed);
      setActiveTab('overview');
    } catch (caught) {
      if (id !== run.current) return;
      const reason = caught instanceof Error ? caught.message : 'Unable to parse this APK as a ZIP archive.';
      setActivity({ state: 'failed', label: tr("Inspection stopped"), reason });
      setError(reason);
    } finally {
      dex.end();
      if (id === run.current) setIsParsing(false);
    }
  }

  function renderActiveTab() {
    if (activeTab === 'settings') return <SettingsPanel />;
    if (!report) return null;

    switch (activeTab) {
      case 'manifest':       return <ApkManifestPanel report={report} />;
      case 'permissions':    return <ApkPermissionsPanel report={report} />;
      case 'components':     return <ApkComponentsPanel report={report} />;
      case 'decoder-notes':  return <ManifestDecoderNotesPanel report={report} />;
      case 'security':       return <SecurityPanel report={report} />;
      case 'resources':      return <ApkResourcesPanel report={report} />;
      case 'files':          return <ApkFilesPanel report={report} jumpToPath={jumpToFilePath} />;
      case 'dex':            return <ApkDexPanel report={report} apkPath={apkPath} />;
      case 'native-libs':    return <ApkNativeLibsPanel report={report} />;
      case 'flutter':        return report.flutter ? <FlutterPanel app={report.flutter} /> : null;
      case 'certificates':   return <ApkCertificatesPanel report={report} />;
      case 'size':           return <ApkSizeReportPanel report={report} />;
      case 'build-brief':    return <BuildBriefPanel report={report} />;
      default:               return <ApkOverviewPanel report={report} />;
    }
  }

  return (
    <div className="space-y-6">
      {searchOpen && report && (
        <GlobalSearch
          report={report}
          onNavigate={handleSearchNavigate}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {!(inRail && (report || isParsing)) && <FileDropZone onFileSelected={handleFileSelected} />}

      {selectedFile ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-950 p-4">
          <div>
            <p className="break-all text-sm font-semibold text-slate-50">{selectedFile.name}</p>
            <p className="text-sm text-slate-400">{formatBytes(selectedFile.size)}</p>
          </div>
          {report ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => exportApkReportJson(report)}>{tr("Export JSON")}</Button>
              <Button variant="secondary" onClick={() => exportApkReportMarkdown(report)}>{tr("Export Markdown")}</Button>
              <Button onClick={() => exportUiSnapshotHtml(report)}>{tr("Export Current UI as Editable HTML Snapshot")}</Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <ErrorPanel message={error} /> : null}
      {isParsing ? <p className="text-sm text-slate-400">{tr("Parsing APK archive locally…")}</p> : null}

      <div className="space-y-4">
        {!inRail && <Tabs tabs={shownTabs} activeTab={activeTab} onChange={setActiveTab} />}
        {report || activeTab === 'settings' ? (
          renderActiveTab()
        ) : isParsing ? null : (
          <EmptyState
            title={tr("No APK loaded")}
            body="Open a local APK to inspect its archive structure, key folders, DEX files, native libraries, and size profile."
          />
        )}
      </div>
    </div>
  );
}
