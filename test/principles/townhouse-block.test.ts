import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, offset, polygon, polygonArea, pt, totalArea } from '../../src/geometry/index.ts';
import { townhouseBlock, townhouseFaults, townhouseParams, type TownhouseForm } from '../../src/principles/townhouseBlock.ts';
import { wasteRules } from '../../src/principles/waste.ts';

const P = townhouseParams();
const disc = (c: { x: number; y: number }) => polygon([pt(c.x - 0.3, c.y - 0.3), pt(c.x + 0.3, c.y - 0.3), pt(c.x + 0.3, c.y + 0.3), pt(c.x - 0.3, c.y + 0.3)]);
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

describe('turning round in a townhouse block', () => {
  it('joins the lanes into a loop where one would run past 45 m with one way out, or where the loop costs few homes', () => {
    let loops = 0;
    for (const form of FORMS) for (const length of [80, 110, 145, 180, 200]) for (const depth of [70, 110, 141]) {
      const g = make(length, depth, 0, 0, false, false), plan = townhouseBlock({ block: g.block, form, streets: g.streets, params: P, waste: wasteRules(), corner: 9 });
      if (!plan) continue;
      if (length >= 110) expect([form, length, depth, plan.deadEnd <= P['length.laneEnd']]).toEqual([form, length, depth, true]);
      if (plan.deadEnd < 0.01) loops++; else if (plan.deadEnd > 17) expect(plan.notes.join()).toContain('without a turnaround');
    }
    expect(loops).toBeGreaterThan(30);
  });

  it('keeps the walk behind the parking spaces: none is between a space and the pavement it opens to', () => {
    let spaces = 0;
    for (const form of ['condoTownhouse', 'stackedTownhouse'] as const) for (const [length, depth] of [[80, 70], [110, 110], [145, 141], [180, 141]] as const) for (const side of [false, true]) {
      const g = make(length, depth, 0, 0, side, false), plan = townhouseBlock({ block: g.block, form, streets: g.streets, params: P, waste: wasteRules(), corner: 9 });
      if (!plan) continue;
      const pavement = plan.collection!.pavement, touch = (q: (typeof plan.stalls)[number]) => totalArea(intersection(offset([q], 0.1), pavement));
      for (const q of plan.stalls) { spaces++; expect([form, length, depth, side, touch(q) > 0.2]).toEqual([form, length, depth, side, true]); }
    }
    expect(spaces).toBeGreaterThan(150);
  });

  it('leads every front walk to a path or a street, past the drives of a loop as well', () => {
    for (const lean of [-40, 0, 40]) for (const under of [false, true]) {
      const g = make(150, 141, lean, 0, false, false), plan = townhouseBlock({ block: g.block, form: 'stackedTownhouse', streets: g.streets, params: P, waste: wasteRules(), corner: 9, underground: under })!;
      // A walk on its own is no longer than the green is deep: every separate piece of walkway reaches a drive, a lane or a street.
      for (const q of plan.walkways) expect([lean, under, totalArea(intersection(offset([q], 0.1), [...plan.parking, polygon([pt(-50, 0), pt(300, 0), pt(300, 10), pt(-50, 10)])])) > 0.01]).toEqual([lean, under, true]);
    }
  });
});

describe('people on foot in a townhouse block', () => {
  it('gives every home at the ground a front door that opens to a street, a green, a yard or a sidewalk, never into another row', async () => {
    await fc.assert(fc.property(arb, (a) => {
      const g = make(a.length, a.depth, a.lean, a.turn, a.side, a.rear), plan = townhouseBlock({ block: g.block, form: a.form, streets: g.streets, params: P });
      if (!plan) return;
      for (const r of plan.rows) {
        expect(r.doors).toHaveLength(r.units.length * (r.walkway && r.form === 'stackedTownhouse' ? 2 : 1));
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

  it('stands one more row on the walkways of a deep green, each of its homes with a shared space, and more of them underground', async () => {
    let seen = 0;
    await fc.assert(fc.property(fc.double({ min: 80, max: 180, noNaN: true }), fc.double({ min: 137, max: 160, noNaN: true }), fc.double({ min: -10, max: 10, noNaN: true }), fc.double({ min: 0, max: 6.28, noNaN: true }), fc.constantFrom('condoTownhouse' as const, 'stackedTownhouse' as const), fc.boolean(), fc.boolean(), (length, depth, lean, turn, form, side, collected) => {
      const g = make(length, depth, lean, turn, side, false), q = { block: g.block, form, streets: g.streets, params: P, ...(collected ? { waste: wasteRules() } : {}) }, on = townhouseBlock(q), under = townhouseBlock({ ...q, underground: true });
      if (!on || !under) return;
      for (const plan of [on, under]) {
        const f = townhouseFaults(g.block, plan), rows = plan.rows.filter((r) => r.walkway), homes = rows.reduce((s, r) => s + r.homes, 0);
        expect([f.gap < 1e-2, Math.abs(f.overlap) < 1e-2]).toEqual([true, true]);
        expect(plan.shared?.homes ?? 0).toBe(homes);
        expect(totalArea(intersection(plan.stalls, plan.rows.map((r) => r.polygon)))).toBeLessThan(1e-3);
        // Spaces do not stand on each other.
        expect(plan.stalls.reduce((s, x) => s + polygonArea(x), 0) - totalArea(plan.stalls)).toBeLessThan(1e-3);
        // No lane or driveway touches a row reached on foot, and each entrance is on a walkway.
        for (const r of rows) { expect(r.homes).toBeGreaterThanOrEqual(P['units.rowMin']); for (const d of r.doors) expect(totalArea(intersection([disc(d.at)], plan.walkways))).toBeGreaterThan(0.01); }
        if (!homes) continue;
        seen++;
        expect(plan.stalls.length).toBe(plan.shared!.underground ? plan.visitors - plan.shared!.visitors : plan.visitorsNeeded + plan.shared!.spaces);
      }
      // More homes can need a second waste enclosure, and the drive that serves it takes homes. Nothing else may cost any.
      const stops = (plan: typeof on) => plan.collection?.enclosures.length ?? 0;
      if (stops(under) <= stops(on)) expect(under.homes).toBeGreaterThanOrEqual(on.homes);
    }), { numRuns: 30 });
    expect(seen).toBeGreaterThan(10);
  }, 20000);

  it('gives up homes for underground parking only to gain the second waste enclosure they need', () => {
    const g = make(80, 137, -5.619071500000011, 0, false, false), q = { block: g.block, form: 'stackedTownhouse' as const, streets: g.streets, params: P, waste: wasteRules() };
    const on = townhouseBlock(q)!, under = townhouseBlock({ ...q, underground: true })!;
    expect([on.collection!.enclosures.length, under.collection!.enclosures.length]).toEqual([1, 2]);
    expect(on.homes - under.homes).toBe(2);
  });
});
