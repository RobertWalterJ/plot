import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadRuleset } from '../src/rules/index.ts';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const readJson = (rel: string): unknown => JSON.parse(readFileSync(root + rel, 'utf8'));
export const toronto = () => loadRuleset(readJson('rulesets/toronto-569-2013/chapter-200-parking.json'));
