/**
 * A rounded street corner ought to be drawn about its own middle, so that a block the same both ways is cut the same both ways. It is
 * not today: the rounding starts at one end and leaves a short step at the other. A known fault of an ordinary layout. It is
 * corrected only in the second beginning of the allocation step (SPEC 26.20, `corners-drawn-even`). Invented streets.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { bufferLine, difference, polygonArea, pt, totalArea, union, type Pt } from '../../src/geometry/index.ts';
import { cornerPieces } from '../../src/generators/roads/ends.ts';

/** Round, so that no street meets a corner of the site. */
const SITE = { outer: Array.from({ length: 90 }, (_, k) => pt(90 * Math.cos((k * Math.PI) / 45), 90 * Math.sin((k * Math.PI) / 45))), holes: [] };
/** Two streets crossing at an angle (degrees), and the corners rounded by a radius. */
const corners = (angle: number, radius: number, turn = 0, w = 8.25) => {
  const way = (a: number): Pt[] => { const c = Math.cos(a), s = Math.sin(a); return [pt(-200 * c, -200 * s), pt(200 * c, 200 * s)]; }, row = union([...bufferLine(way(turn), w), ...bufferLine(way(turn + (angle * Math.PI) / 180), w)]);
  return { row, pieces: cornerPieces(SITE, row, [pt(0, 0)], radius, 40, true) };
};
/** The corner itself, and the arc from one street line to the other. */
const parts = (ring: readonly Pt[]) => {
  const long = ring.map((p, i) => Math.hypot(p.x - ring[(i + 1) % ring.length]!.x, p.y - ring[(i + 1) % ring.length]!.y)), n = ring.length;
  const i = ring.findIndex((_, k) => long[k]! + long[(k + n - 1) % n]! === Math.max(...ring.map((_, j) => long[j]! + long[(j + n - 1) % n]!)));
  return { corner: ring[i]!, arc: Array.from({ length: n - 1 }, (_, k) => ring[(i + 1 + k) % n]!) };
};

describe('rounded street corners', () => {
  it.fails('are drawn in an even number of equal steps about their own middle, at any angle (property)', () => {
    return fc.assert(fc.property(fc.integer({ min: 50, max: 130 }), fc.integer({ min: 30, max: 90 }), fc.double({ min: 0, max: 3, noNaN: true }), (angle, r10, turn) => {
      const radius = r10 / 10, { pieces } = corners(angle, radius, turn);
      expect(pieces).toHaveLength(4);
      for (const p of pieces) {
        const { corner, arc } = parts(p.outer), steps = arc.slice(1).map((b, i) => Math.hypot(b.x - arc[i]!.x, b.y - arc[i]!.y)), m = arc[(arc.length - 1) / 2];
        expect(steps.length % 2).toBe(0); expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-6);
        expect(Math.hypot(arc[0]!.x - corner.x, arc[0]!.y - corner.y)).toBeCloseTo(Math.hypot(arc[arc.length - 1]!.x - corner.x, arc[arc.length - 1]!.y - corner.y), 6); expect(m).toBeDefined();
      }
    }), { numRuns: 60 });
  });
  it('tile the site with the streets and the blocks', () => {
    for (const a of [55, 90, 118]) { const { row, pieces } = corners(a, 5), all = union([...row, ...pieces]); expect(totalArea(pieces)).toBeGreaterThan(1); expect(totalArea(difference([SITE], all)) + totalArea(all.flatMap((p) => difference([p], difference([p], [SITE]))))).toBeCloseTo(polygonArea(SITE), 3); }
  });
});
