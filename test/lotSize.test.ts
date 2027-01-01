/** What a lot wants to be, and whether a change brings the lots it touches nearer to it (SPEC 27.A2 to A4). */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { mostGain, nearer, shareDepth, spreadOf, type DepthRecord, type Sized } from '../src/principles/lotSize.ts';

const cost = (d: readonly number[], r: readonly DepthRecord[]) => d.reduce((n, x, i) => n + (x - r[i]!.preferred) ** 2 / r[i]!.preferred, 0);
describe('two rows sharing the depth between their streets', () => {
  const town = { least: 21, preferred: 24 }, house = { least: 26, preferred: 32 };
  it('gives each the same share over its preferred depth', () => { const s = shareDepth(66, [town, house])!; expect(s.depths[0]).toBeCloseTo(28.286, 3); expect(s.depths[1]).toBeCloseTo(37.714, 3); expect(s.over).toBe(0); });
  it('leaves preferred depths alone where they fill the block', () => { expect(shareDepth(64, [house, house])!.depths).toEqual([32, 32]); });
  it('shares a shortfall the same way', () => { const s = shareDepth(60, [house, house])!; expect(s.depths[0]).toBeCloseTo(30, 9); expect(s.depths[1]).toBeCloseTo(30, 9); });
  it('holds a row at a greatest depth someone fixed, and gives the rest to the other', () => { const s = shareDepth(66, [town, { ...house, most: 37 }])!; expect(s.depths[0]).toBeCloseTo(29, 9); expect(s.depths[1]).toBeCloseTo(37, 9); });
  it('says how much no row may take, where all of them have one', () => { const s = shareDepth(100, [{ ...house, most: 45 }, { ...house, most: 45 }])!; expect(s.depths).toEqual([45, 45]); expect(s.over).toBeCloseTo(10, 9); });
  it('takes any depth where nobody fixed one', () => { expect(shareDepth(136, [house, house])!.depths.map((d) => Math.round(d * 1e6) / 1e6)).toEqual([68, 68]); });
  it('says no where a house no longer fits', () => { expect(shareDepth(50, [house, house])).toBeNull(); });
  it('holds a row at its least depth', () => { const s = shareDepth(48, [{ least: 23, preferred: 24 }, { least: 20, preferred: 32 }])!; expect(s.depths[0]).toBeCloseTo(23, 9); expect(s.depths[1]).toBeCloseTo(25, 9); });
  it('is never beaten by another position of the line', async () => {
    const row = fc.record({ least: fc.double({ min: 15, max: 25, noNaN: true }), extra: fc.double({ min: 0, max: 15, noNaN: true }), top: fc.option(fc.double({ min: 0, max: 20, noNaN: true })) }).map(({ least, extra, top }): DepthRecord => ({ least, preferred: least + extra, ...(top === null ? {} : { most: least + extra + top }) }));
    await fc.assert(fc.property(row, row, fc.double({ min: 40, max: 150, noNaN: true }), (a, b, total) => {
      const s = shareDepth(total, [a, b]); if (!s) { expect(a.least + b.least).toBeGreaterThan(total); return; }
      expect(s.depths[0]! + s.depths[1]! + s.over).toBeCloseTo(total, 6); if (s.over > 1e-9) return;
      for (let x = a.least; x <= Math.min(a.most ?? Infinity, total - b.least); x += 0.25) if (total - x <= (b.most ?? Infinity)) expect(cost(s.depths, [a, b])).toBeLessThanOrEqual(cost([x, total - x], [a, b]) + 1e-6);
    }));
  });
});
const lots = (...a: number[]): Sized[] => a.map((area) => ({ area, wanted: 400 }));
describe('judging a change', () => {
  const before = lots(400, 400, 400, 400, 400, 1000), after = lots(500, 500, 500, 500, 500, 500);
  it('prefers many lots a little larger to one much larger', () => { expect(nearer(after, before)).toBe(true); expect(nearer(before, after)).toBe(false); expect(spreadOf(before).cost).toBeCloseTo(900, 9); expect(spreadOf(after).cost).toBeCloseTo(150, 9); });
  it.each([0, 100, 1000])('says the same with %i other lots on the site', (n) => { const more = lots(...Array.from({ length: n }, () => 400), 3000); expect(nearer([...after, ...more], [...before, ...more])).toBe(true); });
  it('counts too small as it counts too large', () => { expect(spreadOf(lots(300)).cost).toBe(spreadOf(lots(500)).cost); });
  it('prefers a plain deeper yard to land behind a neighbour', () => { expect(nearer(lots(500, 500), [{ area: 500, wanted: 400, aside: 90 }, ...lots(500)])).toBe(true); });
  it('judges each kind of home by its own size', () => { expect(nearer([{ area: 240, wanted: 200 }, { area: 480, wanted: 400 }], [{ area: 200, wanted: 200 }, { area: 520, wanted: 400 }])).toBe(true); });
  it('finds nothing to gain where lots are alike, however large, unless one could be two', () => {
    expect(mostGain(lots(600)[0]!, lots(600, 600))).toBeCloseTo(0, 9); expect(mostGain(lots(1000)[0]!, lots(400, 400))).toBeCloseTo(900 - 200 ** 2 / 1600, 9); expect(mostGain(lots(900)[0]!, lots(900))).toBeGreaterThan(500);
  });
});
