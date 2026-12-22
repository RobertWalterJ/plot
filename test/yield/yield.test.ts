import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  comparisonCsv, compareScenarios, computeYield, densityTargetRules, landBudgetCsv, planningActS42, quickYield, torontoParkland, torontoPpuRules,
  quickZoningFromRuleset, quickZoningRuleset, yieldCsv, yieldReport, type QuickYieldInput, type Range3,
} from '../../src/yield/index.ts';
import { loadRuleset, rulesetFromTable, rulesetToTable, resolve, type Ruleset } from '../../src/rules/index.ts';
import { placeMassing } from '../../src/generators/massing/index.ts';
import { rect } from '../../src/geometry/index.ts';

const apartments = loadRuleset(JSON.parse(readFileSync('rulesets/toronto-569-2013/apartment-zones.json', 'utf8')) as Ruleset);
const ppu = { kind: 'ruleset' as const, rules: torontoPpuRules() };

const site = {
  gross: 20_000,
  takeouts: [{ kind: 'row' as const, percentOfGross: 15 }, { kind: 'park' as const, area: 1200 }, { kind: 'natural-heritage-hazard' as const, area: 2000 }],
};

describe('computeYield', () => {
  const base = () => computeYield({
    land: site, ppu,
    units: [{ id: 'apt', label: 'Apartments', category: 'apartment-2plus-bed', count: 200, gfaPerUnitM2: 85 }],
    nonResidentialGfaM2: 1000,
    jobs: { byUse: [{ label: 'Retail', gfaM2: 1000, gfaPerJob: 40 }] },
    rules: apartments,
    ruleContext: { labelDensity: 1 },
    amenityProvidedM2: 500,
    buildingFootprintM2: { value: 4000, from: 'layout', ref: 'massing-1' },
  });

  it('measures density, FSI and population against the land budget', () => {
    const r = base();
    const netDev = 20_000 - 3000 - 1200 - 2000;
    expect(r.byKey['land.netDevelopableM2']!.value).toBeCloseTo(netDev, 6);
    expect(r.byKey['density.grossUph']!.value).toBeCloseTo(200 / 2, 9);
    expect(r.byKey['density.netDevelopableUph']!.value).toBeCloseTo(200 / (netDev / 1e4), 9);
    expect(r.byKey['gfa.totalM2']!.value).toBeCloseTo(200 * 85 + 1000, 6);
    expect(r.byKey['fsi.netDevelopable']!.value).toBeCloseTo((200 * 85 + 1000) / netDev, 9);
    expect(r.byKey['population.total']!.value).toBeCloseTo(200 * 2.16, 9);
    expect(r.byKey['jobs.total']!.value).toBeCloseTo(25, 9);
    expect(r.byKey['peopleAndJobs.perGrossHa']!.value).toBeCloseTo((432 + 25) / 2, 9);
    expect(r.byKey['coverage.percent']!.source.kind).toBe('layout');
  });

  it('reports violations in the standard shape, with a citation', () => {
    const r = base();
    const fsi = r.violations.find((v) => v.ruleId === 'apartment.fsi.max')!;
    expect(fsi).toMatchObject({ comparator: 'max', required: 1, geometryRef: 'yield' });
    expect(fsi.provided).toBeGreaterThan(1);
    expect(fsi.delta).toBeCloseTo(fsi.provided - 1, 9);
    expect(fsi.citation.clause).toBe('15.10.40.40(1)');
    const amenity = r.violations.find((v) => v.ruleId === 'apartment.amenity.min')!;
    expect(amenity).toMatchObject({ required: 800, provided: 500, delta: -300 });
  });

  it('every metric has a source, and ruleset sources carry citations', () => {
    for (const m of base().metrics) {
      expect(m.source.kind).toMatch(/ruleset|user|layout|assumption|derived/);
      if (m.source.kind === 'ruleset') expect(m.source.citation.text.length).toBeGreaterThan(0);
    }
  });

  it('compares people and jobs per hectare with a density target', () => {
    const r = computeYield({
      land: { gross: 100_000, takeouts: [{ kind: 'natural-heritage-hazard', area: 20_000 }] }, ppu,
      units: [{ id: 'a', label: 'A', category: 'single-semi', count: 150 }],
      densityTarget: { rules: densityTargetRules(), ruleId: 'density.target.growthPlan.designatedGreenfield.peopleAndJobsPerHa', context: { municipalityGroup: 'regions-50' } },
    });
    expect(r.byKey['target.peopleAndJobsPerHa']!.value).toBe(50);
    expect(r.byKey['peopleAndJobs.perHaLessConstraints']!.value).toBeCloseTo((150 * 3.69) / 8, 9); // 69.2
    expect(r.violations).toEqual([]);
    const low = computeYield({
      land: { gross: 100_000, takeouts: [] }, ppu, units: [{ id: 'a', label: 'A', category: 'single-semi', count: 100 }],
      densityTarget: { rules: densityTargetRules(), ruleId: 'density.target.growthPlan.designatedGreenfield.peopleAndJobsPerHa', context: { municipalityGroup: 'regions-50' }, basis: 'gross' },
    });
    expect(low.violations[0]).toMatchObject({ comparator: 'min', required: 50 });
  });

  it('checks parkland provided in the land budget against the requirement, and cites the clause', () => {
    const r = computeYield({
      land: { gross: 50_000, takeouts: [{ kind: 'park', area: 1000 }] }, ppu,
      units: [{ id: 'a', label: 'A', category: 'single-semi', count: 300 }],
      parkland: { path: 'site-plan', statute: planningActS42(), alternativeRateApplies: true },
    });
    expect(r.byKey['parkland.requiredLandM2']!.value).toBeCloseTo(5000, 6); // 300/600 ha = 5,000 m2, which meets the 10% ceiling on 5 ha exactly
    const v = r.violations.find((x) => x.ruleId.startsWith('parkland.required'))!;
    expect(v).toMatchObject({ required: 5000, provided: 1000 });
    expect(v.citation.document).toMatch(/Planning Act/);
  });

  it('estimates development charges only from the user\'s rate table', () => {
    const none = computeYield({ land: site, units: [{ id: 'a', label: 'A', count: 10 }] });
    expect(none.byKey['dc.estimate']).toBeUndefined();
    const r = computeYield({ land: site, units: [{ id: 'a', label: 'A', category: 'apt', count: 10 }], nonResidentialGfaM2: 100, dc: { label: 'Test rates', perUnit: { apt: 1000 }, perM2NonResidential: 5 } });
    expect(r.byKey['dc.estimate']!.value).toBe(10_500);
    expect(r.byKey['dc.estimate']!.source.kind).toBe('user');
  });

  it('computes parking required and provided from rate rules, never from code', () => {
    const zoning = loadRuleset(quickZoningRuleset({ name: 'T', parkingPerUnit: 0.7, visitorParkingPerUnit: 0.1 }));
    const r = computeYield({ land: site, units: [{ id: 'a', label: 'A', count: 100 }], rules: zoning, parkingProvided: 60 });
    expect(r.byKey['parking.required']!.value).toBe(80);
    expect(r.violations.find((v) => v.ruleId === 'parking.required.perUnit.min')).toMatchObject({ required: 80, provided: 60, delta: -20 });
    const none = computeYield({ land: site, units: [{ id: 'a', label: 'A', count: 100 }], rules: apartments, parkingProvided: 60 });
    expect(none.byKey['parking.required']).toBeUndefined();
    expect(none.notes.join(' ')).toMatch(/not transcribed/);
  });
});

