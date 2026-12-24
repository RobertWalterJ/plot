import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams, type ApartmentInput, type ApartmentPlan } from '../../src/principles/apartmentBlock.ts';
import { CHECK_RULES, limitRow, planFloors, type FloorPlan } from '../../src/principles/apartmentFloor.ts';
import { onGround, type Box, type Tier } from '../../src/principles/apartmentForm.ts';
import { aisleSize, checkPickup, pickupNeed, type PickupFacts } from '../../src/principles/pickup.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { garageParams } from '../../src/principles/undergroundParking.ts';
import { wasteRules } from '../../src/principles/waste.ts';
import { loadRuleset, type LoadedRuleset } from '../../src/rules/index.ts';
import data from '../../rulesets/plot-design-defaults/apartment-checks.json' with { type: 'json' };

const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0), bar = (length: number, depth: number, to = 5): Tier[] => [{ box: { x0: 0, x1: length, y0: 0, y1: depth }, from: 1, to }];
const plan = (...stacks: Tier[][]) => planFloors({ stacks, home: 70, efficiency: 0.8 });
const level = (r: ReturnType<typeof planFloors>, item: string) => r.checks.find((c) => c.item === item)?.level;
const over = (a: readonly Polygon[], b: readonly Polygon[]) => totalArea(intersection([...a], [...b]));

describe('limits', () => {
  it('says whose each limit is, and asks for old Building Code rows to be confirmed', () => {
    expect(limitRow(CHECK_RULES, 'corridor.deadEnd')).toMatchObject({ value: 6, basis: 'code', confirm: ' Confirm against the 2024 Building Code.' });
    expect(limitRow(CHECK_RULES, 'zone.aisle.width')).toMatchObject({ value: 2.44, basis: 'code', confirm: '' });
    expect(limitRow(CHECK_RULES, 'zone.door')).toMatchObject({ value: 30, basis: 'guideline' });
    expect(limitRow(CHECK_RULES, 'depth.both.fine')).toMatchObject({ value: 19, basis: 'suggestion' });
  });
  it('has no row for a figure no source gives', () => {
    const ids = data.rules.map((r) => r.id).join(' ');
    expect(ids).not.toMatch(/lift|core\.(length|width)/);
  });
});

