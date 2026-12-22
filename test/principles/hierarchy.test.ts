/**
 * Phase 7a: the street hierarchy and the layout style setting (SPEC 6.1, 6.3, 22.5, 22.6).
 * Hierarchy: through streets first, then crescents, then courts, with reserved parks cut out first
 * and their edges fronted. Grid: long streets two lot depths apart, cross streets a block length
 * apart from the typology, at the chosen orientation. Cluster: more open space, every park public.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { intersection, pointInPolygon, polygon, polygonArea, pt, rect, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { designLotDepth } from '../../src/generators/lots/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import { distToLine, edgeDist, SEARCH } from '../../src/principles/curvilinear.ts';
import { gridBearing, proposeStreetLayout, type LayoutStyle, type StreetLayoutInput } from '../../src/principles/hierarchy.ts';
import { findPattern, LAYOUT_DEFAULTS } from '../../src/principles/presets.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { freshDoc, migrateDoc, sanitiseOpenSpace } from '../../src/app/docmodel.ts';
import { gridBlockLength } from '../../src/app/pattern.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { solverAccess } from '../../src/app/access.ts';
import type { AccessPoint } from '../../src/principles/curvilinear.ts';
import { DEFAULT_OPEN_SPACE_PARAMS } from '../../src/generators/lots/index.ts';
import { planMetrics, runLayout } from '../fabricChecks.ts';
import { readJson } from '../helpers.ts';

const dips = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
const c = findPattern('curvilinear')!.curve!;
const L = LAYOUT_DEFAULTS;

/** The proposer's inputs as the app sets them for the Curvilinear preset on Toronto DIPS streets, with the site's invented access points. */
function inputFor(site: Polygon, style: LayoutStyle, extra: Partial<StreetLayoutInput> = {}): StreetLayoutInput {
  return {
    site, accessPoints: accessFor(site),
    collector: { roadClass: 'major-local', width: 20, minRadius: c.minRadius.collector },
    local: { roadClass: 'minor-local', width: 16.5, minRadius: c.minRadius.local },
    lotDepth: DEFAULTS.lotDepth, spacing: c.spacing, courtLength: c.courtLength, bulbRadius: 15.25, sway: c.sway,
    style, junctionSpacing: L.junctionSpacing, grid: { ...L.grid }, cluster: { ...L.cluster },
    ...extra,
  };
}

const suburb = polygon([...SAMPLE_SUBURB_SITE]);
const tenHa = polygon([...SAMPLE_SUBDIVISION_SITE]);
/** The samples' access points; on any other (four-sided) site, two full-movement points at the middle of its first and third edges. */
function accessFor(site: Polygon): AccessPoint[] {
  if (site === suburb) return solverAccess(SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE);
  if (site === tenHa) return solverAccess(SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE);
  const r = site.outer, mid = (i: number) => pt((r[i]!.x + r[(i + 1) % r.length]!.x) / 2, (r[i]!.y + r[(i + 1) % r.length]!.y) / 2);
  return [1, 3].map((i) => ({ id: `e${i}`, at: mid(i), externalClass: 'major-local', movement: 'full' as const }));
}
const shape = (x: { points: Pt[]; corner?: number }) => filletPolyline(x.points, x.corner ?? 0);
const signature = (r: { centrelines: { points: Pt[] }[] }) => r.centrelines.map((x) => x.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')).sort().join('|');

describe('street hierarchy (SPEC 6.1)', () => {
  const r = proposeStreetLayout(inputFor(tenHa, 'hierarchy'));

  it('places the through street first, joining the two access points', () => {
    expect(r.tiers.through).toBeGreaterThanOrEqual(1);
    const first = r.centrelines[0]!;
    expect(first.culDeSac).toBeFalsy();
    const ends = [first.points[0]!, first.points[first.points.length - 1]!];
    for (const e of ends) expect(edgeDist(tenHa, e)).toBeLessThan(1e-3);
    for (const a of accessFor(tenHa)) expect(Math.min(...ends.map((e) => Math.hypot(e.x - a.at.x, e.y - a.at.y)))).toBeLessThan(1e-6);
  });

  it('adds crescents before courts', () => {
    expect(r.tiers.crescents).toBeGreaterThanOrEqual(1);
    const firstCourt = r.centrelines.findIndex((x) => x.culDeSac);
    const firstCrescent = r.centrelines.findIndex((x, i) => i >= r.tiers.through && !x.culDeSac);
    expect(firstCrescent).toBeGreaterThan(0);
    if (firstCourt >= 0) expect(firstCourt).toBeGreaterThan(firstCrescent);
  });

  it('cuts a reserved park out before streets and fronts it with a street', () => {
    const park = rect(160, 90, 240, 160);
    const p = proposeStreetLayout(inputFor(tenHa, 'hierarchy', { reserved: [park] }));
    expect(p.openSpace[0]!.polygon).toBe(park);
    // No street runs through the park.
    const inner = rect(161, 91, 239, 159);
    for (const x of p.centrelines) for (const q of shape(x)) expect(pointInPolygon(q, inner)).toBe(false);
    // At least the access width of its edge lies on a right-of-way edge (SPEC 22.1, 22.6).
    const w = (x: { roadClass: string }) => (x.roadClass === 'major-local' ? 20 : 16.5);
    const ring = park.outer;
    let fronted = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!, n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
      for (let k = 0; k < n; k++) {
        const m = pt(a.x + ((b.x - a.x) * (k + 0.5)) / n, a.y + ((b.y - a.y) * (k + 0.5)) / n);
        if (p.centrelines.some((x) => distToLine(m, shape(x)) <= w(x) / 2 + 0.5)) fronted += Math.hypot(b.x - a.x, b.y - a.y) / n;
      }
    }
    expect(fronted).toBeGreaterThanOrEqual(DEFAULT_OPEN_SPACE_PARAMS.accessWidth);
  });
});

