/** The width of land at its widest place, and rounding told from a real fault by it (SPEC 26.14). Shapes with a known answer. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, polygon, polygonArea, pt, rect, rotatePolygon, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { landCheck } from '../../src/geometry/landCheck.ts';
import { areaHere, isLine, ROUNDING_WIDTH, widePlaces, widest } from '../../src/geometry/width.ts';

const close = (a: number, b: number) => expect(Math.abs(a / b - 1), `${a} for ${b}`).toBeLessThan(0.02);
/** A hair along a line, with pockets on it. A pocket is a box of a width and a height, at a distance along. */
const chain = (long: number, hair: number, pockets: readonly { at: number; w: number; h: number }[]): Polygon => polygon([pt(0, 0), pt(long, 0), pt(long, hair), ...[...pockets].sort((a, b) => b.at - a.at).flatMap((p) => [pt(p.at + p.w, hair), pt(p.at + p.w, p.h), pt(p.at, p.h), pt(p.at, hair)]), pt(0, hair)]);

describe('the widest place', () => {
  it('is the circle that fits, whatever the length', () => {
    close(widest(rect(0, 0, 40, 30)), 30); close(widest(rect(0, 0, 5000, 0.001)), 0.001); close(widest(rect(0, 0, 0.2, 0.2)), 0.2);
    // A three, four, five triangle holds a circle of radius one.
    close(widest(polygon([pt(0, 0), pt(3, 0), pt(0, 4)])), 2);
    // A long wedge: 300 m to nothing from 1 cm. The circle is near the thick end.
    const a = 0.01, l = 300; close(widest(polygon([pt(0, 0), pt(l, 0), pt(0, a)])), (2 * a * l) / (a + l + Math.hypot(a, l)));
    // A ring 0.5 m wide round a hole: a little more in its corners, where a circle touches both sides and the hole's corner.
    const ring = widest(polygon(rect(0, 0, 50, 50).outer, [rect(0.5, 0.5, 49.5, 49.5).outer])); close(ring, 2 * 0.5 * Math.SQRT2 / (1 + Math.SQRT2));
  });
  it('does not change where the land is or how it is turned', async () => {
    await fc.assert(fc.property(fc.double({ min: 1e-4, max: 0.5, noNaN: true }), fc.double({ min: 1, max: 800, noNaN: true }), fc.double({ min: 0, max: 3.1, noNaN: true }), fc.integer({ min: -5000, max: 5000 }), (w, l, turn, x) => { const p = rotatePolygon(rect(0, 0, l, w), turn), at = { outer: p.outer.map((q) => pt(q.x + x, q.y - x)), holes: [] }; expect(Math.abs(widest(at) / w - 1)).toBeLessThan(0.03); }), { numRuns: 80, seed: 3 });
  });
});

describe('rounding and real faults', () => {
  it('finds a pocket however long the hair it hangs on, and gives its own area', async () => {
    await fc.assert(fc.property(fc.integer({ min: 10, max: 6000 }), fc.integer({ min: 1, max: 15 }), fc.array(fc.record({ at: fc.integer({ min: 0, max: 90 }), w: fc.integer({ min: 1, max: 300 }), h: fc.integer({ min: 1, max: 300 }) }), { minLength: 1, maxLength: 4 }), (long, hair, raw) => {
      // Pockets of 1 mm to 30 cm on a hair of 1 to 15 millionths, none on top of another.
      const ps = [...new Map(raw.map((r) => [r.at, { at: (r.at / 100) * long, w: r.w / 1000, h: r.h / 1000 }])).values()].filter((p, _, a) => a.every((q) => q === p || Math.abs(q.at - p.at) > 0.4)), shape = chain(long, hair * 1e-6, ps), { places, hair: rest } = widePlaces(shape);
      expect(places.length).toBe(ps.length);
      expect(Math.abs(totalArea(places) - ps.reduce((s, p) => s + p.w * p.h, 0))).toBeLessThan(1e-5);
      expect(Math.abs(totalArea(places) + rest - polygonArea(shape))).toBeLessThan(1e-8);
    }), { numRuns: 150, seed: 11 });
  });
  it('passes a hair of any length, turn and taper, and a sharp corner', async () => {
    await fc.assert(fc.property(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 0, max: 12 }), fc.integer({ min: 1, max: 9000 }), fc.double({ min: 0, max: 3, noNaN: true }), (a, b, l, turn) => { expect(isLine(rotatePolygon(polygon([pt(0, 0), pt(l, 0), pt(l, b * 1e-6), pt(0, a * 1e-6)]), turn))).toBe(true); }), { numRuns: 150, seed: 5 });
  });
  it('finds a wedge by its thick end, though its average is all hair', () => {
    // Two lines that part by 5 cm in the last 20 m of 4 km.
    const wedge = polygon([pt(0, 0), pt(4000, 0), pt(4000, 0.05), pt(3980, 2e-6), pt(0, 2e-6)]), site = rect(0, -30, 4000, 30);
    const c = landCheck([site], difference([site], [wedge]).map((polygon, i) => ({ name: String(i), polygon })));
    expect(c.faults.map((f) => f.kind)).toEqual(['gap']); expect(Math.abs(c.faults[0]!.area - 0.5)).toBeLessThan(0.01); expect(c.faults[0]!.width).toBeGreaterThan(0.045);
  });
  it('finds a pocket at the end of a hair in every kind of fault', () => {
    const site = rect(0, 0, 600, 20), shape = chain(600, 2e-6, [{ at: 599.8, w: 0.103, h: 0.103 }]), at = (y: number) => ({ outer: shape.outer.map((q) => pt(q.x, q.y + y)), holes: [] }), kinds = (ps: Polygon[]) => landCheck([site], ps.map((polygon) => ({ name: '', polygon }))).faults.map((f) => [f.kind, Math.round(f.area * 1000)]);
    expect(kinds(difference([site], [at(10)]))).toEqual([['gap', 11]]);
    expect(kinds([site, at(10)])).toEqual([['overlap', 11]]);
    // Beyond the site, on its north side.
    expect(kinds([{ outer: [pt(0, 0), pt(600, 0), pt(600, 20), pt(599.903, 20), pt(599.903, 20.103), pt(599.8, 20.103), pt(599.8, 20 + 2e-6), pt(0, 20 + 2e-6)], holes: [] }])).toEqual([['outside', 11]]);
    expect(landCheck([site], [{ name: '', polygon: site }]).rounding.strips).toBe(0);
  });
  it('reads the same at map coordinates as near nought', () => {
    // On a coarse grid (1/1024 m) both places are exact, so only the reading can differ.
    const g = 1 / 1024, off = (p: Polygon) => ({ outer: p.outer.map((q) => pt(q.x + 612345, q.y + 4845678)), holes: [] });
    for (const p of [rect(0, 0, 300 * g, g), rect(0, 0, 40, 2 * g), chain(500, g, [{ at: 499, w: 100 * g, h: 100 * g }])]) {
      close(widest(off(p)), widest(p)); expect(areaHere(off(p))).toBe(areaHere(p)); expect(widePlaces(off(p)).places.length).toBe(widePlaces(p).places.length);
    }
    // A hair two millionths wide, as rounding leaves one, was reported as some two thousandths of a metre.
    const hair = off(rect(0, 0, 0.3, 2e-6)); expect(widest(hair)).toBeLessThan(ROUNDING_WIDTH); expect(isLine(hair)).toBe(true);
  });
  it('is the limit it says, from both sides', () => {
    for (const long of [1, 60, 3000]) { expect(isLine(rect(0, 0, long, ROUNDING_WIDTH * 0.9))).toBe(true); expect(isLine(rect(0, 0, long, ROUNDING_WIDTH * 1.1))).toBe(false); }
  });
});

