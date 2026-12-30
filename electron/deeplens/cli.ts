#!/usr/bin/env node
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
/** Deep Lens command line. Add --json to any command for machine-readable output. */
import { createCase, openCase, addTarget, targets, evidence, timeline, checkIntegrity, runRecipe } from './core/case';
import { allPlugins } from './core/plugins';
import { loadRecipes, findRecipe } from './core/recipes';
import { writeReport } from './core/report';
import { DEEP_LENS_VERSION } from './core/evidence';
import { registerBuiltins } from './plugins/index';
import { serve } from './mcp';
import { DEEP_LENS_REFUSED, startUi } from './ui/server';
import { cleanRoomOn } from '../../agent/settingsStore';
import { imageDrive } from './core/imaging';

registerBuiltins();
const argv = process.argv.slice(2);
const json = argv.includes('--json');
const overrides: Record<string, Record<string, unknown>> = {};
const args: string[] = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--json') continue;
  if (argv[i] === '--set') {
    const m = /^([\w-]+)\.(\w+)=(.*)$/.exec(argv[++i] ?? '');
    if (!m) throw new Error('--set needs plugin.key=value, e.g. --set source-compare.repo=https://github.com/you/app.git');
    const v = m[3] === 'true' ? true : m[3] === 'false' ? false : /^\d+$/.test(m[3]) ? Number(m[3]) : m[3];
    (overrides[m[1]] ??= {})[m[2]] = v;
    continue;
  }
  args.push(argv[i]);
}
const out = (data: unknown, text: string) => console.log(json ? JSON.stringify(data, null, 2) : text);

const HELP = `Deep Lens ${DEEP_LENS_VERSION} — forensic companion to File Lens

  deeplens new <case-dir> [name]        create a case folder
  deeplens add <case-dir> <file|folder> copy into the case read-only, hash, log, run automatic plug-ins
  deeplens image <case-dir> <drive> [--allow-mounted] [--sparse] make a read-only image of a whole drive into the case
  deeplens targets <case-dir>           list targets with their fingerprints
  deeplens evidence <case-dir>          list evidence records
  deeplens timeline <case-dir>          everything with a time, oldest first
  deeplens recipe <case-dir> <recipe> <target> [--set plugin.key=value ...]
                                        run a saved recipe (target = name or SHA-256 start)
  deeplens run <case-dir> <plugin> <target> [--set ...]   run one plug-in
  deeplens verify <case-dir>            re-hash every copy and check the custody log chain
  deeplens report <case-dir>            write an HTML + JSON report into <case-dir>/reports
  deeplens plugins | recipes            list what is available
  deeplens mcp                          run as an MCP server (stdio) for AI agents
  deeplens ui [cases-folder] [--no-open]  open the desktop app in your browser (default folder ~/Documents/DeepLens-cases)

Add --json for JSON output.`;

