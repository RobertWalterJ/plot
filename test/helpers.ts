import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadRuleset } from '../src/rules/index.ts';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const readJson = (rel: string): unknown => JSON.parse(readFileSync(root + rel, 'utf8'));
export const toronto = () => loadRuleset(readJson('rulesets/toronto-569-2013/chapter-200-parking.json'));

/** The invented confirmed access points stored with a site fixture (SPEC 4.4), as the project keeps them. */
export const fixtureAccess = (rel: string): import('../src/app/access.ts').SiteAccess[] => ((readJson(rel) as { accessPoints?: import('../src/app/access.ts').SiteAccess[] }).accessPoints ?? []);
