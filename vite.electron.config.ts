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
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';
import { readFileSync } from 'node:fs';

// The version shown beside the name in the window (from package.json). The installers are built with
// this file, so the version must be set here as well as in vite.config.ts.
const version = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    electron({
      main: {
        entry: 'electron/main.ts',
        // ws (the connection to Firefox) looks for two optional helper packages. They are not installed, and the bundler puts
        // empty stand-ins in their place, so ws would call a mask() that does not exist and no Firefox scan could start.
        // These two settings make ws use its own code. scripts/check-firefox.mjs proves it in a packaged app.
        vite: { define: { 'process.env.WS_NO_BUFFER_UTIL': '"1"', 'process.env.WS_NO_UTF_8_VALIDATE': '"1"' } },
      },
      preload: {
        input: 'electron/preload.ts',
      },
    }),
  ],
});
