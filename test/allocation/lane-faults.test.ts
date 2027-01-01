/**
 * Known faults of a block with a rear lane, each recorded by a test that fails today (SPEC 26.20). A lane moved by a metre or two
 * changes what is built on it far more than it should. None is corrected here: each waits for the step named beside it, and its test
 * is turned round when that step is done. The land is invented: 96 m by 90 m with streets all round and a townhouse block on the north.
 */
import { describe, expect, it } from 'vitest';
import { polygonArea, pt } from '../../src/geometry/index.ts';
import { allocateAll, laneMoved, planOf, sizedOf, type Plan } from '../../src/app/allocate.ts';
import { lotForm } from '../../src/generators/lots/lotForm.ts';
import { laneLimit } from '../../src/principles/lanes.ts';
import { laneNetwork } from '../../src/principles/laneNetwork.ts';
import { spreadOf } from '../../src/principles/lotSize.ts';
import { blockDoc, box } from './blocks.ts';

const first = planOf(blockDoc({ id: 'even', ring: box(0, 0, 96, 90), lanes: true, planned: [{ id: 'm', use: 'condo_townhouse', ring: box(24, 58, 72, 90) }] }));
/** The block with its lane so that the lots south of it are this deep (m). */
function rowsOf(depth: number): Plan {
  const l = first.fabric.lanes[0]!, y = Math.min(...l.polygon.flatMap((g) => g.outer.map((q) => q.y))), way = Math.sign(l.centreline[1]!.x - l.centreline[0]!.x);
  return planOf(laneMoved(first, l.id, (depth - y) * way)!);
}
const plain = (p: Plan) => p.fabric.lots.map((l) => lotForm(l).plain);
/** A triangle fills half of the rectangle round it. Under this a lot is nearer that than a plain one. */
const WEDGE = 0.75;

describe('a block with a rear lane: known faults', () => {
  it('has the lane and the lots the tests below speak of', () => { expect(first.fabric.lanes).toHaveLength(1); const p = rowsOf(32), y = Math.min(...p.fabric.lanes[0]!.polygon.flatMap((g) => g.outer.map((q) => q.y))); expect(y).toBeCloseTo(32, 3); expect(p.fabric.lots.length).toBeGreaterThan(8); });
  // Step 4: the kinds of home are shared out before the shape of the lots is known, so like halves get unlike homes.
  it.fails('divides two like halves alike', () => {
    const north = rowsOf(32).fabric.lots.filter((l) => l.polygon.outer.every((q) => q.y > 32)), half = (west: boolean) => north.filter((l) => l.polygon.outer.reduce((n, q) => n + q.x, 0) / l.polygon.outer.length < 48 === west).map((l) => `${l.typology} ${Math.round(l.area)}`).sort();
    expect(half(true)).toEqual(half(false));
  });
  // Step 4: the search for a division stops before it reaches one that works, and the repair leaves a lot across the whole block.
  it.fails('leaves no wedge where the lots south of the lane are 33 m deep', () => { for (const x of plain(rowsOf(33))) expect(x).toBeGreaterThan(WEDGE); });
  // Step 3, once the weight of shape is set: the score reads the area of a lot and not its shape.
  it.fails('counts a wedge as further from what is wanted than a plain lot of the same size', () => {
    const l = first.fabric.lots.find((x) => !x.corner && lotForm(x).plain > 0.99)!, r = l.polygon.outer, x = Math.min(...r.map((q) => q.x)), y = Math.min(...r.map((q) => q.y)), w = Math.max(...r.map((q) => q.x)) - x, d = Math.max(...r.map((q) => q.y)) - y;
    // Its front is its whole side on the street, so none of it lies behind a neighbour.
    const wedge = { ...l, polygon: { outer: [pt(x, y), pt(x + 2 * w, y), pt(x, y + d)], holes: [] }, lines: l.lines.map((z) => (z.role === 'front' ? { ...z, a: pt(x, y), b: pt(x + 2 * w, y) } : z)) }; expect(polygonArea(wedge.polygon)).toBeCloseTo(l.area, 0);
    expect(spreadOf([sizedOf(wedge, first.doc)]).cost).toBeGreaterThan(spreadOf([sizedOf(l, first.doc)]).cost + 1);
  });
  // Holds only because a street corner is not drawn about its middle, which keeps most diagonal cuts out. With even corners and nothing else changed it comes to five wedges.
  it('does not come to a plan of wedges', () => { for (const x of plain(allocateAll(first).plan)) expect(x).toBeGreaterThan(WEDGE); }, 240_000);
  // Step 5: a row exactly as deep as the least a lane lot needs is read a millimetre short.
  const ring = (x0: number, y0: number, x1: number, y1: number) => ({ outer: box(x0, y0, x1, y1).map(([x, y]) => pt(x!, y!)), holes: [] });
  const between = (least: number) => laneNetwork({ block: ring(0, 0, 96, 68), fixed: [], row: [ring(-20, -20, 116, 0), ring(-20, 68, 116, 88), ring(-20, 0, 0, 68), ring(96, 0, 116, 68)], width: 6, depth: { least, target: 31, most: 40, street: 28 }, length: laneLimit('length.min'), skew: laneLimit('maxSkew') });
  /** A lane down the middle of the block, with a row of 31 m on each side. */
  const middle = (least: number) => between(least).some((l) => l.centreline.every((q) => Math.abs(q.y - 34) < 0.01));
  it('offers a lane where both rows are just over the least depth', () => expect(middle(30.99)).toBe(true));
  it.fails('offers the same lane where both rows are exactly the least depth', () => expect(middle(31)).toBe(true));
});
