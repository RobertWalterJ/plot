import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { boxArea, type Box } from '../../src/principles/apartmentForm.ts';
import { liftsFor, liftSize, townRow } from '../../src/principles/buildingCore.ts';
import index from '../../rulesets/index.json' with { type: 'json' };
import { loadTown } from '../../src/app/rulesets.ts';
import { garbageRoom } from '../../src/principles/waste.ts';
import { bikeRoom, serviceRooms, type ServiceInput } from '../../src/principles/serviceRooms.ts';
import { exitPassage, planGround, type GroundInput } from '../../src/principles/groundFloor.ts';
import { planFloors } from '../../src/principles/apartmentFloor.ts';
import { doorOn } from '../../src/principles/buildingCore.ts';

/** The ground of a real bar of homes, with the stairs and lifts its upper floors have. */
const floor = (more: Partial<GroundInput> = {}, w = 60, d = 18): Omit<GroundInput, 'wanted'> => {
  const f = planFloors({ stacks: [[{ box: { x0: 0, x1: w, y0: 0, y1: d }, from: 1, to: 6 }]], home: 70, efficiency: 0.8 }).floors[0]!, c = f.corridors[0]!;
  return { ground: { x0: 0, x1: w, y0: 0, y1: d }, stairs: f.stairs, rooms: f.rooms, core: null, spine: { y0: c.y0, y1: c.y1 }, shops: [], shopShare: 0.8, shopDoors: [], door: w / 2, rear: w / 2, home: 70, deepest: 10.2, loading: w / 2, ...more };
};
const input = (more: Partial<ServiceInput> = {}): ServiceInput => ({
  town: 'toronto', homes: 110, storeys: 6, shops: false, garbage: { area: 40.6, own: true, source: 'City guide' }, below: true,
  ground: floor(), loadingAt: (p) => 24 - p.y,
  roof: { x0: 0, x1: 60, y0: 3, y1: 18 }, lift: { x: 30, y: 9 }, tower: false, storey: 3, topFloor: 15, ...more,
});
const room = (q: ServiceInput, id: string) => serviceRooms(q).rooms.find((r) => r.id === id);
const over = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** Every piece lies inside the ground floor, clear of the others, and together they cover it. */
const sound = (q: Omit<GroundInput, 'wanted'>, p: ReturnType<typeof planGround>) => {
  const all = [...p.halls, ...p.exits, ...p.sales, ...p.homes, ...p.amenity, ...p.storage, ...p.placed.map((r) => r.box), ...(p.way ? [p.way] : []), ...(p.lobby ? [p.lobby] : []), ...q.stairs, ...q.rooms.map((r) => r.box)].map(({ x0, x1, y0, y1 }) => ({ x0, x1, y0, y1 }));
  all.forEach((a, i) => { for (const b of all.slice(i + 1)) if (over(a, b) > 1e-6) throw new Error(`overlap ${JSON.stringify([a, b])}`); });
  for (const b of all) { expect(b.x0).toBeGreaterThan(q.ground.x0 - 1e-6); expect(b.x1).toBeLessThan(q.ground.x1 + 1e-6); expect(b.y0).toBeGreaterThan(q.ground.y0 - 1e-6); expect(b.y1).toBeLessThan(q.ground.y1 + 1e-6); }
  expect(all.reduce((s, b) => s + boxArea(b), 0) / boxArea(q.ground)).toBeGreaterThan(0.97);
};

describe('lifts', () => {
  it('gives one lift below six storeys, two from six, and one for every 80 homes past that', () => {
    expect([liftsFor(5, 90), liftsFor(6, 60), liftsFor(20, 161), liftsFor(20, 240)]).toEqual([1, 2, 3, 3]);
  });
  it('takes the shaft that fits a stretcher past three storeys, and the larger one for a long way up', () => {
    expect([liftSize(3, 6), liftSize(4, 9), liftSize(20, 57)].map((s) => [s.width.toFixed(3), s.depth.toFixed(3)])).toEqual([['2.791', '1.953'], ['2.791', '2.308'], ['2.893', '2.410']]);
    expect(liftSize(4, 9).row).toMatchObject({ basis: 'example' });
  });
});

