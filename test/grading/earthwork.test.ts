import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { earthwork } from '../../src/grading/index.ts';
import { makeGrid, type Grid } from '../../src/terrain/index.ts';

const mk = (z: number[], nx: number): Grid => {
  const g = makeGrid({ minX: 0, minY: 0, maxX: nx * 2, maxY: (z.length / nx) * 2 }, 2);
  g.z.set(z);
  return g;
};

describe('earthwork, grid method', () => {
  it('counts a simple cut and a simple fill', () => {
    const ex = mk([10, 10, 10, 10], 2), pr = mk([9, 9, 12, 12], 2);
    const e = earthwork(ex, pr);
    expect(e.cut).toBeCloseTo(8, 9); // 2 cells x 1 m x 4 m2
    expect(e.fill).toBeCloseTo(16, 9);
    expect(e.net).toBeCloseTo(-8, 9);
    expect(e.importVolume).toBeCloseTo(8, 9);
    expect(e.exportVolume).toBe(0);
  });

  it('cut minus fill equals the volume of the existing surface minus the proposed one (property)', async () => {
    await fc.assert(fc.property(
      fc.array(fc.tuple(fc.double({ min: 70, max: 90, noNaN: true }), fc.double({ min: 70, max: 90, noNaN: true })), { minLength: 12, maxLength: 12 }),
      (cells) => {
        const ex = mk(cells.map((c) => c[0]), 4), pr = mk(cells.map((c) => c[1]), 4);
        const e = earthwork(ex, pr);
        const vol = (g: Grid) => g.z.reduce((s, v) => s + v * g.cell * g.cell, 0);
        expect(e.cut - e.fill).toBeCloseTo(vol(ex) - vol(pr), 6);
        expect(e.net).toBeCloseTo(e.cut - e.fill, 9);
        expect(e.cut).toBeGreaterThanOrEqual(0);
        expect(e.fill).toBeGreaterThanOrEqual(0);
      },
    ));
  });

  it('works only inside the mask, skips no-data cells and balances with shrink and swell', () => {
    const ex = mk([10, 10, 10, NaN], 2), pr = mk([8, 8, 11, 9], 2);
    const mask = Uint8Array.from([1, 1, 0, 1]);
    const e = earthwork(ex, pr, mask, 0.8, 5);
    expect(e.area).toBe(8);
    expect(e.cut).toBeCloseTo(16, 9);
    expect(e.fill).toBe(0);
    expect(e.exportVolume).toBeCloseTo(16, 9);
    expect(e.excessSoilNote).toMatch(/at or above 5 m3/);
    // The masked cell with no data is asked for and not measured, and the result says so.
    expect([e.asked, e.noData]).toEqual([12, expect.stringMatching(/^No data for 4 m2 of the 12 m2/)]);
    const e2 = earthwork(mk([10, 10], 2), mk([8, 12], 2), undefined, 0.8);
    expect(e2.importVolume).toBeCloseTo(8 - 8 * 0.8, 9);
  });

  it('needs matching grids', () => {
    expect(() => earthwork(mk([1, 2], 2), mk([1, 2, 3, 4], 2))).toThrow();
  });
});
