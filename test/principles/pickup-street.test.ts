import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams, type ApartmentInput, type ApartmentPlan } from '../../src/principles/apartmentBlock.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { garageParams } from '../../src/principles/undergroundParking.ts';
import { wasteRules } from '../../src/principles/waste.ts';

/** A lot on a street along its front and one along its side, turned and leaning. */
const make = (w: number, d: number, o: { arterial?: boolean | null; boulevard?: number; turn?: number; lean?: number } = {}) => {
  const { arterial = false, boulevard = 5.75, turn = 0, lean = 0 } = o, r = (x: number, y: number) => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn));
  return { block: polygon([r(0, 10), r(w, 10), r(w + lean, 10 + d), r(0, 10 + d)]), entries: [r(0, 0)], streets: [{ points: [r(-200, 0), r(w + 200, 0)], width: 20, curb: { boulevard, arterial } }, { points: [r(-9, 0), r(-9, 300)], width: 18, curb: { boulevard: 4.7, arterial } }] };
};
const input = (g: ReturnType<typeof make>, homes: number, more: Partial<ApartmentInput> = {}): ApartmentInput => ({ ...g, homes, shops: 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.8, averageUnitArea: 70, shopShare: 0.8, waste: wasteRules(null), pickup: { toronto: false }, ...more });
const over = (a: readonly Polygon[], b: readonly Polygon[]) => totalArea(intersection(a, b));
const item = (p: ApartmentPlan, k: string) => p.pickupChecks.find((c) => c.item === k)!;

const sound = (g: ReturnType<typeof make>, p: ApartmentPlan) => {
  const parts = [...p.buildings.map((b) => b.polygon), ...p.parking, ...p.walkways, ...p.yard];
  expect(totalArea(difference([g.block], parts))).toBeLessThan(1e-2);
  expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block))).toBeLessThan(1e-2);
  const k = p.pickup;
  if (!k?.street) return false;
  // In the boulevard, not on the lot, and nothing of the lot is in its way.
  expect(over([k.vehicle, k.layby], [g.block])).toBeLessThan(0.05);
  expect(over([k.aisle, ...k.landing, ...k.street.walk], [...p.buildings.map((b) => b.polygon), ...p.parking])).toBeLessThan(0.05);
  expect(over([k.aisle], [k.layby])).toBeLessThan(0.01);
  expect(over([k.ramp], [...p.walkways, ...k.street.walk])).toBeGreaterThan(0.98 * polygonArea(k.ramp));
  expect(over([k.cut], [...p.walkways, ...k.street.walk])).toBeGreaterThan(0.95 * polygonArea(k.cut));
  expect(k.cost).toBe(0);
  expect(k.walk).toBeLessThanOrEqual(30);
  // Driven on the right, with the block on the vehicle's right.
  const c = (q: Polygon) => ({ x: q.outer.reduce((s, v) => s + v.x, 0) / q.outer.length, y: q.outer.reduce((s, v) => s + v.y, 0) / q.outer.length }), m = c(k.aisle);
  expect((k.to.x - k.from.x) * (m.y - k.from.y) - (k.to.y - k.from.y) * (m.x - k.from.x)).toBeLessThan(0);
  return true;
};

describe('pickup and drop-off on the street', () => {
  it('goes near the principal entrance on a street that is not an arterial, and takes no parking', () => {
    const g = make(100, 80), p = apartmentBlock(input(g, 90))!, on = apartmentBlock(input(g, 90, { edit: { pickupAt: 'site' } }))!;
    expect(sound(g, p)).toBe(true);
    expect(item(p, 'entrance').level).toBe('fine');
    expect(item(p, 'approval')).toMatchObject({ level: 'ask', basis: 'suggestion' });
    expect(on.pickup!.street).toBeUndefined();
    expect(p.homes).toBeGreaterThanOrEqual(on.homes);
  });
  it('stays on the site beside an arterial, and says why', () => {
    const p = apartmentBlock(input(make(100, 80, { arterial: true }), 90))!;
    expect(p.pickup!.street).toBeUndefined();
    expect(item(p, 'zone').text).toMatch(/The street in front is an arterial/);
    expect(apartmentBlock(input(make(100, 80, { arterial: true }), 90, { edit: { pickupAt: 'street' } }))!.pickup!.street).toBeUndefined();
  });
  it('leaves a street of unknown class to the person', () => {
    const g = make(100, 80, { arterial: null });
    expect(apartmentBlock(input(g, 90))!.pickup!.street).toBeUndefined();
    expect(apartmentBlock(input(g, 90, { edit: { pickupAt: 'street' } }))!.pickup!.street).toBeDefined();
  });
  it('stays on the site where the boulevard is too shallow', () => {
    const p = apartmentBlock(input(make(100, 80, { boulevard: 1 }), 90))!;
    expect(p.pickup!.street).toBeUndefined();
    expect(item(p, 'zone').text).toMatch(/too shallow/);
  });
  it('keeps clear of the crossing street', () => {
    const g = make(100, 80), k = apartmentBlock(input(g, 90))!.pickup!;
    // The side street is 18 m wide with its middle at x = -9, so its line is at x = 0.
    expect(Math.min(...k.layby.outer.map((v) => v.x))).toBeGreaterThanOrEqual(9 - 1e-6);
  });
  it('has the principal entrance of every building at the front on the street', () => {
    const p = apartmentBlock(input(make(160, 90), 160))!;
    p.buildings.forEach((b) => { const front = Math.min(...b.polygon.outer.map((v) => v.y)); if (front < 25) expect(p.doors.some((d) => !d.shop && Math.abs(d.at.y - front) < 0.01 && d.out.y < 0)).toBe(true); });
  });
  it('stands clear of everything on any lot', async () => {
    let street = 0;
    await fc.assert(fc.property(fc.record({ w: fc.double({ min: 60, max: 190, noNaN: true }), d: fc.double({ min: 50, max: 110, noNaN: true }), lean: fc.double({ min: -6, max: 6, noNaN: true }), turn: fc.double({ min: 0, max: 6.2, noNaN: true }), homes: fc.integer({ min: 50, max: 300 }), under: fc.boolean(), toronto: fc.boolean() }), (a) => {
      const g = make(a.w, a.d, a), p = apartmentBlock(input(g, a.homes, { pickup: { toronto: a.toronto }, below: a.under ? garageParams() : null }));
      if (p && sound(g, p)) street++;
    }), { numRuns: 50 });
    expect(street).toBeGreaterThan(15);
  }, 60_000);
});
