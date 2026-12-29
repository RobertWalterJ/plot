/**
 * Land counted twice, left out or put outside the site (SPEC 26.14). The first three cases are the ones an engineering
 * review and its follow-up found: before the check, each went through with nothing said. Every shape here is invented.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { difference, intersection, pointInPolygon, polygon, polygonArea, pt, rect, totalArea, union, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { landCheck } from '../../src/geometry/landCheck.ts';
import { ROUNDING_WIDTH } from '../../src/geometry/width.ts';
import { compose } from '../../src/app/heldDesigns.ts';
import { drawnBlock, withoutHoles } from '../../src/app/drawnBlocks.ts';
import { faultsOnPlan } from '../../src/app/landAccount.ts';
import { computeFabric, computeRoads, fabricAsked, blockJobsOf, roadsAsked } from '../../src/app/subdivide.ts';
import { blocksWithProgram, freshDoc, makeRoot, type Doc } from '../../src/app/docmodel.ts';
import { landUseSchedule } from '../../src/drafting/subdivisionPlan.ts';
import { useStore } from '../../src/app/store.ts';
import { useUi } from '../../src/app/uiStore.ts';

const named = (...ps: Polygon[]) => ps.map((polygon, i) => ({ name: `P${i}`, polygon }));
const kinds = (site: Polygon, ...ps: Polygon[]) => landCheck([site], named(...ps)).faults.map((f) => [f.kind, Math.round(f.area * 100) / 100]);
const before = useStore.getState();
afterEach(() => useStore.setState(before, true));

const SITE = [pt(0, 0), pt(110, 0), pt(110, 100), pt(0, 100)], PARK = [pt(40, 40), pt(70, 40), pt(70, 60), pt(40, 60)], SCHOOL = [pt(0, 0), pt(110, 0), pt(110, 100), pt(0, 100)];
const block = (id: string, use: 'park' | 'school', ring: Pt[]) => ({ id, item: `i-${id}`, use, ring, keep: true });
const project = (...planned: ReturnType<typeof block>[]): Doc => { const d = { ...freshDoc(), mode: 'subdivision', boundary: SITE, zones: makeRoot(SITE, 'subdivision'), streets: [], planned, brief: planned.map((p) => ({ id: p.item, use: p.use, count: 1, area: Math.round(polygonArea(polygon(p.ring))) })) } as unknown as Doc; return { ...d, zones: blocksWithProgram(d.zones, d.boundary, computeRoads(roadsAsked(d)).blocks) }; };
const laid = (doc: Doc) => { const roads = computeRoads(roadsAsked(doc)), fabric = computeFabric(fabricAsked(doc, roads, blockJobsOf(doc))); return { roads, fabric }; };

describe('the cases that went through', () => {
  it('A: an overlap and a gap of one size are both found, though the total balances', () => {
    const site = rect(0, 0, 10, 10), left = rect(0, 0, 6, 10), right = rect(4, 0, 8, 10);
    expect(polygonArea(left) + polygonArea(right)).toBe(polygonArea(site));
    expect(kinds(site, left, right)).toEqual([['overlap', 20], ['gap', 20]]);
    const lot = (n: number, p: Polygon) => ({ id: `L${n}`, number: n, polygon: p, area: polygonArea(p), violations: [] }), base = { lots: [lot(1, left), lot(2, right)], remnants: [], lanes: [], walkways: [], openSpace: [] };
    const request = { blocks: [{ id: 'b', name: 'B', polygon: site, program: 'lot_fabric' }] };
    expect(compose(request as never, { ...base, lots: [] } as never, { land: [site], laid: base as never })).toBeNull();
    const good = { ...base, lots: [lot(1, rect(0, 0, 5, 10)), lot(2, rect(5, 0, 10, 10))] };
    expect(compose(request as never, { ...base, lots: [] } as never, { land: [site], laid: good as never })!.lots).toHaveLength(2);
    // Chosen in an earlier version, with a sliver missing: put back as chosen. The plan then names the gap. As a new layout it is refused.
    const short = { ...base, lots: [lot(1, rect(0, 0, 5, 10)), lot(2, rect(5, 0.1, 10, 10))] };
    expect(compose(request as never, { ...base, lots: [] } as never, { land: [site], laid: short as never }, true)!.lots).toHaveLength(2);
    expect(compose(request as never, { ...base, lots: [] } as never, { land: [site], laid: short as never })).toBeNull();
  });
  it('B: a school laid over a fixed park is named, with the land counted twice, and neither is changed', () => {
    const doc = project(block('s', 'school', SCHOOL), block('p', 'park', PARK)), { roads, fabric } = laid(doc), found = faultsOnPlan(doc, roads, fabric);
    expect(found.faults).toHaveLength(1);
    expect(found.faults[0]).toMatchObject({ kind: 'overlap', title: 'School and Park overlap' });
    expect(found.faults[0]!.area).toBeCloseTo(600, 2);
    for (const [id, ring] of [['s', SCHOOL], ['p', PARK]] as const) expect(totalArea(fabric.remnants.filter((r) => r.planned === id).map((r) => r.polygon))).toBeCloseTo(polygonArea(polygon(ring)), 3);
    const rows = landUseSchedule({ site: polygon(SITE), roads, lots: fabric, walkways: [], lanes: [], openSpace: [] } as never).rows;
    expect(rows.find((r) => r.key === 'twice')!.area).toBeCloseTo(-600, 1);
    expect(rows.some((r) => r.key === 'unallocated')).toBe(false);
  });
  it('C: a block drawn all the way round a fixed park is refused, with the reason, and the project is left alone', () => {
    const doc = project(block('p', 'park', PARK)), wide = () => 20;
    expect(drawnBlock(doc, SCHOOL, wide)).toMatch(/goes all the way round the park.*hole/i);
    useStore.setState({ doc, blockDraft: { use: 'school', points: SCHOOL } as never });
    useStore.getState().finishBlock();
    expect(useStore.getState().doc).toBe(doc);
    expect(useUi.getState().toast).toMatch(/hole/);
    // Beside the park, it is drawn.
    expect(typeof drawnBlock(doc, [pt(0, 0), pt(110, 0), pt(110, 40), pt(0, 40)], wide)).toBe('object');
  });
  it('C: keeping land open all the way round a fixed park is refused too', () => {
    const doc = project(block('p', 'park', PARK));
    useStore.setState({ doc, blockDraft: { use: 'park', kept: true, points: SCHOOL } as never });
    useStore.getState().finishBlock();
    expect(useStore.getState().doc).toBe(doc);
  });
});

describe('the land check', () => {
  const site = rect(0, 0, 100, 60);
  it('finds nothing wrong with an exact division, and nothing in rounding', () => {
    expect(kinds(site, rect(0, 0, 50, 60), rect(50, 0, 100, 60))).toEqual([]);
    expect(kinds(site, rect(0, 0, 50 + 1e-6, 60), rect(50, 0, 100, 60))).toEqual([]);
  });
  it('tells a hair of real land from rounding by its width, whatever its area', () => {
    // A tenth of a millimetre over 60 m is 0.006 m2, and is found.
    expect(landCheck([site], named(rect(0, 0, 50.0001, 60), rect(50, 0, 100, 60))).faults.map((f) => f.kind)).toEqual(['overlap']);
    expect(landCheck([site], named(rect(0, 0, 49.9999, 60), rect(50, 0, 100, 60))).faults.map((f) => f.kind)).toEqual(['gap']);
  });
  it('measures land outside the site apart from land inside it, and says whose it is', () => {
    const c = landCheck([site], named(rect(0, 0, 50, 60), rect(50, 0, 104, 60)));
    expect(c.faults.map((f) => [f.kind, Math.round(f.area), f.of])).toEqual([['outside', 240, [1]]]);
  });
  it('finds an outline that crosses itself', () => {
    const bow = { outer: [pt(0, 0), pt(100, 60), pt(100, 0), pt(0, 60)], holes: [] };
    expect(landCheck([site], named(bow)).faults.some((f) => f.kind === 'crossed')).toBe(true);
  });
  it('agrees with counting points, on random pieces of a random site', async () => {
    const box = fc.tuple(fc.integer({ min: -10, max: 90 }), fc.integer({ min: -10, max: 50 }), fc.integer({ min: 5, max: 60 }), fc.integer({ min: 5, max: 40 }));
    await fc.assert(fc.property(fc.array(box, { minLength: 1, maxLength: 7 }), (bs) => {
      const ps = bs.map(([x, y, w, h]) => rect(x, y, x + w, y + h)), c = landCheck([site], named(...ps)), of = (k: string) => c.faults.filter((f) => f.kind === k).reduce((s, f) => s + f.area, 0);
      // Whole-metre boxes: the middle of each square metre says exactly what lies on it. An independent count, with no polygon operation in it.
      let gap = 0, over = 0, out = 0;
      for (let x = -10; x < 150; x++) for (let y = -10; y < 90; y++) { const p = pt(x + 0.5, y + 0.5), n = ps.filter((q) => pointInPolygon(p, q)).length, on = pointInPolygon(p, site); if (on && !n) gap++; if (!on && n) out++; over += (n * (n - 1)) / 2; }
      expect(of('gap')).toBeCloseTo(gap, 3); expect(of('overlap')).toBeCloseTo(over, 3); expect(of('outside')).toBeCloseTo(out, 3);
    }), { numRuns: 200, seed: 7 });
  });
});

describe('land with a hole in it, kept without one', () => {
  it('is the same land in pieces that have no holes', () => {
    const land = difference([rect(0, 0, 90, 60)], [polygon([pt(20, 20), pt(35, 15), pt(30, 40)]), rect(60, 10, 75, 45)])[0]!;
    expect(land.holes).toHaveLength(2);
    const parts = withoutHoles(land);
    expect(parts.every((p) => !p.holes.length)).toBe(true);
    expect(landCheck([land], named(...parts)).faults).toEqual([]);
    expect(withoutHoles(rect(0, 0, 5, 5))).toEqual([rect(0, 0, 5, 5)]);
    expect(totalArea(intersection(union(parts), [rect(60, 10, 75, 45)]))).toBeLessThan(ROUNDING_WIDTH * 200);
  });
});
