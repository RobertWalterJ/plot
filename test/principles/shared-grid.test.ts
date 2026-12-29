/** One grid for a neighbourhood on both sides of its main street (SPEC 6.12). Every site is invented. */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { bufferLine, intersection, polygon, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { sharedGrids, sanitiseFrames, type SharedGridInput } from '../../src/principles/sharedGrid.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Polygon => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]);
/** Land 240 m wide between two streets that run east and west, with its main street up the middle. `h`: from centreline to centreline. */
const between = (h: number, below: number, above: number, more: Partial<SharedGridInput> = {}): SharedGridInput => ({
  land: box(0, below / 2, 240, h - above / 2), site: box(-20, -below / 2, 260, h + above / 2), noBuild: [], blocks: [],
  spine: { id: 'm', shape: [pt(120, 0), pt(120, h)], width: 20 }, inside: [],
  round: [{ id: 's', shape: [pt(-20, 0), pt(260, 0)], width: below }, { id: 'n', shape: [pt(-20, h), pt(260, h)], width: above }, { id: 'w', shape: [pt(-10, 0), pt(-10, h)], width: 20 }, { id: 'e', shape: [pt(250, 0), pt(250, h)], width: 20 }],
  junctions: [], junctionSpacing: 60, doors: [], local: { roadClass: 'local', width: 20, minRadius: 0 }, bendRadius: 0, edgeDepth: 28,
  row: { target: 28, least: 25, most: 33, lane: 6 }, blockLength: 120, minAngle: Math.PI / 3, ...more,
});
const best = (q: SharedGridInput) => sharedGrids(q).sort((a, b) => a.waste - b.waste)[0]!;
const across = (q: SharedGridInput) => best(q).frame.crossings.map((c) => c.at.y);

describe('a grid shared by both sides of a main street', () => {
  it('puts the street where two rows and a lane fit on each side of it', () => {
    const y = across(between(164, 20, 20));
    expect(y).toHaveLength(1);
    expect(y[0]).toBeCloseTo(82, 0);
  });
  it('allows for a wider street on one side', () => {
    expect(across(between(167, 26, 20))[0]).toBeCloseTo(85, 0);
  });
  it('carries its streets across the main street, the two sides in line', () => {
    const r = best(between(328, 20, 20));
    expect(r.frame.crossings.every((c) => c.sides === 'both')).toBe(true);
    for (const c of r.frame.crossings) expect(r.centrelines.filter((l) => l.points.some((p) => Math.hypot(p.x - c.at.x, p.y - c.at.y) < 1e-6))).toHaveLength(2);
  });
  it('stops a street at the main street where a fixed block is across it, and never enters the block', () => {
    const block = box(130, 60, 200, 260), q = between(328, 20, 20, { blocks: [block] }), r = best(q);
    expect(r.frame.crossings.some((c) => c.sides === 'left')).toBe(true);
    for (const l of r.centrelines) expect(totalArea(intersection(bufferLine(l.points, 10), [block]))).toBeLessThan(2);
  });
  it('keeps the crossings on record, and moves only one that something is now in the way of', () => {
    const q = between(328, 20, 20), held = { spine: 'm', across: 0, crossings: [{ at: pt(120, 92), sides: 'both' as const }, { at: pt(120, 236), sides: 'both' as const }] };
    for (const y of [92, 236]) expect(Math.min(...across({ ...q, held }).map((v) => Math.abs(v - y)))).toBeLessThan(1e-6);
    // A block now stands over the east side of the first one: the west side of it holds.
    const r = best({ ...q, held, blocks: [box(140, 70, 210, 115)] });
    expect(r.frame.crossings.find((c) => Math.abs(c.at.y - 92) < 1e-6)?.sides).toBe('left');
    expect(r.frame.crossings.some((c) => Math.abs(c.at.y - 236) < 1e-6 && c.sides === 'both')).toBe(true);
  });
  it('is not offered where the main street bends too much for one grid', () => {
    expect(sharedGrids(between(328, 20, 20, { spine: { id: 'm', shape: [pt(60, 0), pt(120, 160), pt(60, 328)], width: 20 } }))).toEqual([]);
  });
  it('gives the same streets each time, inside the site and clear of fixed blocks, whatever the size', async () => {
    await fc.assert(fc.property(fc.integer({ min: 150, max: 520 }), fc.integer({ min: 0, max: 60 }), fc.integer({ min: 40, max: 160 }), (h, dx, tall) => {
      const block = box(135 + dx / 4, 40, 200, 40 + Math.min(tall, h - 90)), q = between(h, 20, 20, { blocks: [block] }), a = sharedGrids(q);
      expect(sharedGrids(q)).toEqual(a);
      for (const g of a) for (const l of g.centrelines) {
        expect(l.points.every((p: Pt) => Number.isFinite(p.x) && p.x > -21 && p.x < 261 && p.y > -11 && p.y < h + 11)).toBe(true);
        expect(totalArea(intersection(bufferLine(l.points, 10), [block]))).toBeLessThan(2);
      }
    }), { numRuns: 25 });
  }, 30_000);
  it('comes back from a saved project, without what is not a record', () => {
    const f = { spine: 'm', across: 0.2, crossings: [{ at: { x: 1, y: 2 }, sides: 'both' }] };
    expect(sanitiseFrames([f, null, { spine: 3 }, { ...f, crossings: [{ at: null }] }])).toEqual([f, { ...f, crossings: [] }]);
    expect(sanitiseFrames(undefined)).toEqual([]);
  });
});
