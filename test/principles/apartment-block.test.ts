import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams } from '../../src/principles/apartmentBlock.ts';
import { nearest } from '../../src/principles/mainStreet.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';

const P = apartmentParams(), DESIGN = { efficiency: 0.8, averageUnitArea: 70, shopShare: 0.8 };
const make = (w: number, d: number, lean = 0, turn = 0, corner = true) => {
  const r = (x: number, y: number): Pt => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn));
  return { block: polygon([r(0, 10), r(w, 10), r(w + lean, 10 + d), r(0, 10 + d)]), entries: [r(0, 0)], streets: [{ points: [r(-200, 0), r(w + 200, 0)], width: 20 }, ...(corner ? [{ points: [r(-9, 0), r(-9, 300)], width: 18 }] : [])] };
};
const lay = (w: number, d: number, homes: number, shops = 0) => apartmentBlock({ ...make(w, d), homes, shops, params: P, shopsParams: shopsParams(), ...DESIGN });
const long = (b: { outer: readonly Pt[] }) => Math.max(...b.outer.map((q, i) => Math.hypot(q.x - b.outer[(i + 1) % 4]!.x, q.y - b.outer[(i + 1) % 4]!.y)));

describe('apartment block', () => {
  it('accounts for the block once, parks its homes and keeps buildings apart and off the neighbours', async () => {
    await fc.assert(fc.property(
      fc.record({ w: fc.double({ min: 40, max: 190, noNaN: true }), d: fc.double({ min: 40, max: 110, noNaN: true }), lean: fc.double({ min: -8, max: 8, noNaN: true }), turn: fc.double({ min: 0, max: 6.2, noNaN: true }), homes: fc.integer({ min: 8, max: 260 }), shops: fc.constantFrom(0, 0, 300, 900), corner: fc.boolean() }),
      (a) => {
        const g = make(a.w, a.d, a.lean, a.turn, a.corner), p = apartmentBlock({ ...g, homes: a.homes, shops: a.shops, params: P, shopsParams: shopsParams(), ...DESIGN });
        if (!p) return;
        const parts = [...p.buildings.map((b) => b.polygon), ...p.parking, ...p.walkways, ...p.yard];
        expect(totalArea(difference([g.block], parts))).toBeLessThan(1e-2);
        expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block))).toBeLessThan(1e-2);
        expect(p.stalls.length).toBeGreaterThanOrEqual(p.spacesNeeded);
        expect(p.homes).toBeLessThanOrEqual(a.homes);
        expect(p.shops).toBeLessThanOrEqual(a.shops + 0.01);
        // The homes and the shops fit in the floor drawn.
        const floor = p.buildings.reduce((s, b) => s + polygonArea(b.polygon), 0) * p.storeys;
        expect((p.homes * DESIGN.averageUnitArea) / DESIGN.efficiency + p.shops / DESIGN.shopShare).toBeLessThanOrEqual(floor + 0.1);
        for (const b of p.buildings) expect(long(b.polygon)).toBeLessThanOrEqual(P['length.most'] + 1e-3);
        p.buildings.forEach((b, i) => p.buildings.slice(i + 1).forEach((c) => { for (const q of b.polygon.outer) expect(nearest(q, [...c.polygon.outer, c.polygon.outer[0]!])).toBeGreaterThan(P['distance.buildings'] - 1e-2); }));
        // Sides with no street: the far one, the back one, and the near one where there is no side street.
        const o = g.block.outer, streets = g.streets.map((s) => s.points);
        o.forEach((q, i) => { const r = o[(i + 1) % o.length]!, m = pt((q.x + r.x) / 2, (q.y + r.y) / 2); if (streets.some((s) => nearest(m, s) < 12)) return; for (const b of p.buildings) for (const c of b.polygon.outer) expect(nearest(c, [q, r])).toBeGreaterThan(P['setback.houses'] - 0.02); });
      }), { numRuns: 200 });
  }, 60_000);

  it('keeps the whole distance to a neighbour whose lot line leans', () => {
    const g = make(40, 61.4996555, -2.961738534905113), p = apartmentBlock({ ...g, homes: 8, shops: 900, params: P, shopsParams: shopsParams(), ...DESIGN })!, [, b, c] = g.block.outer;
    for (const x of p.buildings) for (const q of x.polygon.outer) expect(nearest(q, [b!, c!])).toBeGreaterThan(P['setback.houses'] - 0.012);
  });

  it('starts low and rises only where the homes do not fit', () => {
    expect(lay(80, 75, 45)!.storeys).toBe(4);
    expect(lay(80, 75, 45)!.homes).toBe(45);
    expect(lay(80, 75, 400)!.notes.join(' ')).toMatch(/room for \d+ homes with surface parking, short of 400/);
  });

  it('has shops only where asked, on the ground floor at the junction, with their own spaces', () => {
    const none = lay(90, 80, 45)!, some = lay(90, 80, 45, 400)!;
    expect(none.shops).toBe(0);
    expect(none.buildings.some((b) => b.front)).toBe(false);
    expect(some.shops).toBeCloseTo(400, 0);
    expect(some.homes).toBe(45);
    expect(some.spacesNeeded).toBe(Math.ceil(45 * P['parking.home'] + 20));
    expect(Math.min(...some.buildings[0]!.front!.outer.map((q) => q.x))).toBeCloseTo(Math.min(...some.buildings[0]!.polygon.outer.map((q) => q.x)), 3);
  });
});
