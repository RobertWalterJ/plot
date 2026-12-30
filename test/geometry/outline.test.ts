/** One test for every outline that comes in (SPEC 26.14). Every shape here is invented. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt, totalArea, union, type Pt } from '../../src/geometry/index.ts';
import { landCheck, worsened, wrongsOf } from '../../src/geometry/landCheck.ts';
import { outlineProblem } from '../../src/geometry/outline.ts';

const SIX = [pt(0, 0), pt(330, 20), pt(360, 210), pt(250, 300), pt(60, 280), pt(-20, 140)];
const kind = (ring: unknown) => outlineProblem(ring as Pt[])?.kind ?? null;

describe('whether an outline is one piece of land', () => {
  it('takes any sound outline: wound either way, with a corner twice, at map coordinates, or pinched at one corner', () => {
    expect(kind(SIX)).toBeNull(); expect(kind([...SIX].reverse())).toBeNull(); expect(kind([SIX[0], SIX[0], ...SIX.slice(1)])).toBeNull(); expect(kind([...SIX, SIX[0]])).toBeNull();
    expect(kind(SIX.map((p) => pt(p.x + 630_000, p.y + 4_834_000)))).toBeNull(); expect(kind(SIX.map((p) => pt(p.x - 8_800_000, p.y + 20_000_000)))).toBeNull();
    expect(kind([pt(0, 0), pt(100, 0), pt(50, 50), pt(100, 100), pt(0, 100), pt(50, 50)])).toBeNull();
  });
  it('says what is wrong with one that is not, and where', () => {
    const swapped = [SIX[0], SIX[3], SIX[2], SIX[1], SIX[4], SIX[5]] as Pt[], x = outlineProblem(swapped)!;
    expect(x.kind).toBe('crossed'); expect(x.text).toMatch(/the side from corner \d to corner \d crosses the side from corner \d to corner \d/); expect(Number.isFinite(x.at!.x)).toBe(true);
    expect(kind([pt(0, 0), pt(100, 60), pt(100, 0), pt(0, 60)])).toBe('crossed');
    expect(kind([...SIX, ...SIX])).toBe('crossed');
    expect(kind([pt(0, 0), pt(100, 0), pt(100, 60), pt(60, 60), pt(40, 80), pt(60, 80), pt(40, 60), pt(0, 60)])).toBe('crossed');
    expect(kind([pt(0, 0), pt(100, 0)])).toBe('corners'); expect(kind([pt(0, 0), pt(50, 0), pt(100, 0)])).toBe('flat');
    for (const bad of [null, 'ten', NaN, Infinity, undefined]) expect(kind([pt(0, 0), { x: bad, y: 1 }, pt(1, 1)])).toBe('number');
    expect(kind([pt(0, 0), null, pt(1, 1)])).toBe('number'); expect(outlineProblem([pt(0, 0), { x: NaN, y: 0 }, pt(1, 1)])!.text).toContain('corner 2');
    expect(kind(SIX.map((p) => pt(p.x * 1000, p.y * 1000)))).toBe('size'); expect(kind(SIX.map((p) => pt(p.x * 1e6, p.y * 1e6)))).toBe('far');
  });
  it('agrees with the land check on every outline of whole metres', async () => {
    const point = fc.record({ x: fc.integer({ min: 0, max: 40 }), y: fc.integer({ min: 0, max: 40 }) });
    await fc.assert(fc.property(fc.array(point, { minLength: 3, maxLength: 8 }), (ring) => {
      const k = kind(ring), named = landCheck([polygon(ring)], [{ name: 'All', polygon: polygon(ring) }]).faults.some((f) => !f.of.length && (f.kind === 'crossed' || f.kind === 'broken'));
      expect(k !== null).toBe(named);
      // Where it is sound, its area is the land inside it.
      if (!k) expect(Math.abs(polygonArea(polygon(ring)) - totalArea(union([polygon(ring)])))).toBeLessThan(1e-3);
    }), { numRuns: 300 });
  });
});

describe('the land check on the site itself', () => {
  it('names a site that crosses itself, though its pieces lie on it exactly', () => {
    const bow = [pt(0, 0), pt(100, 60), pt(100, 0), pt(0, 60)], c = landCheck([polygon(bow)], [{ name: 'A', polygon: polygon([pt(0, 0), pt(50, 30), pt(0, 60)]) }, { name: 'B', polygon: polygon([pt(100, 0), pt(100, 60), pt(50, 30)]) }]);
    expect(c.faults.map((f) => [f.kind, f.of])).toEqual([['crossed', []]]); expect(c.faults[0]!.area).toBeCloseTo(1500, 3);
  });
  it('sees a second piece with no shape beside one just like it, and no more than are new', () => {
    const site = [polygon(SIX)], whole = { name: 'A', polygon: polygon(SIX), sort: 'lots' }, bad = { name: 'B', polygon: polygon([pt(1, 1), pt(2, 2)]), sort: 'lots' }, w = (n: number) => wrongsOf(site, [whole, ...Array.from({ length: n }, () => bad)]);
    expect([worsened(w(1), w(1)).length, worsened(w(2), w(1)).length, worsened(w(2), w(0)).length, worsened(w(1), w(2)).length, worsened(w(3), w(1), w(2)).length]).toEqual([0, 1, 2, 0, 1]);
  });
});
