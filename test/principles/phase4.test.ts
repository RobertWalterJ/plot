import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { difference, intersection, polygon, polygonArea, pt, rect, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import type { Typology } from '../../src/generators/lots/index.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { buildGraph, distanceTo, distancesFrom, intersections, snapToGraph, type NetLine } from '../../src/principles/network.ts';
import { blockFaces, insertMidblockConnections } from '../../src/principles/midblock.ts';
import { blendMix, gradientT, todGradient } from '../../src/principles/tod.ts';
import { clusterOpenSpace } from '../../src/principles/openspace.ts';
import { proposeGrid } from '../../src/principles/streets.ts';
import { directness, intersectionDensity, shareWithin, walkshed } from '../../src/principles/metrics.ts';
import { patternLayout } from '../../src/principles/layout.ts';
import { findPattern, PATTERN_PRESETS } from '../../src/principles/presets.ts';
import { readJson } from '../helpers.ts';

const noOverlap = (ps: readonly Polygon[]) => {
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) expect(totalArea(intersection([ps[i]!], [ps[j]!]))).toBeLessThan(1e-6);
};

describe('pedestrian network', () => {
  // A plus sign of streets with a walkway ending on the east arm.
  const lines: NetLine[] = [
    { id: 'EW', points: [pt(0, 50), pt(100, 50)], kind: 'street' },
    { id: 'NS', points: [pt(50, 0), pt(50, 100)], kind: 'street' },
    { id: 'W', points: [pt(80, 50), pt(80, 90)], kind: 'walkway' },
  ];
  const g = buildGraph(lines);

  it('splits lines at crossings and T-junctions', () => {
    expect(intersections(g)).toBe(2); // the crossing and the walkway's T
    expect(g.edges.reduce((s, e) => s + e.len, 0)).toBeCloseTo(240, 9);
  });

  it('measures walking distance along the network, not straight line', () => {
    const o = snapToGraph(g, pt(0, 50))!;
    const d = distancesFrom(g, o);
    const top = snapToGraph(g, pt(50, 100))!;
    expect(distanceTo(g, d, top, o)).toBeCloseTo(100, 9); // 50 east, 50 north
    const end = snapToGraph(g, pt(80, 90))!;
    expect(distanceTo(g, d, end, o)).toBeCloseTo(120, 9);
  });

  it('adds the walk from a point off the network to its nearest edge', () => {
    const o = snapToGraph(g, pt(10, 40))!;
    expect(o.offset).toBeCloseTo(10, 9);
    const d = distancesFrom(g, o);
    const dest = snapToGraph(g, pt(30, 50))!;
    expect(distanceTo(g, d, dest, o)).toBeCloseTo(30, 9); // 10 to the street, 20 along it
  });
});

