/** The report on the finished street network (src/generators/roads/networkCheck.ts). Synthetic streets only. */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { checkNetwork, type NetworkStreet } from '../../src/generators/roads/networkCheck.ts';

const st = (id: string, ...pts: [number, number][]): NetworkStreet => ({ id, centreline: pts.map(([x, y]) => ({ x, y })), width: 16, minRadius: null });
const main = st('M', [0, 0], [200, 0]);
const ENDS = [{ x: 0, y: 0 }, { x: 200, y: 0 }];

describe('street network report', () => {
  it('reads a square T as 90 degrees with three legs', () => {
    const r = checkNetwork([main, st('A', [100, 0], [100, 80])], ENDS);
    expect(r.nodes).toHaveLength(1);
    expect(r.nodes[0]).toMatchObject({ ids: ['M', 'A'], legs: 3 });
    expect(r.nodes[0]!.angle).toBeCloseTo(90, 6);
  });
  it('reads a skewed side street at the angle it meets the street', () => {
    const r = checkNetwork([main, st('A', [100, 0], [180, 80])], ENDS);
    expect(r.nodes[0]!.angle).toBeCloseTo(45, 6);
  });
  it('finds a jog: side streets on opposite sides, 7 m apart, whose junctions overlap', () => {
    const r = checkNetwork([main, st('A', [100, 0], [100, 80]), st('B', [107, 0], [107, -80])], ENDS);
    expect(r.gaps).toHaveLength(1);
    expect(r.gaps[0]).toMatchObject({ street: 'M', opposite: true, overlapping: true });
    expect(r.gaps[0]!.distance).toBeCloseTo(7, 6);
  });
  it('reads aligned side streets as one place with four legs and no gap', () => {
    const r = checkNetwork([main, st('A', [100, 0], [100, 80]), st('B', [100, 0], [100, -80])], ENDS);
    expect(r.nodes).toHaveLength(1);
    expect(r.nodes[0]!.legs).toBe(4);
    expect(r.gaps).toEqual([]);
  });
  it('does not call two side streets on the same side a jog', () => {
    const r = checkNetwork([main, st('A', [60, 0], [60, 80]), st('B', [140, 0], [140, 80])], ENDS);
    expect(r.gaps[0]).toMatchObject({ opposite: false, overlapping: false });
  });
  it('measures a dead end to the nearest place with two ways out, over the streets before it', () => {
    // A court off a court off a through street: 80 m, then 50 m up the first court and 40 m along the second.
    const r = checkNetwork([main, st('A', [100, 0], [100, 80]), st('B', [100, 50], [140, 50])], ENDS);
    const by = Object.fromEntries(r.deadEnds.map((d) => [d.street, d.length]));
    expect(by.A).toBeCloseTo(80, 6);
    expect(by.B).toBeCloseTo(90, 6);
  });
  it('counts the whole way in from a single entry as a dead end, and a loop as a second way out', () => {
    const one = checkNetwork([main], [ENDS[0]!]);
    expect(one.deadEnds).toEqual([{ street: 'M', at: { x: 200, y: 0 }, length: null, toTwoExits: null }]);
    const loop = checkNetwork([st('L', [50, 0], [50, 60], [120, 60], [120, 0]), main], [ENDS[0]!]);
    expect(loop.deadEnds).toHaveLength(1);
    expect(loop.deadEnds[0]!.length).toBeCloseTo(80, 6);
  });
  it('gives no way out to a loop the entrance does not reach, and names the streets left off', () => {
    const net = (x: number) => [st('In', [0, 0], [x, 0]), st('Loop', [100, 0], [150, 0], [150, 50], [100, 50], [100, 0]), st('Court', [150, 50], [150, 90])];
    const joined = checkNetwork(net(100), [ENDS[0]!]), apart = checkNetwork(net(80), [ENDS[0]!]);
    expect(joined.deadEnds.map((d) => [d.street, Math.round(d.length!)])).toEqual([['Court', 40]]);
    expect(joined.unreached).toEqual([]);
    expect(joined.oneWayIn).toBeCloseTo(140, 6);
    expect(apart.deadEnds.find((d) => d.street === 'Court')!.length).toBeNull();
    expect(apart.unreached).toEqual(['Loop', 'Court']);
  });
  it('tells a loop inside the site from two ways out of it', () => {
    const loop = st('Loop', [100, 0], [150, 0], [150, 50], [100, 50], [100, 0]), court = st('Court', [150, 50], [150, 90]);
    expect(checkNetwork([st('In', [0, 0], [100, 0]), loop, court], [ENDS[0]!]).deadEnds[0]!.toTwoExits).toBeNull();
    const two = checkNetwork([st('In', [0, 0], [100, 0]), loop, court, st('Out', [150, 0], [200, 0])], ENDS);
    expect(two.deadEnds[0]!.toTwoExits).toBeCloseTo(40, 6);
  });
  it('reads a street that ends where it began as a loop, not a dead end', () => {
    const r = checkNetwork([st('M', [0, 0], [100, 0]), st('R', [100, 0], [150, 0], [150, 50], [100, 50], [100, 0])], [ENDS[0]!]);
    expect(r.deadEnds).toEqual([]);
  });
  it('gives the same measures whatever the order, direction, place or rotation of the streets (property)', async () => {
    await fc.assert(fc.property(fc.double({ min: 20, max: 95, noNaN: true }), fc.double({ min: 105, max: 180, noNaN: true }), fc.double({ min: 0, max: 6.28, noNaN: true }), fc.double({ min: -1e4, max: 1e4, noNaN: true }), (a, b, turn, shift) => {
      const net = [main, st('A', [a, 0], [a, 70]), st('B', [b, 0], [b + 20, -60])];
      const move = (p: { x: number; y: number }) => ({ x: p.x * Math.cos(turn) - p.y * Math.sin(turn) + shift, y: p.x * Math.sin(turn) + p.y * Math.cos(turn) - shift });
      const moved = net.map((s) => ({ ...s, centreline: s.centreline.map(move).reverse() })).reverse();
      const read = (r: ReturnType<typeof checkNetwork>) => [...r.nodes.map((n) => n.angle!), ...r.gaps.map((g) => g.distance), ...r.deadEnds.map((d) => d.length!)].sort((x, y) => x - y);
      const p = read(checkNetwork(net, ENDS)), q = read(checkNetwork(moved, ENDS.map(move)));
      expect(q).toHaveLength(p.length);
      p.forEach((v, i) => expect(q[i]).toBeCloseTo(v, 4));
    }));
  });
});
