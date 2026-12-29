/** Moving a street that is there in place of adding one (SPEC 26.10). Lines only; every block here is invented. */
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt } from '../../src/geometry/index.ts';
import { SHIFT, streetShifts } from '../../src/principles/streetShift.ts';

const box = (x0: number, y0: number, x1: number, y1: number) => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]), h = 8, depth = { least: 24, onLane: 24, target: 33, most: 45 };
/** Two blocks either side of a street at y = `at`, with streets all round, and a street that ends on it from the north. */
const two = (at: number, top: number) => {
  const low = box(h, h, 200 - h, at - h), high = box(h, at + h, 200 - h, top - h), all = box(0, 0, 200, top), row = [{ outer: box(-h, -h, 200 + h, top + h).outer, holes: [[...low.outer].reverse(), [...high.outer].reverse()] }];
  const line = (id: string, a: [number, number], b: [number, number]) => ({ id, points: [pt(...a), pt(...b)], half: h });
  return { low, high, row, boundary: all.outer, streets: [line('w', [0, 0], [0, top]), line('e', [200, 0], [200, top]), line('s', [0, 0], [200, 0]), line('m', [0, at], [200, at]), line('n', [0, top], [200, top]), line('t', [100, at], [100, top])] };
};
describe('a street between a block too deep for its rows and one with room', () => {
  const c = two(124, 196), got = streetShifts({ block: c.low, row: c.row, depth }, [c.low, c.high], c.streets, c.boundary);
  it('moves no farther than it must, and leaves both blocks a whole number of rows deep', () => {
    expect(got.length).toBeGreaterThan(0);
    for (const m of got) { expect(m.id).toBe('m'); expect(m.by).toBeLessThanOrEqual(SHIFT.most); expect(m.toward.y).toBeCloseTo(-1); for (const d of [m.depth[1], m.across[1]]) { expect(d).toBeGreaterThanOrEqual(2 * depth.least); expect(d).toBeLessThanOrEqual(2 * depth.most); } expect(m.depth[0] + m.across[0]).toBeCloseTo(m.depth[1] + m.across[1]); }
    expect(got[0]!.by).toBeCloseTo(18);
  });
  it('keeps its ends on the streets it met, and brings along the street that ends on it', () => {
    const m = got[0]!, y = 124 - m.by; expect(m.lines.get('m')).toEqual([pt(0, y), pt(200, y)]); expect(m.lines.get('t')![0]!.y).toBeCloseTo(y); expect(m.lines.get('t')![1]).toEqual(pt(100, 196)); expect([...m.lines.keys()].sort()).toEqual(['m', 't']);
  });
});
describe('where no street moves', () => {
  it('both blocks fit already', () => { const c = two(90, 180); expect(streetShifts({ block: c.low, row: c.row, depth }, [c.low, c.high], c.streets, c.boundary)).toEqual([]); });
  it('the block across the street would be left too deep', () => { const c = two(124, 230); expect(polygonArea(c.high)).toBeGreaterThan(0); expect(streetShifts({ block: c.low, row: c.row, depth }, [c.low, c.high], c.streets, c.boundary)).toEqual([]); });
  it('it bends', () => { const c = two(124, 196); expect(streetShifts({ block: c.low, row: c.row, depth }, [c.low, c.high], c.streets.map((s) => (s.id === 'm' ? { ...s, points: [pt(0, 124), pt(100, 130), pt(200, 124)] } : s)), c.boundary).some((m) => m.id === 'm')).toBe(false); });
});
