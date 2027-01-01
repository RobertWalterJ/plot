/** Cutting a row of lots along a street: the best of every way, checked against all of them on small rows. */
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { bestRowCut, costOfCut, type RowWants } from '../src/principles/rowCut.ts';
const W: RowWants = { wanted: 384, leastArea: 200, leastWidth: 12, leastDepth: 23.5, ratio: 6, corner: [null, null] };
const flat = (m: number, d: number) => Array<number>(m * 2).fill(d);

it('divides a wide lot into lots of the width wanted', () => { const c = bestRowCut(flat(48, 32), 0.5, W); expect(c.at).toEqual([12, 24, 36]); expect(c.fails).toBe(0); expect(c.cost).toBeCloseTo(0, 6); });
it('leaves a lot that is no wider than one and a third of what it wants, and one that cannot be two', () => { expect(bestRowCut(flat(15, 32), 0.5, W).at).toEqual([]); expect(bestRowCut(flat(23, 32), 0.5, W).at).toEqual([]); });
it('makes deep lots wide enough for their depth', () => { const c = bestRowCut(flat(65, 91), 0.5, W); expect(c.fails).toBe(0); expect(c.at).toHaveLength(3); });
it('keeps a shallow stretch with land a house fits on', () => {
  // 30 m only 15 m deep, behind a street, with 40 m beside it that is 32 m deep.
  const c = bestRowCut([...flat(30, 15), ...flat(40, 32)], 0.5, W); expect(c.fails).toBe(0); expect(c.at[0]).toBeGreaterThanOrEqual(42);
});
it('does not divide land too shallow for the house, however long', () => expect(bestRowCut(flat(60, 20.9), 0.5, W).at).toEqual([]));
it('gives a corner lot its wider front', () => { const c = bestRowCut(flat(40, 32), 0.5, { ...W, corner: [4, null] }); expect(c.fails).toBe(0); expect(c.at[0]).toBeGreaterThanOrEqual(16); });
it('is never beaten by any other way of cutting', async () => {
  await fc.assert(fc.property(fc.array(fc.double({ min: 15, max: 60, noNaN: true }), { minLength: 2, maxLength: 9 }), fc.constantFrom(null, 3), (d, corner) => {
    const w: RowWants = { ...W, corner: [corner, null] }, step = 6, got = bestRowCut(d, step, w);
    for (let m = 0; m < 1 << (d.length - 1); m++) { const at = d.slice(1).flatMap((_, i) => (m & (1 << i) ? [(i + 1) * step] : [])), o = costOfCut(d, step, w, at); expect(got.fails < o.fails || (got.fails === o.fails && got.cost <= o.cost * 1.01 + 1 + 1e-6)).toBe(true); }
  }), { numRuns: 60 });
});
