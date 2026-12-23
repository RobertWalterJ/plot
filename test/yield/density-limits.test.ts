import { describe, expect, it } from 'vitest';
import { DENSITY_LIMITS, DENSITY_STATUS, compareDensity, computeYield, homesAllowed, isBinding, quickZoningFromRuleset, quickZoningRuleset } from '../../src/yield/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';

const find = (id: string) => DENSITY_LIMITS.find((l) => l.id === id)!;
/** 100 homes on 2 ha, half of it roads and parks: 50 a gross hectare, 100 a net hectare. */
const plan = (rules?: ReturnType<typeof loadRuleset>) => computeYield({ land: { gross: 20_000, takeouts: [{ kind: 'row', area: 10_000 }] }, units: [{ id: 'a', label: 'A', count: 100 }], ...(rules ? { rules } : {}) });

describe('density limits', () => {
  it('each has a measure, a status and a source, and a figure not found is unknown', () => {
    expect(new Set(DENSITY_LIMITS.map((l) => l.id)).size).toBe(DENSITY_LIMITS.length);
    for (const l of DENSITY_LIMITS) {
      expect(DENSITY_STATUS[l.status], l.id).toBeTruthy();
      expect(['gross', 'net', null], l.id).toContain(l.basis);
      expect(l.min === 0 || l.max === 0, l.id).toBe(false);
      expect(l.min === null || l.max === null || l.min <= l.max, l.id).toBe(true);
      expect(l.url, l.id).toMatch(/^https:\/\//);
      expect(l.quote && l.section && l.page, l.id).toBeTruthy();
    }
    for (const l of DENSITY_LIMITS.filter((x) => /draft/i.test(x.document))) expect(isBinding(l), l.id).toBe(false);
    for (const id of ['oshawa-medium-density-ii-residential', 'hamilton-chart-medium-density-2-and-variants', 'saugeen-shores-r4-zone-2017']) expect(isBinding(find(id)), id).toBe(false);
  });
  it('a gross limit is not used on a net area, and an unknown maximum is not unlimited', () => {
    const r3 = find('saugeen-shores-r3-zone');
    expect(homesAllowed(r3, { ha: 0.6, basis: 'gross' })).toEqual({ homes: 24, warning: null });
    expect(homesAllowed(r3, { ha: 0.6, basis: 'net' }).homes).toBeNull();
    expect(homesAllowed(r3, { ha: 0.6, basis: 'net' }).warning).toMatch(/gross hectare and the area is net/);
    expect(homesAllowed(find('clarington-courtice-low-density-residential'), { ha: 1, basis: 'net' }).warning).toMatch(/not unlimited/);
    expect(homesAllowed(find('collingwood-mid-rise-buildings'), { ha: 1, basis: 'net' }).homes).toBeNull();
  });
  it('compares a plan on the limit\'s own measure', () => {
    const y = plan();
    const at = (id: string) => compareDensity(find(id), y);
    expect([at('saugeen-shores-medium-density').provided, at('saugeen-shores-medium-density').verdict]).toEqual([50, 'within']);
    expect([at('hamilton-low-density-residential').provided, at('hamilton-low-density-residential').verdict]).toEqual([100, 'above']);
    expect(at('clarington-courtice-high-density-mixed-use').verdict).toBe('below');
    expect(at('saugeen-shores-r4-zone').verdict).toBe('unknown');
  });
});

describe('a density limit typed into Quick zoning', () => {
  const form = (basis?: 'gross' | 'net') => ({ name: 'T', maxUnitsPerHa: 75, ...(basis ? { unitsPerHaBasis: basis } : {}) });
  const run = (basis?: 'gross' | 'net') => plan(loadRuleset(quickZoningRuleset(form(basis))));
  it('is tested on the land it divides by', () => {
    expect(run('gross').violations).toEqual([]);
    expect(run('net').violations.map((v) => [v.required, v.provided, v.delta])).toEqual([[75, 100, 25]]);
  });
  it('that does not say gross or net gives a warning, not a verdict, where the two disagree', () => {
    expect(run().violations).toEqual([]);
    expect(run().notes.join(' ')).toMatch(/does not say gross or net/);
    // Over on both measures: over whichever is meant.
    const over = plan(loadRuleset(quickZoningRuleset({ name: 'T', maxUnitsPerHa: 40 })));
    expect(over.violations).toHaveLength(1);
  });
  it('reads back as it was typed', () => {
    for (const b of [undefined, 'gross', 'net'] as const) expect(quickZoningFromRuleset(loadRuleset(quickZoningRuleset(form(b))), 'T')).toEqual(form(b));
  });
});
