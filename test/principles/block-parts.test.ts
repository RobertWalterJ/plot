import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { intersection, polygon, polygonArea, pt, totalArea } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams } from '../../src/principles/apartmentBlock.ts';
import { askedOf, blockParts, cleanMix, layPart, mixReport, rowTally, type BlockMix, type MixUse } from '../../src/principles/blockParts.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { townhouseBlock, townhouseFaults, townhouseParams } from '../../src/principles/townhouseBlock.ts';

const P = townhouseParams();
const make = (length: number, depth: number, turn = 0, side = true) => {
  const r = (x: number, y: number) => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn));
  return { block: polygon([r(0, 10), r(length, 10), r(length, 10 + depth), r(0, 10 + depth)]), streets: [{ points: [r(-100, 0), r(length + 100, 0)], width: 20 }, ...(side ? [{ points: [r(-8.25, -80), r(-8.25, depth + 90)], width: 16.5 }] : [])] };
};
const flats = (streets: ReturnType<typeof make>['streets']) => (piece: ReturnType<typeof make>['block'], homes?: number) =>
  apartmentBlock({ block: piece, streets, entries: [], homes: homes ?? Math.round((polygonArea(piece) / 10_000) * 75), shops: 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.85, averageUnitArea: 75, shopShare: 0.8 })?.homes ?? null;
const run = (g: ReturnType<typeof make>, use: MixUse, mix: BlockMix) => {
  const r = blockParts({ ...g, use, mix, entries: [], params: P, flats: flats(g.streets) });
  const drawn = new Map<MixUse, { homes: number; long: number }>();
  const plans = (r?.parts ?? []).map((p) => {
    if (p.use === 'apartment') { drawn.set('apartment', { homes: flats(g.streets)(p.polygon, p.homes) ?? 0, long: 0 }); return null; }
    const plan = layPart(p, r!.front, g.streets, P);
    if (plan) for (const [u, v] of rowTally(plan, P)) { const was = drawn.get(u); drawn.set(u, { homes: v.homes + (was?.homes ?? 0), long: v.long + (was?.long ?? 0) }); }
    return plan;
  });
  const total = [...drawn.values()].reduce((s, v) => s + v.homes, 0);
  return { r, plans, drawn, total, share: (u: MixUse) => (100 * (drawn.get(u)?.homes ?? 0)) / total };
};

