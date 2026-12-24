import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams, type ApartmentInput, type ApartmentPlan } from '../../src/principles/apartmentBlock.ts';
import { CHECK_RULES, limitRow, planFloors, type FloorPlan } from '../../src/principles/apartmentFloor.ts';
import { doorOn, stairSymbol, towerCore } from '../../src/principles/buildingCore.ts';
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
  it('gives a tower a core with its stairs, lifts and rooms, and tests one the person enters', () => {
    const t: Tier[] = [{ box: { x0: 0, x1: 30, y0: 0, y1: 25 }, from: 1, to: 20, core: { x0: 0, x1: 30, y0: 0, y1: 25 } }], own = plan(t), f = own.floors[0]!;
    expect(own.cores[0]).toMatchObject({ lifts: 3, tower: true });
    expect(f.rooms.filter((r) => r.kind === 'lift')).toHaveLength(3);
    for (const k of ['exits', 'apart']) expect(level(own, k)).toBe('fine');
    for (const r of f.rooms) for (const o of f.rooms) if (r !== o) expect(Math.max(0, Math.min(r.box.x1, o.box.x1) - Math.max(r.box.x0, o.box.x0)) * Math.max(0, Math.min(r.box.y1, o.box.y1) - Math.max(r.box.y0, o.box.y0))).toBeLessThan(1e-6);
    const at = (length: number, width: number) => planFloors({ stacks: [t], home: 70, efficiency: 0.8, core: { length, width } });
    expect([at(14, 8), at(10, 5), at(40, 8)].map((r) => level(r, 'window'))).toEqual(['fine', 'warn', 'stop']);
    // Round a core too small for the floor, the corridor moves out and the middle has no window.
    const big: Tier[] = [{ box: { x0: 0, x1: 36, y0: 0, y1: 32 }, from: 1, to: 20, core: { x0: 0, x1: 36, y0: 0, y1: 32 } }];
    expect(planFloors({ stacks: [big], home: 70, efficiency: 0.8, core: { length: 8, width: 4 } }).checks.find((c) => c.item === 'window')!.text).toMatch(/lockers or amenity/);
    expect(planFloors({ stacks: [t], home: 70, efficiency: 0.8, stairKind: 'separate' }).floors[0]!.rooms.filter((r) => r.kind === 'stair')).toHaveLength(2);
  });
  it('draws homes round a tower core, each with a door on the corridor and a window, beside a wing or alone', { timeout: 60_000 }, async () => {
    await fc.assert(fc.property(fc.double({ min: 24, max: 40, noNaN: true }), fc.double({ min: 21, max: 34, noNaN: true }), fc.boolean(), (w, d, wing) => {
      const tower = { x0: 0, x1: w, y0: 0, y1: d }, m = { x: w / 2, y: d / 2 }, core = { x0: m.x - 1, x1: m.x + 1, y0: m.y - 1, y1: m.y + 1 };
      const r = planFloors({ stacks: [[{ box: tower, from: 1, to: 16, core }, ...(wing ? [{ box: { x0: w, x1: w + 30, y0: 0, y1: 19 }, from: 1, to: 5 }] : [])]], home: 70, efficiency: 0.8 });
      for (const f of r.floors) {
        const parts = [...f.homes.flatMap((h) => [h, ...(h.more ?? [])]), ...f.corridors.slice(), ...f.cores, ...f.middle, ...f.stairs];
        for (const h of f.homes) expect(doorOn([h, ...(h.more ?? [])], f.corridors), JSON.stringify([w, d, wing, h])).not.toBeNull();
        const solid = parts.filter((p) => !f.corridors.includes(p));
        solid.forEach((a, i) => { for (const b of solid.slice(i + 1)) if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1e-6) throw new Error(`overlap ${JSON.stringify([w, d, wing, f.from, a, b])}`); });
        for (const h of f.homes) for (const c of f.corridors) if (Math.min(h.x1, c.x1) - Math.max(h.x0, c.x0) > 1e-6 && Math.min(h.y1, c.y1) - Math.max(h.y0, c.y0) > 1e-6) throw new Error(`corridor ${JSON.stringify([w, d, wing, f.from, h, c])}`);
        if (f.cores.length) expect(f.homes.length).toBeGreaterThanOrEqual(4);
      }
    }), { numRuns: 200 });
  });
  it('uses separate stairs unless the floor is too small for them, with their doors at the far ends of the core', () => {
    const at = (w: number, d: number, t = { x0: w / 2 - 1, x1: w / 2 + 1, y0: d / 2 - 1, y1: d / 2 + 1 }) => planFloors({ stacks: [[{ box: { x0: 0, x1: w, y0: 0, y1: d }, from: 1, to: 20, core: t }]], home: 70, efficiency: 0.8 });
    expect([at(38, 24).cores[0]!.stairs, at(26, 24).cores[0]!.stairs]).toEqual(['separate', 'scissor']);
    for (const [w, d] of [[38, 24], [24, 38]] as const) {
      const f = at(w, d).floors[0]!, stairs = f.rooms.filter((r) => r.kind === 'stair');
      expect(stairs).toHaveLength(2);
      for (const s of stairs) { const c = f.cores[0]!; expect(Math.abs(s.box[s.door!] - c[s.door!])).toBeLessThan(1e-6); }
      expect(new Set(stairs.map((s) => s.door)).size).toBe(2);
    }
  });
  it('keeps the exits of a scissor stair as far apart as the Building Code asks', () => {
    for (const lifts of [1, 2, 3, 4]) expect(towerCore(lifts, 20, 57, 'scissor', 1.8, { length: 6.4, width: 3.2 }).apart).toBeGreaterThanOrEqual(9);
  });
  it('stands lifts and stairs over one another, with each stair at the outside wall', () => {
    const r = plan([{ box: { x0: 0, x1: 60, y0: 0, y1: 18 }, from: 1, to: 4 }, { box: { x0: 4, x1: 56, y0: 3, y1: 18 }, from: 5, to: 7 }]), [low, high] = r.floors, lifts = (f: FloorPlan) => f.rooms.filter((x) => x.kind === 'lift').map((x) => x.box);
    expect(lifts(low!)).toEqual(lifts(high!));
    expect(lifts(low!)).toHaveLength(2);
    for (const f of r.floors) for (const s of f.stairs) expect(s).toMatchObject({ y1: 18, door: 'y0' });
  });
  it('keeps one core all the way up a tower, the same way round on every floor', () => {
    const core = { x0: 14, x1: 22, y0: 11, y1: 19 };
    for (const [w, d] of [[24, 24], [22, 28], [28, 22], [30, 20], [20, 30]] as const) for (const base of [60, 40]) {
      const r = planFloors({ stacks: [[{ box: { x0: 18 - base / 2, x1: 18 + base / 2, y0: 0, y1: 30 }, from: 1, to: 6, core }, { box: { x0: 18 - w / 2, x1: 18 + w / 2, y0: 15 - d / 2, y1: 15 + d / 2 }, from: 7, to: 16, core }]], home: 70, efficiency: 0.8 });
      const sets = r.floors.map((f) => f.rooms.map((x) => x.kind + JSON.stringify(x.box)));
      expect(sets).toHaveLength(2);
      expect(sets[0]!.length).toBeGreaterThan(3);
      expect(sets[0]).toEqual(sets[1]);
      // Stairs and lifts open on a corridor, never on a room.
      for (const f of r.floors) for (const x of f.rooms.filter((o) => o.kind !== 'pipes')) expect(f.corridors.some((c) => { const h = Math.min(c.x1, x.box.x1) - Math.max(c.x0, x.box.x0), k = Math.min(c.y1, x.box.y1) - Math.max(c.y0, x.box.y0); return (h > 0.9 && k > -0.7) || (k > 0.9 && h > -0.7); })).toBe(true);
      expect(r.floors[0]!.rooms.some((x) => x.kind === 'scissor')).toBe(r.cores[0]!.stairs === 'scissor');
    }
  });
  it('draws a conventional stair with one line that turns on the landing, and a scissor stair as two walled flights that climb opposite ways', () => {
    const b = { x0: 0, x1: 3.2, y0: 0, y1: 7.4 }, turn = stairSymbol(b, 'stair', 'y0', 3), cross = stairSymbol(b, 'scissor', 'y0', 3), up = (line: readonly { y: number }[]) => Math.sign(line[1]!.y - line[0]!.y);
    expect(turn.wall).toBe(false);
    expect(turn.travel).toHaveLength(1);
    expect(turn.travel[0]).toHaveLength(4);
    // It starts and ends at the end with the door.
    expect(Math.max(turn.travel[0]![0]!.y, turn.travel[0]![3]!.y)).toBeLessThan(turn.travel[0]![1]!.y);
    expect(turn.treads).toHaveLength(18);
    expect(cross.wall).toBe(true);
    // One door by the floor landing of a conventional stair; one at each end of a scissor stair.
    expect(turn.doors.map((d) => d[0].y)).toEqual([0]);
    expect(cross.doors).toHaveLength(2);
    expect(cross.doors[1]![0].y).toBeGreaterThan(7);
    expect(cross.travel.map(up)).toEqual([1, -1]);
    for (const s of [turn, cross]) for (const p of [...s.treads.flat(), ...s.middle, ...s.travel.flat(), ...s.doors.flat()]) { expect(p.x).toBeGreaterThan(-1e-6); expect(p.x).toBeLessThan(3.2 + 1e-6); expect(p.y).toBeGreaterThan(-1e-6); expect(p.y).toBeLessThan(7.4 + 1e-6); }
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
        const b = f.parts[0]!.box, inside = [...f.corridors, ...f.stairs, ...f.homes, ...f.homes.flatMap((h) => h.more ?? []), ...f.rooms.filter((x) => x.kind !== 'pipes').map((x) => x.box)];
        for (const q of inside) { expect(q.x0).toBeGreaterThan(b.x0 - 1e-6); expect(q.x1).toBeLessThan(b.x1 + 1e-6); expect(q.y0).toBeGreaterThan(b.y0 - 1e-6); expect(q.y1).toBeLessThan(b.y1 + 1e-6); }
        const solid: Box[] = inside.slice(f.corridors.length);
        for (const [i, p] of solid.entries()) for (const q of solid.slice(i + 1)) expect(Math.max(0, Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0)) * Math.max(0, Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0))).toBeLessThan(1e-6);
        expect(f.stairs.length).toBeGreaterThanOrEqual(2);
        // Every home touches the corridor.
        for (const h of f.homes) expect([h, ...(h.more ?? [])].some((x) => f.corridors.some((c) => Math.min(x.x1, c.x1) - Math.max(x.x0, c.x0) > 0.5 && Math.min(x.y1, c.y1) - Math.max(x.y0, c.y0) > -1e-6 || Math.min(x.y1, c.y1) - Math.max(x.y0, c.y0) > 0.5 && Math.min(x.x1, c.x1) - Math.max(x.x0, c.x0) > -1e-6))).toBe(true);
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
    expect(p.floorChecks.filter((c) => c.level === 'stop').map((c) => c.text)).toEqual([]);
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
  const facts = (z: Partial<NonNullable<PickupFacts['zone']>> | null, more: Partial<PickupFacts> = {}): PickupFacts => ({ rules: { toronto: false }, homes: 120, needed: 2, provided: 2, front: 80, zone: z && { size: { length: 7.4, width: 2.44 }, cost: 11, walk: 12, seen: true, street: false, principal: true, through: true, circle: 4, clash: null, ...z }, ...more });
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
