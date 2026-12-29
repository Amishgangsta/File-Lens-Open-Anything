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
 * File Lens command line: `filelens <command> <args…> [--key value] [--json]`.
 * Prints a readable summary by default, or the full result as JSON with --json.
 */
import { keepEvidence } from '../electron/evidenceStore';
import { runTool } from './cleanRoom';
import { TOOLS as baseTools, type Tool } from './tools';
import { groupTools, serve } from './mcp';

// Share MCP's group and guide handlers without writing JSON-RPC notifications to a terminal.
const TOOLS = [...baseTools, ...groupTools(false)];
import { hostPort } from '../src/core/pcap';
import { closeAll, toolVersions } from './engine';
import { FILE_LENS_VERSION } from '../src/core/evidence';

const POSITIONAL: Record<string, string[]> = {
  toolsets: [], 'toolset-enable': ['groups'], guide: ['id'], 'guide-search': ['text'],
  identify: ['target'], program: ['path'], rust: ['path'], go: ['path', 'query'], pyc: ['path'], flutter: ['path', 'query'], beam: ['path', 'query'], evm: ['path'], bpf: ['path'], jsc: ['path', 'query'], gpu: ['path', 'query'], model: ['path', 'query'], elfnotes: ['path', 'query'], kmod: ['path', 'query'], kernel: ['path', 'query'], dtb: ['path', 'query'], fwmap: ['path'], fwextract: ['path', 'out_dir'], crash: ['path'], gdb: ['path', 'script'], 'gdb-do': ['session', 'command'], 'gdb-show': ['session'], 'gdb-end': ['session'], rzdbg: ['path', 'script'], record: ['path', 'steps'], runs: [], 'js-app': ['path'], 'js-functions': ['path', 'query'], 'js-modules': ['path', 'file'], 'js-restore': ['path', 'out'], 'js-locate': ['path', 'line', 'column'], 'js-compare': ['path', 'other'], captures: [], backend: ['capture'], 'capture-compare': ['a', 'b'], 'screenshot-compare': ['a', 'b'], 'standin-build': ['source'], 'fn-compare': ['old', 'new'], 'bundle-export': ['capture'], 'bundle-verify': ['bundle'], 'bundle-import': ['bundle'], bundles: [], 'ledger-build': ['source'], 'ledger-check': ['ledger', 'rebuild'], 'ledger-mark': ['ledger', 'ids', 'status'], 'ledger-show': ['ledger'], ledgers: [], 'ledger-claim': ['ledger'], 'js-runtimes': ['endpoint'], 'js-watch': ['endpoint', 'target'], 'js-watches': [], 'js-runtime-match': ['watch', 'path'], 'endpoints-compare': ['path', 'observed'], 'standin-start': ['source'], 'standin-show': ['id'], 'standin-stop': ['id'], 'js-source-compare': ['path', 'source'], ntfs: ['path'], 'ntfs-files': ['path', 'query'], 'ntfs-journal': ['path', 'query'], logic: ['path'], 'logic-decode': ['path', 'decoder'], 'logic-decoders': ['id'], radio: ['path'], 'radio-decode': ['path'], 'radio-decoders': ['query'], webrec: ['path'], 'webrec-requests': ['path', 'filter'], 'webrec-request': ['path', 'n'], sqlite: ['path'], 'sqlite-rows': ['path', 'table'], 'sqlite-deleted': ['path'], pcap: ['path'], 'pcap-packets': ['path', 'filter'], 'pcap-fields': ['path', 'fields', 'filter'], 'tshark-fields': ['kind', 'query', 'protocol'], tshark: [], 'ui-apps': [], 'ui-tree': ['pid', 'pictures_dir'], walkthrough: ['path', 'steps'], walkthroughs: [], 'walkthrough-show': ['walkthrough'], 'walkthrough-compare': ['a', 'b'], 'run-show': ['run'], 'run-compare': ['a', 'b'], 'frida-pc': ['path'], 'frida-pc-do': ['session', 'action'], 'frida-pc-show': ['session'], 'frida-pc-end': ['session'], 'rzdbg-do': ['session', 'command'], 'rzdbg-show': ['session'], 'rzdbg-end': ['session'], unity: ['path'], 'unity-classes': ['path', 'query'], 'unity-objects': ['path', 'query', 'kind'], 'unity-source': ['path', 'assembly', 'type'], 'unity-export': ['path', 'out_dir', 'query', 'kind'], engines: [], unreal: ['path', 'query', 'key'], 'unreal-extract': ['path', 'out_dir', 'query', 'key'], 'unreal-textures': ['path', 'out_dir', 'query', 'key'], godot: ['path', 'query'], 'godot-script': ['path', 'script', 'out_dir'], 'godot-extract': ['path', 'out_dir', 'query'], 'godot-picture': ['path', 'texture', 'out'], apk: ['path'], electron: ['path'], 'dotnet-types': ['path', 'query'], 'dotnet-source': ['path', 'type'], java: ['path', 'query'], compare: ['old', 'new'], run: ['path'], pdf: ['path'], wasm: ['path'], 'java-source': ['path', 'class'], website: ['url'], code: ['path'], functions: ['path', 'query'],
  imports: ['path', 'query'], strings: ['path', 'query'], disasm: ['path', 'function'], uses: ['path', 'what'], feature: ['path', 'query'], changes: ['old', 'new'], name: ['path', 'where', 'name'], comment: ['path', 'where', 'text'], bookmark: ['path', 'where', 'label'], notes: ['path', 'where'], notebook: ['target'], goto: ['path', 'where'], evidence: ['target', 'query'], setup: [], 'build-start': ['command'], 'build-act': ['computer_id', 'action'], 'build-capture': ['computer_id'], 'build-checkpoint': ['computer_id', 'name'], 'build-capture-stop': ['computer_id'], 'build-export': ['computer_id', 'directory'], 'build-check': ['computer_id', 'task'], 'build-measure': ['bundle', 'task', 'model', 'budget_usd'], 'build-close': ['computer_id'], 'build-consent': ['computer_id', 'kind', 'subject', 'words'], 'build-computers': [], vectors: ['path'], nvs: ['path'], uefi: ['path'], 'uefi-extract': ['path', 'out_dir'], 'uefi-vars': ['path', 'query'], 'pe-overlay': ['path'], 'pe-unwind': ['path'], 'elf-deps': ['path'], 'elf-debuglink': ['path'], 'dwarf-units': ['path', 'query'], yara: ['path', 'rules'], deb: ['path', 'query'], vsix: ['path'], nupkg: ['path'], maven: ['path'], oci: ['path'], 'rebuild-ask': ['projectDir', 'question'], 'rebuild-questions': ['projectDir'], 'runtime-correlate': ['old', 'new', 'run_a', 'run_b'], 'source-import': ['path', 'query'], 'feature-follow': ['path', 'seed'], exports: ['path', 'query'], 'app-folder': ['path'], 'decompile-folder': ['path', 'out_dir'], games: [], 'game-level': ['system', 'level'], 'game-plan': ['game', 'mode'], 'game-play': ['game', 'mode'], 'game-stop': [], 'rebuild-start': ['projectDir'], 'rebuild-status': ['projectDir'], 'rebuild-stop': ['projectDir'], 'rebuild-activity': ['projectDir'], 'rebuild-note': ['projectDir', 'text'], 'rebuild-note-withdraw': ['projectDir', 'id'], 'rebuild-check': ['projectDir'], 'asset-keys': [], 'asset-key-set': ['provider', 'key'], 'asset-key-remove': ['provider'], 'signature-chain': ['path'], projects: [], project: ['project'], 'project-add': ['dir'], 'project-rename': ['project', 'name'], 'project-copy': ['project', 'to'], 'project-forget': ['project'], 'project-open': ['project'], settings: [], 'settings-set': ['key', 'value'], 'ai-models': [], 'ai-model-set': ['role', 'ai', 'model'], ask: ['target', 'question'], open: ['path'], targets: [], 'target-select': ['id'], 'target-close': ['id'], session: [], 'connect-plan': [], 'connect-apply': [], 'connect-remove': [], 'connect-check': [], 'setup-plan': [], 'setup-apply': [], 'evidence-show': ['id'], 'evidence-export': ['out', 'target'], 'evidence-import': ['file'], 'evidence-compare': ['a', 'b'], cursor: ['path', 'action'], address: ['path', 'where'], bytes: ['path', 'where', 'length'], 'bytes-find': ['path', 'hex'], rizin: ['path', 'command'], 'nb-brief': ['target', 'text'], 'nb-finding': ['target', 'text'], 'nb-question': ['target', 'text'], 'nb-idea': ['target', 'claim'], 'nb-plan': ['target'], 'nb-handoff': ['target', 'text'], 'nb-reset': ['target'], 'call-path': ['path', 'from', 'to'], 'flow-map': ['path', 'function'], decompile: ['path', 'function'],
  office: ['path', 'module'], 'gen-image': ['project', 'save_as'], 'gen-model': ['project', 'save_as'], 'gen-budget': ['project', 'limit_usd'], lnk: ['path'], phones: [], 'phone-apps': ['app'], 'phone-pull': ['app'], 'phone-run': ['app'], 'phone-traceable': ['target'], 'phone-install': [],
};

function usage(): string {
  const lines = [`File Lens ${FILE_LENS_VERSION} — inspect files, programs, Android apps and websites locally.`, '', 'Usage: filelens <command> <arguments> [--option value] [--json]', ''];
  for (const t of TOOLS) lines.push(`  ${(t.cli + ' ' + (t.cli === 'guide' ? '[id]' : POSITIONAL[t.cli].map((p) => `<${p}>`).join(' '))).padEnd(34)} ${t.title}`);
  lines.push('', 'Options: --sort address|size|callers|name  --offset N  --limit N  --is_string  --max_instructions N  --json\n         run: --yes-run-it (required) --allow-network --seconds N -- <program arguments>\n         phone-run: --yes-run-it (required) --seconds N --random_taps N --trace   phone-apps: --system --query text\n         phone-install <apk...>: --yes-run-it (required) --replace (removes an app signed differently, deleting its data)', 'Also: filelens tools (installed helpers), filelens mcp (run as an MCP server), filelens deep help (Deep Lens forensic cases)');
  lines.push('Guide ID is optional. Use toolset-enable <groups> [--enabled false] to preview groups, or add --serve to start an MCP server using them.');
  return lines.join('\n');
}

function parse(tool: Tool, argv: string[]): { args: Record<string, unknown>; json: boolean } {
  const args: Record<string, unknown> = {};
  let json = false;
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--is_string' || a === '--string') args.is_string = true;
    else if (a === '--yes-run-it') { args.i_understand_this_runs_the_program = true; args.i_understand_this_starts_the_app = true; args.i_understand_this_changes_the_phone = true; }
    else if (a === '--trace') args.trace = true;
    else if (a === '--replace') args.replace = true;
    else if (a === '--system') args.system = true;
    else if (a === '--allow-network') args.allow_network = true;
    else if (a === '--') { args.args = argv.slice(i + 1); break; }
    else if (a.startsWith('--')) {
      // Yes/no options may be given alone (--coverage) or with true/false.
      const k = a.slice(2); const prop = (tool.inputSchema as { properties?: Record<string, { type?: string }> }).properties?.[k];
      if (prop?.type === 'boolean') args[k] = /^(true|false)$/.test(argv[i + 1] ?? '') ? argv[++i] === 'true' : true;
      // Lists: JSON (--ids '["a","b"]') or comma-separated (--ids a,b).
      else if (prop?.type === 'array') { const v = argv[++i] ?? ''; try { const j = JSON.parse(v) as unknown; args[k] = Array.isArray(j) ? j : [v]; } catch { args[k] = v.split(',').map((x) => x.trim()).filter(Boolean); } }
      else args[k] = argv[++i];
    }
    else pos.push(a);
  }
  POSITIONAL[tool.cli].forEach((k, i) => { if (pos[i] !== undefined) args[k] = pos[i]; });
  if (tool.cli === 'guide-search' && pos.length) args.text = pos.join(' ');
  if (tool.cli === 'phone-install') args.files = pos;
  if (tool.cli === 'build-act') args._pos = pos.slice(2);
  return { args, json };
}

