/**
 * Compile a ruleset table (CSV) into a ruleset JSON file, then check it.
 * Usage: npm run import:table -- <table.csv> <out.json> id=<id> name=<name> jurisdiction=<j> document=<title> [version=<v>]
 * Column format: see src/rules/table.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { loadRuleset, RulesetError } from '../src/rules/index.ts';
import { rulesetFromTable } from '../src/rules/table.ts';

const [csvPath, outPath, ...pairs] = process.argv.slice(2);
if (!csvPath || !outPath) {
  console.error('Usage: npm run import:table -- <table.csv> <out.json> id=... name=... jurisdiction=... document=... [version=...]');
  process.exit(2);
}
const kv = Object.fromEntries(pairs.map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
for (const k of ['id', 'name', 'jurisdiction', 'document']) if (!kv[k]) { console.error(`missing ${k}=...`); process.exit(2); }
const { ruleset, problems } = rulesetFromTable(readFileSync(csvPath, 'utf8'), {
  id: kv.id!, name: kv.name!, jurisdiction: kv.jurisdiction!, document: kv.document!, sourceVersion: kv.version,
});
if (problems.length) { console.error(problems.map((p) => `  - ${p}`).join('\n')); process.exit(1); }
try {
  loadRuleset(ruleset);
} catch (e) {
  console.error(e instanceof RulesetError ? e.message : e);
  process.exit(1);
}
writeFileSync(outPath, JSON.stringify(ruleset, null, 2) + '\n');
console.log(`wrote ${outPath}: ${ruleset.rules.length} rules`);
