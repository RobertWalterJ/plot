import * as fc from 'fast-check';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bufferLine, difference, intersection, polygon, polygonArea, pt, rect, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams, parkingLevel, type ApartmentInput } from '../../src/principles/apartmentBlock.ts';
import { apartmentZones, formLimits, heightLimit, heightOf, storeysWithin } from '../../src/principles/apartmentForm.ts';
import { nearest } from '../../src/principles/mainStreet.ts';
import { boxOverlap, shopsParams } from '../../src/principles/shopsBlock.ts';
import { wasteRules } from '../../src/principles/waste.ts';
import { townhouseBlock, townhouseParams } from '../../src/principles/townhouseBlock.ts';
import { firstLevel, garageParams, openLength, rampLength } from '../../src/principles/undergroundParking.ts';
import { loadRuleset } from '../../src/rules/index.ts';

const TOWNS = ['vaughan', 'hamilton', 'clarington', 'grand-valley', 'kitchener', 'toronto'] as const, G = garageParams();
const town = (id: string | null) => (id && existsSync(`rulesets/apartment-buildings/${id}.json`) ? loadRuleset(JSON.parse(readFileSync(`rulesets/apartment-buildings/${id}.json`, 'utf8'))) : null);
const make = (w: number, d: number, lean = 0, turn = 0, corner = true, wide = 20) => {
  const r = (x: number, y: number): Pt => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)), h = wide / 2;
  return { block: polygon([r(0, h), r(w, h), r(w + lean, h + d), r(0, h + d)]), entries: [r(0, 0)], streets: [{ points: [r(-200, 0), r(w + 200, 0)], width: wide }, ...(corner ? [{ points: [r(-9, 0), r(-9, 300)], width: 18 }] : [])] };
};
const input = (g: ReturnType<typeof make>, homes: number, more: Partial<ApartmentInput> = {}): ApartmentInput => ({ ...g, homes, shops: 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.8, averageUnitArea: 70, shopShare: 0.8, ...more });
const faults = (block: Polygon, all: readonly Polygon[]) => ({ gap: totalArea(difference([block], [...all])), overlap: all.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(block) });
const over = (a: readonly Polygon[], b: readonly Polygon[]) => totalArea(intersection([...a], [...b]));
/** The true distance between two separate shapes, corner to corner where they stand diagonally. */
const apart = (a: Polygon, b: Polygon) => Math.min(...[[a, b], [b, a]].flatMap(([p, q]) => p!.outer.map((v) => nearest(v, [...q!.outer, q!.outer[0]!]))));