describe('floor plans', () => {
  it('reads the depth of a floor as fine, a warning or a stop', () => {
    expect([18, 19, 20, 22, 23].map((d) => level(plan(bar(50, d)), 'depth'))).toEqual(['fine', 'fine', 'warn', 'warn', 'stop']);
    expect(plan(bar(50, 23)).checks.find((c) => c.item === 'depth')!.text).toMatch(/courtyard/);
    expect([12, 13].map((d) => level(plan(bar(50, d)), 'depth'))).toEqual(['fine', 'warn']);
    expect(level(plan(bar(50, 13)), 'blank')).toBe('warn');
  });
  it('gives a long floor two exits near its ends, no long dead end, and a warning for many homes on one lift', () => {
    const r = plan(bar(60, 18)), f = r.floors[0]!;
    expect(f).toMatchObject({ from: 2, to: 5 });
    expect(f.stairs).toHaveLength(2);
    for (const k of ['deadEnd', 'walk', 'exits', 'apart']) expect(level(r, k)).toBe('fine');
    expect(level(r, 'homes')).toBe('warn');
    expect(level(plan(bar(38, 18)), 'homes')).toBe('fine');
  });
  it('does not test a tower until its core is entered, and says what the core would have to be', () => {
    const t: Tier[] = [{ box: { x0: 0, x1: 30, y0: 0, y1: 25 }, from: 1, to: 20, core: { x0: 0, x1: 30, y0: 0, y1: 25 } }], blank = plan(t);
    expect(level(blank, 'window')).toBe('ask');
    expect(blank.checks.find((c) => c.item === 'window')!.text).toMatch(/at least 11 by 6 m/);
    expect(level(blank, 'exits')).toBe('ask');
    const at = (length: number, width: number) => level(planFloors({ stacks: [t], home: 70, efficiency: 0.8, core: { length, width } }), 'window');
    expect([at(14, 8), at(10, 5), at(6, 4), at(40, 8)]).toEqual(['fine', 'warn', 'stop', 'stop']);
  });
  it('follows an edited limit', () => {
    const rules: LoadedRuleset = loadRuleset({ ...data, rules: data.rules.map((r) => (r.id === 'design.check.depth.both.fine' ? { ...r, value: 21 } : r)) });
    expect(planFloors({ stacks: [bar(50, 20)], home: 70, efficiency: 0.8, rules }).checks.find((c) => c.item === 'depth')!.level).toBe('fine');
  });
  it('accounts for each floor once, inside its walls, with stairs over one another', () => fc.assert(fc.property(
    fc.record({ l: fc.double({ min: 20, max: 70, noNaN: true }), d: fc.double({ min: 12, max: 22, noNaN: true }), in0: fc.double({ min: 0, max: 8, noNaN: true }), in1: fc.double({ min: 0, max: 8, noNaN: true }), front: fc.double({ min: 0, max: 3, noNaN: true }) }),
    (a) => {
      const upper = { x0: a.in0, x1: a.l - a.in1, y0: a.front, y1: a.d }, tiers: Tier[] = [{ box: { x0: 0, x1: a.l, y0: 0, y1: a.d }, from: 1, to: 4 }];
      if (upper.x1 - upper.x0 >= 16 && upper.y1 - upper.y0 >= 12) tiers.push({ box: upper, from: 5, to: 7 });
      const r = plan(tiers);
      for (const f of r.floors) {
        const b = f.parts[0]!.box, inside = [...f.corridors, ...f.stairs, ...f.homes];
        for (const q of inside) { expect(q.x0).toBeGreaterThan(b.x0 - 1e-6); expect(q.x1).toBeLessThan(b.x1 + 1e-6); expect(q.y0).toBeGreaterThan(b.y0 - 1e-6); expect(q.y1).toBeLessThan(b.y1 + 1e-6); }
        for (const [i, p] of [...f.stairs, ...f.homes].entries()) for (const q of [...f.stairs, ...f.homes].slice(i + 1)) expect(Math.max(0, Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0)) * Math.max(0, Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0))).toBeLessThan(1e-6);
        expect(f.stairs.length).toBeGreaterThanOrEqual(2);
        expect(inside.reduce((s, q) => s + area(q), 0)).toBeLessThan(area(b) + 1e-6);
      }
      // Every stair of an upper floor carries on down through the floors below.
      const [low, high] = r.floors;
      if (high) for (const s of high.stairs) expect(low!.stairs.some((o) => Math.abs(o.x0 - s.x0) < 1e-6 && Math.abs(o.y0 - s.y0) < 1e-6)).toBe(true);
      for (const c of r.checks) if (c.basis === 'code') expect(c.level, `${c.label}: ${c.text}`).not.toBe('stop');
    }), { numRuns: 400 }));
});

const make = (w: number, d: number, wide = 20, lean = 0, turn = 0) => {
  const r = (x: number, y: number): Pt => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)), h = wide / 2;
  return { block: polygon([r(0, h), r(w, h), r(w + lean, h + d), r(0, h + d)]), entries: [r(0, 0)], streets: [{ points: [r(-200, 0), r(w + 200, 0)], width: wide }, { points: [r(-9, 0), r(-9, 300)], width: 18 }] };
};
const input = (g: ReturnType<typeof make>, homes: number, more: Partial<ApartmentInput> = {}): ApartmentInput => ({ ...g, homes, shops: 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.8, averageUnitArea: 70, shopShare: 0.8, waste: wasteRules(null), pickup: { toronto: false }, ...more });
const G = garageParams();

describe('tower base', () => {
  it('keeps homes above a deep ground floor out of its dark middle', () => {
    const p = apartmentBlock(input(make(145, 85, 30), 400, { below: G, building: { storeys: 18 } }))!, parts = p.floors.flatMap((f: FloorPlan) => f.parts);
    expect(parts.some((x) => x.kind === 'core')).toBe(true);
    for (const x of parts) if (x.kind === 'both') expect(x.box.y1 - x.box.y0).toBeLessThanOrEqual(apartmentParams().depth + 1e-6);
    expect(p.floorChecks.some((c) => c.level === 'stop')).toBe(false);
    // The homes drawn fit in the floors that have daylight.
    expect((p.homes * 70) / 0.8).toBeLessThanOrEqual(parts.length ? p.envelope.used : 0);
  });
});

