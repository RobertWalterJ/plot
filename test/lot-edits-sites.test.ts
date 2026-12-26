/** Random hand edits, one after another, on the measurement sites (SPEC Phase 13): each lies over the plan and no land is lost. */
import { describe, expect, it } from 'vitest';
import { intersection, totalArea, type Polygon, type Pt } from '../src/geometry/index.ts';
import { besidePairs, NO_HAND_LOTS, type HandLots } from '../src/generators/lots/hand.ts';
import { editLots, type LotEdit } from '../src/app/lotEdits.ts';
import { computeFabric, type FabricResult } from '../src/app/subdivide.ts';
import { LotCache } from '../src/generators/lots/index.ts';
import { fabricRequest } from './fabricChecks.ts';
import { MEASUREMENT_SITES } from './measurementSites.ts';

const p = (x: number, y: number): Pt => ({ x, y });
const land = (f: FabricResult): Polygon[] => [...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon)];
const overlaps = (ps: Polygon[]) => ps.reduce((s, a, i) => s + (i + 1 < ps.length ? totalArea(intersection([a], ps.slice(i + 1))) : 0), 0);
let n = 0;
const newId = () => `h${++n}`;

function checkEdits(key: string, steps: number) {
  const layout = MEASUREMENT_SITES.find((s) => s.key === key)!.make(), q = fabricRequest(layout.doc, layout.roads), fab = layout.fab, cache = new LotCache(), whole = totalArea(land(fab));
  let f = computeFabric({ ...q, hand: NO_HAND_LOTS }, cache), hand: HandLots = NO_HAND_LOTS, seed = 7, made = 0, said = 0, worst = 0;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  for (let k = 0; k < steps; k++) {
    const l = pick(f.lots.filter((x) => !x.polygon.holes.length)), side = besidePairs(f.lots).filter((x) => x.a === l || x.b === l)[0], node = pick(l.polygon.outer);
    const e: LotEdit = pick<() => LotEdit>([
      () => ({ kind: 'split-square', of: { lot: l.id } }),
      () => ({ kind: 'remove', of: { lot: l.id } }),
      () => ({ kind: 'retype', of: { lot: l.id }, typology: pick(q.typologies).id }),
      () => (side ? { kind: 'combine', of: [{ lot: side.a.id }, { lot: side.b.id }] } : { kind: 'remove', of: { lot: l.id } }),
      () => ({ kind: 'node', at: node, to: p(node.x + rnd() * 4 - 2, node.y + rnd() * 4 - 2) }),
      () => (side ? { kind: 'line', of: { lot: side.a.id }, with: { lot: side.b.id }, from: side.foot, to: p(side.foot.x + rnd() * 4 - 2, side.foot.y + rnd() * 4 - 2) } : { kind: 'split-square', of: { lot: l.id } }),
    ])();
    const r = editLots(f, hand, e, newId);
    if ('refused' in r) { said++; continue; }
    made++;
    const g = computeFabric({ ...q, hand: r.hand }, cache);
    if (g.hand!.base.length) throw new Error(`${key} step ${k}: ${e.kind} did not lie over the plan`);
    worst = Math.max(worst, Math.abs(totalArea(land(g)) - whole));
    hand = r.hand; f = g;
  }
  return { made, said, worst, overlap: overlaps(land(f)) };
}
describe('random edits on the measurement sites', () => {
  for (const key of ['rect', 'g10', 'suburb']) it(`${key}: every edit lies over the plan and no land is lost`, () => {
    const r = checkEdits(key, 40);
    expect(r.made).toBeGreaterThan(20);
    // The edits themselves lose nothing (above); the lot cutter's own corners can differ by coordinate rounding, which joining two lots closes.
    expect(r.worst).toBeLessThan(2e-5);
    expect(r.overlap).toBeLessThan(1e-3);
  }, 120000);
});