describe('the building mix of one block', () => {
  it('puts ordinary and stacked rows on the same lanes, in one part, near the share asked', () => {
    for (const want of [30, 50, 70]) {
      const x = run(make(120, 90), 'condo_townhouse', { basis: 'homes', parts: { condo_townhouse: 100 - want, stacked_townhouse: want } });
      expect(x.r!.parts).toHaveLength(1);
      expect(Math.abs(x.share('stacked_townhouse') - want), `${want}%`).toBeLessThan(12);
    }
  });

  it('takes a number of homes as asked, to the nearest building, and gives the rest to the block\'s own use', () => {
    const x = run(make(140, 90), 'condo_townhouse', { basis: 'count', parts: { stacked_townhouse: 24 } });
    expect(Math.abs(x.drawn.get('stacked_townhouse')!.homes - 24)).toBeLessThanOrEqual(6);
    expect(x.drawn.get('condo_townhouse')!.homes).toBeGreaterThan(0);
    const y = run(make(160, 80), 'condo_townhouse', { basis: 'count', parts: { apartment: 40 } });
    expect(y.drawn.get('apartment')!.homes).toBe(40);
    expect(y.drawn.get('condo_townhouse')!.homes).toBeGreaterThan(5);
  });

  it('puts apartments at the end on the side street, with the rows past them', () => {
    const g = make(170, 80), x = run(g, 'condo_townhouse', { basis: 'homes', parts: { condo_townhouse: 40, apartment: 60 } });
    expect(x.r!.parts.map((p) => p.use)).toEqual(['apartment', 'condo_townhouse']);
    expect(Math.abs(x.share('apartment') - 60)).toBeLessThan(6);
    expect(Math.min(...x.r!.parts[0]!.polygon.outer.map((p) => p.x))).toBeCloseTo(0, 3);
  });

  it('divides a block with a street behind it front to back, where side by side does not hold both kinds', () => {
    const g = make(70, 88, 0, false), streets = [...g.streets, { points: [pt(-100, 106.25), pt(170, 106.25)], width: 16.5 }], x = run({ ...g, streets }, 'stacked_townhouse', { basis: 'homes', parts: { apartment: 50 } });
    expect(x.drawn.get('apartment')!.homes).toBeGreaterThan(0);
    expect(x.drawn.get('stacked_townhouse')?.homes ?? 0).toBeGreaterThan(0);
    expect(Math.abs(x.r!.parts.reduce((s, p) => s + polygonArea(p.polygon), 0) - polygonArea(g.block))).toBeLessThan(1e-6);
  });

  it('covers the block exactly, with no part over another, and every row inside its own part', async () => {
    const arb = fc.record({ length: fc.double({ min: 70, max: 200, noNaN: true }), depth: fc.double({ min: 45, max: 110, noNaN: true }), turn: fc.double({ min: 0, max: 6.28, noNaN: true }), side: fc.boolean(), a: fc.integer({ min: 0, max: 5 }), b: fc.integer({ min: 0, max: 5 }), c: fc.integer({ min: 1, max: 5 }) });
    await fc.assert(fc.property(arb, (q) => {
      const g = make(q.length, q.depth, q.turn, q.side), x = run(g, 'condo_townhouse', { basis: 'homes', parts: { condo_townhouse: q.c, stacked_townhouse: q.a, back_to_back_townhouse: q.b } });
      if (!x.r) return;
      const all = x.r.parts.map((p) => p.polygon);
      expect(Math.abs(all.reduce((s, p) => s + polygonArea(p), 0) - polygonArea(g.block))).toBeLessThan(1e-6);
      all.forEach((p, i) => all.forEach((o, k) => { if (k > i) expect(totalArea(intersection([p], [o]))).toBeLessThan(1e-6); }));
      x.plans.forEach((plan, i) => {
        if (!plan) return;
        const f = townhouseFaults(all[i]!, plan);
        expect(f.gap).toBeLessThan(1e-2);
        expect(Math.abs(f.overlap)).toBeLessThan(1e-2);
        for (const r of plan.rows) { const wide = r.units.length / (r.backToBack ? 2 : 1); expect(wide).toBeGreaterThanOrEqual(P['units.rowMin']); expect(wide).toBeLessThanOrEqual(P['units.row']); }
      });
    }), { numRuns: 25 });
  });

  it('draws the plain layout where no mix is asked of the rows', () => {
    const g = make(120, 90), plain = townhouseBlock({ ...g, form: 'condoTownhouse', params: P }), own = blockParts({ ...g, use: 'condo_townhouse', mix: { basis: 'homes', parts: { condo_townhouse: 1 } }, entries: [], params: P, flats: () => null })!;
    expect(layPart(own.parts[0]!, own.front, g.streets, P)).toEqual(plain);
  });

  it('says what was asked, what was drawn and why they differ', () => {
    const mix: BlockMix = { basis: 'homes', parts: { condo_townhouse: 50, apartment: 50 } }, uses = ['condo_townhouse', 'apartment'], r = mixReport(mix, 'condo_townhouse', uses, new Map([['condo_townhouse', { homes: 20, long: 1 }]]), (u) => u, 5, 'buildings');
    expect(r.lines).toEqual([{ id: 'condo_townhouse', asked: 50, homes: 20, share: 100 }, { id: 'apartment', asked: 50, homes: 0, share: 0 }]);
    expect(r.short[0]).toContain('No room for apartment');
    expect(mixReport(mix, 'condo_townhouse', uses, new Map([['condo_townhouse', { homes: 21, long: 1 }], ['apartment', { homes: 20, long: 1 }]]), (u) => u, 5, 'buildings').short).toEqual([]);
  });

  it('reads back only a valid mix', () => {
    expect(cleanMix({ basis: 'count', parts: { a: 3.4, b: -1, c: 'x', d: 0 } })).toEqual({ basis: 'count', parts: { a: 3 } });
    expect(cleanMix({ basis: 'nonsense', parts: { a: 2.5 } })).toEqual({ basis: 'homes', parts: { a: 2.5 } });
    for (const bad of [null, 4, {}, { parts: {} }, { basis: 'homes', parts: { a: 0 } }]) expect(cleanMix(bad)).toBeUndefined();
  });
});

describe('what a mix asks for', () => {
  const uses = ['condo_townhouse', 'stacked_townhouse', 'back_to_back_townhouse', 'apartment'];
  it('leaves the rest to the block\'s own kind when the shares stop short of the whole', () => {
    expect([...askedOf({ basis: 'homes', parts: { apartment: 50 } }, 'stacked_townhouse', uses)]).toEqual([['apartment', 0.5], ['stacked_townhouse', 0.5]]);
    expect([...askedOf({ basis: 'homes', parts: { apartment: 100 } }, 'stacked_townhouse', uses)]).toEqual([['apartment', 1]]);
    expect([...askedOf({ basis: 'homes', parts: { apartment: 30, stacked_townhouse: 30 } }, 'stacked_townhouse', uses)].map(([, v]) => v)).toEqual([0.5, 0.5]);
    expect([...askedOf({ basis: 'count', parts: { apartment: 12 } }, 'stacked_townhouse', uses)]).toEqual([['apartment', 12], ['stacked_townhouse', null]]);
  });
});