describe('service rooms', () => {
  it('sizes the garbage room by the municipality, and by a named suggestion where it gives none', () => {
    const own = index.towns.filter((t) => garbageRoom(loadTown(t.id, 'waste'), 110).own).map((t) => t.id).sort();
    expect(own).toEqual(['richmond-hill', 'toronto']);
    // 25 m2 for 50 homes, 0.26 for each of 60 more, and 1 m2 for every 100 homes for hazardous waste.
    expect(garbageRoom(loadTown('toronto', 'waste'), 110).area).toBeCloseTo(41.7, 6);
    // Table J-4 gives 55 m2 for 91 to 135 homes, 10 of them for bulky waste, which has a room of its own.
    expect(garbageRoom(loadTown('richmond-hill', 'waste'), 110).area).toBe(45);
    expect(garbageRoom(null, 110)).toMatchObject({ own: false });
  });
  it('draws a garbage room at the suggested size only where containers are kept in the building', () => {
    const garbage = garbageRoom(null, 110);
    expect(room(input({ garbage, town: null }), 'garbage')).toMatchObject({ area: null, basis: 'none' });
    expect(room(input({ garbage, town: null, indoors: true }), 'garbage')).toMatchObject({ area: garbage.area, basis: 'suggestion' });
  });
  it('lists a room with no size found as not found, and never draws it', () => {
    for (const id of ['generator', 'firePump', 'electrical']) expect(room(input(), id)).toMatchObject({ area: null, basis: 'none' });
    expect(room(input({ garbage: null, town: 'hamilton' }), 'garbage')).toMatchObject({ area: null, basis: 'none' });
    for (const r of serviceRooms(input()).rooms) if (r.area === null) expect(r.box).toBeUndefined();
  });
  it('uses the rule of the municipality and no other', () => {
    expect(serviceRooms(input()).bikes).toEqual({ long: 99, short: 22 });
    expect(serviceRooms(input({ town: 'clarington' })).bikes).toEqual({ long: 55, short: 4 });
    expect(serviceRooms(input({ town: 'hamilton' })).bikes).toBeNull();
    expect(townRow('penthouse.share', 'hamilton')).toBeNull();
    expect(room(input({ town: null }), 'penthouse')).toMatchObject({ area: null });
  });
  it('names a size from one project as an example, and one the person sets as theirs', () => {
    expect(room(input(), 'moving')).toMatchObject({ area: 9, basis: 'example' });
    expect(room(input({ own: { moving: 14, generator: 30 } }), 'moving')).toMatchObject({ area: 14, basis: 'set' });
    expect(room(input({ own: { generator: 30 } }), 'generator')).toMatchObject({ area: 30, basis: 'set' });
  });
  it('places rooms at their size, inside the ground floor and clear of one another, each with a door on the corridor', () => {
    const shop = { shops: [{ x0: 0, x1: 24, y0: 0, y1: 18 }], shopDoors: [6, 18] };
    for (const q of [input(), input({ below: false }), input({ ground: floor({ door: 2 }) }), input({ shops: true, ground: floor({ ...shop, door: 40 }) })]) {
      const p = serviceRooms(q), boxes = p.rooms.filter((r) => r.floor === 'ground' && r.box);
      expect(boxes.length).toBeGreaterThan(3);
      for (const r of boxes) { expect(boxArea(r.box!)).toBeCloseTo(r.area!, 6); if (r.id !== 'vault') expect(doorOn([r.box!], p.plan.halls), r.id).not.toBeNull(); }
      sound(q.ground, p.plan);
    }
  });
  it('has a fire control room only in a high building', () => {
    expect(room(input(), 'fireControl')).toBeUndefined();
    expect(room(input({ topFloor: 40 }), 'fireControl')).toMatchObject({ area: 16 });
  });
  it('joins the halls round a tower core to the corridor of its base, wherever the core stands', { timeout: 60_000 }, async () => {
    await fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (u, k) => {
      const w = 46, d = 32, x0 = 3 + u * (w - 6 - 16), y0 = 3 + k * (d - 6 - 6), core = { x0, x1: x0 + 16, y0, y1: y0 + 6 }, q: Omit<GroundInput, 'wanted'> = { ground: { x0: 0, x1: w, y0: 0, y1: d }, stairs: [], rooms: [], shopShare: 0.8, core, spine: { y0: 15.1, y1: 16.9 }, shops: [{ x0: 0, x1: 14, y0: 0, y1: d }], shopDoors: [7], door: 30, rear: 30, home: 70, deepest: 10.2, loading: 40 }, p = planGround({ ...q, wanted: [{ id: 'garbage', area: 60 }] });
      const joined = [p.halls[0]!], rest = p.halls.slice(1), touch = (a: Box, b: Box) => a.x0 < b.x1 + 0.01 && b.x0 < a.x1 + 0.01 && a.y0 < b.y1 + 0.01 && b.y0 < a.y1 + 0.01;
      for (let more = true; more; ) { const i = rest.findIndex((b) => joined.some((a) => touch(a, b))); more = i >= 0; if (more) joined.push(...rest.splice(i, 1)); }
      expect(rest).toEqual([]);
      sound({ ...q, rooms: [{ kind: 'lift', box: core }] }, p);
    }), { numRuns: 200 });
  });
  it('gives every shop a rear door on a corridor that leads to their garbage room and out to loading', () => {
    const p = serviceRooms(input({ shops: true, ground: floor({ shops: [{ x0: 0, x1: 30, y0: 0, y1: 18 }], shopDoors: [5, 15, 25], door: 40 }) }));
    expect(p.plan.backs).toHaveLength(3);
    expect(p.plan.way).not.toBeNull();
    expect(doorOn([p.plan.way!], p.plan.halls)).not.toBeNull();
    expect(p.plan.placed.map((r) => r.id)).toContain('shopGarbage');
    expect(p.checks.find((c) => c.item === 'shopBack')).toMatchObject({ level: 'fine' });
    // The shops are only as deep as the corridor leaves them, and it says so.
    expect(p.checks.find((c) => c.item === 'shopDepth')).toMatchObject({ level: 'warn' });
    expect(serviceRooms(input({ shops: true, loadingAt: null, ground: floor({ shops: [{ x0: 0, x1: 30, y0: 0, y1: 18 }], door: 40 }) })).checks.find((c) => c.item === 'shopBack')).toMatchObject({ level: 'warn', text: 'No loading space is drawn.' });
  });
  it('holds together for buildings of any size', { timeout: 60_000 }, async () => {
    await fc.assert(fc.property(fc.double({ min: 20, max: 75, noNaN: true }), fc.double({ min: 11, max: 22, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.boolean(), (w, d, k, at, right) => {
      const b = right ? { x0: w * (1 - k), x1: w } : { x0: 0, x1: w * k }, shops = k > 0.2 ? [{ ...b, y0: 0, y1: d }] : [];
      const q = floor({ shops, shopDoors: shops.map((s) => (s.x0 + s.x1) / 2), door: at * w, loading: at * w }, w, d), wanted = [{ id: 'garbage', area: 30 }, { id: 'vault', area: 48, side: 6 }, { id: 'moving', area: 9 }, ...(shops.length ? [{ id: 'shopGarbage', area: 9 }] : [])], p = planGround({ ...q, wanted });
      sound(q, p);
      expect(p.placed.length + p.left.length).toBe(wanted.length);
      expect(p.backs.length + p.cut).toBe(shops.length);
      for (const x of [...p.homes, ...p.amenity, ...p.placed.filter((r) => r.id !== 'vault').map((r) => r.box), ...(p.lobby ? [p.lobby] : []), ...(p.way ? [p.way] : []), ...p.exits]) expect(doorOn([x], p.halls)).not.toBeNull();
    }), { numRuns: 300 });
  });
  it('gives the rear entrance a passage of its own, apart from the exits and the way out to loading', () => {
    const p = planGround({ ...floor(), wanted: [{ id: 'garbage', area: 30 }] });
    expect(p.rear).not.toBeNull();
    for (const b of [...p.exits, p.way!]) expect(p.rear!.x < b.x0 || p.rear!.x > b.x1).toBe(true);
    expect(p.halls.some((b) => b.x0 < p.rear!.x && b.x1 > p.rear!.x && Math.abs(b.y1 - p.rear!.y) < 1e-6)).toBe(true);
  });
  it('gives shops the floor area asked for along the street, with nothing but waste and loading behind', () => {
    // 9 m of street, the full 18 m deep, 80% of it shop floor: about 16 m of street in front of the corridor.
    const q = floor({ shops: [{ x0: 0, x1: 9, y0: 0, y1: 18 }], shopDoors: [4] }), area = (p: ReturnType<typeof planGround>) => p.sales.reduce((s, b) => s + (b.x1 - b.x0) * (b.y1 - b.y0), 0);
    const p = planGround({ ...q, wanted: [{ id: 'shopGarbage', area: 20 }] });
    expect(p.asked).toBeCloseTo(129.6);
    expect(area(p)).toBeGreaterThanOrEqual(129.5);
    for (const s of p.sales) expect(s.x1).toBeLessThanOrEqual(p.lobby!.x0 + 1e-6);
    // More than the front can hold: up to the lobby and no further.
    const full = planGround({ ...floor({ shops: [{ x0: 0, x1: 26, y0: 0, y1: 18 }], shopDoors: [6, 18] }), wanted: [] });
    expect(area(full)).toBeLessThan(full.asked);
    expect(full.lobby).not.toBeNull();
  });
  it('lets the ground floor out through the passage beside a stair', () => {
    const p = planGround({ ...floor(), wanted: [] });
    expect(p.exits).toHaveLength(2);
    for (const b of p.exits) expect(doorOn([b], p.halls)).not.toBeNull();
  });
  it('gives a stair a passage to the outside beside it, on the side with the most room', () => {
    const g = { x0: 0, x1: 60, y0: 0, y1: 18 }, s = { x0: 9, x1: 12.2, y0: 11.6, y1: 18 };
    expect(exitPassage(s, g, [{ x0: 20, x1: 30, y0: 9.9, y1: 13.5 }])).toEqual({ x0: 9 - 1.5999999999999996, x1: 9, y0: 11.6, y1: 18 });
    expect(exitPassage(s, g, [{ x0: 0, x1: 9, y0: 0, y1: 18 }])!.x0).toBe(12.2);
    expect(exitPassage(s, g, [{ x0: 0, x1: 9, y0: 0, y1: 18 }, { x0: 12.2, x1: 20, y0: 0, y1: 18 }])).toBeNull();
  });
  it('warns where the ground floor cannot hold the rooms', () => {
    const c = serviceRooms(input({ below: false, ground: floor({}, 24) })).checks.find((x) => x.item === 'rooms')!;
    expect(c).toMatchObject({ level: 'warn', basis: 'suggestion' });
    expect(c.text).toMatch(/no space on the corridor is left for \w+/);
  });
  it('sizes a bicycle room between the smallest and largest measured', () => {
    // Four rooms on one project take 0.8 to 2.2 m2 a bicycle.
    expect(bikeRoom(100) / 100).toBeGreaterThan(0.8);
    expect(bikeRoom(100) / 100).toBeLessThan(2.2);
  });
});
