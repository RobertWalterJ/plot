/**
 * Attempts to prove the vehicle turning check wrong (planning checks, not engineering). Each test states the right
 * answer and how it is known. A test that fails here shows a fault; none of them changes a published number.
 * Vehicle sizes: rulesets/vehicles (City of Toronto Curb Radii guideline, version 1.1.1, May 2018, PDF pp. 23 to 24).
 */
import { describe, expect, it } from 'vitest';
import { intersection, pt, rect, totalArea } from '../../src/geometry/index.ts';
import { driveTo, drove, fieldOf, startsAt } from '../../src/principles/turningSearch.ts';
import { bodies, fold, lockCircles, move, poseAt, shape, type Pose, type Vehicle } from '../../src/principles/vehiclePath.ts';
import { vehicleOf } from '../../src/principles/vehicles.ts';

const LIM = { reverse: 30, times: 3, turning: true, speed: 5 / 3.6 };
const msu = () => vehicleOf({ id: 'MSU' })!.vehicle;

describe('the path of a vehicle against an independent calculation', () => {
  // The independent figures: a single-track model integrated by fourth-order Runge-Kutta at 5 mm steps (halving the
  // step moves the end by under a micron). Steer up at the wheel rate, hold full lock, steer back, to a 90 and a 180 degree turn.
  const own = {
    MSU: { hold90: 8.335747971074888, end90: [10.081994571690078, 10.081995083763275], hold180: 20.46072088309237, end180: [7.081612797060419e-7, 15.629405313363984], wall: 11.603117150786334 },
    WB20: { hold90: 14.098647440394444, end90: [13.748486009626799, 13.748485386027745], hold180: 32.18581715432278, end180: [-1.2497940649752737e-7, 23.15660006023121], wall: 14.60189178033514, fold180: 66.3964094184059 },
  };
  const drive = (v: Vehicle, hold: number, step: number) => {
    const most = (v.steer * Math.PI) / 180, up = most / ((2 * most) / v.lock / LIM.speed), length = 2 * up + hold, n = Math.round(length / step);
    let p: Pose = poseAt(pt(0, 0), 0), far = 0;
    for (let i = 0; i < n; i++) { p = move(v, p, length / n, (i + 0.5) * (length / n) < up + hold ? most : 0, LIM.speed); far = Math.max(far, fold(v, p)); }
    return { p, far };
  };
  it('a single unit truck ends a 90 and a 180 degree turn within 5 cm of it, at the step the search uses', () => {
    const v = msu();
    for (const [hold, end] of [[own.MSU.hold90, own.MSU.end90], [own.MSU.hold180, own.MSU.end180]] as const) {
      const { p } = drive(v, hold, 0.25);
      expect(Math.hypot(p.x - end[0]!, p.y - end[1]!)).toBeLessThan(0.05);
    }
    expect(lockCircles(v).wall).toBeCloseTo(own.MSU.wall, 6);
  });
  it('a tractor and trailer does too, and folds as far', () => {
    const v = vehicleOf({ id: 'WB20' })!.vehicle;
    for (const [hold, end] of [[own.WB20.hold90, own.WB20.end90], [own.WB20.hold180, own.WB20.end180]] as const) {
      const { p } = drive(v, hold, 0.25);
      expect(Math.hypot(p.x - end[0]!, p.y - end[1]!)).toBeLessThan(0.05);
    }
    expect(drive(v, own.WB20.hold180, 0.25).far).toBeCloseTo(own.WB20.fold180, 0);
  });
});

describe('a turn Plot passes that hits something', () => {
  // Right answer: no way through. The wall crosses the whole 8 m aisle, so every vehicle that gets past it has crossed it.
  it('a wall 0.2 m thick right across the aisle stops the truck, wherever it stands on the grid', () => {
    const v = msu(), through: number[] = [];
    for (const off of [0, 0.05, 0.1, 0.15, 0.2]) {
      const site = { road: [rect(0, 0, 8, 80)], solids: [rect(-5, 40 + off, 20, 40.2 + off)], lot: rect(-5, 0, 20, 85), gates: [{ at: pt(4, 0), in: pt(0, 1) }] };
      const r = driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: pt(4, 75), within: 3 }, LIM, 0.3);
      if (drove(r)) through.push(off);
    }
    expect(through).toEqual([]);
  }, 120_000);

  // Right answer: no way through. The aisle is 5.6 m between walls and a 0.6 m trunk (the size blockTurning gives a
  // tree) stands in its middle: 2.5 m is left each side and the truck is 2.6 m wide.
  it('a tree trunk in the middle of an aisle too narrow to pass it stops the truck', () => {
    const v = msu();
    const site = { road: [rect(0, 0, 5.6, 80)], solids: [rect(-5, 2, 0, 80), rect(5.6, 2, 12, 80), rect(2.5, 40, 3.1, 40.6)], lot: rect(-5, 0, 12, 85), gates: [{ at: pt(2.475, 0), in: pt(0, 1) }] };
    const r = driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: pt(2.8, 75), within: 3 }, LIM, 0);
    if (drove(r)) expect(Math.max(...r.poses.map((p) => totalArea(intersection(bodies(v, p).map(shape), site.solids))))).toBeLessThan(1e-6);
    expect(drove(r)).toBe(false);
  }, 120_000);
});

describe('a turn Plot fails that would fit', () => {
  // Right answer: it fits. The body is 2.6 m wide and drives dead straight; the aisle is wider than that, with nothing solid beside it.
  it('a straight aisle 5 to 20 cm wider than the truck lets it through with no room asked for', () => {
    const v = msu(), stuck: number[] = [];
    for (const w of [2.65, 2.7, 2.75, 2.8]) {
      const site = { road: [rect(0, 0, w, 60)], solids: [], lot: rect(-5, 0, 12, 65), gates: [{ at: pt(w / 2, 0), in: pt(0, 1) }] };
      if (!drove(driveTo(fieldOf(site), v, startsAt(v, site), { kind: 'near', at: pt(w / 2, 55), within: 3 }, LIM, 0))) stuck.push(w);
    }
    expect(stuck).toEqual([]);
  }, 120_000);
});
