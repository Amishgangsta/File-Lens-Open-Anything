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
// Builds the File Lens command line and MCP server into dist-agent/ (one file + the Ghidra script).
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, chmodSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] ?? join(root, 'dist-agent');
mkdirSync(join(outDir, 'ghidra'), { recursive: true });
await build({
  entryPoints: [join(root, 'agent', 'bin.ts')],
  bundle: true, platform: 'node', format: 'esm', target: 'node20',
  // The built-in engine's decoders load their WebAssembly from their own package folder (found at run time).
  external: ['iced-x86', '@alexaltea/capstone-js'],
  outfile: join(outDir, 'filelens.mjs'),
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});
copyFileSync(join(root, 'electron', 'ghidra', 'FileLensDecompile.java'), join(outDir, 'ghidra', 'FileLensDecompile.java'));
mkdirSync(join(outDir, 'buildpc'), { recursive: true });
for (const f of ['fl.sh', 'verify.py']) copyFileSync(join(root, 'agent', 'buildpc', f), join(outDir, 'buildpc', f));
chmodSync(join(outDir, 'filelens.mjs'), 0o755);
// Launchers for installed copies: they use the File Lens program's own Node (ELECTRON_RUN_AS_NODE),
// so people do not need Node.js installed. Outside an installed copy they fall back to node.
writeFileSync(join(outDir, 'filelens-agent'), `#!/bin/sh
here="$(dirname "$(readlink -f "$0")")"
for app in "$here/../../filelens" "$here/../../File Lens" "$here/../../MacOS/File Lens"; do
  if [ -x "$app" ]; then ELECTRON_RUN_AS_NODE=1 exec "$app" "$here/filelens.mjs" "$@"; fi
done
exec node "$here/filelens.mjs" "$@"
`);
chmodSync(join(outDir, 'filelens-agent'), 0o755);
writeFileSync(join(outDir, 'filelens-agent.cmd'), `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\nif exist "%~dp0..\\..\\File Lens.exe" (\r\n  "%~dp0..\\..\\File Lens.exe" "%~dp0filelens.mjs" %*\r\n) else (\r\n  node "%~dp0filelens.mjs" %*\r\n)\r\n`);
console.log(`Built ${join(outDir, 'filelens.mjs')}`);
