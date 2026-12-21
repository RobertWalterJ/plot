/**
 * Writes fixtures/failure-census.json: every lot-sized open piece, landlocked piece and splittable lot on the 11
 * measurement sites, classed by cause (docs/proposals/decision.md, Step 0). Regenerate it when the cutter or the
 * street layout changes on purpose: npm run census (SITES=key,key limits it to some sites; CENSUS_FILE=path writes
 * elsewhere, to compare two runs). It runs under Vitest
 * (scripts/census.config.mts) because the rulesets load through Vite. The output is synthetic: it describes test sites only.
 */
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { failureCensus, lotSizedOpenLand, planMetrics, splittable, type FailureEntry } from '../test/fabricChecks.ts';
import { validityFaults } from '../src/generators/lots/validity.ts';
import { MEASUREMENT_SITES } from '../test/measurementSites.ts';

const FILE = process.env.CENSUS_FILE ?? 'fixtures/failure-census.json';
it('writes the failure census', () => {
const want = process.env.SITES?.split(',');
let old: Record<string, unknown> = {};
try { old = (JSON.parse(readFileSync(FILE, 'utf8')) as { sites: Record<string, unknown> }).sites; } catch { /* first run */ }
const sites: Record<string, { name: string; lots: number; counts: Record<string, number>; metrics: Record<string, number>; entries: FailureEntry[] }> = { ...(old as Record<string, never>) };
for (const s of MEASUREMENT_SITES) {
  if (want && !want.includes(s.key)) continue;
  const t = Date.now();
  const r = s.make();
  const entries = failureCensus(r);
  const counts: Record<string, number> = {};
  for (const e of entries) counts[e.cause] = (counts[e.cause] ?? 0) + 1;
  const m = planMetrics(r);
  const faults = validityFaults({ lots: r.fab.lots, remnants: r.fab.remnants, row: r.roads.row, futureConnections: r.doc.accessPoints.filter((a) => a.movement === 'future-connection').map((a) => a.at), relief: false });
  const irregular = faults.filter((f) => ['notched', 'jagged', 'narrow', 'pinched-frontage', 'vertices', 'no-envelope', 'sharp-angle', 'hull', 'topology'].includes(f.kind)).length;
  const metrics = { merged: m.mergedShare, mergedOld: m.mergedOldShare, backLand: m.backLandShare, red: m.redRemnants, oversized: m.oversized.length, irregular, openLotSized: lotSizedOpenLand(r).length, splittable: splittable(r).genuine.length, potentiallySplittable: splittable(r).potential.length, action: r.fab.lots.filter((l) => l.status === 'action').length, orphans: m.orphans, ms: Date.now() - t };
  sites[s.key] = { name: s.name, lots: m.lots, counts, metrics, entries };
  console.log(`${s.key.padEnd(7)} lots=${m.lots} ${JSON.stringify(counts)} ${JSON.stringify(metrics)}`);
}
writeFileSync(FILE, JSON.stringify({
  source: 'Synthetic: produced by scripts/failure-census.ts from the measurement sites in test/measurementSites.ts. No real parcel or client data.',
  causes: { run: 'cutter failed to divide land deep enough for a lot', depth: 'shallower than the least lot depth: street layout', corner: 'frontage turns a corner or curve', other: 'none of these', landlocked: 'no frontage, no public use', split: 'lot with room for two legal lots whose halves keep the depth ratio' },
  sites,
}, null, 1) + '\n');
}, 3_600_000);
