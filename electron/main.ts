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
import { app, BrowserWindow, ipcMain, dialog, session, shell, Menu, clipboard, type MenuItemConstructorOptions } from 'electron';

// Raise V8 heap limit for the renderer — large APKs with many images + decoded
// DEX string pools can easily push past the default 1.5 GB auto-limit.
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=4096');
import { exec } from 'child_process';
import { promisify } from 'util';
import { readFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, openSync, fstatSync, readSync, closeSync, statSync, watchFile } from 'fs';
import { randomUUID } from 'crypto';
import { zstdDecompressSync } from 'zlib';
import { nodeUnpack } from '../agent/unpack';
import { defaultPartsFolder, extractFirmware } from '../agent/firmwareExtract';
import { readCoreDumpFromDisk } from '../agent/crashDump';
import { gdbSessions, type GdbSession } from '../agent/gdbSession';
import { rizinDebugSessions, type RizinDebugSession } from '../agent/rizinDebug';
import { fridaPcSessions, parseFridaHooks } from '../agent/fridaPc';
import { compareRuns, listRuns, loadRun, parseSteps, recordRun } from '../agent/recordedRun';
import { isWindowsExe } from '../agent/wineRun';
import { compareSavedCaptures, listCaptures } from '../agent/webCompare';
import { showStandins, startStandin, stopStandins } from '../agent/standin';
import { listRuntimeTargets, watchRuntime } from '../agent/jsRuntime';
import { buildLedger, checkLedger, ledgerClaim, ledgerShow, listLedgers } from '../agent/ledger';
import { exportBundle } from '../agent/envBundle';
import { collectJs } from '../agent/jsfiles';
import { named } from '../src/core/zip';
import { compareEndpoints, matchRuntimeCode, summariseWatch } from '../src/core/jsRuntime';
import { buildGraph, compareGraphs } from '../src/core/jsapp';
import { createHash as sha } from 'crypto';
import { tsharkCatalog, tsharkFields, tsharkInfo } from '../agent/tshark';
import { rtl433Decode, rtl433Decoders } from '../agent/rtl433';
import type { IqFormat } from '../src/core/iq';
import { compareWalkthroughs, desktopPictures, listDesktopApps, listWalkthroughs, loadWalkthrough, parseUiSteps, readDesktopUi, recordWalkthrough } from '../agent/desktopUi';
import type { Compression } from '../src/core/kernelImage';
import { basename, join, dirname, isAbsolute, resolve, sep } from 'path';
import { listSurveys, loadSurvey, runSurvey } from './survey';
import { dialogTitle, supported } from '../src/locales/language';
import { makeAppReport } from './appReport';
import { fileURLToPath } from 'url';
import { readSettings, settingsFile, writeSettings, assetKeyStatus, setAssetKey, assetKeys, setExtraKey, extraKey } from './settings.js';
import { aiChoice, aiModels, aiModelSet, extraSlot, readModeIn, settingsIn, settingsSet } from '../agent/settingsStore';
import { captureFolderFromOutside, runTool } from '../agent/cleanRoom';
import { harnessOf, harnessStatus, type AiChoice, type HarnessId } from '../agent/ai/harness';
import { aiAsk, askHistory } from '../agent/ai/ask';
import { aiJoint, jointHistory } from '../agent/ai/joint';
import { startBuild, type BuildRequest, type RunningBuild } from './builder.js';
import { inspectPath, inspectUrl, normaliseUrl, readOpened, readOpenedFile } from './targets.js';
import { captureWebsite, siteHistory } from './website.js';
import { FirefoxConnectError, captureWebsiteFirefox, FIREFOX_PORT, closeFirefox, firefoxAddress, firefoxAttached, firefoxOpen, firefoxPath, openFirefox, setupFirefox, useMyFirefox } from './firefoxCapture.js';
import { launcherState, setUpLauncher } from './firefoxLauncher.js';
import { plainsightPath, viewInPlainSight } from './plainsight.js';
import { explainStatus, explainThis, recovering, stopRecovering, tidy } from './explain.js';
import { compareFunctionSets } from '../src/core/fnCompare';
import { RizinSession, openCodeSession, runGhidra, readDecompileCache, stopGhidra, type CodeSession } from './codeview.js';
import { findCallPath, findFeature } from './featureFind.js';
import { loadCodeNotes, setBookmark, setComment, setNames } from './codeNotes.js';
import { addToNotebook, DamagedNotebook, earlierNotebooks, goOnWith, readNotebook, setAside, watchNotebooks } from './notebookStore.js';
import { stillWriting } from './fileLock.js';
import { keepEvidence } from './evidenceStore.js';
import { projectAdd } from './projects.js';
import { keysFromEnvironment } from './assetGen.js';
import type { Notebook } from '../src/core/notebook';
import type { CodeOverview } from '../src/core/code';
import { checkBuild } from './rebuildCheck.js';
import { startPreview, stopPreview } from './preview.js';
import { applyOverlay, type OverlayState } from './overlay.js';
import { electronImageTools } from './imageTools.js';
import { restoreApp, runMatchRounds, snapshotApp, writeRoundsReport, type BuildOutcome, type MatchLimits } from './matchRounds.js';
import { inspectElectronApp } from './electronInspect.js';
import { decompileType, findIlspy } from './ilspy.js';
import { findVineflower, inspectJava, javaSource } from './javaInspect.js';
import { compare as compareVersions } from '../agent/compare.js';
import { godotReport, godotScript, godotExtract, godotPicture } from '../agent/godot.js';
import { unrealReport, unrealFileBytes, unrealExtract, unrealTexturePicture, unrealTextures } from '../agent/unreal.js';
import { unityReport, unityClasses, unityObjects, unityClassSource, unityAssetFile, unityExport } from '../agent/unity.js';
import { runSandboxed, sandboxTools } from './sandboxRun.js';
import * as Adb from './adb.js';
import { fridaScriptPaths, fridaTools, makeTraceableCopy, setFridaDir } from './fridaGadget.js';
import { readFileSync as rawReadFileSync, existsSync as rawExistsSync } from './rawFs.js';
import { guardReadMode, takePutBy, type ReadMode } from './readMode.js';
import { defaultExtractFolder, xrayExtract, xrayRead } from './xray.js';
import { convertExtracted, ffmpegVersion } from './xrayConvert.js';
import { identifyRom } from '../src/core/roms.js';
import { reassembleRom } from './reassembleRom.js';
import { findEngines } from './engines.js';
import { ENGINE_PAGES, enginesDir, installGodot, installRust } from './engineInstall.js';
import { rebuildDol, rebuildRel } from './ppcReassemble.js';
import { startUi as startDeepLens } from './deeplens/ui/server.js';
import { gamesReport, setLevel as gamesSetLevel } from './games/catalog.js';
import { playing as gamePlaying, startGame, stopGame } from './games/session.js';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];

// Cached at startup — java -version is slow to re-run on every settings:get
let javaVersion: string | null = null;
let javaChecked = false;

async function checkJava(): Promise<string | null> {
  if (javaChecked) return javaVersion;
  try {
    // java -version writes to stderr on most JDKs
    const { stderr, stdout } = await execAsync('java -version', { timeout: 6000 });
    const raw = (stderr || stdout).trim();
    const match = raw.match(/version "([^"]+)"/);
    javaVersion = match ? match[1] : raw.split('\n')[0];
  } catch {
    javaVersion = null;
  }
  javaChecked = true;
  return javaVersion;
}

function bundledJadxPath(): string | null {
  const bin = process.platform === 'win32' ? 'jadx.bat' : 'jadx';
  const p = join(process.resourcesPath ?? '', 'jadx', 'bin', bin);
  return existsSync(p) ? p : null;
}

/** Web links only: other kinds of address (file:, smb:, custom app links) could start programs on this computer. */
export function isWebLink(url: string): boolean {
  try { return ['http:', 'https:', 'mailto:'].includes(new URL(url).protocol); } catch { return false; }
}

/**
 * Keeps examined content from controlling File Lens: the File Lens window never leaves File Lens's own page, and a
 * link that would open a new window goes to the browser instead (a new window would otherwise get File Lens's controls).
 * Pictures shown full size (data:image) open in a plain window, made by File Lens, with no File Lens controls and no scripts.
 */
