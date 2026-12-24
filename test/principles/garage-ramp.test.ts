/** Garage ramps: straight, quarter turn, half turn and circle. Sites are synthetic. */
import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanParking } from '../../src/app/brief.ts';
import { difference, intersection, pointInPolygon, polygonArea, polygon, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams } from '../../src/principles/apartmentBlock.ts';
import { drawRamp, firstLevel, garageParams, rampChecks, rampMarks, rampNotes, rampLegs, rampLength, RAMP_SHAPES, type GarageParams, type Ramp, type RampShape } from '../../src/principles/garageRamp.ts';
import { worstChecks } from '../../src/principles/limits.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { planGarage } from '../../src/principles/undergroundParking.ts';
import { wasteRules } from '../../src/principles/waste.ts';
import { loadRuleset } from '../../src/rules/index.ts';

const town = (id: string) => loadRuleset(JSON.parse(readFileSync(`rulesets/apartment-buildings/${id}.json`, 'utf8')));
const G = garageParams(), K = garageParams(town('kitchener')), CURVED = RAMP_SHAPES.filter((s) => s !== 'straight');
const asRamp = (p: GarageParams, shape: RampShape, slope = p['curve.slope']): Ramp => { const { probeOpen: _a, probeCovered: _b, ...r } = drawRamp(p, shape, rampLegs(p, firstLevel(p), shape, slope)!, 1); return { ...r, drive: null, at: pt(0, 0), down: pt(1, 0) }; };
const wide = (g: Polygon[]) => { const x = g.flatMap((q) => q.outer.map((c) => c.x)), y = g.flatMap((q) => q.outer.map((c) => c.y)); return [Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)] as const; };
const lot = (w: number, d: number, corner = false) => ({ block: polygon([pt(0, 10), pt(w, 10), pt(w, 10 + d), pt(0, 10 + d)]), entries: [pt(0, 0)], streets: [{ points: [pt(-200, 0), pt(w + 200, 0)], width: 20 }, ...(corner ? [{ points: [pt(-9, 0), pt(-9, 300)], width: 18 }] : [])] });
const flats = (g: ReturnType<typeof lot>, homes: number, below: GarageParams, storeys?: number) => apartmentBlock({ ...g, homes, shops: 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.8, averageUnitArea: 70, shopShare: 0.8, waste: wasteRules(), below, ...(storeys ? { building: { storeys } } : {}) });

describe('the length and slope of a garage ramp', () => {
  it('matches the worked figures for a 3.5 m drop with 3.65 m ends at half the slope', () => {
    const p = { ...G, 'ramp.transition': 3.65, 'ramp.transitionSlope': 7.5 };
    expect(rampLength(p, 3.5)).toBeCloseTo(27, 1);
    expect(rampLength(p, 3.5, 'quarter')).toBeCloseTo(30.1, 1);
    expect(rampLength(p, 3.5, 'half')).toBeCloseTo(33.3, 1);
  });
  it('drops to the first level whatever its shape, no steeper than the inside lane allows', () => fc.assert(fc.property(
    fc.constantFrom(...RAMP_SHAPES), fc.constantFrom(G, K), fc.double({ min: 8, max: 15, noNaN: true }), fc.constantFrom(0, 0.5, 1),
    (shape, p, inside, before) => {
      const legs = rampLegs(p, firstLevel(p), shape, inside, before);
      if (!legs) return shape === 'circle';
      const mid = p['curve.radius'] - (p['curve.median'] + p['curve.inside']) / 2;
      return Math.abs(legs.reduce((s, l) => s + l.length * l.slope, 0) - firstLevel(p)) < 1e-9 && legs.every((l) => l.slope <= p['ramp.slope'] / 100 + 1e-9 && (!l.turn || (100 * l.slope * p['curve.radius']) / mid <= inside + 1e-9));
    },
  )));
  it('measures the inside lane: 15% there is 11% on the centre line', () => {
    const c = asRamp(G, 'quarter').curve!;
    expect(c.insideSlope).toBeCloseTo(15, 6);
    expect(c.slope).toBeCloseTo(11, 6);
  });
});