describe('height and form', () => {
  it('takes the height of the zone, else the width of the street up to 45 m', () => {
    expect(heightLimit(town('vaughan'), 'RM1', 20)).toMatchObject({ value: 11, basis: 'by-law' });
    expect(heightLimit(town('vaughan'), 'RM3', 20).value).toBe(48);
    expect(heightLimit(null, null, 26)).toMatchObject({ value: 26, basis: 'guideline' });
    expect(heightLimit(null, null, 60).value).toBe(45);
    // Kitchener's RES-7 has no greatest height.
    expect(heightLimit(town('kitchener'), 'RES-7', 26).basis).toBe('guideline');
    expect(storeysWithin(20, false)).toBe(6);
    expect(storeysWithin(heightOf(8, true), true)).toBe(8);
  });
  it('lists the zones of a municipality from the lowest', () => {
    expect(apartmentZones(town('vaughan'))).toEqual(['RM1', 'RM2', 'RM3']);
    expect(apartmentZones(town('hamilton'))).toEqual(['R3', 'R4', 'C5', 'TOC1', 'TOC3', 'R4a', 'C4', 'TOC4', 'D1']);
    expect(apartmentZones(null)).toEqual([]);
  });
  it('asks for a tower on a base above 20 m in Vaughan, with its own figures', () => {
    const at = (height: number) => formLimits(town('vaughan'), { zone: 'RM3', row: 26, height, portionHeight: height, homes: 100 });
    expect(at(18).tall).toBe(false);
    expect(at(21)).toMatchObject({ tall: true, wall: { value: 20 }, plate: { value: 850 }, apart: { value: 30 }, lotLine: { value: 12.5 }, plane: { value: 45 } });
  });
  it('keeps every floor over the one below, inside the yards, and towers apart and under their largest floor', () => fc.assert(fc.property(
    fc.record({ w: fc.integer({ min: 60, max: 180 }), d: fc.integer({ min: 50, max: 120 }), lean: fc.integer({ min: -8, max: 8 }), turn: fc.double({ min: 0, max: 6.2, noNaN: true }), wide: fc.constantFrom(20, 26, 36), storeys: fc.constantFrom(undefined, 5, 8, 12, 15), id: fc.constantFrom(null, ...TOWNS), homes: fc.integer({ min: 30, max: 400 }), corner: fc.boolean() }),
    (a) => {
      const g = make(a.w, a.d, a.lean, a.turn, a.corner, a.wide), t = town(a.id), p = apartmentBlock(input(g, a.homes, { town: t, below: G, ...(a.storeys ? { building: { storeys: a.storeys } } : {}) }));
      if (!p) return true;
      const f = formLimits(t, { zone: p.zone, row: a.wide, height: p.height, portionHeight: p.height, homes: a.homes }), ground = p.tiers.filter((x) => x.from === 1);
      if (ground.length !== p.buildings.length || Math.max(...p.tiers.map((x) => x.to)) !== p.storeys) return false;
      for (const x of p.tiers) {
        if (x.from === 1) continue;
        const under = p.tiers.filter((y) => y.building === x.building && y.to === x.from - 1).map((y) => y.polygon);
        if (totalArea(difference([x.polygon], under)) > 0.05) return false;
      }
      if (f.tall) {
        const towers = p.tiers.filter((x) => heightOf(x.to, false) > f.wall.value + 1e-6);
        if (towers.some((x) => polygonArea(x.polygon) > f.plate.value + 0.5)) return false;
        for (const x of towers) for (const y of towers) if (x !== y && x.from <= y.to && y.from <= x.to && apart(x.polygon, y.polygon) < f.apart.value - 0.05) return false;
        const o = g.block.outer, lines = o.map((q, i) => [q, o[(i + 1) % 4]!] as const).filter((_, i) => i === 1 || i === 2 || (i === 3 && !a.corner));
        for (const x of towers) for (const [q, r] of lines) if (over(bufferLine([q, r], f.lotLine.value - 0.05), [x.polygon]) > 0.5) return false;
      }
      // A zone's height is passed only where the person asks for more storeys than it allows.
      const height = p.checks.find((c) => c.item === 'height')!;
      return height.status === 'meets' || (!!a.storeys && a.storeys > p.storeysMost);
    },
  ), { numRuns: 60, examples: [[{ w: 60, d: 50, lean: 0, turn: 0, wide: 20, storeys: 15, id: 'hamilton', homes: 30, corner: false }], [{ w: 60, d: 68, lean: 0, turn: 0, wide: 20, storeys: 15, id: 'hamilton', homes: 141, corner: true }], [{ w: 115, d: 104, lean: -7, turn: 0, wide: 20, storeys: 8, id: null, homes: 400, corner: false }]] }), 60_000);
  it('keeps to the density, coverage and floor space ratio of the zone, and fails only a by-law', () => {
    for (const id of TOWNS) for (const homes of [40, 500]) {
      const p = apartmentBlock(input(make(120, 90), homes, { town: town(id), below: G }));
      if (p) expect(p.checks.filter((c) => c.status === 'below'), id).toEqual([]);
    }
    const tall = apartmentBlock(input(make(120, 90), 100, { town: town('clarington'), below: G, building: { storeys: 8 } }))!.checks.find((c) => c.item === 'height')!;
    expect(tall).toMatchObject({ status: 'below', basis: 'by-law', violation: { ruleId: 'apartment.height.max', required: 12 } });
    const free = apartmentBlock(input(make(120, 90), 100, { below: G, building: { storeys: 8 } }))!.checks.find((c) => c.item === 'height')!;
    expect(free).toMatchObject({ status: 'below', basis: 'guideline' });
    expect(free.violation).toBeUndefined();
  });
});

