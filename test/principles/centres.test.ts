import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Pt } from '../../src/geometry/index.ts';
import { detours, findCentres, neighbourhoodRule, walkArea, type CentresInput } from '../../src/principles/centres.ts';
import { buildGraph } from '../../src/principles/network.ts';

const pt = (x: number, y: number): Pt => ({ x, y });
/** Streets given as lines, with a home every 20 m beside the first `n` of them. */
function town(lines: Pt[][], more: Partial<CentresInput> = {}): CentresInput {
  const homes = lines.flatMap((l) => l.slice(1).flatMap((b, i) => {
    const a = l[i]!, len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.round(len / 20);
    return Array.from({ length: n }, (_, k) => ({ at: pt(a.x + ((b.x - a.x) * (k + 0.5)) / n, a.y + ((b.y - a.y) * (k + 0.5)) / n), units: 1 }));
  }));
  return { graph: buildGraph(lines.map((points, i) => ({ id: `s${i}`, points, kind: 'street' as const }))), homes, streets: lines.map((points) => ({ points, busy: false })), propose: true, shops: { room: 0, store: 100, least: 300, main: 1000 }, ...more };
}
const ROAD = [pt(0, 0), pt(2000, 0)];

describe('neighbourhood centres', () => {
  it('counts the homes within the walk of a centre, by hand', () => {
    // 100 homes at 10, 30, ... 1990 m along one street; a centre at 1000 m reaches those from 610 to 1390 m: 40.
    const r = findCentres(town([ROAD], { propose: false, fixed: [{ at: pt(1000, 0) }] }));
    expect(neighbourhoodRule('walk').value).toBe(400);
    expect(r.centres).toHaveLength(1);
    expect(r.centres[0]).toMatchObject({ homes: 40, floor: 0, block: false });
    expect(r.share).toBeCloseTo(0.4, 9);
    expect(r.shopShare).toBe(0);
  });
  it('adds centres until the goal is met', () => {
    const r = findCentres(town([ROAD]));
    expect(r.centres).toHaveLength(2);
    expect(r.share).toBeCloseTo(0.8, 9);
    expect(findCentres(town([ROAD], { goal: 0.3 })).centres).toHaveLength(1);
  });
  it('lets the shops people support decide how many centres have shops', () => {
    const shops = (room: number, shopCentres?: number) => findCentres(town([ROAD], { shops: { room, store: 100, least: 300, main: 1000 }, ...(shopCentres === undefined ? {} : { shopCentres }) }));
    const open = (r: ReturnType<typeof shops>) => r.centres.filter((c) => c.floor > 0);
    expect(open(shops(299))).toHaveLength(0);
    expect(open(shops(900))).toHaveLength(1);
    expect(open(shops(900))[0]!.floor).toBe(900);
    // 40% of the homes each: 800 m2 to the second leaves 1,200 m2 to the main centre.
    expect(open(shops(2000)).map((c) => c.floor)).toEqual([1200, 800]);
    // The places do not depend on the shops, so the share is the same.
    expect(shops(299).share).toBe(shops(2000).share);
    // The person may ask for more than the homes support, and is told.
    expect(open(shops(100, 2))).toHaveLength(2);
    expect(shops(100, 2).over).toBe(true);
    expect(open(shops(2000, 0))).toHaveLength(0);
  });
  it('proposes none where one walk covers a small site, unless the person asks for one', () => {
    const small = town([[pt(0, 0), pt(500, 0)]]);
    expect(findCentres(small).centres).toHaveLength(0);
    expect(findCentres({ ...small, add: 1 }).centres).toHaveLength(1);
  });
  it('takes a place on a main street where it costs few homes', () => {
    const side = [pt(1000, 0), pt(1000, 60)], q = town([ROAD, side], { goal: 0.3 });
    expect(findCentres({ ...q, streets: [{ points: ROAD, busy: false }, { points: side, busy: true }] }).centres[0]!.busy).toBe(true);
  });
  it('keeps the places of shops already on the plan, with their floor', () => {
    const r = findCentres(town([ROAD], { fixed: [{ at: pt(300, 0), floor: 1500 }], shops: { room: 1000, store: 100, least: 300, main: 1000 } }));
    expect(r.centres[0]).toMatchObject({ at: pt(300, 0), block: true, floor: 1500 });
    expect(r.over).toBe(true);
    expect(r.centres.length).toBeGreaterThan(1);
  });
  it('draws only the streets within the walk', () => {
    const len = (parts: [Pt, Pt][]) => parts.reduce((s, [a, b]) => s + Math.hypot(a.x - b.x, a.y - b.y), 0), { graph } = town([ROAD, [pt(1000, 0), pt(1000, 900)]]);
    expect(len(walkArea(graph, pt(1000, 0), 400))).toBeCloseTo(1200, 6);
    expect(len(walkArea(graph, pt(100, 0), 400))).toBeCloseTo(500, 6);
  });
  it('measures a walk round a corner against the straight line', () => {
    const graph = buildGraph([{ id: 'l', points: [pt(0, 0), pt(300, 0), pt(300, 400)], kind: 'street' }]);
    // 700 m on foot for 500 m in a straight line.
    expect(detours(graph, [pt(0, 0), pt(300, 400)])).toMatchObject({ typical: 1.4, over: 0, limit: 1.5, trips: 2 });
    expect(detours(graph, [pt(0, 0), pt(10, 0)])).toBeNull();
  });
  it('holds for any grid: shares in range, floor never above what homes support, and more centres never reach fewer', () => {
    fc.assert(fc.property(fc.integer({ min: 2, max: 5 }), fc.integer({ min: 2, max: 4 }), fc.integer({ min: 150, max: 350 }), fc.integer({ min: 0, max: 4000 }), (nx, ny, gap, room) => {
      const lines = [...Array.from({ length: nx }, (_, i) => [pt(i * gap, 0), pt(i * gap, (ny - 1) * gap)]), ...Array.from({ length: ny }, (_, j) => [pt(0, j * gap), pt((nx - 1) * gap, j * gap)])];
      const q = town(lines, { shops: { room, store: 100, least: 300, main: 1000 } }), r = findCentres(q), one = findCentres({ ...q, fixed: r.centres.map((c) => ({ at: c.at })), add: 1 });
      expect(r.shopShare).toBeLessThanOrEqual(r.share + 1e-9);
      expect(r.share).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.centres.reduce((s, c) => s + c.floor, 0)).toBeLessThanOrEqual(room + r.centres.length);
      expect(one.share).toBeGreaterThanOrEqual(r.share - 1e-9);
      expect(findCentres(q)).toEqual(r);
    }), { numRuns: 25 });
  }, 30_000);
});
