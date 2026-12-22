import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildLandBudget, personsPerUnit, torontoPpuRules, computeYield, type TakeoutKind } from '../../src/yield/index.ts';

const kinds: TakeoutKind[] = ['natural-heritage-hazard', 'buffer', 'row', 'stormwater', 'park', 'school', 'walkway', 'reserve', 'other'];

describe('land budget', () => {
  it('lines add up to the gross area (property)', async () => {
    await fc.assert(fc.property(
      fc.double({ min: 100, max: 1e7, noNaN: true }),
      fc.array(fc.tuple(fc.constantFrom(...kinds), fc.double({ min: 0, max: 20, noNaN: true })), { maxLength: 4 }),
      fc.double({ min: 0, max: 0.3, noNaN: true }),
      fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: undefined }),
      (gross, tk, nonResShare, resShare) => {
        const takeouts = tk.map(([kind, percentOfGross]) => ({ kind, percentOfGross }));
        const afterTakeouts = gross * (1 - takeouts.reduce((s, t) => s + t.percentOfGross, 0) / 100);
        const b = buildLandBudget({
          gross, takeouts,
          nonResidentialBlocks: [{ label: 'Commercial', area: afterTakeouts * nonResShare }],
          ...(resShare === undefined ? {} : { residentialArea: afterTakeouts * (1 - nonResShare) * resShare }),
        });
        const sum = b.lines.reduce((s, l) => s + l.areaM2, 0);
        expect(Math.abs(sum - gross)).toBeLessThan(1e-6);
        expect(b.overAllocatedM2).toBe(0);
        expect(Math.abs(b.lines.reduce((s, l) => s + l.percentOfGross, 0) - 100)).toBeLessThan(1e-6);
      }), { numRuns: 200 });
  });

  it('works out net developable and net residential areas, with areas winning over percents', () => {
    const b = buildLandBudget({
      gross: 100_000,
      takeouts: [{ kind: 'natural-heritage-hazard', area: 10_000 }, { kind: 'row', percentOfGross: 20 }, { kind: 'park', area: { value: 5000, from: 'layout' }, percentOfGross: 99 }],
      nonResidentialBlocks: [{ label: 'Retail block', area: 5000 }],
    });
    expect(b.takeoutM2).toBeCloseTo(35_000, 6);
    expect(b.netDevelopableM2).toBeCloseTo(65_000, 6);
    expect(b.netResidentialM2).toBeCloseTo(60_000, 6);
    expect(b.lines.find((l) => l.kind === 'park')!.source.kind).toBe('layout');
    expect(b.warnings.join(' ')).toMatch(/area is used/);
  });

  it('flags takeouts beyond the gross area instead of hiding them', () => {
    const b = buildLandBudget({ gross: 1000, takeouts: [{ kind: 'row', area: 700 }, { kind: 'buffer', area: 500 }] });
    expect(b.overAllocatedM2).toBeCloseTo(200, 9);
    expect(b.netDevelopableM2).toBe(0);
    expect(b.warnings.length).toBe(1);
  });
});

describe('persons per unit and population', () => {
  const ppu = { kind: 'ruleset' as const, rules: torontoPpuRules() };

  it('reads the Toronto study values with their citation', () => {
    const p = personsPerUnit(ppu, 'single-semi')!;
    expect(p.value).toBe(3.69);
    expect(p.source).toMatchObject({ kind: 'ruleset', ruleId: 'ppu.persons' });
    expect(personsPerUnit(ppu, 'apartment-2plus-bed')!.value).toBe(2.16);
    expect(personsPerUnit(ppu, 'dwelling-room')!.value).toBe(1);
    expect(personsPerUnit(ppu, 'castle')).toBeNull();
  });

  it('the study factors keep the ratios in the by-law charge schedule (Chapter 415 Schedule A-3)', () => {
    const charge = { 'single-semi': 137040, 'multiple-2plus-bed': 113271, 'multiple-1bed-bach': 56819, 'apartment-2plus-bed': 80218, 'apartment-1bed-bach': 52367, 'dwelling-room': 37138 };
    for (const [k, c] of Object.entries(charge)) expect(personsPerUnit(ppu, k)!.value).toBeCloseTo((c / 137040) * 3.69, 1);
  });

  it('sums population over a mix', () => {
    const r = computeYield({
      land: { gross: 20_000, takeouts: [] }, ppu,
      units: [{ id: 'th', label: 'Townhouses', category: 'multiple-2plus-bed', count: 10 }, { id: 'apt', label: 'Apartments', category: 'apartment-2plus-bed', count: 20 }, { id: 'one', label: 'One bed', category: 'apartment-1bed-bach', count: 30 }],
    });
    expect(r.byKey['population.total']!.value).toBeCloseTo(10 * 3.05 + 20 * 2.16 + 30 * 1.41, 9);
    expect(r.byKey['population.th']!.source.kind).toBe('ruleset');
  });

  it('accepts a user table and says so in the source', () => {
    const r = computeYield({ land: { gross: 10_000, takeouts: [] }, ppu: { kind: 'table', table: { x: 2.5 } }, units: [{ id: 'a', label: 'A', category: 'x', count: 4 }] });
    expect(r.byKey['population.total']!.value).toBe(10);
    expect(r.byKey['population.a']!.source.kind).toBe('user');
  });

  it('does not guess a missing category', () => {
    const r = computeYield({ land: { gross: 10_000, takeouts: [] }, ppu: { kind: 'table', table: {} }, units: [{ id: 'a', label: 'A', count: 4 }] });
    expect(r.byKey['population.total']!.value).toBeNull();
    expect(r.notes.join(' ')).toMatch(/No persons per unit/);
  });
});