describe('grid style (SPEC 6.1)', () => {
  const blockLength = gridBlockLength(L.grid.blockLength, [{ share: 1, targetFrontage: 12 } as never], 16.5);

  it('takes the block length from the typology: whole lots plus the cross street', () => {
    expect((blockLength - 16.5) / 12).toBeCloseTo(Math.round((blockLength - 16.5) / 12), 9);
    expect(gridBlockLength(L.grid.blockLength, [], 16.5)).toBe(L.grid.blockLength);
  });

  it('runs a perimeter street a lot depth in, then spaces long streets about two lot depths apart and cross streets about a block length apart', () => {
    const r = proposeStreetLayout(inputFor(tenHa, 'grid', { grid: { ...L.grid, blockLength } }));
    const a = gridBearing(tenHa, L.grid);
    const u = pt(Math.cos(a), Math.sin(a)), n = pt(-u.y, u.x);
    // Every straight run of the network, by the direction it runs: its offset along the normal.
    const offsets = (dir: Pt, normal: Pt) => [...new Set(r.centrelines.flatMap((x) => x.points.slice(1).flatMap((p1, i) => {
      const p0 = x.points[i]!, l = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      if (l < DEFAULTS.lotDepth || Math.abs(((p1.x - p0.x) * dir.x + (p1.y - p0.y) * dir.y) / l) < 1 - 1e-9) return [];
      return [(p0.x * normal.x + p0.y * normal.y).toFixed(4)];
    })))].map(Number).sort((p, q) => p - q);
    const longs = offsets(u, n), cross = offsets(n, u);
    expect(longs.length).toBeGreaterThanOrEqual(3);
    expect(cross.length).toBeGreaterThanOrEqual(3);
    const d = DEFAULTS.lotDepth, w = 16.5;
    // The perimeter street: one lot depth and half a right-of-way in from the boundary on each side.
    const site = tenHa.outer.map((p) => p.x * n.x + p.y * n.y);
    expect(longs[0]! - Math.min(...site)).toBeCloseTo(d + w / 2, 3);
    expect(Math.max(...site) - longs[longs.length - 1]!).toBeCloseTo(d + w / 2, 3);
    // Between the perimeter's sides the long streets are evenly spaced, two lot depths plus a street, squeezed or
    // stretched within the search settings so the blocks come out whole.
    const across = longs.slice(1).map((x, i) => x - longs[i]!);
    for (const g of across) {
      expect(g).toBeCloseTo(across[0]!, 3);
      expect(g).toBeGreaterThanOrEqual(2 * d * (1 - SEARCH.squeeze) + w - 1e-6);
      expect(g).toBeLessThanOrEqual(2 * d + w + 2 * d * SEARCH.squeeze + 1e-6);
    }
    // Cross streets: evenly spaced, the block length stretched or shrunk to a whole number of blocks (SPEC 6.3).
    const along = cross.slice(1).map((x, i) => x - cross[i]!);
    for (const g of along) {
      expect(g).toBeCloseTo(along[0]!, 3);
      expect(Math.abs(g - blockLength)).toBeLessThanOrEqual(blockLength * SEARCH.squeeze + 1e-6);
    }
  });

  it('turns the long streets to within the tolerance of east-west when asked', () => {
    const tilted = polygon([pt(0, 0), pt(400, 200), pt(300, 400), pt(-100, 200)]);
    const a = gridBearing(tilted, { ...L.grid, orientation: 'east-west' });
    expect(Math.abs(a)).toBeLessThanOrEqual((L.grid.tolerance * Math.PI) / 180 + 1e-9);
    expect(gridBearing(tilted, { ...L.grid, orientation: 30 })).toBeCloseTo(Math.PI / 6, 12);
  });
});