describe('underground parking', () => {
  it('measures the part of a box inside a shape as clipping does', () => fc.assert(fc.property(fc.array(fc.double({ min: 30, max: 70, noNaN: true }), { minLength: 5, maxLength: 16 }), fc.tuple(...[-60, -60].map((min) => fc.double({ min, max: 40, noNaN: true }))), fc.tuple(...[1, 1].map((min) => fc.double({ min, max: 40, noNaN: true }))), (radii, [x, y], [w, h]) => {
    const o = radii.map((r, i) => pt(r * Math.cos((2 * Math.PI * i) / radii.length), r * Math.sin((2 * Math.PI * i) / radii.length))), b = { x0: x!, x1: x! + w!, y0: y!, y1: y! + h! };
    return Math.abs(boxOverlap(b, [o]) - totalArea(intersection([rect(b.x0, b.y0, b.x1, b.y1)], [polygon(o)]))) < 1e-3;
  })));
  it('keeps room for a ramp beside the back building where none would fit', () => {
    for (const [w, d] of [[145, 85], [160, 90], [130, 85]] as const) {
      const g = make(w, d, 0, 0, false), a = { waste: wasteRules(), below: G }, below = apartmentBlock(input(g, 300, a)), surface = apartmentBlock(input(g, 300, { ...a, below: null }));
      expect(below?.garage, `${w} x ${d}`).toBeDefined();
      expect(below!.homes).toBeGreaterThan(surface!.homes * 1.3);
    }
  });
  it('takes the ramp off the parking, not off a street behind, unless that costs too many homes, and then says so', () => {
    // A street in front and a slanted one behind.
    for (const [w, d1, d2, lane] of [[140, 95, 85, true], [150, 100, 90, true], [145, 85, 80, true], [125, 95, 85, false]] as const) {
      const lean = ((d1 - d2) * 100) / w, block = polygon([pt(0, 10), pt(w, 10), pt(w, 10 + d2), pt(0, 10 + d1)]), streets = [{ points: [pt(-100, 0), pt(w + 100, 0)], width: 20 }, { points: [pt(-100, 20 + d1 + lean), pt(w + 100, 20 + d2 - lean)], width: 20 }];
      const p = apartmentBlock(input({ block, entries: [], streets }, 260, { waste: wasteRules(), below: G }))!;
      expect(p.garage, `${w}`).toBeDefined();
      expect(!p.garage!.ramp.drive || p.notes.some((n) => /^The garage ramp comes off/.test(n)), `${w}`).toBe(true);
      if (lane) expect(p.garage!.ramp.drive, `${w}`).toBeNull();
      else expect(p.notes.some((n) => /^The garage ramp comes off another street: one off the parking would cost \d+ homes\.$/.test(n)), `${w}`).toBe(true);
    }
  });
  it('gives the ramp the length its depth and slopes ask for', () => {
    const depth = firstLevel(G), s = G['ramp.slope'] / 100, t = G['ramp.transitionSlope'] / 100;
    expect(rampLength(G, depth)).toBeCloseTo(2 * G['ramp.transition'] + (depth - 2 * G['ramp.transition'] * t) / s, 6);
    expect(openLength(G)).toBeLessThan(rampLength(G, depth));
    expect(rampLength({ ...G, 'ramp.slope': 10 }, depth)).toBeGreaterThan(rampLength(G, depth));
  });
  it('accounts for the block once, holds the spaces, and keeps the ramp off everything else', () => fc.assert(fc.property(
    fc.record({ w: fc.integer({ min: 45, max: 180 }), d: fc.integer({ min: 45, max: 120 }), lean: fc.integer({ min: -8, max: 8 }), turn: fc.double({ min: 0, max: 6.2, noNaN: true }), id: fc.constantFrom(null, ...TOWNS), homes: fc.integer({ min: 10, max: 400 }), shops: fc.constantFrom(0, 400), corner: fc.boolean() }),
    (a) => {
      const g = make(a.w, a.d, a.lean, a.turn, a.corner), own = garageParams(town(a.id)), p = apartmentBlock(input(g, a.homes, { town: town(a.id), below: own, shops: a.shops }));
      if (!p) return true;
      const k = p.garage!, { gap, overlap } = faults(g.block, [...p.buildings.map((b) => b.polygon), ...p.parking, ...p.walkways, ...p.yard]);
      if (gap > 0.01 || Math.abs(overlap) > 0.01) return false;
      if (k.capacity < k.spaces || k.levels > own.levels || p.spacesNeeded !== p.surfaceNeeded + k.spaces) return false;
      const o = g.block.outer, streets = [0, ...(a.corner ? [3] : [])].map((i) => [o[i]!, o[(i + 1) % 4]!] as const);
      if (totalArea(difference(k.outline, [g.block])) > 0.05 || streets.some(([q, r]) => over(bufferLine([q, r], own['setback.street'] - 0.01), k.outline) > 0.05)) return false;
      const solid = [...p.buildings.map((b) => b.polygon), ...p.walkways, ...p.stalls, ...p.accessAisles, ...(p.loading ? [p.loading] : [])], ways = [k.ramp.open, ...(k.ramp.drive ? [k.ramp.drive] : [])];
      return over(ways, solid) < 0.05 && totalArea(difference([k.ramp.covered], k.outline)) < 0.05;
    },
  ), { numRuns: 70 }), 60_000);
  it('stays at the surface unless the person says so or the gain is large', () => {
    const g = make(100, 80), few = parkingLevel(input(g, 40), G), many = parkingLevel(input(g, 300), G);
    expect(few).toMatchObject({ below: null, more: 0 });
    expect(many.below).toBe(G);
    expect(many.more).toBeGreaterThan(20);
    expect(parkingLevel(input(g, 300, { edit: { uplift: 500 } }), G)).toMatchObject({ below: null, more: many.more });
    expect(parkingLevel(input(g, 300, { edit: { level: 'surface' } }), G).below).toBeNull();
    expect(parkingLevel(input(g, 40, { edit: { level: 'underground' } }), G).below).toBe(G);
  });
  it('lies under townhouses on a walkway, with a ramp off a lane or a street', () => {
    let drawn = 0, told = 0;
    for (const [w, d] of [[150, 141], [180, 150], [130, 141], [200, 141]] as const) {
      const g = make(w, d, 0, 0, false), p = townhouseBlock({ block: g.block, streets: g.streets, form: 'stackedTownhouse', waste: wasteRules(), corner: 9, params: townhouseParams(), underground: true, garage: G });
      if (!p?.shared?.underground) continue;
      if (!p.garage) { told++; expect(p.notes.join(' ')).toContain('no room for a garage ramp'); continue; }
      drawn++;
      const { gap, overlap } = faults(g.block, [...p.rows.map((r) => r.polygon), ...p.parking, ...p.walkways, ...p.green, ...p.yard]);
      expect(gap).toBeLessThan(0.01);
      expect(Math.abs(overlap)).toBeLessThan(0.01);
      expect(p.garage.spaces).toBe(p.shared.spaces + p.shared.visitors);
      expect(over([p.garage.ramp.open], [...p.rows.map((r) => r.polygon), ...p.walkways, ...p.stalls])).toBeLessThan(0.05);
    }
    expect(drawn + told).toBeGreaterThan(0);
    expect(drawn, `${told} without a ramp`).toBeGreaterThan(0);
  }, 60_000);
  it('draws a building at any number of storeys the person sets, and asking for more homes never gives fewer', () => {
    for (const [w, d] of [[90, 65], [120, 80]] as const) for (const storeys of [6, 12]) {
      const fit = [60, 200, 600].map((n) => apartmentBlock(input(make(w, d), n, { building: { storeys } })));
      expect(fit.every(Boolean), `${w}x${d}, ${storeys} storeys`).toBe(true);
      fit.reduce((a, b) => { expect(b!.homes).toBeGreaterThanOrEqual(a!.homes); return b; });
      // More than the block holds: the most that fits is drawn, and the shortfall is said.
      expect(fit[2]!.homes).toBeLessThan(600);
      expect(fit[2]!.notes.join(' ')).toMatch(/The block has room for|storeys drawn, not/);
    }
  }, 60_000);
});
