/** The stormwater pond estimate (SPEC Phase 17): figures from the Ontario manual's Tables 3.2 and 4.6. */
import { describe, expect, it } from 'vitest';
import { estimatePond, pondStorageRate } from '../src/stormwater/pondSize.ts';
import { blockAsks, briefReport, pondFor, sanitiseBrief, type BriefItem } from '../src/app/brief.ts';

const pond = (more: Partial<BriefItem> = {}): BriefItem => ({ id: 'p', use: 'stormwater', count: 1, area: null, ...more });

describe('the pond estimate', () => {
  it('reads Table 3.2 at its own levels, between them and past them', () => {
    expect([35, 55, 70, 85].map(pondStorageRate)).toEqual([140, 190, 225, 250]);
    expect(pondStorageRate(45)).toBeCloseTo(165, 9);
    expect(pondStorageRate(25)).toBeCloseTo(115, 9);
    expect(pondStorageRate(100)).toBeCloseTo(275, 9);
    // The extended detention alone is never undercut.
    expect(pondStorageRate(0)).toBeGreaterThanOrEqual(40);
  });

  it('turns 10 ha at 55% into storage and land, by hand', () => {
    const e = estimatePond(10, 55);
    // 190 m3/ha x 10 ha, of which 40 m3/ha is held above the pool. 1,500 m3 at 1.5 m deep is a pool of 1,000 m2, 18.26 x 54.77 m.
    expect([e.pool, e.active]).toEqual([1500, 400]);
    expect(e.surface).toBeCloseTo(1000, 6);
    // 400 m3 on that pool: h with (18.26 + 10h)(54.77 + 10h) averaged over h, near 0.34 m at 5:1.
    const h = e.rise, held = 1000 * h + (10 * (18.257 + 54.772) * h * h) / 2 + (100 * h ** 3) / 3;
    expect(held).toBeCloseTo(400, 0);
    const edge = 5 * h + 7.5;
    expect(e.area).toBeCloseTo((18.257 + 2 * edge) * (54.772 + 2 * edge), 0);
    expect(e.small).toBe(false);
  });

  it('grows with land, hard surface and flood storage, and keeps the water within the depths', () => {
    expect(estimatePond(20).area).toBeGreaterThan(estimatePond(10).area);
    expect(estimatePond(10, 80).area).toBeGreaterThan(estimatePond(10, 40).area);
    let last = 0;
    for (const flood of [0, 1000, 3000, 8000, 20_000]) {
      const e = estimatePond(10, 55, flood);
      expect(e.area).toBeGreaterThanOrEqual(last);
      expect(e.rise).toBeLessThanOrEqual(flood ? 2.0001 : 1.0001);
      last = e.area;
    }
    // A little flood storage fits inside the wider water quality buffer; a lot does not.
    expect(last).toBeGreaterThan(1.5 * estimatePond(10, 55).area);
    expect(estimatePond(4).small).toBe(true);
  });
});

describe('ponds in the block list', () => {
  it('sizes a pond left blank from the site, shared between the ponds asked for', () => {
    expect(blockAsks([pond()], undefined, 100_000)[0]!.area).toBeCloseTo(estimatePond(10).area, 6);
    expect(blockAsks([pond({ count: 2 })], undefined, 100_000).map((a) => a.area)).toEqual([estimatePond(5).area, estimatePond(5).area]);
    const two = [pond({ drainage: 7 }), pond({ id: 'q' })];
    expect(two.map((p) => pondFor(p, two, 100_000)!.drainage)).toEqual([7, 3]);
  });

  it('takes a size from the person as given, and does not ask for one', () => {
    expect(blockAsks([pond({ area: 6000 })], undefined, 100_000)[0]!.area).toBe(6000);
    expect(briefReport([pond()], [], [], 100_000)[0]!.short).not.toMatch(/Give a size/);
  });

  it('keeps the inputs in a saved project', () => {
    expect(sanitiseBrief([pond({ drainage: 8, hard: 60, flood: 2000 })])[0]).toMatchObject({ drainage: 8, hard: 60, flood: 2000 });
    expect(sanitiseBrief([{ ...pond(), drainage: -1, hard: 'x' }])[0]).toEqual(pond());
  });
});
