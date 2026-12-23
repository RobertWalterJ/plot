import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { houseParams, housesOf, placeHouses, type House, type HouseLot } from '../../src/principles/houses.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';

const P = houseParams();
type Role = HouseLot['lines'][number]['role'];
/**
 * A lot on a street along the x axis, `w` wide at the front from `x`, with a rear line that may be wider or narrower and
 * shifted. Yards: 6 m front, 7.5 m rear, 1.2 m on an open side, 4.5 m on a street side, none on a shared wall.
 */
function lot(id: string, x: number, w: number, depth: number, o: { kind?: string; left?: 'open' | 'shared' | 'street'; right?: 'open' | 'shared' | 'street'; spread?: number; coverage?: number } = {}): HouseLot {
  const s = o.spread ?? 0, yard = { open: 1.2, shared: 0, street: 4.5 }, L = yard[o.left ?? 'open'], R = yard[o.right ?? 'open'];
  const at = (d: number, side: 0 | 1): Pt => pt(side ? x + w + (s * d) / depth : x - (s * d) / depth, d);
  const ring = [at(0, 0), at(0, 1), at(depth, 1), at(depth, 0)];
  const env = [pt(at(6, 0).x + L, 6), pt(at(6, 1).x - R, 6), pt(at(depth - 7.5, 1).x - R, depth - 7.5), pt(at(depth - 7.5, 0).x + L, depth - 7.5)];
  const role = (k: typeof o.left): Role => (k === 'street' ? 'exteriorSide' : 'interiorSide');
  const line = (i: number, r: Role, open: boolean, setback: number) => ({ a: ring[i]!, b: ring[(i + 1) % 4]!, role: r, auto: r, open, setback });
  return {
    id, kind: o.kind ?? 'detached', polygon: polygon(ring), envelope: polygon(env), frontage: w, corner: o.left === 'street' || o.right === 'street',
    lines: [line(0, 'front', true, 6), line(1, role(o.right), o.right !== 'shared', R), line(2, 'rear', true, 7.5), line(3, role(o.left), o.left !== 'shared', L)],
    ...(o.coverage ? { requirements: { coverage: { value: o.coverage } } } : {}),
  } as unknown as HouseLot;
}
const row = (n: number, w: number, depth = 33) => Array.from({ length: n }, (_, i) => lot(`l${i}`, i * w, w, depth));
const outside = (h: House, l: HouseLot) => totalArea(difference([h.footprint], [l.envelope!]));
/** Every corner of a house is a right angle. */
const square = (h: House) => { const r = h.footprint.outer, n = r.length; return r.every((b, i) => { const a = r[(i + n - 1) % n]!, c = r[(i + 1) % n]!; return Math.abs((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) < 1e-6 * Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) + 1e-6; }); };

