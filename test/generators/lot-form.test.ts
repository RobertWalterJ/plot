/** How plain a lot is and what a lane is used for (SPEC 26.20): measures, never a pass or a fail. Invented shapes. */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { polygonArea, pt, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { laneUse, lotForm, rectangleAround, usedShare } from '../../src/generators/lots/lotForm.ts';

const poly = (r: readonly (readonly [number, number])[]): Polygon => ({ outer: r.map(([x, y]) => pt(x, y)), holes: [] });
const rect = (x0: number, y0: number, x1: number, y1: number) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const turned = (p: Polygon, a: number, dx: number, dy: number): Polygon => ({ outer: p.outer.map((q): Pt => pt(q.x * Math.cos(a) - q.y * Math.sin(a) + dx, q.x * Math.sin(a) + q.y * Math.cos(a) + dy)), holes: [] });

describe('how plain a lot is', () => {
  it('reads a rectangle as whole, a triangle as half, and an L by the land it goes round', () => {
    expect(lotForm({ id: 'a', polygon: rect(0, 0, 12, 33) })).toEqual({ id: 'a', plain: 1, short: 0 });
    expect(lotForm({ id: 'b', polygon: poly([[0, 0], [20, 0], [0, 30]]) }).plain).toBeCloseTo(0.5, 9);
    expect(lotForm({ id: 'c', polygon: poly([[0, 0], [20, 0], [20, 30], [10, 30], [10, 20], [0, 20]]) })).toEqual({ id: 'c', plain: 500 / 600, short: 100 });
  });
  it('is the same however the lot is turned or moved, and is never over 1 (property)', () => fc.assert(fc.property(
    fc.tuple(fc.double({ min: 4, max: 30, noNaN: true }), fc.double({ min: 4, max: 30, noNaN: true })), fc.double({ min: 0, max: 12, noNaN: true }), fc.double({ min: 0, max: 6.28, noNaN: true }), fc.integer({ min: -500, max: 500 }),
    ([w, d], skew, a, by) => {
      const p = poly([[0, 0], [w, 0], [w + skew, d], [skew / 2, d]]), one = lotForm({ id: 'x', polygon: p }), two = lotForm({ id: 'x', polygon: turned(p, a, by, -by) });
      expect(two.plain).toBeCloseTo(one.plain, 6); expect(one.plain).toBeLessThanOrEqual(1); expect(rectangleAround(p.outer)).toBeGreaterThanOrEqual(polygonArea(p) - 1e-6);
    }), { numRuns: 200 }));
});

describe('what a lane is used for', () => {
  const row = [rect(-10, -40, 0, 46), rect(100, -40, 110, 46)], lane = { id: 'n1', polygon: [rect(0, 0, 100, 6)] };
  it('tells lots with a garage on it from lots that only back onto it, a block, and nothing', () => {
    const lots = [{ polygon: rect(0, 6, 40, 40), lane: 'n1' }, { polygon: rect(40, 6, 60, 40) }], u = laneUse(lane, row, lots, [rect(0, -30, 50, 0)]);
    expect(u).toMatchObject({ id: 'n1', lots: 1 }); expect(u.land).toBeCloseTo(600, 6); expect(u.sides).toBeCloseTo(200, 6);
    expect(u.served).toBeCloseTo(40, 6); expect(u.passed).toBeCloseTo(20, 6); expect(u.blocks).toBeCloseTo(50, 6); expect(u.unused).toBeCloseTo(90, 6); expect(usedShare(u)).toBeCloseTo(0.45, 6);
  });
  it('adds up to its two sides, whatever is beside it (property)', () => fc.assert(fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 90 }), fc.integer({ min: 1, max: 40 }), fc.boolean(), fc.boolean()), { maxLength: 6 }), (xs) => {
    const u = laneUse(lane, row, xs.map(([x, w, up, on]) => ({ polygon: up ? rect(x, 6, Math.min(100, x + w), 30) : rect(x, -30, Math.min(100, x + w), 0), ...(on ? { lane: 'n1' } : {}) })), []);
    expect(u.served + u.passed + u.blocks + u.unused).toBeCloseTo(u.sides, 6); expect(u.sides).toBeCloseTo(200, 6);
  }), { numRuns: 100 }));
});
