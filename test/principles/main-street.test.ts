import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { blockAsks, briefReport, plannedFrom, sanitiseBrief, sanitisePlanned, uncounted } from '../../src/app/brief.ts';
import { solverAccess } from '../../src/app/access.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { bufferLine, difference, intersection, polygon, polygonArea, pt, totalArea, union, type Pt } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { proposeStreetLayout } from '../../src/principles/hierarchy.ts';
import { mainStreetBlock, mainStreetDepth, mainStreetFaults, mainStreetOn, mainStreetParams } from '../../src/principles/mainStreet.ts';
import { findPattern, LAYOUT_DEFAULTS } from '../../src/principles/presets.ts';

const P = mainStreetParams(), DEPTH = mainStreetDepth(P);
/** A block beside a straight street along y = 0, its far side leaning, turned by an angle. */
const make = (length: number, extra: number, lean: number, turn: number, flip: boolean) => {
  const r = (x: number, y: number) => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)), h = DEPTH + extra;
  const at = flip ? length : 0;
  return { block: polygon([r(0, 10), r(length, 10), r(length + lean, 10 + h), r(0, 10 + h)]), street: [r(-100, 0), r(length + 100, 0)], junction: r(at, 0), side: [r(at + (flip ? 10 : -10), -80), r(at + (flip ? 10 : -10), 120)] as Pt[], r, h };
};
const arb = fc.record({ length: fc.double({ min: 40, max: 200, noNaN: true }), extra: fc.double({ min: 0, max: 10, noNaN: true }), lean: fc.double({ min: -6, max: 6, noNaN: true }), turn: fc.double({ min: 0, max: 6.28, noNaN: true }), flip: fc.boolean(), corner: fc.boolean() });

describe('main street block', () => {
  it('accounts for every part of the block once, with buildings inside it and clear of each other', async () => {
    await fc.assert(fc.property(arb, (a) => {
      const g = make(a.length, a.extra, a.lean, a.turn, a.flip), plan = mainStreetBlock({ ...g, others: a.corner ? [g.side] : [], params: P });
      expect(plan).not.toBeNull();
      const f = mainStreetFaults(g.block, plan!);
      expect(f.gap).toBeLessThan(1e-2);
      expect(Math.abs(f.overlap)).toBeLessThan(1e-2);
      for (const b of plan!.buildings) expect(totalArea(difference([b.polygon], [g.block]))).toBeLessThan(1e-3);
    }), { numRuns: 150 });
  });

  it('keeps the rear yard clear of buildings and parking', async () => {
    await fc.assert(fc.property(arb, (a) => {
      const g = make(a.length, a.extra, 0, a.turn, a.flip), plan = mainStreetBlock({ ...g, others: [g.side], params: P })!;
      const y = 10 + g.h, rear = polygon([g.r(0, y - P['setback.rear']), g.r(a.length, y - P['setback.rear']), g.r(a.length, y), g.r(0, y)]);
      expect(totalArea(intersection([rear], [...plan.parking, ...plan.buildings.map((b) => b.polygon)]))).toBeLessThan(1e-2);
    }), { numRuns: 60 });
  });

  it('steps down from the junction: mixed use first, then live-work', () => {
    const g = make(120, 0, 0, 0, false), plan = mainStreetBlock({ ...g, others: [g.side], params: P })!;
    const order = [...plan.buildings].sort((a, b) => a.polygon.outer[0]!.x - b.polygon.outer[0]!.x).map((b) => b.kind);
    expect(order[0]).toBe('mixed_use');
    expect(order.lastIndexOf('mixed_use')).toBeLessThan(order.indexOf('live_work'));
    expect(plan.buildings[0]!.storeys).toBe(P['storeys.corner']);
    expect(plan.built).toBeGreaterThanOrEqual(P['front.built']);
  });

  it('puts the driveway on the side street, or clear of the junction where there is none', () => {
    const g = make(120, 0, 0, 0, false), front = polygon([pt(0, 10), pt(120, 10), pt(120, 12), pt(0, 12)]);
    const corner = mainStreetBlock({ ...g, others: [g.side], params: P })!, middle = mainStreetBlock({ ...g, params: P })!;
    expect(totalArea(intersection(corner.parking, [front]))).toBe(0);
    const drive = intersection(middle.parking, [front]);
    expect(drive).toHaveLength(1);
    expect(Math.min(...drive[0]!.outer.map((q) => q.x))).toBeGreaterThanOrEqual(P['spacing.drive']);
  });
});

