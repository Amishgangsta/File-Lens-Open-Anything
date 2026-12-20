import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    // Several tests read large real files (120 MB packages, 45 MB programs) while Ghidra,
    // baksmali and npm builds run in parallel; 5 s is too short under that load.
    testTimeout: 30_000,
    globals: true,
  },
});
