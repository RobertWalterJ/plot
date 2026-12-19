import { describe, expect, it } from 'vitest';
import { RuleBook } from '../../src/grading/index.ts';
import { idfIntensity, infiltrationFactor, modifiedRationalStorage, peakFlow, rationalFlow, runoffCoefficient, waterBalanceEstimate } from '../../src/stormwater/index.ts';
import { gradingRules } from '../grading/layout.ts';

const rb = (settings?: Record<string, string>) => new RuleBook(gradingRules(), { settings });

describe('Toronto IDF and the Rational Method (Design Criteria, July 2026, Tables 20 and 21)', () => {
  it('reproduces the report intensities at the 10 minute inlet time', () => {
    const r = rb();
    // The research notes list about 88, 132, 162, 190, 224 and 250 mm/h.
    const expected: Record<number, number> = { 2: 88, 5: 132, 10: 162, 25: 190, 50: 224, 100: 250 };
    for (const [t, v] of Object.entries(expected)) expect(idfIntensity(r, Number(t), 10)!.intensity).toBeCloseTo(v, -0.5);
    expect(idfIntensity(r, 2, 10)!.intensity).toBeCloseTo(21.8 * Math.pow(1 / 6, -0.78), 9);
    expect(idfIntensity(r, 100, 10)!.intensity).toBeCloseTo(59.7 * Math.pow(1 / 6, -0.8), 9);
  });

  it('never uses a duration below the minimum inlet time', () => {
    expect(idfIntensity(rb(), 2, 3)!.minutes).toBe(10);
    expect(idfIntensity(rb(), 2, 3)!.intensity).toBeCloseTo(idfIntensity(rb(), 2, 10)!.intensity, 9);
    expect(idfIntensity(rb(), 2, 60)!.intensity).toBeCloseTo(21.8, 9);
  });

  it('has no curve for a return period the table does not list', () => {
    expect(idfIntensity(rb(), 3, 10)).toBeNull();
  });

  it('computes Q = 2.78 C I A in L/s', () => {
    expect(rationalFlow(2.78, 0.65, 100, 2)).toBeCloseTo(361.4, 9);
    const q = peakFlow(rb(), { c: 0.65, areaM2: 10000, returnPeriod: 2 })!;
    expect(q.q).toBeCloseTo(2.78 * 0.65 * 88.2, 0);
    expect(q.q).toBeCloseTo(2.78 * 0.65 * 21.8 * Math.pow(1 / 6, -0.78), 9);
  });

  it('gives the 2026 runoff coefficients and switches to 2006 by option', () => {
    const r26 = rb(), r06 = rb({ runoffCoefficientEdition: '2006' });
    expect([runoffCoefficient(r26, 'singleFamily'), runoffCoefficient(r26, 'semiDetached'), runoffCoefficient(r26, 'townhouse')]).toEqual([0.65, 0.7, 0.75]);
    expect([runoffCoefficient(r06, 'singleFamily'), runoffCoefficient(r06, 'semiDetached'), runoffCoefficient(r06, 'townhouse')]).toEqual([0.5, 0.6, 0.65]);
    expect(runoffCoefficient(r26, 'park')).toBe(0.25);
    expect(runoffCoefficient(r26, 'densePaved')).toBe(0.9);
    expect(runoffCoefficient(r26, 'unknown use')).toBeNull();
  });
});