const r3 = (a: number, b: number, c: number): Range3 => { const [min, likely, max] = [a, b, c].sort((x, y) => x - y) as [number, number, number]; return { min, likely, max }; };

describe('quick yield', () => {
  const mix = [{ id: 'th', label: 'Townhouses', category: 'multiple-2plus-bed', share: 0.6 }, { id: 'apt', label: 'Apartments', category: 'apartment-2plus-bed', share: 0.4 }];
  const input = (method: QuickYieldInput['method']): QuickYieldInput => ({
    parcelAreaM2: 100_000, mix, method,
    takeouts: [{ kind: 'row', percent: { min: 18, likely: 22, max: 26 } }, { kind: 'natural-heritage-hazard', percent: { min: 5, likely: 8, max: 12 } }],
    base: { ppu, parkland: { path: 'subdivision', statute: planningActS42(), alternativeRateApplies: true } },
  });

  it('returns ordered low <= likely <= high for density, FSI and lots methods', () => {
    const methods: QuickYieldInput['method'][] = [
      { kind: 'density', netUph: { min: 30, likely: 40, max: 55 } },
      { kind: 'fsi', fsi: { min: 1, likely: 1.5, max: 2.2 }, efficiency: { min: 0.75, likely: 0.8, max: 0.85 }, avgUnitM2: { min: 60, likely: 75, max: 90 } },
      { kind: 'lots' },
    ];
    for (const m of methods) {
      const q = quickYield({ ...input(m), mix: m.kind === 'lots' ? mix.map((t) => ({ ...t, lotAreaM2: { min: 150, likely: 200, max: 280 } })) : mix });
      expect(q.estimate).toBe(true);
      for (const k of ['units.total', 'population.total', 'density.netResidentialUph', 'density.grossUph', 'land.netDevelopableM2'] as const) {
        const v = q.range[k]!;
        expect(v.low!).toBeLessThanOrEqual(v.likely! + 1e-9);
        expect(v.likely!).toBeLessThanOrEqual(v.high! + 1e-9);
      }
      expect(q.cases.low.estimate).toBe(true);
      expect(q.cases.likely.byKey['units.total']!.label).toMatch(/estimate/);
    }
  });

  it('is ordered for any ranges (property)', async () => {
    await fc.assert(fc.property(
      fc.double({ min: 5000, max: 5e6, noNaN: true }),
      fc.tuple(fc.double({ min: 0, max: 40, noNaN: true }), fc.double({ min: 0, max: 40, noNaN: true }), fc.double({ min: 0, max: 40, noNaN: true })),
      fc.tuple(fc.double({ min: 5, max: 200, noNaN: true }), fc.double({ min: 5, max: 200, noNaN: true }), fc.double({ min: 5, max: 200, noNaN: true })),
      (area, tk, uph) => {
        const q = quickYield({ ...input({ kind: 'density', netUph: r3(...uph) }), parcelAreaM2: area, takeouts: [{ kind: 'row', percent: r3(...tk) }] });
        const u = q.range['units.total']!;
        expect(u.low!).toBeLessThanOrEqual(u.likely! + 1e-9);
        expect(u.likely!).toBeLessThanOrEqual(u.high! + 1e-9);
        const p = q.range['parkland.requiredLandM2']!;
        expect(p.low!).toBeLessThanOrEqual(p.likely! + 1e-6);
        expect(p.likely!).toBeLessThanOrEqual(p.high! + 1e-6);
      }), { numRuns: 100 });
  });

  it('rejects unordered ranges and reports what the estimate rests on', () => {
    expect(() => quickYield(input({ kind: 'density', netUph: { min: 50, likely: 40, max: 60 } }))).toThrow(/min <= likely <= max/);
    const q = quickYield(input({ kind: 'density', netUph: { min: 30, likely: 40, max: 55 } }));
    expect(q.assumptions[0]).toMatch(/Estimate/);
    // Likely case worked by hand: 100,000 m2, takeouts 30%, 7 ha net, 40 uph = 280 units.
    expect(q.range['units.total']!.likely).toBeCloseTo(280, 6);
    expect(q.range['population.total']!.likely).toBeCloseTo(280 * (0.6 * 3.05 + 0.4 * 2.16), 6);
  });
});

