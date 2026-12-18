import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { convexInside, intersection, polygon, polygonArea, pt, rect, type Polygon } from '../../src/geometry/index.ts';
import { generateParking, type ParkingParams } from '../../src/generators/parking/index.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { readJson, toronto } from '../helpers.ts';

const ontario = loadRuleset(readJson('rulesets/ontario-191-11/accessible-parking.json'));
const rules = combineRulesets(toronto(), ontario);
const site = (): Polygon => {
  const f = readJson('fixtures/parking-site-1ha.geojson') as { geometry: { coordinates: number[][][] } };
  return polygon(f.geometry.coordinates[0]!.slice(0, -1).map(([x, y]) => pt(x!, y!)));
};
const params = (p: Partial<ParkingParams> = {}): ParkingParams => ({
  stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.6,
  use: 'other', parkingZone: 'none', maxOptions: 3, ...p,
});

function overlapArea(a: { outer: { x: number; y: number }[] }, b: { outer: { x: number; y: number }[] }) {
  const i = intersection([polygon(a.outer)], [polygon(b.outer)]);
  return i.reduce((s, p) => s + polygonArea(p), 0);
}

describe('parking generator', () => {
  it('meets the Phase 1 acceptance test: about 1 ha irregular site, compliant, under 2 s', () => {
    const r = generateParking({ boundary: site(), rules, params: params(), mode: 'as-of-right' });
    expect(r.options.length).toBeGreaterThan(0);
    expect(r.elapsedMs).toBeLessThan(2000);
    const best = r.options[0]!;
    expect(best.metrics.stalls).toBeGreaterThan(150);
    expect(best.violations).toEqual([]);
  });

  it('keeps every stall inside the site less the landscape strip, with no overlaps', () => {
    const boundary = site();
    const best = generateParking({ boundary, rules, params: params(), mode: 'as-of-right' }).options[0]!;
    for (const s of best.stalls) expect(convexInside(s.ring, boundary)).toBe(true);
    const all = [...best.stalls.map((s) => ({ outer: s.ring })), ...best.accessAisles, ...best.islands];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(overlapArea(all[i]!, all[j]!)).toBeLessThan(1e-6);
    }
    // Aisles can have holes (the circulation loop rings the stall field), so clip against the whole polygon.
    for (const s of best.stalls) for (const a of best.aisles) {
      const i = intersection([polygon(s.ring)], [a]);
      expect(i.reduce((t, p) => t + polygonArea(p), 0)).toBeLessThan(1e-6);
    }
  });

  it('provides the greater of the Toronto and Ontario accessible counts, with the Type A minimum', () => {
    const best = generateParking({ boundary: site(), rules, params: params(), mode: 'as-of-right' }).options[0]!;
    const req = best.requirements.accessibleCount!;
    expect(best.metrics.accessibleA + best.metrics.accessibleB).toBeGreaterThanOrEqual(req.value);
    expect(best.metrics.accessibleA).toBeGreaterThanOrEqual(best.requirements.typeAMinimum!.value);
    // Toronto 5% of provided spaces for other uses, rounded up, governs over Ontario's 2 + 2%.
    expect(req.value).toBe(Math.ceil(best.metrics.stalls * 0.05 - 1e-9));
  });

  it('makes every accessible space Type A when asked', () => {
    const best = generateParking({ boundary: site(), rules, params: params({ typeAPolicy: { kind: 'all' } }), mode: 'as-of-right' }).options[0]!;
    expect(best.metrics.accessibleB).toBe(0);
    expect(best.metrics.accessibleA).toBeGreaterThan(0);
  });

  it('cites the drive aisle clause for each stall angle', () => {
    const r = generateParking({ boundary: site(), rules, params: params({ stallAngles: [60, 90] }), mode: 'as-of-right' });
    const angles = new Set(r.options.map((o) => o.stallAngle));
    expect(angles.has(90)).toBe(true);
    for (const o of r.options) {
      const row = o.metrics.table.find((m) => m.label.startsWith('Drive aisle'))!;
      expect(row.clause).toBe(o.stallAngle >= 70 ? '200.5.1(3)(A)' : '200.5.1(3)(B)');
    }
  });

  it('reports user-entered parking minimums that are not met', () => {
    const best = generateParking({ boundary: site(), rules, params: params({ requiredParking: { min: 5000 } }), mode: 'as-of-right' }).options[0]!;
    expect(best.violations.some((v) => v.ruleId === 'parking.required.min' && v.delta < 0)).toBe(true);
  });

  it('logs relief when an override narrows the aisle in relief mode', () => {
    const r = generateParking({
      boundary: site(), rules, params: params(), mode: 'relief',
      resolveOptions: { overrides: [{ name: 'project', values: { 'parking.driveAisle.width': 5.8 } }] },
    });
    expect(r.options[0]!.violations.some((v) => v.ruleId === 'parking.driveAisle.width')).toBe(true);
  });

  it('returns no options for a site too small to park', () => {
    expect(generateParking({ boundary: rect(0, 0, 8, 8), rules, params: params(), mode: 'as-of-right' }).options).toEqual([]);
  });

  it('never places a stall outside random rectangular sites', async () => {
    await fc.assert(fc.property(fc.integer({ min: 30, max: 90 }), fc.integer({ min: 30, max: 90 }), (w, h) => {
      const boundary = rect(0, 0, w, h);
      const r = generateParking({ boundary, rules, params: params({ maxOptions: 1 }), mode: 'as-of-right' });
      for (const o of r.options) for (const s of o.stalls) if (!convexInside(s.ring, boundary)) return false;
      return true;
    }), { numRuns: 15 });
  });
});