describe('an outline that is not a shape', () => {
  const site = rect(0, 0, 100, 10), found = (outer: { x: number; y: number }[], holes: { x: number; y: number }[][] = []) => landCheck([site], [{ name: 'whole', polygon: site }, { name: 'odd', polygon: { outer, holes } }]).faults.map((f) => [f.kind, f.of]);
  it('is named beside a site that is otherwise complete', () => {
    const odd: [string, { x: number; y: number }[]][] = [['none', []], ['one', [pt(1, 1)]], ['two', [pt(1, 1), pt(5, 5)]], ['one place three times', [pt(1, 1), pt(1, 1), pt(1, 1)]], ['on one line', [pt(1, 1), pt(5, 1), pt(9, 1)]], ['out and back', [pt(1, 1), pt(5, 5), pt(9, 9), pt(5, 5)]], ['not a number', [pt(1, 1), pt(NaN, 5), pt(9, 1)]], ['no end', [pt(1, 1), pt(Infinity, 5), pt(9, 1)]]];
    for (const [what, outer] of odd) expect(found(outer), what).toEqual([['broken', [1]]]);
    // Five millionths of a metre wide is what cutting leaves: rounding, and counted as that.
    const hair = landCheck([site], [{ name: '', polygon: site }, { name: '', polygon: rect(1, 1, 90, 1 + 5e-6) }]); expect(hair.faults).toEqual([]); expect(hair.rounding.width).toBeGreaterThan(4e-6);
    expect(found(rect(20, 2, 30, 8).outer, [[pt(NaN, 1), pt(2, 2), pt(3, 1)]])).toEqual([['broken', [1]]]);
    expect(landCheck([{ outer: [pt(0, 0), pt(1, 1)], holes: [] }], []).faults).toMatchObject([{ kind: 'broken', of: [] }]);
  });
  it('is found where a small part of a large outline goes round the wrong way, or twice', () => {
    // A loop of 10 cm at the end of a lot line 600 m long.
    const wrong = { outer: [pt(0, 0), pt(600, 0), pt(600, 20), pt(300, 20), pt(300.1, 20.1), pt(300, 20.1), pt(300.1, 20), pt(0, 20)], holes: [] }, c = landCheck([rect(0, 0, 600, 20)], [{ name: '', polygon: wrong }]).faults;
    expect(c.some((f) => f.kind === 'crossed' && f.area > 0.001 && f.area < 0.01)).toBe(true);
    const twice = { outer: [pt(0, 0), pt(60, 0), pt(60, 20), pt(10, 20), pt(10, 5), pt(12, 5), pt(12, 25), pt(0, 25)], holes: [] };
    // The site and the piece on it are each named: until 2026-12-30 the site was passed over.
    expect(landCheck([twice], [{ name: '', polygon: twice }]).faults.map((f) => [f.kind, Math.round(f.area), f.of])).toEqual([['crossed', 30, []], ['crossed', 30, [0]]]);
    // A hole outside its outline is land taken off that was never there.
    expect(landCheck([rect(0, 0, 60, 20)], [{ name: '', polygon: { outer: rect(0, 0, 60, 20).outer, holes: [[...rect(100, 0, 110, 10).outer].reverse()] } }]).faults[0]!.kind).toBe('crossed');
  });
});
