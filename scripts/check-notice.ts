/**
 * Fails when a runtime dependency in package.json has no entry in NOTICE.
 * Every package the built app ships must be credited with its licence (SPEC section 17).
 * Run with: npm run check:notice
 */
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  dependencies?: Record<string, string>;
};
const notice = readFileSync(new URL('../NOTICE', import.meta.url), 'utf8');

/** Font packages are credited as a family under "Fonts". */
const creditedAs = (name: string): string => (name.startsWith('@fontsource/') ? '@fontsource' : name);

const missing = Object.keys(pkg.dependencies ?? {}).filter((name) => !notice.includes(creditedAs(name)));
if (missing.length > 0) {
  console.error(`NOTICE has no credit for: ${missing.join(', ')}. Add name, licence, copyright holder and use.`);
  process.exit(1);
}
console.log(`NOTICE credits all ${Object.keys(pkg.dependencies ?? {}).length} runtime dependencies.`);
