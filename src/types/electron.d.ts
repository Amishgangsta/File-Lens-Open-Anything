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
interface ElectronApkFile {
  name: string;
  size: number;
  buffer: ArrayBuffer;
  path: string;
}

interface AppSettings {
  /** deep (default): reads inside targets; clean: only what can be seen from outside. */
  readMode?: 'deep' | 'clean';
  jadxPath: string | null;
  bundledJadxPath: string | null;
  javaVersion: string | null;
}

interface JadxVersionResult {
  ok: boolean;
  version?: string;
  error?: string;
}

interface JadxDetectResult {
  ok: boolean;
  path: string | null;
  version: string | null;
}

interface JadxDecompileResult {
  status: 'ok' | 'not-configured' | 'error';
  outputDir?: string;
  error?: string;
}

interface JadxSourceResult {
  ok: boolean;
  source: string | null;
}

type BuilderEvent =
  | { type: 'started'; projectDir: string; pid?: number }
  | { type: 'activity'; text: string }
  | { type: 'tool'; name: string; detail: string }
  | { type: 'plan'; steps: Array<{ text: string; state: 'todo' | 'doing' | 'done' }> }
  | { type: 'result'; ok: boolean; text: string; costUsd?: number; turns?: number; durationMs?: number; inputTokens?: number; outputTokens?: number }
  | { type: 'exit'; code: number | null; signal: string | null }
  | { type: 'error'; message: string };

type AiHarnessId = 'claude' | 'codex' | 'grok' | 'gemini' | 'opencode' | 'extra';
interface AiStatus {
  inspect: { harness: AiHarnessId; model?: string };
  build: { harness: AiHarnessId; model?: string };
  extra: { name: string; address: string; model: string | null; keySaved: boolean };
  ais: Array<{ id: AiHarnessId; name: string; plan: string; installed: boolean; version: string | null; signedIn: boolean | null; models: string[]; modelHint: string; note?: string }>;
}
interface AiJointEntry { id: string; target: string; question: string; at: string; seconds: number; folder: string; ais: [string, string]; first: [string, string]; reviews: [string, string]; report: string; approved: boolean; objections: string; approvalReply?: string; ok: boolean }
type AiJointStep = { step: 'first' | 'review' | 'report' | 'approval'; ai: string } | { tool: number; name: string };
interface AiAskEntry { id: string; target: string; question: string; answer: string; ai: string; model: string | null; at: string; seconds: number; ok: boolean; inputTokens?: number; outputTokens?: number }
type AiEvent =
  | { type: 'activity'; text: string }
  | { type: 'tool'; name: string; detail: string }
  | { type: 'plan'; steps: Array<{ text: string; state: 'todo' | 'doing' | 'done' }> }
  | { type: 'result'; ok: boolean; text: string; costUsd?: number; inputTokens?: number; outputTokens?: number };

interface BuilderStartRequest {
  /** How closely to match the original's look (default close). */
  fidelity?: 'close' | 'own';
  /** Improve the build already in projectDir so it matches the original more closely. */
  refine?: boolean;
  /** "Permission Given": the person owns the original or has the owner's permission to copy it exactly. */
  permission?: boolean;
  /** Pictures and 3D models with the person's saved provider keys. */
  assets?: { avoidNames: string[] };
  /** This build only: which AI builds it (default: the one chosen in the AI settings). */
  ai?: { harness: AiHarnessId; model?: string };
  projectDir: string;
  appName: string;
  stack: 'web' | 'apple' | 'rust' | 'godot' | 'unity' | 'unreal';
  briefMarkdown: string;
  notes?: string;
  sourceKind?: string;
  references?: Array<{ from: string; name: string }>;
}

type PathInspection =
  | { kind: 'file'; path: string; name: string; size: number; sha256: string; stamp?: string; head: Uint8Array; tail?: Uint8Array; zipEntries?: string[] }
  /** Clean room: what it is, and nothing from inside. */
  | { kind: 'file'; path: string; name: string; size: number; sha256: string; stamp?: string; outside: import('../core/triage').Triage }
  | { kind: 'folder'; path: string; name: string; sha256: string; entries: string[]; truncated: boolean; clean?: boolean };

interface UrlInspection {
  requestedUrl: string; finalUrl: string; status: number; headers: Record<string, string>;
  html?: string; clean?: boolean; redirects: string[]; elapsedMs: number; sha256: string; bytes: number;
}

