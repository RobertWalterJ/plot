/**
 * Attempts to prove the stormwater and cut and fill calculations wrong (planning checks, not engineering). Each test
 * states the right answer and how it is known: a hand calculation, or ground where the answer is exact. Published
 * numbers are used as transcribed in the rulesets and never changed.
 */
import { describe, expect, it } from 'vitest';
import { RuleBook, earthwork } from '../../src/grading/index.ts';
import { estimatePond, pondStorageRate } from '../../src/stormwater/pondSize.ts';
import { idfIntensity, inletCatchments, modifiedRationalStorage, peakFlow, rationalFlow, waterBalanceEstimate } from '../../src/stormwater/index.ts';
import { buildTin, makeGrid, sampleTinToGrid, type Grid } from '../../src/terrain/index.ts';
import { gradingRules } from '../grading/layout.ts';

const rb = () => new RuleBook(gradingRules());
/** The same rules with some left out: what a municipality with a gap in its tables gives. */
const without = (...ids: string[]) => { const all = gradingRules(); return new RuleBook({ ...all, rules: new Map([...all.rules].filter(([k]) => !ids.includes(k))) }); };

describe('runoff and storage by hand', () => {
  it('Q = 2.78 C I A: 1 ha shedding everything under 36 mm an hour gives 100 L/s', () => {
    // 36 mm/h on 10,000 m2 is 360 m3/h, which is 100 L/s. The published constant 2.78 rounds 1/0.36.
    expect(rationalFlow(2.78, 1, 36, 1)).toBeCloseTo(100, 0);
  });
  it('the 2 year and 100 year storms at 10 minutes, and a 1 ha peak', () => {
    // I = A T^C, T in hours (Table 20): 21.8 x (1/6)^-0.78 = 88.19 and 59.7 x (1/6)^-0.8 = 250.32 mm/h.
    expect(idfIntensity(rb(), 2, 10)!.intensity).toBeCloseTo(88.19, 1);
    expect(idfIntensity(rb(), 100, 10)!.intensity).toBeCloseTo(250.32, 1);
    // 2.78 x 0.9 x 250.32 x 1 = 626.3 L/s.
    expect(peakFlow(rb(), { c: 0.9, areaM2: 10_000, returnPeriod: 100 })!.q).toBeCloseTo(626.3, 0);
  });
  it('storage to hold the 100 year storm to the 2 year rate is the most (inflow less release) x duration', () => {
    // 1 ha, C 0.9 after and 0.25 before. Release 2.78 x 0.25 x 88.19 = 61.29 L/s. Inflow at d minutes is
    // 149.37 x (d/60)^-0.8 L/s. Setting the slope of the volume to zero: (d/60)^-0.8 = 61.29 / (0.2 x 149.37), d = 24.4
    // minutes and the volume is 359 m3. Plot looks every 5 minutes, so it may read a little under.
    const s = modifiedRationalStorage(rb(), { areaM2: 10_000, postC: 0.9, preC: 0.25 })!;
    expect(s.releaseRate).toBeCloseTo(61.29, 1);
    const inflow = 2.78 * 0.9 * 59.7, d = 60 * Math.pow(s.releaseRate / (0.2 * inflow), 1 / -0.8), exact = ((inflow * Math.pow(d / 60, -0.8) - s.releaseRate) * d * 60) / 1000;
    expect(d).toBeCloseTo(24.4, 0);
    expect(exact).toBeCloseTo(359, 0);
    expect(s.volume).toBeLessThanOrEqual(exact + 1e-9);
    expect(s.volume).toBeGreaterThan(exact * 0.99);
  });
});

