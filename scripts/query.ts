/**
 * Ask a ruleset what a rule requires, and why.
 *   npm run query -- <ruleset path> <rule id> [name=value ...]
 *   npm run query -- rulesets/toronto-569-2013/chapter-200-parking.json parking.driveAisle.width stallAngle=60
 */
import { readFileSync } from 'node:fs';
import { loadRuleset, resolve, type Value } from '../src/rules/index.ts';

const [file, ruleId, ...pairs] = process.argv.slice(2);
if (!file || !ruleId) {
  console.error('Usage: npm run query -- <ruleset.json> <rule id> [name=value ...]');
  process.exit(2);
}
const parse = (v: string): Value => (v === 'true' ? true : v === 'false' ? false : v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v);
const context = Object.fromEntries(pairs.map((p) => { const i = p.indexOf('='); return [p.slice(0, i), parse(p.slice(i + 1))]; }));

const loaded = loadRuleset(JSON.parse(readFileSync(file, 'utf8')));
const req = resolve(loaded, ruleId, context);
const sign = req.comparator === 'min' ? 'at least' : 'at most';
console.log(`${req.title}: ${sign} ${req.value} ${req.unit}`);
console.log(`${req.citation.document}, ${req.citation.clause}${req.citation.amendedBy ? ` [By-law: ${req.citation.amendedBy.join('; ')}]` : ''}`);
console.log(`"${req.citation.text}"`);
if (req.status !== 'verified') console.log(`Status: ${req.status} (not yet verified by a reviewer)`);
