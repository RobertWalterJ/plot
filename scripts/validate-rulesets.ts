/** Load every ruleset under rulesets/ and report problems. Exits non-zero on any failure. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadRuleset } from '../src/rules/index.ts';

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.json') ? [p] : []; });

let failed = 0;
for (const file of walk('rulesets').filter((f) => !f.endsWith('index.json'))) {
  try {
    const { rulesets: [ruleset], rules } = loadRuleset(JSON.parse(readFileSync(file, 'utf8')));
    const unverified = [...rules.values()].filter((r) => r.rule.status !== 'verified').length;
    console.log(`ok   ${file}: ${rules.size} rules, ${unverified} not yet verified (${ruleset!.sourceVersion})`);
  } catch (err) {
    failed++;
    console.error(`FAIL ${file}\n${(err as Error).message}`);
  }
}
process.exit(failed ? 1 : 0);
