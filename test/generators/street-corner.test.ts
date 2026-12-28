import { describe, expect, it } from 'vitest';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { difference, polygon, pointInPolygon, polygonArea, pt, rect, totalArea, type Pt } from '../../src/geometry/index.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { freshDoc, defaultPresetIds, migrateDoc } from '../../src/app/docmodel.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { suggestionsFor } from '../../src/app/suggestions.ts';

/** Two streets of an invented site that end on each other at (200, 100): one from the north, the other leaving at an angle from it. */
const site = polygon(rect(0, 0, 500, 500).outer), at = pt(200, 100);
const leaving = (deg: number): Pt => pt(at.x + 220 * Math.sin((deg * Math.PI) / 180), at.y + 220 * Math.cos((deg * Math.PI) / 180));
const rules = loadCombined(defaultPresetIds(freshDoc()));
const roads = (deg: number, wa: number, wb: number, keepOut: ReturnType<typeof polygon>[] = []) => generateRoads({
  site, rules, minBlockArea: 100, keepOut,
  centrelines: [{ id: 'a', points: [pt(200, 480), at], roadClass: 'local', ownWidth: wa }, { id: 'b', points: [at, leaving(deg)], roadClass: 'local', ownWidth: wb }],
});
/** Where the outside street lines of the two meet: x = 200 - wa/2, and b's line offset away from a. */
const outside = (deg: number, wa: number, wb: number): Pt => {
  const r = (deg * Math.PI) / 180, u = pt(Math.sin(r), Math.cos(r)), n = pt(-u.y * -1, u.x * -1), p = pt(at.x + (n.y < 0 ? n.x : -n.x) * wb / 2, at.y + (n.y < 0 ? n.y : -n.y) * wb / 2), x = at.x - wa / 2;
  return pt(x, p.y + (u.y * (x - p.x)) / u.x);
};

describe('the outside of a corner between two streets (SPEC 4.6)', () => {
  for (const deg of [75, 90, 105, 120, 135]) for (const [wa, wb] of [[30, 20], [20, 30], [20, 20], [26, 18]] as const) it(`${deg} degrees, ${wa} m and ${wb} m: the street lines run on until they meet`, () => {
    const out = roads(deg, wa, wb), m = outside(deg, wa, wb), l = Math.hypot(m.x - at.x, m.y - at.y), near = pt(m.x + ((at.x - m.x) / l) * 0.3, m.y + ((at.y - m.y) / l) * 0.3);
    expect(out.row.some((p) => pointInPolygon(near, p))).toBe(true);
    // And no further.
    const past = pt(m.x - ((at.x - m.x) / l) * 0.3, m.y - ((at.y - m.y) / l) * 0.3);
    expect(out.row.some((p) => pointInPolygon(past, p))).toBe(false);
    expect(totalArea(out.row) + totalArea(out.blocks) + totalArea(out.remnants)).toBeCloseTo(polygonArea(site), 3);
    expect(out.blocked).toBeUndefined();
  });
  it('a street with two points in one place, or that doubles back, breaks nothing', () => {
    for (const points of [[at, at, pt(400, 100)], [at, pt(205, 470)], [at, pt(200, 10)], [at, pt(203, 10)], [at, pt(160, 10)]]) {
      const out = generateRoads({ site, rules, minBlockArea: 100, centrelines: [{ id: 'a', points: [pt(200, 480), at], roadClass: 'local', ownWidth: 30 }, { id: 'b', points, roadClass: 'local', ownWidth: 20 }] });
      expect(totalArea(out.row) + totalArea(out.blocks) + totalArea(out.remnants)).toBeCloseTo(polygonArea(site), 3);
    }
  });
  const shape = polygon([pt(100, 20), pt(330, 20), pt(330, 90), pt(200, 90), pt(200, 100), pt(185, 100), pt(185, 140), pt(100, 140)]);
  it('a fixed block over the corner keeps its shape, and the missing part is reported', () => {
    const out = roads(90, 30, 20, [shape]);
    expect(totalArea(difference([shape], out.blocks))).toBeLessThan(0.01);
    expect(out.blocked).toHaveLength(1); expect(totalArea(out.blocked![0]!.land)).toBeCloseTo(150, 0);
  });
  it('the offer to trim that block completes the corner, and only that', () => {
    const doc = migrateDoc({ ...freshDoc(), mode: 'subdivision', boundary: site.outer, streets: [{ id: 'a', points: [pt(200, 500), at], roadClass: 'local', width: 30, keep: true }, { id: 'b', points: [at, pt(500, 100)], roadClass: 'local', width: 20, keep: true }], planned: [{ id: 'm', item: 'i', use: 'mixed_use', ring: shape.outer, keep: true }], brief: [{ id: 'i', use: 'mixed_use', count: 1, area: null }] } as never);
    const find = (d: typeof doc) => { const { roads: r, fabric } = layoutOf(d); return suggestionsFor({ doc: d, roads: r, fabric, gradeStandard: false }).open.filter((x) => x.kind === 'street-corner'); };
    const [s] = find(doc); expect(s?.gauge.value).toBeCloseTo(150, 0); expect(s!.affects[0]).toMatch(/fixed/); expect(doc.planned[0]!.ring).toEqual(shape.outer);
    const next = { ...doc, ...s!.patch };
    expect(polygonArea(shape) - polygonArea(polygon([...next.planned[0]!.ring]))).toBeCloseTo(150, 0);
    expect(next.planned[0]!.keep).toBe(true); expect(find(next)).toHaveLength(0);
  });
});