describe('missing rainfall and runoff data', () => {
  // Right answer: not found. With no least inlet time in the rules and none given, there is no duration to read the
  // curve at. Plot reads it at zero minutes, where I = A x 0^C has no value (C is negative).
  it('a flow is not given when neither a time of concentration nor a least inlet time is known', () => {
    const q = peakFlow(without('stormwater.inletTime.min'), { c: 0.5, areaM2: 10_000, returnPeriod: 2 });
    expect(q === null || Number.isFinite(q.q)).toBe(true);
    expect(q).toBeNull();
  });
  // Right answer: not found. A land use with no runoff coefficient in the table cannot be given a flow: Plot counts it
  // as shedding no water at all.
  it('land with no runoff coefficient is not counted as shedding nothing', () => {
    const g: Grid = makeGrid({ minX: 0, minY: 0, maxX: 20, maxY: 10 }, 10, 100);
    const got = inletCatchments(rb(), { grid: g, outletOf: Int32Array.from([0, 0]), inlets: [{ id: 'CB1', cell: 0 }], landUse: { codes: Uint8Array.from([0, 0]), classes: ['a land use the table does not have'] }, returnPeriod: 2 });
    expect(got[0]!.area).toBe(200);
    expect(got[0]!.q).toBeNull();
  });
});

describe('the wet pond by hand (Ontario manual 2003, Tables 3.2 and 4.6, as transcribed)', () => {
  it('10 ha at 55% hard surface: 1,900 m3 and about 2,700 m2', () => {
    const p = estimatePond(10, 55);
    // 190 m3/ha x 10 = 1,900; 40 x 10 = 400 above the pool; 1,500 in it. At 1.5 m deep the pool is 1,000 m2: 18.26 m by 54.77 m.
    expect(p.pool + p.active).toBeCloseTo(1900, 6);
    expect(p.surface).toBeCloseTo(1000, 6);
    // Water above the pool, banks at 1 in 5: area at height h is (w + 10h)(3w + 10h), so the volume to h is
    // 1000 h + 20 w h^2 + (100/3) h^3 with w = 18.257. That holds 400 m3 at h = 0.354 m (under the 0.6 m the shelf rises).
    const w = Math.sqrt(1000 / 3); let lo = 0, hi = 0.6; for (let i = 0; i < 60; i++) { const h = (lo + hi) / 2; if (1000 * h + 20 * w * h * h + (100 / 3) * h ** 3 < 400) lo = h; else hi = h; }
    expect(p.rise).toBeCloseTo(hi, 2);
    // Edge 5 x 0.354 = 1.77 m out, plus the 7.5 m buffer, each side.
    const edge = 5 * hi + 7.5;
    expect(p.area).toBeCloseTo((w + 2 * edge) * (3 * w + 2 * edge), -1);
    expect(Math.round(p.area / 100) * 100).toBe(2700);
  });
  it('the storage rate at the four levels of the table, and half way between two', () => {
    expect([35, 55, 70, 85].map(pondStorageRate)).toEqual([140, 190, 225, 250]);
    expect(pondStorageRate(45)).toBeCloseTo(165, 9);
  });
  // Right answer: nothing. Land that drains to no pond needs no pond block. Plot gives the buffer strips round a pond of no size.
  it('no land draining to it gives no pond block', () => {
    expect(estimatePond(0, 55).area).toBe(0);
  });
});

describe('the first 5 mm by hand', () => {
  it('1 ha of hard surface asks for 50 m3; a 100 m2 trench 0.3 m deep at 0.4 voids holds 12', () => {
    const e = waterBalanceEstimate(rb(), { siteArea: 20_000, imperviousArea: 10_000, lid: [{ id: 't', kind: 'trench', area: 100, storageDepth: 0.3, voidRatio: 0.4 }], perviousRetentionDepth: 0.004 });
    expect(e.requiredVolume).toBeCloseTo(50, 9);
    expect(e.providedByLid).toBeCloseTo(12, 9);
    // Pervious ground: 20,000 - 10,000 - 100 = 9,900 m2 at 4 mm = 39.6 m3, so 51.6 m3 in all and nothing short.
    expect(e.providedByPervious).toBeCloseTo(39.6, 9);
    expect(e.shortfall).toBeCloseTo(0, 9);
  });
});