async function main() {
  const [cmd, dir, ...rest] = args;
  if (cmd && !['help', '--help', 'plugins', 'recipes', 'mcp'].includes(cmd) && cleanRoomOn()) throw new Error(DEEP_LENS_REFUSED);
  switch (cmd) {
    case 'new': { const info = createCase(need(dir, 'case-dir'), rest.join(' ') || dir); return out(info, `Case "${info.name}" created in ${dir}`); }
    case 'add': {
      openCase(need(dir, 'case-dir'));
      const r = await addTarget(dir, need(rest[0], 'file or folder'));
      return out(r, [
        ...r.added.map((t) => `+ ${t.ref.name}  SHA-256 ${t.ref.sha256}  (${t.intake.size} bytes, copy verified)`),
        ...r.runs.map((x) => `  ${x.plugin.padEnd(18)} ${x.error ? 'ERROR ' + x.error : x.skipped ? 'skipped: ' + x.skipped : `${x.evidence} records — ${x.summary}`}`),
        r.added.length ? '' : 'Nothing new added (already in the case).',
      ].join('\n'));
    }
    case 'image': {
      const device = need(rest[0], 'drive (e.g. /dev/sdb)');
      console.error(`Imaging ${device} into the case (reads the drive only). This can take hours on a big or failing drive…`);
      const r = await imageDrive(need(dir, 'case-dir'), device, { allowMounted: rest.includes('--allow-mounted'), sparse: rest.includes('--sparse'), onProgress: (x) => process.stderr.write(`\r  ${x} `) });
      return out(r, [
        `+ ${r.added[0].ref.name}  SHA-256 ${r.added[0].ref.sha256}  (${r.added[0].ref.size} bytes)`,
        `  drive: ${r.info.model || '?'} ${r.info.serial ? 'serial ' + r.info.serial : ''} (${r.info.transport || '?'})`,
        r.complete ? '  every sector was read' : `  NOT every sector could be read: about ${r.badBytes} bytes missing (zeros in the image); see the .map file`,
        ...r.runs.map((x) => `  ${x.plugin.padEnd(18)} ${x.error ? 'ERROR ' + x.error : x.skipped ? 'skipped: ' + x.skipped : `${x.evidence} records — ${x.summary}`}`),
      ].join('\n'));
    }
    case 'targets': { const t = targets(need(dir, 'case-dir')); return out(t, t.map((x) => `${x.ref.sha256.slice(0, 16)}  ${x.ref.name}  ${x.intake.size} bytes`).join('\n') || 'No targets.'); }
    case 'evidence': { const e = evidence(need(dir, 'case-dir')); return out(e, e.map((x) => `${x.id}  [${x.plugin}] ${x.target.name}: ${x.observation}`).join('\n') || 'No evidence.'); }
    case 'timeline': { const e = timeline(need(dir, 'case-dir')); return out(e, e.map((x) => `${x.when}  ${x.target.name}: ${x.observation}`).join('\n') || 'Nothing with a time yet.'); }
    case 'recipe': {
      const recipe = findRecipe(need(rest[0], 'recipe'));
      if (!recipe) throw new Error(`no recipe "${rest[0]}" (see: deeplens recipes)`);
      const runs = await runRecipe(need(dir, 'case-dir'), recipe, need(rest[1], 'target'), overrides);
      return out(runs, runs.map((x) => `${x.plugin.padEnd(18)} ${x.error ? 'ERROR ' + x.error : x.skipped ? 'skipped: ' + x.skipped : `${x.evidence} records — ${x.summary}`}`).join('\n'));
    }
    case 'run': {
      const plugin = need(rest[0], 'plug-in id');
      const runs = await runRecipe(need(dir, 'case-dir'), { name: `single:${plugin}`, description: '', steps: [{ plugin }] }, need(rest[1], 'target'), overrides);
      return out(runs, runs.map((x) => `${x.plugin.padEnd(18)} ${x.error ? 'ERROR ' + x.error : x.skipped ? 'skipped: ' + x.skipped : `${x.evidence} records — ${x.summary}`}`).join('\n'));
    }
    case 'verify': {
      const r = await checkIntegrity(need(dir, 'case-dir'));
      const ok = r.custody.ok && r.files.every((f) => f.ok);
      out(r, [`Custody log: ${r.custody.ok ? `OK (${r.custody.entries} entries)` : 'PROBLEM — ' + r.custody.problem}`, ...r.files.map((f) => `${f.ok ? 'OK     ' : 'CHANGED'} ${f.name}`)].join('\n'));
      if (!ok) process.exitCode = 2;
      return;
    }
    case 'report': { const r = await writeReport(need(dir, 'case-dir')); return out(r, `Report written:\n  ${r.html}\n  ${r.json}`); }
    case 'plugins': return out(allPlugins().map(({ id, name, version, auto, describes }) => ({ id, name, version, auto, describes })), allPlugins().map((p) => `${p.id.padEnd(18)} ${p.auto ? 'auto  ' : 'recipe'} ${p.describes}`).join('\n'));
    case 'recipes': { const r = loadRecipes(); return out(r, r.map((x) => `${x.name}: ${x.description}\n  steps: ${x.steps.map((s) => s.plugin).join(' → ')}`).join('\n')); }
    case 'mcp': return serve();
    case 'ui': {
      const options = args.slice(1);
      const { link, root } = await startUi({ root: options.find((s) => s !== '--no-open'), open: !options.includes('--no-open') });
      console.log(`Deep Lens is open at ${link}\n(cases folder: ${root}; press Ctrl+C here to close)`);
      return;
    }
    case undefined: case 'help': case '--help': return console.log(HELP);
    default: throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  }
}

function need(v: string | undefined, what: string): string {
  if (!v) throw new Error(`missing ${what}\n\n${HELP}`);
  return v;
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
