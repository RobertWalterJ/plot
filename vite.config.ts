/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
/** The short commit the build was made from, or "local" outside a git checkout. */
function commit(): string {
  try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'local'; }
}

export default defineConfig({
  define: {
    __PLOT_VERSION__: JSON.stringify(pkg.version),
    __PLOT_BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __PLOT_COMMIT__: JSON.stringify(commit()),
  },
  base: './',
  plugins: [react()],
  resolve: {
    // Keeps a dependency from writing an unprefixed key to shared localStorage.
    alias: { loglevel: fileURLToPath(new URL('./src/app/loglevel-shim.ts', import.meta.url)) },
  },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
  // The tests work with the same functions as the app (src/core/sameMath.ts).
  test: { setupFiles: [fileURLToPath(new URL('./src/core/sameMath.ts', import.meta.url))] },
});
