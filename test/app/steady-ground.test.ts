/**
 * A hair's difference in the outline, less than any survey can measure, leaves the street land and the ground each lot row
 * takes as they were (SPEC 26.17). The sites are invented.
 */
import { describe, expect, it } from 'vitest';
import { blockStrips, type StripSettings } from '../../src/generators/lots/cutter.ts';
import { difference, polygon, polygonArea, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { computeRoads, roadsAsked } from '../../src/app/subdivide.ts';
import { cornersOf, nudged, NUDGES, proposed, steadySite } from '../steady.ts';

const settings: StripSettings = { convexTurn: Math.PI / 9, concaveTurn: Infinity, vertexTurn: Math.PI / 9, convexRadius: 30, concaveRadius: 0, minChain: 4.5, maxDepth: 40, rearTolerance: 0.3, straightTolerance: 1, minFrontage: 9, minDepth: 25, cornerReach: 40, minEdge: 1, sideSkew: 15, pivot: 2, steady: true };
const apart = (a: readonly Polygon[], b: readonly Polygon[]) => totalArea(difference([...a], [...b])) + totalArea(difference([...b], [...a]));
const CASES = ['fixed', 'trapezoid', 'rect', 'nearSquare'].flatMap((k) => { const d = { ...proposed(steadySite(k)), blockShares: true as const }; return cornersOf(d).flatMap((c) => NUDGES.map((by) => ({ k, c, by, d }))); });
const LEAST = 0.5, at = new Map<string, ReturnType<typeof computeRoads>>();
const roadsOf = (k: string, d: Parameters<typeof roadsAsked>[0]) => { let r = at.get(k); if (!r) at.set(k, (r = computeRoads(roadsAsked(d)))); return r; };

describe('land moved by a hair', () => {
  it.each(CASES)('keeps the street land of $k with corner $c moved $by m', ({ k, c, by, d }) => {
    expect(apart(computeRoads(roadsAsked(nudged(d, c, by))).row, roadsOf(k, d).row)).toBeLessThan(LEAST + 400 * by);
  });
  it.each(CASES)('keeps the rows of $k with corner $c moved $by m', ({ k, c, by, d }) => {
    const base = roadsOf(k, d), next = computeRoads(roadsAsked(nudged(d, c, by)));
    const rows = (r: typeof base) => r.blocks.map((b) => blockStrips(b, r.row, settings).strips.map((x) => polygon(x.ring)).sort((a, z) => polygonArea(z) - polygonArea(a)));
    const a = rows(base).flat(), b = rows(next).flat(); expect(b.length).toBe(a.length);
    for (const x of a) expect(Math.min(...b.map((y) => apart([x], [y]))), `${Math.round(polygonArea(x))} m2`).toBeLessThan(5 + 400 * by);
  });
});
