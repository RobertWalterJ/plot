import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    // Keeps a dependency from writing an unprefixed key to shared localStorage.
    alias: { loglevel: fileURLToPath(new URL('./src/app/loglevel-shim.ts', import.meta.url)) },
  },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
});
