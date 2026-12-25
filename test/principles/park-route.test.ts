/** Park types by municipality, paths through parks, paths to the centre and the green route. Hand-worked synthetic cases. */
import { describe, expect, it } from 'vitest';
import { bufferLine, difference, intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { townParks } from '../../src/app/townParks.ts';
import { greenRoute } from '../../src/principles/greenRoute.ts';
import { insertMidblockConnections } from '../../src/principles/midblock.ts';
import { buildGraph, type NetLine } from '../../src/principles/network.ts';
import { walkToNearest } from '../../src/principles/densityStep.ts';
import { parkPaths } from '../../src/principles/parkPaths.ts';
import { fitArea, parkSizes, parkTypeOf } from '../../src/principles/parkTypes.ts';

const rect = (x: number, y: number, w: number, h: number) => polygon([pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)]);
const street = (id: string, ...points: Pt[]): NetLine => ({ id, points, kind: 'street', width: 20 });
const name = (town: string | null, ha: number) => parkTypeOf(townParks(town).types, ha * 10_000)?.id ?? null;

describe('park types', () => {
  it('names the same size by each municipality\'s own table', () => {
    expect([name('toronto', 2.2), name('ottawa', 2.2), name('oakville', 0.7), name('toronto', 0.7), name('ottawa', 0.7), name('brampton', 0.5)]).toEqual(['neighbourhood', 'neighbourhood', 'parkette', 'neighbourhood', 'parkette', 'urban-square']);
    // Brampton has no type between 1.2 and 10 ha.
    expect(name('brampton', 2.2)).toBeNull();
    expect(fitArea(townParks('brampton').types, 22_000)).toBe(12_000);
  });
  it('says when another municipality\'s sizes stand in', () => {
    expect(townParks('toronto').note).toBeNull();
    expect(townParks('hamilton').note).toMatch(/Hamilton were not found, so Ottawa/);
    expect(townParks(null).note).toMatch(/No municipality is chosen/);
  });
  it('makes the fewest parks that use the land and reach the site', () => {
    const q = { land: 36_000, site: 590_000, least: 4000, main: 0.6, walk: 400, wanted: 1 };
    expect(parkSizes(townParks('toronto').types, q)).toEqual([21_600, 14_400]);
    // No type in Brampton takes more than 1.2 ha here, so the land makes three.
    expect(parkSizes(townParks('brampton').types, q)).toEqual([12_000, 12_000, 12_000]);
    expect(parkSizes(townParks('toronto').types, { ...q, land: 3000 })).toEqual([]);
  });
});

describe('paths through a park', () => {
  // A 100 by 200 m park with streets on all four sides, and a street ending halfway up each long side.
  const park = rect(10, 10, 100, 200), streets = [street('s', pt(-100, 0), pt(220, 0)), street('n', pt(-100, 220), pt(220, 220)), street('w', pt(0, 0), pt(0, 220)), street('e', pt(120, 0), pt(120, 220)), street('w2', pt(-100, 110), pt(0, 110)), street('e2', pt(120, 110), pt(220, 110))];
  const r = parkPaths({ id: 'p', park, streets, width: 3, crossing: 100 });
  it('meets the streets at the corners and the street ends', () => {
    for (const p of [pt(10, 10), pt(110, 10), pt(110, 210), pt(10, 210), pt(10, 110), pt(110, 110)]) expect(Math.min(...r.entrances.map((e) => Math.hypot(e.x - p.x, e.y - p.y)))).toBeLessThan(0.01);
  });
  it('is a straight way across where the streets line up', () => {
    const walk = (lines: NetLine[]) => walkToNearest(buildGraph(lines), [pt(-50, 110)], [pt(170, 110)])[0]!;
    expect(walk(streets)).toBeCloseTo(440, 0);
    expect(walk([...streets, ...r.lines])).toBeCloseTo(220, 0);
  });
  it('paves only park land', () => { expect(totalArea(difference(r.paving, [park]))).toBeLessThan(1e-6); expect(totalArea(r.paving)).toBeLessThan(0.15 * polygonArea(park)); });
});

