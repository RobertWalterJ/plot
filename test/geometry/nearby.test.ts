/** Trimming a large shape to what matters near a box (src/geometry/nearby.ts) never changes an answer inside the box. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bounds, difference, intersection, pointInPolygon, polygonArea, pt, rect, type Polygon } from '../../src/geometry/index.ts';
import { circlePolygon } from '../../src/generators/roads/ends.ts';
import { nearby, trimRing } from '../../src/geometry/nearby.ts';

const area = (ps: readonly Polygon[]) => ps.reduce((s, p) => s + polygonArea(p), 0);
/** A plate with round holes and a wavy edge: hundreds of corners, like a street network's outline. */
const plate = (): Polygon[] => difference([rect(0, 0, 600, 400)], [
  ...[0, 1, 2, 3, 4, 5].flatMap((i) => [0, 1, 2].map((j) => circlePolygon(pt(70 + i * 92, 70 + j * 130), 38, 0.2))),
  ...[0, 1, 2, 3, 4].map((i) => circlePolygon(pt(60 + i * 120, 400), 30, 0.2)),
]);

describe('the part of a large shape near a box', () => {
  const polys = plate(), at = fc.record({ x: fc.double({ min: -30, max: 630, noNaN: true }), y: fc.double({ min: -30, max: 430, noNaN: true }) });
  it('holds the same points', async () => {
    await fc.assert(fc.property(at, (p) => {
      const near = nearby(polys, { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y });
      expect(near.some((q) => pointInPolygon(p, q))).toBe(polys.some((q) => pointInPolygon(p, q)));
    }), { numRuns: 2000 });
  });
  it('overlaps a shape in the box by the same area', async () => {
    await fc.assert(fc.property(at, fc.double({ min: 1, max: 60, noNaN: true }), fc.double({ min: 1, max: 60, noNaN: true }), (p, w, h) => {
      const lot = rect(p.x, p.y, p.x + w, p.y + h);
      expect(area(intersection([lot], nearby(polys, bounds(lot.outer))))).toBeCloseTo(area(intersection([lot], polys)), 5);
    }), { numRuns: 300 });
  });
  it('has far fewer corners, and keeps a ring that is all inside', () => {
    const lot = { minX: 100, minY: 100, maxX: 110, maxY: 130 }, corners = (ps: readonly Polygon[]) => ps.reduce((s, p) => s + p.outer.length + p.holes.reduce((n, r) => n + r.length, 0), 0);
    expect(corners(nearby(polys, lot))).toBeLessThan(corners(polys) / 4);
    const ring = rect(0, 0, 10, 10).outer;
    expect(trimRing(ring, { minX: -1, minY: -1, maxX: 11, maxY: 11 })).toEqual(ring);
  });
});
