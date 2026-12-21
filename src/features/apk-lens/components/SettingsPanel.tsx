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
import { useEffect, useState } from 'react';
import { Card } from '../../../components/Card';

type JadxStatus = 'idle' | 'checking' | 'ok' | 'error';

const JADX_RELEASES = 'https://github.com/skylot/jadx/releases/latest';

export function SettingsPanel() {
  const isElectron = typeof window !== 'undefined' && !!window.electron?.isElectron;

  const [jadxPath, setJadxPath] = useState<string>('');
  const [saved, setSaved] = useState<string | null>(null);
  const [bundledPath, setBundledPath] = useState<string | null>(null);
  const [javaVersion, setJavaVersion] = useState<string | null | undefined>(undefined);
  const [status, setStatus] = useState<JadxStatus>('idle');
  const [version, setVersion] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (!isElectron) return;
    window.electron!.getSettings().then((s) => {
      setJadxPath(s.jadxPath ?? '');
      setSaved(s.jadxPath ?? null);
      setBundledPath(s.bundledJadxPath ?? null);
      setJavaVersion(s.javaVersion);
    });
  }, [isElectron]);

  const isUsingBundled = !!bundledPath && saved === bundledPath;
  const javaOk = !!javaVersion;
  const javaChecked = javaVersion !== undefined;

  async function handleBrowse() {
    const path = await window.electron!.jadxBrowsePath();
    if (path) {
      setJadxPath(path);
      setStatus('idle');
      setStatusMsg(null);
      // Auto-test and save on browse selection
      setStatus('checking');
      const result = await window.electron!.jadxVersion(path);
      if (result.ok) {
        await window.electron!.setSettings({ jadxPath: path });
        setSaved(path);
        setVersion(result.version ?? null);
        setStatus('ok');
        setStatusMsg(result.version ?? 'OK');
      } else {
        setStatus('error');
        setStatusMsg('Could not run jadx. Ensure Java is installed.');
      }
    }
  }

  async function handleAutoDetect() {
    setStatus('checking');
    setStatusMsg(null);
    const result = await window.electron!.jadxDetect();
    if (result.ok && result.path) {
      setJadxPath(result.path);
      setVersion(result.version);
      await window.electron!.setSettings({ jadxPath: result.path });
      setSaved(result.path);
      setStatus('ok');
      setStatusMsg(`Found: ${result.version}`);
    } else {
      setStatus('error');
      setStatusMsg('jadx not found on PATH. Download it first, then use Browse.');
    }
  }

  async function handleTest() {
    if (!jadxPath.trim()) return;
    setStatus('checking');
    setVersion(null);
    setStatusMsg(null);
    const result = await window.electron!.jadxVersion(jadxPath.trim());
    if (result.ok) {
      setVersion(result.version ?? null);
      setStatus('ok');
      setStatusMsg(result.version ?? 'OK');
    } else {
      setStatus('error');
      setStatusMsg('Could not run jadx. Check the path and ensure Java is installed.');
    }
  }

  async function handleSave() {
    const path = jadxPath.trim() || null;
    await window.electron!.setSettings({ jadxPath: path });
    setSaved(path);
  }

  function handleOpenReleases() {
    window.electron!.openExternal(JADX_RELEASES);
  }

  function handleClear() {
    setJadxPath('');
    setSaved(null);
    setStatus('idle');
    setVersion(null);
    setStatusMsg(null);
    setShowAdvanced(false);
    window.electron!.setSettings({ jadxPath: null });
  }

  const isDirty = jadxPath.trim() !== (saved ?? '');
  const isConfigured = !!saved;

  if (!isElectron) {
    return (
      <Card className="border-slate-700/40">
        <h2 className="text-lg font-semibold text-slate-50">{tr("Settings")}</h2>
        <p className="mt-2 text-sm text-slate-400">{tr("Settings are only available in the desktop app.")}</p>
      </Card>
    );
  }

  return (
    <Card className="border-slate-700/40">
      <h2 className="text-lg font-semibold text-slate-50">{tr("Settings")}</h2>

      {/* ── Java availability banner ── */}
      {javaChecked && !javaOk && (
        <div className="mt-5 flex items-start gap-3 rounded-lg border border-amber-700/40 bg-amber-950/30 px-4 py-3">
          <span className="mt-0.5 text-amber-400">⚠</span>
          <div className="flex-1">
            <p className="text-sm font-medium text-amber-300">{tr("Java not found")}</p>
            <p className="mt-1 text-xs text-slate-400">{tr("JADX requires Java 17 or newer to decompile APKs. Install it once and decompilation will work automatically.")}</p>
            <button
              onClick={() => window.electron!.openExternal('https://adoptium.net/temurin/releases/?version=17')}
              className="mt-2 inline-flex items-center gap-1 rounded bg-amber-800/60 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-800"
            >{tr("Download Java 17 (Temurin) ↗")}</button>
          </div>
        </div>
      )}
      {javaChecked && javaOk && (
        <div className="mt-5 flex items-center gap-2 text-xs text-slate-500">
          <span className="text-emerald-500">✓</span>
          <span>{tr("Java") + " "}{javaVersion}{" " + tr("detected")}</span>
        </div>
      )}

      <div className="mt-6">
        <h3 className="text-sm font-semibold text-slate-200">{tr("JADX — Java decompiler")}</h3>

        {/* ── Configured state ── */}
        {isConfigured && !showAdvanced ? (
          <div className="mt-4">
            <div className="flex items-center gap-3 rounded-lg border border-emerald-800/40 bg-emerald-950/30 px-4 py-3">
              <span className="text-emerald-400 text-lg">✓</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-emerald-300">{tr("JADX ready")}</p>
                  {isUsingBundled && (
                    <span className="rounded bg-cyan-900/60 px-1.5 py-0.5 text-xs font-medium text-cyan-300">{tr("Built-in")}</span>
                  )}
                </div>
                {isUsingBundled ? (
                  <p className="mt-0.5 text-xs text-slate-500">{tr("Bundled with File Lens — no setup required")}</p>
                ) : (
                  <p className="mt-0.5 truncate font-mono text-xs text-slate-400">{saved}</p>
                )}
                {version && (
                  <p className="mt-0.5 text-xs text-slate-500">{version}</p>
                )}
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => { setShowAdvanced(true); }}
                className="text-xs text-slate-400 hover:text-slate-200 underline underline-offset-2"
              >{tr("Change path")}</button>
              <span className="text-slate-600 text-xs">·</span>
              <button
                onClick={handleClear}
                className="text-xs text-slate-400 hover:text-red-400 underline underline-offset-2"
              >{tr("Remove")}</button>
            </div>
          </div>
        ) : (
          /* ── Not configured / advanced state ── */
          <div className="mt-4 space-y-4">
            {/* Step 1 — Download (hidden when bundled jadx is available) */}
            {!isConfigured && !bundledPath && (
              <div className="rounded-lg border border-slate-700/50 bg-slate-800/40 p-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-900/60 text-xs font-bold text-cyan-300">1</span>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-slate-200">{tr("Download JADX")}</p>
                    <p className="mt-1 text-xs text-slate-400">{tr("On the releases page, download")}{' '}
                      <span className="font-mono text-cyan-300">{tr("jadx-X.X.X.zip")}</span>
                      {' '}{tr("— the plain zip,") + " "}<span className="text-slate-300">{tr("not")}</span>{' '}
                      <span className="font-mono text-slate-500">{tr("jadx-gui")}</span>{tr(". Extract it anywhere and keep it there.")}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={handleOpenReleases}
                        className="inline-flex items-center gap-1.5 rounded bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-600"
                      >{tr("Open jadx releases page ↗")}</button>
                    </div>
                    <p className="mt-3 rounded border border-slate-700 bg-slate-900/60 px-3 py-2 font-mono text-xs text-slate-400">{tr("Assets to look for on the page:")}<br />
                      <span className="text-emerald-400">{tr("✓ jadx-1.x.x.zip")}</span>{'  '}{tr("← download this")}<br />
                      <span className="text-slate-600">{tr("✗ jadx-gui-1.x.x.zip")}</span>{'  '}{tr("← skip")}<br />
                      <span className="text-slate-600">{tr("✗ Source code (zip)")}</span>{'  '}{tr("← skip")}</p>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2 — Point File Lens at it */}
            <div className="rounded-lg border border-slate-700/50 bg-slate-800/40 p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-900/60 text-xs font-bold text-cyan-300">
                  {isConfigured ? '✎' : '2'}
                </span>
                <div className="flex-1">
                  <p className="text-sm font-medium text-slate-200">
                    {isConfigured ? tr("Update path") : tr("Point File Lens at jadx")}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">{tr("Navigate to the extracted folder and select") + " "}<span className="font-mono text-cyan-300">{tr("jadx.bat")}</span>{" " + tr("inside") + " "}<span className="font-mono text-cyan-300">{tr("bin\\")}</span>.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={handleBrowse}
                      disabled={status === 'checking'}
                      className="rounded bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-600 disabled:opacity-50"
                    >
                      {status === 'checking' ? tr("Checking…") : tr("Browse to jadx.bat")}
                    </button>
                    <button
                      onClick={handleAutoDetect}
                      disabled={status === 'checking'}
                      className="rounded border border-slate-600 bg-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-600 disabled:opacity-50"
                    >{tr("Auto-detect from PATH")}</button>
                  </div>

                  {/* Manual path input (secondary) */}
                  <div className="mt-4 border-t border-slate-700/50 pt-4">
                    <p className="text-xs text-slate-500 mb-2">{tr("Or enter path manually:")}</p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={jadxPath}
                        onChange={(e) => { setJadxPath(e.target.value); setStatus('idle'); }}
                        placeholder={tr("C:\\Tools\\jadx\\bin\\jadx.bat")}
                        className="flex-1 rounded border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-600 focus:border-cyan-500 focus:outline-none"
                      />
                      <button
                        onClick={handleTest}
                        disabled={!jadxPath.trim() || status === 'checking'}
                        className="rounded border border-slate-600 bg-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-600 disabled:opacity-50"
                      >{tr("Test")}</button>
                      <button
                        onClick={handleSave}
                        disabled={!isDirty}
                        className="rounded bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-600 disabled:opacity-40"
                      >{tr("Save")}</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Status message */}
            {statusMsg && (
              <div className={`rounded px-3 py-2 text-xs ${
                status === 'ok'
                  ? 'bg-emerald-950/40 text-emerald-300'
                  : 'bg-red-950/40 text-red-300'
              }`}>
                {status === 'ok' ? '✓ ' : '✗ '}{statusMsg}
              </div>
            )}

            {isConfigured && (
              <button
                onClick={() => setShowAdvanced(false)}
                className="text-xs text-slate-500 hover:text-slate-300 underline underline-offset-2"
              >{tr("Cancel")}</button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