describe('cluster style: a conservation subdivision (SPEC 6.3, 22.1, 22.5)', () => {
  it('keeps much of the site as conservation blocks, with compact nodes of courts served from the access points', () => {
    for (const site of [suburb, tenHa]) {
      const cl = proposeStreetLayout(inputFor(site, 'cluster'));
      const h = proposeStreetLayout(inputFor(site, 'hierarchy'));
      const share = (x: typeof cl, use?: string) => totalArea(x.openSpace.filter((o) => !use || o.use === use).map((o) => o.polygon)) / polygonArea(site);
      expect(share(cl, 'conservation')).toBeGreaterThanOrEqual(L.cluster.openSpaceShare * 0.8);
      expect(share(cl)).toBeGreaterThan(share(h) + 0.3);
      expect(cl.openSpace.every((o) => o.use === 'park' || o.use === 'conservation')).toBe(true);
      expect(cl.tiers.courts).toBeGreaterThan(0);
      expect(cl.centrelines.filter((c) => c.culDeSac).length).toBeGreaterThanOrEqual(cl.tiers.courts);
    }
  }, 15000);

  it('keeps its nodes off natural features, which stay whole', () => {
    const feature = rect(150, 150, 250, 250);
    const cl = proposeStreetLayout(inputFor(tenHa, 'cluster', { features: [feature] }));
    const keep = L.cluster.featureSetback * DEFAULTS.lotDepth;
    for (const c of cl.centrelines.filter((x) => x.culDeSac)) for (const q of c.points) {
      const dx = Math.max(150 - q.x, 0, q.x - 250), dy = Math.max(150 - q.y, 0, q.y - 250);
      expect(Math.hypot(dx, dy)).toBeGreaterThan(keep);
    }
    expect(totalArea(intersection(cl.openSpace.map((o) => o.polygon), [feature]))).toBeLessThan(1e-6);
  });

  // About 4 minutes with two test workers: lots are generated in the test, and the leftover steps are slow until the
  // redesign's Steps 1 to 4 replace them (docs/proposals/decision.md).
  it('gives every park and conservation block public access in the lot fabric', () => {
    for (const [site, access] of [[SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_ACCESS], [SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_ACCESS]] as const) {
      const r = runLayout([...site], 'propose', 'curvilinear', 'cluster', access);
      expect(r.fab.violations.filter((v) => /park|conservation/.test(v.ruleId))).toEqual([]);
      expect(r.fab.remnants.some((x) => x.use === 'conservation')).toBe(true);
      expect(planMetrics(r).lots).toBeGreaterThan(0);
    }
  }, 500_000);
});

describe('layout styles differ (SPEC 14, Phase 7a)', () => {
  it('gives three different networks on the Sample suburb and the 10 ha site', () => {
    for (const site of [suburb, tenHa]) {
      const s = (['hierarchy', 'grid', 'cluster'] as const).map((st) => signature(proposeStreetLayout(inputFor(site, st))));
      expect(new Set(s).size).toBe(3);
    }
    // About 2 s alone; the default 5 s is too close with other test processes beside it.
  }, 30_000);
});

describe('every style partitions the site (property)', () => {
  it('row, blocks and remnants tile random four-sided sites with no gap or overlap', async () => {
    const corner = fc.tuple(fc.integer({ min: -30, max: 30 }), fc.integer({ min: -30, max: 30 }));
    await fc.assert(fc.property(fc.tuple(corner, corner, corner, corner), fc.constantFrom<LayoutStyle>('hierarchy', 'grid', 'cluster'), (k, style) => {
      const site = polygon([pt(k[0][0], k[0][1]), pt(300 + k[1][0], k[1][1]), pt(300 + k[2][0], 220 + k[2][1]), pt(k[3][0], 220 + k[3][1])]);
      const p = proposeStreetLayout(inputFor(site, style));
      const r = generateRoads({ site, centrelines: p.centrelines, rules: dips });
      const parts = [...r.blocks, ...r.remnants, ...r.excluded];
      expect(Math.abs(totalArea(r.row) + totalArea(parts) - polygonArea(site))).toBeLessThan(1e-3);
      expect(totalArea(intersection(r.row, parts))).toBeLessThan(1e-3);
    }), { numRuns: 6 });
  }, 300000);
});

describe('lot depth from the typology and saved settings', () => {
  it('uses the deepest active typology target depth, capped at the maximum', () => {
    expect(designLotDepth([{ share: 1, targetDepth: 30 }, { share: 1, targetDepth: 36 }, { share: 0, targetDepth: 50 }], 32)).toBe(36);
    expect(designLotDepth([{ share: 1 }], 32)).toBe(32);
    expect(designLotDepth([{ share: 1, targetDepth: 60 }], 32, 45)).toBe(45);
  });

  it('migrates a saved project without a layout style or open space to the defaults', () => {
    const old = { ...freshDoc() } as Record<string, unknown>;
    delete old.openSpace;
    old.principles = { ...(old.principles as object), layout: undefined };
    const d = migrateDoc(old as never);
    expect(d.openSpace).toEqual([]);
    expect(d.principles.layout.style).toBe(LAYOUT_DEFAULTS.style);
    expect(sanitiseOpenSpace([{ id: 'o1', ring: [pt(0, 0), pt(1, 0), pt(1, 1)], use: 'x', source: 'y' }, { id: 'bad', ring: [] }]))
      .toEqual([{ id: 'o1', ring: [pt(0, 0), pt(1, 0), pt(1, 1)], use: 'park', source: 'user' }]);
  });
});
