import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { defaultPresetId, loadCombined } from '../../src/app/rulesets.ts';
import { rowStandards } from '../../src/generators/parking/index.ts';
import { shopsBlock, shopsParams, type ParkingEdit, type ShopsPlan } from '../../src/principles/shopsBlock.ts';

const P = shopsParams();
/** A block beside a street along y = 0 (20 m wide), its far side leaning, turned by an angle; a side street at x = 0 on request. */
const make = (w: number, d: number, lean = 0, turn = 0, corner = true) => {
  const r = (x: number, y: number): Pt => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn));
  return {
    r, block: polygon([r(0, 10), r(w, 10), r(w + lean, 10 + d), r(0, 10 + d)]), entries: [r(0, 0)],
    streets: [{ points: [r(-200, 0), r(w + 200, 0)], width: 20 }, ...(corner ? [{ points: [r(-9, 0), r(-9, 300)], width: 18 }] : [])],
  };
};
const lay = (w: number, d: number, floor: number, corner = true) => { const g = make(w, d, 0, 0, corner); return shopsBlock({ ...g, floor, params: P }); };
const parked = (p: ShopsPlan) => p.stalls.length * P['parking.floor'];

/** The rules a zoning gives the rows: the surface parking generator's own, with islands on. */
const LAW = rowStandards({ rules: loadCombined([defaultPresetId('zoning'), defaultPresetId('accessibility')]), mode: 'as-of-right', params: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.5, use: 'other', parkingZone: 'none' } })!;

