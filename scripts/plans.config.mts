/** Vitest config for npm run plans: runs only scripts/plans.ts, so the reference plans are never written with npm test. */
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../vite.config.ts';

export default mergeConfig(base, defineConfig({ test: { include: ['scripts/plans.ts'], testTimeout: 3_600_000 } }));
