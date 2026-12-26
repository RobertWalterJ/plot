/** Sidewalks where streets meet (SPEC 6.4): crossings, curb ramps and tactile strips. The streets are synthetic. */
import { describe, expect, it } from 'vitest';
import { bufferLine, difference, intersection, offset, pt, totalArea, union, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { streetPlanOf } from '../../src/app/streetModel.ts';
import { SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { layoutStreets } from '../fabricChecks.ts';
import { streetPlan, type PlanStreet } from '../../src/principles/streetPlan.ts';
import { streetRules, streetSection } from '../../src/principles/streetSection.ts';

const vaughan = loadCombined(['street-standards/vaughan']), at = pt(0, 0), WIDTH = { local: 17.5, collector: 24 };
type Way = [Pt[], keyof typeof WIDTH, boolean?];
const plan = (ways: Way[]) => {
  const streets = ways.map(([centreline, roadClass, flip], i): PlanStreet => ({ id: `s${i}`, roadClass, centreline, section: streetSection(vaughan, roadClass, WIDTH[roadClass]), flip: !!flip }));
  const row = union(ways.flatMap(([l, c]) => bufferLine(l, WIDTH[c] / 2)));
  return { row, ...streetPlan({ streets, row, bulbs: [], junctions: [{ at, ids: streets.map((s) => s.id) }], curb: () => 8, shoulder: 9, drives: [], homes: [], busy: [], quiet: [], value: streetRules(vaughan).value }) };
};
const along: Pt[] = [pt(-60, 0), pt(60, 0)], up: Pt[] = [at, pt(0, 60)];
const cases: Record<string, { ways: Way[]; crossings: number }> = {
  'a local street onto a collector': { ways: [[along, 'collector'], [up, 'local']], crossings: 2 },
  'two local streets crossing': { ways: [[along, 'local'], [[pt(0, -60), pt(0, 60)], 'local']], crossings: 2 },
  'a slanted junction': { ways: [[along, 'local'], [[at, pt(28, 56)], 'local']], crossings: 1 },
  'three streets at 120 degrees': { ways: [[[at, pt(0, -60)], 'local'], [[at, pt(52, 30)], 'local'], [[at, pt(-52, 30)], 'local']], crossings: 3 },
  'four streets of two widths': { ways: [[along, 'collector'], [up, 'local'], [[at, pt(3, -60)], 'collector']], crossings: 4 },
};
const touches = (a: Polygon, b: readonly Polygon[]) => totalArea(intersection(offset([a], 0.05), b)) > 1e-4;

describe('sidewalks at corners', () => {
  for (const [name, c] of Object.entries(cases)) it(`crosses to a sidewalk at both ends, with a ramp and a tactile strip at each curb: ${name}`, () => {
    const p = plan(c.ways);
    expect(p.crosswalks).toHaveLength(c.crossings);
    expect(p.ramps).toHaveLength(2 * c.crossings);
    expect(p.tactile).toHaveLength(2 * c.crossings);
    for (const x of p.crosswalks) {
      // On the pavement only, and a sidewalk waits at either curb.
      expect(totalArea(difference([x], p.pavement))).toBeLessThan(0.01);
      expect(intersection(offset([x], 0.05), p.walks).filter((q) => totalArea([q]) > 1e-3).length).toBeGreaterThanOrEqual(2);
      expect(p.ramps.filter((r) => touches(r, [x]))).toHaveLength(2);
    }
    expect(totalArea(difference(p.ramps, p.walks))).toBeLessThan(0.01);
    expect(totalArea(difference(p.tactile, p.ramps))).toBeLessThan(0.01);
    expect(totalArea(intersection(p.walks, p.pavement))).toBeLessThan(0.01);
    expect(totalArea(difference(p.walks, p.row))).toBeLessThan(0.01);
  });

  it('sets the tactile strip back from the curb by the distance and depth in O. Reg. 191/11', () => {
    const p = plan([[along, 'local'], [up, 'local']]), curb = offset(p.pavement, 0.149);
    expect(totalArea(intersection(p.tactile, curb))).toBeLessThan(0.01);
    // Square to the curb on the far side: the width of the sidewalk by 0.61 m.
    const far = p.tactile.filter((t) => t.outer.every((q) => q.y < 0));
    if (far.length) expect(totalArea(far)).toBeCloseTo(1.5 * 0.61, 1);
  });

  it('draws no crossing to a curb without a sidewalk, and stops the sidewalk at the one it meets', () => {
    // The sidewalk of the street running through is on the side the other leaves from, so there is nothing to reach across it.
    const sides = [false, true].map((flip) => plan([[along, 'local', flip], [up, 'local']])), near = sides.find((p) => p.walks.every((w) => w.outer.every((q) => q.y > 0)))!;
    expect(near).toBeDefined();
    for (const x of near.crosswalks) expect(x.outer.every((q) => q.y > 0)).toBe(true);
    expect(near.crosswalks).toHaveLength(1);
    expect(near.walks.length).toBeLessThanOrEqual(2);
  });

  it('gives the sample subdivision ramps at both ends of every crossing', () => {
    const { doc, roads } = layoutStreets(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS), p = streetPlanOf(doc, roads, null);
    expect(p.crosswalks.length).toBeGreaterThan(3);
    // Two crossings can share a corner, so a ramp can touch both.
    for (const x of p.crosswalks) expect(p.ramps.filter((r) => touches(r, [x])).length).toBeGreaterThanOrEqual(2);
    expect(totalArea(intersection(p.walks, p.pavement))).toBeLessThan(0.05);
  });
});
