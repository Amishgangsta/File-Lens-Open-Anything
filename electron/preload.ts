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
import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('electron', {
  isElectron: true as const,

  // File dialog
  openApkFile: () => ipcRenderer.invoke('dialog:openApk', document.documentElement.lang),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  readMode: () => ipcRenderer.invoke('settings:readMode'),
  onSettingsChanged: (listener: () => void) => { const h = () => listener(); ipcRenderer.on('settings:changed', h); return () => { ipcRenderer.removeListener('settings:changed', h); }; },
  setSettings: (patch: { jadxPath?: string | null; readMode?: 'deep' | 'clean' }) => ipcRenderer.invoke('settings:set', patch),

  // Shell
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  plainsightStatus: () => ipcRenderer.invoke('plainsight:status'),
  plainsightOpen: (file: string) => ipcRenderer.invoke('plainsight:open', file),
  explainStatus: () => ipcRenderer.invoke('explain:status'),
  explainOpen: (file: string) => ipcRenderer.invoke('explain:open', file),

  // JADX
  jadxBrowsePath: () => ipcRenderer.invoke('jadx:browsePath'),
  jadxVersion: (jadxPath: string) => ipcRenderer.invoke('jadx:version', jadxPath),
  jadxDetect: () => ipcRenderer.invoke('jadx:detect'),
  jadxDecompile: (apkPath: string) => ipcRenderer.invoke('jadx:decompile', apkPath),
  jadxReadSource: (outputDir: string, className: string) =>
    ipcRenderer.invoke('jadx:readSource', outputDir, className),

  // Targets
  targetPickFile: () => ipcRenderer.invoke('target:pickFile', document.documentElement.lang),
  targetPickFolder: () => ipcRenderer.invoke('target:pickFolder', document.documentElement.lang),
  toolsList: () => ipcRenderer.invoke('tools:list'),
  toolsRun: (runId: string, name: string, args: Record<string, unknown>) => ipcRenderer.invoke('tools:run', runId, name, args),
  onToolsProgress: (cb: (runId: string, text: string) => void) => { const f = (_e: unknown, id: string, text: string) => cb(id, text); ipcRenderer.on('tools:progress', f); return () => { ipcRenderer.removeListener('tools:progress', f); }; },
  targetInspectPath: (path: string) => ipcRenderer.invoke('target:inspectPath', path),
  targetInspectUrl: (url: string) => ipcRenderer.invoke('target:inspectUrl', url),
  targetReadFile: (path: string, stamp?: string) => ipcRenderer.invoke('target:readFile', path, stamp),
  targetReadRange: (path: string, start: number, length: number, stamp?: string) => ipcRenderer.invoke('target:readRange', path, start, length, stamp),
  xrayRead: (path: string) => ipcRenderer.invoke('xray:read', path),
  xrayExtract: (path: string, which: 'all' | 'program' | string[], chooseFolder?: boolean) => ipcRenderer.invoke('xray:extract', path, which, chooseFolder),
  xrayConvert: (path: string) => ipcRenderer.invoke('xray:convert', path),
  xrayTools: () => ipcRenderer.invoke('xray:tools'),
  zstdDecompress: (data: Uint8Array) => ipcRenderer.invoke('util:zstdDecompress', data),
  unpack: (method: string, data: Uint8Array) => ipcRenderer.invoke('util:unpack', method, data),
  builderEngines: () => ipcRenderer.invoke('builder:engines'),
  engineInstall: (id: string) => ipcRenderer.invoke('engines:install', id),
  onEngineProgress: (cb: (id: string, text: string) => void) => { const f = (_e: unknown, id: string, text: string) => cb(id, text); ipcRenderer.on('engines:progress', f); return () => { ipcRenderer.removeListener('engines:progress', f); }; },
  romReassemble: (path: string) => ipcRenderer.invoke('rom:reassemble', path),
  xrayRebuildProgram: (path: string) => ipcRenderer.invoke('xray:rebuildProgram', path),
  xrayRebuildModules: (path: string) => ipcRenderer.invoke('xray:rebuildModules', path),
  onXrayRebuildProgress: (listener: (s: string) => void) => {
    const handler = (_e: unknown, s: string) => listener(s);
    ipcRenderer.on('xray:rebuildProgress', handler);
    return () => { ipcRenderer.removeListener('xray:rebuildProgress', handler); };
  },
  onXrayConvertProgress: (listener: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => listener(p);
    ipcRenderer.on('xray:convertProgress', handler);
    return () => { ipcRenderer.removeListener('xray:convertProgress', handler); };
  },
  onXrayProgress: (listener: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => listener(p);
    ipcRenderer.on('xray:progress', handler);
    return () => { ipcRenderer.removeListener('xray:progress', handler); };
  },
  // Electron 32+ no longer puts the disk path on dropped File objects.
  pathForFile: (file: File) => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },

  // Website inspection
  websiteCapture: (url: string, maxPages: number, maxDepth: number, urls?: string[], engine?: 'chrome' | 'firefox', signedIn?: boolean, skipScanned?: boolean) => ipcRenderer.invoke('website:capture', url, maxPages, maxDepth, urls, engine, signedIn, skipScanned),
  websiteHeld: () => ipcRenderer.invoke('website:held'),
  websiteHistory: (url: string) => ipcRenderer.invoke('website:history', url),
  firefoxStatus: () => ipcRenderer.invoke('firefox:status'),
  firefoxOpen: () => ipcRenderer.invoke('firefox:open'),
  firefoxMine: () => ipcRenderer.invoke('firefox:mine'),
  firefoxSetup: () => ipcRenderer.invoke('firefox:setup'),
  firefoxAddress: () => ipcRenderer.invoke('firefox:address'),
  firefoxClose: () => ipcRenderer.invoke('firefox:close'),
  surveyRun: (url: string, level: number) => ipcRenderer.invoke('survey:run', url, level),
  surveyList: () => ipcRenderer.invoke('survey:list'),
  surveyLoad: (folder: string) => ipcRenderer.invoke('survey:load', folder),
  onSurveyProgress: (cb: (p: { stage: string; done: number; total: number }) => void) => { const h = (_e: unknown, p: { stage: string; done: number; total: number }) => cb(p); ipcRenderer.on('survey:progress', h); return () => { ipcRenderer.removeListener('survey:progress', h); }; },
  websiteCaptures: () => ipcRenderer.invoke('website:captures'),
  appReportPick: () => ipcRenderer.invoke('appreport:pick', document.documentElement.lang),
  appReportBuild: (captureFolder: string | null, files: string[], language?: import('../src/locales/language').Language) => ipcRenderer.invoke('appreport:build', captureFolder, files, language),
  appReportShow: (folder: string) => ipcRenderer.invoke('appreport:show', folder),
  websiteCompare: (a: string, b: string, tolerance?: number) => ipcRenderer.invoke('website:compare', a, b, tolerance),
  ledgerForCapture: (folder: string) => ipcRenderer.invoke('ledger:forCapture', folder),
  ledgerBuild: (folder: string) => ipcRenderer.invoke('ledger:build', folder),
  ledgerCheck: (name: string, rebuildFolder: string) => ipcRenderer.invoke('ledger:check', name, rebuildFolder),
  ledgerClaim: (name: string) => ipcRenderer.invoke('ledger:claim', name),
  bundleExport: (folder: string) => ipcRenderer.invoke('bundle:export', folder),
  jsRuntimes: (endpoint: string) => ipcRenderer.invoke('js:runtimes', endpoint),
  jsWatch: (endpoint: string, target: string, seconds: number, coverage: boolean, appPath?: string) => ipcRenderer.invoke('js:watch', endpoint, target, seconds, coverage, appPath),
  standinStart: (folder: string) => ipcRenderer.invoke('standin:start', folder),
  standinOpen: (id: string) => ipcRenderer.invoke('standin:open', id),
  standinShow: (id: string) => ipcRenderer.invoke('standin:show', id),
  standinStop: (id: string) => ipcRenderer.invoke('standin:stop', id),
  onWebsiteFrame: (listener: (f: unknown) => void) => {
    const handler = (_e: unknown, f: unknown) => listener(f);
    ipcRenderer.on('website:frame', handler);
    return () => { ipcRenderer.removeListener('website:frame', handler); };
  },
  onWebsiteProgress: (listener: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => listener(p);
    ipcRenderer.on('website:progress', handler);
    return () => { ipcRenderer.removeListener('website:progress', handler); };
  },

  // Code view
  codeTools: () => ipcRenderer.invoke('code:tools'),
  deepLensOpen: () => ipcRenderer.invoke('deeplens:open'),
  gamesList: () => ipcRenderer.invoke('games:list'),
  gamesLevel: (system: string, level: number) => ipcRenderer.invoke('games:level', system, level),
  gamesPlay: (id: string, mode: 'enhanced' | 'original') => ipcRenderer.invoke('games:play', id, mode),
  gamesStop: () => ipcRenderer.invoke('games:stop'),
  onGameEnded: (listener: (s: unknown) => void) => { const h = (_e: unknown, s: unknown) => listener(s); ipcRenderer.on('games:ended', h); return () => { ipcRenderer.removeListener('games:ended', h); }; },
  codeOpen: (path: string, sha256: string, engine?: 'builtin' | 'rizin') => ipcRenderer.invoke('code:open', path, sha256, engine),
  codeFunction: (addr: number) => ipcRenderer.invoke('code:function', addr),
  codeXrefs: (addr: number) => ipcRenderer.invoke('code:xrefs', addr),
  codeFeature: (query: string) => ipcRenderer.invoke('code:feature', query),
  codeNotes: () => ipcRenderer.invoke('code:notes'),
  codePlace: (where: string) => ipcRenderer.invoke('code:place', where),
  codeBytes: (addr: number, length: number) => ipcRenderer.invoke('code:bytes', addr, length),
  notebookLoad: (key: string) => ipcRenderer.invoke('notebook:load', key),
  evidenceKeep: (list: unknown) => ipcRenderer.invoke('evidence:keep', list),
  notebookSave: (base: unknown, mine: unknown) => ipcRenderer.invoke('notebook:save', base, mine),
  notebookSetAside: (key: string) => ipcRenderer.invoke('notebook:setAside', key),
  notebookEarlier: (key: string, url: string) => ipcRenderer.invoke('notebook:earlier', key, url),
  notebookGoOn: (key: string, earlier: string, target: unknown) => ipcRenderer.invoke('notebook:goOn', key, earlier, target),
  onNotebookWritten: (cb: (key: string) => void) => { const h = (_e: unknown, key: string) => cb(key); ipcRenderer.on('notebook:written', h); return () => { ipcRenderer.removeListener('notebook:written', h); }; },
  codeName: (addr: number, name: string) => ipcRenderer.invoke('code:name', addr, name),
  codeComment: (addr: number, text: string, inline: boolean) => ipcRenderer.invoke('code:comment', addr, text, inline),
  codeBookmark: (addr: number, label: string | null) => ipcRenderer.invoke('code:bookmark', addr, label),
  codeCallPath: (from: string, to: string) => ipcRenderer.invoke('code:callPath', from, to),
  codeDecompile: (addrs: number[] | null) => ipcRenderer.invoke('code:decompile', addrs),
  codeBuiltinC: (addr: number) => ipcRenderer.invoke('code:builtinC', addr),
  codeStopGhidra: () => ipcRenderer.invoke('code:stopGhidra'),
  codeClose: () => ipcRenderer.invoke('code:close'),
  onCodeProgress: (listener: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => listener(p);
    ipcRenderer.on('code:progress', handler);
    return () => { ipcRenderer.removeListener('code:progress', handler); };
  },

  // Check a rebuilt app
  rebuildCheck: (projectDir: string) => ipcRenderer.invoke('rebuild:check', projectDir),
  rebuildMatchRounds: (projectDir: string, limits: unknown) => ipcRenderer.invoke('rebuild:matchRounds', projectDir, limits),
  rebuildMatchStop: () => ipcRenderer.invoke('rebuild:matchStop'),
  onRebuildRounds: (listener: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => listener(p);
    ipcRenderer.on('rebuild:rounds', handler);
    return () => { ipcRenderer.removeListener('rebuild:rounds', handler); };
  },
  onRebuildProgress: (listener: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => listener(p);
    ipcRenderer.on('rebuild:progress', handler);
    return () => { ipcRenderer.removeListener('rebuild:progress', handler); };
  },

  electronAppInspect: (path: string) => ipcRenderer.invoke('electron-app:inspect', path),

  dotnetTools: () => ipcRenderer.invoke('dotnet:tools'),
  dotnetDecompile: (path: string, sha256: string, typeName: string) => ipcRenderer.invoke('dotnet:decompile', path, sha256, typeName),

  javaInspect: (path: string) => ipcRenderer.invoke('java:inspect', path),
  godotInspect: (path: string) => ipcRenderer.invoke('godot:inspect', path),
  godotScript: (path: string, script: string) => ipcRenderer.invoke('godot:script', path, script),
  godotPicture: (path: string, texture: string) => ipcRenderer.invoke('godot:picture', path, texture),
  unityInspect: (path: string) => ipcRenderer.invoke('unity:inspect', path),
  unityClasses: (path: string, query: string, all: boolean) => ipcRenderer.invoke('unity:classes', path, query, all),
  unitySource: (path: string, assembly: string, type: string) => ipcRenderer.invoke('unity:source', path, assembly, type),
  unityAsset: (path: string, file: string, id: string, unit?: string) => ipcRenderer.invoke('unity:asset', path, file, id, unit),
  unitySaveAsset: (path: string, file: string, id: string, unit?: string) => ipcRenderer.invoke('unity:saveAsset', path, file, id, unit),
  unityExport: (path: string, query: string, kind: string) => ipcRenderer.invoke('unity:export', path, query, kind),
  unityObjects: (path: string, query: string, kind: string) => ipcRenderer.invoke('unity:objects', path, query, kind),
  unrealInspect: (path: string, key?: string) => ipcRenderer.invoke('unreal:inspect', path, key),
  unrealFile: (path: string, file: string, key?: string) => ipcRenderer.invoke('unreal:file', path, file, key),
  unrealTextures: (path: string, query: string, key?: string) => ipcRenderer.invoke('unreal:textures', path, query, key),
  unrealExtract: (path: string, query: string, key?: string) => ipcRenderer.invoke('unreal:extract', path, query, key),
  godotSave: (path: string, what: 'scripts' | 'files') => ipcRenderer.invoke('godot:save', path, what),
  firmwareExtract: (path: string) => ipcRenderer.invoke('firmware:extract', path),
  coreRead: (path: string) => ipcRenderer.invoke('core:read', path),
  gdbBegin: (path: string, o: { args?: string[]; start?: 'main' | 'first' | 'run'; breakpoints?: string[]; engine?: 'gdb' | 'rizin' }) => ipcRenderer.invoke('gdb:begin', path, o),
  gdbDo: (id: string, a: { action?: string; command?: string; where?: string }) => ipcRenderer.invoke('gdb:do', id, a),
  gdbEnd: (id: string) => ipcRenderer.invoke('gdb:end', id),
  fridaPcBegin: (path: string, o: { args?: string[]; hooks?: string; watch?: boolean; script?: string }) => ipcRenderer.invoke('fridapc:begin', path, o),
  fridaPcShow: (id: string) => ipcRenderer.invoke('fridapc:show', id),
  fridaPcScript: (id: string, source: string) => ipcRenderer.invoke('fridapc:script', id, source),
  fridaPcEnd: (id: string) => ipcRenderer.invoke('fridapc:end', id),
  runRecord: (path: string, o: { args?: string[]; steps?: string; seconds?: number; cols?: number; rows?: number; allowNetwork?: boolean; name?: string }) => ipcRenderer.invoke('run:record', path, o),
  runList: (program?: string) => ipcRenderer.invoke('run:list', program),
  runLoad: (id: string) => ipcRenderer.invoke('run:load', id),
  runCompare: (a: string, b: string) => ipcRenderer.invoke('run:compare', a, b),
  radioDecode: (path: string, o: object) => ipcRenderer.invoke('radio:decode', path, o),
  radioDecoders: (query: string) => ipcRenderer.invoke('radio:decoders', query),
  tsharkInfo: () => ipcRenderer.invoke('tshark:info'),
  tsharkFields: (path: string, fields: string[], o: { filter?: string; decodeAs?: string[]; twoPass?: boolean; limit?: number }) => ipcRenderer.invoke('tshark:fields', path, fields, o),
  tsharkCatalog: (kind: 'protocols' | 'fields', query: string, protocol: string) => ipcRenderer.invoke('tshark:catalog', kind, query, protocol),
  uiApps: () => ipcRenderer.invoke('ui:apps'),
  uiTree: (pid: number) => ipcRenderer.invoke('ui:tree', pid),
  uiWalk: (path: string, o: { args?: string[]; steps?: string; seconds?: number; allowNetwork?: boolean; name?: string }) => ipcRenderer.invoke('ui:walk', path, o),
  uiList: (program?: string) => ipcRenderer.invoke('ui:list', program),
  uiLoad: (id: string) => ipcRenderer.invoke('ui:load', id),
  uiCompare: (a: string, b: string) => ipcRenderer.invoke('ui:compare', a, b),
  javaSource: (path: string, sha256: string, className: string) => ipcRenderer.invoke('java:source', path, sha256, className),

  compareRun: (oldPath: string, newPath: string) => ipcRenderer.invoke('compare:run', oldPath, newPath),
  compareFunctions: (oldPath: string, newPath: string) => ipcRenderer.invoke('compare:functions', oldPath, newPath),
  compareApps: (oldPath: string, newPath: string) => ipcRenderer.invoke('compare:apps', oldPath, newPath),

  sandboxTools: () => ipcRenderer.invoke('sandbox:tools'),
  sandboxRun: (req: unknown) => ipcRenderer.invoke('sandbox:run', req),

  deviceList: () => ipcRenderer.invoke('device:list'),
  deviceInfo: (serial: string) => ipcRenderer.invoke('device:info', serial),
  deviceApps: (serial: string, system: boolean) => ipcRenderer.invoke('device:apps', serial, system),
  deviceApp: (serial: string, pkg: string) => ipcRenderer.invoke('device:app', serial, pkg),
  devicePull: (serial: string, pkg: string) => ipcRenderer.invoke('device:pull', serial, pkg),
  deviceScreenshot: (serial: string) => ipcRenderer.invoke('device:screenshot', serial),
  deviceObserve: (req: unknown) => ipcRenderer.invoke('device:observe', req),
  deviceInstall: (serial: string, files: string[], confirmed: boolean) => ipcRenderer.invoke('device:install', serial, files, confirmed),
  deviceUninstall: (serial: string, pkg: string, confirmed: boolean) => ipcRenderer.invoke('device:uninstall', serial, pkg, confirmed),
  devicePickApks: () => ipcRenderer.invoke('device:pickApks'),
  deviceFridaTools: () => ipcRenderer.invoke('device:fridaTools'),
  deviceHasGadget: (serial: string, pkg: string) => ipcRenderer.invoke('device:hasGadget', serial, pkg),
  deviceMakeTraceable: (req: unknown) => ipcRenderer.invoke('device:makeTraceable', req),
  deviceInstallReplacing: (req: unknown) => ipcRenderer.invoke('device:installReplacing', req),
  onDeviceProgress: (listener: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => listener(p);
    ipcRenderer.on('device:progress', handler);
    return () => { ipcRenderer.removeListener('device:progress', handler); };
  },

  // Builder
  builderCheck: () => ipcRenderer.invoke('builder:check'),
  builderDefaultFolder: (appName: string) => ipcRenderer.invoke('builder:defaultFolder', appName),
  builderChooseFolder: () => ipcRenderer.invoke('builder:chooseFolder'),
  builderOpenFolder: (folder: string) => ipcRenderer.invoke('builder:openFolder', folder),
  assetKeys: () => ipcRenderer.invoke('assets:keys'),
  assetSetKey: (provider: string, key: string | null) => ipcRenderer.invoke('assets:setKey', provider, key),
  builderStart: (req: unknown) => ipcRenderer.invoke('builder:start', req),
  builderStop: () => ipcRenderer.invoke('builder:stop'),
  builderPreviewStart: (projectDir: string) => ipcRenderer.invoke('builder:previewStart', projectDir),
  builderOpenCopy: (projectDir: string) => ipcRenderer.invoke('builder:openCopy', projectDir),
  builderPreviewStop: () => ipcRenderer.invoke('builder:previewStop'),
  builderOverlay: (previewUrl: string, state: unknown, original?: string) => ipcRenderer.invoke('builder:overlay', previewUrl, state, original),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  aiSet: (role: string, harness: string, model: string | null) => ipcRenderer.invoke('ai:set', role, harness, model),
  aiExtra: (patch: unknown) => ipcRenderer.invoke('ai:extra', patch),
  aiAsk: (target: string, question: string, harness?: string, model?: string, language?: import('../src/locales/language').Language) => ipcRenderer.invoke('ai:ask', target, question, harness, model, language),
  aiAskHistory: () => ipcRenderer.invoke('ai:askHistory'),
  aiJoint: (target: string, question: string, picks: Array<{ harness: string; model?: string }>, language?: import('../src/locales/language').Language) => ipcRenderer.invoke('ai:joint', target, question, picks, language),
  aiJointHistory: () => ipcRenderer.invoke('ai:jointHistory'),
  onAiJointStep: (listener: (event: unknown) => void) => {
    const handler = (_e: unknown, ev: unknown) => listener(ev);
    ipcRenderer.on('ai:jointStep', handler);
    return () => { ipcRenderer.removeListener('ai:jointStep', handler); };
  },
  onAiEvent: (listener: (event: unknown) => void) => {
    const handler = (_e: unknown, ev: unknown) => listener(ev);
    ipcRenderer.on('ai:event', handler);
    return () => { ipcRenderer.removeListener('ai:event', handler); };
  },
  onBuilderEvent: (listener: (event: unknown) => void) => {
    const handler = (_e: unknown, ev: unknown) => listener(ev);
    ipcRenderer.on('builder:event', handler);
    return () => { ipcRenderer.removeListener('builder:event', handler); };
  },
});
