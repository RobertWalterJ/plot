/**
 * Phase 7 (SPEC 21.13, 4.5, 22.1): generators take respected regions as pure inputs.
 * Kept easements constrain building envelopes, not lots; conveyed land leaves lot areas;
 * a lot line role override changes the setback and envelope; parks need public access.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import { DEFAULT_OPEN_SPACE_PARAMS, generateLots, NO_PUBLIC_ACCESS, type Typology } from '../../src/generators/lots/index.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { checkConservationAccess, checkParkAccess, CONSERVATION_ACCESS_CITATION, parkAccess } from '../../src/generators/parks/access.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { readJson, toronto } from '../helpers.ts';

const rules = combineRulesets(
  loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')),
  loadRuleset(readJson('rulesets/example/road-classes.json')),
);
const fx = readJson('fixtures/subdivision-10ha.json') as { site: number[][]; centrelines: { id: string; roadClass: string; points: number[][] }[] };
const site = polygon(fx.site.map(([x, y]) => pt(x!, y!)));
const centrelines: Centreline[] = fx.centrelines.map((c) => ({ ...c, points: c.points.map(([x, y]) => pt(x!, y!)) }));
const mix: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 100 }];
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]);

const roads = generateRoads({ site, centrelines, rules });
const base = { row: roads.row, typologies: mix, mixBasis: 'units' as const, rules, mode: 'as-of-right' as const };
const plain = generateLots({ ...base, blocks: roads.blocks });

describe('roads take exclusions (SPEC 21.13)', () => {
  it('keeps the partition: right-of-way, blocks, remnants and excluded land make up the site', async () => {
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 5, max: 380 }), fc.integer({ min: 5, max: 230 }), fc.integer({ min: 2, max: 30 }), fc.integer({ min: 2, max: 30 }),
      async (x, y, w, h) => {
        const ex = rect(x, y, Math.min(400, x + w), Math.min(250, y + h));
        const r = generateRoads({ site, centrelines, rules, exclusions: [ex] });
        const parts = [...r.row, ...r.blocks, ...r.remnants, ...r.excluded];
        // No gaps: the parts cover the site.
        expect(totalArea(difference([site], parts))).toBeLessThan(1e-6);
        // No overlaps: blocks never touch excluded land.
        expect(totalArea(intersection(r.blocks, [ex]))).toBeLessThan(1e-6);
        const sum = parts.reduce((s, p) => s + polygonArea(p), 0);
        expect(Math.abs(sum - polygonArea(site))).toBeLessThan(1e-3);
      },
    ), { numRuns: 12 });
  });
});

describe('lots take kept easements and conveyed land (SPEC 21.13 acceptance)', () => {
  // A 3 m servicing easement across the rear of the lots of the block between streets A and B (west of D). The Phase 8
  // cutter puts the block's one shared rear line at its middle, y = 82.5; the easement runs 11.5 to 14.5 m in from it, so
  // it reaches past the rear yard and the building depth limit into the building envelopes of the south row.
  const easement = rect(0, 68, 191, 71);

  it('a kept easement through a block keeps buildings off it and leaves lots intact', () => {
    const kept = generateLots({ ...base, blocks: roads.blocks, buildingKeepClear: [easement] });
    expect(kept.lots.length).toBe(plain.lots.length);
    expect(kept.metrics.lotArea).toBeCloseTo(plain.metrics.lotArea, 3);
    const touched = kept.lots.filter((l) => totalArea(intersection([l.polygon], [easement])) > 1e-6);
    expect(touched.length).toBeGreaterThan(0);
    for (const l of kept.lots) if (l.envelope) expect(totalArea(intersection([l.envelope], [easement]))).toBeLessThan(1e-6);
    expect(touched.some((l) => l.keptClear)).toBe(true);
  });

  it('a conveyed widening is removed from lot areas', () => {
    // A 1 m widening along the north side of street A, west of D.
    const widening = rect(0, 49, 191, 50);
    const res = generateLots({ ...base, blocks: roads.blocks, exclusions: [widening] });
    for (const l of res.lots) expect(totalArea(intersection([l.polygon], [widening]))).toBeLessThan(1e-6);
    expect(res.metrics.lotArea).toBeLessThan(plain.metrics.lotArea - 100);
  });
});

describe('lot line role override (SPEC 4.5 acceptance)', () => {
  it('interior side to exterior side changes the setback, the envelope and the line role, with no other edit', () => {
    const lot = plain.lots.find((l) => !l.corner && l.lines.some((x) => x.role === 'interiorSide'))!;
    const line = lot.lines.find((x) => x.role === 'interiorSide')!;
    const at = pt((line.a.x + line.b.x) / 2, (line.a.y + line.b.y) / 2);
    // The by-law's corner-lot side yard (10.20.40.70(6)) applies only where an adjacent lot fronts the flanking street;
    // this test variant takes that condition as met, so the exterior side yard differs from the interior one.
    const zones = structuredClone(readJson('rulesets/toronto-569-2013/residential-zones.json')) as { rules: { id: string; cases?: { when: string }[] }[] };
    zones.rules.find((r) => r.id === 'lot.setback.sideStreet.min')!.cases![0]!.when = "zone == 'RD' && frontageRequired >= 12.0";
    const variant = combineRulesets(loadRuleset(zones), loadRuleset(readJson('rulesets/example/road-classes.json')));
    const before = generateLots({ ...base, rules: variant, blocks: roads.blocks });
    expect(before.lots.find((l) => l.id === lot.id)!.envelope).toEqual(lot.envelope);
    const res = generateLots({ ...base, rules: variant, blocks: roads.blocks, lotLineOverrides: [{ lot: lot.id, at, role: 'exteriorSide' }] });
    const after = res.lots.find((l) => l.id === lot.id)!;
    const changed = after.lines.find((x) => Math.hypot((x.a.x + x.b.x) / 2 - at.x, (x.a.y + x.b.y) / 2 - at.y) < 0.05)!;
    expect(changed.role).toBe('exteriorSide');
    expect(changed.auto).toBe('interiorSide');
    expect(changed.setback).toBeGreaterThan(line.setback);
    expect(polygonArea(after.envelope!)).toBeLessThan(polygonArea(lot.envelope!));
    expect(after.polygon).toEqual(lot.polygon);
    // Every other lot is unchanged.
    expect(res.lots.length).toBe(plain.lots.length);
    const other = res.lots.find((l) => l.id !== lot.id && !l.corner)!;
    expect(other.envelope).toEqual(plain.lots.find((l) => l.id === other.id)!.envelope);
  });
});

describe('parking takes exclusions', () => {
  it('lays out stalls only off the excluded land', () => {
    const lot = rect(0, 0, 80, 60);
    const ex = rect(0, 0, 80, 10);
    const params = { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.6, use: 'other' as const, parkingZone: 'none' as const, maxOptions: 3 };
    const r = generateParking({ boundary: lot, rules: toronto(), params, mode: 'as-of-right', exclusions: [ex] });
    expect(r.options.length).toBeGreaterThan(0);
    for (const o of r.options) for (const s of o.stalls) expect(totalArea(intersection([polygon(s.ring)], [ex]))).toBeLessThan(1e-6);
  });
});

describe('park access (SPEC 22.1)', () => {
  const street = [rect(0, 0, 200, 18)];
  it('accepts a park fronting a public street and one reached by a public walkway', () => {
    expect(parkAccess(rect(0, 18, 40, 60), street, [], 20).via).toBe('street');
    const walk = rect(50, 18, 56, 60);
    expect(parkAccess(rect(40, 60, 80, 100), street, [walk], 6).via).toBe('walkway');
  });

  it('flags a park with no public access, with its geometry, even beside an easement or private road', () => {
    const v = checkParkAccess({ parks: [{ id: 'park-1', polygon: rect(0, 60, 40, 100), label: 'Park 1' }], publicRow: street, walkways: [], accessWidth: 20 });
    expect(v).toHaveLength(1);
    expect(v[0]!.ruleId).toBe('design.park.publicAccess');
    expect(v[0]!.citation.clause).toBe('22.1');
    expect(v[0]!.geometryRef).toBe('park-1');
    expect(v[0]!.required).toBe(20);
    expect(v[0]!.delta).toBeLessThan(0);
  });

  it('never labels land with no public access a park in the lot fabric', () => {
    const all = [...plain.remnants];
    for (const r of all) if (r.use === 'park') expect(parkAccess(r.polygon, roads.row, all.filter((x) => x.use === 'walkway').map((x) => x.polygon), 20).via).not.toBe('none');
    expect(NO_PUBLIC_ACCESS).toMatch(/no public access/);
  });
});

describe('conservation block access (SPEC 22.1)', () => {
  const street = [rect(0, 0, 200, 18)];
  const need = DEFAULT_OPEN_SPACE_PARAMS.conservationAccessWidth;
  it('takes the access width from the open space design defaults', () => {
    expect(need).toBe(10);
  });
  it('accepts a block with the frontage, or a public walkway of that width to a street', () => {
    expect(checkConservationAccess({ blocks: [{ id: 'c1', polygon: rect(0, 18, need, 60), label: 'C1' }], publicRow: street, walkways: [], accessWidth: need })).toEqual([]);
    const walk = rect(50, 18, 50 + need, 60);
    expect(checkConservationAccess({ blocks: [{ id: 'c2', polygon: rect(40, 60, 80, 100), label: 'C2' }], publicRow: street, walkways: [walk], accessWidth: need })).toEqual([]);
  });
  it('flags a block with less frontage, or none, with the standard fields', () => {
    const v = checkConservationAccess({ blocks: [
      { id: 'c3', polygon: rect(0, 18, need / 2, 60), label: 'C3' },
      { id: 'c4', polygon: rect(0, 60, 40, 100), label: 'C4' },
    ], publicRow: street, walkways: [], accessWidth: need });
    expect(v.map((x) => x.geometryRef)).toEqual(['c3', 'c4']);
    for (const x of v) {
      expect(x.ruleId).toBe('design.conservation.access');
      expect(x.citation).toEqual(CONSERVATION_ACCESS_CITATION);
      expect(x.required).toBe(need);
      expect(x.delta).toBeCloseTo(x.provided - need, 9);
      expect(x.delta).toBeLessThan(0);
    }
    expect(Math.abs(v[0]!.provided - need / 2)).toBeLessThan(0.5);
  });
});
