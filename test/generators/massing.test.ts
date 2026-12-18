import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { placeMassing } from '../../src/generators/massing/index.ts';
import { loadRuleset, type Ruleset } from '../../src/rules/index.ts';
import { rect, totalArea } from '../../src/geometry/index.ts';

const rules = loadRuleset(JSON.parse(readFileSync('rulesets/toronto-569-2013/apartment-zones.json', 'utf8')) as Ruleset);
// A 60 m by 50 m lot with a street along its south side (synthetic).
const lot = rect(0, 0, 60, 50);
const row = [rect(-20, -20, 80, 0)];
const design = { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 };

describe('apartment massing placer (RA zone)', () => {
  it('finds the front edge and steps the envelope back above 11 m', () => {
    const m = placeMassing({ lot, row, rules, design });
    expect(m.frontEdges).toEqual([0]);
    expect(m.height).toBe(24); // 24.0 m default height, 15.10.40.10(1)(B)
    expect(m.storeys).toBe(8);
    // Storeys 1 to 3 (top 9 m) take 7.5 m rear and side yards; storey 4 (top 12 m) takes 8.5 m.
    expect(m.tiers[0]).toMatchObject({ fromStorey: 1, toStorey: 3, setbacks: { front: 6, rear: 7.5, side: 7.5 } });
    expect(m.tiers[1]!.setbacks.rear).toBe(8.5);
    // Ground floor plate: (60 - 2*7.5) x (50 - 6 - 7.5).
    expect(m.tiers[0]!.area).toBeCloseTo(45 * 36.5, 3);
    // Each tier sits inside the one below.
    for (let i = 1; i < m.tiers.length; i++) expect(m.tiers[i]!.area).toBeLessThan(m.tiers[i - 1]!.area);
    expect(m.violations).toEqual([]);
    expect(m.amenityRequired).toBe(m.units * 4);
  });

  it('holds the floor space index to the zone label d value', () => {
    const m = placeMassing({ lot, row, rules, design, context: { labelDensity: 2 } });
    expect(m.fsi).toBeLessThanOrEqual(2 + 1e-9);
    expect(m.storeys).toBeLessThan(8);
    expect(m.violations).toEqual([]);
  });

  it('reports a height above the overlay in relief mode', () => {
    const m = placeMassing({ lot, row, rules, design: { ...design, targetHeight: 30 }, mode: 'relief', context: { overlayHeight: 20 } });
    const v = m.violations.find((x) => x.ruleId === 'apartment.height.max');
    expect(v).toMatchObject({ required: 20, provided: 30, delta: 10 });
    expect(v!.citation.clause).toBe('15.10.40.10(1)(A)');
  });

  it('flags a lot below the 24 m default frontage', () => {
    const narrow = placeMassing({ lot: rect(0, 0, 20, 50), row, rules, design });
    expect(narrow.violations.map((v) => v.ruleId)).toContain('apartment.lot.frontage.min');
    expect(totalArea(narrow.tiers[0]!.footprint)).toBeGreaterThan(0);
  });

  it('caps units at the zone label u value', () => {
    const m = placeMassing({ lot, row, rules, design, context: { labelUnits: 50 } });
    expect(m.units).toBe(50);
  });
});