/** A short human summary; everything else is in --json. */
export function summary(cmd: string, r: Record<string, any>): string { // eslint-disable-line @typescript-eslint/no-explicit-any
  const ev = (r.evidence as { id: string; observation: string }[] | undefined) ?? [];
  const out: string[] = [];
  switch (cmd) {
    case 'guide':
    case 'guide-search':
      if (r.report.guides) {
        for (const g of r.report.guides) out.push(g.id + ' — ' + g.title, '  ' + g.when);
        if (!out.length) out.push('No matching guides.');
      } else {
        out.push(r.report.title, r.report.when);
        r.report.steps.forEach((step: string, i: number) => out.push((i + 1) + '. ' + step));
      }
      break;
    case 'toolsets':
    case 'toolset-enable':
      if (cmd === 'toolset-enable') out.push('Preview only. Add --serve to start an MCP server with these groups.');
      for (const g of r.report.groups) out.push(g.id + ' — ' + g.title + ' (' + g.tools + ' tools, ' + (g.enabled ? 'enabled' : 'hidden') + ')');
      break;
    case 'identify': out.push(`${r.label} — ${r.summary}`, `SHA-256 ${r.target.sha256}`, ...r.facts.map((f: { label: string; value: string }) => `  ${f.label}: ${f.value}`), ...r.nextSteps.map((s: string) => `  → ${s}`)); break;
    case 'dotnet-types': out.push(`${r.total} matches`, ...(r.types ?? []).map((t: { kind: string; fullName: string; methods: number }) => `  ${t.kind.padEnd(9)} ${t.fullName}  (${t.methods} methods)`), ...(r.memberRefs ?? []).map((m: string) => `  ${m}`)); break;
    case 'dotnet-source': case 'java-source': out.push(r.code); break;
    case 'godot': out.push(`Godot ${r.godotVersion} · package format ${r.formatVersion}${r.embedded ? ' (built into the program)' : ''} · ${r.totalFiles} files · MD5 ${r.md5ok} match${r.md5bad.length ? `, ${r.md5bad.length} do not` : ''}${r.directoryEncrypted ? ' · file list encrypted' : ''}`, `Package: ${r.package}`, ...r.kinds.map((k: { kind: string; count: number; bytes: number }) => `  ${k.kind.padEnd(28)} ${String(k.count).padStart(5)} files  ${k.bytes.toLocaleString('en-US')} bytes`), ...r.files.slice(0, 40).map((f: { path: string; original?: string; size: number }) => `  ${f.original ?? f.path}  (${f.size.toLocaleString('en-US')} bytes)`), ...(r.files.length > 40 ? [`  … ${r.files.length - 40} more (--json, or give a query)`] : [])); break;
    case 'godot-script': out.push(r.code ?? `${r.written} scripts written to ${r.folder}${r.failed.length ? `; failed: ${r.failed.join('; ')}` : ''}`, `# ${r.note}`); break;
    case 'godot-extract': out.push(`${r.written} files written to ${r.folder}${r.skipped ? ` (${r.skipped} skipped: encrypted)` : ''}; ${r.pictures} textures as pictures, ${r.scripts} scripts as GDScript`, ...r.notPictures.slice(0, 10).map((x: string) => `  not a picture: ${x}`)); break;
    case 'godot-picture': out.push(r.written ? `${r.texture} (${r.width}x${r.height}, ${r.how}) written to ${r.written}` : `${r.texture} (${r.width}x${r.height}): ${r.reason}`); break;
    case 'unity': out.push(`${r.product}${r.company ? ` by ${r.company}` : ''} · Unity ${r.unityVersion} · ${r.platform}`, `Code: ${r.backend}`,
      ...(r.code.types ? [`  ${r.code.assemblies.length} assemblies · ${r.code.types.toLocaleString('en-US')} classes (${r.code.ownClasses} outside Unity and .NET) · ${r.code.methods.toLocaleString('en-US')} methods · ${r.code.fields.toLocaleString('en-US')} fields${r.program ? ` · ${r.program.methodsWithAddress.toLocaleString('en-US')} methods with an address in ${r.program.file}` : ''}`] : [`  ${r.code.assemblies.length} .NET assemblies in ${r.code.managedFolder}`]),
      ...(r.il2cppError ? [`  Note: ${r.il2cppError}`] : []),
      `Scenes (${r.scenes.length}): ${r.scenes.join(', ')}`, `Data files and bundles: ${r.files.length} · scripts used by the data: ${r.scripts.length}`,
      'Objects:', ...r.objects.slice(0, 20).map((o: { kind: string; count: number }) => `  ${o.kind.padEnd(28)} ${o.count}`),
      ...r.files.filter((f: { error?: string }) => f.error).map((f: { file: string; error?: string }) => `  not read: ${f.file}: ${f.error}`)); break;
    case 'unity-classes': out.push(`${r.total} classes${r.total > r.shown ? ` (first ${r.shown})` : ''}`, ...r.classes.map((c: { text: string; name: string; assembly: string; kind: string; methods: number }) => c.text ? c.text + '\n' : `  ${c.kind.padEnd(9)} ${c.name}  (${c.assembly}, ${c.methods} methods)`), ...(r.code === 'mono' ? ['C# source of a class: filelens unity-source <folder> <assembly> <class>'] : [])); break;
    case 'unreal': out.push(`${r.game} · Unreal Engine ${r.engineVersion ?? '(version not found)'}${r.engineBuild ? ` (${r.engineBuild})` : ''} · ${r.platform ?? 'platform unknown'}`,
      `Program: ${r.program ?? 'not found'} · ${r.modules.length} code modules${r.ownModules.length ? ` (game's own: ${r.ownModules.join(', ')})` : ''}`,
      ...r.packages.map((p: { file: string; kind: string; version?: number; files: number; bytes: number; compression: string[]; encrypted: string; note?: string }) => `  ${p.file}  ${p.kind} v${p.version ?? '?'} · ${p.files} files · ${p.bytes.toLocaleString('en-US')} bytes · ${p.compression.join(', ') || 'not compressed'} · encrypted: ${p.encrypted}${p.note ? ` · ${p.note}` : ''}`),
      ...(r.oodleNote ? [`Note: ${r.oodleFiles} files: ${r.oodleNote}`] : []),
      ...r.kinds.slice(0, 12).map((k: { kind: string; count: number; bytes: number }) => `  ${k.kind.padEnd(18)} ${String(k.count).padStart(6)} files  ${k.bytes.toLocaleString('en-US')} bytes`),
      ...r.files.slice(0, 40).map((f: { path: string; size: number; packed: string }) => `  ${f.path}  (${f.size.toLocaleString('en-US')} bytes${f.packed ? `, ${f.packed}` : ''})`), ...(r.files.length > 40 ? [`  … ${r.files.length - 40} more (--json, or give a query)`] : [])); break;
    case 'unreal-extract': out.push(`${r.written} files (${r.bytes.toLocaleString('en-US')} bytes) written to ${r.folder}; ${r.checked} checked against their stored SHA-1`, ...r.reasons.map((x: { reason: string; count: number }) => `  not written (${x.count}): ${x.reason}`)); break;
    case 'engines': out.push(...r.map((e: { id: string; found: boolean; version?: string; where?: string; get: string }) => `${e.id.padEnd(7)} ${e.found ? `${e.version ?? 'found'}  ${e.where ?? ''}` : `not found: ${e.get}`}`)); break;
    case 'unreal-textures': out.push(`${r.saved} pictures written to ${r.folder} (${r.packagesLooked} packages looked at) · ${Object.entries(r.formats).map(([k, n]) => `${n} ${k}`).join(', ')}`, ...r.reasons.map((x: { reason: string; count: number }) => `  not written (${x.count}): ${x.reason}`), ...(r.note ? [`Note: ${r.note}`] : [])); break;
    case 'unity-export': out.push(`Saved into ${r.outDir}: ${Object.entries(r.saved).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing'} (of ${r.matched})`,
      ...r.notes.map((x: { note: string; count: number }) => `  ${x.count} × ${x.note}`), ...r.failedBecause.map((x: { reason: string; count: number }) => `  not taken out: ${x.count} × ${x.reason}`)); break;
    case 'unity-source': out.push(`// ${r.assembly} · ${r.type} (ILSpy)`, r.code); break;
    case 'unity-objects': out.push(`${r.total} objects`, ...r.objects.slice(0, 200).map((o: { kind: string; name: string; file: string; projectPath?: string }) => `  ${o.kind.padEnd(16)} ${o.name}  ${o.projectPath ?? `(${o.file})`}`)); break;
    case 'gdb': {
      const x = r.report;
      out.push(`Session ${x.session}: ${x.state}${x.stop ? ` (${x.stop.reason}${x.stop.signal ? ` ${x.stop.signal}` : ''}${x.stop.exitCode !== undefined ? `, exit code ${x.stop.exitCode}` : ''})` : ''}`);
      if (x.stop?.frame) out.push(`  at ${x.stop.frame.function ?? '?'} ${x.stop.frame.address}${x.stop.frame.fileAddress ? ` (Code view ${x.stop.frame.fileAddress})` : ''}${x.stop.frame.file ? ` ${x.stop.frame.file}:${x.stop.frame.line}` : ''}`);
      for (const f of x.backtrace ?? []) out.push(`  #${f.level} ${f.function ?? '?'} ${f.fileAddress ?? f.address}`);
      for (const line of x.scriptOutput ?? []) out.push(line);
      if (x.programOutput) out.push('Program output:', x.programOutput.trimEnd());
      break;
    }
    case 'frida-pc-do': {
      const x = r.report;
      if (x.devices) out.push(...x.devices.map((d: { id: string; name: string; type: string }) => `  ${d.type.padEnd(8)} ${d.id.padEnd(12)} ${d.name}`));
      else if (x.processes) out.push(...x.processes.map((p: { pid: number; name: string }) => `  ${String(p.pid).padStart(7)} ${p.name}`));
      else out.push(JSON.stringify(x.result, null, 1), `Session ${x.session}: ${x.status?.state}, ${x.status?.events?.length ?? 0} events`);
      break;
    }
    case 'frida-pc': case 'frida-pc-end': {
      const x = r.report;
      out.push(`Session ${x.session ?? x.id}: ${x.program ?? '?'} (pid ${x.pid ?? '?'}, ${x.mode ?? '?'}) ${x.state}${x.endReason ? ` — ${x.endReason}` : ''}${x.exitCode !== undefined ? `, exit code ${x.exitCode}` : ''}${x.crash ? `\n  crash: ${x.crash}` : ''}`);
      for (const f of x.crashStack ?? []) out.push(`    ${f}`);
      for (const h of x.hooks ?? []) out.push(`  hook ${h.where} at ${h.codeView ? `Code view ${h.codeView}` : h.address}${h.changesReturn ? ' (changes the return value)' : ''}`);
      for (const m of x.missingHooks ?? []) out.push(`  hook not found: ${m}`);
      for (const e of x.events ?? []) { const at = e.stack?.[0]; out.push(`  ${e.kind.padEnd(11)} ${e.api} ${e.detail} ×${e.count}${at ? `  ← ${at.codeView ? `Code view ${at.codeView}` : `${at.module ?? '?'}${at.symbol ? ` ${at.symbol}` : ''}`}` : ''}`); }
      for (const m of x.scriptMessages ?? []) out.push(`  [${m.script}] ${JSON.stringify(m.payload)}`);
      for (const m of x.scriptErrors ?? []) out.push(`  script error: ${m}`);
      if (x.output) out.push('Program output:', x.output.trimEnd());
      break;
    }
    case 'record': case 'run-show': {
      const x = r.report;
      out.push(`Run ${x.id}: ${x.program} ${x.args.join(' ')}`.trimEnd(), `  ${x.timedOut ? 'stopped at the time limit' : x.signal ? `killed by ${x.signal}` : `exit code ${x.exitCode}`} after ${x.duration} s · ${x.sandbox.join(' · ')}`);
      x.steps.forEach((s: { result: { ok: boolean; at: number; note?: string } } & Record<string, unknown>, i: number) => out.push(`  ${s.result.ok ? '✓' : '✗'} ${i + 1}. ${JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'result')))} at ${s.result.at} s${s.result.note ? ` — ${s.result.note}` : ''}`));
      out.push('Final screen:', ...x.screen.map((l: string) => `  │ ${l}`));
      for (const f of x.files) out.push(`  file ${f.change}: ${f.path}${f.size !== undefined ? ` (${f.size} bytes)` : ''}`);
      for (const e of x.activity.executed.slice(1)) out.push(`  started: ${e.target}`);
      for (const e of x.activity.network) out.push(`  network: ${e.call} ${e.target} ${e.result}`);
      for (const e of x.activity.deleted) out.push(`  deleted: ${e.target}`);
      if (x.windows) { out.push(`Windows program under ${x.windows.wine}`); for (const c of x.windows.registry) out.push(`  registry ${c.change}: ${c.key}${c.value ? ` "${c.value}"` : ''}${c.before !== undefined ? ` was ${c.before}` : ''}${c.after !== undefined ? ` = ${c.after}` : ''}`); out.push(`  DLLs loaded: ${x.windows.dlls.join(', ')}`); }
      out.push(`Saved in ${x.dir} (recording.cast plays with asciinema)`);
      break;
    }
    case 'runs': out.push(...r.report.runs.map((x: { id: string; exitCode: number | null; signal: string | null; timedOut: boolean; steps: number; stepsFailed: number; files: number }) => `  ${x.id}  ${x.timedOut ? 'time limit' : x.signal ?? `exit ${x.exitCode}`}  ${x.steps} steps${x.stepsFailed ? ` (${x.stepsFailed} failed)` : ''}  ${x.files} files`)); break;
    case 'run-compare': {
      const x = r.report;
      out.push(`A ${x.a.id}: ${x.a.exit}`, `B ${x.b.id}: ${x.b.exit}`, x.same ? 'They behaved the same.' : 'Differences:', ...x.differences.map((d: string) => `  • ${d}`));
      if (x.screen.length) out.push('Final screen (- A, + B):', ...x.screen.map((d: { op: string; line: string }) => `  ${d.op} ${d.line}`));
      for (const k of ['onlyA', 'onlyB', 'differentContent'] as const) for (const f of x.files[k]) out.push(`  file ${k === 'onlyA' ? 'only in A' : k === 'onlyB' ? 'only in B' : 'differs'}: ${f}`);
      break;
    }
    case 'pcap': {
      const x = r.report;
      out.push(`${x.format} ${x.version} · ${x.packets.toLocaleString()} packets · ${x.bytes.toLocaleString()} bytes · ${x.seconds.toFixed(3)} s${x.first !== undefined ? ` from ${new Date(x.first * 1000).toISOString()}` : ''}`);
      for (const i of x.interfaces) out.push(`  interface ${i.name ?? '-'}: ${i.linkName}, snaplen ${i.snaplen}, ${i.packets} packets`);
      if (x.application || x.os) out.push(`  recorded with ${[x.application, x.os, x.hardware].filter(Boolean).join(' · ')}`);
      for (const c of x.comments) out.push(`  comment: ${c}`);
      out.push(`Protocols: ${x.protocols.map((p: { name: string; packets: number }) => `${p.name} ${p.packets}`).join(', ')}`);
      out.push(`Conversations (${x.conversationCount}, biggest first):`, ...x.conversations.slice(0, 30).map((f: { id: number; proto: string; a: string; aPort?: number; b: string; bPort?: number; packets: number; bytes: number; app?: string; sni?: string }) => `  #${f.id} ${f.proto} ${hostPort(f.a, f.aPort)} → ${hostPort(f.b, f.bPort)}  ${f.packets} pkts ${f.bytes} B${f.app ? `  ${f.app}` : ''}${f.sni ? ` ${f.sni}` : ''}`));
      if (x.dns.length) out.push('DNS:', ...x.dns.slice(0, 50).map((d: { question: string; answers: string[] }) => `  ${d.question}${d.answers.length ? ` → ${d.answers.join(', ')}` : ''}`));
      if (x.tls.length) out.push('TLS:', ...x.tls.map((t: { server: string; port: number; sni?: string; version?: string; alpn?: string[] }) => `  ${hostPort(t.server, t.port)} ${t.sni ?? '(no server name)'}${t.version ? ` ${t.version}` : ''}${t.alpn ? ` [${t.alpn.join(', ')}]` : ''}`));
      if (x.http.length) out.push('HTTP:', ...x.http.map((h: { method: string; host?: string; server: string; uri: string; status?: number }) => `  ${h.method} ${h.host ?? h.server}${h.uri}${h.status ? ` → ${h.status}` : ''}`));
      if (x.dhcp.length) out.push('DHCP:', ...x.dhcp.map((d: { type: string; client: string; hostname?: string; requested?: string }) => `  ${d.type} ${d.client}${d.hostname ? ` "${d.hostname}"` : ''}${d.requested ? ` asks ${d.requested}` : ''}`));
      for (const n2 of x.notes) out.push(`Note: ${n2}`);
      break;
    }
    case 'js-app': {
      const x = r.report; const t = x.totals;
      out.push(`JavaScript (${x.input}): ${t.files} file(s), ${t.bytes.toLocaleString()} bytes, ${t.functions} functions${t.modules ? `, ${t.modules} bundled modules` : ''}${x.bundlers.length ? ` · built with ${x.bundlers.join(', ')}` : ''}`);
      if (x.libraries.length) out.push(`Libraries: ${x.libraries.map((l: { name: string; version?: string }) => `${l.name} ${l.version ?? ''}`.trim()).join(', ')}`);
      if (x.packages.length) out.push(`npm packages imported: ${x.packages.join(', ')}`);
      if (x.endpoints.length) out.push('Network addresses:', ...x.endpoints.slice(0, 60).map((e: { url: string; via: string; file: string; line: number }) => `  ${e.via.padEnd(14)} ${e.url}  (${e.file}:${e.line})`));
      if (x.routes.length) out.push(`Routes: ${x.routes.join(', ')}`);
      if (x.env.length) out.push(`Build-time settings: ${x.env.join(', ')}`);
      for (const w of x.webmcp) out.push(`WebMCP tool: ${w.name}${w.description ? ` — ${w.description}` : ''} (${w.file}:${w.line})`);
      for (const m of x.sourceMaps) out.push(`Source map ${m.name}: ${m.sources} originals (${m.ownFiles} own, packages: ${m.packages.map((p: { name: string }) => p.name).join(', ') || 'none'}), ${m.withText} with text`);
      out.push('Files:', ...x.files.slice(0, 40).map((f: { path: string; bytes: number; functions: number; modules: number; parsed: boolean; error?: string }) => `  ${f.path}  ${f.bytes.toLocaleString()} bytes  ${f.parsed ? `${f.functions} functions${f.modules ? `, ${f.modules} modules` : ''}` : `not parsed: ${f.error}`}`));
      for (const n2 of x.notes) out.push(`Note: ${n2}`);
      break;
    }
    case 'js-functions': for (const f of r.report.functions) out.push(`${f.name} (${f.file}:${f.line}, ${f.params} params)`, `  calls: ${f.calls.join(', ') || 'nothing'}`, `  called by: ${f.callers.map((c: { name: string; file: string; line: number }) => `${c.name} (${c.file}:${c.line})`).join(', ') || 'nothing found'}`); break;
    case 'js-modules': for (const f of r.report.files) { out.push(`${f.path}${f.bundler.length ? ` [${f.bundler.join(', ')}]` : ''}`); if (f.url) out.push(`  address ${f.url}`); for (const i of f.imports.slice(0, 50)) out.push(`  imports ${i.from}${i.names.length ? ` {${i.names.join(', ')}}` : ''}${i.dynamic ? ' (dynamic)' : ''}${i.require ? ' (require)' : ''}${i.resolved ? ` → ${i.resolved.url}${i.resolved.saved ? ` (saved as ${i.resolved.saved})` : ' (not saved)'}` : ''}`); const ex = [...f.exports.esm, ...f.exports.cjs]; if (ex.length) out.push(`  exports ${ex.join(', ')}`); for (const m of f.modules.slice(0, 200)) out.push(`  module ${m.id}${m.path ? ` ${m.path}` : ''}  ${m.bytes} bytes${m.requires.length ? `  requires ${m.requires.join(', ')}` : ''}`); } break;
    case 'js-restore': { const x = r.report; out.push(`Wrote ${x.written} file(s) to ${x.folder}: ${x.fromSourceMaps} from source maps, ${x.fromModuleTables} from module tables, ${x.scriptsAsIs} scripts as they are${x.missing ? `; ${x.missing} originals named without text` : ''}`, ...x.sample.map((p: string) => `  ${p}`)); for (const n2 of x.notes) out.push(`Note: ${n2}`); break; }
    case 'js-locate': { const x = r.report; if (x.generated) { out.push(`${x.source}:${x.line} is at:`, ...x.generated.map((g: { line: number; column: number }) => `  line ${g.line}, column ${g.column}`)); break; } if (!x.found) { out.push(x.note); break; } out.push(`${x.source}:${x.line}:${x.column}${x.name ? ` (${x.name})` : ''}  [map ${x.map}]`); for (const l of x.around ?? []) out.push(`${l.line === x.line ? '>' : ' '} ${String(l.line).padStart(5)}  ${l.text}`); break; }
    case 'js-compare': { const x = r.report; const d = (label: string, v: { added: string[]; removed: string[] }) => { if (v.added.length || v.removed.length) out.push(`${label}: +${v.added.length} −${v.removed.length}`, ...v.added.slice(0, 40).map((s) => `  + ${s}`), ...v.removed.slice(0, 40).map((s) => `  − ${s}`)); };
      out.push(x.summary); d('Files', x.files); for (const m of x.moved) out.push(`  moved ${m.from} → ${m.to}`); for (const m of x.renamed) out.push(`  renamed ${m.from} → ${m.to} (${Math.round(m.alike * 100)}% alike)`); out.push(`Changed files: ${x.changedFiles.length}`);
      for (const f of x.functionChanges.slice(0, 40)) { out.push(`  functions in ${f.file}:`); for (const n of f.added.slice(0, 15)) out.push(`    + ${n}`); for (const n of f.removed.slice(0, 15)) out.push(`    − ${n}`); for (const c of f.changed.slice(0, 15)) out.push(`    ~ ${c.name}: ${c.how.join('; ')}`); } for (const e of x.exports) out.push(`  exports of ${e.file}: ${e.added.map((s: string) => `+${s}`).concat(e.removed.map((s: string) => `−${s}`)).join(' ')}${e.moduleExports ? ` module.exports ${e.moduleExports[0]} → ${e.moduleExports[1]}` : ''}`);
      d('Network addresses', x.endpoints); d('Routes', x.routes); d('Build-time settings', x.env); d('npm packages', x.packages); d('WebMCP tools', x.webmcp); for (const l of x.libraries) out.push(`Library ${l.name}: ${l.from ?? '(none)'} → ${l.to ?? '(none)'}`); out.push(`Functions: ${x.functions.before} → ${x.functions.after}`); break; }
    case 'backend': out.push(r.report.markdown, '', `Saved: ${r.report.file}`); break;
    case 'captures': for (const c of r.report.captures) out.push(`  ${c.name}  ${c.startUrl}  ${c.pages} page(s)`); if (!r.report.captures.length) out.push('No saved website captures (the desktop app makes them).'); break;
    case 'capture-compare': {
      const x = r.report; const list = (label: string, v: string[]) => { if (v.length) out.push(`${label} (${v.length}):`, ...v.slice(0, 30).map((s) => `  ${s}`)); };
      const ch = (c: { what: string; before?: string; after?: string; added?: string[]; removed?: string[] }, pad = '  ') => { out.push(`${pad}${c.what}${c.before !== undefined ? `: "${c.before.slice(0, 100)}" → "${(c.after ?? '').slice(0, 100)}"` : ''}`); for (const s of (c.added ?? []).slice(0, 15)) out.push(`${pad}  + ${s.slice(0, 160)}`); for (const s of (c.removed ?? []).slice(0, 15)) out.push(`${pad}  − ${s.slice(0, 160)}`); };
      out.push(`A: ${x.a.startUrl} (${x.a.startedAt}, ${x.a.pages} pages)`, `B: ${x.b.startUrl} (${x.b.startedAt}, ${x.b.pages} pages)`, ...x.summary);
      list('Pages only in A', x.pages.onlyA); list('Pages only in B', x.pages.onlyB);
      for (const p of x.pages.changed) { out.push(`Page ${p.path}:`); for (const c of p.changes) ch(c, '  '); }
      list('New hosts', x.requests.hostsAdded); list('Hosts gone', x.requests.hostsRemoved); list('New requests', x.requests.added); list('Requests gone', x.requests.removed); list('Failing now', x.requests.failedNow);
      for (const c of x.requests.statusChanged) ch(c, '  answer '); for (const c of x.requests.sizeChanged) ch(c, '  size ');
      list('New scripts', x.scripts.added); list('Scripts gone', x.scripts.removed); for (const c of [...x.scripts.contentChanged, ...x.scripts.sourceMaps, ...x.scripts.newSecrets]) ch(c, '  script ');
      list('New cookies', x.cookies.added); list('Cookies gone', x.cookies.removed); for (const c of x.cookies.changed) ch(c, '  cookie '); list('New web fonts', x.fonts.added); list('Web fonts gone', x.fonts.removed);
      if (x.screenshots.length) out.push('Screenshots:'); for (const s of x.screenshots) out.push(`  ${s.page} ${s.view} ${s.kind}: ${s.report.identical ? 'identical' : `${s.report.changed + s.report.extra} px differ (${(s.report.changedRatioAll * 100).toFixed(2)}%), ${s.report.regions.length} area(s)${s.report.shift ? `, content from y=${s.report.shift.fromY} moved ${s.report.shift.dy} px` : ''} → ${s.diffFile}`}`);
      out.push(...x.notes, `Saved in ${x.folder}`); break;
    }
    case 'fn-compare': { const x = r.report; out.push(x.summary); for (const nn of x.notes) out.push(`Note: ${nn}`);
      for (const p of x.pairs) { const nm = p.old && p.new && p.old.name !== p.new.name ? `${p.old.name} → ${p.new.name}` : (p.new ?? p.old).name;
        out.push(`  ${p.status.padEnd(28)} ${nm}${p.similarity !== undefined && p.status === 'changed' ? `  (${Math.round(p.similarity * 100)}% alike, ${p.diff.sizeChange >= 0 ? '+' : ''}${p.diff.sizeChange} bytes)` : ''}${p.numbersOnly ? '  [numbers only]' : ''}${p.matchedBy && p.matchedBy !== 'name' ? `  [by ${p.matchedBy}]` : ''}`);
        if (p.diff) { for (const l of p.diff.removed.slice(0, 8)) out.push(`        - ${l}`); for (const l of p.diff.added.slice(0, 8)) out.push(`        + ${l}`); if (p.diff.callsAdded.length) out.push(`        calls now: ${p.diff.callsAdded.join(', ')}`); if (p.diff.callsRemoved.length) out.push(`        no longer calls: ${p.diff.callsRemoved.join(', ')}`); } }
      if (x.shown.of > x.shown.offset + x.shown.count) out.push(`… ${x.shown.of - x.shown.offset - x.shown.count} more (use --offset)`); break; }
    case 'bundle-export': { const x = r.report; out.push(`Bundle of ${x.site} (captured ${x.captured}): ${x.files} file(s), ${(x.bytes / 1048576).toFixed(1)} MB, ${x.tasks} rebuild task(s)${x.ledgers.length ? ` from ${x.ledgers.join(', ')}` : ''}`, `Folder: ${x.folder}`); if (x.zip) out.push(`ZIP:    ${x.zip}`); out.push('Play offline: python3 run.py   ·   check: python3 run.py --verify'); for (const n of x.notes) out.push(`Note: ${n}`); break; }
    case 'bundle-verify': { const x = r.report; out.push(x.verdict, `Site ${x.site} captured ${x.captured}; bundle made ${x.made}`); for (const f of x.missing) out.push(`  missing  ${f}`); for (const f of x.changed) out.push(`  changed  ${f}`); for (const f of x.extra.slice(0, 20)) out.push(`  extra    ${f}`); break; }
    case 'bundle-import': { const x = r.report; out.push(x.verdict, `Imported ${x.site} (captured ${x.captured}) as capture ${x.capture}`, `Folder: ${x.folder}`); if (x.ledgers.length) out.push(`Checklists: ${x.ledgers.join(', ')}`); break; }
    case 'bundles': for (const b of r.report.bundles) out.push(`  ${b.name}  ${b.site}  captured ${b.captured}  ${b.files} files, ${b.tasks} tasks`); if (!r.report.bundles.length) out.push('No bundles yet.'); break;
    case 'ledger-build': case 'ledger-check': case 'ledger-mark': case 'ledger-show': { const x = r.report; const c = x.coverage;
      if (x.name) out.push(`Ledger ${x.name}${x.source ? ` from ${x.source.label ?? x.source}` : ''}`); if (x.proven !== undefined && cmd === 'ledger-check') out.push(`This check: ${x.proven} proven, ${x.failed} not found${x.unknown ? `, ${x.unknown} not measured` : ''}`); if (x.changed) out.push(`Marked: ${x.changed.join(', ')}`);
      out.push(`${c.percent}% proven: ${c.proven} of ${c.inScope} in scope (${c.failed} failed, ${c.open} open, ${c.outOfScope} out of scope)`); for (const L of c.layers) out.push(`  ${L.layer.padEnd(17)} ${L.proven}/${L.total}${L.failed ? `  ${L.failed} failed` : ''}${L.open ? `  ${L.open} open` : ''}`);
      if (cmd === 'ledger-show') { for (const k of x.checks) out.push(`Check ${k.at.slice(0, 19)} against ${k.against}: ${k.proven} proven, ${k.failed} not found${k.unknown ? `, ${k.unknown} not measured` : ''}`); for (const e of x.expectations) out.push(`  ${e.id.padEnd(16)} ${e.status.padEnd(12)} ${e.layer}: ${e.what}${e.where ? `  [${e.where}]` : ''}${e.note ? `  — ${e.note}` : ''}`); }
      else for (const g of c.gaps.slice(0, 40)) out.push(`  ${g.id.padEnd(16)} ${g.status.padEnd(7)} ${g.layer}: ${g.what}${g.note ? `  — ${g.note}` : `  — needs ${g.needs}`}`);
      if (x.file) out.push(`Saved in ${x.file}`); break; }
    case 'ledgers': for (const l of r.report.ledgers) out.push(`  ${l.name}  ${l.percent}% (${l.proven}/${l.items})  from ${l.source}`); if (!r.report.ledgers.length) out.push('No rebuild ledgers yet.'); break;
    case 'ledger-claim': { const x = r.report; out.push(x.verdict, `Proven: ${x.coverage}%`); for (const p of x.problems.slice(0, 60)) out.push(`  ${p.id.padEnd(16)} ${p.what.slice(0, 90)}  — ${p.problem}`); break; }
    case 'js-runtimes': { const x = r.report; out.push(`${x.endpoint}${x.product ? `  ${x.product}` : ''}`); for (const t of x.targets) out.push(`  ${t.id}  ${t.type.padEnd(8)} ${t.title}  ${t.url}${t.attached ? '  (attached)' : ''}`); break; }
    case 'js-watch': { const x = r.report; out.push(...x.summary);
      for (const e of x.exceptions.slice(0, 20)) out.push(`  error ${(e.at / 1000).toFixed(1)} s: ${e.text.split('\n')[0].slice(0, 160)}${e.where ? `  (${e.where})` : ''}`);
      for (const l of x.console.filter((c: { at: number }) => c.at >= 0).slice(0, 30)) out.push(`  ${(l.at / 1000).toFixed(1).padStart(5)} s ${l.type.padEnd(8)} ${l.text.slice(0, 150)}`);
      for (const q of x.requests.slice(0, 40)) out.push(`  ${q.status ?? q.failed ?? '…'} ${q.method} ${q.url.slice(0, 150)}`);
      for (const ws of x.websockets) out.push(`  WebSocket ${ws.url}: ${ws.sent} sent, ${ws.received} received`);
      out.push('Scripts:', ...x.scripts.filter((s: { url: string }) => s.url && !/^(node:|internal\/)/.test(s.url)).slice(0, 60).map((s: { url: string; length: number; sha256?: string }) => `  ${s.url}  ${s.length} chars${s.sha256 ? `  ${s.sha256.slice(0, 12)}…` : ''}`));
      for (const c of (x.coverage ?? []).slice(0, 30)) out.push(`  ran ${c.ran}/${c.functions}  ${c.url}`);
      out.push(...x.notes, x.folder ? `Saved in ${x.folder}` : ''); break; }
    case 'js-watches': for (const w of r.report.watches) out.push(`  ${w.name}  ${w.target}  ${w.scripts} scripts, ${w.requests} requests`); if (!r.report.watches.length) out.push('No saved watches.'); break;
    case 'js-runtime-match': { const x = r.report; const t = x.totals; out.push(`${t.files} file(s): ${t.sameCode} same code, ${t.differentCode} different code, ${t.notLoaded} not loaded; ${t.onlyAtRuntime} only at runtime (${t.runtimeInternal} built-in not counted)`);
      for (const row of x.rows.filter((q: { status: string }) => q.status !== 'not loaded').slice(0, 60)) out.push(`  ${row.status.padEnd(14)} ${row.file}  ← ${row.runtimeUrl}`); for (const row of x.rows.filter((q: { status: string }) => q.status === 'not loaded').slice(0, 40)) out.push(`  not loaded     ${row.file}`); for (const o of x.onlyAtRuntime.slice(0, 40)) out.push(`  only running   ${o.url} (${o.length} chars)`); break; }
    case 'endpoints-compare': { const x = r.report; const t = x.totals; out.push(`From ${x.from}: ${t.static} address(es) in the code, ${t.confirmed} seen in use, ${t.staticOnly} not seen; ${t.observedOnly} request kind(s) not in the code (${t.pageAndFileLoads} page and file loads left out)`);
      for (const c of x.confirmed.slice(0, 40)) out.push(`  seen      ${c.static}  (${c.file}:${c.line})  ← ${c.seen.slice(0, 3).join(', ')}`); for (const c of x.staticOnly.slice(0, 40)) out.push(`  not seen  ${c.static}  (${c.file}:${c.line})`); for (const o of x.observedOnly.slice(0, 40)) out.push(`  not in code ×${o.count}  ${o.request}`); break; }
    case 'standin-build': case 'standin-start': { const x = r.report;
      if (x.url) out.push(`Stand-in ${x.id} answering at ${x.url}  (open ${x.openPage})`, x.note);
      out.push(`Site ${x.mainOrigin}${x.origins.length > 1 ? ` + ${x.origins.length - 1} other site(s): ${x.origins.slice(1, 8).join(', ')}` : ''}`, `${x.answers} recorded answers, ${x.routes} routes${x.withoutBody ? `, ${x.withoutBody} without body` : ''}${x.skipped ? `, ${x.skipped} not playable` : ''}`);
      out.push(`Kinds: ${x.kinds.slice(0, 10).map((k: { mime: string; count: number }) => `${k.mime} ${k.count}`).join(', ')}`);
      if (x.apiRoutes.length) out.push('Routes (API and non-GET):', ...x.apiRoutes.slice(0, 40).map((a: { method: string; origin: string; template: string; answers: number; statuses: Record<string, number> }) => `  ${a.method.padEnd(6)} ${a.origin}${a.template}  ×${a.answers}  ${Object.keys(a.statuses).join('/')}`));
      out.push(...x.notes, `Folder: ${x.folder}`); break; }
    case 'standin-show': for (const s of r.report.standins) { out.push(`${s.id} ${s.url} (${s.site}): ${s.answered} answered, ${s.unanswered} not answered`); for (const m of s.missing.slice(0, 30)) out.push(`  missing ×${m.count}  ${m.request}`); for (const l of s.requests.slice(0, 40)) out.push(`  ${l.time.slice(11, 19)} ${String(l.status)} ${l.method} ${l.path}  [${l.how}${l.answer !== undefined ? ` #${l.answer}` : ''}]`); } if (!r.report.standins.length) out.push('No stand-in is running.'); break;
    case 'standin-stop': for (const s of r.report.stopped) out.push(`Stopped ${s.id} ${s.url}: ${s.answered} answered, ${s.unanswered} not answered`); if (!r.report.stopped.length) out.push('No stand-in was running.'); break;
    case 'screenshot-compare': { const x = r.report; out.push(`${x.sizeA.join('×')} vs ${x.sizeB.join('×')}${x.identical ? ': pixel-identical' : `: ${x.changed + x.extra} pixels differ (${(x.changedRatioAll * 100).toFixed(3)}%)`}`); if (!x.identical) { out.push(`  mean change r ${x.meanDelta.r} g ${x.meanDelta.g} b ${x.meanDelta.b} a ${x.meanDelta.a}; largest r ${x.maxDelta.r} g ${x.maxDelta.g} b ${x.maxDelta.b} a ${x.maxDelta.a}`); if (x.changedBox) out.push(`  all changes inside x ${x.changedBox.x} y ${x.changedBox.y} ${x.changedBox.width}×${x.changedBox.height}`); for (const g of x.regions.slice(0, 12)) out.push(`  area x ${g.x} y ${g.y} ${g.width}×${g.height} (${g.pixels} px)`); if (x.shift) out.push(`  content from y=${x.shift.fromY} moved ${x.shift.dy > 0 ? 'down' : 'up'} ${Math.abs(x.shift.dy)} px (${x.shift.rowsMatched} rows match)`); out.push(`  difference picture: ${x.diffFile}`); } break; }
    case 'js-source-compare': for (const m of r.report) { out.push(`${m.map}: ${m.same} same, ${m.changed} changed, ${m.notInSource} shipped but not in the source, ${m.noText} without text, ${m.notShipped.length} source files not shipped`); for (const row of m.rows.filter((x: { status: string }) => x.status !== 'same').slice(0, 60)) out.push(`  ${row.status.padEnd(14)} ${row.shipped}${row.changedLines ? ` (${row.changedLines} lines)` : ''}`); for (const p of m.notShipped.slice(0, 30)) out.push(`  not shipped    ${p}`); } break;
    case 'ntfs': {
      const x = r.report;
      out.push(x.kind === 'image' ? `NTFS volume image · clusters ${x.boot.clusterSize} bytes · serial ${x.boot.serial}` : x.kind === 'mft' ? 'NTFS master file table ($MFT)' : 'NTFS change journal ($J)');
      if (x.mft) { out.push(`MFT: ${x.mft.records} records, ${x.mft.files} files, ${x.mft.deleted} deleted still listed${x.mft.unreadable ? `, ${x.mft.unreadable} unreadable` : ''}`); for (const h of x.mft.hiddenStreams) out.push(`  hidden stream: ${h.path}:${h.streams.map((s: { name: string; size: number }) => `${s.name} (${s.size})`).join(', ')}`); for (const h of x.mft.timesChanged) out.push(`  times changed? ${h.path}: shown ${h.shown}, recorded ${h.recorded}`); }
      if (x.journal) { const j = x.journal; out.push(`Journal: ${j.records} records (USN v${j.versions.join('/')}) ${j.from} – ${j.to}; ${j.created} created, ${j.deleted} deleted, ${j.renames.length} renamed`); out.push(`  changes: ${Object.entries(j.reasons).map(([k, v]) => `${k} ${v}`).join(', ')}`); for (const rn of j.renames.slice(0, 20)) out.push(`  ${rn.time}  ${rn.from} → ${rn.to}`); if (j.renamedTo.length) out.push(`  new extensions: ${j.renamedTo.map((e: { extension: string; count: number }) => `${e.extension} ×${e.count}`).join(', ')}`); out.push('  most changed:', ...j.busiest.slice(0, 8).map((b: { path: string; records: number }) => `    ${b.records}  ${b.path}`)); }
      for (const n2 of x.notes) out.push(`Note: ${n2}`);
      break;
    }
    case 'ntfs-files': { const x = r.report; out.push(`${x.total} record(s)`); out.push(...x.files.map((f: { record: number; path: string; folder: boolean; deleted: boolean; size?: number; streams: { name: string }[]; times: { created: string; modified: string } }) => `  ${String(f.record).padStart(7)}  ${f.deleted ? 'DELETED ' : ''}${f.path}${f.folder && f.path !== '\\' ? '\\' : ''}${f.streams.map((s) => ` :${s.name}`).join('')}  ${f.folder ? '' : `${f.size ?? '?'} bytes  `}created ${f.times.created}  modified ${f.times.modified}`)); break; }
    case 'ntfs-journal': { const x = r.report; out.push(`${x.total} record(s)`); out.push(...x.records.map((j: { time: string; usn: number; path: string; reasons: string[]; note?: string }) => `  ${j.time}  ${String(j.usn).padStart(10)}  ${j.path}  [${j.reasons.join(', ')}]${j.note ? `  (${j.note})` : ''}`)); break; }
    case 'logic': {
      const x = r.report;
      out.push(`${x.format} · ${x.channels.length} channels${x.rate ? ` · ${x.rate.toLocaleString()} samples/s` : ''} · ${x.seconds} s`);
      out.push(...x.channels.map((c: { name: string; edges: number; idle: number; frequency?: number }) => `  ${c.name.padEnd(12)} ${String(c.edges).padStart(7)} changes  rests ${c.idle ? 'high' : 'low'}${c.frequency && c.edges > 16 ? `  ~${Math.round(c.frequency)} Hz` : ''}`));
      for (const g of x.guesses) out.push(`Looks like ${g.decoder.toUpperCase()}: ${Object.entries(g.channels).map(([k, v]) => `${k}=${v}`).join(',')} — ${g.why}`);
      if (x.sigrok.note) out.push(`sigrok-cli: ${x.sigrok.note}`);
      for (const n2 of x.notes) out.push(`Note: ${n2}`);
      break;
    }
    case 'logic-decode': {
      const x = r.report;
      if (x.lines) { out.push(`sigrok-cli ${x.stack}: ${x.total} line(s)`, ...x.lines.slice(0, 500)); break; }
      out.push(`${x.decoder.toUpperCase()}${x.baud ? ` ${x.baud} baud ${x.settings}` : ''}${x.mode !== undefined ? ` mode ${x.mode}` : ''}: ${x.total} frame(s)${x.errors ? `, ${x.errors} with errors` : ''}`);
      if (x.text !== undefined) out.push(`Text: ${JSON.stringify(x.text)}`);
      out.push(...x.frames.map((f: { time: number; text: string; error?: string }) => `  ${(f.time * 1000).toFixed(4)} ms  ${f.text}${f.error ? `  (${f.error})` : ''}`));
      break;
    }
    case 'logic-decoders': { const x = r.report; out.push('File Lens:', ...x.own.map((d: { id: string; name: string }) => `  ${d.id}  ${d.name}`)); if (x.sigrok?.decoders) out.push('sigrok-cli:', ...x.sigrok.decoders.map((d: { id: string; name: string }) => `  ${d.id}  ${d.name}`)); else if (x.sigrok?.help) out.push(x.sigrok.help); if (x.sigrokNote) out.push(`sigrok-cli: ${x.sigrokNote}`); break; }
    case 'radio': {
      const x = r.report;
      out.push(`${x.format} at ${x.rate.toLocaleString()} samples/s${x.centerHz ? `, ${(x.centerHz / 1e6).toFixed(3)} MHz` : ''} (from the ${x.from}) · ${x.seconds.toFixed(3)} s · ${x.snrDb} dB above noise · ${x.bursts.length} burst(s)`);
      for (const b of x.bursts.slice(0, 40)) out.push(`  #${b.n} at ${(b.start * 1000).toFixed(1)} ms, ${(b.length * 1000).toFixed(1)} ms, ${b.pulses} pulses; pulses ${b.pulseWidths.map((c: { us: number; count: number }) => `${c.us}µs×${c.count}`).join(' ')}; gaps ${b.gapWidths.slice(0, 4).map((c: { us: number; count: number }) => `${c.us}µs×${c.count}`).join(' ')}${b.coding ? `; ${b.coding} ${[...new Set(b.rows ?? [])].join(' ')}` : ''}${b.flex ? `\n      flex: ${b.flex}` : ''}`);
      if (x.rtl433) out.push(`rtl_433 (${x.rtl433.version}): ${x.rtl433.messages.length} message(s)`, ...x.rtl433.messages.slice(0, 30).map((m: { time?: number; model: string; protocol?: number; fields: Record<string, unknown> }) => `  ${m.time ?? '?'} s  ${m.model}${m.protocol ? ` [${m.protocol}]` : ''}  ${Object.entries(m.fields).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' ')}`));
      if (x.rtl433Note) out.push(`rtl_433: ${x.rtl433Note}`);
      for (const n2 of [...x.infoNotes, ...x.notes]) out.push(`Note: ${n2}`);
      break;
    }
    case 'radio-decode': { const x = r.report; out.push(`${x.messages.length} message(s) · ${x.version} · rtl_433 ${x.args}`, ...x.messages.map((m: { time?: number; model: string; protocol?: number; fields: Record<string, unknown> }) => `  ${m.time ?? '?'} s  ${m.model}${m.protocol ? ` [${m.protocol}]` : ''}  ${Object.entries(m.fields).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' ')}`)); if (x.analysis) out.push(x.analysis); break; }
    case 'radio-decoders': { const x = r.report; out.push(`${x.decoders.length} of ${x.total} decoders (* = only when asked for)`, ...x.decoders.map((d: { n: number; name: string; byDefault: boolean }) => `  [${d.n}]${d.byDefault ? ' ' : '*'} ${d.name}`)); break; }
    case 'webrec': {
      const x = r.report;
      out.push(`${x.format}${x.version ? ` (${x.version})` : ''}${x.creator ? ` · ${x.creator}` : ''}${x.browser ? ` · ${x.browser}` : ''} · ${x.requests} requests · ${x.hosts.length} hosts${x.from ? ` · ${x.from} → ${x.to}` : ''}`);
      out.push(`Answers: ${Object.entries(x.statuses).map(([k, v]) => `${k} ${v}`).join(' · ')}   Kinds: ${Object.entries(x.kinds).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
      out.push('Hosts:', ...x.hosts.slice(0, 20).map((h: { host: string; requests: number; ips: string[] }) => `  ${h.host}  ${h.requests}${h.ips.length ? `  ${h.ips.join(' ')}` : ''}`));
      const api = x.api.filter((a2: { kind: string }) => a2.kind === 'api');
      if (api.length) out.push('API surface:', ...api.slice(0, 60).map((a2: { method: string; origin: string; template: string; count: number; statuses: Record<string, number>; queryKeys: string[]; requestOutline?: string; responseOutline?: string }) => `  ${a2.method} ${a2.origin}${a2.template}  ×${a2.count}  [${Object.entries(a2.statuses).map(([k, v]) => `${k}×${v}`).join(' ')}]${a2.queryKeys.length ? `  ?${a2.queryKeys.join('&')}` : ''}${a2.requestOutline ? `  sends ${a2.requestOutline}` : ''}${a2.responseOutline ? `  gets ${a2.responseOutline}` : ''}`));
      for (const a2 of x.auth) out.push(`Credentials: ${a2.host} ${a2.header}: ${a2.value}`);
      if (x.cookies.length) out.push(`Cookies set: ${[...new Set(x.cookies.map((c: { name: string; host: string }) => `${c.name}@${c.host}`))].join(', ')}`);
      for (const f of x.failed.slice(0, 10)) out.push(`Failed: ${f.url}: ${f.error}`);
      if (x.processes.length) out.push(`Programs: ${x.processes.join(', ')}`);
      for (const c of x.quic ?? []) out.push(`QUIC ${c.odcid ?? c.n} (${c.vantage ?? '?'}) ${c.remote ?? ''} ${c.version ?? ''} ${c.alpn ?? ''}: sent ${c.packetsSent}, received ${c.packetsReceived}, lost ${c.lost}, ${c.requests} requests${c.closed ? `, closed ${c.closed}` : ''}`);
      if (x.actions) out.push('Actions:', ...x.actions.map((a2: { title: string; time?: number; error?: string; params: string }) => `  ${a2.title}${a2.params ? ` (${a2.params})` : ''}  ${a2.time !== undefined ? `${Math.round(a2.time)} ms` : ''}${a2.error ? `  FAILED: ${a2.error}` : ''}`));
      if (x.console?.length) out.push('Console:', ...x.console.slice(0, 30).map((c: { type: string; text: string }) => `  [${c.type}] ${c.text}`));
      for (const n2 of x.notes) out.push(`Note: ${n2}`);
      break;
    }
    case 'webrec-requests': { const x = r.report; out.push(`${x.matched} of ${x.total} request(s)`, ...x.requests.map((q: { n: number; method: string; url: string; status?: number; error?: string; size?: number; time?: number }) => `  ${String(q.n).padStart(4)}  ${q.method.padEnd(6)} ${String(q.status ?? (q.error ? 'fail' : '')).padEnd(4)} ${q.url}${q.size !== undefined ? `  ${q.size} B` : ''}${q.time !== undefined ? `  ${q.time} ms` : ''}`)); break; }
    case 'webrec-request': {
      const x = r.report;
      out.push(`${x.method} ${x.url}`, `${x.status ?? ''} ${x.statusText ?? ''}${x.error ? ` ${x.error}` : ''} · ${x.httpVersion ?? ''} · ${x.time ?? '?'} ms · from ${x.source}`);
      if (x.timings) out.push(`Timings: ${Object.entries(x.timings).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
      out.push('Request headers:', ...x.requestHeaders.map(([k, v]: string[]) => `  ${k}: ${v}`));
      if (x.requestBody) out.push(`Request body (${x.requestBody.size} B${x.requestBody.mime ? `, ${x.requestBody.mime}` : ''}):`, x.requestBody.content);
      out.push('Response headers:', ...x.responseHeaders.map(([k, v]: string[]) => `  ${k}: ${v}`));
      if (x.responseBody) out.push(`Response body (${x.responseBody.size} B${x.responseBody.wireSize !== undefined ? `, ${x.responseBody.wireSize} B as sent` : ''}${x.responseBody.mime ? `, ${x.responseBody.mime}` : ''}):`, ...(x.responseBody.note ? [`  ${x.responseBody.note}`] : []), x.responseBody.content);
      break;
    }
    case 'sqlite': {
      const x = r.report, h = x.header;
      out.push(`SQLite ${h.sqliteVersion} · ${h.pageCount} pages × ${h.pageSize} B · ${h.encoding} · changed ${h.changeCounter} times${h.userVersion ? ` · user_version ${h.userVersion}` : ''}${h.application ? ` · ${h.application}` : ''} · ${h.freelistCount} free pages`);
      if (x.wal) out.push(`-wal: ${x.wal.frames} frames, ${x.wal.committedFrames} committed (${x.wal.commits} transactions), ${x.wal.pages.length} newer pages${x.usingWal ? ' — applied' : ''}`, ...x.wal.notes.map((n2: string) => `  ${n2}`));
      out.push('Tables:', ...x.tables.map((t: { name: string; rows: number; columns: string[]; withoutRowid: boolean }) => `  ${t.name}  ${t.rows.toLocaleString()} rows  (${t.columns.join(', ')})${t.withoutRowid ? ' WITHOUT ROWID' : ''}`));
      const other = x.schema.filter((s: { type: string }) => s.type !== 'table');
      if (other.length) out.push('Also:', ...other.map((s: { type: string; name: string; table: string }) => `  ${s.type} ${s.name}${s.table !== s.name ? ` on ${s.table}` : ''}`));
      out.push(`Deleted rows still readable: ${x.deletedRowsReadable}`);
      for (const n2 of x.notes) out.push(`Note: ${n2}`);
      break;
    }
    case 'sqlite-rows': { const x = r.report; out.push(`${x.table}: ${x.shown} of ${x.matched} row(s) (table has ${x.total})${x.usingWal ? ' · with -wal changes' : ''}`, `  ${x.withoutRowid ? '' : 'rowid | '}${x.columns.join(' | ')}`, ...x.rows.map((row: { rowid?: string; values: Record<string, string> }) => `  ${row.rowid !== undefined ? `${row.rowid} | ` : ''}${Object.values(row.values).join(' | ')}`)); break; }
    case 'sqlite-deleted': { const x = r.report; out.push(`${x.freePages} free pages (${x.trunkPages} list pages); ${x.rows.length} deleted row(s) readable`, ...x.rows.map((row: { page: number; rowid: string; likelyTable?: string; values: string[] }) => `  page ${row.page} rowid ${row.rowid}${row.likelyTable ? ` (likely ${row.likelyTable})` : ''}: ${row.values.join(' | ')}`), x.note); break; }
    case 'pcap-packets': out.push(`${r.report.matched} matching packet(s)`, ...r.report.packets.map((p: { n: number; time: string; src?: string; dst?: string; len: number; info: string; flow?: number }) => `  ${String(p.n).padStart(6)} ${p.time.slice(11)} ${(p.src ?? '').padEnd(16)} → ${(p.dst ?? '').padEnd(16)} ${String(p.len).padStart(5)}  ${p.info}${p.flow ? `  (#${p.flow})` : ''}`)); break;
    case 'pcap-fields': out.push(`${r.report.shown} of ${r.report.matched} row(s) · ${r.report.tshark}`, `  frame\t${r.report.fields.join('\t')}`, ...r.report.rows.map((x: { frame: number; values: Record<string, string[]> }) => `  ${x.frame}\t${r.report.fields.map((f: string) => x.values[f].join(' ')).join('\t')}`)); break;
    case 'tshark-fields': out.push(`${r.report.shown} of ${r.report.total} ${r.report.kind}`, ...r.report.items.map((x: { name: string; field?: string; filter?: string; type?: string; description?: string }) => `  ${(x.field ?? x.filter ?? '').padEnd(48)} ${x.name}${x.type ? ` (${x.type})` : ''}`)); break;
    case 'tshark': { const x = r.report; out.push(`tshark: ${x.tshark ?? 'not installed'}${x.tsharkVersion ? ` — ${x.tsharkVersion}` : ''}`, `capinfos: ${x.capinfos ?? 'not installed'}${x.capinfosVersion ? ` — ${x.capinfosVersion}` : ''}`, `Runs in: ${x.sandbox}`); if (x.note) out.push(x.note); break; }
    case 'ui-apps': out.push(...r.report.apps.map((x: { name: string; pid: number; windows: number }) => `  ${String(x.pid).padStart(7)}  ${x.name}  (${x.windows} window${x.windows === 1 ? '' : 's'})`)); break;
    case 'ui-tree': out.push(r.report.text || 'No windows (the program may not answer the accessibility interface).', ...r.report.pictures.map((p: { file: string; title: string }) => `Picture: ${p.file} (${p.title})`)); break;
    case 'walkthrough': case 'walkthrough-show': {
      const x = r.report;
      out.push(`Walkthrough ${x.id}: ${x.program} ${x.args.join(' ')}`.trimEnd(), `  ${x.stillRunning ? 'still running at the end (stopped)' : x.signal ? `killed by ${x.signal}` : `exit code ${x.exitCode}`} · ${x.sandbox.join(' · ')}`);
      if (x.note) out.push(`  ${x.note}`);
      x.steps.forEach((s: { result: { ok: boolean; seconds: number; note?: string; path?: string } } & Record<string, unknown>, i: number) => out.push(`  ${s.result.ok ? '✓' : '✗'} ${i + 1}. ${JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'result')))}${s.result.path ? ` → #${s.result.path}` : ''}${s.result.note ? ` — ${s.result.note}` : ''}`));
      out.push('What changed:', ...(x.changes.length ? x.changes.map((c: { kind: string; role: string; name: string; what?: string; inside?: number }) => `  ${c.kind}: ${c.role}${c.name ? ` "${c.name}"` : ''}${c.inside ? ` (and ${c.inside} part${c.inside === 1 ? '' : 's'} inside)` : ''}${c.what ? ` — ${c.what}` : ''}`) : ['  nothing']));
      out.push('Windows at the end:', ...String(x.after).split('\n').map((l: string) => `  ${l}`));
      for (const f of x.files) out.push(`  file ${f.change}: ${f.path}${f.size !== undefined ? ` (${f.size} bytes)` : ''}`);
      if (x.output?.trim()) out.push('Program output:', ...x.output.trimEnd().split('\n').slice(-40).map((l: string) => `  │ ${l}`));
      out.push(`Pictures: ${x.pictures.map((p: { file: string }) => p.file).join(', ') || 'none'}`, `Saved in ${x.dir}`);
      break;
    }
    case 'walkthroughs': out.push(...r.report.walkthroughs.map((x: { id: string; steps: number; stepsFailed: number; changes: number; pictures: number; files: number }) => `  ${x.id}  ${x.steps} steps${x.stepsFailed ? ` (${x.stepsFailed} failed)` : ''}  ${x.changes} window changes  ${x.pictures} pictures  ${x.files} files`)); break;
    case 'walkthrough-compare': {
      const x = r.report;
      out.push(`A ${x.a.id}`, `B ${x.b.id}`, x.same ? 'They behaved the same.' : 'Differences:', ...x.differences.map((d: string) => `  • ${d}`));
      for (const s of x.steps) out.push(`  step ${s.step}: A ${s.a} | B ${s.b}`);
      for (const c of x.windows) out.push(`  window ${c.kind === 'appeared' ? 'only in B' : c.kind === 'gone' ? 'only in A' : 'differs'}: ${c.role}${c.name ? ` "${c.name}"` : ''}${c.what ? ` — ${c.what}` : ''}`);
      for (const k of ['onlyA', 'onlyB', 'differentContent'] as const) for (const f of x.files[k]) out.push(`  file ${k === 'onlyA' ? 'only in A' : k === 'onlyB' ? 'only in B' : 'differs'}: ${f}`);
      break;
    }
    case 'rzdbg': {
      const x = r.report;
      out.push(`Session ${x.session}: ${x.state}${x.stop ? ` (${x.stop.reason}${x.stop.signal ? ` ${x.stop.signal}` : ''}${x.stop.exitCode !== undefined ? `, exit code ${x.stop.exitCode}` : ''})` : ''}`);
      if (x.stop?.address) out.push(`  at ${x.stop.function ?? '?'} ${x.stop.address}${x.stop.fileAddress ? ` (Code view ${x.stop.fileAddress})` : ''}`);
      for (const f of x.backtrace ?? []) out.push(`  #${f.level} ${f.function ?? '?'} ${f.fileAddress ?? f.address}${f.library ? ` (${f.library.split('/').pop()})` : ''}`);
      for (const line of x.scriptOutput ?? []) out.push(line);
      if (x.programOutput) out.push('Program output:', x.programOutput.trimEnd());
      break;
    }
    case 'crash': {
      const x = r.report;
      out.push(x.summary, `Program: ${x.executable ?? '?'}  (${x.process.args ?? ''})`);
      for (const t of x.threads) {
        out.push(`Thread ${t.tid}:`);
        t.frames.forEach((f: { pc: string; symbol?: string; module?: string; how: string }, k: number) => out.push(`  #${k} ${f.pc} ${f.symbol ?? '?'} (${f.module?.split('/').pop() ?? '?'}) [${f.how}]`));
        if (t.stopReason) out.push(`  (${t.stopReason})`);
      }
      out.push(...x.notes);
      break;
    }
    case 'fwextract': {
      const x = r.report;
      out.push(`${x.parts.length} parts written to ${x.outDir} (${x.bytesWritten.toLocaleString()} bytes); see MAP.txt there`);
      for (const p of x.parts) out.push(`  ${p.path.slice(x.outDir.length + 1)}  ${p.size.toLocaleString()} bytes  ${p.what}${p.unpacked ? '  (unpacked)' : ''}${p.files !== undefined ? `  (${p.files} files)` : ''}${p.note ? `  [${p.note}]` : ''}`);
      out.push(...x.notes);
      break;
    }
    case 'fwmap': {
      const x = r.report;
      out.push(`Firmware map: ${x.size.toLocaleString()} bytes${x.unpackedFrom ? ` (unpacked from ${x.unpackedFrom})` : ''}, ${x.regionCount} regions`);
      for (const g of x.regions) out.push(`${'  '.repeat(g.depth ?? 0)}0x${g.offset.toString(16).padStart(8, '0')} ${g.size !== undefined ? String(g.size).padStart(10) : '         ?'}  ${g.label} [${g.confidence}]${g.details.length ? '  ' + g.details.map(([k, v]: [string, string]) => `${k}: ${v}`).join('; ').slice(0, 300) : ''}`);
      if (x.arch.length) out.push('CPU: ' + x.arch.map((a: { arch: string; evidence: string }) => `${a.arch} (${a.evidence})`).join('; '));
      for (const s of x.strings) out.push(`${s.kind}: ${s.text}  @${s.offset}`);
      out.push(...x.notes);
      break;
    }
    case 'dtb': {
      const x = r.report; const s = x.summary;
      out.push(`Device tree${x.overlay ? ' overlay' : ''} v${x.header.version}: ${x.nodes} nodes, ${x.properties} properties, ${x.labels} labels`);
      if (s.model) out.push(`  board: ${s.model} (${s.compatible ?? ''})`);
      if (s.cpus.length) out.push(`  CPUs: ${s.cpus.length} × ${[...new Set(s.cpus.map((c: { compatible?: string }) => c.compatible))].join(', ')}`);
      if (s.bootargs) out.push(`  bootargs: ${s.bootargs}`);
      if (s.devices.length) out.push(`  devices: ${s.devices.length} (${s.devices.filter((d: { status: string }) => d.status === 'okay').length} enabled)`);
      for (const f of s.fragments) out.push(`  ${f.name} -> ${f.target}${f.props.length ? ' sets ' + f.props.join(', ') : ''}${f.nodes.length ? ' adds ' + f.nodes.join(', ') : ''}`);
      if (s.overrides.length) out.push(`  parameters: ${s.overrides.join(', ')}`);
      out.push(`Source (${x.shownLines} of ${x.sourceLines} lines):`, x.source);
      break;
    }
    case 'kernel': {
      const x = r.report;
      out.push(`${x.format}${x.arch ? ' for ' + x.arch : ''}${x.compression && !x.format.includes('compressed') ? `, ${x.compression}-compressed` : ''}`);
      for (const [k, v] of x.facts) out.push(`  ${k}: ${v}`);
      if (x.banner) out.push(`Banner: ${x.banner.text}`, `  version ${x.banner.version}; built ${x.banner.date ?? '?'} by ${x.banner.builder ?? '?'}`, `  compiler: ${x.banner.compiler ?? '?'}`, `  linker: ${x.banner.linker ?? '?'}`);
      if (x.config) {
        out.push(`Config (${x.config.source})${x.config.header ? ' ' + x.config.header : ''}: ${x.config.counts.y} built in, ${x.config.counts.m} modules, ${x.config.counts.off} off, ${x.config.counts.value} values`);
        out.push(...x.config.security.map((s: { good: boolean; label: string; option: string; value: string }) => `  ${s.good ? 'ok ' : '!! '} ${s.label}: ${s.option}=${s.value}`));
        out.push(`Options (${x.config.options.length} of ${x.config.optionCount}):`, ...x.config.options.map(([k, v]: [string, string]) => `  ${k}=${v}`));
      }
      out.push(...x.notes);
      break;
    }
    case 'kmod': {
      const x = r.report;
      out.push(`Kernel module ${x.name ?? ''}${x.description ? ': ' + x.description : ''}`, `  vermagic: ${x.vermagic ?? '?'}`, `  licence: ${x.license ?? '?'}; authors: ${x.authors.join('; ') || '-'}`, `  depends: ${x.depends.join(', ') || '-'}; namespaces: ${x.importNs.join(', ') || '-'}`, `  init/exit: ${x.init ?? '-'} / ${x.exit ?? '-'}`);
      out.push(x.signature ? `  signed: ${x.signature.idType} ${x.signature.hash ?? ''} by "${x.signature.signer ?? '?'}" key ${x.signature.keyId ?? '?'}` : '  not signed');
      if (x.params.length) out.push(`Parameters (${x.params.length}):`, ...x.params.map((p: { name: string; type?: string; description?: string }) => `  ${p.name} (${p.type ?? '?'}) ${p.description ?? ''}`));
      if (x.firmware.length) out.push(`Firmware: ${x.firmware.join(', ')}`);
      out.push(`Exports (${x.counts.exports}):`, ...x.exports.map((e: { name: string; gpl: boolean; crc?: string; namespace?: string }) => `  ${e.name}${e.gpl ? ' [GPL]' : ''} ${e.crc ?? ''}${e.namespace ? ' ns=' + e.namespace : ''}`));
      out.push(`Imports (${x.counts.imports}):`, ...x.imports.map((e: { name: string; crc: string }) => `  ${e.name} ${e.crc}`));
      out.push(`Device ids (${x.counts.aliases}):`, ...x.aliases.map((e: { alias: string; meaning: string }) => `  ${e.meaning}    ${e.alias}`));
      break;
    }
    case 'elfnotes': {
      const x = r.report;
      out.push(`Notes (${x.notes.length}):`, ...x.notes.map((n: { owner: string; typeName: string; text: string }) => `  ${n.owner} ${n.typeName}: ${n.text}`));
      const u = x.unwind;
      if (u) {
        out.push(`Unwind: ${u.fdeCount} function ranges${u.hdr ? `; .eh_frame_hdr ${u.hdr.entries} entries, ${u.hdr.matches} match, ${u.hdr.sorted ? 'sorted' : 'not sorted'}` : ''}; ${u.covered.withUnwind}/${u.covered.functions} named functions covered`);
        out.push(...u.fdes.map((f: { start: number; end: number; name?: string; lsda?: number }) => `  0x${f.start.toString(16)}-0x${f.end.toString(16)}  ${f.name ?? '(no symbol)'}${f.lsda ? '  LSDA 0x' + f.lsda.toString(16) : ''}`));
        out.push(...u.notes);
      }
      break;
    }
    case 'model': {
      const x = r.report;
      out.push(`${x.format}${x.version ? ' v' + x.version : ''}${x.architecture ? ' · ' + x.architecture : ''} · ${x.tensorCount} tensors`);
      for (const [k, v] of x.summary) out.push(`  ${k}: ${v}`);
      if (x.byType.length) out.push('Types: ' + x.byType.map((t: { type: string; tensors: number; bytes: number }) => `${t.type} ×${t.tensors} (${t.bytes.toLocaleString()} bytes)`).join(', '));
      if (x.tokenizer) out.push(`Tokenizer: ${x.tokenizer.model ?? ''} ${x.tokenizer.tokens ?? '?'} tokens; ${x.tokenizer.special.map(([a, b]: [string, string]) => `${a} ${b}`).join(', ')}${x.tokenizer.chatTemplate ? '; chat template ' + x.tokenizer.chatTemplate.length + ' characters' : ''}`);
      for (const c of x.checks) out.push(`${c.ok ? '✓' : '✗'} ${c.text}`);
      out.push(`Tensors (${x.matching} of ${x.tensorCount}):`, ...x.tensors.map((t: { name: string; shape: number[]; type: string; bytes?: number; file?: string }) => `  ${t.name}  [${t.shape.join('×')}]  ${t.type}  ${t.bytes ?? '?'} bytes${t.file ? '  ' + t.file : ''}`));
      out.push(...x.notes);
      break;
    }
    case 'gpu': {
      const x = r.report;
      out.push(`${x.container} · ${x.vendors.join(' + ') || 'no GPU code'} · ${x.kernelCount} kernels in ${x.objects.length} code objects`);
      if (x.targets.length) out.push(`Targets: ${x.targets.join(' ')}`);
      for (const g of x.regions) out.push(`  ${g.where} @${g.offset}: ${g.format}`);
      out.push(`Kernels (${x.matching} of ${x.kernelCount}):`);
      for (const k of x.kernels) {
        const b = k.builds.find((y: { codeBytes?: number }) => y.codeBytes !== undefined) ?? k.builds[0];
        const res = b ? (k.vendor === 'amd' ? `sgpr ${b.sgprs} vgpr ${b.vgprs}` : `regs ${b.registers ?? '?'}`) + ` shared ${b.sharedBytes ?? 0} @${b.target}` : '';
        out.push(`  ${k.demangled}  [${k.params.filter((p: { hidden?: boolean }) => !p.hidden).length} params · ${k.builds.length} builds · ${res}]`);
      }
      if (x.ptxText) out.push('', x.ptxText);
      out.push(...x.notes);
      break;
    }
    case 'jsc': {
      const x = r.report;
      const hx = (n: number) => '0x' + n.toString(16).padStart(8, '0');
      if (x.url) out.push(`Chromium cache entry for ${x.url}`);
      out.push(`V8 code cache · source ${x.sourceLength} characters${x.wrapped ? ' (function body)' : ''}${x.module ? ' (module)' : ''} · payload ${x.payloadLength} bytes · header ${x.headerBytes} bytes`);
      out.push(x.version?.length ? x.version.map((v: { v8: string; usedBy: string }) => `Made by V8 ${v.v8}: ${v.usedBy}`).join('\n') : `V8 version not identified (hash ${hx(x.versionHash)})`);
      out.push(`Magic ${hx(x.magic)} (${x.externalReferences} external references) · flags hash ${hx(x.flagHash)}${x.readOnlyChecksum !== undefined ? ` · read-only snapshot ${hx(x.readOnlyChecksum)}` : ''}`);
      if (x.secrets.length) out.push('Possible secrets:', ...x.secrets.map((s: { label: string; match: string }) => `  ${s.label}: ${s.match}`));
      out.push(`Strings (${x.matching} of ${x.stringCount}):`, ...x.strings.map((s: { offset: number; kind: string; text: string }) => `  ${String(s.offset).padStart(7)}  ${s.kind.padEnd(4)}  ${s.text}`));
      break;
    }
    case 'bpf': {
      const x = r.report;
      out.push(`${x.kind === 'solana' ? 'Solana program' : 'Linux kernel eBPF object'} · ${x.version} (${x.versionNote}) · ${x.instructionCount} instructions · ${x.functions.length} functions${x.framework ? ` · ${x.framework}` : ''}`);
      if (x.instructionNames.length) out.push(`Instructions it handles (${x.instructionNames.length}): ${x.instructionNames.join(', ')}`);
      out.push(`${x.kind === 'solana' ? 'Syscalls' : 'Helpers'}:`, ...x.syscalls.map((s: { name: string; calls: number; what?: string }) => `  ${s.name.padEnd(34)} ${String(s.calls).padStart(4)}  ${s.what ?? ''}`));
      if (x.securityTxt) out.push('security.txt:', ...Object.entries(x.securityTxt as Record<string, string>).map(([k, v]) => `  ${k}: ${v}`));
      if (x.crates.length) out.push(`Crates: ${x.crates.map((c: { name: string; version: string }) => `${c.name} ${c.version}`).join(', ')}`);
      if (x.errors.length) out.push(`Error messages (${x.errors.length}):`, ...x.errors.map((e: string) => `  ${e}`));
      if (x.panicLocations.length) out.push(`Panic locations (${x.panicLocations.length}):`, ...x.panicLocations.map((p: { file: string; line: number; column: number }) => `  ${p.file}:${p.line}:${p.column}`));
      if (x.programSections.length) out.push(`Program sections: ${x.programSections.join(', ')}${x.license ? ` · license ${x.license}` : ''}`);
      if (r.listing) out.push(...r.listing);
      break;
    }
    case 'evm': {
      const x = r.report;
      out.push(`EVM ${x.library ? 'library, ' : ''}${x.kind} · ${x.bytes} bytes · ${x.metadata?.compiler ?? 'compiler not recorded'}${x.metadata?.ipfs ? ` · ipfs ${x.metadata.ipfs}` : ''}${x.metadata?.swarm ? ` · swarm ${x.metadata.swarm}` : ''}`);
      out.push(`Public functions (${x.functions.length})${x.rejectsPaymentsEverywhere ? ', none accepts payments' : ''}:`, ...x.functions.map((f: { selector: string; target: number; name?: string; payable?: boolean }) => `  0x${f.selector}  @${String(f.target).padEnd(6)} ${f.payable ? 'payable ' : '        '}${f.name ?? ''}`));
      if (x.events.length) out.push('Events:', ...x.events.map((e: { name?: string }) => `  ${e.name}`));
      if (x.callsOut.length) out.push('Calls on other contracts:', ...x.callsOut.map((c: { name?: string }) => `  ${c.name}`));
      if (x.features.length) out.push(`Uses: ${x.features.join('; ')}`);
      if (r.listing) out.push(...r.listing);
      break;
    }
    case 'beam': {
      if (r.kind === 'folder') { out.push(`${r.modules.length} modules`, ...r.modules.slice(0, 200).map((m: { module?: string; language: string; exports: number; callsInto: number; behaviours: string[]; error?: string }) => `  ${(m.module ?? '?').padEnd(48)} ${m.language.padEnd(7)} ${String(m.exports).padStart(4)} exports, calls ${m.callsInto} modules${m.behaviours.length ? ` · ${m.behaviours.join(', ')}` : ''}${m.error ? ` · ${m.error}` : ''}`)); break; }
      const x = r.report;
      out.push(`${x.language} module ${x.module}${x.compilerVersion ? ` · compiler ${x.compilerVersion}` : ''}${x.source ? ` · from ${x.source}` : ''}`);
      if (x.behaviours.length) out.push(`Behaviours: ${x.behaviours.join(', ')}`);
      if (x.debugInfo) out.push(`Debug info: ${x.debugInfo}`);
      out.push(`Exports (${x.exports.length}): ${x.exports.map((e: { name: string; arity: number }) => `${e.name}/${e.arity}`).join(', ')}`);
      out.push(`Local functions: ${x.locals.length} · lambdas ${x.lambdas} · literals ${x.literals ?? 0} · atoms ${x.atoms}`);
      const mods = [...new Set(x.imports.map((i: { module: string }) => i.module))];
      out.push(`Calls into ${mods.length} modules: ${mods.join(', ')}`);
      out.push(`Chunks: ${x.chunks.map((c: { id: string; size: number }) => `${c.id} ${c.size}`).join(', ')}`);
      if (x.error) out.push(`Note: ${x.error}`);
      break;
    }
    case 'flutter': {
      const one = (x: { machine: string; bits: number; versionHash?: string; features: string[]; buildId?: string }) => `${x.machine} ${x.bits}-bit · snapshot hash ${x.versionHash ?? '?'} · ${x.features.join(' ')}`;
      const pk = r.kind === 'apk' ? r.app : r.aot;
      if (r.kind === 'apk') {
        const e = r.app.abis.find((a: { engine?: { dartVersion?: string } }) => a.engine?.dartVersion)?.engine;
        out.push(`Flutter app · Dart ${e?.dartVersion ?? '?'}${e?.built ? ` (built ${e.built})` : ''}${r.app.ownPackage ? ` · own package ${r.app.ownPackage}` : ''}`);
        for (const a of r.app.abis) out.push(`${a.abi}:`, ...(a.libapp ? [`  libapp.so ${a.libapp.size} bytes sha256 ${a.libapp.sha256}`] : []), ...(a.aot ? [`  ${one(a.aot)}`] : []), ...(a.libflutter ? [`  libflutter.so ${a.libflutter.size} bytes${a.engine?.buildId ? ` build id ${a.engine.buildId}` : ''}`] : []));
      } else out.push(`Dart AOT snapshot · ${one(r.aot)}${r.aot.ownPackage ? ` · own package ${r.aot.ownPackage}` : ''}`);
      out.push('Packages (libraries):', ...pk.packages.slice(0, 30).map((p: { name: string; libraries: number; kind: string }) => `  ${String(p.libraries).padStart(5)}  ${p.name}  (${p.kind})`), ...(pk.packages.length > 30 ? [`  … ${pk.packages.length - 30} more (--json)`] : []));
      out.push(`Libraries: ${pk.libraries.length}`, ...pk.libraries.slice(0, 30).map((l: string) => `  ${l}`), ...(pk.libraries.length > 30 ? [`  … ${pk.libraries.length - 30} more (--json, or give a query)`] : []));
      break;
    }
    case 'pyc': {
      const x = r.report;
      out.push(`Python ${x.version} (magic ${x.magic})${x.filename ? ` · compiled from ${x.filename}` : ''}`);
      if (x.source?.kind === 'hash') out.push(`Source hash ${x.source.hash}${x.source.checked ? ' (checked by Python)' : ' (not checked)'}`);
      if (x.source?.kind === 'time-and-size') out.push(`Source last changed ${x.source.modified}${x.source.size !== undefined ? `, ${x.source.size} bytes` : ''}`);
      if (x.error) out.push(`Note: ${x.error}`);
      out.push(`Imports: ${x.imports.length}`, ...x.imports.map((i: string) => `  ${i}`));
      out.push(`${x.codeObjects} code objects; classes and functions: ${x.functions.length}`, ...x.functions.map((f: { qualname: string; line: number; kind: string }) => `  ${String(f.line).padStart(5)}  ${f.kind.padEnd(16)} ${f.qualname}`));
      break;
    }
    case 'go': {
      const x = r.report;
      out.push(`Go ${x.goVersion ?? 'version not recorded'} · ${x.format} ${x.bits}-bit ${x.machine}${x.path ? ` · ${x.path}` : ''}`);
      if (x.main) out.push(`Main module: ${x.main.path} ${x.main.version}`);
      out.push(`Dependencies: ${x.deps.length}`, ...x.deps.map((d: { path: string; version: string; replacedBy?: { path: string; version: string } }) => `  ${d.path} ${d.version}${d.replacedBy ? `  => ${d.replacedBy.path} ${d.replacedBy.version}` : ''}`));
      if (x.settings.length) out.push('Build settings:', ...x.settings.map((s: { key: string; value: string }) => `  ${s.key}=${s.value}`));
      if (x.table) out.push(`Function table: Go ${x.table.version}+ layout, ${x.table.functions} functions, ${x.table.files} source files`);
      out.push('Packages (functions):', ...x.packages.slice(0, 25).map((p: { name: string; functions: number; kind: string }) => `  ${String(p.functions).padStart(6)}  ${p.name}  (${p.kind})`), ...(x.packages.length > 25 ? [`  … ${x.packages.length - 25} more (--json)`] : []));
      out.push(`Functions${r.functionsMatched !== x.table?.functions ? ` matching: ${r.functionsMatched}` : ''}:`, ...x.functions.slice(0, 40).map((f: { name: string; entry: number }) => `  0x${f.entry.toString(16)}  ${f.name}`), ...(r.functionsMatched > 40 ? [`  … ${r.functionsMatched - 40} more (--json, or give a query)`] : []));
      break;
    }
    case 'rust': {
      const x = r.report;
      out.push(`Rust · rustc ${x.rustcVersion ?? 'version not recorded'}${x.rustcCommits.length ? ` · commit ${x.rustcCommits[0].slice(0, 12)}` : ''}`);
      if (x.auditable) out.push(`cargo-auditable list: ${x.auditable.packages.length} packages`, ...x.auditable.packages.map((p: { name: string; version: string; kind: string; source: string }) => `  ${p.name} ${p.version}  (${p.kind}, ${p.source})`));
      out.push(`Crates from build paths: ${x.crates.length}`, ...x.crates.map((c: { name: string; version: string; source: string }) => `  ${c.name} ${c.version}  (${c.source})`));
      if (x.workspaceCrates.length) out.push(`Own crates: ${x.workspaceCrates.join(', ')}`);
      out.push(`Own source files: ${x.ownSourceFiles.length}`, ...x.ownSourceFiles.slice(0, 20).map((f: string) => `  ${f}`), ...(x.ownSourceFiles.length > 20 ? [`  … ${x.ownSourceFiles.length - 20} more (--json for all)`] : []));
      out.push(...x.notes.map((n: string) => `Note: ${n}`));
      break;
    }
    case 'java': out.push(`${r.classCount} classes · main ${r.manifest['Main-Class'] ?? 'none'} · Java ${Object.keys(r.javaVersions).join(', ')}`, ...r.findings.map((f: { severity: string; title: string; locations: string[] }) => `  [${f.severity.toUpperCase()}] ${f.title}  (${f.locations.slice(0, 2).join(' | ')})`)); break;
    case 'run': out.push(`${r.timedOut ? `stopped after ${r.seconds} s` : `exit code ${r.exitCode}`} · ${r.sandbox.join(', ')}`, ...r.executed.map((e: { target: string }) => `  started ${e.target}`), ...r.network.map((e: { target: string; result: string; error?: string; note?: string }) => `  network ${e.target} ${e.result} ${e.error ?? ''}${e.note ? ` (${e.note})` : ''}`), ...r.filesWritten.map((e: { target: string; result: string }) => `  wrote ${e.target} ${e.result}`), ...r.deleted.map((e: { target: string; result: string }) => `  deleted ${e.target} ${e.result}`)); break;
    case 'compare':
      out.push(`${r.a.name} → ${r.b.name}${r.identical ? ' (identical files)' : ''}${r.sameKind ? '' : ` (different kinds: ${r.a.label} vs ${r.b.label})`}`);
      for (const f of r.facts) out.push(`  ${f.label}: ${f.a} → ${f.b}`);
      for (const d of r.diffs) if (d.added.length || d.removed.length) out.push(`  ${d.facet}: +${d.added.length} −${d.removed.length} (${d.unchanged} unchanged)`, ...d.added.slice(0, 8).map((x: string) => `    + ${x}`), ...d.removed.slice(0, 8).map((x: string) => `    − ${x}`));
      break;
    case 'electron': out.push(`${r.packageJson?.productName ?? r.packageJson?.name ?? '?'} ${r.packageJson?.version ?? ''} · Electron ${r.electronVersion ?? '?'} · ${r.files} files · ${r.code.ipcChannels.length} IPC channels`, ...r.findings.map((f: { severity: string; title: string }) => `  [${f.severity.toUpperCase()}] ${f.title}`)); break;
    case 'wasm': out.push(`${r.functions} functions · ${r.imports.length} imports · ${r.exports.length} exports · ${Object.values(r.producers).flat().join(', ') || 'no producers'}`, ...r.findings.map((f: { severity: string; title: string }) => `  [${f.severity.toUpperCase()}] ${f.title}`)); break;
    case 'pdf': out.push(`PDF ${r.version} · ${r.pages} page(s) · ${r.objects} objects`); /* falls through to findings */
    // eslint-disable-next-line no-fallthrough
    case 'program': case 'apk':
      if (r.package) out.push(`${r.package.name} ${r.package.versionName ?? ''} (target SDK ${r.package.targetSdk ?? '?'}) · ${r.permissions.length} permissions · ${r.code.classes} classes · risk ${r.riskScore}${r.notRead ? ' (not everything was read, so a low score says nothing)' : ''}`);
      if (r.report) {
        const v = r.report.version ?? {};
        const name = [v.ProductName ?? v.FileDescription, v.ProductVersion ?? v.FileVersion].filter(Boolean).join(' ');
        if (name) out.push(`${name}${v.CompanyName ? ` · ${v.CompanyName}` : ''}`);
        if (r.signature) out.push(`Signature: ${r.signature.present ? `${r.signature.signer?.subject ?? 'signed'} · ${r.signature.fileHashMatches === false ? 'file CHANGED after signing' : r.signature.fileHashMatches ? 'file unchanged since signing' : 'not checked'}` : 'not signed'}`);
        if (r.report.builtWith?.length) out.push(`Built with: ${r.report.builtWith.join(', ')}`);
      }
      out.push(`${r.findings.length} findings:`, ...r.findings.map((f: { severity: string; title: string; locations: string[] }) => `  [${f.severity.toUpperCase()}] ${f.title}${f.locations[0] ? `  (${f.locations.slice(0, 2).join(' | ')})` : ''}`));
      break;
    case 'gen-image': case 'gen-model': out.push(`Saved ${r.relative} (${r.bytes} bytes) with ${r.provider}; about $${r.costUsd.toFixed(2)}. Budget: $${r.budget.spentUsd.toFixed(2)} of $${r.budget.limitUsd.toFixed(2)} spent.`); break;
    case 'gen-budget': out.push(`Asset budget: $${r.spentUsd.toFixed(2)} of $${r.limitUsd.toFixed(2)} spent, $${r.leftUsd.toFixed(2)} left. Keys: ${Object.entries(r.keys).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none'}.`, ...r.log.map((e: { at: string; kind: string; provider: string; file: string; costUsd: number }) => `  ${e.at.slice(0, 19)} ${e.kind} ${e.provider} $${e.costUsd.toFixed(2)} ${e.file}`)); break;
    case 'office': out.push(`${r.format}${r.encrypted ? ' · encrypted' : ''}`, ...r.findings.map((f: { severity: string; title: string; detail: string }) => `  [${f.severity.toUpperCase()}] ${f.title} — ${f.detail.slice(0, 160)}`));
      if (r.modules.length === 1 && r.modules[0].code) out.push('', `--- ${r.modules[0].name} (${r.modules[0].stream}) ---`, r.modules[0].code);
      else if (r.modules.length) out.push(`Modules: ${r.modules.map((m: { name: string; lines: number }) => `${m.name} (${m.lines} lines)`).join(', ')} — add a module name to see its code`);
      for (const s of r.xlm) out.push(`Excel 4 macro sheet ${s.name} (${s.state}):`, ...s.formulas.slice(0, 40).map((x: { cell: string; formula: string }) => `  ${x.cell} =${x.formula}`));
      break;
    case 'lnk': out.push(`Runs: ${r.runs}${r.arguments ? ` ${r.arguments.trim()}` : ''}`, ...[['Working folder', r.workingDir], ['Icon', r.iconEnvironment || r.iconLocation], ['Window', r.showCommand], ['Made on computer', r.tracker?.machineId], ['Network card', r.tracker?.macAddress], ['Target modified', r.modified]].filter(([, v]) => v).map(([k, v]) => `  ${k}: ${v}`), ...r.findings.map((f: { severity: string; title: string; detail: string }) => `  [${f.severity.toUpperCase()}] ${f.title} — ${f.detail.slice(0, 160)}`)); break;
    case 'phones': out.push(...r.details.map((d: { serial: string; manufacturer: string; model: string; android: string; sdk: number; securityPatch: string; rooted: boolean; storage?: string }) => `${d.serial}  ${d.manufacturer} ${d.model} · Android ${d.android} (API ${d.sdk}) · patch ${d.securityPatch} · ${d.rooted ? 'rooted' : 'not rooted'}${d.storage ? ` · ${d.storage}` : ''}`), ...r.devices.filter((d: { state: string }) => d.state !== 'device').map((d: { serial: string; state: string }) => `${d.serial}  ${d.state}`)); if (!r.devices.length) out.push('No phones connected.'); break;
    case 'phone-apps':
      if (r.app) out.push(`${r.app.name} ${r.app.versionName ?? ''} (${r.app.versionCode ?? '?'}) · target SDK ${r.app.targetSdk} · uid ${r.app.uid} · installed ${r.app.firstInstall}${r.app.debuggable ? ' · DEBUGGABLE' : ''}`, `  granted: ${r.app.granted.join(', ') || 'none'}`, `  denied: ${r.app.denied.join(', ') || 'none'}`);
      else out.push(`${r.total} apps`, ...r.apps.map((a: { name: string; uid?: number; installer?: string }) => `  ${a.name}  uid ${a.uid ?? '?'}  ${a.installer ? `from ${a.installer}` : 'sideloaded'}`));
      break;
    case 'phone-pull': out.push(`Copied ${r.files.length} file(s) to ${r.dir}`, `${r.inspection.package.name} ${r.inspection.package.versionName ?? ''} · ${r.inspection.findings.length} findings`, ...r.inspection.findings.slice(0, 15).map((f: { severity: string; title: string }) => `  [${f.severity.toUpperCase()}] ${f.title}`)); break;
    case 'phone-traceable': out.push(`Traceable copy of ${r.package} ${r.versionName ?? ''} (gadget ${r.gadgetVersion}, ${r.abi}, loaded from ${r.startClass}):`, ...r.files.map((f: string) => `  ${f}`), ...r.notes); break;
    case 'phone-install': out.push(`Installed ${r.package}${r.removedFirst ? ' (the previous install was removed first)' : ''}${r.traceable ? ' — traceable copy' : ''}`); break;
    case 'phone-run': if (r.trace) { const t = r.trace as { events: { kind: string; api: string; detail: string; count: number; stack: string[] }[]; errors: string[] }; out.push(`Frida trace: ${t.events.length} distinct events`, ...t.errors.map((e) => `  ! ${e}`), ...['network', 'command', 'code', 'crypto', 'data', 'webview', 'ipc', 'file', 'reflection'].flatMap((k) => t.events.filter((e) => e.kind === k).slice(0, k === 'file' || k === 'reflection' ? 15 : 40).map((e) => `  ${k.padEnd(10)} ${e.api}: ${e.detail.slice(0, 140)}${e.count > 1 ? ` ×${e.count}` : ''}${e.stack[0] ? `  ← ${e.stack[0].slice(0, 80)}` : ''}`)), ''); }
      out.push(`Watched ${r.pkg} for ${r.seconds} s · saved in ${r.folder}`, `Windows: ${r.windows.join(', ') || 'none'}`, `Connections (${r.connections.length}):`, ...r.connections.map((c: { proto: string; remote: string; port: number; hostname?: string; note?: string; firstSeen: number }) => `  ${String(c.firstSeen).padStart(5)}s ${c.proto} ${c.remote}:${c.port}${c.hostname ? `  ${c.hostname}` : ''}${c.note ? `  (${c.note})` : ''}`), `Crashes: ${r.crashes.length}`, `Files changed in its own folder: ${r.filesChanged.own.length}; elsewhere on shared storage: ${r.filesChanged.elsewhere.length}`, ...r.screens.map((s: { at: number; window: string; texts: string[] }) => `  screen at ${s.at}s ${s.window.split('/').pop()}: ${s.texts.slice(0, 6).join(' · ')}`)); break;
    case 'website': out.push(`${r.label} — ${r.summary}`, ...r.facts.map((f: { label: string; value: string }) => `  ${f.label}: ${f.value}`)); break;
    case 'code': out.push(`${r.format} ${r.arch} ${r.bits}-bit · ${r.functions} functions · ${r.imports} imports · ${r.strings} strings · ${r.seconds} s · Ghidra decompiled ${r.decompiledWithGhidra}`); break;
    case 'functions': out.push(`${r.total} functions`, ...r.functions.map((f: { address: string; name: string; size: number; callers: number }) => `  ${f.address.padEnd(14)} ${f.name}  (${f.size} bytes, ${f.callers} callers)`)); break;
    case 'imports': out.push(...r.imports.map((i: { address: string; name: string; library: string }) => `  ${i.address.padEnd(14)} ${i.name}  ${i.library}`)); break;
    case 'strings': out.push(`${r.total} matching strings`, ...r.strings.map((x: { address: string; text: string }) => `  ${x.address.padEnd(14)} ${x.text}`)); break;
    case 'disasm': out.push(`${r.function.name} ${r.function.address} · called from ${r.calledFrom.length} · calls ${r.calls.length}`, ...r.instructions); break;
    case 'notebook': case 'nb-brief': case 'nb-finding': case 'nb-question': case 'nb-idea': case 'nb-plan': case 'nb-handoff': case 'nb-reset': { const x = r.report;
      if (x.notebooks) { for (const b of x.notebooks) out.push(`  ${b.target}  ${b.findings} finding(s), ${b.openQuestions} open question(s), ${b.testing} idea(s) being tested  ${b.lastChange}`); if (!x.notebooks.length) out.push('No notebooks yet.'); break; }
      const st = x.status; if (x.keptOld) out.push(`Started over; the old notebook is in ${x.keptOld}`);
      if (x.earlier) out.push('This page has changed since your last notes. Earlier notebooks of this address (go on with one: --go_on_from <key>):', ...x.earlier.map((b: { key: string; findings: number; openQuestions: number; lastChange: string }) => `  ${b.key}  ${b.findings} finding(s), ${b.openQuestions} open question(s)  ${b.lastChange}`));
      out.push(`Brief: ${st.brief || '(none)'}`, `Findings: ${st.findings}`);
      if (st.openQuestions.length) out.push('Open questions:', ...st.openQuestions.map((q: { id: string; text: string; settle?: string }) => `  ${q.id}  ${q.text}${q.settle ? `  (settled by: ${q.settle})` : ''}`));
      if (st.testing.length) out.push('Being tested:', ...st.testing.map((i: { id: string; claim: string; prediction?: string; for: number; against: number }) => `  ${i.id}  ${i.claim}${i.prediction ? `  (prediction: ${i.prediction})` : ''}  for ${i.for} / against ${i.against}`));
      if (st.settled.length) out.push('Settled:', ...st.settled.map((i: { id: string; claim: string; status: string }) => `  ${i.status.padEnd(9)} ${i.claim}`));
      if (st.planSteps) out.push(`Plan: ${st.planDone} of ${st.planSteps} done`, ...st.next.map((p: { text: string }) => `  [ ] ${p.text}`));
      if (st.handoff) out.push(`Handoff (${st.handoff.at}):`, ...String(st.handoff.text).split('\n').map((l: string) => `  ${l}`));
      if (x.journal) out.push('Journal:', ...x.journal.map((j: { at: string; what: string }) => `  ${j.at}  ${j.what}`)); break; }
    case 'connect-plan': { const x = r.report; out.push(`Server: ${x.server.command} ${x.server.args.join(' ')}`); for (const p of x.apps) out.push(`  ${p.app.padEnd(15)} ${p.change}  (${p.file})`); if (!x.apps.length) out.push('No agent apps found.'); break; }
    case 'connect-apply': case 'connect-remove': { const x = r.report; for (const d of x.done) out.push(`  ${d.app.padEnd(15)} ${d.change}${d.backup ? `  (backup ${d.backup})` : ''}`); out.push(x.note); break; }
    case 'connect-check': { const x = r.report; out.push(`Server ${x.server.answers ? `answers (${x.server.tools} tools)` : `does not answer: ${x.server.error}`}`); for (const a of x.apps) out.push(`  ${a.app.padEnd(15)} ${!a.installed ? 'not installed' : a.error ? a.error : a.connected ? (a.pointsAtThisFileLens ? 'connected' : 'connected to another File Lens') : 'not connected'}`); break; }
    case 'open': out.push(`${r.report.id}  ${r.report.name} (${r.report.kind})  sha256 ${r.report.sha256.slice(0, 16)}…${r.report.functions !== undefined ? `  ${r.report.functions} functions` : ''}`, r.report.hint); break;
    case 'targets': for (const t of r.report.targets) out.push(`${t.active ? '▶' : ' '} ${t.id.padEnd(4)} ${t.name.padEnd(30)} ${t.kind.padEnd(7)} ${t.codeAnalysed ? 'code analysed' : ''}`); if (!r.report.targets.length) out.push('No targets open.'); break;
    case 'target-select': out.push(`Active: ${r.report.id} ${r.report.name}`); break;
    case 'target-close': out.push(`Closed ${r.report.closed} ${r.report.name}; active now: ${r.report.active ?? 'none'}. ${r.report.kept}`); break;
    case 'session': { const x = r.report; out.push(`File Lens ${x.fileLens}`, `Active: ${x.active ? `${x.active.id} ${x.active.name}` : 'none'}; ${x.targets} target(s) open; ${x.codeAnalyses} of ${x.maxCodeAnalyses} code analyses`, x.helpers); break; }
    case 'settings': case 'settings-set': { const x = r.report; out.push(x.file); for (const [k, v] of Object.entries(x.settings) as [string, { value: unknown; about: string }][]) out.push(`  ${k.padEnd(18)} ${JSON.stringify(v.value).padEnd(24)} ${v.about}`); out.push(`  picture/3D keys saved: ${Object.entries(x.pictureKeysSaved).map(([k, v]) => `${k} ${v ? 'yes' : 'no'}`).join(', ')}`); break; }
    case 'ai-models': case 'ai-model-set': { const x = r.report; const nm = (c: { harness: string; model?: string }) => `${c.harness === 'extra' ? x.extra.name : x.ais.find((a: { id: string }) => a.id === c.harness)?.name ?? c.harness}${c.model ? ` · ${c.model}` : ' · its own default model'}`;
      out.push(`Tear down / inspect with: ${nm(x.inspect)}`, `Put it back together with: ${nm(x.build)}`, '');
      for (const a of x.ais) out.push(`  ${a.id.padEnd(9)} ${a.name.padEnd(34)} ${a.installed ? `installed${a.version ? ` (${a.version})` : ''}` : 'not installed'}${a.installed ? `, ${a.signedIn === true ? 'signed in' : a.signedIn === false ? 'not signed in' : 'sign-in unknown'}` : ''}${a.note ? ` — ${a.note}` : ''}`);
      out.push('', `Extra slot: ${x.extra.name} at ${x.extra.address}; model ${x.extra.model ?? 'not set'}; key ${x.extra.keySaved ? 'found' : 'not found (FILELENS_AI_EXTRA_KEY or OPENROUTER_API_KEY in keys.env, or set it in the app)'}`); break; }
    case 'ask': { const x = r.report; if (x.questions) { for (const q of x.questions) out.push(`${q.at.slice(0, 16)}  ${q.ai}${q.model ? ` · ${q.model}` : ''}  ${q.target}`, `  Q: ${q.question}`, `  A: ${q.answer.split('\n').join('\n     ')}`); if (!x.questions.length) out.push('No questions asked yet.'); }
      else out.push(`${x.ai}${x.model ? ` · ${x.model}` : ''} · ${x.seconds} s${x.ok ? '' : ' · no answer'}`, '', x.answer); break; }
    case 'projects': for (const p of r.report.projects) out.push(`  ${String(p.name).padEnd(28)} ${String(p.stack ?? '').padEnd(7)} ${String(p.started ?? '').slice(0, 10)}  ${p.layoutMatch !== null ? `layout ${p.layoutMatch}%` : 'not checked'}${p.exists ? '' : '  (folder gone)'}  ${p.dir}`); if (!r.report.projects.length) out.push('No build projects yet (builds started in the app are added; or project-add <folder>).'); break;
    case 'project': case 'project-add': case 'project-rename': case 'project-copy': { const x = r.report; out.push(`${x.name}  ${x.dir}${x.exists ? '' : '  (folder gone)'}`, `  ${x.request.appName ?? '?'} · ${x.request.stack ?? '?'} · ${x.request.sourceKind ?? ''} · started ${x.request.startedAt ?? '?'}${x.request.model ? ` · ${x.request.model}` : ''}`, `  ${x.size.files} files, ${(x.size.bytes / 1e6).toFixed(1)} MB; ${x.checks.last ? `last check ${x.checks.last.at}${x.checks.last.layoutMatch !== null ? `, layout ${x.checks.last.layoutMatch}%` : ''}` : 'never checked'}; ${x.checks.runs} capture(s)`, ...x.recentActivity.map((l: string) => `  | ${l.slice(0, 150)}`)); break; }
    case 'project-forget': out.push(`${r.report.name} taken off the list${r.report.movedToBin ? ' and its folder moved to the bin' : ''}.`); break;
    case 'project-open': out.push(`Opened ${r.report.opened}`); break;
    case 'signature-chain': { const x = r.report; out.push(x.verdict); if (!x.signed) break; out.push(`file unchanged since signing: ${x.fileHashMatches ? 'yes' : 'NO'} · signature valid: ${x.signatureValid ? 'yes' : 'NO'} · signed ${x.signedAt}`);
      x.chain.forEach((c: { name: string; from: string; validAtSigning: boolean; validFrom: string; validTo: string }, i: number) => out.push(`  ${'  '.repeat(i)}${i ? '↑ ' : ''}${c.name}  [${c.from}] ${c.validFrom.slice(0, 10)}…${c.validTo.slice(0, 10)}${c.validAtSigning ? '' : '  NOT VALID WHEN SIGNED'}`));
      for (const nn of x.notes) out.push(`Note: ${nn}`); if (x.revocation) out.push(`Revocation: ${x.revocation.output}`); break; }
    case 'asset-keys': case 'asset-key-set': case 'asset-key-remove': for (const p of r.report.providers) out.push(`  ${p.provider.padEnd(7)} ${p.hasKey ? p.where.join(', ') : 'no key'}`); if (r.report.note) out.push(r.report.note); break;
    case 'rebuild-start': case 'rebuild-status': { const x = r.report; out.push(`${x.projectDir}: ${x.running ? 'running' : x.exit ? `ended (exit ${x.exit.code ?? x.exit.signal})` : 'not running'}`); for (const p of x.plan) out.push(`  [${p.state === 'done' ? 'x' : p.state === 'doing' ? '>' : ' '}] ${p.text}`); for (const t of x.recent) out.push(`  | ${t.slice(0, 150)}`);
      if (x.result) out.push(`Result: ${x.result.ok ? 'finished' : 'failed'}${x.result.costUsd !== undefined ? ` · $${x.result.costUsd.toFixed(2)}` : ''}${x.result.turns ? ` · ${x.result.turns} turns` : ''}${x.result.minutes ? ` · ${x.result.minutes} min` : ''}`, `  ${x.result.text.slice(0, 400)}`); if (x.error) out.push(`Error: ${x.error}`);
      for (const nn of x.notes) out.push(`  note ${nn.id}${nn.used ? ' (given)' : ''}: ${nn.text}`); break; }
    case 'rebuild-stop': out.push(`Stopping the build in ${r.report.projectDir}.`); break;
    case 'rebuild-activity': out.push(`${r.report.total} line(s); last ${r.report.lines.length}:`, ...r.report.lines); break;
    case 'rebuild-note': case 'rebuild-note-withdraw': for (const nn of r.report.notes) out.push(`  ${nn.id}${nn.used ? ' (given)' : ''}: ${nn.text}`); if (!r.report.notes.length) out.push('No notes.'); break;
    case 'rebuild-check': { const x = r.report; out.push(`Checked ${x.checkedAt}`, `install: ${x.install ? (x.install.ok ? `ok (${x.install.seconds}s)` : 'FAILED') : 'not run'} · build: ${x.build ? (x.build.ok ? `ok (${x.build.seconds}s)` : 'FAILED') : 'not run'}`, `features: ${Object.entries(x.features).map(([k, v]) => `${k} ${v}`).join(', ')}`, ...x.problems.map((p: string) => `Problem: ${p}`), x.note); break; }
    case 'app-folder': { const x = r.report; out.push(`${x.folder}: ${x.files} files in ${x.folders} folders, ${(x.bytes / 1e6).toFixed(1)} MB${x.listingCut ? ' (listing cut short)' : ''}`);
      for (const w of x.whatItIs) out.push(`${w.kind}  [${w.confidence}]`, ...w.why.map((y: string) => `    because: ${y}`), ...w.next.map((y: string) => `    next: ${y}`));
      if (x.mainProgram) out.push(`Main program: ${x.mainProgram.path} (${x.mainProgram.type}, ${(x.mainProgram.bytes / 1e6).toFixed(1)} MB)`);
      out.push('Biggest file types: ' + x.largestTypes.slice(0, 6).map((t: { ext: string; files: number; bytes: number }) => `${t.ext} ${t.files} (${(t.bytes / 1e6).toFixed(0)} MB)`).join(', ')); break; }
    case 'decompile-folder': out.push(`${r.report.written} functions written to ${r.report.outDir} (${r.report.failed} failed); index ${r.report.index}`); break;
    case 'exports': { const x = r.report; out.push(x.format === 'Windows' ? `${x.dllName ?? '?'}: ${x.total} exports (ordinal base ${x.ordinalBase}, ${x.forwarded} forwarded, ${x.byOrdinalOnly} by ordinal only)${x.matched !== x.total ? `; ${x.matched} match` : ''}` : `${x.soname ?? 'library'}: ${x.total} exports (${x.functions} functions, ${x.data} data)${x.matched !== x.total ? `; ${x.matched} match` : ''}`);
      for (const e of x.exports) out.push(x.format === 'Windows' ? `  ${String(e.ordinal).padStart(5)}  ${(e.name ?? '(no name)').padEnd(40)} ${e.forwardedTo ? `→ ${e.forwardedTo}` : e.address}` : `  ${e.address.padStart(12)}  ${e.kind.padEnd(8)} ${String(e.size).padStart(7)}  ${e.name}${e.weak ? ' (weak)' : ''}`); break; }
    case 'feature-follow': { const x = r.report; out.push(x.summary);
      if (x.hits.length) { out.push('Found in:'); for (const h of x.hits.slice(0, 15)) out.push(`  ${h.file}:${h.line}${h.function ? ` (${h.function})` : ''}  ${h.text}`); }
      if (x.steps.length) { out.push('Followed:'); for (const st of x.steps.slice(0, 40)) out.push(`  ${'  '.repeat(st.depth)}${st.function} [${st.side}] ${st.file}:${st.line} — ${st.how}`); }
      for (const c of x.ipc) out.push(`IPC "${c.channel}": handled in ${c.handledIn.join(', ') || 'nowhere seen'}; sent from ${c.sentFrom.join(', ') || 'nowhere seen'}`);
      for (const e of x.endpoints) out.push(`Talks to ${e.url} (${e.where})`);
      for (const nn of x.notes) out.push(`Note: ${nn}`); break; }
    case 'source-import': { const x = r.report; out.push(x.summary);
      for (const l of x.languages.slice(0, 12)) out.push(`  ${l.language.padEnd(16)} ${String(l.files).padStart(6)} files ${l.lines.toLocaleString().padStart(10)} lines`);
      if (x.buildFiles.length) out.push(`Build files: ${x.buildFiles.slice(0, 12).join(', ')}`);
      if (x.code) out.push(`JavaScript/TypeScript: ${x.code.parsed}/${x.code.files} files read, ${x.code.functions} functions, ${x.code.endpoints.length} address(es), ${x.code.libraries.length} libraries`);
      if (x.matched !== x.totals.files || x.files.length <= 40) for (const f of x.files.slice(0, 60)) out.push(`  ${f.path}  ${f.language}, ${f.lines ?? '-'} lines${f.sha256 ? `, ${f.sha256.slice(0, 12)}` : ''}`);
      for (const nn of x.notes.slice(0, 5)) out.push(`Note: ${nn}`); break; }
    case 'runtime-correlate': { const x = r.report; out.push(x.summary);
      if (x.explained.length) { out.push('Explained:'); for (const e of x.explained.slice(0, 30)) out.push(`  ${e.kind} ${e.change}: ${e.what.slice(0, 100)}\n      ← ${e.codeChange}`); }
      if (x.unexplained.length) { out.push('Not explained by a code change:'); for (const e of x.unexplained.slice(0, 20)) out.push(`  ${e.kind} ${e.change}: ${e.what.slice(0, 110)}`); }
      if (x.notExercised.length) { out.push('Code changes not seen in the new run:'); for (const t of x.notExercised.slice(0, 20)) out.push(`  ${t.slice(0, 110)}`); }
      for (const nn of x.notes) out.push(`Note: ${nn}`); break; }
    case 'rebuild-ask': { const q = r.report; out.push(q.answer, '', `(${q.ok ? 'answered' : 'not answered'} in ${q.seconds} s${q.costUsd !== null ? `, $${q.costUsd.toFixed(2)}` : ''}; kept as ${q.id})`); break; }
    case 'rebuild-questions': { const x = r.report; out.push(`${x.count} question(s), $${x.spentUsd.toFixed(2)} in all.`); for (const q of x.questions) out.push('', `${q.at.slice(0, 16).replace('T', ' ')}  ${q.question}`, ...q.answer.split('\n').map((l: string) => `  ${l}`)); break; }
    case 'deb': case 'vsix': case 'nupkg': case 'maven': case 'oci': { const x = r.report; out.push(x.summary);
      if (cmd === 'deb') { out.push(`Depends: ${x.depends.join(', ') || 'nothing'}`); for (const sc of x.maintainerScripts) out.push(`Script ${sc.name}: ${sc.lines} lines${sc.interpreter ? `, ${sc.interpreter}` : ''}${sc.runs.length ? `; runs ${sc.runs.join(', ')}` : ''}`); if (x.setuidOrSetgid.length) out.push(`Setuid/setgid: ${x.setuidOrSetgid.join(', ')}`); }
      if (cmd === 'vsix') { out.push(`VS Code ${x.engine}; main ${x.main ?? '-'}; activation: ${x.activationEvents.join(', ') || '(on start-up or by contributions)'}`); out.push(`Adds: ${Object.entries(x.contributes).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing'}`); if (x.nativeCode.length) out.push(`Native code: ${x.nativeCode.join(', ')}`); }
      if (cmd === 'nupkg') { for (const g of x.dependencyGroups) out.push(`${g.targetFramework ?? 'any'}: ${g.dependencies.map((d: { id: string; version: string }) => `${d.id} ${d.version ?? ''}`).join(', ') || 'no dependencies'}`); out.push(`Frameworks: ${x.frameworks.join(', ') || '-'}`); }
      if (cmd === 'maven') { if (x.dependencies) for (const d of x.dependencies) out.push(`  ${d.groupId}:${d.artifactId}:${d.version ?? '?'} (${d.scope})`); if (x.variants) for (const v of x.variants) out.push(`  variant ${v.name}: ${v.dependencies.length} dependencies, ${v.files.length} file(s)`); }
      if (cmd === 'oci') for (const im of x.images) out.push(`  ${im.platform ? `${im.platform.os}/${im.platform.architecture}` : '?'} ${im.refName ?? ''} entrypoint ${JSON.stringify(im.config?.entrypoint)} cmd ${JSON.stringify(im.config?.cmd)}, ${im.layers?.length ?? 0} layers`);
      if (x.files?.items) { for (const f of x.files.items.slice(0, 25)) out.push(`  ${f.path}  ${f.size}`); if (x.files.total > 25) out.push(`  … ${x.files.total} files in all`); }
      for (const nn of x.notes ?? []) out.push(`Note: ${nn}`); break; }
    case 'build-start': case 'build-act': case 'build-capture': case 'build-checkpoint': case 'build-capture-stop': case 'build-export': case 'build-check': case 'build-measure': case 'build-close': case 'build-consent': case 'build-computers': { const x = r as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (x.computer_id && cmd === 'build-start') out.push(`Computer ${x.computer_id}${x.smoke ? `; smoke check ${x.smoke.passed ? 'passed' : 'FAILED'}` : ''}`);
      if (x.done) out.push(`${x.done}${x.detail ? `: ${x.detail}` : ''}`);
      if (x.windows?.length) out.push(`Windows: ${x.windows.join(' | ')}`);
      if (x.checkpoint) { out.push(`Checkpoint ${x.checkpoint}: ${x.files} file(s)${x.compared_with ? `; ${x.changed_count} changed since ${x.compared_with}` : ''}`); for (const f of x.changed ?? []) out.push(`  ${f.change} ${f.file}`); }
      if (cmd === 'build-capture-stop') { out.push(`Checkpoints: ${x.checkpoints.map((k: { name: string }) => k.name).join(', ')}`); for (const d of [x.draft, ...(x.later_drafts ?? [])].filter(Boolean)) { out.push(`Draft ${d.from} → ${d.to}: ${d.changed} file(s) changed`); for (const k of d.suggested_checks) out.push(`  check ${JSON.stringify(k)}`); for (const k of d.optional_guards) out.push(`  guard ${JSON.stringify(k)}`); } }
      if (cmd === 'build-export') { out.push(`Bundle ${x.directory} (${x.files.length} files)`); for (const t of x.tasks) out.push(`  ${t.task}: fails on seed, passes at ${t.end}${t.near_miss_failed ? ', near miss fails' : ''}`); for (const w of x.withheld_files) out.push(`  withheld ~/${w.file} → ${w.env}`); }
      if (cmd === 'build-check') { out.push(`${x.stage ? `Stage ${x.stage}: ${x.stage_passed ? 'as required' : `NOT as required (${x.reason})`}. ` : ''}Task ${x.passed ? 'passes' : 'does not pass'}${x.settle?.settled === false ? ' (files did not settle in 15 s)' : ''}`); for (const c of x.results) out.push(`  ${c.passed ? 'pass' : 'FAIL'} ${JSON.stringify(c.check)}${c.actual !== undefined ? `  (found ${JSON.stringify(c.actual).slice(0, 80)})` : ''}`); if (x.recording) out.push(`Record: ${x.recording}`); }
      if (cmd === 'build-measure') out.push(`${x.task} on ${x.model}: ${x.passes} of ${x.k} passed, ${x.band}; $${x.cost_usd}${x.stopped ? `\n${x.stopped}` : ''}`);
      if (cmd === 'build-close') out.push(x.closed ? `Closed ${x.computer_id}` : `Not confirmed; still there: ${x.remaining?.join(', ')}`);
      if (cmd === 'build-consent') out.push(`Recorded (${x.consents} consent(s) on this computer)`);
      if (cmd === 'build-computers') { out.push(`Docker: ${x.host.ssh ? `${x.host.ssh} (${x.host.dockerHost ?? 'default socket'})` : 'this computer'}`); for (const c of x.computers) out.push(`  ${c.computer_id}  ${c.app ?? ''}  capture ${c.capture}${c.checkpoints.length ? `  [${c.checkpoints.join(', ')}]` : ''}`); }
      if (x.screenshot_error) out.push(`Screenshot failed: ${x.screenshot_error}`);
      if (x.frame) out.push(`Screenshot: ${x.images?.[0]?.path ?? x.frame.path} (${x.frame.width}×${x.frame.height}, frame ${x.frame.id})`);
      for (const nn of x.notes ?? []) out.push(`Note: ${nn}`); break; }
    case 'vectors': case 'nvs': case 'uefi': case 'uefi-extract': case 'uefi-vars': { const x = r.report; out.push(x.summary);
      if (cmd === 'vectors') { if (x.defaultHandler) out.push(`Default handler ${x.defaultHandler} (shared by ${x.sharedByDefault})`); for (const v of x.vectors.slice(0, 80)) out.push(`  ${String(v.index).padStart(3)} ${v.name.padEnd(28)} ${v.handler ?? v.target ?? v.address ?? ''}${v.instruction && v.instruction !== 'address' ? `  (${v.instruction})` : ''}${v.inImage === false ? '  outside the image' : ''}${v.note ? `  ${v.note}` : ''}`); }
      if (cmd === 'nvs') for (const v of x.values) out.push(`  ${v.namespace}/${v.key} (${v.type}) = ${v.value}${!v.crcOk || v.dataCrcOk === false ? '  CRC FAILS' : ''}`);
      if (cmd === 'uefi') { out.push(`Files by type: ${Object.entries(x.totals.byType).map(([k, v]) => `${k} ${v}`).join(', ')}`); const walk = (vs: any[], d: number): void => { for (const v of vs) { out.push(`${'  '.repeat(d)}volume at ${v.origin.via.length ? `0x${v.offset.toString(16)} inside data unpacked from 0x${v.origin.imageOffset.toString(16)}` : `0x${v.offset.toString(16)}`} (${v.size} bytes, ${v.fileSystem}${v.headerChecksumOk ? '' : ', HEADER CHECKSUM FAILS'})`); for (const f of v.files.slice(0, 200)) { out.push(`${'  '.repeat(d + 1)}${f.type.padEnd(22)} ${f.name ?? f.guid}`); const sub = (ss: any[]): void => { for (const s of ss) { if (s.volumes) walk(s.volumes, d + 2); if (s.children) sub(s.children); } }; sub(f.sections); } } }; walk(x.volumes, 0); for (const g of x.gaps) out.push(`Gap: ${g}`); } // eslint-disable-line @typescript-eslint/no-explicit-any
      if (cmd === 'uefi-extract') { for (const f of x.files.slice(0, 40)) out.push(`  ${f.file}  ${f.bytes} bytes  ${f.from}`); out.push(`Where each came from: ${x.outDir}/provenance.json`); for (const g of x.gaps) out.push(`Gap: ${g}`); }
      if (cmd === 'uefi-vars') { for (const st of x.stores) { out.push(`${st.kind} at 0x${st.offset.toString(16)}`); for (const v of st.variables) out.push(`  ${v.name.padEnd(24)} ${(v.vendorName ?? v.vendor).padEnd(36)} ${String(v.dataSize).padStart(6)} bytes  ${v.attributes.join(', ')}${v.state !== 'valid' ? `  (${v.state})` : ''}${v.text ? `  "${v.text.slice(0, 40)}"` : ''}`); } for (const e of x.nvar.slice(0, 100)) out.push(`  NVAR ${e.name ?? '(data only)'}${e.valid ? '' : ' (old)'}`); }
      for (const nn of x.notes ?? []) out.push(`Note: ${nn}`); break; }
    case 'pe-overlay': case 'pe-unwind': case 'elf-deps': case 'elf-debuglink': case 'dwarf-units': case 'yara': { const x = r.report; out.push(x.summary);
      if (cmd === 'pe-overlay') for (const g of x.regions) out.push(`  ${g.kind}: ${g.size} bytes at 0x${g.offset.toString(16)}, entropy ${g.entropy}${g.looksLike ? `, looks like ${g.looksLike}` : ''}`);
      if (cmd === 'pe-unwind') for (const u of x.ranges.slice(0, 30)) out.push(`  ${u.start}–${u.end}  ${u.size} bytes${u.unwind?.flags?.length ? `  ${u.unwind.flags.join(', ')}` : ''}${u.unwind?.frameRegister ? `  frame ${u.unwind.frameRegister}` : ''}`);
      if (cmd === 'elf-deps') { for (const nd of x.versionNeeds) out.push(`  ${nd.library}: ${nd.versions.map((v: { name: string }) => v.name).join(', ')}`); for (const l of x.needed.filter((n: string) => !x.versionNeeds.some((v: { library: string }) => v.library === n))) out.push(`  ${l}`); }
      if (cmd === 'elf-debuglink') { if (x.debugLink) out.push(`  debug link ${x.debugLink.file} (CRC ${x.debugLink.crc32})`); for (const f of x.found) out.push(`  found ${f.path}${f.crcMatches === false ? ' (CRC does not match)' : f.crcMatches ? ' (CRC matches)' : ''}`); }
      if (cmd === 'dwarf-units') { out.push(`Languages: ${x.languages.map(([k, v]: [string, number]) => `${k} ${v}`).join(', ')}`); for (const u of x.list.slice(0, 30)) out.push(`  ${u.name}  ${u.language ?? ''}  ${u.producer?.slice(0, 60) ?? ''}`); }
      if (cmd === 'yara') for (const m of x.matches) { out.push(`  ${m.rule}${Object.keys(m.meta).length ? ` ${JSON.stringify(m.meta)}` : ''}`); for (const st of m.strings.slice(0, 5)) out.push(`    ${st.offset} ${st.id}: ${st.text}`); }
      for (const nn of x.notes ?? []) out.push(`Note: ${nn}`); break; }
    case 'setup': { const x = r.report; out.push(x.summary); if (x.essentialMissing.length) out.push(`Needed most: ${x.essentialMissing.join(', ')}`);
      for (const h of x.helpers) out.push(`  ${h.found ? '✓' : '✗'} ${h.name.padEnd(22)} ${h.found ? (h.version ?? h.path) : (h.install ?? h.other ?? '')}`, ...(h.found ? [] : [`      for: ${h.needs}`])); break; }
    case 'setup-plan': { const x = r.report; if (!x.missing.length) { out.push('Nothing missing.'); break; } out.push('Missing:', ...x.missing.map((m: { name: string; needs: string }) => `  ${m.name}: ${m.needs}`)); if (x.commands.length) out.push('Install with:', ...x.commands.map((c: string) => `  ${c}`)); if (x.byHand.length) out.push('By hand:', ...x.byHand.map((b: { name: string; how: string }) => `  ${b.name}: ${b.how}`)); break; }
    case 'setup-apply': { const x = r.report; out.push(x.note ?? `Installed: ${x.installed.join(' ')}`); if (x.nowFound?.length) out.push(`Now found: ${x.nowFound.join(', ')}`); if (x.stillMissing?.length) out.push(`Still missing: ${x.stillMissing.join(', ')}`); for (const b of x.byHand ?? []) out.push(`By hand: ${b.name}: ${b.how}`); break; }
    case 'evidence': { const x = r.report; if (x.targets) { for (const t of x.targets) out.push(`  ${t.name.padEnd(30)} ${String(t.records).padStart(5)} record(s)  ${t.last}  ${t.sha256.slice(0, 16)}`); if (!x.targets.length) out.push('No evidence kept yet.'); break; }
      out.push(`${x.total} record(s); ${Object.entries(x.operations).map(([k, v]) => `${k} ${v}`).join(' · ')}`, ...x.records.map((e: { id: string; operation: string; observation: string }) => `  ${e.id}  [${e.operation}] ${e.observation.slice(0, 160)}`)); break; }
    case 'evidence-show': { const e = r.report.record; out.push(`${e.id}  ${e.target.name}  ${e.at}`, `  ${e.operation} · ${e.confidence} · ${e.source}`, `  ${e.observation}`, r.report.idMatches ? '  id matches its contents' : '  id does NOT match its contents: this record was changed after it was made'); break; }
    case 'evidence-export': out.push(`${r.report.records} record(s) written to ${r.report.file} (sha256 ${r.report.sha256.slice(0, 16)}…)`); break;
    case 'evidence-import': out.push(`${r.report.added} of ${r.report.records} record(s) added (exported ${r.report.exported} by File Lens ${r.report.fromFileLens}).`); break;
    case 'evidence-compare': { const x = r.report; out.push(`A: ${x.a}`, `B: ${x.b}`, x.summary, ...x.notes.map((nn: string) => `Note: ${nn}`), ...x.changed.slice(0, 30).map((c: { operation: string; source: string; before: string; after: string; edited?: boolean }) => `  ~ [${c.operation}] ${c.source}${c.edited ? '  (same id, different contents: edited)' : ''}\n      was: ${c.before.slice(0, 140)}\n      now: ${c.after.slice(0, 140)}`), ...x.onlyA.slice(0, 20).map((e: { observation: string }) => `  − ${e.observation.slice(0, 150)}`), ...x.onlyB.slice(0, 20).map((e: { observation: string }) => `  + ${e.observation.slice(0, 150)}`)); break; }
    case 'goto': case 'cursor': { const x = r.report; if (!x.address) { out.push(x.note); break; }
      out.push(`${x.address}${x.went ? ` (${x.went})` : ''}  ${x.section ?? 'outside any section'}${x.fileOffset ? `, file offset ${x.fileOffset}` : ', not in the file'}${x.inFunction ? `, in ${x.inFunction.name}${x.inFunction.plus ? `+0x${x.inFunction.plus.toString(16)}` : ''}` : ''}   [back ${x.back} · forward ${x.forward}]`);
      if (x.yourName) out.push(`  your name: ${x.yourName}`); if (x.comment) out.push(`  ; ${x.comment}`); if (x.bookmark) out.push(`  ★ ${x.bookmark}`); out.push(...x.code); break; }
    case 'address': { const x = r.report; out.push(`${x.asked}: address ${x.address}, ${x.fileOffset ? `file offset ${x.fileOffset}` : 'not in the file'}, ${x.section ?? 'no section'}${x.inFunction ? `, in ${x.inFunction}` : ''}`, 'Sections:', ...x.sections.map((sc: { name: string; address: string; memorySize: number; fileOffset: string; fileSize: number; permissions: string }) => `  ${sc.name.padEnd(12)} ${sc.address.padEnd(12)} ${String(sc.memorySize).padStart(9)} bytes   file ${sc.fileOffset.padEnd(10)} ${String(sc.fileSize).padStart(9)} bytes  ${sc.permissions}`)); break; }
    case 'bytes': { const x = r.report; out.push(`${x.length} byte(s) at ${x.address}${x.section ? ` (${x.section})` : ''}${x.fileOffset ? `, file offset ${x.fileOffset}` : ''}`, ...x.dump, `As data: ${Object.entries(x.asData).filter(([, v]) => v !== null).map(([k, v]) => `${k} ${v}`).join(' · ')}`); break; }
    case 'bytes-find': { const x = r.report; out.push(`${x.pattern}: ${x.found}${x.more ? '+' : ''} hit(s)`, ...x.hits.map((h: { address: string; fileOffset: string | null; section: string | null; inFunction: string | null }) => `  ${h.address.padEnd(12)} file ${String(h.fileOffset ?? '-').padEnd(10)} ${String(h.section ?? '').padEnd(10)} ${h.inFunction ?? ''}`)); break; }
    case 'rizin': out.push(r.report.output); break;
    case 'name': for (const c of r.report.changed) out.push(c.name ? `${c.address} is now ${c.name}${c.was ? ` (was ${c.was})` : ''}` : `${c.address}: your name taken back${c.was ? ` (${c.was} again)` : ''}`); break;
    case 'comment': out.push(r.report.text ? `Comment ${r.report.inline ? 'at the end of' : 'above'} ${r.report.address}: ${r.report.text}` : `Comment at ${r.report.address} removed.`); break;
    case 'bookmark': out.push(r.report.label ? `★ ${r.report.address} ${r.report.label}` : `Bookmark at ${r.report.address} removed.`); break;
    case 'notes': { const x = r.report;
      if (x.programs) { for (const p of x.programs) out.push(`  ${p.file || p.sha256}  ${p.names} name(s), ${p.comments} comment(s), ${p.bookmarks} bookmark(s)`); if (!x.programs.length) out.push('No names, comments or bookmarks yet.'); break; }
      if (x.address) { out.push(`${x.address} ${x.label}${x.inFunction ? ` in ${x.inFunction.name}` : ''}`); if (x.name) out.push(`  name: ${x.name.name}${x.name.was ? ` (was ${x.name.was})` : ''}`); if (x.comment) out.push(`  comment: ${x.comment.text}`); if (x.inline) out.push(`  end of line: ${x.inline.text}`); if (x.bookmark) out.push(`  ★ ${x.bookmark.label}`); break; }
      for (const nn of x.names ?? []) out.push(`  name ${nn.address} ${nn.name}${nn.was ? ` (was ${nn.was})` : ''}`);
      for (const c of x.comments ?? []) out.push(`  comment ${c.address}${c.where ? ` (${c.where})` : ''} ${c.kind === 'end of line' ? '[end of line] ' : ''}${c.text}`);
      for (const b of x.bookmarks ?? []) out.push(`  ★ ${b.address}${b.where ? ` (${b.where})` : ''} ${b.label}`); break; }
    case 'changes': { const x = r.report; for (const sc of x.sections) { out.push(`${sc.kind.replace(/^[^—]+/, (k: string) => k.toUpperCase())}: ${sc.headline}`, ...sc.details.map((d2: string) => `  ${d2}`)); } for (const nn of x.notes) out.push(`Note: ${nn}`); break; }
    case 'feature': { const x = r.report; out.push(x.summary); for (const nn of x.notes) out.push(`Note: ${nn}`);
      if (x.strings.length) out.push('Strings:', ...x.strings.slice(0, 30).map((t: { address: string; text: string; usedIn: string[] }) => `  ${t.address}  "${t.text.slice(0, 70)}"  ← ${t.usedIn.join(', ') || 'no direct use'}`));
      if (x.imports.length) out.push('Imports:', ...x.imports.map((t: { address: string; name: string; usedIn: string[] }) => `  ${t.name}  ← ${t.usedIn.slice(0, 8).join(', ') || 'no direct use'}`));
      if (x.functions.length) out.push('Functions:', ...x.functions.map((f: { address: string; name: string; uses: string[]; fromStart: string[] | null; fromExported: string[] | null }) => `  ${f.address}  ${f.name}  [${f.uses.length}] ${f.uses.slice(0, 3).join('; ')}\n      ${f.fromStart ? `from start: ${['start', ...f.fromStart].join(' → ')}` : f.fromExported ? `from exported ${f.fromExported.length === 1 ? '(it is exported itself)' : 'function'}: ${f.fromExported.join(' → ')}` : 'from start: no direct chain (reached through a pointer?)'}`));
      if (x.joins.length) out.push('Ties them together:', ...x.joins.slice(0, 10).map((j: { address: string; name: string; ties: string[] }) => `  ${j.address}  ${j.name} → ${j.ties.join(', ')}`));
      break; }
    case 'flow-map': out.push(`${r.summary} (${r.engine === 'rizin' ? 'rizin' : 'File Lens built-in engine'})`, ...r.blocks.map((b: { address: string; instructions: number; kind: string; next: string[] }) => `  ${b.address.padEnd(12)} ${String(b.instructions).padStart(4)} instr  ${b.kind.padEnd(8)} ${b.next.length ? '→ ' + b.next.join(', ') : ''}`), ...(r.loops.length ? ['Loops (jumps back):', ...r.loops.map((l: { from: string; back_to: string }) => `  ${l.from} → ${l.back_to}`)] : [])); break;
    case 'call-path': { const x = r.report; out.push(x.summary);
      if (x.chains && x.chains.length > 1) { out.push(`Every shortest chain (${x.shortestChains}):`); for (const c of x.chains) out.push(`  ${c.map((s: { name: string }) => s.name).join(' → ')}`); if (x.everyChainGoesThrough?.length) out.push(`Every chain goes through: ${x.everyChainGoesThrough.join(', ')}`); }
      for (const nn of x.notes) out.push(`Note: ${nn}`); break; }
    case 'uses': out.push(`${r.target} at ${r.address}: ${r.uses.length} uses`, ...r.uses.map((u: { at: string; kind: string; function: string | null; instruction: string | null }) => `  ${u.at.padEnd(14)} ${u.kind.padEnd(5)} ${u.function ?? '(outside a function)'}  ${u.instruction ?? ''}`)); break;
    case 'games': out.push(r.summary, ...r.games.map((g: { id: string; title: string; systemName: string; present: boolean; level: number }) => `  ${g.id.padEnd(18)} ${g.title} (${g.systemName}, level ${g.level})${g.present ? '' : '  — game file not found'}`)); break;
    case 'game-level': out.push(Object.entries(r.levels).map(([k, v]) => `${k} ${v}`).join(' · ')); break;
    case 'game-plan': out.push(`${r.title}: ${r.emulator}, ${r.picture}, controller: ${r.controller}`, ...r.files.map((f: { path: string }) => `  writes ${f.path}`), ...r.links.map((l: { path: string; target: string }) => `  links ${l.path} → ${l.target}`), `  runs ${r.command.join(' ')}`); break;
    case 'game-play': out.push(r.started ? `${r.status.title} started (${r.status.picture}, ${r.status.controller}). PS button closes it.` : r.reason); break;
    case 'game-stop': out.push(r.stopped ? `Closed ${r.status?.title}.` : 'No game started from File Lens is running.'); break;
    case 'decompile': out.push(r.code ?? r.error ?? `Decompiled ${r.decompiled} functions (${r.failed} failed). Saved in ${r.cacheFolder}`); break;
  }
  // What of a file was not read stands under every result that has it, so that the result does not look whole.
  for (const w of ([r?.report ?? r].flat()[0]?.notRead ?? []) as string[]) if (!out.some((l) => l.includes(w))) out.push(`Not read: ${w}`);
  if (ev.length) out.push('', `Evidence: ${ev.length} record(s), e.g. ${ev[0].id} — ${ev[0].observation}`);
  return out.join('\n');
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { console.log(usage()); return 0; }
  if (cmd === '--version') { console.log(FILE_LENS_VERSION); return 0; }
  if (cmd === 'tools') { console.log(JSON.stringify(toolVersions(), null, 1)); return 0; }
  process.env.FILELENS_CLI = '1'; // a build started from the command line runs until it ends
  const tool = TOOLS.find((t) => t.cli === cmd);
  if (!tool) { console.error(`Unknown command "${cmd}".\n\n${usage()}`); return 2; }
  const startServer = cmd === 'toolset-enable' && rest.includes('--serve');
  const { args, json } = parse(tool, startServer ? rest.filter(a => a !== '--serve') : rest);
  if (cmd === 'toolset-enable' && (!args.groups || !String(args.groups).trim())) {
    console.error('Specify a group id or all. Run toolsets to see the groups.');
    return 2;
  }
  try {
    const result = await runTool(tool, args, (s) => process.stderr.write(`… ${s}\n`));
    if (startServer) { serve(); return 0; }
    try { keepEvidence((result as { evidence?: unknown } | null)?.evidence); } catch { /* keeping evidence must never fail a tool */ }
    console.log(json ? JSON.stringify(result, null, 1) : summary(cmd, result as Record<string, unknown>));
    if (cmd === 'standin-start') {
      // The command line keeps the stand-in running and prints each request until Ctrl+C.
      const { standinEvents, stopStandins } = await import('./standin');
      console.log('Requests (Ctrl+C to stop):');
      standinEvents.on('request', (_id: string, l: { time: string; status: number; method: string; path: string; how: string; answer?: number }) => console.log(`  ${l.time.slice(11, 19)} ${l.status} ${l.method} ${l.path}  [${l.how}${l.answer !== undefined ? ` #${l.answer}` : ''}]`));
      await new Promise<void>((ok) => { process.once('SIGINT', ok); process.once('SIGTERM', ok); });
      for (const s of await stopStandins()) console.log(`Stopped ${s.id}: ${s.answered} answered, ${s.unanswered} not answered`);
    }
    return 0;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  } finally {
    closeAll();
  }
}
