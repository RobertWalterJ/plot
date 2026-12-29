import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { houseLabel, sitingMeasures } from '../../src/principles/siting.ts';
import { depthRange, houseParams, housesOf, repeated, takesHouse, takesPair, placeHouses, type House, type HouseLot } from '../../src/principles/houses.ts';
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
const outside = (h: House, l: HouseLot) => totalArea(difference([h.footprint, h.porch], [l.envelope!]));
/** Every corner of a house is a right angle. */
const square = (h: House) => { const r = h.footprint.outer, n = r.length; return r.every((b, i) => { const a = r[(i + n - 1) % n]!, c = r[(i + 1) % n]!; return Math.abs((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) < 1e-6 * Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) + 1e-6; }); };

describe('houses on lots', () => {
  it('keeps every house square and inside its envelope, its garage door back from the street and its driveway on the lot', () => {
    return fc.assert(fc.property(fc.double({ min: 7, max: 22, noNaN: true }), fc.double({ min: 22, max: 50, noNaN: true }), fc.double({ min: -2, max: 9, noNaN: true }), fc.constantFrom('detached', 'semi-detached', 'townhouse'), fc.constantFrom('open', 'shared', 'street'), fc.integer({ min: 25, max: 60 }), (w, d, spread, kind, left, coverage) => {
      const l = lot('a', 0, w, d, { kind, spread, coverage, left: left as 'open', right: kind === 'townhouse' ? 'shared' : 'open' }), r = placeHouses([l]);
      expect(r.houses.length + r.none.length).toBe(1);
      for (const h of r.houses) {
        expect(outside(h, l)).toBeLessThan(0.05);
        expect(square(h)).toBe(true);
        expect(polygonArea(h.footprint)).toBeLessThanOrEqual((coverage / 100) * polygonArea(l.polygon) + 1e-6);
        // Corners sit on a grid of 1e-6 m, so the distance between two can be a step short.
        expect(h.garageSetback).toBeGreaterThanOrEqual(P['drive.length'] - 2e-6);
        expect(totalArea(difference([h.driveway!], [l.polygon]))).toBeLessThan(1e-3);
        expect(totalArea(difference([h.garage], [h.footprint]))).toBeLessThan(1e-3);
        // The porch stands before the entrance wall, off the house, and never behind the garage door.
        expect(totalArea(intersection([h.porch], [h.footprint]))).toBeLessThan(1e-3);
        const ahead = (ring: readonly Pt[]) => Math.max(...ring.map((q) => q.x * h.door.out.x + q.y * h.door.out.y));
        expect(ahead(h.porch.outer)).toBeGreaterThanOrEqual(ahead(h.garage.outer) - 1e-6);
        // Wall to wall, the depth is one measured for homes of its type and width, or the lot is listed.
        const range = depthRange(kind, kind === 'townhouse' ? Math.min(h.width, 9) : h.width)!;
        if (!r.short.includes('a')) { expect(h.depth).toBeGreaterThanOrEqual(range[0] - 1e-9); expect(h.depth).toBeLessThanOrEqual(range[1] + 1e-9); }
        else expect(h.depth).toBeLessThan(range[0]);
        expect(h.mainFloor).toBeCloseTo(polygonArea(h.footprint) - polygonArea(h.garage), 6);
      }
    }), { numRuns: 300 });
  });

  it('holds the full driveway and front yard where the street line is a hair off square', () => {
    // Both were found by the test above: the house stood up to 1 mm short.
    for (const [w, d, spread, kind, left, coverage] of [[7, 22.898999999999024, -0.000010424672738817975, 'townhouse', 'open', 34], [7, 31.214529911723638, -0.000054762383745603465, 'semi-detached', 'shared', 30]] as const)
      for (const h of placeHouses([lot('a', 0, w, d, { kind, spread, coverage, left, right: kind === 'townhouse' ? 'shared' : 'open' })]).houses) expect(h.garageSetback).toBeGreaterThanOrEqual(P['drive.length'] - 2e-6);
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

  it('makes a house as wide as the by-law yards leave room for, in the sizes builders draw', () => {
    // 30, 36 and 41 ft lots, with 1.2 m yards both sides here: the widest listed plan between them.
    expect([9.14, 10.97, 12.5].map((w) => placeHouses([lot('a', 0, w, 40)]).houses[0]!.width)).toEqual([6.6, 8.4, 10]);
    // A lot that widens behind its front takes the house its front would.
    expect(placeHouses([lot('a', 0, 12, 34, { spread: 8 })]).houses[0]!.width).toBeLessThanOrEqual(12 - 2.4 + 3.5);
  });

  it('draws a short list from the library for each plan, and still houses every lot', () => {
    // Forty lots of every width from 9 to 17 m: a wide library, a few models used.
    const lots = Array.from({ length: 40 }, (_, i) => lot(`l${i}`, i * 60, 9 + ((i * 7) % 33) / 4, 36)), r = placeHouses(lots), p = houseParams();
    expect(r.none).toEqual([]);
    expect(new Set(r.houses.map((h) => h.width)).size).toBeLessThanOrEqual(p['sizes.detached'] + 1);
    expect(new Set(r.houses.map((h) => h.model)).size).toBeLessThanOrEqual(p['plans.main'] + p['plans.other'] * (p['sizes.detached'] - 1) + 2);
    // Every lot is asked whether a house stands on it; a sliver says no.
    expect(takesHouse(lots[0]!)).toBe(true);
    expect(takesHouse(lot('x', 0, 5, 36))).toBe(false);
    expect(takesHouse(lot('x', 0, 12, 18))).toBe(false);
  });

  it('puts the entrance of a corner house in the wall that faces the other street, where it has the width', () => {
    for (const side of ['left', 'right'] as const) {
      const l = lot('a', 0, 16, 36, { [side]: 'street' }), h = placeHouses([l]).houses[0]!;
      expect([h.entrance, h.garageSide]).toEqual(['side', side === 'left' ? 'right' : 'left']);
      expect(h.door.out.x * (side === 'left' ? -1 : 1)).toBeCloseTo(1, 6);
      expect(totalArea(difference([h.porch], [l.envelope!]))).toBeLessThan(1e-3);
      // Label and siting plan: the garage by hand, and no distance under its yard.
      expect(houseLabel(h, 7)).toMatch(side === 'left' ? /^Lot 7 \| .* \| Elev A \| REV \| 2-car R \| / : /^Lot 7 \| .* \| Elev A \| 2-car L \| /);
      const m = sitingMeasures(l, h);
      expect(m.map((x) => x.id)).toEqual(['wall', 'garage', 'left', 'right', 'rear']);
      for (const x of m) if (x.required !== undefined) expect(x.value).toBeGreaterThanOrEqual(x.required - 1e-3);
      const by = Object.fromEntries(m.map((x) => [x.id, x]));
      expect(by.left!.to.x).toBeCloseTo(0, 6);
      expect(by.right!.to.x).toBeCloseTo(16, 6);
      expect(by.garage!.value).toBeCloseTo(h.garageSetback, 6);
    }
    expect(placeHouses([lot('a', 0, 12, 36, { left: 'street' })]).houses[0]!.entrance).toBe('front');
  });

  it('gives each distance the yard of the line it was measured to', () => {
    // The street side is a side line and then a stretch that counts as a second front, with a deeper yard.
    const l = lot('a', 0, 16, 36, { left: 'street' }), side = l.lines.find((x) => x.role === 'exteriorSide')!, cut = pt(side.a.x, 4);
    (l as unknown as { lines: unknown }).lines = l.lines.flatMap((x) => (x !== side ? [x] : [{ ...x, a: side.a.y > side.b.y ? side.a : cut, b: side.a.y > side.b.y ? cut : side.b }, { ...x, role: 'secondFront', setback: 6, a: side.a.y > side.b.y ? cut : side.a, b: side.a.y > side.b.y ? side.b : cut }]));
    expect(sitingMeasures(l, placeHouses([l]).houses[0]!).find((m) => m.id === 'left')!.required).toBe(4.5);
  });

  it('lists a house that repeats too often in a row', () => {
    const row = Array.from({ length: 12 }, (_, i) => ({ lot: `l${i}`, model: 'm', elevation: i < 4 ? 'A' : String.fromCharCode(65 + (i % 3)) }) as unknown as House);
    expect(repeated(row)).toContain('l3');
    expect(repeated(row.slice(0, 3))).toEqual([]);
    expect(repeated([{ ...row[0]!, elevation: 'D' }])).toEqual(['l0']);
  });

  it('stands clear of land cut out of the middle of the envelope', () => {
    const l = lot('a', 0, 16, 40), hole = [pt(7, 15), pt(7, 17), pt(9, 17), pt(9, 15)];
    (l as unknown as { envelope: unknown }).envelope = { outer: l.envelope!.outer, holes: [hole] };
    for (const h of placeHouses([l]).houses) expect(totalArea(intersection([h.footprint, h.porch], [polygon([...hole])]))).toBeLessThan(0.02);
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

  it('places a semi-detached house as one building where the lots differ or fan out', async () => {
    await fc.assert(fc.property(fc.double({ min: 8, max: 14, noNaN: true }), fc.double({ min: 8, max: 14, noNaN: true }), fc.double({ min: 0, max: 8, noNaN: true }), fc.double({ min: 30, max: 40, noNaN: true }), (w1, w2, spread, d) => {
      const fan = lot('b', w1, w2, d, { kind: 'semi-detached', left: 'shared' });
      // The far side fans out; the shared wall stays where it is.
      const out = (q: Pt) => (q.x > w1 + 1 ? pt(q.x + (spread * q.y) / d, q.y) : q);
      const wide = { ...fan, polygon: polygon(fan.polygon.outer.map(out)), envelope: polygon(fan.envelope!.outer.map(out)), lines: fan.lines.map((l) => ({ ...l, a: out(l.a), b: out(l.b) })) } as HouseLot;
      const pair = [lot('a', 0, w1, d, { kind: 'semi-detached', right: 'shared' }), wide], r = placeHouses(pair);
      expect(takesPair(pair[0]!, pair[1]!)).toBe(true);
      expect(r.apart).toEqual([]);
      const [a, b] = r.houses, xs = (h: House) => h.footprint.outer.map((q) => q.x), ys = (h: House) => h.footprint.outer.map((q) => q.y);
      expect(Math.max(...xs(a!))).toBeCloseTo(w1, 1);
      expect(Math.min(...xs(b!))).toBeCloseTo(w1, 1);
      expect(a!.model).toBe(b!.model);
      expect(a!.facing.x * b!.facing.x + a!.facing.y * b!.facing.y).toBeGreaterThan(0.9999);
      expect(Math.min(...ys(a!))).toBeCloseTo(Math.min(...ys(b!)), 2);
      expect(a!.garageSide).not.toBe(b!.garageSide);
    }), { numRuns: 60 });
  });

  it('fills a townhouse lot between two others from wall to wall', () => {
    const h = placeHouses([lot('a', 0, 9.6, 33, { kind: 'townhouse', left: 'shared', right: 'shared' })]).houses[0]!;
    expect(h.width).toBeGreaterThan(9.55);
  });

  it('says so when no plan fits, when only one does, and when shared walls splay', () => {
    expect(placeHouses([lot('a', 0, 12, 20)]).none).toEqual(['a']);
    expect(placeHouses([lot('a', 0, 12, 25.4)]).short).toEqual(['a']);
    expect(placeHouses([lot('a', 0, 9, 23.5, { kind: 'semi-detached', right: 'shared' })])).toMatchObject({ none: [], few: ['a'] });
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
