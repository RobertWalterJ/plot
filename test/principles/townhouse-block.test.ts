import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea } from '../../src/geometry/index.ts';
import { townhouseBlock, townhouseFaults, townhouseParams, type TownhouseForm } from '../../src/principles/townhouseBlock.ts';

const P = townhouseParams();
const FORMS: TownhouseForm[] = ['condoTownhouse', 'stackedTownhouse', 'backToBackTownhouse'];
/** A block beside a street along y = 0, its far side leaning, turned by an angle. */
const make = (length: number, depth: number, lean: number, turn: number, side: boolean, rear: boolean) => {
  const r = (x: number, y: number) => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)), y1 = 10 + depth;
  return {
    r, y1, block: polygon([r(0, 10), r(length, 10), r(length + lean, y1), r(0, y1)]),
    streets: [{ points: [r(-100, 0), r(length + 100, 0)], width: 20 }, ...(side ? [{ points: [r(-8.25, -80), r(-8.25, y1 + 80)], width: 16.5 }] : []), ...(rear ? [{ points: [r(-100, y1 + 8.25), r(length + 100, y1 + 8.25)], width: 16.5 }] : [])],
  };
};
const arb = fc.record({ length: fc.double({ min: 40, max: 200, noNaN: true }), depth: fc.double({ min: 32, max: 200, noNaN: true }), lean: fc.double({ min: -15, max: 15, noNaN: true }), turn: fc.double({ min: 0, max: 6.28, noNaN: true }), side: fc.boolean(), rear: fc.boolean(), form: fc.constantFrom(...FORMS) });

describe('townhouse block', () => {
  it('accounts for every part of the block once, with rows inside it and clear of pavement and each other', async () => {
    await fc.assert(fc.property(arb, (a) => {
      const g = make(a.length, a.depth, a.lean, a.turn, a.side, a.rear), plan = townhouseBlock({ block: g.block, form: a.form, streets: g.streets, params: P });
      if (!plan) return;
      const f = townhouseFaults(g.block, plan);
      expect(f.gap).toBeLessThan(1e-2);
      expect(Math.abs(f.overlap)).toBeLessThan(1e-2);
      for (const r of plan.rows) {
        expect(totalArea(difference([r.polygon], [g.block]))).toBeLessThan(1e-3);
        const wide = r.units.length / (r.backToBack ? 2 : 1);
        expect(wide).toBeGreaterThanOrEqual(P['units.rowMin']);
        expect(wide).toBeLessThanOrEqual(P['units.row']);
      }
      expect(plan.homes).toBe(plan.rows.reduce((s, r) => s + r.homes, 0));
    }), { numRuns: 150 });
  });

  it('keeps a rear yard where the back is not a street, and a front setback where it is', async () => {
    await fc.assert(fc.property(arb, (a) => {
      const g = make(a.length, a.depth, 0, a.turn, a.side, a.rear), plan = townhouseBlock({ block: g.block, form: a.form, streets: g.streets, params: P });
      if (!plan) return;
      const keep = a.rear ? P['setback.front'] : P['setback.rear'];
      const strip = polygon([g.r(0, g.y1 - keep), g.r(a.length, g.y1 - keep), g.r(a.length, g.y1), g.r(0, g.y1)]);
      expect(totalArea(intersection([strip], plan.rows.map((r) => r.polygon)))).toBeLessThan(1e-2);
    }), { numRuns: 60 });
  });

  it('puts no home driveway on the public street: one drive at most crosses the front, none beside a side street', () => {
    for (const form of FORMS) for (const side of [false, true]) {
      const g = make(85, form === 'backToBackTownhouse' ? 96 : 80, 0, 0, side, false), plan = townhouseBlock({ block: g.block, form, streets: g.streets, params: P })!;
      const front = intersection(plan.parking, [polygon([pt(0, 10), pt(85, 10), pt(85, 12), pt(0, 12)])]);
      expect(front).toHaveLength(side ? 0 : 1);
      expect(plan.rows.some((r) => r.street)).toBe(true);
    }
  });

  it('puts back-to-back homes in a shallow block with one side on the street and the other on a lane', () => {
    const g = make(110, 56, 0, 0, false, false), plan = townhouseBlock({ block: g.block, form: 'backToBackTownhouse', streets: g.streets, params: P })!;
    const both = plan.rows.filter((r) => r.backToBack);
    expect(both.length).toBeGreaterThan(0);
    // Two homes in the depth of each, a door on both faces, and a driveway to the street for each home on it.
    for (const r of both) { expect(r.units).toHaveLength(r.homes); expect(polygonArea(r.units[0]!)).toBeCloseTo((P['width.backToBackTownhouse'] * P['depth.backToBackTownhouse']) / 2, 3); expect(r.doors).toHaveLength(r.homes); }
    const front = intersection(plan.parking, [polygon([pt(0, 10), pt(110, 10), pt(110, 12), pt(0, 12)])]);
    expect(front.length).toBeGreaterThanOrEqual(both.reduce((t, r) => t + r.homes, 0) / 2);
    expect(plan.notes.some((n) => n.includes('busy road'))).toBe(true);
  });

  it('gives the same layout whichever way the block is turned, always with a row on the street', async () => {
    await fc.assert(fc.property(arb, (a) => {
      const at = (turn: number) => { const g = make(a.length, a.depth, a.lean, turn, a.side, a.rear); return townhouseBlock({ block: g.block, form: a.form, streets: g.streets, params: P }); };
      const flat = at(0), turned = at(a.turn);
      expect(turned?.homes ?? 0).toBe(flat?.homes ?? 0);
      expect(turned?.visitors ?? 0).toBe(flat?.visitors ?? 0);
      if (turned && a.length > 60) expect(turned.rows.some((r) => r.street)).toBe(true);
    }), { numRuns: 80 });
  });

  it('keeps every home on a turned block where a row fits exactly', () => {
    const homes = (turn: number) => { const g = make(40, 32, 0, turn, true, false); return townhouseBlock({ block: g.block, form: 'stackedTownhouse', streets: g.streets, params: P })?.homes; };
    expect(homes(4.022635060372303)).toBe(homes(0));
  });

  it('gives visitors a space and homes a shared green, and says what is short', () => {
    for (const form of FORMS) {
      const g = make(85, 96, 0, 0, true, false), plan = townhouseBlock({ block: g.block, form, streets: g.streets, params: P })!;
      expect(plan.visitors).toBe(plan.visitorsNeeded);
      expect(plan.greenArea).toBeGreaterThanOrEqual(plan.greenNeeded);
      expect(plan.notes).toEqual([]);
      const density = plan.homes / (polygonArea(g.block) / 10_000);
      expect(density).toBeGreaterThan(25);
      expect(density).toBeLessThan(110);
    }
  });

  it('draws nothing with no street beside the block or too little depth', () => {
    const g = make(85, 80, 0, 0, false, false);
    expect(townhouseBlock({ block: g.block, form: 'condoTownhouse', streets: [], params: P })).toBeNull();
    const thin = make(85, 20, 0, 0, false, false);
    expect(townhouseBlock({ block: thin.block, form: 'condoTownhouse', streets: thin.streets, params: P })).toBeNull();
  });
});

