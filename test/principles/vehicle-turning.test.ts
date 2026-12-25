import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { difference, intersection, pt, rect, totalArea, type Pt } from '../../src/geometry/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import { apartmentBlock, apartmentParams } from '../../src/principles/apartmentBlock.ts';
import { landscapeParams, plantingRoom } from '../../src/principles/blockLandscape.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { garbageRoom, wasteRules } from '../../src/principles/waste.ts';
import { blockTurning, cleanTurning, winterOf, type BlockTurningQuery, type TurnBlock } from '../../src/principles/blockTurning.ts';
import { driveTo, drove, fieldOf, startsAt, type Drive } from '../../src/principles/turningSearch.ts';
import { steadiness } from '../../src/principles/turningSmooth.ts';
import { bodies, move, planView, poseAt, shape, wheels, wheelTracks } from '../../src/principles/vehiclePath.ts';
import { VEHICLE_IDS, VEHICLE_KINDS, turnRules, usualVehicle, vehicleOf } from '../../src/principles/vehicles.ts';

const town = (id: string) => turnRules(loadRuleset(JSON.parse(readFileSync(new URL(`../../rulesets/turning/${id}.json`, import.meta.url), 'utf8'))));
const LIM = { reverse: 30, times: 3, turning: true, speed: 5 / 3.6 };
// Synthetic: a drive up from the street along y = 0 to a cross aisle, with a loading space off the aisle.
const yard = (w: number) => ({ road: [rect(20, 0, 20 + w, 40), rect(0, 40, 60, 40 + w), rect(30, 40 + w, 45, 44 + w)], solids: [rect(0, 2, 18, 38), rect(22 + w, 2, 60, 38)], lot: rect(-5, 0, 65, 60), gates: [{ at: pt(20 + w / 2, 0), in: pt(0, 1) }] });
const block = (more: Partial<TurnBlock>): TurnBlock => ({ block: rect(0, 0, 60, 60), room: null, parking: [], stalls: [], accessible: [], loading: [], pads: [], solids: [], trees: [], snow: [], doors: [], fireLines: [], ramps: [], required: null, ...more });
const ask = (b: TurnBlock, more: Partial<BlockTurningQuery> = {}): BlockTurningQuery => ({ block: b, settings: {}, town: null, truck: { length: 10, own: false }, deadEnd: { value: 90, basis: 'code', source: 'test', ruleId: 't', confirm: '' }, ...more });
const room = (pavement: ReturnType<typeof rect>, at: Pt, face: Pt, pad: ReturnType<typeof rect>) => ({ homes: [], shared: 10, pavement: [pavement], gates: [{ at, in: pt(0, 1) }], turns: [], axis: pt(1, 0), width: 6, enclosures: [{ pad, bulky: null, stage: null, bins: [], approach: rect(face.x - 2, face.y - 8, face.x + 2, face.y), face, heading: pt(0, 1) }] });

describe('driving a vehicle through a yard', () => {
  it('keeps the wheels on the pavement, the body off everything solid, and never reverses over the property line', () => {
    const site = yard(8), v = vehicleOf({ id: 'MSU' })!.vehicle, f = fieldOf(site), square = driveTo(f, v, startsAt(v, site), { kind: 'space', space: site.road[2]! }, LIM, 0.3);
    expect(drove(square)).toBe(true);
    if (!drove(square)) return;
    // As the check does: where the truck cannot leave that stop, others in the space are tried.
    let a: Drive = square, out = driveTo(f, v, [a.poses.at(-1)!], { kind: 'out' }, LIM, 0.3);
    if (!drove(out)) for (const o of square.others!()) { const r = driveTo(f, v, [o.poses.at(-1)!], { kind: 'out' }, LIM, 0.3); if (drove(r)) { a = o; out = r; break; } }
    expect(drove(out)).toBe(true);
    if (!drove(out)) return;
    const street = rect(0, -40, 60, 0);
    for (const p of [...a.poses, ...out.poses]) {
      expect(totalArea(intersection(bodies(v, p).map(shape), site.solids))).toBeLessThan(1e-6);
      expect(totalArea(difference(wheels(v, p).map(shape), [...site.road, street]))).toBeLessThan(1e-6);
    }
    for (const r of [a, out]) for (const [i, p] of r.poses.entries()) {
      const q = r.poses[i - 1];
      if (q && (p.x - q.x) * Math.cos(q.h) + (p.y - q.y) * Math.sin(q.h) < 0) expect(totalArea(difference(bodies(v, p).map(shape), [site.lot]))).toBeLessThan(1e-6);
    }
    expect(Math.max(...a.reverses, ...out.reverses, 0)).toBeLessThanOrEqual(LIM.reverse);
  }, 60_000);

  it('finds no way for a truck through a drive narrower than it', () => {
    const site = { ...yard(8), road: [rect(20, 0, 22, 40)] }, v = vehicleOf({ id: 'MSU' })!.vehicle;
    expect(drove(driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: pt(21, 35), within: 3 }, LIM, 0))).toBe(false);
  }, 60_000);
});

