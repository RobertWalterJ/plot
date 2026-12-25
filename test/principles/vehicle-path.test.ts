import { describe, expect, it } from 'vitest';
import { bodies, leastCorner, lockCircles, poseAt, move, fold, wheels } from '../../src/principles/vehiclePath.ts';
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

  // Printed on a turning template for a front-end collection truck, Ottawa (2019): outer wheel 11.751 m, outer body 12.5 m,
  // inner wheel 7.472 m, over a 270 degree turn. Its steering angle is worked out from the outer wheel, so the other two are the
  // test. The sheet also prints 8.931 m curb to curb, which none of its other figures agree with, so that is left out.
  it('turns the Ottawa collection truck in the circles its sheet prints, by geometry and driven through the turn', () => {
    const v = vehicleOf({ id: 'wasteOttawa' })!.vehicle, c = lockCircles(v);
    expect(Math.abs(c.curb - 11.751)).toBeLessThan(0.01);
    expect(Math.abs(c.wall - 12.5)).toBeLessThan(0.03);
    expect(Math.abs(c.inside - 7.472)).toBeLessThan(0.03);
    const lock = (v.steer * Math.PI) / 180, R = v.wheelbase / Math.tan(lock);
    for (const ds of [0.05, 0.1]) {
      let p = poseAt(pt(0, 0), 0);
      while (p.steer < lock - 1e-9) p = move(v, p, ds, lock, 5 / 3.6);
      const mid = pt(p.x - Math.sin(p.h) * R, p.y + Math.cos(p.h) * R), from = p.h;
      let outer = 0, wheel = 0, inner = Infinity;
      while (p.h - from < 1.5 * Math.PI) {
        p = move(v, p, ds, lock, 5 / 3.6);
        const far = (q: { x: number; y: number }) => Math.hypot(q.x - mid.x, q.y - mid.y), w = wheels(v, p)[0]!.map(far);
        outer = Math.max(outer, ...bodies(v, p)[0]!.map(far)); wheel = Math.max(wheel, ...w); inner = Math.min(inner, ...w);
      }
      expect([outer - 12.5, wheel - 11.751, inner - 7.472].every((d) => Math.abs(d) < 0.03), `${outer}, ${wheel}, ${inner}`).toBe(true);
    }
  });

  it('turns the medium truck and the car in the circles printed on an Ottawa drawing: 11.1 m and 6.3 m curb to curb', () => {
    expect(Math.abs(lockCircles(vehicleOf({ id: 'MSU' })!.vehicle).curb - 11.1)).toBeLessThan(0.05);
    expect(Math.abs(lockCircles(vehicleOf({ id: 'P' })!.vehicle).curb - 6.3)).toBeLessThan(0.05);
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

  it('settles into the circles that geometry gives, whatever the length of the step', () => {
    const v = vehicleOf({ id: 'WB20' })!.vehicle, t = v.trailer!, steer = 0.3, R = v.wheelbase / Math.tan(steer), hitch = Math.hypot(R, t.hitch), trailer = Math.sqrt(hitch ** 2 - t.wheelbase ** 2);
    for (const ds of [0.05, 0.25]) {
      let p = poseAt(pt(0, 0), 0, steer);
      for (let s = 0; s < 400; s += ds) p = move(v, p, ds, steer, null);
      const c = pt(0, R), k = pt(p.x - Math.cos(p.h) * t.hitch - Math.cos(p.tail) * t.wheelbase, p.y - Math.sin(p.h) * t.hitch - Math.sin(p.tail) * t.wheelbase);
      expect(Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - R)).toBeLessThan(0.05);
      expect(Math.abs(Math.hypot(k.x - c.x, k.y - c.y) - trailer)).toBeLessThan(0.05);
    }
  });
});