describe('people on foot in a townhouse block', () => {
  it('gives every home at the ground a front door that opens to a street, a green, a yard or a sidewalk, never into another row', async () => {
    await fc.assert(fc.property(arb, (a) => {
      const g = make(a.length, a.depth, a.lean, a.turn, a.side, a.rear), plan = townhouseBlock({ block: g.block, form: a.form, streets: g.streets, params: P });
      if (!plan) return;
      for (const r of plan.rows) {
        expect(r.doors).toHaveLength(r.units.length);
        for (const d of r.doors) {
          const box = (k: number) => { const c = pt(d.at.x + d.out.x * k, d.at.y + d.out.y * k); return polygon([pt(c.x - 0.1, c.y - 0.1), pt(c.x + 0.1, c.y - 0.1), pt(c.x + 0.1, c.y + 0.1), pt(c.x - 0.1, c.y + 0.1)]); };
          expect(totalArea(intersection([box(1)], plan.rows.map((q) => q.polygon)))).toBeLessThan(1e-6);
          expect(totalArea(intersection([box(-1)], [r.polygon]))).toBeGreaterThan(0.03);
        }
      }
    }), { numRuns: 80 });
  });

  it('runs a sidewalk along each lane and out to the public street', () => {
    for (const form of FORMS) for (const side of [false, true]) {
      const g = make(85, 95, 0, 0, side, false), plan = townhouseBlock({ block: g.block, form, streets: g.streets, params: P })!;
      const edge = side ? polygon([pt(0, 10), pt(1, 10), pt(1, 105), pt(0, 105)]) : polygon([pt(0, 10), pt(85, 10), pt(85, 11), pt(0, 11)]);
      expect(totalArea(intersection(plan.walkways, [edge]))).toBeGreaterThan(P['width.laneWalk'] * 0.9);
      expect(totalArea(plan.walkways)).toBeGreaterThan(P['width.laneWalk'] * 60);
    }
  });
});