describe('scenario comparison and export', () => {
  const a = computeYield({ id: 'a', label: 'Scheme A', land: site, ppu, units: [{ id: 'apt', label: 'Apartments', category: 'apartment-2plus-bed', count: 100, gfaPerUnitM2: 80 }] });
  const b = computeYield({ id: 'b', label: 'Scheme B', land: site, ppu, units: [{ id: 'apt', label: 'Apartments', category: 'apartment-2plus-bed', count: 150, gfaPerUnitM2: 80 }] });

  it('lays scenarios side by side with deltas against the first', () => {
    const c = compareScenarios([a, b]);
    const units = c.rows.find((r) => r.key === 'units.total')!;
    expect(units.values).toEqual([100, 150]);
    expect(units.deltas).toEqual([0, 50]);
    expect(units.percentDeltas[1]).toBeCloseTo(50, 9);
    expect(() => compareScenarios([a])).toThrow();
    expect(comparisonCsv(c).split('\r\n')[0]).toContain('delta: Scheme B');
  });

  it('exports a plain object and CSV; numbers stay unrounded in the object', () => {
    const rep = yieldReport(b);
    expect(JSON.parse(JSON.stringify(rep))).toEqual(rep);
    const pop = rep.metrics.find((m) => m.key === 'population.total')!;
    expect(pop.value).toBeCloseTo(150 * 2.16, 12);
    expect(rep.metrics.find((m) => m.key === 'population.apt')!.clause).toMatch(/Table 9/);
    const csv = yieldCsv(b, 1);
    expect(csv).toContain('units.total,Total units,150,count');
    expect(landBudgetCsv(b.land).split('\r\n').at(-2)).toMatch(/^Gross site area,20000,100/);
  });
});

