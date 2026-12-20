/** Vitest config for npm run census: runs only scripts/failure-census.ts, so the census never runs with npm test. */
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../vite.config.ts';

export default mergeConfig(base, defineConfig({ test: { include: ['scripts/failure-census.ts'], testTimeout: 3_600_000 } }));