describe('cut and fill on ground where the answer is exact', () => {
  /** A surface over 0..40 by 0..40 from a height at each corner of 10 m squares, sampled on a grid of `cell`. */
  const surface = (z: (x: number, y: number) => number, cell: number, lines: number[] = []) => {
    const xs = [...new Set([0, 10, 20, 30, 40, ...lines])].sort((a, b) => a - b), points = xs.flatMap((x) => [0, 10, 20, 30, 40].map((y) => ({ x, y, z: z(x, y) })));
    return sampleTinToGrid(buildTin({ points }), makeGrid({ minX: 0, minY: 0, maxX: 40, maxY: 40 }, cell));
  };
  const flat = (cell: number) => surface(() => 100, cell);

  it('a flat plane against itself: nothing to cut or fill', () => {
    const e = earthwork(flat(2), flat(2));
    expect(e.cut).toBe(0); expect(e.fill).toBe(0); expect(e.area).toBeCloseTo(1600, 6);
  });
  it('a flat plane raised 1 m: 1,600 m3 of fill', () => {
    expect(earthwork(flat(2), surface(() => 101, 2)).fill).toBeCloseTo(1600, 6);
  });
  it('a tilted plane through the old level at mid site: 400 m3 of cut and 400 m3 of fill', () => {
    // z = 100 + 0.05 (x - 20). Each half is a wedge 20 m long, 1 m high at its end and 40 m wide: 20 x 1 / 2 x 40 = 400 m3.
    for (const cell of [1, 2, 4, 5]) {
      const e = earthwork(flat(cell), surface((x) => 100 + 0.05 * (x - 20), cell));
      expect(e.cut).toBeCloseTo(400, 6);
      expect(e.fill).toBeCloseTo(400, 6);
    }
  });
  // Right answer: the same 400 and 400 over all 1,600 m2. With 3 m cells the 40 m site is not a whole number of cells:
  // the last row and column have their middle off the surface, read as no data and are left out without a word
  // (1,521 m2 counted, fill 351 m3).
  it('the same plane on cells that do not divide the site: all the land is still counted', () => {
    const e = earthwork(flat(3), surface((x) => 100 + 0.05 * (x - 20), 3));
    expect(e.area).toBeCloseTo(1600, 0);
    expect(e.fill).toBeGreaterThan(400 * 0.98);
  });
  it('a single step 1 m up across the site: fill is 1 m x the land above the step, wherever the step falls in a cell', () => {
    // The step is at x = 17: land above it is 23 m x 40 m, so 920 m3 (a face 2 cm wide stands in for the vertical one: 0.4 m3).
    // A limit of the grid method more than a mistake: each cell takes the level at its middle, so the answer moves by up
    // to half a cell x the length of the step x its height (40 m3 here at the usual 2 m cell, where Plot gives 880).
    for (const cell of [1, 2, 4, 5]) {
      const e = earthwork(flat(cell), surface((x) => (x > 17 ? 101 : 100), cell, [17, 17.02]));
      expect(e.cut).toBeCloseTo(0, 6);
      expect(Math.abs(e.fill - 920) / 920).toBeLessThan(0.01);
    }
  });
  // Right answer: not found for the part with no data, and said so. Half the proposed surface is missing here: the
  // true fill is 1,600 m3 if the missing half is like the rest, and Plot reports 800 m3 with nothing to say it is half.
  it('ground with no data is not counted as needing no fill without saying so', () => {
    const pr = surface(() => 101, 2);
    for (let j = 0; j < pr.ny; j++) for (let i = pr.nx / 2; i < pr.nx; i++) pr.z[j * pr.nx + i] = NaN;
    const e = earthwork(flat(2), pr);
    expect(e.fill).toBeCloseTo(800, 6);
    expect(JSON.stringify({ ...e, difference: undefined })).toMatch(/no data|not found|left out|skipped/i);
  });
});
