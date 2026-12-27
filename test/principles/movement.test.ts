/** Who may pass along a street, kept apart from the street itself (SPEC 6.15). Every plan here is invented. */
import { describe, expect, it } from 'vitest';
import { pt } from '../../src/geometry/index.ts';
import { buildGraph } from '../../src/principles/network.ts';
import { cleanClosures, clearStretch, linesFor, MODES, movement, shorter, type Closure, type Mode, type MoveLine } from '../../src/principles/movement.ts';

/** A main street round two sides, 200 m each, and a local street that cuts the corner by way of (100, 100). */
const main: MoveLine = { id: 'm', kind: 'street', main: true, points: [pt(0, 0), pt(200, 0), pt(200, 200)] };
const local = (closures?: Closure[]): MoveLine => ({ id: 'l', kind: 'street', points: [pt(0, 0), pt(100, 100), pt(200, 200)], ...(closures ? { closures } : {}) });
const HOMES = [{ id: 'h1', at: pt(50, 60), units: 1 }, { id: 'h2', at: pt(150, 160), units: 2 }];
const WAYS = [{ id: 'a', at: pt(0, 0) }, { id: 'b', at: pt(200, 200) }];
const run = (streets: MoveLine[], more: object = {}) => movement({ streets, paths: [], homes: HOMES, vehicles: WAYS, people: WAYS, ...more });
const mid = (...open: Mode[]): Closure => ({ id: 'c', at: 0.5, open });
const of = (r: ReturnType<typeof run>, m: Mode) => r.modes.find((x) => x.mode === m)!;

describe('movement on a street', () => {
  it('finds the route by local streets that beats the main streets, and none once it is closed to cars', () => {
    const r = run([main, local([mid('walk', 'cycle')])]);
    expect(r.pairsBefore[0]!.all).toBeCloseTo(200 * Math.SQRT2, 6);
    expect(r.pairsBefore[0]!.main).toBeCloseTo(400, 6);
    expect(shorter(r.pairsBefore[0]!)).toBe(true);
    expect(r.pairs[0]!.all).toBeCloseTo(400, 6);
    expect(shorter(r.pairs[0]!)).toBe(false);
  });
  it('compares nothing where the main streets do not join the two ways in', () => {
    const r = run([local()]);
    expect(r.pairs[0]).toMatchObject({ main: null });
    expect(shorter(r.pairs[0]!)).toBe(false);
  });
  it('changes only the movement it is closed to', () => {
    const base = run([main, local([mid(...MODES)])]);
    for (const shut of MODES) {
      const r = run([main, local([mid(...MODES.filter((m) => m !== shut))])]);
      for (const m of MODES) if (m !== shut) expect(of(r, m)).toEqual(of(base, m));
      if (shut !== 'car') expect(r.pairs).toEqual(base.pairs);
    }
  });
  it('counts homes left with no way out, from the same homes before and after', () => {
    // Only one end of the local street reaches a way in.
    const one = [{ id: 'a', at: pt(0, 0) }], r = run([local([mid('walk', 'cycle')])], { vehicles: one, people: one });
    expect(of(r, 'car')).toMatchObject({ cut: 2, cutBefore: 0, cutIds: ['h2'] });
    expect(of(r, 'emergency').cut).toBe(2);
    expect(of(r, 'walk')).toMatchObject({ cut: 0 });
    // The mean is over the home that has a route both times, so losing a far home does not make trips look shorter.
    expect(of(r, 'car').after).toBeCloseTo(of(r, 'car').before!, 6);
    expect(of(run([local()], { vehicles: [], people: [] }), 'car')).toMatchObject({ cut: 3, before: null });
  });
  it('lets people on foot use paths that cars cannot', () => {
    const one = [{ id: 'a', at: pt(0, 0) }], paths = [{ id: 'p', kind: 'walkway' as const, points: [pt(20, 20), pt(160, 160)] }];
    const r = run([local([mid('cycle')])], { vehicles: one, people: one, paths });
    expect(of(r, 'walk').cut).toBe(0);
    expect(of(r, 'car').cut).toBe(2);
  });
  it('gives the street left on each side back to a junction, and says when a closure stands on one', () => {
    const cross: MoveLine = { id: 'x', kind: 'street', points: [pt(50, 50), pt(0, 100)] };
    const [c] = run([main, local([mid('walk')]), cross]).closures;
    expect(c!.shut).toEqual(['car', 'emergency', 'service', 'cycle']);
    expect(c!.back[0]).toBeCloseTo(50 * Math.SQRT2, 0);
    expect(c!.back[1]).toBeCloseTo(100 * Math.SQRT2, 0);
    expect(c!.junction).toBe(false);
    expect(run([main, local([{ id: 'c', at: 0.25, open: [] }]), cross]).closures[0]!.junction).toBe(true);
  });
  it('breaks a line without moving it, and leaves other lines as they were', () => {
    const lines = [main, local([mid('walk'), { id: 'd', at: 0.75, open: ['walk'] }])], cars = linesFor(lines, 'car');
    expect(linesFor(lines, 'walk')).toEqual(lines);
    expect(cars[0]).toBe(main);
    expect(cars.filter((l) => l.id === 'l')).toHaveLength(3);
    for (const l of cars.slice(1)) for (const p of l.points) expect(p.x).toBeCloseTo(p.y, 9);
    expect(buildGraph(cars).edges.filter((e) => e.line === 'l').reduce((s, e) => s + e.len, 0)).toBeCloseTo(200 * Math.SQRT2 - 2, 6);
  });
  it('counts a way in at the end of a street as a way back', () => {
    const c = run([local([mid('walk')])]).closures[0]!;
    expect(c.back.map((b) => Math.round(b!))).toEqual([141, 141]);
    expect(run([local([mid('walk')])], { vehicles: [WAYS[0]] }).closures[0]!.back[1]).toBeNull();
  });
  it('starts a new closure in the longest stretch between junctions, never on one', () => {
    const across = (x: number): MoveLine => ({ id: `x${x}`, kind: 'street', points: [pt(x, -50), pt(x, 50)] }), s: MoveLine = { id: 's', kind: 'street', points: [pt(0, 0), pt(80, 0), pt(200, 0)] };
    expect(clearStretch(s, [s, across(100)])).toBeCloseTo(0.25, 9);
    expect(clearStretch(s, [s, across(60), across(180)])).toBeCloseTo(0.6, 9);
    expect(clearStretch(s, [s])).toBeCloseTo(0.5, 9);
  });
  it('drops a saved closure that makes no sense', () => {
    expect(cleanClosures([{ id: 'a', at: 0.5, open: ['walk', 'plane'] }, { at: 2, open: [] }, { at: 0.5 }, null])).toEqual([{ id: 'a', at: 0.5, open: ['walk'] }]);
    expect(cleanClosures('x')).toEqual([]);
  });
});