describe('the shape of a garage ramp', () => {
  it('is 7.5 m wide on the curve and 6.1 m on the straight, walls apart, with no gap where the cover starts', () => {
    for (const p of [G, K]) for (const shape of RAMP_SHAPES) {
      const r = asRamp(p, shape), walls = 2 * p['ramp.wall'], both = totalArea([r.open, r.covered]);
      expect(polygonArea(r.covered), shape).toBeGreaterThan(5);
      if (shape === 'straight') expect(both).toBeCloseTo((r.length + 1) * (p['ramp.width'] + walls), 3);
      if (shape !== 'circle') expect(totalArea(intersection([r.open], [r.covered]))).toBeLessThan(0.01);
      expect(r.open.holes).toHaveLength(0);
    }
    const c = G['curve.radius'] + G['curve.outside'] + G['ramp.wall'], [, tall] = wide([asRamp(G, 'half').open, asRamp(G, 'half').covered]);
    // A half turn is two outside radii across; a circle is the same, and 22 m without its walls.
    expect(tall).toBeCloseTo(2 * c, 1);
    expect(wide([asRamp(G, 'circle').open])[1]).toBeCloseTo(22 + 2 * G['ramp.wall'], 1);
  });
  it('turns a circle only where there is headroom under its own start', () => {
    expect(rampLegs(G, firstLevel(G), 'circle')).not.toBeNull();
    expect(rampLegs(G, 2.5, 'circle')).toBeNull();
  });
  it('marks a lane each way on the open part, with cars keeping right', () => {
    for (const shape of RAMP_SHAPES) {
      const r = asRamp(G, shape), { lanes: [down, up], centre } = rampMarks(r), long = (l: Pt[]) => l.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - l[i]!.x, q.y - l[i]!.y), 0);
      expect(long(centre), shape).toBeCloseTo(r.openTo, 1);
      for (const l of [down, up]) for (const q of [...l.line, l.at]) expect(pointInPolygon(q, r.open), shape).toBe(true);
      // The ramp starts along x, so the lane down is on the right, below the centre line, and is driven away from the top.
      expect(down.at.y).toBeLessThan(0); expect(down.word).toBe('DN');
      expect(up.line.at(-1)!.y).toBeGreaterThan(0); expect(up.word).toBe('UP');
      expect(Math.hypot(up.line.at(-1)!.x, up.line.at(-1)!.y)).toBeLessThan(Math.hypot(up.line[0]!.x, up.line[0]!.y) + (shape === 'circle' ? 99 : 0));
    }
  });
  it('gives the slope of each stretch, and they add up to the depth', () => {
    for (const shape of RAMP_SHAPES) {
      const r = asRamp(G, shape);
      expect(r.grades[0]!.from).toBe(0); expect(r.grades.at(-1)!.to).toBeCloseTo(r.length, 6);
      expect(r.grades.reduce((s, g) => s + ((g.to - g.from) * g.slope) / 100, 0), shape).toBeCloseTo(r.depth, 6);
      expect(r.depth).toBeCloseTo(firstLevel(G), 6);
      expect(rampNotes(r).some((t) => t.startsWith('CURVE'))).toBe(shape !== 'straight');
    }
  });
});