describe('steady driving', () => {
  const v = vehicleOf({ id: 'MSU' })!.vehicle, turned = (p: { h: number }[]) => p.reduce((s, a, i) => (i ? s + Math.abs(a.h - p[i - 1]!.h) : 0), 0) * (180 / Math.PI);
  it('drives a straight aisle dead straight', () => {
    const site = { road: [rect(0, 0, 8, 80)], solids: [], lot: rect(-5, 0, 20, 85), gates: [{ at: pt(4, 0), in: pt(0, 1) }] }, r = driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: pt(4, 75), within: 3 }, LIM, 0.3);
    expect(drove(r)).toBe(true);
    if (!drove(r)) return;
    expect(Math.max(...r.poses.map((p) => Math.abs(p.x - r.poses[0]!.x)))).toBeLessThan(0.01);
    expect(steadiness(r.poses)).toMatchObject({ sways: 0 });
    expect(steadiness(r.poses).steering).toBeLessThan(0.5);
  }, 60_000);

  it('takes one corner with one swing: little steering, no reverse, and hardly more turning than the corner asks', () => {
    const site = { ...yard(8), road: yard(8).road.slice(0, 2) }, f = fieldOf(site), r = driveTo(f, v, startsAt(v, site), { kind: 'near', at: pt(55, 44), within: 3 }, LIM, 0.3);
    expect(drove(r)).toBe(true);
    if (!drove(r)) return;
    const s = steadiness(r.poses);
    expect(r.reverses).toEqual([]);
    // A swing out and back is asked of a truck in 8 m; more than two would be wandering.
    expect(s.sways).toBeLessThanOrEqual(2);
    expect(s.steering).toBeLessThan(100);
    expect(turned(r.poses)).toBeLessThan(125);
  }, 60_000);

  it('turns left as well as it turns right', () => {
    const go = (m: 1 | -1) => {
      const at = (x: number, y: number) => pt(50 + m * (x - 50), y), box = (a: number, b: number, c: number, d: number) => shape(m > 0 ? [at(a, b), at(c, b), at(c, d), at(a, d)] : [at(c, b), at(a, b), at(a, d), at(c, d)]);
      const site = { road: [box(46, 0, 54, 40), box(46, 40, 90, 48)], solids: [], lot: rect(0, 0, 100, 60), gates: [{ at: pt(50, 0), in: pt(0, 1) }] }, r = driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: at(85, 44), within: 2 }, { ...LIM, times: 0 }, 0.3);
      return drove(r) ? steadiness(r.poses) : null;
    }, right = go(1), left = go(-1);
    expect([right, left].every((x) => x && x.sways <= 2)).toBe(true);
    expect(Math.abs(right!.length - left!.length)).toBeLessThan(1);
  }, 60_000);

  it('finds its own way round the published corners: the least radius it manages is within 1 m of the printed one', () => {
    // City of Toronto, Curb Radii guideline, Table 6.5.4.A: MSU, 4.0 m lane, 5 km/h, by the width turned into (m).
    for (const [into, printed] of [[6.3, 5], [7, 4], [7.8, 3]] as const) {
      const curb = (radius: number) => {
        const c = pt(24 + radius, 40 - radius), arc = Array.from({ length: 25 }, (_, i) => { const a = Math.PI - (i / 24) * (Math.PI / 2); return pt(c.x + radius * Math.cos(a), c.y + radius * Math.sin(a)); });
        return { road: [shape([pt(20, 0), pt(24, 0), ...arc, pt(70, 40), pt(70, 40 + into), pt(20, 40 + into)])], solids: [], lot: rect(0, 0, 80, 60), gates: [{ at: pt(22, 0), in: pt(0, 1) }] };
      };
      const goes = (radius: number) => { const site = curb(radius); return drove(driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: pt(65, 40 + into / 2), within: 2 }, { ...LIM, times: 0 }, 0.3)); };
      const least = Array.from({ length: 12 }, (_, i) => i + 1).find(goes);
      // On the safe side: never a tighter corner than the table prints.
      expect(least! - printed, `into ${into} m`).toBeGreaterThanOrEqual(0);
      expect(least! - printed, `into ${into} m`).toBeLessThanOrEqual(1);
    }
  }, 60_000);
});

