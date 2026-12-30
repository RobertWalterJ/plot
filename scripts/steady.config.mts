/** Vitest config for npm run steady: runs only scripts/steady.ts, so it is never run with npm test. */
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../vite.config.ts';

export default mergeConfig(base, defineConfig({ test: { include: ['scripts/steady.ts'], testTimeout: 3_600_000 } }));
