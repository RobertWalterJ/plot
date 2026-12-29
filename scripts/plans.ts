/**
 * The 22 reference plans (11 synthetic sites, with and without rear lanes): their figures and every lot corner, written to a
 * file to set beside another version's (SPEC 26.13). Evidence of what a change does, not a test of what is right.
 *   PLANS_FILE=a.json npm run plans                 write them
 *   PLANS_FILE=b.json AGAINST=a.json npm run plans  write them and list the plans that differ
 *   SITES=rect,g10+                                 only these ("+" is with lanes)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { totalArea } from '../src/geometry/index.ts';
import { faultsOnPlan } from '../src/app/landAccount.ts';
import { complete, experiment, type Experiment } from '../test/experiments.ts';
import { MEASUREMENT_SITES } from '../test/measurementSites.ts';

type Plan = { lots: number; laneLots: number; undecided: number; failing: number; land: Record<string, [number, number]>; thin: [number, number]; rounding: number; corners: [number, number][][] };
const ALL = MEASUREMENT_SITES.flatMap((s) => [{ id: s.key, settings: { lanes: false } }, { id: `${s.key}+`, settings: { lanes: true } }]);
const mm = (v: number) => Math.round(v * 1000) / 1000;

it('writes the reference plans', async () => {
  const want = process.env.SITES?.split(','), runs = want ? want.map((id) => ALL.find((r) => r.id === id) ?? { id, settings: { lanes: false } }) : ALL, file = process.env.PLANS_FILE;
  if (!file) throw new Error('Set PLANS_FILE to the file to write');
  const now = await experiment('reference plans', runs, ({ lanes }, id): Plan => {
    const s = MEASUREMENT_SITES.find((x) => x.key === id.replace('+', '')); if (!s) throw new Error(`There is no site called ${id}`);
    const { doc, roads, fab } = s.make({ lanes }), f = faultsOnPlan(doc, roads, fab), land: Plan['land'] = {};
    for (const x of f.faults) { const t = land[x.kind] ?? [0, 0]; land[x.kind] = [t[0] + 1, t[1] + x.area]; }
    return { lots: fab.lots.length, laneLots: fab.lots.filter((l) => l.lane).length, undecided: Math.round(totalArea(fab.remnants.filter((r) => !r.use).map((r) => r.polygon)) * 10) / 10, failing: fab.lots.filter((l) => l.violations.length).length, land, thin: [f.thin.count, f.thin.area], rounding: f.rounding.width, corners: fab.lots.map((l) => l.polygon.outer.map((p) => [mm(p.x), mm(p.y)])) };
  });
  writeFileSync(file, JSON.stringify(now));
  complete(now, runs.map((r) => r.id));
  const line = (p: Plan) => `${p.lots} lots, ${p.laneLots} on a lane, ${p.undecided} m2 undecided, ${p.failing} that break a rule, land faults ${JSON.stringify(p.land)}, thin ${p.thin[0]} of ${p.thin[1].toExponential(1)} m2, rounding ${p.rounding.toExponential(1)} m wide`, out: string[] = [];
  const was = process.env.AGAINST ? (JSON.parse(readFileSync(process.env.AGAINST, 'utf8')) as Experiment<unknown, Plan>) : null;
  for (const r of now.runs) {
    const o = was?.runs.find((x) => x.id === r.id)?.result, n = r.result!; if (was && !o) throw new Error(`${r.id} is not in the file to compare with`);
    out.push(`${r.id.padEnd(8)} ${line(n)}`);
    if (o) out.push(JSON.stringify(o.corners) === JSON.stringify(n.corners) ? '         every lot corner the same to a millimetre' : `         WAS ${line(o)}`);
  }
  process.stdout.write(`${out.join('\n')}\n`);
  expect(now.missing).toEqual([]);
});
