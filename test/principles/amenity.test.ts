/** Amenity space: rates by municipality, and rooms beside the terrace they open on. Shapes are synthetic. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { difference, intersection, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import { amenityBuilding, amenityChecks, amenityNeed, amenityRow, amenityViolations, edgeOf, roofAmenity, withRoom, type AmenityMade, type AmenityQuery } from '../../src/principles/amenity.ts';
import type { Box, Tier } from '../../src/principles/apartmentForm.ts';
import type { FloorPlan } from '../../src/principles/apartmentFloor.ts';

const town = (id: string) => ({ name: id, rules: loadRuleset(JSON.parse(readFileSync(new URL(`../../rulesets/amenity/${id}.json`, import.meta.url), 'utf8'))) });
const flats = (id: string | null, homes: number, more: Partial<AmenityQuery> = {}) => amenityNeed({ town: id ? town(id) : null, parts: [{ kind: 'apartment', homes }], zone: null, lot: 5000, storeys: 8, ...more });
const area = (a: { area: number } | null) => a && Math.round(a.area * 100) / 100;

describe('the amenity rate of a municipality', () => {
  it('reads each rate from its own by-law', () => {
    const at = (id: string, homes = 100, more = {}) => { const n = flats(id, homes, more); return [area(n.total), area(n.indoor), area(n.outdoor)]; };
    expect(at('toronto')).toEqual([400, 200, 40]);
    expect(at('hamilton')).toEqual([500, 200, 300]);
    expect(at('clarington')).toEqual([null, 200, 400]);
    expect(at('clarington', 20)).toEqual([null, 50, 100]);
    expect(at('richmond-hill')).toEqual([200, null, 200]);
    expect(at('vaughan')).toEqual([524, null, 262]);
    expect(at('mississauga')).toEqual([300, null, null]);
    expect(at('markham')).toEqual([500, 125, 250]);
    expect(at('markham', 10)).toEqual([500, 125, 250]);
    expect(at('kitchener')).toEqual([null, null, null]);
    expect(at('kitchener', 100, { zone: 'SGA-3' })).toEqual([800, null, null]);
  });
  it('asks nothing under the fewest homes, and never fills in a rate that was not found', () => {
    expect(flats('toronto', 19)).toMatchObject({ state: 'none', from: 20, aim: { indoor: 0, outdoor: 0 } });
    expect(flats('toronto', 20).state).toBe('asked');
    for (const n of [flats('oakville', 100), flats(null, 100), flats('kitchener', 100)]) { expect(n).toMatchObject({ state: 'not-found', total: null, indoor: null, outdoor: null }); expect(n.aim.indoor).toBe(0); }
  });
  it('counts homes across the lot as each by-law does', () => {
    const mix = [{ kind: 'apartment' as const, homes: 50 }], rows = [{ kind: 'stacked_townhouse' as const, homes: 40 }];
    expect(area(flats('toronto', 50, { parts: mix, elsewhere: rows }).total)).toBe(360);
    expect(flats('toronto', 0, { parts: rows, elsewhere: mix }).state).toBe('counted');
    // Vaughan adds a rate for each kind of home.
    expect(area(flats('vaughan', 0, { parts: [...mix, ...rows] }).total)).toBe(8 * 8 + 42 * 5 + (8 * 10 + 32 * 8));
    // The fewest homes are counted over the whole lot.
    expect(flats('hamilton', 6).state).toBe('none');
    expect(area(flats('hamilton', 6, { elsewhere: rows }).total)).toBe(30);
  });
  it('gives outdoor space only where indoor space does not count, and leaves a by-law under appeal a warning', () => {
    expect(flats('richmond-hill', 100)).toMatchObject({ indoorCounts: false, aim: { indoor: 0, outdoor: 200 } });
    const n = flats('brampton', 100), none: AmenityMade = { indoor: 0, terrace: 0, ground: 0, place: null, joined: 0, room: 0, roof: 0, doors: 0 };
    expect(n.total!.law).toBe(false);
    expect(amenityChecks(n, none, 'Brampton').find((c) => c.item === 'total')!.level).toBe('warn');
    const t = flats('toronto', 100), checks = amenityChecks(t, none, 'Toronto');
    expect(checks.find((c) => c.item === 'total')!.level).toBe('stop');
    expect(amenityViolations(t, checks, town('toronto').rules, { id: 'b', label: 'Block' }, none).map((v) => [v.ruleId, v.required, v.delta])).toContainEqual(['amenity.total', 400, -400]);
    expect(amenityViolations(n, amenityChecks(n, none, 'Brampton'), town('brampton').rules, { id: 'b', label: 'Block' }, none)).toEqual([]);
  });
  it('uses the rates the person enters, zero included, and still holds the plan to the by-law', () => {
    const n = flats('toronto', 100, { edit: { indoor: 0, outdoor: 5 } });
    expect(n.aim).toEqual({ indoor: 0, outdoor: 500 });
    expect(area(n.indoor)).toBe(200);
    expect(flats('oakville', 100, { edit: { indoor: 2 } })).toMatchObject({ state: 'not-found', aim: { indoor: 200 }, set: { indoor: true, outdoor: false } });
  });
  it('uses the roof edge of the municipality, else a suggestion', () => {
    expect(edgeOf({ town: town('toronto'), zone: null, storeys: 8 })).toMatchObject({ value: 2, basis: 'by-law' });
    expect(edgeOf({ town: town('hamilton'), zone: null, storeys: 8 })).toMatchObject({ value: 3, basis: 'suggestion' });
    expect(edgeOf({ town: town('ottawa'), zone: null, storeys: 8 }).basis).toBe('suggestion');
  });
});

/** A six-storey base 60 by 30 with a tower 30 by 20 above floor 2 and homes along its front. */
const tower: Tier[] = [{ box: { x0: 0, x1: 60, y0: 0, y1: 30 }, from: 1, to: 2 }, { box: { x0: 0, x1: 30, y0: 0, y1: 20 }, from: 3, to: 12 }];
const home = (x0: number, x1: number, y0: number, y1: number): Box => ({ x0, x1, y0, y1 });
const floor = (from: number, to: number, homes: Box[]): FloorPlan => ({ building: 0, from, to, parts: [], corridors: [], stairs: [], homes, cores: [], rooms: [], middle: [], lifts: [pt(15, 10)] });
const FLOORS = [floor(2, 2, [home(0, 30, 0, 14), home(30, 60, 0, 14), home(0, 30, 16, 30), home(30, 60, 16, 30)]), floor(3, 12, [home(0, 10, 0, 9), home(10, 20, 0, 9), home(20, 30, 0, 9), home(0, 10, 11, 20), home(10, 20, 11, 20), home(20, 30, 11, 20)])];
const ring = (b: Box) => polygon([pt(b.x0, b.y0), pt(b.x1, b.y0), pt(b.x1, b.y1), pt(b.x0, b.y1)]);

