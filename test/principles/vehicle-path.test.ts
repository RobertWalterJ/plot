import { describe, expect, it } from 'vitest';
import { leastCorner, lockCircles, poseAt, move, fold } from '../../src/principles/vehiclePath.ts';
import { pt } from '../../src/geometry/index.ts';
import { vehicleOf } from '../../src/principles/vehicles.ts';

// Published results, never adjusted: City of Toronto, Curb Radii guideline (2018), Tables 6.5.4.A to C, 90 degree corners
// (for the WB-20, the frequent truck turn). Each list pairs the width of pavement the vehicle may
// turn into (m) with the least curb radius printed, in whole metres.
const W = [6.3, 6.6, 7, 7.4, 7.8, 8.2], CAR = [3.3, 3.5, 3.7, 3.9, 4.1];
const CORNERS: [string, number, number, number[], number[]][] = [
  ['MSU', 3.3, 5, W, [6, 6, 5, 5, 5, 4]], ['MSU', 3.6, 5, W, [5, 5, 4, 4, 4, 3]], ['MSU', 4, 5, W, [5, 5, 4, 3, 3, 3]],
  ['MSU', 3.3, 10, W, [7, 7, 7, 6, 6, 6]], ['MSU', 3.6, 10, W, [6, 6, 5, 5, 4, 4]], ['MSU', 4, 10, W, [5, 5, 4, 4, 3, 3]],
  ['WB20', 3.3, 5, [6.3, 7.3, 8.3, 9.3, 10.3], [20, 17, 16, 15, 14]],
  ['P', 2.9, 5, CAR, [7, 5, 4, 4, 3]], ['P', 2.9, 10, CAR, [7, 6, 5, 5, 4]],
];

describe('the vehicle model against published results', () => {
  it('comes within 1 m of every published corner, and matches 40 of the 51 to the whole metre', () => {
    let same = 0, all = 0;
    for (const [id, lane, kmh, widths, printed] of CORNERS) for (const [i, receive] of widths.entries()) {
      const r = leastCorner(vehicleOf({ id })!.vehicle, { lane, receive, angle: 90, speed: kmh / 3.6, gap: 0.3 })!, off = Math.abs(Math.ceil(r - 1e-6) - printed[i]!);
      expect(off, `${id}, ${lane} m lane, ${kmh} km/h, into ${receive} m: ${r}`).toBeLessThanOrEqual(1);
      all++; if (!off) same++;
    }
    expect([all, same]).toEqual([51, 40]);
  }, 60_000);

  it('turns the Mississauga platform truck in the circles its maker prints: 11.99 m curb to curb, 14.22 m wall to wall', () => {
    const c = lockCircles(vehicleOf({ id: 'fireMississauga' })!.vehicle);
    expect(Math.abs(c.curb - 11.99)).toBeLessThan(0.05);
    // 0.24 m over: the front corners of the real truck are not square.
    expect(Math.abs(c.wall - 14.22)).toBeLessThan(0.3);
  });

  it('has the Toronto front-end truck turn in the 14 m outside radius the City prints', () => {
    expect(lockCircles(vehicleOf({ id: 'wasteFront' })!.vehicle).wall).toBeCloseTo(14, 1);
  });

  it('straightens a trailer on a straight and folds it on a curve', () => {
    const v = vehicleOf({ id: 'WB20' })!.vehicle;
    let p = poseAt(pt(0, 0), 0);
    for (let i = 0; i < 200; i++) p = move(v, p, 0.1, 0.4, 1.4);
    expect(fold(v, p)).toBeGreaterThan(20);
    for (let i = 0; i < 1200; i++) p = move(v, p, 0.1, 0, 1.4);
    expect(fold(v, p)).toBeLessThan(1);
  });
});