describe('blocks the person asked for', () => {
  const site = polygon([...SAMPLE_SUBURB_SITE]), curve = findPattern('curvilinear')!.curve!;
  const brief = sanitiseBrief([{ id: 'a', use: 'mixed_use', count: 2, area: null }, { id: 'b', use: 'apartment', count: 1, area: null }, { id: 'c', use: 'park', count: 1, area: 5000 }]);
  const lay = (style: 'hierarchy' | 'grid' | 'cluster', blocks: ReturnType<typeof blockAsks>) => proposeStreetLayout({
    site, accessPoints: solverAccess([...SAMPLE_SUBURB_ACCESS], [...SAMPLE_SUBURB_SITE]), collector: { roadClass: 'main', width: 20, minRadius: curve.minRadius.collector }, local: { roadClass: 'side', width: 16.5, minRadius: curve.minRadius.local },
    lotDepth: 30, maxLotDepth: 45, spacing: curve.spacing, courtLength: curve.courtLength, bulbRadius: 15.25, sway: curve.sway, style, junctionSpacing: LAYOUT_DEFAULTS.junctionSpacing, grid: { ...LAYOUT_DEFAULTS.grid }, cluster: { ...LAYOUT_DEFAULTS.cluster }, ...(blocks.length ? { blocks } : {}),
  });

  it.each(['hierarchy', 'grid', 'cluster'] as const)('%s: places or reports every block, off the streets and off each other', (style) => {
    const asks = blockAsks(brief), r = lay(style, asks), row = union(r.centrelines.flatMap((c) => bufferLine(filletPolyline([...c.points], c.corner ?? 0), (c.roadClass === 'main' ? 20 : 16.5) / 2)));
    const placed = r.blocks ?? [];
    expect(placed.length + (r.missed ?? []).length).toBe(asks.length);
    expect(totalArea(intersection(row, placed.map((b) => b.polygon)))).toBeLessThan(1e-2);
    expect(placed.reduce((s, b) => s + polygonArea(b.polygon), 0) - totalArea(union(placed.map((b) => b.polygon)))).toBeLessThan(1e-2);
    for (const b of placed) expect(totalArea(difference([b.polygon], [site]))).toBeLessThan(1e-2);
    // Mixed use fronts the main street.
    const main = r.centrelines.filter((c) => c.roadClass === 'main').flatMap((c) => bufferLine(filletPolyline([...c.points], c.corner ?? 0), 10.5));
    for (const b of placed.filter((x) => x.use === 'mixed_use')) expect(totalArea(intersection(main, [b.polygon]))).toBeGreaterThan(10);
    let n = 0;
    const lines = briefReport(brief, plannedFrom(placed, () => `p${n++}`));
    expect(lines.reduce((s, l) => s + l.placed, 0)).toBe(placed.length);
  }, 60000);

  it('reports what cannot fit and what has no size, and drops bad saved data', () => {
    const report = briefReport(sanitiseBrief([{ id: 'x', use: 'stormwater', count: 1 }, { id: 'y', use: 'school', count: 1 }]), []);
    expect(report.map((l) => l.short)).toEqual(['Give a size.', '1 of 1 not placed.']);
    expect(sanitiseBrief([{ id: 'x', use: 'casino', count: 1 }, null, 3])).toEqual([]);
    expect(sanitisePlanned([{ id: 'x', item: 'y', use: 'park', ring: [{ x: 0, y: 0 }] }])).toEqual([]);
    // Homes are counted from the layout or the size of a block where the person gives no figures; students are not.
    expect(uncounted(brief)).toEqual([]);
    expect(uncounted([{ id: 't', use: 'condo_townhouse', count: 1, area: null }, { id: 's', use: 'school', count: 1, area: null }]).map((b) => b.use)).toEqual(['school']);
  });
});

describe('a block that runs out to a point at the junction', () => {
  it('has its shops where the first building fits, not nowhere', () => {
    const block = polygon([pt(0, 10), pt(130, 10), pt(130, 70), pt(75, 70)]), plan = mainStreetOn(block, [{ points: [pt(-50, 0), pt(200, 0)], width: 20 }], [pt(-20, 0)], mainStreetParams());
    expect(plan!.shops).toBeGreaterThan(0);
    const faults = mainStreetFaults(block, plan!);
    expect(faults.gap).toBeLessThan(0.01);
    expect(Math.abs(faults.overlap)).toBeLessThan(0.01);
  });
});

describe('a street side that bends', () => {
  // An invented block 120 m long, its street side set back 3 m past a short piece that lies nearer the street.
  const bent = (short: number) => polygon([pt(0, 13), pt(120 - short - 6, 13), pt(120 - short, 10), pt(120, 10), pt(120, 10 + DEPTH + 30), pt(0, 10 + DEPTH + 30)]);
  const on = (short: number) => mainStreetOn(bent(short), [{ points: [pt(-100, 0), pt(220, 0)], width: 24 }], [pt(0, 0)], P);
  it('is not laid out from its one short straight piece', () => expect(on(9)).toBeNull());
  it('is laid out where the straight piece is most of it', () => expect(on(90)!.buildings.length).toBeGreaterThan(3));
});

describe('a block that touches a wider street round its corner', () => {
  // An invented block 140 m along one street, cut across at the corner where it comes near a wider one for 9 m.
  const block = polygon([pt(9, 10), pt(140, 10), pt(140, 10 + DEPTH + 30), pt(15, 10 + DEPTH + 30), pt(15, 25), pt(0, 19), pt(0, 10)]);
  it('fronts the street it lies along', () => {
    const plan = mainStreetOn(block, [{ points: [pt(-100, 0), pt(240, 0)], width: 20 }, { points: [pt(-15, -100), pt(-15, 200)], width: 30 }], [pt(0, 0)], P)!;
    expect(plan.buildings.length).toBeGreaterThan(3);
    const ys = plan.buildings.flatMap((b) => (b as unknown as { polygon: { outer: { x: number; y: number }[] } }).polygon.outer.map((p) => p.x));
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(80);
  });
});