describe('mid-block connections', () => {
  it('cuts a long block until every face fits, losing no area', () => {
    const block = rect(0, 0, 400, 70);
    const r = insertMidblockConnections({ blocks: [block], maxBlockLength: 150, walkwayWidth: 6 });
    expect(r.metrics.maxBlockLength).toBe(400);
    expect(r.metrics.percentCompliant).toBe(100);
    expect(r.walkways.length).toBe(2);
    expect(r.blocks.length).toBe(3);
    const all = [...r.blocks, ...r.walkways.flatMap((w) => w.polygon)];
    expect(totalArea(all)).toBeCloseTo(polygonArea(block), 6);
    noOverlap(all);
    expect(r.lines.every((l) => l.kind === 'walkway')).toBe(true);
  });

  it('splits a long face into as few even parts as fit, and never cuts one that no walkway can cross to somewhere', () => {
    // Two rows of lots between two streets: 400 m at most 150 m apart needs two walkways, not three.
    const block = rect(0, 0, 400, 70), row = [rect(0, -16, 400, 0), rect(0, 70, 400, 86)];
    const r = insertMidblockConnections({ blocks: [block], maxBlockLength: 150, walkwayWidth: 6, context: { row } });
    expect(r.walkways.map((w) => w.reason)).toEqual(['block-length', 'block-length']);
    expect(r.metrics.percentCompliant).toBe(100);
    expect(r.from).toEqual([0, 0, 0]);
    // The same block with bare site behind it: a walkway would end at a fence.
    const back = insertMidblockConnections({ blocks: [block], maxBlockLength: 150, walkwayWidth: 6, context: { row: [row[0]!] } });
    expect(back.walkways).toEqual([]);
    expect(back.unsplit).toBe(1);
    // With a park behind it, it leads somewhere.
    expect(insertMidblockConnections({ blocks: [block], maxBlockLength: 150, walkwayWidth: 6, context: { row: [row[0]!], parks: [row[1]!] } }).walkways).toHaveLength(2);
  });

  it('joins a pedestrian access point to the nearest street, and says when it cannot', () => {
    const block = rect(0, 0, 120, 40), row = [rect(0, -16, 120, 0)], streets: NetLine[] = [{ id: 'S', points: [pt(0, -8), pt(120, -8)], kind: 'street' }];
    const r = insertMidblockConnections({ blocks: [block], maxBlockLength: 500, walkwayWidth: 6, context: { row, streets, entries: [pt(60, 40)] } });
    expect(r.walkways.map((w) => w.reason)).toEqual(['entry']);
    expect(r.unjoined).toEqual([]);
    // Its line runs on to the street centreline, so the walk is on the network.
    const g = buildGraph([...streets, ...r.lines]), o = snapToGraph(g, pt(60, 40))!;
    expect(distanceTo(g, distancesFrom(g, o), snapToGraph(g, pt(0, -8))!, o)).toBeCloseTo(108, 4);
    expect(insertMidblockConnections({ blocks: [block], maxBlockLength: 500, walkwayWidth: 6, context: { row: [], entries: [pt(60, 40)] } }).unjoined).toHaveLength(1);
  });

  it('links two court ends where the walk round is long, once, and not where it is short', () => {
    const rules = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
    const run = (length: number) => {
      const site = polygon([pt(0, 0), pt(260, 0), pt(260, length + 60), pt(0, length + 60)]);
      const cls = 'minor-local', court = (id: string, x: number): Centreline => ({ id, points: [pt(x, 10), pt(x, length)], roadClass: cls, culDeSac: true });
      const roads = generateRoads({ site, rules, centrelines: [{ id: 'M', points: [pt(0, 10), pt(260, 10)], roadClass: cls }, court('A', 90), court('B', 170)] });
      return { roads, r: insertMidblockConnections({ blocks: roads.blocks, maxBlockLength: 0, walkwayWidth: 5, context: { row: roads.row, streets: roads.roads.map((s) => ({ id: s.id, points: [...s.centreline], kind: 'street' as const })), courtEnds: roads.bulbs.map((b) => ({ at: b.centre, radius: b.streetLineRadius })) } }) };
    };
    const far = run(160), near = run(80);
    expect(far.r.walkways.map((w) => w.reason)).toEqual(['court-link']);
    expect(near.r.walkways).toEqual([]);
    const all = [...far.r.blocks, ...far.r.walkways.flatMap((w) => w.polygon)];
    expect(totalArea(all)).toBeCloseTo(totalArea(far.roads.blocks), 4);
    noOverlap(all);
  });

  it('leaves blocks that already fit alone', () => {
    const r = insertMidblockConnections({ blocks: [rect(0, 0, 120, 60)], maxBlockLength: 150, walkwayWidth: 6 });
    expect(r.walkways).toHaveLength(0);
    expect(blockFaces(rect(0, 0, 120, 60))).toHaveLength(4);
  });

  it('property: blocks and walkways partition the original block', async () => {
    await fc.assert(fc.property(
      fc.integer({ min: 160, max: 600 }), fc.integer({ min: 40, max: 90 }), fc.integer({ min: 0, max: 30 }),
      (w, h, skew) => {
        const b = polygon([pt(0, 0), pt(w, 0), pt(w + skew, h), pt(skew, h)]);
        const r = insertMidblockConnections({ blocks: [b], maxBlockLength: 150, walkwayWidth: 5 });
        const all = [...r.blocks, ...r.walkways.flatMap((x) => x.polygon)];
        expect(Math.abs(totalArea(all) - polygonArea(b))).toBeLessThan(1e-6 * polygonArea(b));
        expect(totalArea(difference([b], all))).toBeLessThan(1e-6);
        expect(r.metrics.percentCompliant).toBe(100);
      },
    ), { numRuns: 25 });
  });
});