describe('the turning check of a block', () => {
  // A straight 6 m drive with bins at its end: the only way out is backwards.
  const deadEnd = block({ room: room(rect(20, 0, 26, 40), pt(23, 0), pt(23, 40), rect(20, 40, 26, 46)) });

  it('fails a collection truck that can only leave by reversing over the property line, and says the municipality\'s own words on private collection', () => {
    for (const [id, name, words] of [['toronto', 'Toronto', /legal documents/], ['peel', 'Brampton', /Regional Council/], ['vaughan', 'Vaughan', /Not found for Vaughan. Ask the municipality/]] as const) {
      const r = blockTurning(ask(deadEnd, { town: { id, name } }), town(id)).report, w = r.results.find((x) => x.use === 'waste')!;
      expect([w.level, /reversing over the property line, \d/.test(w.check.text)]).toEqual(['stop', true]);
      expect(r.privately!.text).toMatch(words);
      expect(w.path.length).toBeGreaterThan(10);
      expect([w.stands.map((x) => x.name), w.tracks.front.length, w.tracks.rear.length]).toEqual([['Start', 'Stop', 'End'], 2, 2]);
      expect(w.vehicle).toMatch(/truck/);
    }
  }, 120_000);

  it('settles a close call on the shapes as drawn, not on the grid', () => {
    const v = vehicleOf({ id: 'MSU' })!.vehicle, goes = (w: number, solids: ReturnType<typeof rect>[], gap = 0) => {
      const site = { road: [rect(0, 0, w, 60)], solids: [rect(-5, 2, 0, 60), rect(w, 2, 12, 60), ...solids], lot: rect(-5, 0, 12, 65), gates: [{ at: pt(w / 2, 0), in: pt(0, 1) }] };
      const r = driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: pt(w / 2, 55), within: 3 }, LIM, gap);
      if (drove(r)) expect(totalArea(intersection(r.poses.flatMap((p) => bodies(v, p).map(shape)), site.solids))).toBeLessThan(1e-3);
      return drove(r);
    };
    // The truck is 2.6 m wide: between walls it passes at 2.7 m and not at 2.55 m, nor at 3.1 m with 0.3 m asked for on each side.
    expect([goes(2.7, []), goes(2.55, []), goes(3.1, [], 0.3), goes(3.3, [], 0.3)]).toEqual([true, false, false, true]);
    // A post 0.15 m wide in the middle, which no line round the truck meets, stops it.
    expect(goes(3.3, [rect(1.575, 30, 1.725, 30.15)])).toBe(false);
  }, 60_000);

  it('never reads a missing value as zero', () => {
    expect(vehicleOf({ id: 'MSU' })!.height).toBeNull();
    expect(turnRules(null).town('most')).toBeNull();
    expect(town('vaughan').town('private')).toBeNull();
  });

  it('marks a vehicle that stands in for the municipality\'s own, and one the person changed', () => {
    const q = { town: { id: 'hamilton', name: 'Hamilton' }, truck: { length: 12, own: true }, bins: true, space: null };
    expect(usualVehicle('waste', q)).toMatchObject({ id: 'wasteRear', custom: false, standIn: expect.stringContaining('Hamilton') });
    expect(usualVehicle('waste', { ...q, town: { id: 'toronto', name: 'Toronto' } }).standIn).toBeUndefined();
    const own = vehicleOf({ id: 'MSU', edit: { wheelbase: 7 } })!;
    expect([own.custom, own.name.endsWith('custom'), own.vehicle.wheelbase]).toEqual([true, true, 7]);
  });

  it('lists all 41 vehicles once, and asks for each size that was not found', () => {
    expect(VEHICLE_IDS.length).toBe(41);
    expect(VEHICLE_KINDS.flatMap((k) => k.ids).sort()).toEqual([...VEHICLE_IDS].sort());
    const all = VEHICLE_IDS.map((id) => vehicleOf({ id })!), wanting = all.filter((v) => v.missing.length);
    for (const v of all) for (const k of ['length', 'width', 'front', 'wheelbase', 'steer'] as const) expect(v.missing.includes(k) ? Number.isNaN(v.vehicle[k]) : v.vehicle[k] > 0, `${v.id} ${k}`).toBe(true);
    // Five fire trucks in service, seven regional collection trucks, two from British Columbia and five from the United States.
    expect(wanting.length).toBe(19);
    expect(vehicleOf({ id: 'wasteHaltonRear' })!.missing).toEqual(['front', 'wheelbase', 'steer']);
    expect(all.filter((v) => v.id.startsWith('us')).every((v) => v.name.startsWith('US '))).toBe(true);
  });

  it('does not drive a truck with no steering angle until the person enters one, and says whom to ask', () => {
    const at = (edit?: { steer: number }) => blockTurning(ask(block({ room: room(rect(20, 0, 26, 40), pt(23, 0), pt(23, 40), rect(20, 40, 26, 46)), fireLines: [[pt(23, 0), pt(23, 39)]] }), { settings: { vehicles: { fire: { id: 'fireMarkhamAerial', ...(edit ? { edit } : {}) } } } }), town('markham')).report.results.find((x) => x.use === 'fire')!;
    const r = at();
    expect([r.level, r.path.length]).toEqual(['ask', 0]);
    expect(r.check.text).toMatch(/steering angle of this vehicle was not found. Ask the fire department/);
    expect(at({ steer: 37 }).path.length).toBeGreaterThan(10);
  }, 60_000);

  it('stands the Toronto fire truck in for one with no steering angle, and names the truck to ask about', () => {
    const q = { truck: { length: 10, own: false }, bins: true, space: null };
    expect(usualVehicle('fire', { ...q, town: { id: 'markham', name: 'Markham' } })).toMatchObject({ id: 'fireToronto', own: 'fireMarkhamAerial', missing: [], standIn: expect.stringContaining('Markham') });
    // One project's truck is an example to pick, never the usual one.
    expect(usualVehicle('fire', { ...q, town: { id: 'ottawa', name: 'Ottawa' } })).toMatchObject({ id: 'fireToronto', standIn: expect.stringContaining('Ottawa') });
  });

  it('turns the Ottawa collection truck round in a turning circle, and never in one tighter than its printed outer wheel', () => {
    // The drawing prints 11.751 m to the outer wheel. A lane 8 m wide runs up to a round turning area.
    const t = vehicleOf({ id: 'wasteOttawa' })!.vehicle, goes = (radius: number) => {
      const c = pt(30, 40 + radius), site = { road: [rect(26, 0, 34, 45), shape(Array.from({ length: 72 }, (_, i) => pt(c.x + radius * Math.cos((i * Math.PI) / 36), c.y + radius * Math.sin((i * Math.PI) / 36))))], solids: [], lot: rect(0, 0, 60, 90), gates: [{ at: pt(30, 0), in: pt(0, 1) }] }, f = fieldOf(site), lim = { ...LIM, times: 0 };
      // By way of a place low on either side of the circle, in its shares of the radius.
      return [[-0.56, -0.33], [0.56, -0.33], [-0.43, -0.25]].some(([x, y]) => {
        const up = driveTo(f, t, startsAt(t, site), { kind: 'near', at: pt(c.x + x! * radius, c.y + y! * radius), within: 2 }, lim, 0);
        return drove(up) && drove(driveTo(f, t, [up.poses.at(-1)!], { kind: 'out' }, lim, 0));
      });
    };
    // It has to swing out of the lane first, so it takes a circle wider than its own.
    expect([10, 11, 11.7, 16, 18].map(goes)).toEqual([false, false, false, true, true]);
  }, 120_000);

  it('keeps only sensible saved settings', () => {
    expect(cleanTurning({ vehicles: { waste: { id: 'nope' }, fire: { id: 'fireToronto', edit: { length: 900, width: 2.6 } } }, winter: { on: true, from: 0, to: 4 } })).toEqual({ vehicles: { fire: { id: 'fireToronto', edit: { width: 2.6 } } }, winter: { on: true, from: 12, to: 4 } });
    expect(cleanTurning(undefined)).toEqual({});
  });
});

