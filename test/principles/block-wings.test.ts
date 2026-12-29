/** The inside of a development block of any shape (SPEC 26.7). Every block here is invented. */
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, union } from '../../src/geometry/index.ts';
import { blockWings, cutOff, landOf, landOfTown } from '../../src/principles/blockWings.ts';
import { townhouseBlock, townhouseParams } from '../../src/principles/townhouseBlock.ts';

const ring = (...a: [number, number][]) => polygon(a.map(([x, y]) => pt(x, y))), street = (...a: [number, number][]) => ({ points: a.map(([x, y]) => pt(x, y)), width: 16.5 }), h = 8.25, params = townhouseParams();
const PARK = { arms: [ring([0, 63], [36, 63], [36, 122], [0, 122]), ring([107, 63], [143, 63], [143, 122], [107, 122]), ring([37, 0], [106, 0], [106, 62], [37, 62])], block: ring([0, 0], [143.5, 0], [143.5, 122.75], [106.75, 122.75], [106.75, 62.75], [36.75, 62.75], [36.75, 122.75], [0, 122.75]), streets: [street([-20, -h], [160, -h]), street([-h, -20], [-h, 131]), street([143.5 + h, -20], [143.5 + h, 131])] };
const ELL = { arms: [ring([0, 62], [66, 62], [66, 141], [0, 141]), ring([67, 0], [151, 0], [151, 61], [67, 61])], block: ring([0, 0], [151.75, 0], [151.75, 61.75], [66.75, 61.75], [66.75, 141.75], [0, 141.75]), streets: [street([-20, -h], [160, -h]), street([-h, -20], [-h, 150])] };

describe.each([['round a park', PARK, 'backToBackTownhouse'], ['an L', ELL, 'condoTownhouse']] as const)('a development block %s', (_, c, form) => {
  const one = townhouseBlock({ ...c, form, params })!, w = blockWings({ ...c, form, params })!;
  it('is covered by its parts once, with nothing lost and nothing doubled', () => {
    const parts = [...w.wings.map((x) => x.polygon), ...w.bare]; expect(Math.abs(parts.reduce((n, p) => n + polygonArea(p), 0) - polygonArea(c.block))).toBeLessThan(0.01);
    expect(totalArea(difference([c.block], union(parts)))).toBeLessThan(0.01);
  });
  it('has buildings in every arm, with less than half the unplanned land one arrangement leaves', () => {
    const rows = w.wings.flatMap((x) => x.plan.rows.map((r) => r.polygon)); for (const arm of c.arms) expect(totalArea(intersection(rows, [arm]))).toBeGreaterThan(0.15 * polygonArea(arm));
    expect(w.unplanned).toBeLessThan(landOfTown(c.block, one, params).unplanned / 2);
  });
  it('keeps every building in the block and off every other', () => {
    const rows = w.wings.flatMap((x) => x.plan.rows.map((r) => r.polygon)); for (const r of rows) expect(polygonArea(r) - totalArea(intersection([r], [c.block]))).toBeLessThan(0.01);
    expect(rows.reduce((n, r) => n + polygonArea(r), 0) - totalArea(union(rows))).toBeLessThan(0.01);
  });
  it('gives the same again', () => { expect(blockWings({ ...c, form, params })).toEqual(w); });
});
it('leaves a block whole where one arrangement already gives its land a purpose', () => { const w = blockWings({ ...PARK, form: 'condoTownhouse', params })!; expect(w.wings).toHaveLength(1); expect(w.unplanned).toBeLessThan(0.05 * polygonArea(PARK.block)); });
describe('what the land of a block is for', () => {
  const block = ring([0, 0], [100, 0], [100, 100], [0, 100]), home = ring([0, 0], [100, 0], [100, 12], [0, 12]), reach = { yard: 7, strip: 1.5 };
  it('adds up to the block', () => { const l = landOf(block, { bodies: [home], paved: [], walks: [], green: [], needs: 0 }, reach); expect(l.buildings + l.paved + l.yards + l.common + l.unplanned).toBeCloseTo(polygonArea(block), 3); });
  it('counts open land as shared space only up to what the homes need, and a walkway across it gives it no use', () => {
    const green = [ring([0, 20], [100, 20], [100, 100], [0, 100])], walks = [ring([49, 12], [51, 12], [51, 100], [49, 100])], l = landOf(block, { bodies: [home], paved: [], walks, green, needs: 500 }, reach);
    expect(l.common).toBeCloseTo(500, 3); expect(l.unplanned).toBeGreaterThan(7000);
  });
});

it('never leaves a lane that no street reaches, behind the park or anywhere else', () => {
  for (const [c, forms] of [[PARK, ['condoTownhouse', 'stackedTownhouse', 'backToBackTownhouse']], [ELL, ['condoTownhouse', 'stackedTownhouse']]] as const) for (const form of forms) for (const streets of [c.streets, c.streets.slice(1)]) { const w = blockWings({ ...c, streets, form, params }); for (const x of w?.wings ?? []) expect(cutOff(x.plan.lanes, streets), form).toEqual([]); }
  // A lane that stops at a park is caught, and one that meets the street is not.
  const s = [street([0, -h], [100, -h])]; expect(cutOff([ring([10, 20], [16, 20], [16, 60], [10, 60])], s)).toHaveLength(1); expect(cutOff([ring([10, 0], [16, 0], [16, 60], [10, 60])], s)).toEqual([]);
});