describe('TOD gradient', () => {
  it('blends mixes and normalises', () => {
    const m = blendMix({ town: 90, semi: 10 }, { detached: 60, semi: 30, town: 10 }, 0.5);
    expect(Object.values(m).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 12);
    expect(m.town).toBeCloseTo(50 / 100, 12);
    expect(gradientT(100, 250, 800)).toBe(0);
    expect(gradientT(525, 250, 800)).toBeCloseTo(0.5, 12);
    expect(gradientT(Infinity, 250, 800)).toBe(1);
  });
});

describe('cluster open space', () => {
  it('sets aside the target share, cutting the last block to the exact area', () => {
    const blocks = [rect(0, 0, 100, 60), rect(120, 0, 220, 60), rect(240, 0, 340, 60)];
    const siteArea = 340 * 60;
    const r = clusterOpenSpace({ blocks, siteArea, targetShare: 0.3 });
    expect(r.share).toBeCloseTo(0.3, 6);
    const all = [...r.openSpace, ...r.blocks];
    expect(totalArea(all)).toBeCloseTo(totalArea(blocks), 3);
    noOverlap(all);
    // The middle block is nearest the centre, so the open space starts there.
    expect(totalArea(intersection(r.openSpace, [blocks[1]!]))).toBeGreaterThan(0);
  });
});

describe('assisted street grid', () => {
  it('proposes centrelines that end on the site edge', () => {
    const site = polygon([pt(0, 0), pt(300, 0), pt(340, 180), pt(40, 220)]);
    const lines = proposeGrid({ site, spacing: [100, 80], roadClass: 'local' });
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
    const rules = loadRuleset(readJson('rulesets/example/road-classes.json'));
    const roads = generateRoads({ site, centrelines: lines, rules });
    expect(roads.blocks.length).toBeGreaterThanOrEqual(6);
    expect(roads.metrics.roadArea + roads.metrics.blockArea + totalArea(roads.remnants)).toBeCloseTo(roads.metrics.siteArea, 2);
  });
});

describe('pattern presets', () => {
  it('load with the fields the layout needs', () => {
    expect(PATTERN_PRESETS.map((p) => p.id)).toEqual(['conventional', 'compact', 'cluster', 'tod', 'curvilinear', 'crescent']);
    for (const p of PATTERN_PRESETS) expect(Object.values(p.mix).reduce((s, v) => s + v, 0)).toBe(100);
    expect(findPattern('tod')!.tod!.coreDistance).toBeLessThan(findPattern('tod')!.tod!.edgeDistance);
  });
});

