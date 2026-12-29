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
import { against, complete, experiment, type Experiment } from '../test/experiments.ts';
import { MEASUREMENT_SITES } from '../test/measurementSites.ts';

type Plan = { lots: number; laneLots: number; undecided: number; failing: number; land: Record<string, [number, number]>; thin: [number, number]; rounding: number; corners: [number, number][][] };
const ALL = MEASUREMENT_SITES.flatMap((s) => [{ id: s.key, settings: { lanes: false } }, { id: `${s.key}+`, settings: { lanes: true } }]);
const mm = (v: number) => Math.round(v * 1000) / 1000;

it('writes the reference plans', async () => {
  const want = process.env.SITES?.split(',').map((x) => x.trim()).filter(Boolean), unknown = want?.filter((id) => !ALL.some((r) => r.id === id)) ?? [], file = process.env.PLANS_FILE;
  if (!file) throw new Error('Set PLANS_FILE to the file to write');
  if (unknown.length) throw new Error(`There is no plan called ${unknown.join(', ')}. There are: ${ALL.map((r) => r.id).join(', ')}`);
  const runs = want?.length ? want.map((id) => ALL.find((r) => r.id === id)!) : ALL, was = process.env.AGAINST ? (JSON.parse(readFileSync(process.env.AGAINST, 'utf8')) as Experiment<{ lanes: boolean }, Plan>) : null;
  const now = await experiment('reference plans', runs, ({ lanes }, id, given): Plan => {
    const { doc, roads, fab } = MEASUREMENT_SITES.find((x) => x.key === id.replace('+', ''))!.make({ lanes }); given(doc);
    const f = faultsOnPlan(doc, roads, fab), land: Plan['land'] = {};
    for (const x of f.faults) { const t = land[x.kind] ?? [0, 0]; land[x.kind] = [t[0] + 1, t[1] + x.area]; }
    return { lots: fab.lots.length, laneLots: fab.lots.filter((l) => l.lane).length, undecided: Math.round(totalArea(fab.remnants.filter((r) => !r.use).map((r) => r.polygon)) * 10) / 10, failing: fab.lots.filter((l) => l.violations.length).length, land, thin: [f.thin.count, f.thin.area], rounding: f.rounding.width, corners: fab.lots.map((l) => l.polygon.outer.map((p) => [mm(p.x), mm(p.y)])) };
  });
  writeFileSync(file, JSON.stringify(now));
  complete(now, runs.map((r) => r.id));
  const line = (p: Plan) => `${p.lots} lots, ${p.laneLots} on a lane, ${p.undecided} m2 undecided, ${p.failing} that break a rule, land faults ${JSON.stringify(p.land)}, thin ${p.thin[0]} of ${p.thin[1].toExponential(1)} m2, rounding ${p.rounding.toExponential(1)} m wide`, out: string[] = [];
  const { runs: pairs, notes } = was ? against(now, was) : { runs: [], notes: [] };
  // The widest rounding is told and not compared: it is a measure of the arithmetic, not of the plan.
  const figures = ({ corners: _, rounding: __, thin: ___, ...p }: Plan) => JSON.stringify(p);
  for (const r of now.runs) {
    const o = pairs.find((x) => x.id === r.id)?.was, n = r.result!; out.push(`${r.id.padEnd(8)} ${line(n)}`);
    if (!o) continue;
    const corners = JSON.stringify(o.corners) === JSON.stringify(n.corners), rest = figures(o) === figures(n);
    out.push(corners && rest ? '         the same: every lot corner to a millimetre, and every figure' : `         DIFFERENT in ${[...(corners ? [] : ['lot corners']), ...(rest ? [] : ['figures'])].join(' and ')}. WAS ${line(o)}`);
  }
  out.push(...notes);
  process.stdout.write(`${out.join('\n')}\n`);
  expect(now.missing).toEqual([]);
});