describe('houses on lots', () => {
  it('keeps every house square and inside its envelope, its garage door back from the street and its driveway on the lot', () => {
    fc.assert(fc.property(fc.double({ min: 7, max: 22, noNaN: true }), fc.double({ min: 22, max: 50, noNaN: true }), fc.double({ min: -2, max: 9, noNaN: true }), fc.constantFrom('detached', 'semi-detached', 'townhouse'), fc.constantFrom('open', 'shared', 'street'), fc.integer({ min: 25, max: 60 }), (w, d, spread, kind, left, coverage) => {
      const l = lot('a', 0, w, d, { kind, spread, coverage, left: left as 'open', right: kind === 'townhouse' ? 'shared' : 'open' }), r = placeHouses([l]);
      expect(r.houses.length + r.none.length).toBe(1);
      for (const h of r.houses) {
        expect(outside(h, l)).toBeLessThan(0.05);
        expect(square(h)).toBe(true);
        expect(polygonArea(h.footprint)).toBeLessThanOrEqual((coverage / 100) * polygonArea(l.polygon) + 1e-6);
        expect(h.garageSetback).toBeGreaterThanOrEqual(P['drive.length'] - 1e-6);
        expect(totalArea(difference([h.driveway], [l.polygon]))).toBeLessThan(1e-3);
        expect(totalArea(difference([h.garage], [h.footprint]))).toBeLessThan(1e-3);
      }
    }), { numRuns: 300 });
  });

  it('gives a deeper lot a deeper yard, not a deeper house', () => {
    const depth = (d: number) => placeHouses([lot('a', 0, 12, d)]).houses[0]!;
    expect(depth(48).depth).toBe(depth(34).depth);
    expect(depth(48).setback).toBeCloseTo(depth(34).setback, 6);
  });

  it('pairs the driveways of neighbours and gives two cars only on a lot wide enough', () => {
    const { houses } = placeHouses(row(8, 13));
    expect(houses.map((h) => h.garageSide)).toEqual(['right', 'left', 'right', 'left', 'right', 'left', 'right', 'left']);
    expect(houses.every((h) => h.cars === 2)).toBe(true);
    expect(placeHouses(row(4, 9.5)).houses.every((h) => h.cars === 1)).toBe(true);
  });

  it('repeats plans as a builder does: at least three in any ten houses, and no two alike close together', () => {
    const { houses } = placeHouses(row(30, 12));
    for (let i = 0; i + 10 <= houses.length; i++) expect(new Set(houses.slice(i, i + 10).map((h) => h.model)).size).toBeGreaterThanOrEqual(3);
    houses.forEach((a, i) => houses.slice(i + 1).forEach((b) => {
      if (a.model === b.model && a.elevation === b.elevation) expect(Math.hypot(a.door.at.x - b.door.at.x, a.door.at.y - b.door.at.y)).toBeGreaterThan(P['elevation.distance'] - 6);
    }));
  });

  it('keeps a corner garage away from the other street', () => {
    expect(placeHouses([lot('a', 0, 16, 33, { left: 'street' })]).houses[0]!.garageSide).toBe('right');
    expect(placeHouses([lot('a', 0, 16, 33, { right: 'street' })]).houses[0]!.garageSide).toBe('left');
  });

  it('joins a pair at the shared wall, with one plan and the garages together', () => {
    const { houses: [a, b], apart } = placeHouses([lot('a', 0, 9, 33, { kind: 'semi-detached', right: 'shared' }), lot('b', 9, 9, 33, { kind: 'semi-detached', left: 'shared' })]);
    expect([a!.garageSide, b!.garageSide]).toEqual(['right', 'left']);
    expect(a!.name).toBe(b!.name);
    expect(Math.max(...a!.footprint.outer.map((p) => p.x))).toBeCloseTo(9, 2);
    expect(Math.min(...b!.footprint.outer.map((p) => p.x))).toBeCloseTo(9, 2);
    expect(apart).toEqual([]);
  });

  it('says so when no plan fits, when only one does, and when shared walls splay', () => {
    expect(placeHouses([lot('a', 0, 12, 20)]).none).toEqual(['a']);
    expect(placeHouses([lot('a', 0, 9, 25, { kind: 'semi-detached', right: 'shared' })])).toMatchObject({ none: [], few: ['a'] });
    expect(placeHouses([lot('a', 0, 7, 33, { kind: 'townhouse', left: 'shared', right: 'shared', spread: 3 })]).apart).toEqual(['a']);
  });

  it('holds on a whole layout: inside the yards, never over a neighbour, and nearly every lot with a house', () => {
    const lots = (MEASUREMENT_SITES.find((s) => s.key === 'rect')!.make() as unknown as { fab: { lots: HouseLot[] } }).fab.lots, r = housesOf(lots), by = new Map(lots.map((l) => [l.id, l]));
    expect(housesOf(lots)).toBe(r);
    for (const h of r.houses) expect(outside(h, by.get(h.lot)!)).toBeLessThan(0.05);
    r.houses.forEach((a, i) => r.houses.slice(i + 1).forEach((b) => { if (Math.hypot(a.door.at.x - b.door.at.x, a.door.at.y - b.door.at.y) < 40) expect(totalArea(intersection([a.footprint], [b.footprint]))).toBeLessThan(0.05); }));
    expect(r.houses.length).toBeGreaterThan(lots.length * 0.9);
  }, 60000);
});
