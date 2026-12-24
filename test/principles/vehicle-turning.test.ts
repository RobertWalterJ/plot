import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { difference, intersection, pt, rect, totalArea, type Pt } from '../../src/geometry/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import { blockTurning, cleanTurning, winterOf, type BlockTurningQuery, type TurnBlock } from '../../src/principles/blockTurning.ts';
import { driveTo, drove, fieldOf, startsAt } from '../../src/principles/turningSearch.ts';
import { bodies, shape, wheels } from '../../src/principles/vehiclePath.ts';
import { turnRules, usualVehicle, vehicleOf } from '../../src/principles/vehicles.ts';

const town = (id: string) => turnRules(loadRuleset(JSON.parse(readFileSync(new URL(`../../rulesets/turning/${id}.json`, import.meta.url), 'utf8'))));
const LIM = { reverse: 30, times: 3, turning: true, speed: 5 / 3.6 };
// Synthetic: a drive up from the street along y = 0 to a cross aisle, with a loading space off the aisle.
const yard = (w: number) => ({ road: [rect(20, 0, 20 + w, 40), rect(0, 40, 60, 40 + w), rect(30, 40 + w, 45, 44 + w)], solids: [rect(0, 2, 18, 38), rect(22 + w, 2, 60, 38)], lot: rect(-5, 0, 65, 60), gates: [{ at: pt(20 + w / 2, 0), in: pt(0, 1) }] });
const block = (more: Partial<TurnBlock>): TurnBlock => ({ block: rect(0, 0, 60, 60), room: null, parking: [], stalls: [], accessible: [], loading: [], pads: [], solids: [], trees: [], snow: [], doors: [], fireLines: [], ramps: [], required: null, ...more });
const ask = (b: TurnBlock, more: Partial<BlockTurningQuery> = {}): BlockTurningQuery => ({ block: b, settings: {}, town: null, truck: { length: 10, own: false }, deadEnd: { value: 90, basis: 'code', source: 'test', ruleId: 't', confirm: '' }, ...more });
const room = (pavement: ReturnType<typeof rect>, at: Pt, face: Pt, pad: ReturnType<typeof rect>) => ({ homes: [], shared: 10, pavement: [pavement], gates: [{ at, in: pt(0, 1) }], turns: [], axis: pt(1, 0), width: 6, enclosures: [{ pad, bulky: null, bins: [], approach: rect(face.x - 2, face.y - 8, face.x + 2, face.y), face, heading: pt(0, 1) }] });

describe('driving a vehicle through a yard', () => {
  it('keeps the wheels on the pavement, the body off everything solid, and never reverses over the property line', () => {
    const site = yard(8), v = vehicleOf({ id: 'MSU' })!.vehicle, f = fieldOf(site), a = driveTo(f, v, startsAt(v, site), { kind: 'space', space: site.road[2]! }, LIM, 0.3);
    expect(drove(a)).toBe(true);
    if (!drove(a)) return;
    const out = driveTo(f, v, [a.poses.at(-1)!], { kind: 'out' }, LIM, 0.3);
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

describe('the turning check of a block', () => {
  // A straight 6 m drive with bins at its end: the only way out is backwards.
  const deadEnd = block({ room: room(rect(20, 0, 26, 40), pt(23, 0), pt(23, 40), rect(20, 40, 26, 46)) });

  it('fails a collection truck that can only leave by reversing over the property line, and says the municipality\'s own words on private collection', () => {
    for (const [id, name, words] of [['toronto', 'Toronto', /legal documents/], ['peel', 'Brampton', /Regional Council/], ['vaughan', 'Vaughan', /Not found for Vaughan. Ask the municipality/]] as const) {
      const r = blockTurning(ask(deadEnd, { town: { id, name } }), town(id)).report, w = r.results.find((x) => x.use === 'waste')!;
      expect([w.level, /reversing over the property line, \d/.test(w.check.text)]).toEqual(['stop', true]);
      expect(r.privately!.text).toMatch(words);
      expect(w.path.length).toBeGreaterThan(10);
    }
  }, 120_000);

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

  it('keeps only sensible saved settings', () => {
    expect(cleanTurning({ vehicles: { waste: { id: 'nope' }, fire: { id: 'fireToronto', edit: { length: 900, width: 2.6 } } }, winter: { on: true, from: 0, to: 4 } })).toEqual({ vehicles: { fire: { id: 'fireToronto', edit: { width: 2.6 } } }, winter: { on: true, from: 12, to: 4 } });
    expect(cleanTurning(undefined)).toEqual({});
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
