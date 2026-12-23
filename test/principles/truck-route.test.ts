import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, polygon, pt, rect, totalArea, union, type Pt } from '../../src/geometry/index.ts';
import { cornerRadius, truckTrip, type TruckSize } from '../../src/principles/truckRoute.ts';

// The truck and curve of the Durham and Peel guides (rulesets/plot-design-defaults/waste.json). All pavement is synthetic.
const TRUCK: TruckSize = { length: 10, width: 3.15, radius: 13, reverse: 15 };
const up = pt(0, 1), east = pt(1, 0);
/** The land between a square corner and a curb of radius r, the corner at c and the lanes away from it along dx and dy. */
const curb = (c: Pt, dx: 1 | -1, dy: 1 | -1, r: number) => polygon([c, ...Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * (Math.PI / 2); return pt(c.x + dx * r * (1 - Math.sin(a)), c.y + dy * r * (1 - Math.cos(a))); })]);
const R = cornerRadius(TRUCK, 6);
/** Two drives from a street along y = 0 to a lane, 6 m wide throughout: a loop. */
const loop = (w: number, d: number, r = R) => union([rect(0, 0, 6, d), rect(w - 6, 0, w, d), rect(0, d - 6, w, d), ...(r ? [curb(pt(6, d - 6), 1, -1, r), curb(pt(w - 6, d - 6), -1, -1, r)] : [])]);
const gate = (x: number) => ({ at: pt(x, 0), in: up });

describe('truck route', () => {
  it('drives a loop, and needs its corners rounded to do it', () => {
    const q = { gates: [gate(3), gate(57)], truck: TRUCK, axis: east, spots: [pt(30, 42)], reach: 4 };
    expect(truckTrip({ ...q, pavement: loop(60, 40) }).spots).toEqual([true]);
    expect(truckTrip({ ...q, pavement: loop(60, 40, 0) }).spots).toEqual([false]);
  });

  it('does not serve a dead end it would have to back out of', () => {
    const t = truckTrip({ pavement: [rect(0, 0, 6, 60)], gates: [gate(3)], truck: TRUCK, axis: east, spots: [pt(7, 55)], reach: 4 });
    expect(t.enters).toBe(true);
    expect(t.spots).toEqual([false]);
  });

  it('turns round in the head of a T, where the arms are long enough for the truck', () => {
    const tee = (arm: number) => union([rect(0, 0, 6, 60), rect(3 - arm, 54, 3 + arm, 60), curb(pt(6, 54), 1, -1, R), curb(pt(0, 54), -1, -1, R)]), pavement = tee(19), q = { pavement, gates: [gate(3)], truck: TRUCK, axis: east, spots: [pt(7, 30)], reach: 4 };
    expect(truckTrip(q).spots).toEqual([false]);
    const turns = [{ at: pt(3, 57), along: east, head: 31 }];
    expect(truckTrip({ ...q, turns }).spots).toEqual([true]);
    expect(truckTrip({ ...q, pavement: tee(12), turns }).spots).toEqual([false]);
    // Bins at the end of the stem: up to them, back, round in the head and out.
    expect(truckTrip({ ...q, turns, bins: [{ at: pt(3, 60), heading: up }] }).bins).toEqual([true]);
  });

  it('lifts bins at the end of a straight drive and leaves by the lane it passed, where the reverse is short enough', () => {
    // The lane meets the drive short of its end, so the truck backs past it and turns out.
    const at = (face: number, reverse = 15) => truckTrip({ pavement: union([rect(0, 0, 6, face), rect(0, 34, 60, 40), rect(54, 0, 60, 40), curb(pt(6, 34), 1, -1, R), curb(pt(54, 34), -1, -1, R)]), gates: [gate(3), gate(57)], truck: { ...TRUCK, reverse }, axis: east, bins: [{ at: pt(3, face), heading: up }] }).bins;
    expect(at(41.5)).toEqual([true]);
    expect(at(41.5, 8)).toEqual([false]);
    expect(at(55)).toEqual([false]);
  });

  it('stays on the pavement and the street all the way, and gives the same answer turned to any angle', async () => {
    await fc.assert(fc.property(fc.double({ min: 45, max: 110, noNaN: true }), fc.double({ min: 26, max: 70, noNaN: true }), fc.double({ min: 0, max: 6.28, noNaN: true }), (w, d, a) => {
      const turn = (p: Pt) => pt(p.x * Math.cos(a) - p.y * Math.sin(a), p.x * Math.sin(a) + p.y * Math.cos(a)), pavement = loop(w, d).map((p) => polygon(p.outer.map(turn), p.holes.map((h) => h.map(turn))));
      const t = truckTrip({ pavement, gates: [3, w - 3].map((x) => ({ at: turn(pt(x, 0)), in: turn(up) })), truck: TRUCK, axis: turn(east), spots: [turn(pt(w / 2, d + 2))], reach: 4 });
      expect(t.spots).toEqual([true]);
      const street = polygon([pt(-30, -30), pt(w + 30, -30), pt(w + 30, 0.3), pt(-30, 0.3)].map(turn));
      // The outline is tested on a quarter metre grid: a hair over a curb is rounding, not a truck on the grass.
      expect(totalArea(difference(t.swept, [...pavement, street]))).toBeLessThan(0.02 * totalArea(t.swept));
    }), { numRuns: 25 });
  });

  it('asks for no rounding where the lanes are wide enough, and more where they are narrow', () => {
    expect(cornerRadius(TRUCK, 16)).toBe(0);
    expect(cornerRadius(TRUCK, 5)).toBeGreaterThan(cornerRadius(TRUCK, 6));
  });
});
