/** Vitest config for npm run timing: runs only scripts/timing.ts, so the timing harness never runs with npm test. */
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../vite.config.ts';

export default mergeConfig(base, defineConfig({ test: { include: ['scripts/timing.ts'], testTimeout: 3_600_000, fileParallelism: false } }));