describe('Quick zoning form', () => {
  const form = {
    name: 'Test zone', source: 'Example By-law 1-2026, Table 4', minLotAreaM2: 400, minLotFrontageM: 12, frontSetbackM: 6, rearSetbackM: 7.5, sideSetbackM: 1.2,
    maxHeightM: 24, maxStoreys: 8, maxCoveragePercent: 45, maxFsi: 2.5, maxUnitsPerHa: 150, parkingPerUnit: 0.8, visitorParkingPerUnit: 0.15, amenityPerUnitM2: 5,
  };

  it('turns into a valid ruleset with user-input citations and reads back unchanged', () => {
    const rs = quickZoningRuleset(form);
    const loaded = loadRuleset(rs);
    expect(rs.custom).toBe(true);
    for (const r of rs.rules) {
      expect(r.status).toBe('transcribed');
      expect(r.citation.clause).toBe('User input');
      expect(r.citation.document).toBe('Example By-law 1-2026, Table 4');
    }
    expect(quickZoningFromRuleset(loaded, form.name)).toEqual(form);
    expect(resolve(loaded, 'apartment.amenity.min', { units: 40 }).value).toBe(200);
    expect(resolve(loaded, 'lot.area.min').value).toBe(400);
  });

  it('survives the CSV table round trip', () => {
    const rs = quickZoningRuleset(form);
    const csv = rulesetToTable(rs);
    const back = rulesetFromTable(csv, { id: rs.id, name: rs.name, jurisdiction: rs.jurisdiction, document: rs.document });
    expect(back.problems).toEqual([]);
    expect(quickZoningFromRuleset(loadRuleset(back.ruleset), form.name)).toEqual(form);
  });

  it('leaves blank fields out, and rejects negative numbers', () => {
    const rs = quickZoningRuleset({ name: 'Only FSI', maxFsi: 1.2 });
    expect(rs.rules.map((r) => r.id)).toEqual(['apartment.fsi.max']);
    expect(() => quickZoningRuleset({ name: 'Bad', maxFsi: -1 })).toThrow(/zero or more/);
    expect(() => loadRuleset(quickZoningRuleset({ name: 'Empty' }))).not.toThrow();
  });

  it('feeds the existing massing generator and the yield module unchanged', () => {
    const rules = loadRuleset(quickZoningRuleset(form));
    const m = placeMassing({ lot: rect(0, 0, 60, 50), row: [rect(-20, -20, 80, 0)], rules, design: { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 } });
    expect(m.storeys).toBeLessThanOrEqual(8);
    expect(m.fsi).toBeLessThanOrEqual(2.5 + 1e-9);
    const y = computeYield({ land: { gross: 3000, takeouts: [] }, units: [{ id: 'a', label: 'A', count: m.units }], rules, residentialGfaM2: { value: m.gfa, from: 'layout' } });
    expect(y.violations.filter((v) => v.ruleId === 'apartment.fsi.max')).toEqual([]);
  });
});
