import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  centroid, convexInside, difference, edgeDirections, intersection, offset, polygon, polygonArea, pt, rect, rotatePolygon, totalArea, union,
} from '../../src/geometry/index.ts';

describe('geometry', () => {
  it('areas, orientation and centroid', () => {
    const sq = rect(0, 0, 100, 100);
    expect(polygonArea(sq)).toBe(10000);
    expect(polygonArea(polygon(sq.outer, [rect(10, 10, 20, 20).outer]))).toBe(9900);
    expect(centroid(sq.outer)).toEqual(pt(50, 50));
  });

  it('offsets inward and outward', () => {
    expect(totalArea(offset([rect(0, 0, 100, 100)], -3))).toBeCloseTo(94 * 94, 6);
    expect(totalArea(offset([rect(0, 0, 10, 10)], -6))).toBe(0);
  });

  it('boolean operations partition area (property)', async () => {
    await fc.assert(fc.property(fc.double({ min: -50, max: 50, noNaN: true }), fc.double({ min: -50, max: 50, noNaN: true }), (dx, dy) => {
      const a = [rect(0, 0, 60, 40)];
      const b = [rect(dx, dy, dx + 30, dy + 30)];
      const inter = totalArea(intersection(a, b));
      const diff = totalArea(difference(a, b));
      expect(inter + diff).toBeCloseTo(2400, 4);
      expect(totalArea(union(a, b))).toBeCloseTo(2400 + 900 - inter, 4);
    }));
  });

  it('keeps holes through booleans', () => {
    const donut = difference([rect(0, 0, 10, 10)], [rect(4, 4, 6, 6)]);
    expect(donut).toHaveLength(1);
    expect(donut[0]!.holes).toHaveLength(1);
    expect(polygonArea(donut[0]!)).toBeCloseTo(96, 6);
  });

  it('convexInside matches a boolean difference (property)', async () => {
    const site = polygon([pt(0, 0), pt(80, 0), pt(80, 50), pt(40, 70), pt(0, 50)], [rect(30, 20, 40, 30).outer]);
    await fc.assert(fc.property(fc.double({ min: -10, max: 85, noNaN: true }), fc.double({ min: -10, max: 75, noNaN: true }), fc.double({ min: 0, max: 3.14, noNaN: true }), (x, y, a) => {
      const stall = rotatePolygon(rect(x, y, x + 2.6, y + 5.6), a, pt(x, y));
      const outside = totalArea(difference([stall], [site]));
      const fast = convexInside(stall.outer, site);
      if (outside > 1e-4) expect(fast).toBe(false);
      // Clipper works to a micron, so a stall it calls inside may poke out by up to about 1e-6 m,
      // which the fast test rightly rejects. Shrunk by 10 microns, it must be accepted.
      if (outside < 1e-9) expect(convexInside(offset([stall], -1e-5)[0]!.outer, site)).toBe(true);
    }), { numRuns: 500 });
  });

  it('edge directions, longest first and deduplicated', () => {
    const dirs = edgeDirections(rect(0, 0, 100, 20).outer);
    expect(dirs).toHaveLength(2);
    expect(dirs[0]).toBeCloseTo(0, 9);
    expect(dirs[1]).toBeCloseTo(Math.PI / 2, 9);
  });
});