describe('an amenity room beside a roof terrace', () => {
  const r = roofAmenity({ floors: FLOORS, stacks: [tower], indoor: 150, outdoor: 300, edge: 3 })!;
  it('stands on the first floor above the base, with a door to its terrace', () => {
    expect(r.level).toBe(3);
    expect(r.roomArea).toBeGreaterThanOrEqual(150);
    expect(r.doors.length).toBeGreaterThan(0);
    for (const d of r.doors) expect(pointInPolygon(pt(d.at.x + d.out.x * 0.3, d.at.y + d.out.y * 0.3), r.terrace)).toBe(true);
  });
  it('keeps the terrace on the roof below, off its edge, and clear of the homes that stay', () => {
    const roof = difference([ring(tower[0]!.box)], [ring(tower[1]!.box)]), others = withRoom(FLOORS, r).find((f) => f.from === 3)!.homes.map(ring);
    expect(totalArea(difference([r.terrace], intersection(roof, offset([ring(tower[0]!.box)], -3))))).toBeLessThan(0.05);
    expect(totalArea(intersection([r.terrace], offset(others, amenityRow('buffer').value - 0.05)))).toBeLessThan(0.1);
  });
  it('takes homes from that floor alone', () => {
    const f = withRoom(FLOORS, r);
    expect(f.map((x) => [x.from, x.to])).toEqual([[2, 2], [3, 3], [4, 12]]);
    expect(f[1]!.homes.length).toBe(6 - r.homes);
    expect(f[1]!.homes.reduce((s, h) => s + (h.x1 - h.x0) * (h.y1 - h.y0), 0) + r.roomArea).toBeCloseTo(540);
    expect(f[2]!.homes.length).toBe(6);
  });
  it('is not placed where the roof is too narrow or no indoor space is wanted', () => {
    expect(roofAmenity({ floors: FLOORS, stacks: [tower], indoor: 0, outdoor: 300, edge: 3 })).toBeNull();
    expect(roofAmenity({ floors: FLOORS, stacks: [[tower[0]!, { ...tower[1]!, box: home(0, 56, 0, 27) }]], indoor: 100, outdoor: 300, edge: 3 })).toBeNull();
  });
});

describe('a shared amenity building', () => {
  const block = ring(home(0, 100, 0, 80)), bodies = [ring(home(5, 25, 10, 70)), ring(home(75, 95, 10, 70))], walk = ring(home(25, 75, 6, 8)), yard = difference([block], [...bodies, walk]), doors: Pt[] = [pt(25, 40), pt(75, 40)];
  const b = amenityBuilding({ yard, bodies, walkways: [walk], doors, area: 200, u: pt(1, 0), walk: 1.8 })!;
  it('stands in open ground, clear of the other buildings, near the middle, with a walk to its door', () => {
    expect(polygonArea(b.polygon)).toBeCloseTo(200, 1);
    expect(totalArea(difference([b.polygon], yard))).toBeLessThan(0.05);
    expect(totalArea(intersection([b.polygon], offset(bodies, amenityRow('apart').value - 0.05)))).toBeLessThan(0.05);
    expect(totalArea(intersection(offset([b.polygon, ...b.walk], 0.1), [walk]))).toBeGreaterThan(0);
    expect(totalArea(difference(b.walk, yard))).toBeLessThan(0.05);
    expect(Math.abs(b.garden.at.x - 50)).toBeLessThan(20);
  });
  it('stands no nearer to a street than the buildings do', () => {
    const at = amenityBuilding({ yard, bodies, walkways: [walk], doors: [pt(50, 0)], area: 200, u: pt(1, 0), walk: 1.8, streets: [[pt(0, -10), pt(100, -10)]] })!;
    expect(Math.min(...at.polygon.outer.map((v) => v.y))).toBeGreaterThanOrEqual(10 - 1e-6);
  });
  it('is left out where nothing holds it', () => { expect(amenityBuilding({ yard, bodies, walkways: [walk], doors, area: 4000, u: pt(1, 0), walk: 1.8 })).toBeNull(); });
});
