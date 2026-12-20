import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// The version shown beside the name in the window (from package.json).
const version = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  test: {
    environment: 'node',
    // Several tests read large real files (120 MB packages, 45 MB programs) while Ghidra,
    // baksmali and npm builds run in parallel; 5 s is too short under that load.
    testTimeout: 30_000,
    globals: true,
  },
});
