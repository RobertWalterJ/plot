/**
 * Routes for the main street compete before the network is settled (SPEC 6.20), and the land of a plan is accounted for
 * in named classes (SPEC 6.21). Every site is invented.
 */
import { describe, expect, it } from 'vitest';
import { lineLength, polygon, polygonArea, pt, rect, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { landAccount } from '../../src/app/landAccount.ts';
import { curvedStreets, noStreetLand } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { computeFabric, computeRoads, noCornerLand } from '../../src/app/subdivide.ts';
import { LEFTOVER_PARK_BLOCK } from '../../src/generators/lots/index.ts';
import { relationsOf, type BlockAsk, type PlacedBlock } from '../../src/principles/blocks.ts';
import { distToLine, Layout, type CurvilinearInput, type Placed } from '../../src/principles/curvilinear.ts';
import { networkWorth } from '../../src/principles/hierarchy.ts';
import { entriesOf, mainStreets, squareMains } from '../../src/principles/mainStreets.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';

const SITE = [pt(0, 0), pt(560, 0), pt(560, 380), pt(420, 430), pt(0, 430)], KEPT = rect(168, 309.6, 392, 387);
const way = (id: string, x: number, y: number) => ({ id, at: pt(x, y), externalClass: 'collector', movement: 'full' }) as never;
const WAYS = [way('a', 250, 0), way('b', 560, 300)];
const input = (site: Polygon): CurvilinearInput => ({ site, collector: { roadClass: 'main', width: 20, minRadius: 70 }, local: { roadClass: 'local', width: 16.5, minRadius: 40 }, lotDepth: 32, maxLotDepth: 45, spacing: 80, courtLength: 80, bulbRadius: 12.5, sway: 0.1, junctionSpacing: 60, accessPoints: WAYS });

describe('routes square to the site', () => {
  const site = polygon(SITE), routes = squareMains(input({ ...site, holes: [KEPT.outer] }), 4);
  it('join the ways in with every leg along or across the edges they stand on', () => {
    expect(routes.length).toBeGreaterThan(1);
    for (const [main] of routes) {
      const p = main!.line.points;
      p.slice(1).forEach((q, i) => expect(Math.min(Math.abs(q.x - p[i]!.x), Math.abs(q.y - p[i]!.y))).toBeLessThan(1e-6));
      for (const w of [pt(250, 0), pt(560, 300)]) expect(distToLine(w, main!.shape)).toBeLessThan(1e-6);
    }
  });
  it('leave a row of lots beside land in the way', () => {
    for (const [main] of routes) for (const q of main!.shape) if (q.y > 60 && q.x < 480) expect(Math.min(...KEPT.outer.map((_, i) => distToLine(q, [KEPT.outer[i]!, KEPT.outer[(i + 1) % 4]!])))).toBeGreaterThan(30);
  });
  it('are extra: the direct routes are what they were', () => {
    const direct = mainStreets(input(site), 4);
    expect(direct.length).toBeGreaterThan(0);
    expect(direct[0]![0]!.line.points.length).toBeLessThanOrEqual(4);
  });
  it('can turn beside a place the person marked', () => {
    const at = pt(400, 150), near = squareMains(input(site), 12, [at]).map(([m]) => distToLine(at, m!.shape));
    expect(Math.min(...near)).toBeLessThan(50);
  });
});

describe('planning relationships of a set of blocks', () => {
  const block = (item: string, use: PlacedBlock['use'], p: Polygon): PlacedBlock => ({ item, use, polygon: p }), park = block('p', 'park', rect(0, 0, 80, 80));
  const read = (blocks: PlacedBlock[], asks: BlockAsk[] = []) => Object.fromEntries(relationsOf(blocks, asks, [], [{ line: [pt(-100, 100), pt(400, 100)], width: 20 }]).map((r) => [r.id, r.ok]));
  it('holds across a street, and not a block away', () => {
    expect(read([park, block('c', 'civic', rect(100, 0, 150, 80))])).toEqual({ 'civic-park': true });
    expect(read([park, block('c', 'civic', rect(200, 0, 250, 80))])).toEqual({ 'civic-park': false });
  });
  it('asks nothing of blocks that are not there', () => {
    expect(read([park])).toEqual({});
    expect(read([block('s', 'school', rect(0, 0, 90, 90))])).toEqual({});
  });
  it('reads shops by the park and on the main street, and a block near the place asked for', () => {
    const shops = block('m', 'mixed_use', rect(100, 20, 160, 90)), asks = [{ item: 'm', use: 'mixed_use', area: 4000, at: pt(400, 0) } as BlockAsk];
    expect(read([park, shops], asks)).toEqual({ 'shops-park': true, 'shops-main': true, 'asked-place': false });
  });
});

describe('the worth of a network, stopped early', () => {
  it('is the same wherever it is over the floor, and no more than the floor where it is not', () => {
    const base = input(polygon(SITE)), L = new Layout(base), street = (id: string, ...points: ReturnType<typeof pt>[]): Placed => ({ line: { id, points, roadClass: id === 'C' ? 'main' : 'local', corner: 40 }, shape: filletPolyline(points, 40), width: id === 'C' ? 20 : 16.5, bulb: null, parent: id === 'C' ? -1 : 0, side: 0 });
    L.push(street('C', pt(250, 0), pt(250, 300), pt(560, 300)));
    L.push(street('X', pt(250, 90), pt(60, 90), pt(60, 200), pt(250, 200)));
    const entries = entriesOf(base), full = networkWorth(L, entries);
    expect(Number.isFinite(full)).toBe(true);
    for (const under of [1e-3, 1, 100, 5000]) expect(networkWorth(L, entries, full - under)).toBe(full);
    for (const over of [1e-3, 1, 100, 5000]) expect(networkWorth(L, entries, full + over)).toBeLessThanOrEqual(full + over);
  });
});

describe('a main street chosen among several', () => {
  const lay = () => {
    const base = layoutStreets(SITE, [], 'curvilinear', 'hierarchy', [], { lead: 'main' }).doc, ask = { ...base, accessPoints: WAYS, openSpace: [{ id: 'k', ring: KEPT.outer, use: 'conservation', source: 'user' }] } as unknown as Doc, ids = defaultPresetIds(ask);
    const r = curvedStreets(ask, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids)), doc = { ...ask, streets: r.streets, openSpace: r.openSpace, planned: r.planned, brief: r.brief, ...(r.frame ? { frame: r.frame } : {}) } as Doc;
    const roads = computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: doc.lotMix.regular, keepOut: noCornerLand(doc), stopAt: noStreetLand(doc) } as never);
    return { r, roads, fabric: computeFabric(fabricRequest(doc, roads)) };
  };
  const { r, roads, fabric } = lay();
  it('says how many routes were compared, and what the one used leaves', () => {
    expect(r.notes.find((n) => /routes for the main street/.test(n))).toMatch(/Plot compared \d routes for the main street\. The one used leaves \d+\.\d ha with no street near, against \d+\.\d ha for the most direct one/);
  });
  it('runs square to the site where that is clearly better than the direct diagonal', () => {
    const wide = r.streets.filter((s) => s.points.some((q) => Math.hypot(q.x - 250, q.y) < 1) || s.points.some((q) => Math.hypot(q.x - 560, q.y - 300) < 1));
    expect(wide.length).toBeGreaterThan(0);
    const legs = wide.flatMap((s) => s.points.slice(1).map((q, i) => ({ l: Math.hypot(q.x - s.points[i]!.x, q.y - s.points[i]!.y), square: Math.min(Math.abs(q.x - s.points[i]!.x), Math.abs(q.y - s.points[i]!.y)) < 1 }))), all = legs.reduce((t, g) => t + g.l, 0);
    expect(legs.filter((g) => g.square).reduce((t, g) => t + g.l, 0) / all).toBeGreaterThan(0.8);
    expect(r.streets.reduce((t, s) => t + lineLength(s.points), 0)).toBeGreaterThan(1500);
  });
  it('accounts for all of the site, with nothing in two classes', () => {
    const a = landAccount(fabric), { suggested, ...classes } = a, sum = Object.values(classes).reduce((t, v) => t + v, 0) + totalArea(roads.row);
    expect(Math.abs(sum - polygonArea(polygon(SITE)))).toBeLessThan(200);
    // What could be a park or walkway is part of the land with no use yet, not a class of its own.
    expect(suggested).toBeLessThanOrEqual(a.unresolved);
    expect(a.kept).toBeGreaterThan(polygonArea(KEPT) - 1);
    expect(a.unresolved + a.pending).toBeGreaterThan(5000);
  });
  it('suggests a park on a leftover piece only while it is small, and never makes one', () => {
    const own = fabric.remnants.filter((x) => x.reason === LEFTOVER_PARK_BLOCK), large = fabric.remnants.filter((x) => !x.planned && !x.kept && polygonArea(x.polygon) > 4 * 36 ** 2);
    // Large by its size, not by the reason given for it: there are several reasons, and which applies turns on the layout.
    for (const x of own) expect(polygonArea(x.polygon)).toBeLessThanOrEqual(4 * 36 ** 2);
    for (const x of fabric.remnants.filter((x) => x.could)) expect(x.use).toBeUndefined();
    expect(landAccount(fabric).suggested).toBeCloseTo(fabric.remnants.filter((x) => x.could).reduce((s, x) => s + polygonArea(x.polygon), 0), 3);
    for (const x of large) expect(x.use).toBeUndefined();
    expect(large.length).toBeGreaterThan(0);
  });
});
