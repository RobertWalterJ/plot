import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { convexInside, difference, intersection, polygon, polygonArea, pt, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { generateRoads, TRAFFIC_CONTROL_CITATION, TRAFFIC_CONTROL_MESSAGE, type Centreline } from '../../src/generators/roads/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { readJson } from '../helpers.ts';

const rules = combineRulesets(
  loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')),
  loadRuleset(readJson('rulesets/example/road-classes.json')),
);
const fx = readJson('fixtures/subdivision-10ha.json') as { site: number[][]; centrelines: { id: string; roadClass: string; points: number[][] }[] };
const site = polygon(fx.site.map(([x, y]) => pt(x!, y!)));
const centrelines: Centreline[] = fx.centrelines.map((c) => ({ ...c, points: c.points.map(([x, y]) => pt(x!, y!)) }));
/** Four or more street legs meet at p: a through line counts two, a line ending there one. */
function fourLegs(p: { x: number; y: number }, lines: Centreline[]): boolean {
  let n = 0;
  for (const l of lines) {
    const ends = [l.points[0]!, l.points[l.points.length - 1]!];
    if (ends.some((e) => Math.hypot(e.x - p.x, e.y - p.y) < 2)) n += 1;
    else if (l.points.some((q, i) => i > 0 && segDist(p, l.points[i - 1]!, q) < 1e-3)) n += 2;
  }
  return n >= 4;
}
function segDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
const mix: Typology[] = [
  { id: 'detached', kind: 'detached', zone: 'RD', share: 40 },
  { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 30 },
  { id: 'town', kind: 'townhouse', zone: 'RT', share: 30, unitsPerRow: { min: 3, max: 6 }, individualDriveway: true },
];

describe('a street that changes class', () => {
  // Written against Toronto's street standard: 20 m for the major local street and 16.5 m for the minor one.
  const dips = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json')), box = polygon([pt(0, 0), pt(300, 0), pt(300, 100), pt(0, 100)]);
  const lay = (points: [number, number][]) => generateRoads({ site: box, rules: dips, centrelines: [{ id: 'a', roadClass: 'major-local', points: [pt(0, 50), pt(120, 50)] }, { id: 'b', roadClass: 'minor-local', points: points.map(([x, y]) => pt(x, y)) }] });
  /** Width of the right-of-way across the street at x. */
  const wide = (r: ReturnType<typeof lay>, x: number) => totalArea(intersection(r.row, [polygon([pt(x, 0), pt(x + 0.01, 0), pt(x + 0.01, 100), pt(x, 100)])])) / 0.01;
  it('narrows over a short length, with no step in the street line, and tiles the site', () => {
    const r = lay([[120, 50], [300, 50]]);
    expect(wide(r, 119)).toBeCloseTo(20, 1);
    expect(wide(r, 133)).toBeGreaterThan(17.5); expect(wide(r, 133)).toBeLessThan(19);
    expect(wide(r, 150)).toBeCloseTo(16.5, 1);
    // Away from the ends of the site the street line is never steeper than the taper.
    for (const p of r.row) p.outer.forEach((a, i) => { const b = p.outer[(i + 1) % p.outer.length]!; if (a.x > 5 && a.x < 295 && b.x > 5 && b.x < 295) expect(Math.abs(b.y - a.y)).toBeLessThan(0.1 * Math.abs(b.x - a.x) + 0.01); });
    expect(totalArea([...r.row, ...r.blocks, ...r.remnants])).toBeCloseTo(30_000, 5);
    expect(totalArea(intersection(r.row, r.blocks))).toBeLessThan(1e-6);
  });
  it('is at its own width before it turns', () => {
    const r = lay([[120, 50], [150, 50], [150, 100]]);
    expect(wide(r, 137)).toBeCloseTo(16.5, 1);
  });
});

describe('road network generator', () => {
  const r = generateRoads({ site, centrelines, rules });

  it('builds rights-of-way at the ruleset width and cuts the site into blocks', () => {
    expect(r.roads.every((x) => x.width === 18 && x.requirement.citation.clause === 'SPEC.md 6.1')).toBe(true);
    expect(r.blocks).toHaveLength(8);
    expect(r.metrics.roadArea + r.metrics.blockArea).toBeCloseTo(r.metrics.siteArea, 3);
  });

  it('snaps a centreline end to the site edge and clears it', () => {
    // D was drawn 1 m short of both edges; snapping takes it to the boundary, so no sliver is left.
    expect(r.remnants).toHaveLength(0);
    expect(r.blocks.every((b) => polygonArea(b) > 1000)).toBe(true);
  });

  it('finds the four-way junctions and reports their angles', () => {
    expect(r.junctions).toHaveLength(3);
    expect(r.junctions.every((j) => Math.abs(j.angle - 90) < 1e-9)).toBe(true);
  });

  it('flags each four-way intersection for a traffic control review, with no threshold (SPEC 6.3, OPEN_QUESTIONS Y4)', () => {
    const v = r.violations.filter((x) => x.ruleId === 'design.junction.trafficControl');
    const fourWay = r.junctions.filter((j) => fourLegs(j.at, centrelines));
    expect(fourWay.length).toBeGreaterThan(0);
    expect(v).toHaveLength(fourWay.length);
    for (const x of v) {
      expect(x.title).toBe(TRAFFIC_CONTROL_MESSAGE);
      expect(x.citation).toEqual(TRAFFIC_CONTROL_CITATION);
      expect(x.provided).toBeGreaterThanOrEqual(4);
      expect(x.delta).toBe(x.provided - x.required);
      expect(x.geometryRef.split('+').length).toBeGreaterThanOrEqual(2);
    }
    // A T-junction alone is not flagged.
    const t = generateRoads({ site, rules, centrelines: [
      { id: 'A', roadClass: centrelines[0]!.roadClass, points: [pt(0, 150), pt(400, 150)] },
      { id: 'B', roadClass: centrelines[0]!.roadClass, points: [pt(200, 150), pt(200, 0)] },
    ] });
    expect(t.violations.filter((x) => x.ruleId === 'design.junction.trafficControl')).toEqual([]);
  });
});

describe('lot fabric generator', () => {
  const roads = generateRoads({ site, centrelines, rules });
  const res = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });

  it('meets the Phase 2 acceptance test: 10 ha, sketched streets, 3-type mix within 5 points, per-lot compliance', () => {
    expect(res.lots.length).toBeGreaterThan(200);
    expect(res.maxMixGap).toBeLessThanOrEqual(5);
    expect(res.lots.every((l) => l.status === 'pass')).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it('cites the by-law for each lot requirement', () => {
    const d = res.lots.find((l) => l.kind === 'detached')!;
    expect(d.requirements.frontage!.value).toBe(12);
    expect(d.requirements.frontage!.citation.clause).toBe('10.20.30.20(1)(B)');
    const s = res.lots.find((l) => l.kind === 'semi-detached')!;
    expect(s.requirements.frontage!.value).toBe(7.5);
    const t = res.lots.find((l) => l.kind === 'townhouse')!;
    expect(t.requirements.side!.value).toBe(0.9);
  });

  it('partitions each block: lots sit inside blocks and never overlap', () => {
    const blocks = roads.blocks;
    for (const l of res.lots) expect(totalArea(difference([l.polygon], blocks))).toBeLessThan(1e-6);
    const byBlock = new Map<number, typeof res.lots>();
    for (const l of res.lots) byBlock.set(l.block, [...(byBlock.get(l.block) ?? []), l]);
    for (const ls of byBlock.values()) for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
      expect(totalArea(intersection([ls[i]!.polygon], [ls[j]!.polygon]))).toBeLessThan(1e-6);
    }
    // Rectangular blocks are fully used: lot area equals block area.
    expect(res.metrics.lotArea).toBeCloseTo(res.metrics.blockArea, 1);
  });

  it('places every building envelope inside its lot, behind the setbacks', () => {
    for (const l of res.lots) {
      expect(l.envelope).not.toBeNull();
      expect(totalArea(difference([l.envelope!], [l.polygon]))).toBeLessThan(1e-6);
    }
  });

  it('meets other mix bases: by frontage share', () => {
    const f = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'frontage', rules, mode: 'as-of-right' });
    expect(f.maxMixGap).toBeLessThanOrEqual(5);
  });

  it('shows reduced frontage as relief, with a unit gain and a deviation for every lot', () => {
    const reduced = mix.map((t) => (t.id === 'detached' ? { ...t, targetFrontage: 10.5 } : t));
    const relief = generateLots({ blocks: roads.blocks, row: roads.row, typologies: reduced, mixBasis: 'units', rules, mode: 'relief' });
    const detached = relief.lots.filter((l) => l.kind === 'detached');
    expect(detached.length).toBeGreaterThan(0);
    // Corner lots are widened by the flanking street setback, so the reduced interior width can still meet the minimum there.
    expect(detached.filter((l) => !l.corner).every((l) => l.status === 'relief' && l.violations.some((v) => v.ruleId === 'lot.frontage.min'))).toBe(true);
    expect(relief.metrics.units).toBeGreaterThan(res.metrics.units);
    // The same request is ignored as-of-right.
    const asOfRight = generateLots({ blocks: roads.blocks, row: roads.row, typologies: reduced, mixBasis: 'units', rules, mode: 'as-of-right' });
    expect(asOfRight.violations).toEqual([]);
  });

  it('works around pinned lots', () => {
    const pin: Polygon = polygon([pt(0, 0), pt(30, 0), pt(30, 31), pt(0, 31)]);
    const p = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', pinned: [pin] });
    for (const l of p.lots) expect(totalArea(intersection([l.polygon], [pin]))).toBeLessThan(1e-6);
  });

  it('partitions random rectangular blocks without gaps or overlaps (property)', async () => {
    await fc.assert(fc.property(fc.integer({ min: 40, max: 200 }), fc.integer({ min: 28, max: 80 }), fc.boolean(), (w, d, both) => {
      const block = polygon([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]);
      const row = [polygon([pt(-50, -18), pt(w + 50, -18), pt(w + 50, 0), pt(-50, 0)])];
      if (both) row.push(polygon([pt(-50, d), pt(w + 50, d), pt(w + 50, d + 18), pt(-50, d + 18)]));
      const out = generateLots({ blocks: [block], row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });
      const pieces = [...out.lots.map((l) => l.polygon), ...out.remnants.map((r) => r.polygon)];
      const gap = totalArea(difference([block], pieces));
      for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
        if (totalArea(intersection([pieces[i]!], [pieces[j]!])) > 1e-6) return false;
      }
      return gap < 1e-6 && out.lots.every((l) => l.status === 'pass' && convexInside(l.polygon.outer, block));
    }), { numRuns: 40 });
  });
});