// Phase 4 acceptance: toggling the TOD preset with a station point changes the
// density distribution, and the walkshed metric updates.
describe('Phase 4 acceptance: TOD preset on the 10 ha parcel', () => {
  const rules = combineRulesets(
    loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')),
    loadRuleset(readJson('rulesets/toronto-569-2013/apartment-zones.json')),
    loadRuleset(readJson('rulesets/example/road-classes.json')),
  );
  const fx = readJson('fixtures/subdivision-10ha.json') as { site: number[][]; centrelines: { id: string; roadClass: string; points: number[][] }[] };
  const site = polygon(fx.site.map(([x, y]) => pt(x!, y!)));
  const centrelines: Centreline[] = fx.centrelines.map((c) => ({ ...c, points: c.points.map(([x, y]) => pt(x!, y!)) }));
  const roads = generateRoads({ site, centrelines, rules });
  const network: NetLine[] = roads.roads.map((r) => ({ id: r.id, points: r.centreline, kind: 'street' }));
  const preset = findPattern('tod')!;
  const typologies: Typology[] = [
    { id: 'detached', kind: 'detached', zone: 'RD', share: preset.mix.detached! },
    { id: 'semi', kind: 'semi-detached', zone: 'RS', share: preset.mix.semi! },
    { id: 'town', kind: 'townhouse', zone: 'RT', share: preset.mix.town!, unitsPerRow: { min: 3, max: 6 }, individualDriveway: true },
  ];
  const base = { blocks: roads.blocks, row: roads.row, typologies, mixBasis: 'units' as const, rules, mode: 'as-of-right' as const, network, walkshedRadii: preset.metrics.walkshedRadii };
  const massing = { design: { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 } };
  const station = pt(0, 0);
  const tod = { station, ...preset.tod! };

  const off = patternLayout(base);
  const on = patternLayout({ ...base, tod, massing });

  it('without the TOD preset, every block takes the base mix', () => {
    expect(off.gradient).toBeNull();
    expect(off.massings).toHaveLength(0);
  });

  it('with a station, units concentrate near it', () => {
    const g = on.gradient!;
    const near = g.filter((b) => b.distance <= tod.coreDistance).map((b) => b.block);
    const far = g.filter((b) => b.t >= 0.25).map((b) => b.block);
    expect(near.length).toBeGreaterThan(0);
    expect(far.length).toBeGreaterThan(0);
    const density = (layout: typeof on, ids: number[]) =>
      ids.reduce((s, i) => s + layout.blockUnits[i]!, 0) / ids.reduce((s, i) => s + polygonArea(roads.blocks[i]!), 0);
    expect(density(on, near)).toBeGreaterThan(density(off, near) * 2);
    // Density now falls away from the station; without the preset it is about even.
    const ratio = (layout: typeof on) => density(layout, near) / density(layout, far);
    expect(ratio(off)).toBeLessThan(1.5);
    expect(ratio(on)).toBeGreaterThan(ratio(off) * 2);
    const byDistance = [...g].sort((a, b) => a.distance - b.distance).filter((b) => !b.apartment);
    const lotDensity = byDistance.map((b) => on.blockUnits[b.block]! / polygonArea(roads.blocks[b.block]!));
    expect(lotDensity[0]!).toBeGreaterThan(lotDensity[lotDensity.length - 1]!);
    expect(on.massings.length).toBe(near.length);
    expect(on.massings.every((m) => m.units > 0 && m.storeys > 0)).toBe(true);
    expect(on.metrics.units).toBeGreaterThan(off.metrics.units);
  });

  it('the walkshed metric updates when the station moves', () => {
    const [w500, w800] = on.walkshed!;
    expect(w500!.radius).toBe(500);
    expect(w800!.units).toBeGreaterThanOrEqual(w500!.units);
    const moved = patternLayout({ ...base, tod: { ...tod, station: pt(200, 125) }, massing });
    expect(moved.walkshed![0]!.units).not.toBe(w500!.units);
    expect(moved.gradient!.map((b) => b.distance)).not.toEqual(on.gradient!.map((b) => b.distance));
  });

  it('reports network metrics for the layout', () => {
    const g = buildGraph(network);
    expect(intersectionDensity(g, roads.metrics.siteArea)).toBeGreaterThan(0);
    const lotCentres = on.lots.slice(0, 40).map((l) => pt(l.polygon.outer[0]!.x, l.polygon.outer[0]!.y));
    const ratio = directness(g, station, lotCentres);
    expect(ratio).toBeGreaterThanOrEqual(1 - 1e-9);
    expect(ratio).toBeLessThan(2);
    expect(shareWithin(g, lotCentres, [station], 1e6)).toBe(1);
    expect(walkshed(g, station, [], [500])[0]!.share).toBe(0);
  });
});