describe('the vehicle drawn from above', () => {
  it('is drawn at its own size, with its tires inside its outline and the rear track inside the front on a turn', () => {
    for (const id of ['P', 'wasteFront', 'WB20']) {
      const v = vehicleOf({ id })!.vehicle, straight = planView(v, poseAt(pt(0, 0), 0)), xs = straight.outline.flat().map((p) => p.x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(v.length, 1);
      expect(totalArea(difference(straight.tires.map(shape), straight.outline.map(shape)))).toBeLessThan(1e-6);
    }
    const v = vehicleOf({ id: 'MSU' })!.vehicle;
    let p = poseAt(pt(0, 0), 0, 0.5);
    const poses = [p]; for (let i = 0; i < 60; i++) poses.push((p = move(v, p, 0.1, 0.5, null)));
    const c = pt(0, v.wheelbase / Math.tan(0.5)), t = wheelTracks(v, poses), r = (q: Pt) => Math.hypot(q.x - c.x, q.y - c.y);
    expect(r(t.rear[0]!.at(-1)!)).toBeLessThan(r(t.front[0]!.at(-1)!) - 1);
  });
});

describe('winter snow', () => {
  const stalls = Array.from({ length: 20 }, (_, i) => rect(i * 2.6, 0, (i + 1) * 2.6, 5.6)), accessible = [stalls[19]!], b = block({ parking: [rect(0, 0, 52, 60)], stalls, accessible, doors: [pt(0, 0)], required: 17 });
  it('takes only spaces past the number asked for, never an accessible one, and says what has no place', () => {
    const w = winterOf(b, town('clarington')), dry = winterOf({ ...b, snow: [rect(0, 70, 30, 80)] }, town('clarington'));
    expect([w.summer, w.winter, w.short > 0]).toEqual([20, 17, true]);
    expect(w.taken.some((t) => t === accessible[0])).toBe(false);
    expect([dry.winter, dry.short]).toEqual([20, 0]);
  });
  it('offers no space where the number asked for is not known', () => { expect(winterOf({ ...b, required: null }, town('toronto')).taken).toEqual([]); });
});

describe('collection at an apartment building', () => {
  it('lets the front-end truck pull in going forward and leave with short reverses, on a layout Plot draws', () => {
    const book = loadRuleset(JSON.parse(readFileSync(new URL('../../rulesets/waste-collection/toronto.json', import.meta.url), 'utf8'))), waste = wasteRules(book);
    const lot = rect(0, 10, 100, 75), p = apartmentBlock({ block: lot, streets: [{ points: [pt(-100, 0), pt(200, 0)], width: 20 }], entries: [], homes: 78, shops: 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.85, averageUnitArea: 75, shopShare: 0.6, waste, room: plantingRoom(landscapeParams(), {}, { every: 0 }), serviceTown: { id: 'toronto', garbage: (n) => garbageRoom(book, n) } })!;
    expect(p.collection!.enclosures[0]!.inside).toBe(true);
    const r = blockTurning(ask(block({ block: lot, room: p.collection!, parking: p.parking, stalls: p.stalls, loading: [p.loading!], solids: p.buildings.map((b) => b.polygon) }), { town: { id: 'toronto', name: 'Toronto' }, truck: { length: waste.value['truck.length'], own: true } }), town('toronto')).report.results;
    for (const id of ['waste-1', 'loading-1']) expect(['fine', 'warn'], id).toContain(r.find((x) => x.id === id)!.level);
  }, 120_000);
});