describe('a trail round a pond', () => {
  const pond = rect(10, 10, 100, 80), streets = [street('s', pt(-100, 0), pt(220, 0)), street('w', pt(0, 0), pt(0, 100))];
  const r = parkPaths({ id: 'pond', park: pond, streets, width: 3, crossing: 20, round: 3 });
  it('is one loop just inside the edge, joined to the streets, with nothing across the water', () => {
    expect(r.entrances.length).toBeGreaterThan(0);
    expect(totalArea(difference(r.paving, [pond]))).toBeLessThan(1e-6);
    expect(totalArea(intersection(r.paving, [rect(20, 20, 80, 60)]))).toBeLessThan(1e-6);
    // 94 by 74 m round.
    expect(r.lines[0]!.points.reduce((s, p, i, a) => s + (i ? Math.hypot(p.x - a[i - 1]!.x, p.y - a[i - 1]!.y) : 0), 0)).toBeCloseTo(336, 0);
  });
});

describe('the longest walkway', () => {
  it('can be set for deeper blocks', () => {
    const a = street('a', pt(0, 0), pt(500, 0)), b = street('b', pt(0, 120), pt(500, 120)), row = [...bufferLine(a.points, 10), ...bufferLine(b.points, 10)], q = { blocks: [rect(10, 10, 480, 100)], maxBlockLength: 200, walkwayWidth: 6, context: { row, streets: [a, b] } };
    expect(insertMidblockConnections(q).walkways).toHaveLength(0);
    expect(insertMidblockConnections({ ...q, maxRun: 120 }).walkways).toHaveLength(2);
  });
});

describe('paths to a place', () => {
  // Two long streets 70 m apart joined only at the west end; the place is on the south one, at the east end.
  const south = street('s', pt(0, 0), pt(500, 0)), north = street('n', pt(0, 90), pt(500, 90)), west = street('w', pt(0, 0), pt(0, 90)), row = [...bufferLine(south.points, 10), ...bufferLine(north.points, 10), ...bufferLine(west.points, 10)];
  const blocks = [rect(10, 10, 490, 70), rect(10, 100, 490, 40)];
  const run = (places: Pt[][]) => insertMidblockConnections({ blocks, maxBlockLength: 1000, walkwayWidth: 6, context: { row, streets: [south, north, west], places } });
  it('cuts one where it shortens the walk to it, and keeps every square metre', () => {
    const r = run([[pt(480, 0)]]);
    expect(r.walkways.map((w) => w.reason)).toContain('place-link');
    expect(Math.max(...r.walkways.map((w) => w.centreline[0]!.x))).toBeGreaterThan(250);
    expect(totalArea(r.blocks) + r.walkways.reduce((s, w) => s + totalArea(w.polygon), 0)).toBeCloseTo(totalArea(blocks), 5);
  });
  it('cuts none without a place to reach', () => { expect(run([]).walkways).toHaveLength(0); });
});

describe('the green route', () => {
  const lines = [street('a', pt(0, 0), pt(300, 0)), street('b', pt(0, 100), pt(300, 100)), street('c', pt(0, 0), pt(0, 100)), street('d', pt(300, 0), pt(300, 100)), street('far', pt(1000, 0), pt(1100, 0))];
  const stops = [{ id: 'p', label: 'Park', polygon: rect(-60, 20, 50, 60) }, { id: 'q', label: 'Pond', polygon: rect(310, 20, 50, 60) }, { id: 'gate', label: 'Gate', at: pt(150, 0) }];
  it('joins every place in one connected line and keeps off the main street', () => {
    const r = greenRoute(lines, stops, (id) => id === 'b')!;
    expect(r.joined.sort()).toEqual(['gate', 'p', 'q']);
    expect(r.length.main).toBe(0);
    // Park door (0, 50) to (0, 0), along the south street, up to the pond's door at (300, 50).
    expect(r.length.street).toBeCloseTo(400, 3);
    // The two doors, 10 m each.
    expect(r.length.path).toBeCloseTo(20, 3);
  });
  it('names a place it cannot reach', () => {
    const r = greenRoute(lines, [...stops, { id: 'x', label: 'Far park', polygon: rect(1020, 12, 50, 50) }], () => false)!;
    expect(r.missed).toEqual(['x']);
  });
});