describe('zoning envelope', () => {
  it('counts the floor drawn against what the setbacks, step-backs and height leave room for', () => {
    const p = apartmentBlock(input(make(100, 80), 60, { pickup: null }))!;
    // 20 m of height is 6 storeys: 3 m from the two streets and 7.5 m from the other two sides, and 3 m further in above the wall at the street.
    const low = (100 - 3 - 7.5) * (80 - 3 - 7.5), high = (100 - 6 - 7.5) * (80 - 6 - 7.5);
    expect(p.envelope.room).toBeCloseTo(5 * low + high, -1);
    expect(p.envelope.used).toBeLessThan(p.envelope.room);
  });
});

describe('pickup and drop-off', () => {
  it('counts spaces from 50 homes, and one more where residents have no parking', () => {
    const r = { toronto: false };
    expect([49, 50, 200, 400, 600].map((n) => pickupNeed(r, n))).toEqual([0, 2, 2, 3, 4]);
    expect(pickupNeed(r, 200, true)).toBe(3);
  });
  it('draws the larger aisle in Toronto only', () => {
    expect(aisleSize({ toronto: false })).toEqual({ length: 7.4, width: 2.44 });
    expect(aisleSize({ toronto: true })).toEqual({ length: 7.925, width: 3.4 });
  });
  const facts = (z: Partial<NonNullable<PickupFacts['zone']>> | null, more: Partial<PickupFacts> = {}): PickupFacts => ({ rules: { toronto: false }, homes: 120, needed: 2, provided: 2, front: 80, zone: z && { size: { length: 7.4, width: 2.44 }, cost: 11, walk: 12, seen: true, through: true, circle: 4, clash: null, ...z }, ...more });
  const of = (f: PickupFacts, item: string) => checkPickup(f).find((c) => c.item === item)!;
  it('warns past 30 m from the door and stops past 70 m', () => {
    expect([30, 31, 70, 71].map((walk) => of(facts({ walk }), 'door').level)).toEqual(['fine', 'warn', 'warn', 'stop']);
  });
  it('warns where the turning circle does not fit, and stops where the vehicle cannot leave', () => {
    expect(of(facts({ circle: 10 }), 'turn').level).toBe('fine');
    expect(of(facts({}), 'turn')).toMatchObject({ level: 'warn', basis: 'guideline' });
    expect(of(facts({ through: false }), 'turn').level).toBe('stop');
    expect(of(facts({}), 'turn').text).toMatch(/confirm with the transit service/);
    expect(of(facts({}, { rules: { toronto: true } }), 'turn').text).not.toMatch(/confirm with the transit service/);
  });
  it('fails an aisle under the Building Code, and warns in Toronto under the City guide', () => {
    const t = { rules: { toronto: true } }, city = { length: 7.925, width: 3.4 }, code = { length: 7.4, width: 2.44 }, small = { length: 7.4, width: 2.1 };
    expect(of(facts({ size: city }, t), 'aisle').level).toBe('fine');
    expect(of(facts({ size: code }, t), 'aisle')).toMatchObject({ level: 'warn', basis: 'guideline' });
    expect(of(facts({ size: code }), 'aisle')).toMatchObject({ level: 'fine', basis: 'code' });
    for (const m of [{}, t]) expect(of(facts({ size: small }, m), 'aisle')).toMatchObject({ level: 'stop', basis: 'code' });
  });
  it('falls back to a lay-by where the front is long enough, with its curb cut, and stops where it is not', () => {
    expect(of(facts(null), 'zone')).toMatchObject({ level: 'warn' });
    expect(of(facts(null), 'zone').text).toMatch(/28 m long.*curb cut of at least 2.5 m in the way out/);
    expect(of(facts(null, { front: 27 }), 'zone').level).toBe('stop');
  });
  it('stops where the garage ramp opens beside the stop', () => expect(of(facts({ clash: 'The garage ramp opens beside the stop.' }), 'clash').level).toBe('stop'));

  const sound = (g: { block: Polygon }, p: ApartmentPlan) => {
    const parts = [...p.buildings.map((b) => b.polygon), ...p.parking, ...p.walkways, ...p.yard];
    expect(totalArea(difference([g.block], parts))).toBeLessThan(1e-2);
    expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block))).toBeLessThan(1e-2);
    expect(p.stalls.length).toBeGreaterThanOrEqual(p.surfaceNeeded);
    const k = p.pickup;
    if (!k) return;
    const solid = [...p.buildings.map((b) => b.polygon), ...p.stalls, ...p.accessAisles, ...(p.loading ? [p.loading] : []), ...(p.moreLoading ?? []), ...(p.collection?.enclosures.map((e) => e.pad) ?? []), ...(p.garage ? [p.garage.ramp.open] : [])];
    expect(over([k.layby, k.aisle, ...k.spaces], solid)).toBeLessThan(0.05);
    expect(over([k.layby], [k.aisle])).toBeLessThan(0.01);
    expect(polygonArea(k.vehicle)).toBeCloseTo(9 * 3.4, 1);
    expect(totalArea(difference([k.vehicle, k.layby, k.aisle, ...k.spaces], p.parking))).toBeLessThan(0.05);
    // The way in, the stop and the way out are one shape: 9 m of full width and two tapers.
    expect(polygonArea(k.layby)).toBeCloseTo(3.4 * (9 + (11 + 8) / 2), 1);
    // Driven forward, the side aisle is on the right.
    const c = (q: Polygon) => ({ x: q.outer.reduce((s, v) => s + v.x, 0) / q.outer.length, y: q.outer.reduce((s, v) => s + v.y, 0) / q.outer.length }), m = c(k.aisle);
    expect((k.to.x - k.from.x) * (m.y - k.from.y) - (k.to.y - k.from.y) * (m.x - k.from.x)).toBeLessThan(0);
    expect(over([k.cut], p.walkways)).toBeGreaterThan(0.9 * polygonArea(k.cut));
    // The curb ramp lands on the walk.
    expect(over([k.ramp], p.walkways)).toBeGreaterThan(0.98 * polygonArea(k.ramp));
    expect(1 + k.spaces.length).toBeGreaterThanOrEqual(k.needed);
  };
  it('stands clear of everything else on any lot, with the spaces the homes need still there', () => fc.assert(fc.property(
    fc.record({ w: fc.double({ min: 60, max: 190, noNaN: true }), d: fc.double({ min: 50, max: 110, noNaN: true }), lean: fc.double({ min: -6, max: 6, noNaN: true }), turn: fc.double({ min: 0, max: 6.2, noNaN: true }), homes: fc.integer({ min: 50, max: 300 }), under: fc.boolean(), toronto: fc.boolean() }),
    (a) => { const g = make(a.w, a.d, 26, a.lean, a.turn), p = apartmentBlock(input(g, a.homes, { pickup: { toronto: a.toronto }, below: a.under ? G : null })); if (p) sound(g, p); }), { numRuns: 60 }), 60_000);
  it('does not lap a crossing beside it', () => { const g = make(103.04191923729817, 68.4799855, 26); sound(g, apartmentBlock(input(g, 154, { below: G }))!); });
  it('follows the number of spaces the person sets, and none at all', () => {
    const g = make(100, 80), own = (pickup: number) => apartmentBlock(input(g, 80, { edit: { pickup } }))!;
    expect(own(5).pickup!.spaces).toHaveLength(4);
    expect(own(0).pickup).toBeNull();
    expect(own(0).pickupChecks[0]!.item).toBe('zone');
  });
  it('leaves the number of parking spaces the person sets', () => {
    const g = make(100, 80);
    for (const spaces of [10, 20, 35, 50]) { const p = apartmentBlock(input(g, 60, { edit: { spaces } }))!; expect(p.pickup).not.toBeNull(); expect(p.stalls).toHaveLength(spaces); }
  });
  it('is drawn on the ground of the block', () => {
    const g = make(100, 80), p = apartmentBlock(input(g, 80))!;
    expect(p.pickup).not.toBeNull();
    expect(over([onGround(p.frame, p.floors[0]!.parts[0]!.box)], [g.block])).toBeGreaterThan(100);
  });
});