describe('shops block', () => {
  it('breaks a long building with a way through from the parking to the street, in line with the walk through the rows', () => {
    const p = lay(110, 80, 1500, false)!, front = p.buildings.filter((b) => b.street), xs = front.map((b) => [Math.min(...b.polygon.outer.map((v) => v.x)), Math.max(...b.polygon.outer.map((v) => v.x))] as const).sort((a, b) => a[0] - b[0]);
    expect(front.length).toBeGreaterThan(1);
    for (const [a, b] of xs) expect(b - a).toBeLessThanOrEqual(P['length.building'] + 1e-6);
    const lo = xs[0]![1], hi = xs[1]![0], y0 = Math.min(...front[0]!.polygon.outer.map((v) => v.y)), y1 = Math.max(...front[0]!.polygon.outer.map((v) => v.y));
    expect(hi - lo).toBeCloseTo(P['width.passage'], 6);
    // Paved from the parking to the street, and the crossings beyond it start within the same strip.
    expect(totalArea(difference([polygon([pt(lo, 10), pt(hi, 10), pt(hi, y1), pt(lo, y1)])], p.walkways))).toBeLessThan(1e-3);
    expect(y1 - y0).toBeGreaterThan(5);
    for (const c of p.crossings) { expect(c.from.x).toBeGreaterThan(lo); expect(c.from.x).toBeLessThan(hi); }
    expect(p.crossings.length).toBeGreaterThan(0);
    // The main entrances stay on the street.
    expect(p.doors.every((d) => d.out.y < 0)).toBe(true);
  });

  it('takes its sizes, accessible spaces and islands from the zoning loaded', () => {
    const g = make(100, 100), p = shopsBlock({ ...g, floor: 2400, params: P, parking: LAW })!, own = shopsBlock({ ...g, floor: 2400, params: P })!;
    const need = LAW.accessible(p.stalls.length).flat().filter((c) => c.kind !== 'access-aisle').length;
    expect(need).toBeGreaterThan(0);
    expect(p.accessible.length).toBeGreaterThanOrEqual(need);
    expect(p.accessAisles.length).toBeGreaterThan(0);
    expect(p.stalls.filter((q) => !p.accessible.includes(q)).every((q) => Math.abs(polygonArea(q) - LAW.width * LAW.length) < 1e-3 || p.accessible.some((a) => Math.abs(polygonArea(a) - polygonArea(q)) < 1e-3))).toBe(true);
    expect(own.accessible).toHaveLength(0);
    // The accessible spaces are in the row nearest the building at the street.
    const y = Math.min(...p.stalls.flatMap((q) => q.outer.map((v) => v.y)));
    for (const q of p.accessible) expect(Math.min(...q.outer.map((v) => v.y))).toBeCloseTo(y, 3);
  });

  it('accounts for every part of the block once, whatever its shape', async () => {
    await fc.assert(fc.property(
      fc.record({ w: fc.double({ min: 25, max: 140, noNaN: true }), d: fc.double({ min: 25, max: 120, noNaN: true }), lean: fc.double({ min: -8, max: 8, noNaN: true }), turn: fc.double({ min: 0, max: 6.2, noNaN: true }), floor: fc.double({ min: 100, max: 4000, noNaN: true }), corner: fc.boolean(), law: fc.boolean() }),
      (a) => {
        const g = make(a.w, a.d, a.lean, a.turn, a.corner), p = shopsBlock({ ...g, floor: a.floor, params: P, parking: a.law ? LAW : null });
        if (!p) return;
        const parts = [...p.buildings.map((b) => b.polygon), ...p.parking, ...p.walkways, ...p.yard];
        expect(totalArea(difference([g.block], parts))).toBeLessThan(1e-2);
        expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block))).toBeLessThan(1e-2);
        expect(totalArea(difference([...p.buildings.map((b) => b.polygon), ...p.stalls], [g.block]))).toBeLessThan(1e-2);
        // Spaces, loading and buildings are clear of each other.
        const solid = [...p.buildings.map((b) => b.polygon), ...p.stalls, ...p.accessAisles, ...(p.loading ? [p.loading] : [])];
        expect(Math.abs(totalArea(solid) - solid.reduce((s, q) => s + polygonArea(q), 0))).toBeLessThan(1e-2);
        // The floor never passes what is parked, except a corner shop, nor what was asked for by more than one unit.
        if (p.form === 'corner') expect(p.floor).toBeLessThanOrEqual(P['corner.floor'] + 0.01); else expect(p.floor).toBeLessThanOrEqual(parked(p) + 0.01);
        expect(p.floor).toBeLessThanOrEqual(Math.max(a.floor, P['width.unit'] * P['depth.building']) + 0.01);
        for (const b of p.buildings) expect(Math.abs(b.units.reduce((s, u) => s + polygonArea(u), 0) - polygonArea(b.polygon))).toBeLessThan(1e-3);
      }), { numRuns: 250 });
  }, 60_000);

  it('reaches every parking space from an aisle, and every aisle from the street', () => {
    for (const [w, d, floor, corner] of [[70, 70, 1250, true], [70, 70, 1250, false], [50, 26, 200, false], [100, 100, 2500, true]] as const) {
      const p = lay(w, d, floor, corner)!, lanes = difference(p.parking, [...p.stalls, ...(p.loading ? [p.loading] : [])]).filter((q) => polygonArea(q) > 1);
      expect(lanes).toHaveLength(1);
      // The drive meets the edge of the block at its full width.
      const edge = intersection(lanes, [polygon([pt(0, 10), pt(w, 10), pt(w, 10.5), pt(0, 10.5)]), polygon([pt(0, 10), pt(0.5, 10), pt(0.5, 10 + d), pt(0, 10 + d)])]);
      expect(totalArea(edge) / 0.5).toBeCloseTo(P['width.aisle'], 1);
    }
  });

  it('takes the drive off the side street where there is one', () => {
    const front = polygon([pt(0, 10), pt(70, 10), pt(70, 12), pt(0, 12)]);
    expect(totalArea(intersection(lay(70, 70, 1000)!.parking, [front]))).toBe(0);
    expect(totalArea(intersection(lay(70, 70, 1000, false)!.parking, [front]))).toBeGreaterThan(1);
  });

  it('stands the first building at the street and keeps the planted strip along neighbours', () => {
    const p = lay(70, 70, 1250)!, [first] = p.buildings;
    expect(Math.min(...first!.polygon.outer.map((q) => q.y))).toBeCloseTo(10 + P['setback.street'], 3);
    const strip = polygon([pt(70 - P['setback.houses'], 10), pt(70, 10), pt(70, 80), pt(70 - P['setback.houses'], 80)]);
    expect(totalArea(intersection([strip], [...p.parking, ...p.buildings.map((b) => b.polygon)]))).toBeLessThan(1e-2);
  });

  it('goes from a corner shop to a strip to a small plaza as the floor grows', () => {
    const small = lay(22, 24, 139)!, strip = lay(75, 60, 900)!, plaza = lay(100, 100, 2400)!;
    expect(small.form).toBe('corner');
    expect(small.stalls).toHaveLength(0);
    expect(small.notes.join(' ')).toMatch(/no parking on the block/);
    expect(strip.form).toBe('strip');
    // 53 m of shops, so one way through.
    expect(strip.buildings).toHaveLength(2);
    expect(strip.buildings.every((b) => b.street)).toBe(true);
    expect(plaza.form).toBe('plaza');
    expect(plaza.buildings.filter((b) => !b.street)).toHaveLength(1);
    expect(strip.floor).toBeCloseTo(900, 0);
    expect(plaza.floor).toBeCloseTo(2400, 0);
  });

  it('holds the floor to the parking and says so', () => {
    const p = lay(60, 60, 5000)!;
    expect(p.floor).toBeLessThanOrEqual(parked(p) + 0.01);
    expect(p.notes.join(' ')).toMatch(/short of 5000 m²/);
  });

  it('is null off the street', () => {
    expect(shopsBlock({ ...make(60, 60), streets: [], floor: 500, params: P })).toBeNull();
  });

  describe('the parking of one block, set by the person', () => {
    const g = make(90, 80), run = (edit: ParkingEdit, floor = 900, w = 90, d = 80, corner = true) => shopsBlock({ ...make(w, d, 0, 0, corner), floor, params: P, parking: LAW, edit })!;
    const lanes = (p: ShopsPlan) => difference(p.parking, [...p.stalls, ...p.accessAisles, ...(p.loading ? [p.loading] : [])]).filter((q) => polygonArea(q) > 1);
    it('draws the number of spaces asked for, more or fewer than the rate, and says when it is fewer', () => {
      for (const spaces of [20, 45, 70]) {
        const p = run({ spaces });
        expect(p.stalls).toHaveLength(spaces);
        expect(p.floor).toBeCloseTo(900, 0);
        expect(p.accessible.length).toBeGreaterThan(0);
        expect(/fewer than the 45/.test(p.notes.join(' '))).toBe(spaces < 45);
      }
    });
    it('says how many fit where the number does not', () => {
      const p = run({ spaces: 900 });
      expect(p.editNotes.join(' ')).toBe(`The block has room for ${p.stalls.length} parking spaces, short of 900.`);
    });
    it('goes behind or beside, off the front or the side street', () => {
      const front = polygon([pt(0, 10), pt(90, 10), pt(90, 12), pt(0, 12)]), crosses = (p: ShopsPlan) => totalArea(intersection(p.parking, [front])) > 1;
      const beside = run({ place: 'beside' }, 400), behind = run({ place: 'behind' }, 400), off = run({ drive: 'front' }), side = run({ drive: 'side' });
      expect([beside.place, behind.place, off.drive, side.drive]).toEqual(['beside', 'behind', 'front', 'side']);
      expect([crosses(beside), crosses(off), crosses(side)]).toEqual([true, true, false]);
      for (const p of [beside, behind, off, side]) { expect(p.editNotes).toEqual([]); expect(lanes(p)).toHaveLength(1); }
    });
    it('keeps the rest and says so where a setting does not fit', () => {
      const p = run({ drive: 'side', spaces: 30 }, 700, 90, 80, false);
      expect(p.sideStreet).toBe(false);
      expect(p.stalls).toHaveLength(30);
      expect(p.editNotes).toEqual(['The parking cannot be reached from a side street here.']);
    });
    it('draws no parking for none', () => {
      const p = run({ spaces: 0 }, 600);
      expect([p.stalls.length, totalArea(p.parking), p.place]).toEqual([0, 0, 'none']);
      expect(p.floor).toBeCloseTo(600, 0);
    });
    it('still accounts for the whole block', async () => {
      await fc.assert(fc.property(fc.record({ spaces: fc.option(fc.integer({ min: 0, max: 200 }), { nil: undefined }), place: fc.constantFrom(undefined, 'behind' as const, 'beside' as const), drive: fc.constantFrom(undefined, 'front' as const, 'side' as const), floor: fc.double({ min: 100, max: 3000, noNaN: true }) }), (a) => {
        const p = run(a, a.floor), parts = [...p.buildings.map((b) => b.polygon), ...p.parking, ...p.walkways, ...p.yard];
        expect(totalArea(difference([g.block], parts))).toBeLessThan(1e-2);
        expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block))).toBeLessThan(1e-2);
        if (a.spaces !== undefined && !p.editNotes.length) expect(p.stalls).toHaveLength(a.spaces);
      }), { numRuns: 120 });
    });
  });
});