describe('what a garage ramp is held against', () => {
  const level = (r: Ramp, p: GarageParams, item: string) => rampChecks(r, p).find((c) => c.item === item)?.level;
  it('warns above 12% in the inside lane and stops above 15%', () => {
    expect(level(asRamp(G, 'half', 12), G, 'inside')).toBe('fine');
    expect(level(asRamp(G, 'quarter', 14), G, 'inside')).toBe('warn');
    const r = asRamp(G, 'quarter');
    expect(level({ ...r, curve: { ...r.curve!, insideSlope: 20.5 } }, G, 'inside')).toBe('stop');
  });
  it('warns under a 7.5 m radius and stops under 6 m', () => {
    const r = asRamp(G, 'quarter'), at = (radius: number) => level({ ...r, curve: { ...r.curve!, radius } }, G, 'radius');
    expect([at(7.5), at(7), at(5.9)]).toEqual(['fine', 'warn', 'stop']);
  });
  it('says whose figure each one is, and that none was found for a municipality without its own', () => {
    const text = (p: GarageParams) => rampChecks(asRamp(p, 'quarter'), p).find((c) => c.item === 'radius')!;
    expect(text(G)).toMatchObject({ basis: 'example' });
    expect(text(G).source).toContain('Toronto staff');
    expect(text(garageParams(town('vaughan'))).text).toContain('City of Vaughan: not found');
    for (const p of [G, K, garageParams(town('toronto'))]) expect(text(p).text).not.toContain('not found');
    expect(text(K).source).toContain('Kitchener');
  });
  it('leaves the turning path untested, on every ramp', () => {
    for (const s of CURVED) expect(level(asRamp(G, s), G, 'turning')).toBe('ask');
    expect(level(asRamp(G, 'straight'), G, 'turning')).toBe('ask');
  });
  it('keeps the worst result where a block has several garages', () => {
    const fine = rampChecks(asRamp(G, 'quarter', 12), G), warn = rampChecks(asRamp(G, 'quarter', 14), G), all = worstChecks([fine, warn]);
    expect(all).toHaveLength(fine.length);
    expect(all.find((c) => c.item === 'inside')!.level).toBe('warn');
  });
});

describe('where a garage ramp goes', () => {
  it('turns where no straight ramp fits', () => {
    const p = flats(lot(80, 60), 300, G, 5);
    expect(p?.garage?.ramp.shape).toBe('quarter');
    expect(p!.garage!.ramp.curve!.insideSlope).toBeLessThanOrEqual(12 + 1e-6);
  });
  it('lays the surface parking out around the ramp', () => {
    const p = flats(lot(144, 78, true), 300, G, 7)!;
    expect(p.garage).toBeDefined();
    expect(p.stalls.length).toBeGreaterThanOrEqual(p.surfaceNeeded);
    expect(totalArea(intersection([p.garage!.ramp.open], p.stalls))).toBeLessThan(0.05);
  });
  it('draws the shape asked for, or says there is no room and draws another', () => {
    for (const shape of RAMP_SHAPES) expect(flats(lot(160, 100, true), 300, garageParams(null, shape))!.garage!.ramp.shape, shape).toBe(shape);
    const p = flats(lot(80, 60), 300, garageParams(null, 'circle'), 5)!.garage!;
    if (p.ramp.shape !== 'circle') expect(p.checks.find((c) => c.item === 'shape')).toMatchObject({ level: 'warn' });
  });
  it('keeps the open part on free land and the covered part inside the garage, for every shape and any turn of the land', () => fc.assert(fc.property(
    fc.constantFrom(...RAMP_SHAPES), fc.integer({ min: 45, max: 90 }), fc.integer({ min: 40, max: 80 }), fc.double({ min: 0, max: 6.2, noNaN: true }), fc.integer({ min: 20, max: 200 }),
    (shape, w, d, a, spaces) => {
      const r = (x: number, y: number) => pt(x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)), box = (x0: number, y0: number, x1: number, y1: number) => polygon([r(x0, y0), r(x1, y0), r(x1, y1), r(x0, y1)]);
      const block = box(0, 0, w, d), lane = box(0, 0, 7, d), free = box(7, 2, w - 3, d - 3), g = planGarage({ block, streets: [{ points: [r(-50, -10), r(w + 50, -10)], width: 20 }], frame: { a: r(0, 0), u: r(1, 0), n: r(0, 1) }, lanes: [lane], free: [free], under: r(w / 2, d / 2), spaces, params: garageParams(null, shape) });
      if (!g) return true;
      return totalArea(difference([g.ramp.open], [free])) < 0.05 && totalArea(difference([g.ramp.covered], g.outline)) < 0.05 && totalArea(difference(g.outline, [block])) < 0.05 && g.checks.every((c) => c.level !== 'stop');
    },
  ), { numRuns: 80 }), 30_000);
  it('keeps the choice when a plan is saved, and drops one it does not know', () => {
    expect(cleanParking({ ramp: 'half' })).toEqual({ ramp: 'half' });
    expect(cleanParking({ ramp: 'spiral' })).toBeUndefined();
  });
});