function guardMainWindow(win: BrowserWindow) {
  const home = () => win.webContents.getURL().split('#')[0];
  win.webContents.on('will-navigate', (e, url) => {
    if (url.split('#')[0] === home()) return;
    e.preventDefault();
    if (isWebLink(url)) void shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^data:image\//i.test(url)) {
      // Opened by File Lens itself (a page may not open a data: address in a new window); no File Lens controls, no scripts.
      const pic = new BrowserWindow({ width: 1280, height: 900, title: 'Picture', backgroundColor: '#111111', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
      pic.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); pic.webContents.on('will-navigate', (ev) => ev.preventDefault());
      pic.on('page-title-updated', (event) => event.preventDefault());
      void pic.loadURL(url).catch(() => undefined);
      return { action: 'deny' };
    }
    if (isWebLink(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    title: 'File Lens: Open Anything',
    backgroundColor: '#04090c',
    webPreferences: {
      preload: join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  guardMainWindow(win);
  // "--games" (the Game Enhancement start-menu entry) opens File Lens on the Games tab.
  const games = process.argv.includes('--games');
  if (DEV_SERVER_URL) {
    win.loadURL(games ? `${DEV_SERVER_URL}#games` : DEV_SERVER_URL);
  } else {
    win.loadFile(join(__dirname, '../dist/index.html'), games ? { hash: 'games' } : undefined);
  }
}

/** Right-click menu in every File Lens window: copy what is selected (error messages included), cut, paste, select all, copy a link. */
app.on('web-contents-created', (_e, contents) => {
  contents.on('context-menu', (_ev, p) => {
    const items: MenuItemConstructorOptions[] = [];
    if (p.isEditable) items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste });
    else items.push({ role: 'copy', enabled: p.selectionText.trim().length > 0 });
    items.push({ role: 'selectAll' });
    if (p.linkURL) items.push({ type: 'separator' }, { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) });
    Menu.buildFromTemplate(items).popup();
  });
});

app.whenReady().then(async () => {
  // Auto-configure bundled jadx if no path is saved yet
  const settings = readSettings();
  if (!settings.jadxPath) {
    const bundled = bundledJadxPath();
    if (bundled) await writeSettings({ jadxPath: bundled }).catch(() => {}); // settings that can't be read stay as they are
  }

  // Prime the Java check so it's ready before the window asks
  await checkJava();

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── Deep / Clean room: refuses actions that read inside a target while Clean room is on ──
const readMode = (): ReadMode => readModeIn(settingsFile());
guardReadMode(ipcMain as unknown as Parameters<typeof guardReadMode>[0], readMode);
// An AI tool, the command line or another window can switch Clean room on: every window is told, not only when it comes to the front.
watchFile(settingsFile(), { interval: 1000, persistent: false }, () => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('settings:changed'); });

// ── Shell ──────────────────────────────────────────────────────────────────

ipcMain.handle('shell:openExternal', (_e, url: string) => { if (!isWebLink(url)) throw new Error('Only web links (http, https, mailto) are opened in the browser.'); return shell.openExternal(url); });

// ── File dialog ────────────────────────────────────────────────────────────

ipcMain.handle('dialog:openApk', async (_event, language?: unknown) => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: dialogTitle(language, 'Open APK File'),
    filters: [
      { name: 'Android Package', extensions: ['apk'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });
  if (canceled || filePaths.length === 0) return null;
  const filePath = filePaths[0];
  const buf = readFileSync(filePath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return { name: basename(filePath), size: buf.byteLength, buffer: ab, path: filePath };
});

// ── Settings ───────────────────────────────────────────────────────────────

ipcMain.handle('settings:get', async () => ({
  ...readSettings(), readMode: readMode(), aiExtraKey: undefined,
  bundledJadxPath: bundledJadxPath(),
  javaVersion: await checkJava(),
}));

ipcMain.handle('assets:keys', () => assetKeyStatus());
ipcMain.handle('assets:setKey', async (_e, provider: string, key: string | null) => {
  if (!['fal', 'openai', 'meshy', 'openrouter', 'xai'].includes(provider)) return { ok: false, error: 'Unknown provider.' };
  if (key !== null && (typeof key !== 'string' || key.trim().length < 8 || key.length > 400)) return { ok: false, error: 'That does not look like an API key.' };
  try { return { ok: true, result: await setAssetKey(provider as 'fal' | 'openai' | 'meshy' | 'openrouter' | 'xai', key) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

/** The switch, and whether it is on Clean room only because the settings can't be read. */
ipcMain.handle('settings:readMode', () => ({ mode: readMode(), damaged: !settingsIn(settingsFile()) }));
ipcMain.handle('settings:set', async (_e, patch: { jadxPath?: string | null; readMode?: string }) => {
  const clean: { jadxPath?: string | null; readMode?: ReadMode } = {};
  if (patch && 'jadxPath' in patch) clean.jadxPath = patch.jadxPath ?? null;
  if (patch && (patch.readMode === 'deep' || patch.readMode === 'clean')) clean.readMode = patch.readMode;
  return { ...await writeSettings(clean, !!clean.readMode), readMode: readMode() };
});

// ── AI: which AI tears down and inspects, which puts it back together, and the extra slot ───────

/** The File Lens tool server for an AI that inspects (the same tools agents use). */
function fileLensMcp() {
  const agent = app.isPackaged ? join(process.resourcesPath, 'agent', 'filelens.mjs') : join(app.getAppPath(), 'dist-agent', 'filelens.mjs');
  return { command: process.execPath, args: [agent, 'mcp'], env: { ELECTRON_RUN_AS_NODE: '1' } };
}
ipcMain.handle('ai:status', () => { try { return { ok: true, result: aiModels(extraKey()) }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('ai:set', async (_e, role: string, harness: string, model: string | null) => { try { return { ok: true, result: await aiModelSet(String(role), String(harness), model ? String(model).slice(0, 200) : null) }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('ai:extra', async (_e, patch: { name?: string | null; address?: string | null; model?: string | null; key?: string | null }) => {
  try {
    if (patch && 'name' in patch) await settingsSet('aiExtraName', patch.name ?? null);
    if (patch && 'address' in patch) await settingsSet('aiExtraAddress', patch.address ?? null);
    if (patch && 'model' in patch) await settingsSet('aiExtraModel', patch.model ?? null);
    if (patch && 'key' in patch) { const k = patch.key; if (k !== null && (typeof k !== 'string' || k.trim().length < 8 || k.length > 400)) return { ok: false, error: 'That does not look like a key.' }; await setExtraKey(k); }
    return { ok: true, result: aiModels(extraKey()) };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
let runningAsk = false;
ipcMain.handle('ai:ask', async (e, target: string, question: string, harness?: string, model?: string, language?: unknown) => {
  if (runningAsk) return { ok: false, error: 'The AI is already answering a question.' };
  runningAsk = true; const sender = e.sender;
  try {
    const chosen = aiChoice('inspect'); const choice: AiChoice = harness ? { harness: harnessOf(String(harness)).id, ...(model ? { model: String(model) } : {}) } : { ...chosen, ...(model ? { model: String(model) } : {}) };
    const entry = await aiAsk(String(target ?? ''), String(question ?? ''), { language: supported(language) ? language : undefined, choice, mcp: fileLensMcp(), extra: extraSlot(extraKey()), onEvent: (ev) => { if (!sender.isDestroyed()) sender.send('ai:event', ev); } });
    return { ok: true, result: entry };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { runningAsk = false; }
});
ipcMain.handle('ai:askHistory', () => askHistory());
let runningJoint = false;
ipcMain.handle('ai:joint', async (e, target: string, question: string, picks: Array<{ harness: string; model?: string }>, language?: unknown) => {
  if (runningJoint) return { ok: false, error: 'A Joint Analysis is already running.' };
  if (!Array.isArray(picks) || picks.length !== 2) return { ok: false, error: 'Choose two AIs.' };
  runningJoint = true; const sender = e.sender;
  try {
    const choices = picks.map((p) => ({ harness: harnessOf(String(p.harness)).id, ...(p.model ? { model: String(p.model) } : {}) })) as [AiChoice, AiChoice];
    const entry = await aiJoint(String(target ?? ''), String(question ?? ''), { language: supported(language) ? language : undefined, choices, mcp: fileLensMcp(), extra: extraSlot(extraKey()),
      onStep: (step, ai) => { if (!sender.isDestroyed()) sender.send('ai:jointStep', { step, ai }); },
      onEvent: (n, ev) => { if (!sender.isDestroyed() && ev.type === 'tool') sender.send('ai:jointStep', { tool: n, name: ev.name }); } });
    return { ok: true, result: entry };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { runningJoint = false; }
});
ipcMain.handle('ai:jointHistory', () => jointHistory());

// ── JADX: browse for executable ────────────────────────────────────────────

ipcMain.handle('jadx:browsePath', async () => {
  const filters = process.platform === 'win32'
    ? [{ name: 'jadx', extensions: ['bat', 'cmd', 'exe'] }, { name: 'All Files', extensions: ['*'] }]
    : [{ name: 'All Files', extensions: ['*'] }];
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Select jadx executable',
    filters,
    properties: ['openFile'],
  });
  return canceled ? null : filePaths[0];
});

// ── JADX: check version ────────────────────────────────────────────────────

ipcMain.handle('jadx:version', async (_e, jadxPath: string) => {
  try {
    const { stdout } = await execAsync(`"${jadxPath}" --version`, { timeout: 10000 });
    return { ok: true, version: stdout.trim() };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

// ── JADX: auto-detect from PATH ────────────────────────────────────────────

ipcMain.handle('jadx:detect', async () => {
  const candidates = process.platform === 'win32' ? ['jadx.bat', 'jadx.cmd', 'jadx'] : ['jadx'];
  for (const name of candidates) {
    try {
      const { stdout } = await execAsync(`${name} --version`, { timeout: 8000 });
      // If we get here, the binary was found — now resolve its full path
      const which = process.platform === 'win32' ? `where ${name}` : `which ${name}`;
      const { stdout: pathOut } = await execAsync(which, { timeout: 5000 });
      const resolved = pathOut.split('\n')[0].trim();
      return { ok: true, path: resolved, version: stdout.trim() };
    } catch {
      continue;
    }
  }
  return { ok: false, path: null, version: null };
});

// ── JADX: decompile ────────────────────────────────────────────────────────

function jadxOutputDir(apkPath: string): string {
  const safeName = basename(apkPath).replace(/[^a-zA-Z0-9._-]/g, '_');
  return join(app.getPath('userData'), 'jadx', safeName);
}

ipcMain.handle('jadx:decompile', async (_e, apkPath: string) => {
  const { jadxPath } = readSettings();
  if (!jadxPath) return { status: 'not-configured' };
  if (!existsSync(apkPath)) return { status: 'error', error: 'APK file not found on disk.' };

  const outDir = jadxOutputDir(apkPath);

  // Skip re-running if output already exists
  if (existsSync(join(outDir, 'sources'))) {
    return { status: 'ok', outputDir: outDir };
  }

  mkdirSync(outDir, { recursive: true });
  try {
    await execAsync(`"${jadxPath}" --output-dir "${outDir}" "${apkPath}"`, {
      timeout: 5 * 60 * 1000, // 5 min cap
    });
    return { status: 'ok', outputDir: outDir };
  } catch (err) {
    return { status: 'error', error: String(err) };
  }
});

// ── JADX: read decompiled Java source for one class ─────────────────────────

ipcMain.handle('jadx:readSource', async (_e, outputDir: string, className: string) => {
  // "com.example.MyClass" → "<outputDir>/sources/com/example/MyClass.java"
  const rel = className.replace(/\./g, '/') + '.java';
  const filePath = join(outputDir, 'sources', rel);
  try {
    const source = readFileSync(filePath, 'utf-8');
    return { ok: true, source };
  } catch {
    return { ok: false, source: null };
  }
});

// ── Builder: build a copy from a File Lens build brief ────────────

let runningBuild: RunningBuild | null = null;

/** The AI for a build: the one the build asked for, else the one chosen in the AI settings. */
function buildChoice(ai?: Partial<AiChoice> | null, model?: unknown): AiChoice {
  const chosen = aiChoice('build');
  const harness = (ai?.harness && ['claude', 'codex', 'grok', 'gemini', 'opencode', 'extra'].includes(ai.harness) ? ai.harness : chosen.harness) as HarnessId;
  // an older build saved only a Claude model name; it applies only when Claude Code builds
  const m = (typeof ai?.model === 'string' && ai.model) || (typeof model === 'string' && model && harness === 'claude' ? model : '') || (harness === chosen.harness ? chosen.model : undefined);
  return { harness, ...(m ? { model: m.slice(0, 200) } : {}) };
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'app';
}

// The AI chosen for building: installed and ready?
ipcMain.handle('builder:check', async () => {
  const c = aiChoice('build'); const extra = extraSlot(extraKey());
  const st = harnessStatus(process.env, extra).find((h) => h.id === c.harness)!;
  const name = c.harness === 'extra' ? (extra.name ?? 'Extra slot') : st.name;
  if (!st.installed) return { ok: false, error: `${name}${c.harness === 'extra' ? ' (it runs through Claude Code)' : ''} is not installed on this computer. Choose another AI for building in the AI settings, or install it.` };
  if (c.harness === 'extra' && !extra.key) return { ok: false, error: 'The extra slot has no key yet. Add it in the AI settings.' };
  return { ok: true, version: st.version ?? undefined, name, model: c.model ?? (c.harness === 'extra' ? extra.model : undefined), signedIn: st.signedIn };
});

ipcMain.handle('builder:defaultFolder', (_e, appName: string) =>
  join(app.getPath('documents'), 'File Lens Builds', slug(String(appName ?? 'app'))));

ipcMain.handle('builder:chooseFolder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Choose a folder for the new app',
    properties: ['openDirectory', 'createDirectory'],
  });
  return canceled ? null : filePaths[0];
});

ipcMain.handle('builder:openFolder', (_e, folder: string) => shell.openPath(String(folder)));

ipcMain.handle('builder:start', (e, req: BuildRequest) => {
  if (runningBuild) return { ok: false, error: 'A build is already running. Stop it first.' };
  if (!req || typeof req.projectDir !== 'string' || !isAbsolute(req.projectDir)) return { ok: false, error: 'The project folder must be an absolute path.' };
  if (typeof req.appName !== 'string' || !req.appName.trim() || req.appName.length > 80) return { ok: false, error: 'Give the new app a name (up to 80 characters).' };
  if (!['web', 'apple', 'rust', 'godot', 'unity', 'unreal'].includes(req.stack)) return { ok: false, error: 'Unknown app type.' };
  if (typeof req.briefMarkdown !== 'string' || req.briefMarkdown.length < 20) return { ok: false, error: 'The build brief is empty.' };
  const sender = e.sender;
  try {
    // Pictures and 3D models: a private key file (outside the project, removed when the build ends)
    // for File Lens's own generation server, which only writes inside this project's app/ folder.
    let keysFile: string | null = null;
    let assets: BuildRequest['assets'];
    const ask = (req as { assets?: { avoidNames?: string[] } }).assets;
    if (ask) {
      // keys saved in the app first; then keys.env and the environment (set with filelens asset-key-set)
      const env = keysFromEnvironment(); const saved = assetKeys();
      const keys = { fal: saved.fal ?? env.fal, openai: saved.openai ?? env.openai, meshy: saved.meshy ?? env.meshy, openrouter: saved.openrouter ?? env.openrouter, xai: saved.xai ?? env.xai };
      const providers = Object.keys(keys).filter((k) => keys[k as keyof typeof keys]);
      if (!providers.length) return { ok: false, error: 'Add a fal.ai, OpenAI, OpenRouter, xAI (Grok) or Meshy key to let the builder make pictures and 3D models.' };
      const dir = join(app.getPath('userData'), 'build-keys');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      keysFile = join(dir, `${randomUUID()}.json`);
      writeFileSync(keysFile, JSON.stringify(keys), { mode: 0o600 });
      const agent = app.isPackaged ? join(process.resourcesPath, 'agent', 'filelens.mjs') : join(app.getAppPath(), 'dist-agent', 'filelens.mjs');
      if (!existsSync(agent)) return { ok: false, error: `The File Lens agent is missing (${agent}); run npm run agent:build.` };
      const avoid = [...new Set([...(Array.isArray(ask.avoidNames) ? ask.avoidNames : [])].map(String).map((x) => x.replace(/\|/g, ' ').trim()).filter((x) => x.length >= 3))].slice(0, 10);
      assets = {
        providers: providers.map((p) => ({ fal: 'fal.ai', openai: 'OpenAI', meshy: 'Meshy', openrouter: 'OpenRouter', xai: 'xAI' } as Record<string, string>)[p] ?? p),
        server: { command: process.execPath, args: [agent, 'mcp-assets', '--project', req.projectDir, '--avoid', avoid.join('|')], env: { ELECTRON_RUN_AS_NODE: '1', FILELENS_KEYS_FILE: keysFile } },
      };
    }
    const removeKeys = () => { if (keysFile) { try { rmSync(keysFile, { force: true }); } catch { /* ignore */ } keysFile = null; } };
    try {
    runningBuild = startBuild({
      assets,
      projectDir: req.projectDir,
      appName: req.appName.trim(),
      stack: req.stack,
      fidelity: req.fidelity === 'own' ? 'own' : 'close',
      cleanRoom: readMode() === 'clean',
      permission: req.permission === true,
      refine: req.refine === true,
      briefMarkdown: req.briefMarkdown,
      notes: typeof req.notes === 'string' ? req.notes.slice(0, 2000) : undefined,
      // the AI chosen for building in the AI settings (filelens ai-model-set build …), unless this build chose its own
      ai: buildChoice(req.ai, req.model), extra: extraSlot(extraKey()),
      sourceKind: typeof req.sourceKind === 'string' ? req.sourceKind.slice(0, 40) : undefined,
      // Only pictures File Lens itself saved (website captures) may be copied into a build.
      references: Array.isArray(req.references)
        ? req.references.filter((r) => typeof r?.from === 'string' && typeof r?.name === 'string' && isAbsolute(r.from) && resolve(r.from) === r.from && r.from.startsWith(join(app.getPath('userData'), 'website-captures') + '/')
          && (readMode() !== 'clean' || captureFolderFromOutside(dirname(r.from))))
        : undefined,
    }, (ev) => {
      if (!sender.isDestroyed()) sender.send('builder:event', ev);
      if (ev.type === 'exit') { runningBuild = null; removeKeys(); }
    });
    } catch (err) { removeKeys(); throw err; }
    try { projectAdd(req.projectDir); } catch { /* the list is a convenience; the build goes on */ }
    return { ok: true, projectDir: req.projectDir };
  } catch (err) {
    runningBuild = null;
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('builder:previewStart', (_e, projectDir: string) => {
  if (typeof projectDir !== 'string' || !isAbsolute(projectDir) || !existsSync(projectDir)) return { ok: false, error: 'No build folder.' };
  return startPreview(projectDir);
});
ipcMain.handle('builder:previewStop', () => { stopPreview(); return { ok: true }; });
// A finished copy: start it on this computer and open it in the person's own browser.
ipcMain.handle('builder:openCopy', async (_e, projectDir: string) => {
  if (typeof projectDir !== 'string' || !isAbsolute(projectDir) || !existsSync(projectDir)) return { ok: false, error: 'The build folder is not available.' };
  const p = await startPreview(projectDir);
  if (!p.ok) return { ok: false, error: p.error ?? p.waiting ?? 'The copy could not be started.' };
  await shell.openExternal(p.url);
  return { ok: true, url: p.url };
});
// The original laid over the copy's live preview (only File Lens's own local preview addresses).
ipcMain.handle('builder:overlay', (e, previewUrl: string, state: OverlayState, original?: string) => {
  if (typeof previewUrl !== 'string' || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(previewUrl)) return { ok: false, error: 'Not a File Lens preview.' };
  if (!state || !['off', 'overlay', 'difference'].includes(state.mode)) return { ok: false, error: 'Unknown overlay mode.' };
  return applyOverlay(e.sender, previewUrl, { mode: state.mode, opacity: Number(state.opacity) || 0, width: Number(state.width) || 1366 }, typeof original === 'string' ? original : undefined);
});
app.on('before-quit', () => stopPreview());

ipcMain.handle('builder:stop', () => {
  if (!runningBuild) return { ok: false };
  runningBuild.stop();
  return { ok: true };
});

// ── Targets: open any file, folder or website ───────────────────────────────

// Every File Lens tool (the same list the command line and AI tools use), for the "All tools" screen.
ipcMain.handle('tools:list', async () => {
  try {
    const [{ TOOLS }, { GROUPS, groupOf }] = await Promise.all([import('../agent/tools'), import('../agent/toolGroups')]);
    return { ok: true, result: { groups: GROUPS.map((g) => ({ id: g.id, title: g.title, about: g.about })), tools: TOOLS.map((t) => ({ name: t.name, cli: t.cli, title: t.title, description: t.description, inputSchema: t.inputSchema, group: groupOf(t.name) })) } };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
});
ipcMain.handle('tools:run', async (e, runId: string, name: string, args: Record<string, unknown>) => {
  try {
    const { TOOLS } = await import('../agent/tools'); const tool = TOOLS.find((t) => t.name === name), clean = readMode() === 'clean'; if (!tool) return { ok: false, error: `No tool ${name}` };
    const result = await runTool(tool, args && typeof args === 'object' ? args : {}, (text) => { if (!e.sender.isDestroyed()) e.sender.send('tools:progress', runId, text); }, clean) as { images?: { path: string; mimeType: string }[] } | null;
    const images = (result?.images ?? []).filter((im) => im && rawExistsSync(im.path)).map((im) => ({ path: im.path, dataUrl: `data:${im.mimeType};base64,${rawReadFileSync(im.path).toString('base64')}` }));
    const text = JSON.stringify(result, null, 1); let plain = '';
    try { const { summary } = await import('../agent/cli'); plain = summary(tool.cli, result as Record<string, unknown>); } catch { /* the JSON is enough */ }
    return { ok: true, result: { text: text.length > 400_000 ? `${text.slice(0, 400_000)}\n… cut` : text, plain, images, clean } };
  } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
});

ipcMain.handle('target:pickFile', async (_event, language?: unknown) => {
  const { canceled, filePaths } = await dialog.showOpenDialog({ title: dialogTitle(language, 'Open a file to inspect'), properties: ['openFile'] });
  return canceled ? null : filePaths[0];
});

ipcMain.handle('target:pickFolder', async (_event, language?: unknown) => {
  const { canceled, filePaths } = await dialog.showOpenDialog({ title: dialogTitle(language, 'Open a folder to inspect'), properties: ['openDirectory'] });
  return canceled ? null : filePaths[0];
});

ipcMain.handle('target:inspectPath', async (_e, path: string) => {
  try {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('Choose a file or folder.');
    // Clean room: the file's kind (from its first bytes), size and hash only.
    return { ok: true, result: await inspectPath(path, readMode() === 'clean') };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

// ── X-ray: game discs (GameCube/Wii) and GameCube programs ─────────────────
ipcMain.handle('xray:read', (_e, path: string) => {
  try {
    if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) throw new Error('Choose a disc image or program file.');
    return { ok: true, result: xrayRead(path) };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
let xrayBusy = false;
ipcMain.handle('xray:extract', async (e, path: string, which: 'all' | 'program' | string[], chooseFolder?: boolean) => {
  if (xrayBusy) return { ok: false, error: 'Files are already being copied off a disc.' };
  try {
    if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) throw new Error('Choose a disc image.');
    if (!(which === 'all' || which === 'program' || (Array.isArray(which) && which.every((w) => typeof w === 'string')))) throw new Error('Unknown selection.');
    let outDir = which === 'program' ? join(app.getPath('userData'), 'xray', basename(path).replace(/[^\w.-]+/g, '_')) : defaultExtractFolder(path);
    if (chooseFolder) {
      const r = await dialog.showOpenDialog({ title: 'Folder for the disc\'s files', defaultPath: dirname(outDir), properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, error: 'No folder chosen.' };
      outDir = join(r.filePaths[0], basename(defaultExtractFolder(path)));
    }
    xrayBusy = true;
    const sender = e.sender;
    const result = await xrayExtract(path, which, outDir, (p) => { if (!sender.isDestroyed()) sender.send('xray:progress', p); });
    return { ok: true, result };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { xrayBusy = false; }
});

ipcMain.handle('xray:rebuildProgram', async (e, path: string) => {
  if (xrayBusy) return { ok: false, error: 'X-ray is already busy.' };
  try {
    if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) throw new Error('Choose a disc image or program file.');
    xrayBusy = true;
    const x = xrayRead(path);
    let dol: Uint8Array;
    if (x.kind === 'psp') throw new Error('Rebuilding the main program is available for GameCube programs and discs.');
    if (x.kind === 'dol') dol = new Uint8Array(readFileSync(path));
    else {
      if (!x.report.program) throw new Error('The disc\'s main program could not be read.');
      const fd = openSync(path, 'r'); const b = Buffer.alloc(x.report.program.fileSize); readSync(fd, b, 0, b.length, x.report.program.offset); closeSync(fd);
      dol = new Uint8Array(b);
    }
    const title = x.kind === 'disc' ? `${x.report.header.title} (${x.report.header.gameId}) — main program` : basename(path);
    const dir = join(dirname(path), `${basename(path).replace(/\.(nkit\.)?(iso|gcm|dol)$/i, '')} (File Lens source)`);
    const sender = e.sender;
    const result = await rebuildDol(dol, dir, title, (s) => { if (!sender.isDestroyed()) sender.send('xray:rebuildProgress', s); });
    return { ok: true, result };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { xrayBusy = false; }
});
ipcMain.handle('xray:rebuildModules', async (e, path: string) => {
  if (xrayBusy) return { ok: false, error: 'X-ray is already busy.' };
  try {
    if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) throw new Error('Choose a disc image.');
    const x = xrayRead(path);
    if (x.kind !== 'disc') throw new Error('Program modules are read from a game disc.');
    const rels = x.report.files.filter((f) => /\.rel$/i.test(f.path));
    if (!rels.length) throw new Error('This disc has no program modules (.rel).');
    xrayBusy = true;
    const dir = join(dirname(path), `${basename(path).replace(/\.(nkit\.)?(iso|gcm)$/i, '')} (File Lens source)`, 'modules');
    const sender = e.sender;
    const fd = openSync(path, 'r');
    const results = [];
    try {
      for (let i = 0; i < rels.length; i++) {
        const f = rels[i];
        if (!sender.isDestroyed()) sender.send('xray:rebuildProgress', `Module ${i + 1} of ${rels.length}: ${f.path}`);
        const b = Buffer.alloc(f.size); readSync(fd, b, 0, f.size, f.offset);
        results.push(await rebuildRel(new Uint8Array(b), dir, basename(f.path)));
      }
    } finally { closeSync(fd); }
    return { ok: true, result: { dir, modules: results.length, identical: results.filter((r) => r.identical).length, instructions: results.reduce((s, r) => s + r.instructions, 0), rawWords: results.reduce((s, r) => s + r.rawWords, 0), notIdentical: results.filter((r) => !r.identical).map((r) => `${r.file}: ${r.differingBytes} bytes differ${r.note ? ` (${r.note})` : ''}`) } };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { xrayBusy = false; }
});
ipcMain.handle('rom:reassemble', async (_e, path: string) => {
  try {
    if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) throw new Error('Choose a cartridge file.');
    return { ok: true, result: await reassembleRom(path) };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('builder:engines', () => findEngines());

/** Installs Godot 4 or Rust after the person confirms; Unity and Unreal open their download page. */
ipcMain.handle('engines:install', async (e, id: string) => {
  if (id === 'unity' || id === 'unreal') { await shell.openExternal(ENGINE_PAGES[id]); return { ok: true, result: { opened: ENGINE_PAGES[id] } }; }
  if (id !== 'godot' && id !== 'rust') return { ok: false, error: 'Unknown engine.' };
  const win = BrowserWindow.fromWebContents(e.sender);
  const what = id === 'godot'
    ? { message: 'Install Godot 4?', detail: `File Lens downloads the newest stable Godot from Godot's GitHub releases (about 60 MB), checks it against the SHA-512 Godot publishes, and unpacks it into ${join(enginesDir(), 'godot')}. Nothing else on the computer is changed.` }
    : { message: 'Install Rust?', detail: 'File Lens downloads rustup-init from static.rust-lang.org, checks it against the SHA-256 published there, and installs stable Rust (minimal profile, about 300 MB) into ~/.cargo and ~/.rustup. Your shell start-up files are not changed.' };
  const ask = { type: 'question' as const, buttons: ['Install', 'Cancel'], defaultId: 1, cancelId: 1, ...what };
  const pick = await (win ? dialog.showMessageBox(win, ask) : dialog.showMessageBox(ask));
  if (pick.response !== 0) return { ok: false, error: 'Not installed (cancelled).' };
  const progress = (text: string) => { if (!e.sender.isDestroyed()) e.sender.send('engines:progress', id, text); };
  try { return { ok: true, result: id === 'godot' ? await installGodot(progress) : await installRust(progress) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('xray:tools', async () => ({ ffmpeg: await ffmpegVersion() }));

// zstd for the renderer's readers (CUDA 13 fat binaries, compressed HIP bundles). Output is capped at 256 MB.
ipcMain.handle('util:unpack', async (_e, method: unknown, data: unknown) => {
  if (typeof method !== 'string' || !(data instanceof Uint8Array) || data.length > 512 * 1024 * 1024) return null;
  if (!['gzip', 'xz', 'zstd', 'lz4', 'lzma', 'bzip2', 'lzo'].includes(method)) return null;
  try { const out = await nodeUnpack(method as Compression, data); return out ?? null; } catch { return null; }
});

ipcMain.handle('util:zstdDecompress', (_e, data: unknown) => {
  if (!(data instanceof Uint8Array) || data.length > 256 * 1024 * 1024) return null;
  try {
    const out = zstdDecompressSync(data, { maxOutputLength: 256 * 1024 * 1024 });
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch { return null; }
});
ipcMain.handle('xray:convert', async (e, discPath: string) => {
  if (xrayBusy) return { ok: false, error: 'X-ray is already copying or converting.' };
  try {
    if (typeof discPath !== 'string' || !isAbsolute(discPath)) throw new Error('Choose a disc image.');
    xrayBusy = true;
    const sender = e.sender;
    const result = await convertExtracted(defaultExtractFolder(discPath), (p) => { if (!sender.isDestroyed()) sender.send('xray:convertProgress', p); });
    return { ok: true, result };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { xrayBusy = false; }
});

ipcMain.handle('target:inspectUrl', async (_e, url: string) => {
  try {
    // Clean room: not the page's source.
    return { ok: true, result: await inspectUrl(String(url ?? ''), { clean: readMode() === 'clean' }) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

// Part of a file (model headers etc.). Length is capped at 256 MB.
ipcMain.handle('target:readRange', (_e, path: string, start: number, length: number, stamp?: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length <= 0) return null;
  return readOpened(path, start, length, typeof stamp === 'string' ? stamp : undefined);
});

ipcMain.handle('target:readFile', (_e, path: string, stamp?: string) => {
  if (typeof path !== 'string' || !isAbsolute(path)) return null;
  const buf = readOpenedFile(path, typeof stamp === 'string' ? stamp : undefined);
  if (!buf) return null;
  return { name: basename(path), size: buf.byteLength, buffer: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), path };
});

// ── Website inspection ──────────────────────────────────────────────────────

let websiteCaptureRunning = false;

ipcMain.handle('website:captures', async () => { try { return { ok: true, result: listCaptures(join(app.getPath('userData'), 'website-captures')) }; } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; } });
// Application report: a saved website scan and/or loose files (HAR, HTML, CSS, pictures, recordings) tied together.
ipcMain.handle('appreport:pick', async (_event, language?: unknown) => {
  const r = await dialog.showOpenDialog({ title: dialogTitle(language, 'Files for the application report'), properties: ['openFile', 'multiSelections'], filters: [
    { name: 'Recordings, pages, styles, pictures', extensions: ['har', 'json', 'zip', 'html', 'htm', 'css', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }, { name: 'All files', extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('appreport:build', async (_e, captureFolder: string | null, files: string[], language?: unknown) => {
  try {
    if (captureFolder && !isSavedCapture(String(captureFolder))) return { ok: false, error: 'Not a saved website scan.' };
    const list = Array.isArray(files) ? files.map(String).filter((f) => isAbsolute(f)) : [];
    if (!captureFolder && !list.length) return { ok: false, error: 'Choose a saved scan or add some files first.' };
    const clean = readMode() === 'clean';
    return { ok: true, result: { ...await makeAppReport(join(app.getPath('userData'), 'app-reports'), captureFolder ? resolve(String(captureFolder)) : null, list, supported(language) ? language : 'en'), clean } };
  } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
});
ipcMain.handle('appreport:show', async (_e, folder: string) => { const root = join(app.getPath('userData'), 'app-reports'); if (resolve(String(folder)).startsWith(root + sep)) void shell.openPath(resolve(String(folder))); });
ipcMain.handle('website:compare', async (_e, a: string, b: string, tolerance?: number) => {
  try {
    const root = join(app.getPath('userData'), 'website-captures'); const inRoot = (f: string) => resolve(f).startsWith(root + sep) && existsSync(join(resolve(f), 'capture.json'));
    if (!inRoot(String(a)) || !inRoot(String(b))) return { ok: false, error: 'Both must be saved website captures.' };
    const r = compareSavedCaptures(resolve(a), resolve(b), { tolerance: Math.max(0, Math.min(255, Number(tolerance) || 0)) });
    const pictures = r.screenshots.filter((s) => s.diffFile).slice(0, 16).map((s) => ({ page: s.page, view: s.view, kind: s.kind, dataUrl: `data:image/png;base64,${readFileSync(s.diffFile).toString('base64')}` }));
    return { ok: true, result: { ...r, pictures } };
  } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
});
const fail = (err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) });
// Rebuild checklist (ledger) for a saved website capture.
const capRoot = () => join(app.getPath('userData'), 'website-captures');
const isSavedCapture = (f: string) => resolve(f).startsWith(capRoot() + sep) && existsSync(join(resolve(f), 'capture.json'));
ipcMain.handle('ledger:forCapture', async (_e, folder: string) => { try { const f = join(resolve(String(folder)), 'capture.json'); const l = listLedgers().find((x) => x.sourceRef === f); return { ok: true, result: l ? ledgerShow(l.name) : null }; } catch (err) { return fail(err); } });
ipcMain.handle('ledger:build', async (_e, folder: string) => { try { if (!isSavedCapture(String(folder))) return { ok: false, error: 'Not a saved website capture.' }; const r = await buildLedger(resolve(String(folder))); return { ok: true, result: ledgerShow(r.ledger.name) }; } catch (err) { return fail(err); } });
ipcMain.handle('ledger:check', async (_e, name: string, rebuildFolder: string) => { try { if (!isSavedCapture(String(rebuildFolder))) return { ok: false, error: 'Pick a saved capture of the rebuild.' }; await checkLedger(String(name), resolve(String(rebuildFolder))); return { ok: true, result: ledgerShow(String(name)) }; } catch (err) { return fail(err); } });
ipcMain.handle('bundle:export', async (_e, folder: string) => { try { if (!isSavedCapture(String(folder))) return { ok: false, error: 'Not a saved website capture.' }; const r = await exportBundle(resolve(String(folder))); void shell.showItemInFolder(r.zip ?? r.folder); return { ok: true, result: r }; } catch (err) { return fail(err); } });
ipcMain.handle('ledger:claim', async (_e, name: string) => { try { return { ok: true, result: ledgerClaim(String(name)) }; } catch (err) { return fail(err); } });
// JavaScript while it runs: list targets on a local inspector, watch one, match it with the app open in File Lens.
let jsWatchRunning = false;
ipcMain.handle('js:runtimes', async (_e, endpoint: string) => { try { return { ok: true, result: await listRuntimeTargets(String(endpoint || '9229')) }; } catch (err) { return fail(err); } });
ipcMain.handle('js:watch', async (_e, endpoint: string, target: string, seconds: number, coverage: boolean, appPath?: string) => {
  if (jsWatchRunning) return { ok: false, error: 'A watch is already running.' };
  jsWatchRunning = true;
  try {
    const w = await watchRuntime(String(endpoint || '9229'), { target: String(target || '') || undefined, seconds: Number(seconds) || 10, coverage: !!coverage });
    let match, endpoints, unread: string[] = [];
    if (appPath && existsSync(String(appPath))) {
      const files = await collectJs(String(appPath)); unread = files.unread ?? [];
      match = matchRuntimeCode(w, files.scripts.map((f) => ({ path: f.path, sha256: sha('sha256').update(f.text).digest('hex') })));
      endpoints = compareEndpoints(buildGraph(files.scripts).endpoints, w.requests);
    }
    return { ok: true, result: { watch: w, summary: [...unread, ...summariseWatch(w)], match, endpoints } };
  } catch (err) { return fail(err); } finally { jsWatchRunning = false; }
});
// Stand-in: play a saved capture back from this computer. Its window can only reach the stand-in, never the internet.
const standinWindows = new Map<string, { win?: BrowserWindow; blocked: string[] }>();
ipcMain.handle('standin:start', async (_e, folder: string) => {
  try {
    const root = join(app.getPath('userData'), 'website-captures'); const f = resolve(String(folder));
    if (!f.startsWith(root + sep) || !existsSync(join(f, 'capture.json'))) return { ok: false, error: 'Not a saved website capture.' };
    const r = await startStandin(f); standinWindows.set(r.id, { blocked: [] }); return { ok: true, result: r };
  } catch (err) { return fail(err); }
});
ipcMain.handle('standin:open', async (_e, id: string) => {
  try {
    const [s] = showStandins({ id: String(id), limit: 0 }); const w = standinWindows.get(s.id) ?? { blocked: [] }; standinWindows.set(s.id, w);
    if (w.win && !w.win.isDestroyed()) { w.win.focus(); return { ok: true, result: true }; }
    const ses = session.fromPartition(`filelens-standin-${s.id}-${Date.now()}`);
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); ses.setPermissionCheckHandler(() => false); ses.on('will-download', (ev) => ev.preventDefault());
    ses.webRequest.onBeforeRequest((d, cb) => { const ok = d.url.startsWith(`${s.url}/`) || d.url === s.url || /^(data|blob|devtools|chrome-extension):/.test(d.url) || d.url.startsWith(s.url.replace(/^http/, 'ws')); if (!ok && w.blocked.length < 2000 && !w.blocked.includes(d.url)) w.blocked.push(d.url); cb({ cancel: !ok }); });
    const win = new BrowserWindow({ width: 1280, height: 900, title: `Offline copy of ${s.site} (File Lens stand-in)`, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.on('page-title-updated', (ev) => { ev.preventDefault(); });
    w.win = win; await win.loadURL(s.openPage).catch(() => undefined);
    return { ok: true, result: true };
  } catch (err) { return fail(err); }
});
ipcMain.handle('standin:show', async (_e, id: string) => { try { const [s] = showStandins({ id: String(id), limit: 300 }); return { ok: true, result: { ...s, blocked: standinWindows.get(s.id)?.blocked ?? [] } }; } catch (err) { return fail(err); } });
ipcMain.handle('standin:stop', async (_e, id: string) => { try { const w = standinWindows.get(String(id)); if (w?.win && !w.win.isDestroyed()) w.win.close(); standinWindows.delete(String(id)); return { ok: true, result: await stopStandins(String(id)) }; } catch (err) { return fail(err); } });
app.on('will-quit', () => { void stopStandins().catch(() => undefined); });
const surveyRoot = () => join(app.getPath('userData'), 'website-surveys');
let surveyRunning = false;
ipcMain.handle('survey:run', async (e, url: string, level: number) => {
  if (surveyRunning) return { ok: false, error: 'A survey is already running.' };
  surveyRunning = true; const sender = e.sender;
  try {
    const lv = Math.max(1, Math.min(4, Math.round(Number(level) || 1))) as 1 | 2 | 3 | 4;
    return { ok: true, result: await runSurvey(normaliseUrl(String(url ?? '')), lv, surveyRoot(), (p) => { if (!sender.isDestroyed()) sender.send('survey:progress', p); }, readMode() === 'clean') };
  } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; } finally { surveyRunning = false; }
});
ipcMain.handle('survey:list', async () => { try { return { ok: true, result: listSurveys(surveyRoot()) }; } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; } });
ipcMain.handle('survey:load', async (_e, folder: string) => {
  try { const f = resolve(String(folder)); if (!f.startsWith(surveyRoot() + sep)) throw new Error('Not a saved survey.'); return { ok: true, result: loadSurvey(f) }; } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
});
const firefoxProfile = () => join(app.getPath('userData'), 'firefox-profile');
const ffResult = async <T,>(f: () => Promise<T> | T) => { try { return { ok: true, result: await f() }; } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; } };
ipcMain.handle('firefox:status', () => ffResult(() => ({ installed: !!firefoxPath(), open: firefoxOpen(), mine: firefoxAttached(), profile: firefoxProfile() })));
ipcMain.handle('website:history', (_e, url: string) => ffResult(() => { const h = siteHistory(join(app.getPath('userData'), 'website-captures'), new URL(normaliseUrl(String(url ?? ''))).hostname, readMode() === 'clean'); return { scans: h.scans, done: h.done.length, next: h.next.length }; }));
ipcMain.handle('firefox:mine', (e) => ffResult(async () => {
  try { await useMyFirefox(); return { open: firefoxOpen() }; } catch (err) {
    // Only a missing control switch is about the launcher. Any other reason is shown as it is.
    if (!(err instanceof FirefoxConnectError) || err.problem !== 'no-switch') throw err;
    // Linux: offer to set up the person's own Firefox launcher so Firefox starts with its control switch.
    const st = launcherState(undefined, undefined, FIREFOX_PORT);
    if (!st.supported) throw err;
    if (st.ready) throw new Error('Firefox is set up for File Lens, but this Firefox was started before that (or not from the taskbar or menu). Close Firefox completely, open it again from the taskbar or menu, then click "Use my Firefox" again.');
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const opts = { type: 'question' as const, buttons: ['Set up Firefox', 'Cancel'], defaultId: 0, cancelId: 1, title: 'Set up Firefox for File Lens',
      message: 'Firefox needs its control switch before File Lens can scan with it.',
      detail: `File Lens can add the switch (--remote-debugging-port ${FIREFOX_PORT}) to your own Firefox launcher:\n${st.mine}\n\nThe system's launcher is not changed. Your bookmarks, add-ons and sign-ins are not touched. The switch lets programs on this computer control Firefox while it is open.` };
    const { response } = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    if (response !== 0) throw err;
    if (!setUpLauncher(FIREFOX_PORT).ready) throw new Error(`File Lens could not set up Firefox's launcher (${st.mine}). Start Firefox with: firefox --remote-debugging-port ${FIREFOX_PORT}`);
    throw new Error('Firefox is now set up for File Lens. Close Firefox completely, open it again from the taskbar or menu, then click "Use my Firefox" again.');
  }
}));
ipcMain.handle('firefox:open', () => ffResult(async () => { await openFirefox(firefoxProfile()); return { open: firefoxOpen() }; }));
ipcMain.handle('firefox:setup', () => ffResult(() => { setupFirefox(firefoxProfile()); return { started: true }; }));
ipcMain.handle('firefox:address', () => ffResult(() => firefoxAddress()));
ipcMain.handle('firefox:close', () => ffResult(async () => { await closeFirefox(); return { open: false }; }));
ipcMain.handle('plainsight:status', () => ffResult(() => ({ installed: process.platform === 'linux' && !!plainsightPath() })));
ipcMain.handle('plainsight:open', (_e, file: string) => ffResult(() => viewInPlainSight(String(file ?? ''))));
ipcMain.handle('explain:status', () => ffResult(() => explainStatus()));
ipcMain.handle('explain:open', (_e, file: string) => ffResult(() => {
  const { command, args, env } = fileLensMcp();
  return explainThis(String(file ?? ''), { root: join(app.getPath('userData'), 'explain'), version: app.getVersion(), agent: { command, args: args.slice(0, 1), env } });
}));
app.on('will-quit', () => { if (recovering()) stopRecovering(); });
// Answers and copies of recordings whose original was deleted go at every start, not only at the next "Explain this".
void app.whenReady().then(() => tidy(join(app.getPath('userData'), 'explain'))).catch(() => undefined);
// Firefox keeps its one control place taken when File Lens quits without letting go, so quitting waits for that (3 seconds at most).
let firefoxLetGo = false;
app.on('before-quit', (e) => {
  if (firefoxLetGo || !firefoxOpen()) return;
  e.preventDefault(); firefoxLetGo = true;
  void Promise.race([closeFirefox(), new Promise((r) => setTimeout(r, 3000))]).finally(() => app.quit());
});
// A scan begun in Deep that ended while Clean room was on (electron/readMode.ts keeps it).
ipcMain.handle('website:held', () => takePutBy('website:capture'));
ipcMain.handle('website:capture', async (e, url: string, maxPages: number, maxDepth: number, urls?: string[], engine?: string, signedIn?: boolean, skipScanned?: boolean) => {
  if (websiteCaptureRunning) return { ok: false, error: 'A website inspection is already running.' };
  websiteCaptureRunning = true;
  const sender = e.sender;
  try {
    const capture = await (engine === 'firefox' ? captureWebsiteFirefox : captureWebsite)({
      url: normaliseUrl(String(url ?? '')),
      // No page or depth limit: the person decides how big a scan is.
      maxPages: Math.max(1, Math.floor(Number(maxPages) || 8)),
      maxDepth: Number.isFinite(Number(maxDepth)) ? Math.max(0, Math.floor(Number(maxDepth))) : 2,
      outRoot: join(app.getPath('userData'), 'website-captures'),
      clean: readMode() === 'clean',
      signedIn: engine === 'firefox' && signedIn === true,
      skipScanned: skipScanned === true, tablet: true,
      urls: Array.isArray(urls) ? urls.filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)) : undefined,
    }, (p) => { if (!sender.isDestroyed()) sender.send('website:progress', p); }, (f) => { if (!sender.isDestroyed()) sender.send('website:frame', f); });
    return { ok: true, result: capture };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    websiteCaptureRunning = false;
  }
});

// ── Code view (rizin + Ghidra) ──────────────────────────────────────────────

function findTool(name: string): string | null {
  for (const d of [...(process.env.PATH ?? '').split(':'), '/usr/local/bin', '/usr/bin', '/opt/re-tools/rizin-0.9.1/bin']) {
    if (d && existsSync(join(d, name))) return join(d, name);
  }
  return null;
}

let codeSession: { session: CodeSession; path: string; sha256: string; baseAddress: number; functionAddrs: number[]; overview?: CodeOverview } | null = null;
// Ghidra refuses project paths with a folder starting with '.', so this cannot live under ~/.config.
const ghidraCacheRoot = () => join(app.getPath('documents'), 'File Lens', 'Ghidra projects');
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

ipcMain.handle('code:tools', () => ({ rizin: findTool('rizin'), ghidra: findTool('analyzeHeadless'), builtin: true }));

ipcMain.handle('code:open', async (e, path: string, sha256: string, engine?: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) return { ok: false, error: 'The file is not available.' };
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return { ok: false, error: 'Bad SHA-256.' };
  // File Lens's own engine reads programs without rizin; rizin is used when installed (and for cartridges).
  const rizin = findTool('rizin');
  codeSession?.session.close();
  // Game cartridges: rizin's loader for the format, or (Atari 5200) the CPU and load address.
  let load: ConstructorParameters<typeof RizinSession>[2];
  try {
    const fd = openSync(path, 'r'); const size = fstatSync(fd).size;
    const head = Buffer.alloc(Math.min(size, 64 * 1024)); readSync(fd, head, 0, head.length, 0);
    const tail = Buffer.alloc(Math.min(size, 64)); readSync(fd, tail, 0, tail.length, size - tail.length); closeSync(fd);
    const rom = identifyRom(basename(path), size, new Uint8Array(head), new Uint8Array(tail));
    if (rom) {
      const plugin = ({ NES: 'nes', 'Game Boy': 'ningb', 'Game Boy Advance': 'ningba', 'Super Nintendo': 'sfc', Sega: 'smd', 'Nintendo 64': 'z64' } as Record<string, string>)[
        rom.console.startsWith('Nintendo Entertainment') ? 'NES' : rom.console.startsWith('Game Boy Advance') ? 'Game Boy Advance' : rom.console.startsWith('Game Boy') ? 'Game Boy' : rom.console.startsWith('Sega') ? 'Sega' : rom.console.startsWith('Nintendo 64') && rom.format.includes('.z64') ? 'Nintendo 64' : rom.console];
      load = plugin ? { plugin, entry: rom.console === 'Super Nintendo' ? undefined : rom.entry } : { arch: rom.arch, bits: rom.bits, base: rom.base, entry: rom.entry };
    }
  } catch { /* opened as an ordinary program */ }
  let session: CodeSession;
  try { session = openCodeSession(path, rizin, load, engine === 'rizin' || engine === 'builtin' ? engine : undefined); } catch (err) { codeSession = null; return { ok: false, error: errText(err) }; }
  codeSession = { session, path, sha256, baseAddress: 0, functionAddrs: [] };
  const sender = e.sender;
  try {
    const overview = await session.analyse((stage) => { if (!sender.isDestroyed()) sender.send('code:progress', { tool: session.engine === 'rizin' ? 'rizin' : 'File Lens engine', stage }); });
    if (codeSession?.session !== session) return { ok: false, error: 'Another file was opened.' };
    codeSession.baseAddress = overview.baseAddress;
    codeSession.functionAddrs = overview.functions.filter((f) => !f.isImport).map((f) => f.addr);
    codeSession.overview = overview;
    // Your names from earlier are put back (shared with the command line).
    try { const notes = loadCodeNotes(sha256, path); await session.applyNames(Object.entries(notes.names).map(([a, v]) => ({ addr: parseInt(a, 16), name: v.name }))); } catch { /* no notes */ }
    const cache = readDecompileCache(ghidraCacheRoot(), sha256);
    return { ok: true, result: { overview, decompiled: cache } };
  } catch (err) {
    session.close();
    return { ok: false, error: errText(err) };
  }
});

ipcMain.handle('code:function', async (_e, addr: number) => {
  if (!codeSession) return { ok: false, error: 'No program is open in the code view.' };
  try { return { ok: true, result: await codeSession.session.functionDetail(addr) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

ipcMain.handle('code:xrefs', async (_e, addr: number) => {
  if (!codeSession) return { ok: false, error: 'No program is open in the code view.' };
  try { return { ok: true, result: await codeSession.session.xrefsTo(addr) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

// Your names, comments and bookmarks for the open program (electron/codeNotes.ts).
ipcMain.handle('code:notes', () => { const cs = codeSession; if (!cs) return { ok: false, error: 'No program is open in the code view.' }; try { return { ok: true, result: loadCodeNotes(cs.sha256, cs.path) }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('code:name', async (_e, addr: number, name: string) => {
  const cs = codeSession; if (!cs?.overview) return { ok: false, error: 'No program is open in the code view.' };
  try {
    const was = cs.overview.functions.find((f) => f.addr === addr)?.name;
    const r = await setNames(cs.sha256, cs.path, [{ addr, name: String(name ?? ''), was }]);
    await cs.session.applyNames(r.changed.map((c) => ({ addr, name: c.name ?? c.was ?? null })));
    return { ok: true, result: { notes: r.notes, functions: cs.overview.functions } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('code:comment', async (_e, addr: number, text: string, inline: boolean) => { const cs = codeSession; if (!cs) return { ok: false, error: 'No program is open in the code view.' }; try { return { ok: true, result: (await setComment(cs.sha256, cs.path, addr, String(text ?? ''), inline === true)).notes }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('code:bookmark', async (_e, addr: number, label: string | null) => { const cs = codeSession; if (!cs) return { ok: false, error: 'No program is open in the code view.' }; try { return { ok: true, result: (await setBookmark(cs.sha256, cs.path, addr, label === null ? null : String(label))).notes }; } catch (err) { return { ok: false, error: errText(err) }; } });

// The investigation notebook on disk, shared with the command line / AI tools (electron/notebookStore.ts).
const notebookError = (err: unknown) => ({ ok: false, error: errText(err), damaged: err instanceof DamagedNotebook });
ipcMain.handle('notebook:load', (_e, key: string) => { try { return { ok: true, result: readNotebook(String(key)) }; } catch (err) { return notebookError(err); } });
ipcMain.handle('notebook:save', async (_e, base: Notebook, mine: Notebook) => { try { return { ok: true, result: await addToNotebook(base, mine) }; } catch (err) { return notebookError(err); } });
ipcMain.handle('notebook:earlier', (_e, key: string, url: string) => { try { return { ok: true, result: earlierNotebooks(String(key), String(url)) }; } catch (err) { return notebookError(err); } });
ipcMain.handle('notebook:goOn', async (_e, key: string, earlier: string, target: NonNullable<Notebook['target']>) => { try { return { ok: true, result: await goOnWith(String(key), String(earlier), target) }; } catch (err) { return notebookError(err); } });
ipcMain.handle('notebook:setAside', async (_e, key: string) => { try { return { ok: true, result: await setAside(String(key)) }; } catch (err) { return notebookError(err); } });
// Notes that are still being written when File Lens is closed, and a Ghidra that is being ended: it waits for them.
let notesWaited = false; // 20 seconds at most; what isn't on the disk then gets there at the next start
app.on('will-quit', (e) => { const rest = notesWaited ? [] : [stillWriting(), stopGhidra()].filter(Boolean); if (rest.length) { e.preventDefault(); notesWaited = true; void Promise.race([Promise.allSettled(rest), new Promise((r) => setTimeout(r, 20_000))]).finally(() => app.quit()); } });
// Without the watching (a full list of watched folders, a missing drive), a window still looks again whenever it comes to the front.
void app.whenReady().then(() => { try { watchNotebooks((key) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('notebook:written', key); }); } catch (err) { console.warn('Notebooks are not watched:', errText(err)); } });

// Getting around: an address, name or "offset:0x…" → address; where an address is; bytes.
ipcMain.handle('code:place', async (_e, where: string) => {
  const cs = codeSession; if (!cs?.overview) return { ok: false, error: 'No program is open in the code view.' };
  try {
    const w = String(where ?? '').trim(); const off = /^(offset|file):\s*(0x[0-9a-f]+|\d+)$/i.exec(w);
    let addr: number | null = null;
    if (off) { addr = await cs.session.addressOfOffset(Number(off[2])); if (addr === null) throw new Error('That part of the file is not loaded into memory.'); }
    else if (/^0x[0-9a-f]+$/i.test(w)) addr = parseInt(w, 16);
    else { const f = cs.overview.functions.find((x) => x.name === w) ?? cs.overview.functions.find((x) => x.name.endsWith(`.${w}`)) ?? cs.overview.functions.find((x) => x.name.toLowerCase().includes(w.toLowerCase()));
      const mine = Object.entries(loadCodeNotes(cs.sha256, cs.path).names).find(([, v]) => v.name === w);
      addr = f ? f.addr : mine ? parseInt(mine[0], 16) : null; }
    if (addr === null) throw new Error(`Nothing called ${w}.`);
    return { ok: true, result: { addr, ...(await cs.session.whereIs(addr)), inFunction: cs.session.containing(addr)?.addr ?? null } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('code:bytes', async (_e, addr: number, length: number) => { const cs = codeSession; if (!cs) return { ok: false, error: 'No program is open in the code view.' }; try { return { ok: true, result: await cs.session.readBytes(Number(addr), Number(length)) }; } catch (err) { return { ok: false, error: errText(err) }; } });

// Evidence shown in the app is kept too (electron/evidenceStore.ts), like the tools' evidence.
ipcMain.handle('evidence:keep', (_e, list: unknown) => { try { return { ok: true, result: keepEvidence(list) }; } catch (err) { return { ok: false, error: errText(err) }; } });

// Feature find and call paths in the open program (shared with the command line: electron/featureFind.ts).
ipcMain.handle('code:feature', async (_e, query: string) => {
  if (!codeSession?.overview) return { ok: false, error: 'No program is open in the code view.' };
  try { return { ok: true, result: await findFeature({ session: codeSession.session, overview: codeSession.overview }, query, { limit: 60 }) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('code:callPath', async (_e, from: string, to: string) => {
  const cs = codeSession; if (!cs?.overview) return { ok: false, error: 'No program is open in the code view.' };
  const o = cs.overview;
  const resolve = async (w: string) => {
    const t = w.trim(); if (/^0x[0-9a-f]+$/i.test(t)) return { addr: parseInt(t, 16), label: t };
    const f = o.functions.find((x) => x.name === t) ?? o.functions.find((x) => x.name.endsWith(`.${t}`)) ?? o.functions.find((x) => x.name.toLowerCase().includes(t.toLowerCase()));
    if (!f) throw new Error(`No function named ${t}.`); return { addr: f.addr, label: f.name };
  };
  try { return { ok: true, result: await findCallPath({ session: cs.session, overview: o }, from, to, resolve) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

ipcMain.handle('code:decompile', async (e, addrs: number[] | null) => {
  if (!codeSession) return { ok: false, error: 'No program is open in the code view.' };
  const ghidra = findTool('analyzeHeadless');
  if (!ghidra) return { ok: false, error: 'Ghidra is not installed. Install Ghidra to see C-like code.' };
  const sender = e.sender;
  const wanted = Array.isArray(addrs) && addrs.length > 0 ? addrs.slice(0, 200).map(Number) : codeSession.functionAddrs;
  try {
    const cache = await runGhidra({
      analyzeHeadless: ghidra, scriptDir: app.isPackaged ? join(process.resourcesPath, 'ghidra') : join(app.getAppPath(), 'electron', 'ghidra'), cacheRoot: ghidraCacheRoot(),
      path: codeSession.path, sha256: codeSession.sha256, baseAddress: codeSession.baseAddress, addresses: wanted, limit: 5000,
      onProgress: (stage) => { if (!sender.isDestroyed()) sender.send('code:progress', { tool: 'ghidra', stage }); },
    });
    return { ok: true, result: cache };
  } catch (err) {
    return { ok: false, error: errText(err) };
  }
});

ipcMain.handle('code:builtinC', (_e, addr: number) => {
  const cs = codeSession; if (!cs) return { ok: false, error: 'No program is open in the code view.' };
  if (cs.session.engine !== 'built-in') return { ok: false, error: 'File Lens\'s own decompiler works with File Lens\'s own engine; choose it in the Engine menu.' };
  try { return { ok: true, result: cs.session.decompile(Number(addr)) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('code:stopGhidra', async () => { await stopGhidra(); return { ok: true }; });

ipcMain.handle('code:close', () => { codeSession?.session.close(); codeSession = null; void stopGhidra(); return { ok: true }; });

app.on('before-quit', () => { codeSession?.session.close(); void stopGhidra(); });

// ── Check a rebuilt app ─────────────────────────────────────────────────────

let rebuildCheckRunning = false;

ipcMain.handle('rebuild:check', async (e, projectDir: string) => {
  if (typeof projectDir !== 'string' || !isAbsolute(projectDir) || !existsSync(projectDir)) return { ok: false, error: 'Choose the build folder.' };
  if (rebuildCheckRunning || websiteCaptureRunning) return { ok: false, error: 'A check or website inspection is already running.' };
  if (runningBuild) return { ok: false, error: 'A build is still running. Wait for it to finish.' };
  rebuildCheckRunning = true;
  const sender = e.sender, clean = readMode() === 'clean';
  const say = (stage: string) => { if (!sender.isDestroyed()) sender.send('rebuild:progress', { stage }); };
  try {
    const result = await checkBuild(projectDir, {
      onProgress: say,
      capture: (url, outRoot) => captureWebsite({ url, maxPages: 30, maxDepth: 2, outRoot, clean, press: false }, (p) => say(`Screenshots: ${p.stage}${p.page ? ` ${p.page}` : ''}`)),
      images: electronImageTools,
    });
    return { ok: true, result };
  } catch (err) {
    return { ok: false, error: errText(err) };
  } finally {
    rebuildCheckRunning = false;
  }
});

// ── Matching rounds: check, improve, check again — bounded ─────────────────

let matchStop = false;

ipcMain.handle('rebuild:matchRounds', async (e, projectDir: string, limits: Partial<MatchLimits>) => {
  if (typeof projectDir !== 'string' || !isAbsolute(projectDir) || !existsSync(join(projectDir, 'REQUEST.json'))) return { ok: false, error: 'Choose a build folder made by File Lens (it has REQUEST.json).' };
  if (rebuildCheckRunning || websiteCaptureRunning || runningBuild) return { ok: false, error: 'A build, check or website inspection is already running.' };
  let saved: Partial<BuildRequest>;
  try { saved = JSON.parse(readFileSync(join(projectDir, 'REQUEST.json'), 'utf8')) as Partial<BuildRequest>; } catch { return { ok: false, error: 'REQUEST.json could not be read.' }; }
  const sender = e.sender, clean = readMode() === 'clean'; // for all rounds: work begun in Deep isn't marked as Clean room later
  const send = (ch: string, v: unknown) => { if (!sender.isDestroyed()) sender.send(ch, v); };
  rebuildCheckRunning = true;
  matchStop = false;
  let lastCheck: import('./rebuildCheck.js').CheckResult | null = null;
  try {
    const result = await runMatchRounds(limits, {
      now: () => Date.now(),
      stopped: () => matchStop,
      snapshot: () => snapshotApp(projectDir),
      restore: () => restoreApp(projectDir),
      onProgress: (text, rounds) => send('rebuild:rounds', { text, rounds }),
      check: async () => {
        lastCheck = await checkBuild(projectDir, {
          onProgress: (stage) => send('rebuild:progress', { stage }),
          capture: (url, outRoot) => captureWebsite({ url, maxPages: 30, maxDepth: 2, outRoot, clean, press: false }, (p) => send('rebuild:progress', { stage: `Screenshots: ${p.stage}${p.page ? ` ${p.page}` : ''}` })),
          images: electronImageTools,
        });
        return lastCheck.layout ? lastCheck.layout.average : null;
      },
      improve: () => new Promise<BuildOutcome>((done) => {
        const t0 = Date.now();
        let res: { ok: boolean; inputTokens?: number; outputTokens?: number; costUsd?: number; text?: string } | null = null;
        let err = '';
        try {
          runningBuild = startBuild({
            projectDir, refine: true, appName: String(saved.appName ?? 'App'), stack: (['apple', 'rust', 'godot', 'unity', 'unreal'] as const).find((x) => x === saved.stack) ?? 'web',
            fidelity: saved.fidelity === 'own' ? 'own' : 'close', cleanRoom: clean, permission: saved.permission === true, briefMarkdown: '', sourceKind: saved.sourceKind,
            ai: buildChoice(saved.ai, saved.model), extra: extraSlot(extraKey()),
          }, (ev) => {
            send('builder:event', ev);
            if (ev.type === 'result') res = ev;
            if (ev.type === 'error') err = ev.message;
            if (ev.type === 'exit') {
              runningBuild = null;
              const r = res as typeof res;
              done({ ok: !!r?.ok && ev.code === 0, durationMs: Date.now() - t0, inputTokens: r?.inputTokens ?? 0, outputTokens: r?.outputTokens ?? 0, costUsd: r?.costUsd, error: r?.ok ? undefined : (err || r?.text || `exit ${ev.code}`).slice(0, 300) });
            }
          });
        } catch (x) { runningBuild = null; done({ ok: false, durationMs: Date.now() - t0, inputTokens: 0, outputTokens: 0, error: errText(x) }); }
      }),
    });
    writeRoundsReport(projectDir, result);
    return { ok: true, result, check: lastCheck };
  } catch (err) {
    return { ok: false, error: errText(err) };
  } finally {
    rebuildCheckRunning = false;
    matchStop = false;
  }
});

ipcMain.handle('rebuild:matchStop', () => {
  matchStop = true;
  if (runningBuild) runningBuild.stop();
  return { ok: true };
});

// ── Electron apps ───────────────────────────────────────────────────────────

ipcMain.handle('electron-app:inspect', (_e, path: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The app is not available.' };
  try { return { ok: true, result: inspectElectronApp(path) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── .NET source (ILSpy) ─────────────────────────────────────────────────────

ipcMain.handle('dotnet:tools', () => ({ ilspy: findIlspy() }));

ipcMain.handle('dotnet:decompile', async (_e, path: string, sha256: string, typeName: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const ilspy = findIlspy();
  if (!ilspy) return { ok: false, error: 'ILSpy (ilspycmd) is not installed. Install it with: dotnet tool install -g ilspycmd' };
  try { return { ok: true, result: await decompileType({ ilspy, path, sha256: String(sha256), typeName: String(typeName) }) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── Java (JAR and class files) ──────────────────────────────────────────────

ipcMain.handle('java:inspect', async (_e, path: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try { return { ok: true, result: await inspectJava(path) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

ipcMain.handle('java:source', async (_e, path: string, sha256: string, className: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const vineflower = findVineflower();
  if (!vineflower) return { ok: false, error: 'Vineflower was not found (looked for vineflower*.jar in /opt/re-tools, ~/tools).' };
  try { return { ok: true, result: await javaSource({ path, sha256: String(sha256), className: String(className), vineflower }) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── Godot games ─────────────────────────────────────────────────────────────

ipcMain.handle('godot:inspect', (_e, path: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try { return { ok: true, result: godotReport(path) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

ipcMain.handle('godot:script', async (_e, path: string, script: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try { const r = await godotScript(path, String(script)); return { ok: true, result: { script: r.script ?? '', code: r.code ?? '', note: r.note } }; } catch (err) { return { ok: false, error: errText(err) }; }
});

ipcMain.handle('godot:picture', (_e, path: string, texture: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try {
    const p = godotPicture(path, String(texture));
    return { ok: true, result: p.ok ? { texture: p.texture, width: p.width, height: p.height, how: p.how, dataUrl: `data:image/${p.type};base64,${Buffer.from(p.bytes).toString('base64')}` } : { texture: p.texture, width: p.width, height: p.height, how: p.reason } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});

/** Writes every script ('scripts') or every file ('files') into a folder the person picks. */
ipcMain.handle('godot:save', async (e, path: string, what: 'scripts' | 'files') => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const win = BrowserWindow.fromWebContents(e.sender);
  const pick = await (win ? dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: what === 'scripts' ? 'Folder for the scripts' : 'Folder for the files' }) : dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }));
  if (pick.canceled || !pick.filePaths[0]) return { ok: false, error: 'No folder chosen.' };
  try {
    if (what === 'scripts') { const r = await godotScript(path, 'all', pick.filePaths[0]); return { ok: true, result: { folder: r.folder!, written: r.written!, failed: r.failed ?? [] } }; }
    const r = await godotExtract(path, pick.filePaths[0]); return { ok: true, result: { folder: r.folder, written: r.written, failed: [...(r.skipped ? [`${r.skipped} encrypted files skipped`] : []), `${r.pictures} textures also saved as pictures, ${r.scripts} scripts as GDScript`, ...r.notPictures.slice(0, 3)] } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── GDB debugger ────────────────────────────────────────────────────────────
async function gdbView(s: GdbSession) {
  const stopped = s.status.state === 'stopped';
  const regs = stopped ? await s.registers().catch(() => []) : [];
  const sp = regs.find((r) => r.name === 'rsp' || r.name === 'sp')?.value;
  return { session: s.id, status: s.status, backtrace: stopped ? await s.backtrace(32).catch(() => []) : [], disassembly: stopped ? await s.disassemble(20).catch(() => []) : [], registers: regs, stack: stopped && sp ? await s.memory(sp, 64).catch(() => []) : [] };
}
/** A Rizin session in the same shape as a GDB one, so the Debugger tab shows both alike. */
async function rzView(s: RizinDebugSession) {
  const st = s.status, stopped = st.state === 'stopped';
  const regs = stopped ? await s.registers().catch(() => []) : [];
  const sp = regs.find((r) => ['rsp', 'esp', 'sp'].includes(r.name))?.value;
  return {
    session: s.id, engine: 'rizin' as const,
    status: { ...st, stop: st.stop && { reason: st.stop.reason, signal: st.stop.signal, meaning: st.stop.meaning, exitCode: st.stop.exitCode, frame: st.stop.address ? { address: st.stop.address, fileAddress: st.stop.fileAddress, function: st.stop.function } : undefined },
      breakpoints: st.breakpoints.map((b, i) => ({ number: String(i + 1), where: b.where, address: b.fileAddress ?? b.address, hits: -1 })) },
    backtrace: stopped ? await s.backtrace(32).catch(() => []) : [], disassembly: stopped ? await s.disassemble(20).catch(() => []) : [],
    registers: regs.map((r) => ({ name: r.name, value: r.value.replace(/^0x0+(?=[0-9a-f])/i, '0x') })), stack: stopped && sp ? await s.memory(sp, 64).catch(() => []) : [],
  };
}
ipcMain.handle('gdb:begin', async (e, path: string, o: { args?: string[]; start?: 'main' | 'first' | 'run'; breakpoints?: string[]; engine?: 'gdb' | 'rizin' }) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const win = BrowserWindow.fromWebContents(e.sender);
  const ask = { type: 'warning' as const, buttons: ['Run it in the debugger', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Run this program?', message: `Run ${basename(path)} under ${o?.engine === 'rizin' ? 'Rizin' : 'GDB'}?`, detail: `This starts the program on this computer with your permissions, so its code runs (not in the sandbox).${o?.args?.length ? `\n\nArguments: ${o.args.join(' ')}` : ''}` };
  const answer = await (win ? dialog.showMessageBox(win, ask) : dialog.showMessageBox(ask));
  if (answer.response !== 0) return { ok: false, error: 'Not started.' };
  const bps = (o?.breakpoints ?? []).map((b) => (/^0x[0-9a-f]+$/i.test(b) ? parseInt(b, 16) : b));
  if (o?.engine === 'rizin') {
    try { return { ok: true, result: await rzView(await rizinDebugSessions.begin(path, Array.isArray(o?.args) ? o.args.map(String) : [], o?.start ?? 'main', bps)) }; }
    catch (err) { return { ok: false, error: errText(err) }; }
  }
  try {
    const s = await gdbSessions.begin(path, Array.isArray(o?.args) ? o.args.map(String) : [], o?.start ?? 'main', (o?.breakpoints ?? []).map((b) => (/^0x[0-9a-f]+$/i.test(b) ? parseInt(b, 16) : b)));
    return { ok: true, result: await gdbView(s) };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('gdb:do', async (_e, id: string, a: { action?: string; command?: string; where?: string }) => {
  if (String(id).startsWith('rz')) {
    try {
      const s = rizinDebugSessions.get(String(id)); let output = '', error: string | undefined;
      if (a.command) { const r = await s.command(String(a.command)); output = [r.output.trimEnd(), r.messages].filter(Boolean).join('\n'); }
      else if (a.action === 'break') await s.breakAt(/^0x[0-9a-f]+$/i.test(a.where ?? '') ? parseInt(a.where!, 16) : String(a.where ?? ''));
      else if (['continue', 'stepi', 'over', 'finish'].includes(a.action ?? '')) await s.action(a.action as 'continue');
      return { ok: true, result: { output, error, view: await rzView(s) } };
    } catch (err) { return { ok: false, error: errText(err) }; }
  }
  try {
    const s = gdbSessions.get(String(id)); let output = '', error: string | undefined;
    if (a.command) { const r = await s.command(String(a.command), 10000); output = r.output; error = r.error; }
    else if (a.action === 'break') await s.breakAt(/^0x[0-9a-f]+$/i.test(a.where ?? '') ? parseInt(a.where!, 16) : String(a.where ?? ''));
    else if (['continue', 'step', 'next', 'stepi', 'finish'].includes(a.action ?? '')) await s.command(a.action!, 10000);
    return { ok: true, result: { output, error, view: await gdbView(s) } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('gdb:end', async (_e, id: string) => { try { await (String(id).startsWith('rz') ? rizinDebugSessions : gdbSessions).get(String(id)).end(); } catch { /* already ended */ } return { ok: true, result: true }; });
app.on('will-quit', () => { void gdbSessions.endAll(); void rizinDebugSessions.endAll(); void fridaPcSessions.endAll(); });

// ── Recorded runs ───────────────────────────────────────────────────────────
const runsDir = () => join(app.getPath('userData'), 'runs');
ipcMain.handle('run:record', async (e, path: string, o: { args?: string[]; steps?: string; seconds?: number; cols?: number; rows?: number; allowNetwork?: boolean; name?: string }) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  let steps; try { steps = parseSteps(o?.steps ?? ''); } catch (err) { return { ok: false, error: errText(err) }; }
  const win = BrowserWindow.fromWebContents(e.sender);
  const ask = { type: 'warning' as const, buttons: ['Run it in the sandbox', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Run this program?', message: `Run ${basename(path)} in the sandbox and record it?`,
    detail: `${isWindowsExe(path) ? 'This is a Windows program: it runs under Wine, with its own Wine folder (C:\\windows read-only) and no screen, so only console programs work.\n\n' : ''}It runs on this computer inside the sandbox: the system read-only, its own empty home and /tmp, ${o?.allowNetwork ? 'network ALLOWED' : 'no network'}, stopped after ${o?.seconds ?? 30} s.${o?.args?.length ? `\n\nArguments: ${o.args.join(' ')}` : ''}\n\n${steps.length} step(s) of typed input.` };
  const answer = await (win ? dialog.showMessageBox(win, ask) : dialog.showMessageBox(ask));
  if (answer.response !== 0) return { ok: false, error: 'Not started.' };
  try { return { ok: true, result: await recordRun(path, { args: Array.isArray(o?.args) ? o.args.map(String) : [], steps, seconds: o?.seconds, cols: o?.cols, rows: o?.rows, allowNetwork: o?.allowNetwork === true, name: o?.name, runsDir: runsDir() }) }; }
  catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('run:list', (_e, program?: string) => { try { return { ok: true, result: listRuns(runsDir()).filter((r) => !program || r.program === program) }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('run:load', (_e, id: string) => {
  try {
    const run = loadRun(String(id), runsDir());
    if (!run.dir.startsWith(runsDir() + '/')) return { ok: false, error: 'Not a File Lens run.' };
    const cast = readFileSync(join(run.dir, 'recording.cast'), 'utf8').trim().split('\n').slice(1).map((l) => JSON.parse(l) as [number, string, string]);
    return { ok: true, result: { run, cast } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('run:compare', (_e, a: string, b: string) => { try { return { ok: true, result: compareRuns(loadRun(String(a), runsDir()), loadRun(String(b), runsDir())) }; } catch (err) { return { ok: false, error: errText(err) }; } });

// ── rtl_433 on radio recordings (sandboxed, no network) ─────────────────────
ipcMain.handle('radio:decode', (_e, path: string, o: { format?: IqFormat; rate?: number; centerHz?: number; decoders?: number[] | 'all'; flex?: string[]; analyze?: boolean }) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try { return { ok: true, result: rtl433Decode(path, { format: o?.format, rate: Number(o?.rate) || undefined, centerHz: Number(o?.centerHz) || undefined, decoders: o?.decoders === 'all' ? 'all' : Array.isArray(o?.decoders) ? o.decoders.map(Number) : undefined, flex: Array.isArray(o?.flex) ? o.flex.map(String) : [], analyze: o?.analyze === true }) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('radio:decoders', (_e, query: string) => { try { return { ok: true, result: rtl433Decoders(String(query ?? '')) }; } catch (err) { return { ok: false, error: errText(err) }; } });

// ── tshark on captures ──────────────────────────────────────────────────────
ipcMain.handle('tshark:info', () => { try { return { ok: true, result: tsharkInfo() }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('tshark:fields', (_e, path: string, fields: string[], o: { filter?: string; decodeAs?: string[]; twoPass?: boolean; limit?: number }) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try { return { ok: true, result: tsharkFields(path, Array.isArray(fields) ? fields.map(String) : [], { filter: o?.filter, decodeAs: o?.decodeAs, twoPass: o?.twoPass === true, limit: o?.limit }) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('tshark:catalog', (_e, kind: 'protocols' | 'fields', query: string, protocol: string) => { try { return { ok: true, result: tsharkCatalog(kind === 'protocols' ? 'protocols' : 'fields', String(query ?? ''), String(protocol ?? '')) }; } catch (err) { return { ok: false, error: errText(err) }; } });

// ── Desktop programs' windows (AT-SPI) ──────────────────────────────────────
const walkDir = () => join(app.getPath('userData'), 'walkthroughs');
ipcMain.handle('ui:apps', async () => { try { return { ok: true, result: await listDesktopApps() }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('ui:tree', async (_e, pid: number) => {
  try {
    const p = Number(pid); if (!Number.isInteger(p) || p <= 0) return { ok: false, error: 'Not a process id.' };
    const tree = await readDesktopUi(p);
    const dir = mkdtempSync(join(app.getPath('temp'), 'fl-uipic-'));
    const pictures = (await desktopPictures(p, dir).catch(() => [])).map((x) => ({ title: x.title, width: x.width, height: x.height, data: `data:image/png;base64,${readFileSync(x.file).toString('base64')}` }));
    rmSync(dir, { recursive: true, force: true });
    return { ok: true, result: { tree, pictures } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('ui:walk', async (e, path: string, o: { args?: string[]; steps?: string; seconds?: number; allowNetwork?: boolean; name?: string }) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  let steps; try { steps = parseUiSteps(o?.steps ?? ''); } catch (err) { return { ok: false, error: errText(err) }; }
  const win = BrowserWindow.fromWebContents(e.sender);
  const ask = { type: 'warning' as const, buttons: ['Run it in the sandbox', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Run this program?', message: `Run ${basename(path)} in the sandbox and walk through its windows?`,
    detail: `It runs on this computer inside the sandbox: the system read-only, its own empty home and /tmp, ${o?.allowNetwork ? 'network ALLOWED' : 'no network'}, stopped after ${o?.seconds ?? 60} s. Its windows appear on your screen, and File Lens moves the mouse and clicks in them for the steps, so leave the mouse alone until it finishes.${o?.args?.length ? `\n\nArguments: ${o.args.join(' ')}` : ''}\n\n${steps.length} step(s).` };
  const answer = await (win ? dialog.showMessageBox(win, ask) : dialog.showMessageBox(ask));
  if (answer.response !== 0) return { ok: false, error: 'Not started.' };
  try { return { ok: true, result: await recordWalkthrough(path, { args: Array.isArray(o?.args) ? o.args.map(String) : [], steps, seconds: o?.seconds, allowNetwork: o?.allowNetwork === true, name: o?.name, dir: walkDir() }) }; }
  catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('ui:list', (_e, program?: string) => { try { return { ok: true, result: listWalkthroughs(walkDir()).filter((r) => !program || r.program === program) }; } catch (err) { return { ok: false, error: errText(err) }; } });
ipcMain.handle('ui:load', (_e, id: string) => {
  try {
    const w = loadWalkthrough(String(id), walkDir());
    if (!w.dir.startsWith(walkDir() + '/')) return { ok: false, error: 'Not a File Lens walkthrough.' };
    const pictures = w.pictures.map((p) => { const f = join(w.dir, 'pictures', basename(p.file)); return { ...p, data: rawExistsSync(f) ? `data:image/png;base64,${readFileSync(f).toString('base64')}` : '' }; });
    return { ok: true, result: { walkthrough: w, pictures } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('ui:compare', (_e, a: string, b: string) => { try { return { ok: true, result: compareWalkthroughs(loadWalkthrough(String(a), walkDir()), loadWalkthrough(String(b), walkDir())) }; } catch (err) { return { ok: false, error: errText(err) }; } });

// ── Frida on PC programs ────────────────────────────────────────────────────
ipcMain.handle('fridapc:begin', async (e, path: string, o: { args?: string[]; hooks?: string; watch?: boolean; script?: string }) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const hooks = parseFridaHooks(o?.hooks ?? '');
  const win = BrowserWindow.fromWebContents(e.sender);
  const changes = hooks.filter((h) => h.replaceReturn !== undefined);
  const ask = { type: 'warning' as const, buttons: ['Run it with Frida', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Run this program?', message: `Run ${basename(path)} with Frida watching it?`,
    detail: `This starts the program on this computer with your permissions, so its code runs (not in the sandbox).${o?.args?.length ? `\n\nArguments: ${o.args.join(' ')}` : ''}${changes.length ? `\n\nFile Lens will change what these return: ${changes.map((h) => `${h.where} → ${h.replaceReturn}`).join(', ')}` : ''}${o?.script ? '\n\nYour Frida script runs inside it too.' : ''}` };
  const answer = await (win ? dialog.showMessageBox(win, ask) : dialog.showMessageBox(ask));
  if (answer.response !== 0) return { ok: false, error: 'Not started.' };
  try {
    fridaReady();
    const t = await fridaTools();
    if (!t.python || !t.frida) return { ok: false, error: 'Frida for Python is needed (pipx install frida-tools).' };
    const s = fridaPcSessions.create(t.python, dirname(fridaScriptPaths().runner));
    try {
      await s.spawnProgram(path, Array.isArray(o?.args) ? o.args.map(String) : [], { watch: o?.watch !== false, hooks });
      if (o?.script) await s.loadScript(String(o.script));
    } catch (err) { await s.end(); throw err; }
    return { ok: true, result: { session: s.id, status: s.status } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('fridapc:show', async (_e, id: string) => {
  try { const s = fridaPcSessions.get(String(id)); await s.flush(); return { ok: true, result: s.status }; }
  catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('fridapc:script', async (_e, id: string, source: string) => {
  try { const s = fridaPcSessions.get(String(id)); return { ok: true, result: { scriptId: await s.loadScript(String(source)), status: s.status } }; }
  catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('fridapc:end', async (_e, id: string) => {
  try { return { ok: true, result: await fridaPcSessions.get(String(id)).end() }; }
  catch (err) { return { ok: false, error: errText(err) }; }
});

/** Reads a crash dump with the program's and libraries' files on disk (for call chains and names). */
ipcMain.handle('core:read', (_e, path: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try { return { ok: true, result: readCoreDumpFromDisk(path) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

/** Takes every part of a firmware image out into a new folder inside one the person picks. */
ipcMain.handle('firmware:extract', async (e, path: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const win = BrowserWindow.fromWebContents(e.sender);
  const opts = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[], title: 'Where to put the parts (a new folder is made inside)', defaultPath: dirname(path) };
  const pick = await (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts));
  if (pick.canceled || !pick.filePaths[0]) return { ok: false, error: 'No folder chosen.' };
  try {
    const r = await extractFirmware(path, defaultPartsFolder(join(pick.filePaths[0], basename(path))));
    return { ok: true, result: { folder: r.outDir, parts: r.parts.length, files: r.parts.reduce((n, p) => n + (p.files ?? 0), 0), bytes: r.bytesWritten, notes: r.notes } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── Unreal Engine games ─────────────────────────────────────────────────────

ipcMain.handle('unreal:inspect', (_e, path: string, key?: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try { return { ok: true, result: unrealReport(path, '', key ? String(key) : undefined, 20000) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

/** One file from the packages: text files as text, pictures as a picture, anything else only its size and first bytes. */
ipcMain.handle('unreal:file', (_e, path: string, file: string, key?: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  try {
    if (/\.uasset$/i.test(String(file))) {
      try {
        const t = unrealTexturePicture(path, String(file), key ? String(key) : undefined);
        return { ok: true, result: { size: 0, texture: `${t.name}: ${t.width}×${t.height} ${t.format}, ${t.mips} levels${t.png ? (t.levelWidth !== t.width ? ` (shown: ${t.levelWidth}×${t.levelHeight})` : '') : ` · ${t.reason}`}`,
          dataUrl: t.png ? `data:image/png;base64,${Buffer.from(t.png).toString('base64')}` : undefined } };
      } catch { /* not a texture: show its first bytes below */ }
    }
    const { bytes, checked } = unrealFileBytes(path, String(file), key ? String(key) : undefined);
    const ext = String(file).split('.').pop()!.toLowerCase();
    const pic = ({ png: 'png', jpg: 'jpeg', jpeg: 'jpeg', bmp: 'bmp', gif: 'gif' } as Record<string, string>)[ext];
    const textual = ['ini', 'json', 'uproject', 'uplugin', 'txt', 'csv', 'xml', 'md', 'html', 'js', 'css', 'po', 'cfg'].includes(ext);
    const head = Buffer.from(bytes.subarray(0, 256)).toString('hex').replace(/(..)/g, '$1 ').trim();
    return { ok: true, result: { size: bytes.length, checked, dataUrl: pic ? `data:image/${pic};base64,${Buffer.from(bytes).toString('base64')}` : undefined,
      text: textual ? new TextDecoder().decode(bytes.subarray(0, 2_000_000)) : undefined, head: pic || textual ? undefined : head } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});

ipcMain.handle('unreal:textures', async (e, path: string, query: string, key?: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const win = BrowserWindow.fromWebContents(e.sender);
  const pick = await (win ? dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Folder for the pictures' }) : dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }));
  if (pick.canceled || !pick.filePaths[0]) return { ok: false, error: 'No folder chosen.' };
  try { return { ok: true, result: unrealTextures(path, pick.filePaths[0], String(query ?? ''), key ? String(key) : undefined) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

ipcMain.handle('unreal:extract', async (e, path: string, query: string, key?: string) => {
  if (typeof path !== 'string' || !isAbsolute(path) || !rawExistsSync(path)) return { ok: false, error: 'The file is not available.' };
  const win = BrowserWindow.fromWebContents(e.sender);
  const pick = await (win ? dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Folder for the files' }) : dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }));
  if (pick.canceled || !pick.filePaths[0]) return { ok: false, error: 'No folder chosen.' };
  try { return { ok: true, result: unrealExtract(path, pick.filePaths[0], String(query ?? ''), key ? String(key) : undefined) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── Unity games ─────────────────────────────────────────────────────────────

const pathOk = (p: unknown): p is string => typeof p === 'string' && isAbsolute(p) && rawExistsSync(p);
ipcMain.handle('unity:inspect', async (_e, path: string) => {
  if (!pathOk(path)) return { ok: false, error: 'The folder is not available.' };
  try { return { ok: true, result: await unityReport(path) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('unity:classes', (_e, path: string, query: string, all: boolean) => {
  if (!pathOk(path)) return { ok: false, error: 'The folder is not available.' };
  try { return { ok: true, result: unityClasses(path, String(query ?? ''), !all, 300) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('unity:source', async (_e, path: string, assembly: string, type: string) => {
  if (!pathOk(path)) return { ok: false, error: 'The folder is not available.' };
  try { return { ok: true, result: await unityClassSource(path, String(assembly), String(type)) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
const MIME: Record<string, string> = { png: 'image/png', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg' };
/** One asset for viewing: pictures and sounds as data URLs, text as text, models as a summary. */
ipcMain.handle('unity:asset', (_e, path: string, file: string, id: string, unit?: string) => {
  if (!pathOk(path)) return { ok: false, error: 'The folder is not available.' };
  try {
    const a = unityAssetFile(path, String(file), String(id), unit ? String(unit) : undefined);
    const dataUrl = MIME[a.ext] && a.bytes.length < 40 * 1024 * 1024 ? `data:${MIME[a.ext]};base64,${Buffer.from(a.bytes).toString('base64')}` : undefined;
    const text = a.ext === 'txt' || a.ext === 'obj' ? new TextDecoder().decode(a.bytes.subarray(0, 8000)) : undefined;
    return { ok: true, result: { kind: a.kind, name: a.name, ext: a.ext, size: a.bytes.length, detail: a.detail, note: a.note, dataUrl, text } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
/** Saves one asset where the person picks. */
ipcMain.handle('unity:saveAsset', async (e, path: string, file: string, id: string, unit?: string) => {
  if (!pathOk(path)) return { ok: false, error: 'The folder is not available.' };
  try {
    const a = unityAssetFile(path, String(file), String(id), unit ? String(unit) : undefined);
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { defaultPath: `${a.name.replace(/[\\/:*?"<>|]/g, '_')}.${a.ext}`, title: `Save ${a.kind}` };
    const pick = await (win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts));
    if (pick.canceled || !pick.filePath) return { ok: false, error: 'Not saved.' };
    writeFileSync(pick.filePath, a.bytes);
    return { ok: true, result: { file: pick.filePath, size: a.bytes.length } };
  } catch (err) { return { ok: false, error: errText(err) }; }
});
/** Takes pictures, sounds, models and text out into a folder the person picks. */
ipcMain.handle('unity:export', async (e, path: string, query: string, kind: string) => {
  if (!pathOk(path)) return { ok: false, error: 'The folder is not available.' };
  const win = BrowserWindow.fromWebContents(e.sender);
  const opts = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[], title: 'Folder for the pictures, sounds, models and text' };
  const pick = await (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts));
  if (pick.canceled || !pick.filePaths[0]) return { ok: false, error: 'No folder chosen.' };
  try { return { ok: true, result: await unityExport(path, pick.filePaths[0], { query: String(query ?? ''), kind: String(kind ?? '') }) }; } catch (err) { return { ok: false, error: errText(err) }; }
});
ipcMain.handle('unity:objects', async (_e, path: string, query: string, kind: string) => {
  if (!pathOk(path)) return { ok: false, error: 'The folder is not available.' };
  try { return { ok: true, result: await unityObjects(path, String(query ?? ''), String(kind ?? ''), 1000) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── Compare two versions ────────────────────────────────────────────────────

ipcMain.handle('compare:run', async (_e, oldPath: string, newPath: string) => {
  for (const p of [oldPath, newPath]) if (typeof p !== 'string' || !isAbsolute(p) || !rawExistsSync(p)) return { ok: false, error: 'Both versions must be files or folders on disk.' };
  try { return { ok: true, result: await compareVersions(oldPath, newPath) }; } catch (err) { return { ok: false, error: errText(err) }; }
});

// Two builds of a native program, function by function (own rizin sessions, closed afterwards).
ipcMain.handle('compare:functions', async (_e, oldPath: string, newPath: string) => {
  for (const p of [oldPath, newPath]) if (typeof p !== 'string' || !isAbsolute(p) || !rawExistsSync(p) || !statSync(p).isFile()) return { ok: false, error: 'Both builds must be files on disk.' };
  const rizin = findTool('rizin');
  let ss: CodeSession[];
  try { ss = [openCodeSession(oldPath, rizin), openCodeSession(newPath, rizin)]; } catch (err) { return { ok: false, error: errText(err) }; }
  try {
    await Promise.all(ss.map((x) => x.analyse(() => {})));
    const [pa, pb] = await Promise.all(ss.map((x) => x.functionPrints()));
    const r = compareFunctionSets(pa.prints, pb.prints);
    if (pa.cut || pb.cut) r.notes.push(`Only the first 60000 functions of each build were compared.`);
    return { ok: true, result: { ...r, pairs: r.pairs.slice(0, 2000) } };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { for (const x of ss) x.close(); }
});

// Two versions of a JavaScript app (script, folder, ZIP or app.asar): files moved/renamed, functions, addresses, routes…
ipcMain.handle('compare:apps', async (_e, oldPath: string, newPath: string) => {
  for (const p of [oldPath, newPath]) if (typeof p !== 'string' || !isAbsolute(p) || !rawExistsSync(p)) return { ok: false, error: 'Both versions must be on disk.' };
  try {
    const [a, b] = await Promise.all([collectJs(oldPath), collectJs(newPath)]);
    if (!a.scripts.length || !b.scripts.length) return { ok: false, error: 'No JavaScript found in one of them.' };
    const r = compareGraphs(buildGraph(a.scripts), buildGraph(b.scripts)), unread = [...(a.unread ?? []), ...(b.unread ?? [])];
    return { ok: true, result: unread.length ? { ...r, summary: `Not everything was compared: ${named(unread, 3).join(' ')} ${r.summary}` } : r };
  } catch (err) { return { ok: false, error: errText(err) }; }
});

// ── Android device over ADB ─────────────────────────────────────────────────

const serialOk = (s: unknown): s is string => typeof s === 'string' && /^[\w.:-]+$/.test(s);
const pkgOk = (p: unknown): p is string => typeof p === 'string' && /^[A-Za-z][\w]*(\.[\w]+)+$/.test(p);
const deviceCall = async <T>(fn: () => Promise<T>) => { try { return { ok: true, result: await fn() }; } catch (err) { return { ok: false, error: errText(err) }; } };
let deviceRunBusy = false;
ipcMain.handle('device:list', () => deviceCall(async () => ({ adb: Adb.adbPath(), devices: Adb.adbPath() ? await Adb.listDevices() : [] })));
ipcMain.handle('device:info', (_e, serial: string) => serialOk(serial) ? deviceCall(() => Adb.getDeviceInfo(serial)) : { ok: false, error: 'Unknown device.' });
ipcMain.handle('device:apps', (_e, serial: string, system: boolean) => serialOk(serial) ? deviceCall(() => Adb.listApps(serial, system === true)) : { ok: false, error: 'Unknown device.' });
ipcMain.handle('device:app', (_e, serial: string, pkg: string) => serialOk(serial) && pkgOk(pkg) ? deviceCall(() => Adb.appRecord(serial, pkg)) : { ok: false, error: 'Unknown device or app.' });
ipcMain.handle('device:pull', (_e, serial: string, pkg: string) => serialOk(serial) && pkgOk(pkg) ? deviceCall(() => Adb.pullApp(serial, pkg)) : { ok: false, error: 'Unknown device or app.' });
ipcMain.handle('device:screenshot', (_e, serial: string) => serialOk(serial) ? deviceCall(async () => `data:image/png;base64,${(await Adb.screenshot(serial)).toString('base64')}`) : { ok: false, error: 'Unknown device.' });
const fridaReady = () => setFridaDir(app.isPackaged ? join(process.resourcesPath, 'frida') : join(app.getAppPath(), 'electron', 'frida'));
ipcMain.handle('device:fridaTools', () => deviceCall(async () => fridaTools()));
ipcMain.handle('device:hasGadget', (_e, serial: string, pkg: string) => serialOk(serial) && pkgOk(pkg) ? deviceCall(() => Adb.hasGadget(serial, pkg)) : { ok: false, error: 'Unknown device or app.' });
ipcMain.handle('device:makeTraceable', async (e, req: { serial: string; pkg?: string; files?: string[] }) => {
  if (!req || !serialOk(req.serial)) return { ok: false, error: 'Unknown device.' };
  if (deviceRunBusy) return { ok: false, error: 'A device task is already running.' };
  deviceRunBusy = true;
  const sender = e.sender;
  const say = (stage: string) => { if (!sender.isDestroyed()) sender.send('device:progress', { stage }); };
  try {
    return await deviceCall(async () => {
      fridaReady();
      const abis = (await Adb.getDeviceInfo(req.serial)).abis;
      let originals: string[];
      if (req.pkg) {
        if (!pkgOk(req.pkg)) throw new Error('Unknown app.');
        say('Copying the app from the phone…');
        const p = await Adb.pullApp(req.serial, req.pkg);
        originals = [p.base, ...p.files.filter((f) => f !== p.base)];
      } else {
        if (!Array.isArray(req.files) || !req.files.length || !req.files.every((f) => typeof f === 'string' && isAbsolute(f) && f.endsWith('.apk') && existsSync(f))) throw new Error('Choose APK files on disk.');
        originals = req.files;
      }
      return { ...(await makeTraceableCopy(originals, abis, say)), originals };
    });
  } finally { deviceRunBusy = false; }
});
ipcMain.handle('device:installReplacing', async (_e, req: { serial: string; pkg: string; files: string[]; replace?: boolean; confirmed?: boolean }) => {
  if (!req || req.confirmed !== true) return { ok: false, error: 'Installing needs explicit confirmation.' };
  if (!serialOk(req.serial) || !pkgOk(req.pkg) || !Array.isArray(req.files) || !req.files.length || !req.files.every((f) => typeof f === 'string' && isAbsolute(f) && f.endsWith('.apk') && existsSync(f))) return { ok: false, error: 'Choose APK files on disk.' };
  return deviceCall(async () => ({ ...(await Adb.installReplacing(req.serial, req.pkg, req.files, req.replace === true)), traceable: readMode() !== 'clean' && await Adb.hasGadget(req.serial, req.pkg) }));
});
ipcMain.handle('device:observe', async (e, req: { serial: string; pkg: string; seconds?: number; explore?: number; trace?: boolean; confirmed?: boolean }) => {
  if (!req || req.confirmed !== true) return { ok: false, error: 'Starting an app on the phone needs explicit confirmation.' };
  if (!serialOk(req.serial) || !pkgOk(req.pkg)) return { ok: false, error: 'Unknown device or app.' };
  if (deviceRunBusy) return { ok: false, error: 'A device run is already in progress.' };
  deviceRunBusy = true;
  const sender = e.sender;
  try { return await deviceCall(() => Adb.observeApp({ serial: req.serial, pkg: req.pkg, seconds: Number(req.seconds) || 30, explore: Number(req.explore) || 0, trace: req.trace === true ? (fridaReady(), fridaScriptPaths()) : undefined }, (stage) => { if (!sender.isDestroyed()) sender.send('device:progress', { stage }); })); }
  finally { deviceRunBusy = false; }
});
ipcMain.handle('device:install', async (_e, serial: string, files: string[], confirmed: boolean) => {
  if (confirmed !== true) return { ok: false, error: 'Installing needs explicit confirmation.' };
  if (!serialOk(serial) || !Array.isArray(files) || !files.length || !files.every((f) => typeof f === 'string' && isAbsolute(f) && f.endsWith('.apk') && existsSync(f))) return { ok: false, error: 'Choose APK files on disk.' };
  return deviceCall(() => Adb.installApks(serial, files));
});
ipcMain.handle('device:uninstall', async (_e, serial: string, pkg: string, confirmed: boolean) => {
  if (confirmed !== true) return { ok: false, error: 'Removing an app needs explicit confirmation.' };
  return serialOk(serial) && pkgOk(pkg) ? deviceCall(() => Adb.uninstallApp(serial, pkg)) : { ok: false, error: 'Unknown device or app.' };
});
ipcMain.handle('device:pickApks', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose the APK file(s) to install', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Android app', extensions: ['apk'] }] });
  return r.canceled ? [] : r.filePaths;
});

// ── Run a Linux program in a sandbox (only on explicit request) ─────────────

let sandboxRunning = false;
ipcMain.handle('sandbox:tools', () => sandboxTools());
ipcMain.handle('sandbox:run', async (_e, req: { program: string; args?: string[]; seconds?: number; allowNetwork?: boolean; confirmed?: boolean }) => {
  if (!req || req.confirmed !== true) return { ok: false, error: 'Running a program needs explicit confirmation.' };
  if (typeof req.program !== 'string' || !isAbsolute(req.program) || !rawExistsSync(req.program)) return { ok: false, error: 'The program file is not available.' };
  if (sandboxRunning) return { ok: false, error: 'A sandboxed run is already in progress.' };
  sandboxRunning = true;
  try {
    return { ok: true, result: await runSandboxed({ program: req.program, args: Array.isArray(req.args) ? req.args.map(String) : [], seconds: Number(req.seconds) || 15, allowNetwork: req.allowNetwork === true }) };
  } catch (err) { return { ok: false, error: errText(err) }; } finally { sandboxRunning = false; }
});

// Deep Lens tab: Deep Lens's own page, served only on this computer (127.0.0.1) with a one-time key,
// started the first time the tab opens and closed when File Lens quits.
let deepLens: Promise<{ link: string; close: () => void }> | null = null;
ipcMain.handle('deeplens:open', async () => {
  try {
    deepLens ??= startDeepLens({ open: false });
    return { ok: true, result: (await deepLens).link };
  } catch (e) {
    deepLens = null;
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
});
app.on('before-quit', () => { void deepLens?.then((d) => d.close()); });

// Games tab (Game Enhancement): the game list, picture levels, play and close. While a game runs File Lens is
// minimised; when the game closes (PS button, or the emulator's own quit) it comes back and is told.
const gameIpc = <T>(fn: () => T) => { try { return { ok: true, result: fn() }; } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; } };
ipcMain.handle('games:list', () => gameIpc(() => {
  const r = gamesReport();
  return { ...r, games: r.games.map((g) => ({ ...g, picture: g.picture ? `data:image/png;base64,${rawReadFileSync(g.picture).toString('base64')}` : null })), playing: gamePlaying() };
}));
ipcMain.handle('games:level', (_e, system: string, level: number) => gameIpc(() => gamesSetLevel(system, level)));
ipcMain.handle('games:play', (e, id: string, mode: 'enhanced' | 'original') => gameIpc(() => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const status = startGame(id, { mode, onEnd: (s) => { if (win && !win.isDestroyed()) { win.restore(); win.show(); win.focus(); win.webContents.send('games:ended', s); } } });
  win?.minimize();
  return status;
}));
ipcMain.handle('games:stop', () => gameIpc(() => stopGame()));
app.on('before-quit', () => { stopGame(); });
