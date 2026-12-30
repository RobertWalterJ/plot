/** Vitest config for npm run forms: runs only scripts/forms.ts, so the forms are never all measured with npm test. */
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../vite.config.ts';

export default mergeConfig(base, defineConfig({ test: { include: ['scripts/forms.ts'], testTimeout: 3_600_000 } }));
