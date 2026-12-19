import { describe, expect, it } from 'vitest';
import { computeParkland, planningActS42, planningActSubdivision, torontoParkland, type ParklandInput } from '../../src/yield/index.ts';

const HA = 10_000;
const s42 = planningActS42();
const sub = planningActSubdivision();
const base = (o: Partial<ParklandInput>): ParklandInput => ({ path: 'site-plan', siteAreaM2: HA, residentialUnits: 100, statute: s42, ...o });

describe('parkland: Planning Act s.42 base rates', () => {
  it('takes 5% of residential land and 2% of commercial or industrial land (s.42(1))', () => {
    expect(computeParkland(base({})).landM2).toBeCloseTo(500, 9);
    const com = computeParkland(base({ residentialUnits: 0, nonResidentialGfaM2: 5000 }));
    expect(com.landM2).toBeCloseTo(200, 9);
  });

  it('scales the base rate by A/B where units are affordable (s.42(1.1))', () => {
    const r = computeParkland(base({ affordableUnits: 25 }));
    expect(r.baseLandM2).toBeCloseTo(375, 9); // 5% x 0.75 of 10,000 m2
  });

  it('ends the calculation for non-profit housing (s.42(1.2))', () => {
    const r = computeParkland(base({ exemptions: ['nonProfitHousing'] }));
    expect(r.exempt).toBe(true);
    expect(r.landM2).toBe(0);
    expect(r.governingRequirement!.citation.clause).toBe('42(1.2)');
  });
});

describe('parkland: alternative rate and ceilings (worked examples from the statute)', () => {
  it('1 ha site, 600 net units: 1 ha per 600 units would be 1 ha, held to the 10% ceiling (s.42(3), (3.3)(a))', () => {
    const r = computeParkland(base({ residentialUnits: 600, alternativeRateApplies: true }));
    expect(r.altLandM2).toBeCloseTo(0.1 * HA, 6);
    expect(r.landM2).toBeCloseTo(1000, 6);
    expect(r.governing).toBe('alternative-capped');
    expect(r.governingRequirement!.citation.clause).toBe('42(3.3)');
  });

  it('3 ha, 150 net units: 150/600 ha = 2,500 m2, under the 3,000 m2 ceiling; cash uses 150/1,000 ha = 1,500 m2 (s.42(6.0.1))', () => {
    const r = computeParkland(base({ siteAreaM2: 3 * HA, residentialUnits: 150, alternativeRateApplies: true }));
    expect(r.landM2).toBeCloseTo(2500, 6);
    expect(r.governing).toBe('alternative');
    expect(r.altCashEquivalentM2).toBeCloseTo(1500, 6);
    expect(r.cashEquivalentM2).toBeCloseTo(1500, 6); // equal to the base rate here (5% of 30,000 m2)
  });

  it('8 ha, 1,000 net units: ceiling is 15% for sites over 5 ha (s.42(3.3)(b))', () => {
    const r = computeParkland(base({ siteAreaM2: 8 * HA, residentialUnits: 1000, alternativeRateApplies: true }));
    expect(r.altLandM2).toBeCloseTo(12000, 6);
    expect(r.capM2).toBeCloseTo(12000, 6);
  });

  it('exactly 5 ha uses the 10% ceiling', () => {
    const r = computeParkland(base({ siteAreaM2: 5 * HA, residentialUnits: 5000, alternativeRateApplies: true }));
    expect(r.capM2).toBeCloseTo(5000, 6);
  });

  it('subtracts existing units and affordable units from net units (s.42(3.0.2), (3.0.3))', () => {
    const r = computeParkland(base({ residentialUnits: 300, existingUnits: 20, affordableUnits: 30, alternativeRateApplies: true, siteAreaM2: 5 * HA }));
    expect(r.netUnits).toBe(250);
    expect(r.altLandM2).toBeCloseTo((250 / 600) * HA, 6);
  });

  it('applies the subdivision path with s.51.1 citations', () => {
    const r = computeParkland({ path: 'subdivision', siteAreaM2: 10 * HA, residentialUnits: 1000, alternativeRateApplies: true, statute: sub, landValuePerHa: 2_000_000 });
    expect(r.landM2).toBeCloseTo(15000, 6); // 1000/600 ha = 16,667 m2, capped at 15% of 10 ha
    expect(r.cashEquivalentM2).toBeCloseTo(10000, 6); // 1,000 units / 1,000 per ha = 1 ha
    expect(r.cashValue).toBeCloseTo(2_000_000, 3);
    expect(r.governingRequirement!.citation.clause).toBe('51.1(3.4)');
    expect(r.notes.join(' ')).toContain('s.51.1(4)');
  });

  it('gives nothing extra when the alternative rate is not available', () => {
    const r = computeParkland(base({ residentialUnits: 600 }));
    expect(r.altLandM2).toBeNull();
    expect(r.landM2).toBeCloseTo(500, 9);
  });
});

describe('parkland: Toronto Chapter 415 on top of the Act', () => {
  const tor = torontoParkland();
  const t = (o: Partial<ParklandInput>) => computeParkland(base({ municipal: tor, alternativeRateApplies: true, ...o }));

  it('uses 0.4 ha per 300 units, held to the Act ceiling where it is lower than the by-law ceiling', () => {
    // 1 ha, 300 units: Toronto 0.4 ha = 4,000 m2; by-law ceiling 15% = 1,500; Act ceiling 10% = 1,000.
    const r = t({ residentialUnits: 300 });
    expect(r.landM2).toBeCloseTo(1000, 6);
    expect(r.notes.join(' ')).toMatch(/Act ceiling governs/);
  });

  it('takes the by-law rate when it is lower than the Act rate and within ceilings', () => {
    // 4 ha, 120 units: by-law 120/300 x 0.4 ha = 1,600 m2; Act 120/600 ha = 2,000 m2; base 5% = 2,000 m2 (greater-of).
    const r = t({ siteAreaM2: 4 * HA, residentialUnits: 120 });
    expect(r.altLandM2).toBeCloseTo(1600, 6);
    expect(r.landM2).toBeCloseTo(2000, 6);
    expect(r.governing).toBe('base');
  });

  it('deducts road conveyances before the base rate and the ceilings', () => {
    const r = t({ siteAreaM2: HA, roadConveyanceM2: 1500, residentialUnits: 10, alternativeRateApplies: false });
    expect(r.baseLandM2).toBeCloseTo(0.05 * 8500, 9);
  });

  it('uses the 5 to 10% band for transit-oriented community land of 5 ha or less (415-23D)', () => {
    const r = t({ siteAreaM2: 2 * HA, residentialUnits: 1000, tocLand: true });
    expect(r.capM2).toBeCloseTo(0.1 * 2 * HA, 6);
  });

  it('exempts industrial uses and non-profit housing', () => {
    expect(t({ exemptions: ['industrialUses'] }).landM2).toBe(0);
    expect(t({ exemptions: ['nonProfitHousing'] }).exempt).toBe(true);
  });

  it('gives a cash-in-lieu value from a land value the user supplies', () => {
    const r = t({ landValuePerHa: 3_000_000, residentialUnits: 10, alternativeRateApplies: false });
    expect(r.cashValue).toBeCloseTo((500 / HA) * 3_000_000, 6);
  });

  it('every metric carries a source', () => {
    for (const m of t({ residentialUnits: 300 }).metrics) expect(m.source.kind).toBeTruthy();
  });
});