type ToolInfo = { name: string; cli: string; title: string; description: string; group: string; inputSchema: { properties?: Record<string, { type?: string; description?: string; enum?: string[]; items?: { type?: string } }>; required?: string[] } };
/** `later`: begun in Deep and done while Clean room is on, so what it found waits (electron/readMode.ts). */
type IpcResult<T> = { ok: true; result: T } | { ok: false; error: string; later?: boolean };
type GdbView = { session: string; engine?: 'rizin'; status: import('../../agent/gdbSession').GdbStatus; backtrace: import('../../agent/gdbSession').GdbFrame[]; disassembly: { address: string; fileAddress?: string; function?: string; text: string }[]; registers: { name: string; value: string }[]; stack: { begin?: string; contents: string }[] };

interface ElectronApi {
  isElectron: true;
  openApkFile: () => Promise<ElectronApkFile | null>;
  openExternal: (url: string) => Promise<void>;
  plainsightStatus: () => Promise<{ ok: boolean; result?: { installed: boolean }; error?: string }>;
  plainsightOpen: (file: string) => Promise<{ ok: boolean; result?: { opened: string; with: string }; error?: string }>;
  explainStatus: () => Promise<{ ok: boolean; result?: { installed: boolean; version: string | null; enough: boolean }; error?: string }>;
  explainOpen: (file: string) => Promise<{ ok: boolean; result?: { answers: string; with: string }; error?: string }>;
  getSettings: () => Promise<AppSettings>;
  /** Deep or Clean room; `damaged`: Clean room only because the settings can't be read. */
  readMode: () => Promise<{ mode: 'deep' | 'clean'; damaged: boolean }>;
  /** The settings file was written, by whoever. */
  onSettingsChanged: (listener: () => void) => () => void;
  setSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  jadxBrowsePath: () => Promise<string | null>;
  jadxVersion: (jadxPath: string) => Promise<JadxVersionResult>;
  jadxDetect: () => Promise<JadxDetectResult>;
  jadxDecompile: (apkPath: string) => Promise<JadxDecompileResult>;
  jadxReadSource: (outputDir: string, className: string) => Promise<JadxSourceResult>;
  targetPickFile: () => Promise<string | null>;
  targetPickFolder: () => Promise<string | null>;
  toolsList: () => Promise<IpcResult<{ groups: { id: string; title: string; about: string }[]; tools: ToolInfo[] }>>;
  toolsRun: (runId: string, name: string, args: Record<string, unknown>) => Promise<IpcResult<{ text: string; plain: string; images: { path: string; dataUrl: string }[]; /** Made in Clean room. */ clean: boolean }>>;
  onToolsProgress: (cb: (runId: string, text: string) => void) => () => void;
  targetInspectPath: (path: string) => Promise<IpcResult<PathInspection>>;
  targetInspectUrl: (url: string) => Promise<IpcResult<UrlInspection>>;
  /** Both reads, with the stamp from targetInspectPath: null once the path no longer holds the file that was opened. */
  targetReadFile: (path: string, stamp?: string) => Promise<ElectronApkFile | null>;
  targetReadRange: (path: string, start: number, length: number, stamp?: string) => Promise<{ size: number; stamp: string; bytes: Uint8Array } | null>;
  pathForFile: (file: File) => string | null;
  websiteCapture: (url: string, maxPages: number, maxDepth: number, urls?: string[], engine?: 'chrome' | 'firefox', signedIn?: boolean, skipScanned?: boolean) => Promise<IpcResult<import('../core/website').WebsiteCapture>>;
  websiteHeld: () => Promise<IpcResult<import('../core/website').WebsiteCapture>>;
  surveyRun: (url: string, level: number) => Promise<IpcResult<import('../core/survey').Survey>>;
  surveyList: () => Promise<IpcResult<Array<{ folder: string; startUrl: string; level: 1 | 2 | 3 | 4; at: string; totalPages: number }>>>;
  surveyLoad: (folder: string) => Promise<IpcResult<import('../core/survey').Survey>>;
  onSurveyProgress: (cb: (p: { stage: string; done: number; total: number }) => void) => () => void;
  websiteHistory: (url: string) => Promise<IpcResult<{ scans: number; done: number; next: number }>>;
  firefoxStatus: () => Promise<IpcResult<{ installed: boolean; open: boolean; mine: boolean; profile: string }>>;
  firefoxMine: () => Promise<IpcResult<{ open: boolean }>>;
  firefoxOpen: () => Promise<IpcResult<{ open: boolean }>>;
  firefoxSetup: () => Promise<IpcResult<{ started: boolean }>>;
  firefoxAddress: () => Promise<IpcResult<{ firefox: string; direct?: string }>>;
  firefoxClose: () => Promise<IpcResult<{ open: boolean }>>;
  websiteCaptures: () => Promise<IpcResult<Array<{ name: string; startUrl: string; startedAt: string; pages: number; folder: string }>>>;
  appReportPick: () => Promise<string[]>;
  appReportBuild: (captureFolder: string | null, files: string[], language?: import('../locales/language').Language) => Promise<IpcResult<{ report: import('../core/appReport').AppReport; folder: string; markdown: string; previews: Record<string, string>; /** Made in Clean room. */ clean: boolean }>>;
  appReportShow: (folder: string) => Promise<void>;
  websiteCompare: (a: string, b: string, tolerance?: number) => Promise<IpcResult<import('../core/captureCompare').CaptureCompare & { folder: string; notes: string[]; screenshots: Array<{ page: string; view: string; kind: string; report: import('../core/pictureCompare').PictureCompare; diffFile: string }>; pictures: Array<{ page: string; view: string; kind: string; dataUrl: string }> }>>;
  ledgerForCapture: (folder: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/ledger').ledgerShow> | null>>;
  ledgerBuild: (folder: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/ledger').ledgerShow>>>;
  ledgerCheck: (name: string, rebuildFolder: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/ledger').ledgerShow>>>;
  ledgerClaim: (name: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/ledger').ledgerClaim>>>;
  bundleExport: (folder: string) => Promise<IpcResult<Awaited<ReturnType<typeof import('../../agent/envBundle').exportBundle>>>>;
  jsRuntimes: (endpoint: string) => Promise<IpcResult<Awaited<ReturnType<typeof import('../../agent/jsRuntime').listRuntimeTargets>>>>;
  jsWatch: (endpoint: string, target: string, seconds: number, coverage: boolean, appPath?: string) => Promise<IpcResult<{ watch: import('../core/jsRuntime').RuntimeWatch; summary: string[]; match?: ReturnType<typeof import('../core/jsRuntime').matchRuntimeCode>; endpoints?: ReturnType<typeof import('../core/jsRuntime').compareEndpoints> }>>;
  standinStart: (folder: string) => Promise<IpcResult<Awaited<ReturnType<typeof import('../../agent/standin').startStandin>>>>;
  standinOpen: (id: string) => Promise<IpcResult<boolean>>;
  standinShow: (id: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/standin').showStandins>[number] & { blocked: string[] }>>;
  standinStop: (id: string) => Promise<IpcResult<Array<{ id: string; url: string; answered: number; unanswered: number }>>>;
  onWebsiteProgress: (listener: (p: { stage: string; page?: string; done: number; total: number }) => void) => () => void;
  onWebsiteFrame: (listener: (f: { page: string; view: 'desktop' | 'tablet' | 'phone'; data: string }) => void) => () => void;
  codeTools: () => Promise<{ rizin: string | null; ghidra: string | null; builtin?: boolean }>;
  /** Starts (once) the Deep Lens page on 127.0.0.1 and returns its link with the one-time key. */
  deepLensOpen: () => Promise<IpcResult<string>>;
  /** Games tab (Game Enhancement). Pictures come as data: links. */
  gamesList: () => Promise<IpcResult<import('../../electron/games/catalog').GamesReport & { playing: import('../../electron/games/session').PlayStatus | null }>>;
  gamesLevel: (system: string, level: number) => Promise<IpcResult<Record<string, number>>>;
  gamesPlay: (id: string, mode: 'enhanced' | 'original') => Promise<IpcResult<import('../../electron/games/session').PlayStatus>>;
  gamesStop: () => Promise<IpcResult<boolean>>;
  onGameEnded: (listener: (s: import('../../electron/games/session').PlayStatus) => void) => () => void;
  codeOpen: (path: string, sha256: string, engine?: 'builtin' | 'rizin') => Promise<IpcResult<{ overview: import('../core/code').CodeOverview; decompiled: import('../core/code').DecompileCache | null }>>;
  codeFunction: (addr: number) => Promise<IpcResult<import('../core/code').FunctionDetail>>;
  codeXrefs: (addr: number) => Promise<IpcResult<import('../core/code').CodeRef[]>>;
  evidenceKeep: (list: import('../core/evidence').Evidence[]) => Promise<IpcResult<number>>;
  notebookLoad: (key: string) => Promise<IpcResult<import('../core/notebook').Notebook | null> & { damaged?: boolean }>;
  /** Adds what changed from `base` to `mine`; returns the notebook on disk then, with what others wrote meanwhile. */
  notebookSave: (base: import('../core/notebook').Notebook, mine: import('../core/notebook').Notebook) => Promise<IpcResult<import('../core/notebook').Notebook> & { damaged?: boolean }>;
  /** Puts a damaged notebook aside under another name; returns where it is (null: there was no damaged one). */
  notebookSetAside: (key: string) => Promise<IpcResult<string | null>>;
  /** Earlier notebooks of the same website address (the page has changed since), newest first. */
  notebookEarlier: (key: string, url: string) => Promise<IpcResult<import('../../electron/notebookStore').NotebookListed[]>>;
  /** Goes on with one of them in a notebook that is still empty; the earlier one is kept. */
  notebookGoOn: (key: string, earlier: string, target: NonNullable<import('../core/notebook').Notebook['target']>) => Promise<IpcResult<import('../core/notebook').Notebook>>;
  /** Somebody (this window, another one, the command line, an AI tool) wrote this notebook; an empty key: one of them. */
  onNotebookWritten: (cb: (key: string) => void) => () => void;
  codePlace: (where: string) => Promise<IpcResult<{ addr: number; section?: string; perm?: string; fileOffset: number | null; inFunction: number | null }>>;
  codeBytes: (addr: number, length: number) => Promise<IpcResult<number[]>>;
  codeNotes: () => Promise<IpcResult<import('../../electron/codeNotes').CodeNotes & { problem?: string }>>;
  codeName: (addr: number, name: string) => Promise<IpcResult<{ notes: import('../../electron/codeNotes').CodeNotes; functions: import('../core/code').CodeFunction[] }>>;
  codeComment: (addr: number, text: string, inline: boolean) => Promise<IpcResult<import('../../electron/codeNotes').CodeNotes>>;
  codeBookmark: (addr: number, label: string | null) => Promise<IpcResult<import('../../electron/codeNotes').CodeNotes>>;
  codeFeature: (query: string) => Promise<IpcResult<import('../../electron/featureFind').FeatureReport>>;
  codeCallPath: (from: string, to: string) => Promise<IpcResult<import('../../electron/featureFind').CallPathReport>>;
  codeDecompile: (addrs: number[] | null) => Promise<IpcResult<import('../core/code').DecompileCache>>;
  codeBuiltinC: (addr: number) => Promise<IpcResult<{ addr: number; name: string; code: string; params: number; blocks: number; gotos: number; notes: string[] }>>;
  codeStopGhidra: () => Promise<{ ok: boolean }>;
  codeClose: () => Promise<{ ok: boolean }>;
  onCodeProgress: (listener: (p: { tool: string; stage: string }) => void) => () => void;
  rebuildCheck: (projectDir: string) => Promise<IpcResult<import('../../electron/rebuildCheck').CheckResult>>;
  onRebuildProgress: (listener: (p: { stage: string }) => void) => () => void;
  rebuildMatchRounds: (projectDir: string, limits: Partial<import('../../electron/matchRounds').MatchLimits>) => Promise<{ ok: true; result: import('../../electron/matchRounds').MatchRoundsResult; check: import('../../electron/rebuildCheck').CheckResult | null } | { ok: false; error: string }>;
  rebuildMatchStop: () => Promise<{ ok: boolean }>;
  onRebuildRounds: (listener: (p: { text: string; rounds: import('../../electron/matchRounds').RoundRecord[] }) => void) => () => void;
  electronAppInspect: (path: string) => Promise<IpcResult<import('../../electron/electronInspect').ElectronAppReport>>;
  dotnetTools: () => Promise<{ ilspy: string | null }>;
  dotnetDecompile: (path: string, sha256: string, typeName: string) => Promise<IpcResult<{ type: string; code: string; cached: boolean }>>;
  godotInspect: (path: string) => Promise<IpcResult<import('../../agent/godot').GodotReport>>;
  godotScript: (path: string, script: string) => Promise<IpcResult<{ script: string; code: string; note: string }>>;
  godotPicture: (path: string, texture: string) => Promise<IpcResult<{ texture: string; width: number; height: number; how: string; dataUrl?: string }>>;
  unityInspect: (path: string) => Promise<IpcResult<import('../../agent/unity').UnityReport>>;
  unityClasses: (path: string, query: string, all: boolean) => Promise<IpcResult<ReturnType<typeof import('../../agent/unity').unityClasses>>>;
  unitySource: (path: string, assembly: string, type: string) => Promise<IpcResult<{ assembly: string; type: string; code: string }>>;
  unityAsset: (path: string, file: string, id: string, unit?: string) => Promise<IpcResult<{ kind: string; name: string; ext: string; size: number; detail: string; note?: string; dataUrl?: string; text?: string }>>;
  unitySaveAsset: (path: string, file: string, id: string, unit?: string) => Promise<IpcResult<{ file: string; size: number }>>;
  unityExport: (path: string, query: string, kind: string) => Promise<IpcResult<Awaited<ReturnType<typeof import('../../agent/unity').unityExport>>>>;
  unityObjects: (path: string, query: string, kind: string) => Promise<IpcResult<Awaited<ReturnType<typeof import('../../agent/unity').unityObjects>>>>;
  unrealInspect: (path: string, key?: string) => Promise<IpcResult<import('../../agent/unreal').UnrealReport>>;
  unrealFile: (path: string, file: string, key?: string) => Promise<IpcResult<{ size: number; checked?: boolean; dataUrl?: string; text?: string; head?: string; texture?: string }>>;
  unrealTextures: (path: string, query: string, key?: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/unreal').unrealTextures>>>;
  unrealExtract: (path: string, query: string, key?: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/unreal').unrealExtract>>>;
  godotSave: (path: string, what: 'scripts' | 'files') => Promise<IpcResult<{ folder: string; written: number; failed: string[] }>>;
  gdbBegin: (path: string, o: { args?: string[]; start?: 'main' | 'first' | 'run'; breakpoints?: string[]; engine?: 'gdb' | 'rizin' }) => Promise<IpcResult<GdbView>>;
  gdbDo: (id: string, a: { action?: string; command?: string; where?: string }) => Promise<IpcResult<{ output: string; error?: string; view: GdbView }>>;
  gdbEnd: (id: string) => Promise<IpcResult<boolean>>;
  fridaPcBegin: (path: string, o: { args?: string[]; hooks?: string; watch?: boolean; script?: string }) => Promise<IpcResult<{ session: string; status: import('../../agent/fridaPc').FridaPcStatus }>>;
  fridaPcShow: (id: string) => Promise<IpcResult<import('../../agent/fridaPc').FridaPcStatus>>;
  fridaPcScript: (id: string, source: string) => Promise<IpcResult<{ scriptId: string; status: import('../../agent/fridaPc').FridaPcStatus }>>;
  fridaPcEnd: (id: string) => Promise<IpcResult<import('../../agent/fridaPc').FridaPcStatus>>;
  runRecord: (path: string, o: { args?: string[]; steps?: string; seconds?: number; cols?: number; rows?: number; allowNetwork?: boolean; name?: string }) => Promise<IpcResult<import('../../agent/recordedRun').RecordedRun>>;
  runList: (program?: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/recordedRun').listRuns>>>;
  runLoad: (id: string) => Promise<IpcResult<{ run: import('../../agent/recordedRun').RecordedRun; cast: [number, string, string][] }>>;
  runCompare: (a: string, b: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/recordedRun').compareRuns>>>;
  radioDecode: (path: string, o: { format?: import('../core/iq').IqFormat; rate?: number; centerHz?: number; decoders?: number[] | 'all'; flex?: string[]; analyze?: boolean }) => Promise<IpcResult<ReturnType<typeof import('../../agent/rtl433').rtl433Decode>>>;
  radioDecoders: (query: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/rtl433').rtl433Decoders>>>;
  tsharkInfo: () => Promise<IpcResult<ReturnType<typeof import('../../agent/tshark').tsharkInfo>>>;
  tsharkFields: (path: string, fields: string[], o: { filter?: string; decodeAs?: string[]; twoPass?: boolean; limit?: number }) => Promise<IpcResult<ReturnType<typeof import('../../agent/tshark').tsharkFields>>>;
  tsharkCatalog: (kind: 'protocols' | 'fields', query: string, protocol: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/tshark').tsharkCatalog>>>;
  uiApps: () => Promise<IpcResult<{ name: string; pid: number; windows: number }[]>>;
  uiTree: (pid: number) => Promise<IpcResult<{ tree: import('../../agent/desktopUi').UiTree; pictures: { title: string; width: number; height: number; data: string }[] }>>;
  uiWalk: (path: string, o: { args?: string[]; steps?: string; seconds?: number; allowNetwork?: boolean; name?: string }) => Promise<IpcResult<import('../../agent/desktopUi').Walkthrough>>;
  uiList: (program?: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/desktopUi').listWalkthroughs>>>;
  uiLoad: (id: string) => Promise<IpcResult<{ walkthrough: import('../../agent/desktopUi').Walkthrough; pictures: (import('../../agent/desktopUi').Walkthrough['pictures'][number] & { data: string })[] }>>;
  uiCompare: (a: string, b: string) => Promise<IpcResult<ReturnType<typeof import('../../agent/desktopUi').compareWalkthroughs>>>;
  coreRead: (path: string) => Promise<IpcResult<import('../core/coreDump').CoreDump>>;
  firmwareExtract: (path: string) => Promise<IpcResult<{ folder: string; parts: number; files: number; bytes: number; notes: string[] }>>;
  javaInspect: (path: string) => Promise<IpcResult<import('../core/java').JarReport & { kind: 'jar' | 'class' }>>;
  javaSource: (path: string, sha256: string, className: string) => Promise<IpcResult<{ className: string; code: string; cached: boolean }>>;
  compareRun: (oldPath: string, newPath: string) => Promise<IpcResult<import('../../agent/compare').Comparison>>;
  compareFunctions: (oldPath: string, newPath: string) => Promise<IpcResult<ReturnType<typeof import('../core/fnCompare').compareFunctionSets>>>;
  compareApps: (oldPath: string, newPath: string) => Promise<IpcResult<ReturnType<typeof import('../core/jsapp').compareGraphs>>>;
  sandboxTools: () => Promise<{ bwrap: boolean; strace: boolean }>;
  sandboxRun: (req: { program: string; args?: string[]; seconds?: number; allowNetwork?: boolean; confirmed: boolean }) => Promise<IpcResult<import('../../electron/sandboxRun').SandboxResult>>;
  deviceList: () => Promise<IpcResult<{ adb: string | null; devices: import('../core/androidDevice').AdbDevice[] }>>;
  deviceInfo: (serial: string) => Promise<IpcResult<import('../core/androidDevice').DeviceInfo & { serial: string; storage?: string }>>;
  deviceApps: (serial: string, system: boolean) => Promise<IpcResult<import('../core/androidDevice').InstalledApp[]>>;
  deviceApp: (serial: string, pkg: string) => Promise<IpcResult<import('../core/androidDevice').AppRecord>>;
  devicePull: (serial: string, pkg: string) => Promise<IpcResult<{ dir: string; files: string[]; base: string; record: import('../core/androidDevice').AppRecord }>>;
  deviceScreenshot: (serial: string) => Promise<IpcResult<string>>;
  deviceObserve: (req: { serial: string; pkg: string; seconds?: number; explore?: number; trace?: boolean; confirmed: boolean }) => Promise<IpcResult<import('../../electron/adb').DeviceRun>>;
  deviceInstall: (serial: string, files: string[], confirmed: boolean) => Promise<IpcResult<string>>;
  deviceUninstall: (serial: string, pkg: string, confirmed: boolean) => Promise<IpcResult<string>>;
  devicePickApks: () => Promise<string[]>;
  deviceFridaTools: () => Promise<IpcResult<import('../../electron/fridaGadget').FridaTools>>;
  deviceHasGadget: (serial: string, pkg: string) => Promise<IpcResult<boolean>>;
  deviceMakeTraceable: (req: { serial: string; pkg?: string; files?: string[] }) => Promise<IpcResult<import('../../electron/fridaGadget').TraceableCopy & { originals: string[] }>>;
  deviceInstallReplacing: (req: { serial: string; pkg: string; files: string[]; replace?: boolean; confirmed: boolean }) => Promise<IpcResult<{ removedFirst: boolean; output: string; traceable: boolean }>>;
  onDeviceProgress: (listener: (p: { stage: string }) => void) => () => void;
  builderCheck: () => Promise<{ ok: boolean; version?: string; error?: string; name?: string; model?: string; signedIn?: boolean | null }>;
  aiStatus: () => Promise<IpcResult<AiStatus>>;
  aiSet: (role: 'inspect' | 'build', harness: AiHarnessId, model: string | null) => Promise<IpcResult<AiStatus>>;
  aiExtra: (patch: { name?: string | null; address?: string | null; model?: string | null; key?: string | null }) => Promise<IpcResult<AiStatus>>;
  aiAsk: (target: string, question: string, harness?: AiHarnessId, model?: string, language?: import('../locales/language').Language) => Promise<IpcResult<AiAskEntry>>;
  aiAskHistory: () => Promise<AiAskEntry[]>;
  aiJoint: (target: string, question: string, picks: Array<{ harness: AiHarnessId; model?: string }>, language?: import('../locales/language').Language) => Promise<IpcResult<AiJointEntry>>;
  aiJointHistory: () => Promise<Array<Pick<AiJointEntry, 'id' | 'target' | 'question' | 'at' | 'ais' | 'approved' | 'folder'>>>;
  onAiJointStep: (listener: (event: AiJointStep) => void) => () => void;
  onAiEvent: (listener: (event: AiEvent) => void) => () => void;
  builderDefaultFolder: (appName: string) => Promise<string>;
  builderChooseFolder: () => Promise<string | null>;
  builderOpenFolder: (folder: string) => Promise<string>;
  assetKeys: () => Promise<{ fal: boolean; openai: boolean; meshy: boolean; openrouter: boolean; xai: boolean }>;
  assetSetKey: (provider: 'fal' | 'openai' | 'meshy' | 'openrouter' | 'xai', key: string | null) => Promise<IpcResult<{ fal: boolean; openai: boolean; meshy: boolean; openrouter: boolean; xai: boolean }>>;
  builderStart: (req: BuilderStartRequest) => Promise<{ ok: boolean; projectDir?: string; error?: string }>;
  builderStop: () => Promise<{ ok: boolean }>;
  builderPreviewStart: (projectDir: string) => Promise<import('../../electron/preview').PreviewState>;
  builderOpenCopy: (projectDir: string) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  builderPreviewStop: () => Promise<{ ok: boolean }>;
  xrayRead: (path: string) => Promise<{ ok: true; result: import('../../electron/xray').XrayResult } | { ok: false; error: string }>;
  xrayExtract: (path: string, which: 'all' | 'program' | string[], chooseFolder?: boolean) => Promise<{ ok: true; result: { dir: string; files: number; bytes: number; written: string[] } } | { ok: false; error: string }>;
  onXrayProgress: (listener: (p: import('../../electron/xray').ExtractProgress) => void) => () => void;
  xrayTools: () => Promise<{ ffmpeg: string | null }>;
  zstdDecompress: (data: Uint8Array) => Promise<Uint8Array | null>;
  /** Unpacks gzip/zstd/xz/lzma/bzip2/lz4 data (kernel and firmware readers). */
  unpack: (method: string, data: Uint8Array) => Promise<Uint8Array | null>;
  builderEngines: () => Promise<import('../../electron/engines').EngineFound[]>;
  engineInstall: (id: string) => Promise<IpcResult<{ opened?: string; version?: string; program?: string; cargo?: string }>>;
  onEngineProgress: (cb: (id: string, text: string) => void) => () => void;
  xrayRebuildProgram: (path: string) => Promise<{ ok: true; result: import('../../electron/ppcReassemble').PpcRebuildResult } | { ok: false; error: string }>;
  onXrayRebuildProgress: (listener: (s: string) => void) => () => void;
  xrayRebuildModules: (path: string) => Promise<{ ok: true; result: { dir: string; modules: number; identical: number; instructions: number; rawWords: number; notIdentical: string[] } } | { ok: false; error: string }>;
  romReassemble: (path: string) => Promise<{ ok: true; result: import('../../electron/reassembleRom').ReassembleResult } | { ok: false; error: string }>;
  xrayConvert: (path: string) => Promise<{ ok: true; result: import('../../electron/xrayConvert').ConvertResult } | { ok: false; error: string }>;
  onXrayConvertProgress: (listener: (p: import('../../electron/xrayConvert').ConvertProgress) => void) => () => void;
  builderOverlay: (previewUrl: string, state: import('../../electron/overlay').OverlayState, original?: string) => Promise<{ ok: boolean; error?: string }>;
  onBuilderEvent: (listener: (event: BuilderEvent) => void) => () => void;
}

interface Window {
  electron?: ElectronApi;
}
