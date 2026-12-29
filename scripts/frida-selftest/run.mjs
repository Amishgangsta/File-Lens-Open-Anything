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
// Bundles the probe and runs selftest.py against the traceable app waiting on the forwarded gadget port.
// Python with frida: FILELENS_FRIDA_PYTHON or python3.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(here, 'probe.bundle.js');
await build({ entryPoints: [join(here, 'probe.js')], bundle: true, format: 'iife', platform: 'neutral', mainFields: ['module', 'main'], outfile: out, logLevel: 'warning' });
execFileSync(process.env.FILELENS_FRIDA_PYTHON ?? 'python3', [join(here, 'selftest.py'), join(root, 'electron', 'frida', 'trace.bundle.js'), out], { stdio: 'inherit' });