describe('modified Rational storage', () => {
  const input = { areaM2: 50000, postC: 0.7, preC: 0.25 };

  it('holds the 100-year post flow to the 2-year pre release and finds the worst duration', () => {
    const r = rb();
    const s = modifiedRationalStorage(r, input)!;
    const k = 2.78, ha = 5;
    expect(s.releaseRate).toBeCloseTo(k * 0.25 * idfIntensity(r, 2, 10)!.intensity * ha, 6);
    expect(s.postPeak).toBeGreaterThan(s.releaseRate);
    expect(s.volume).toBeGreaterThan(0);
    // The reported volume is the maximum over durations.
    for (const d of [10, 20, 30, 60, 120, 360, 1440]) {
      const v = ((k * 0.7 * idfIntensity(r, 100, d)!.intensity * ha - s.releaseRate) * d * 60) / 1000;
      expect(s.volume).toBeGreaterThanOrEqual(v - 1e-9);
    }
    expect(s.estimate).toBe(true);
  });

  it('needs more storage for a more developed site, and caps the pre-development coefficient above 50 percent imperviousness', () => {
    const r = rb();
    expect(modifiedRationalStorage(r, { ...input, postC: 0.85 })!.volume).toBeGreaterThan(modifiedRationalStorage(r, input)!.volume);
    const capped = modifiedRationalStorage(r, { ...input, preC: 0.8, preImperviousPercent: 60 })!;
    expect(capped.preCoefficientUsed).toBe(0.5);
    expect(capped.notes.join(' ')).toMatch(/capped/);
    expect(modifiedRationalStorage(r, { ...input, preC: 0.8, preImperviousPercent: 40 })!.preCoefficientUsed).toBe(0.8);
  });

  it('is limited by a smaller receiving sewer', () => {
    const r = rb();
    const free = modifiedRationalStorage(r, input)!;
    const limited = modifiedRationalStorage(r, { ...input, sewerCapacity: free.releaseRate / 2 })!;
    expect(limited.releaseRate).toBeCloseTo(free.releaseRate / 2, 9);
    expect(limited.volume).toBeGreaterThan(free.volume);
  });
});

describe('water balance estimate (Toronto Green Standard first 5 mm)', () => {
  it('needs 5 mm over the impervious area, less what low impact development provides', () => {
    const r = rb();
    const w = waterBalanceEstimate(r, { siteArea: 20000, imperviousArea: 8000 });
    expect(w.requiredVolume).toBeCloseTo(40, 9);
    expect(w.meets).toBe(false);
    expect(w.estimate).toBe(true);
    expect(w.notes.join(' ')).toMatch(/Estimate/);
    const withLid = waterBalanceEstimate(r, { siteArea: 20000, imperviousArea: 8000, lid: [{ id: 'bio-1', kind: 'bioretention', area: 100, storageDepth: 0.3, voidRatio: 0.5 }, { id: 'cell', kind: 'soakaway', area: 20, storageDepth: 0.5 }] });
    expect(withLid.providedByLid).toBeCloseTo(15 + 10, 9);
    expect(withLid.shortfall).toBeCloseTo(15, 9);
    const enough = waterBalanceEstimate(r, { siteArea: 20000, imperviousArea: 8000, lid: [{ id: 'big', kind: 'bioretention', area: 400, storageDepth: 0.3 }] });
    expect(enough.meets).toBe(true);
  });

  it('credits pervious area only when a retention depth is supplied', () => {
    const r = rb();
    const none = waterBalanceEstimate(r, { siteArea: 20000, imperviousArea: 8000 });
    expect(none.providedByPervious).toBeNull();
    expect(none.perviousArea).toBe(12000);
    const some = waterBalanceEstimate(r, { siteArea: 20000, imperviousArea: 8000, perviousRetentionDepth: 0.005 });
    expect(some.providedByPervious).toBeCloseTo(60, 9);
    expect(some.meets).toBe(true);
    // 12,000 m2 at 1 mm gives 12 m3 of the 40 m3 needed: 28 m3 more would take 28,000 m2 at that depth.
    expect(waterBalanceEstimate(r, { siteArea: 20000, imperviousArea: 8000, perviousRetentionDepth: 0.001 }).perviousAreaNeeded).toBeCloseTo(28000, 6);
  });

  it('can apply the depth to the whole site by option', () => {
    const w = waterBalanceEstimate(rb({ retentionAreaBasis: 'site' }), { siteArea: 20000, imperviousArea: 8000 });
    expect(w.areaBasis).toBe('site');
    expect(w.requiredVolume).toBeCloseTo(100, 9);
  });

  it('sums the MOE infiltration factor terms and has nothing for lawn', () => {
    const r = rb();
    expect(infiltrationFactor(r, { topography: 'rolling', soil: 'mediumClayLoam', cover: 'woodland' })).toBeCloseTo(0.2 + 0.2 + 0.2, 9);
    expect(infiltrationFactor(r, { topography: 'flat', soil: 'openSandyLoam', cover: 'cultivated' })).toBeCloseTo(0.8, 9);
    expect(infiltrationFactor(r, { topography: 'flat', soil: 'openSandyLoam', cover: 'lawn' })).toBeNull();
  });
});
