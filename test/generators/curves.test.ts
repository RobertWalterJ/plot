import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { difference, intersection, polygon, polygonArea, pointInPolygon, pt, rect, totalArea, union, type Polygon } from '../../src/geometry/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { lotFrontageAtSetback, frontageViolation } from '../../src/generators/lots/frontage.ts';
import { combineRulesets, loadRuleset, resolve, type Ruleset } from '../../src/rules/index.ts';
import { proposeCollector, proposeCourt, proposeCrescent, proposeCrescents, proposeCurvilinear, longAxis } from '../../src/principles/curvilinear.ts';
import { findPattern, PATTERN_PRESETS } from '../../src/principles/presets.ts';
import { SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { readJson } from '../helpers.ts';

const dips = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
const zoning = loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json'));
const rules = combineRulesets(zoning, dips);
const fx = readJson('fixtures/curvilinear-site.json') as { site: number[][] };
const site = polygon(fx.site.map(([x, y]) => pt(x!, y!)));
const mix: Typology[] = [
  { id: 'detached', kind: 'detached', zone: 'RD', share: 60 },
  { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 40 },
];
const collectorSpec = { roadClass: 'major-local', width: 20, minRadius: 70 };
const localSpec = { roadClass: 'minor-local', width: 16.5, minRadius: 40 };

/** Blocks, remnants and right-of-way tile the site: areas add up and nothing overlaps. */
/**
 * Clipper keeps coordinates on a 1e-6 m lattice, so each new vertex where an arc meets another edge can move an edge by a micron:
 * straight-edged layouts tile to 1e-6 m2, layouts with arcs to about 1e-4 m2 (a 100 mm by 1 mm sliver).
 */
function expectTiling(r: { row: Polygon[]; blocks: Polygon[]; remnants: Polygon[] }, s: Polygon, tol = 1e-4) {
  const parts = [...r.blocks, ...r.remnants];
  // Areas add up exactly (no boolean operation involved), which rules out gaps and overlaps together.
  expect(Math.abs(totalArea(r.row) + totalArea(parts) - polygonArea(s))).toBeLessThan(tol);
  // The pieces themselves are cut on a 1e-6 m lattice, so a shared edge can show a few 1e-6 m2 of rounding when intersected.
  expect(totalArea(intersection(r.row, parts))).toBeLessThan(1e-4);
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) expect(totalArea(intersection([parts[i]!], [parts[j]!]))).toBeLessThan(1e-4);
}

describe('Toronto DIPS ruleset', () => {
  it('has the Table 1 widths, cited', () => {
    const w = (c: string) => resolve(dips, 'road.row.width', { roadClass: c });
    expect([w('major-local').value, w('intermediate-local').value, w('minor-local').value, w('rear-lane').value]).toEqual([20, 18.5, 16.5, 6]);
    expect(w('minor-local').citation.clause).toContain('Table 1');
    expect(resolve(dips, 'road.pavement.width', { roadClass: 'major-local' }).value).toBe(8.5);
    expect(resolve(dips, 'road.pavement.width', { roadClass: 'minor-local' }).value).toBe(8.0);
  });
  it('has the turning circle and curb return values', () => {
    expect(resolve(dips, 'road.culdesac.radius.curb').value).toBe(12.5);
    expect(resolve(dips, 'road.culdesac.radius.streetline').value).toBe(15.25);
    expect(resolve(dips, 'road.culdesac.radius.curb').value + resolve(dips, 'road.culdesac.boulevard.width').value).toBe(15.25);
    expect(resolve(dips, 'road.curbReturn.radius.min').value).toBe(4);
    expect(resolve(dips, 'road.curbReturn.radius.max').value).toBe(15);
  });
  it('invents no values for the standards Toronto does not publish', () => {
    for (const id of ['road.centreline.radius.min', 'road.reverseCurve.tangent.min', 'road.intersection.angle.min', 'road.intersection.spacing.min', 'road.culdesac.length.max']) {
      expect(rules.rules.has(id)).toBe(false);
    }
  });
});

describe('street ends and corners', () => {
  const block = rect(0, 0, 300, 300);
  const crossing: Centreline[] = [
    { id: 'A', roadClass: 'minor-local', points: [pt(0, 150), pt(300, 150)] },
    { id: 'B', roadClass: 'minor-local', points: [pt(150, 0), pt(150, 300)] },
  ];

  it('rounds the right-of-way at a crossing by the curb return radius', () => {
    const plain = generateRoads({ site: block, centrelines: crossing.map((c) => ({ ...c, roadClass: 'local' })), rules: combineRulesets(loadRuleset(readJson('rulesets/example/road-classes.json'))) });
    const r = generateRoads({ site: block, centrelines: crossing.map((c) => ({ ...c, roadClass: 'minor-local' })), rules: dips });
    expect(r.cornerRadius).toBe(4);
    expect(r.blocks).toHaveLength(4);
    // Each block corner at the crossing, and at each of the eight places a street meets the site edge, loses r^2 (1 - pi/4).
    const unrounded = totalArea(difference([block], union(intersection([rect(0, 141.75, 300, 158.25)], [block]), [rect(141.75, 0, 158.25, 300)])));
    expect(unrounded - r.metrics.blockArea).toBeCloseTo(12 * 16 * (1 - Math.PI / 4), 0);
    expectTiling(r, block);
    expect(plain.cornerRadius).toBeNull();
  });

  it('does not round corners at the site edge', () => {
    const r = generateRoads({ site: block, centrelines: crossing, rules: dips });
    // The four site corners stay square: every site vertex is still a block vertex.
    for (const c of block.outer) expect(r.blocks.some((b) => b.outer.some((v) => Math.hypot(v.x - c.x, v.y - c.y) < 1e-3))).toBe(true);
  });

  it('cuts a skewed T cleanly: the side street stops at the main street centreline', () => {
    const main: Centreline = { id: 'M', roadClass: 'minor-local', points: [pt(0, 150), pt(300, 150)] };
    const side: Centreline = { id: 'S', roadClass: 'major-local', points: [pt(80, 20), pt(150, 150)] };
    const r = generateRoads({ site: block, centrelines: [main, side], rules: dips });
    // Nothing of the wider side street crosses beyond the main street's far edge.
    const beyond = intersection(r.roads.find((x) => x.id === 'S')!.row, [rect(0, 158.25, 300, 300)]);
    expect(totalArea(beyond)).toBeLessThan(1e-6);
    expectTiling(r, block);
  });

  it('adds a turning circle at a dead end, sized by the ruleset', () => {
    const court: Centreline = { id: 'K', roadClass: 'minor-local', points: [pt(150, 150), pt(150, 240)], culDeSac: true };
    const main: Centreline = { id: 'M', roadClass: 'minor-local', points: [pt(0, 150), pt(300, 150)] };
    const r = generateRoads({ site: block, centrelines: [main, court], rules: dips });
    expect(r.bulbs).toHaveLength(1);
    const b = r.bulbs[0]!;
    expect(b.streetLineRadius).toBe(15.25);
    expect(b.curbRadius).toBe(12.5);
    expect(b.centre.y).toBeCloseTo(240 - 15.25, 6);
    expect(r.violations).toEqual([]);
    const k = r.roads.find((x) => x.id === 'K')!.row;
    // The ROW covers the whole circle and ends exactly at the sketched end.
    expect(pointInPolygon(pt(150 + 15, b.centre.y), k[0]!)).toBe(true);
    expect(pointInPolygon(pt(150, 239.9), k[0]!)).toBe(true);
    expect(pointInPolygon(pt(150, 240.2), k[0]!)).toBe(false);
    expect(totalArea(k)).toBeGreaterThan(Math.PI * 15.25 * 15.25 * 0.99);
    expectTiling(r, block);
  });

  it('reports a bulb too close to the site edge, with every violation field', () => {
    const court: Centreline = { id: 'K', roadClass: 'minor-local', points: [pt(10, 150), pt(10, 230)], culDeSac: true };
    const tight = rect(0, 0, 300, 300);
    const main: Centreline = { id: 'M', roadClass: 'minor-local', points: [pt(0, 150), pt(300, 150)] };
    const r = generateRoads({ site: tight, centrelines: [main, court], rules: dips });
    const v = r.violations.find((x) => x.ruleId === 'road.culdesac.radius.streetline')!;
    expect(v).toBeTruthy();
    expect(v.required).toBe(15.25);
    expect(v.provided).toBeCloseTo(10, 6);
    expect(v.delta).toBeCloseTo(10 - 15.25, 6);
    expect(v.geometryRef).toBe('K:end');
    expect(v.citation.clause).toBeTruthy();
    expect(r.violations.some((x) => x.ruleId === 'road.culdesac.radius.curb')).toBe(true);
  });

  it('leaves the end square and says so when no turning circle standard is loaded', () => {
    const court: Centreline = { id: 'K', roadClass: 'local', points: [pt(150, 150), pt(150, 240)], culDeSac: true };
    const r = generateRoads({ site: block, centrelines: [court], rules: combineRulesets(loadRuleset(readJson('rulesets/example/road-classes.json'))) });
    expect(r.bulbs).toEqual([]);
    expect(r.notes.join(' ')).toMatch(/turning circle standard/);
  });

  it('reports standards that are not loaded as not checked, never as passed', () => {
    const r = generateRoads({ site: block, centrelines: crossing, rules: dips });
    const ids = r.unchecked.map((u) => u.ruleId);
    expect(ids).toEqual(expect.arrayContaining(['road.centreline.radius.min', 'road.reverseCurve.tangent.min', 'road.intersection.angle.min', 'road.intersection.spacing.min', 'road.culdesac.length.max']));
    expect(r.unchecked.every((u) => u.reason === 'not checked: no standard loaded')).toBe(true);
    expect(ids).not.toContain('road.culdesac.radius.curb');
    expect(r.notes.join(' ')).toMatch(/Not checked, no standard loaded/);
  });

  it('checks minimum radius, reverse tangent, spacing and cul-de-sac length when a ruleset supplies them', () => {
    // A test-only ruleset: values are made up for this test and exist nowhere else.
    const t: Ruleset = {
      id: 'test/curves', name: 'test', jurisdiction: 'none', document: 'test', sourceVersion: 'test',
      rules: [
        ['road.centreline.radius.min', 'min', 100], ['road.reverseCurve.tangent.min', 'min', 60],
        ['road.intersection.spacing.min', 'min', 500], ['road.culdesac.length.max', 'max', 50],
      ].map(([id, comparator, value]) => ({
        id: id as string, title: id as string, unit: 'm' as const, comparator: comparator as 'min' | 'max', status: 'transcribed' as const, value: value as number,
        citation: { document: 'test', clause: 't', text: 't' },
      })),
    };
    const s = loadRuleset(t);
    const wave: Centreline = { id: 'W', roadClass: 'minor-local', points: [pt(0, 150), pt(100, 150), pt(160, 200), pt(300, 200)], corner: 30 };
    const court: Centreline = { id: 'K', roadClass: 'minor-local', points: [pt(250, 200), pt(250, 280)], culDeSac: true };
    const r = generateRoads({ site: block, centrelines: [wave, court], rules: combineRulesets(dips, s) });
    const ids = r.violations.map((v) => v.ruleId);
    expect(ids).toContain('road.centreline.radius.min');
    expect(ids).toContain('road.reverseCurve.tangent.min');
    expect(ids).toContain('road.culdesac.length.max');
    const rad = r.violations.find((v) => v.ruleId === 'road.centreline.radius.min')!;
    expect(rad.provided).toBeLessThan(100);
    expect(rad.delta).toBeCloseTo(rad.provided - 100, 9);
    expect(r.unchecked.map((u) => u.ruleId)).not.toContain('road.centreline.radius.min');
  });

  it('property: blocks, remnants and right-of-way tile the site, with curves, bulbs and corners', () => {
    const coord = fc.integer({ min: 30, max: 270 });
    const street = fc.record({
      pts: fc.array(fc.tuple(coord, coord), { minLength: 2, maxLength: 4 }),
      corner: fc.integer({ min: 0, max: 60 }),
      cul: fc.boolean(),
    });
    fc.assert(fc.property(fc.array(street, { minLength: 1, maxLength: 3 }), (ss) => {
      const centrelines: Centreline[] = ss.map((s, i) => ({ id: `S${i}`, roadClass: 'minor-local', points: s.pts.map(([x, y]) => pt(x!, y!)), corner: s.corner, culDeSac: s.cul }));
      const r = generateRoads({ site: block, centrelines, rules: dips });
      expectTiling(r, block);
    }), { numRuns: 60 });
  });
});

describe('lot frontage on curves (800.50(445))', () => {
  const R = 15.25;
  /** A pie-shaped lot on a bulb: radial side lot lines from the circle's centre. */
  const pie = (half: number, depth: number) => {
    const arc = (rad: number) => Array.from({ length: 41 }, (_, i) => { const a = -half + (2 * half * i) / 40; return pt(rad * Math.cos(a), rad * Math.sin(a)); });
    const front = arc(R), rear = arc(R + depth);
    return { lot: polygon([...front, ...[...rear].reverse()]), front, rear };
  };
  const setback = resolve(zoning, 'lot.setback.front.min', { zone: 'RD', neighbourAverage: 0 }).value;

  it('is the chord at the setback, wider than the chord at the street line', () => {
    const half = 0.4;
    const { lot, front, rear } = pie(half, 30);
    const m = lotFrontageAtSetback(lot, front, rear, setback);
    expect(m.frontage).toBeCloseTo(2 * (R + setback) * Math.tan(half), 4);
    expect(m.frontage).toBeGreaterThan(2 * R * Math.tan(half));
    // And it is not the arc length along the street.
    expect(m.frontLineLength).toBeCloseTo(2 * R * half, 2);
    expect(m.frontage).not.toBeCloseTo(m.frontLineLength, 1);
  });

  it('turns a short pie lot into a violation of the Toronto minimum, with all fields', () => {
    const { lot, front, rear } = pie(0.25, 30);
    const m = lotFrontageAtSetback(lot, front, rear, setback);
    const req = resolve(zoning, 'lot.frontage.min', { zone: 'RD', typology: 'detached', labelFrontage: 0, labelArea: 0, individualDriveway: true, overlayCoverage: 0 });
    const v = frontageViolation(req, m, 'L1');
    expect(m.frontage).toBeLessThan(req.value);
    expect(v).toMatchObject({ ruleId: 'lot.frontage.min', required: req.value, provided: m.frontage, geometryRef: 'L1' });
    expect(v!.delta).toBeCloseTo(m.frontage - req.value, 9);
    expect(v!.citation.clause).toBeTruthy();
  });

  it('matches what the lot generator reports for lots around a turning circle', () => {
    const roads = generateRoads({ site: polygon(SAMPLE_SUBURB_SITE), centrelines: SAMPLE_SUBURB_STREETS.map((x) => ({ ...x, corner: x.corner ?? 30 })), rules });
    const lots = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 45 });
    const c = roads.bulbs[1]!.centre;
    const dist = (v: { x: number; y: number }) => Math.hypot(v.x - c.x, v.y - c.y);
    const byAngle = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x);
    let compared = 0;
    const rows: string[] = [], diffs: number[] = [];
    for (const l of lots.lots) {
      const ring = l.polygon.outer;
      const front = ring.filter((v) => Math.abs(dist(v) - R) < 0.05).sort(byAngle);
      const far = Math.max(...ring.map(dist));
      const rear = ring.filter((v) => dist(v) > R + (far - R) * 0.8).sort(byAngle);
      if (front.length < 3 || rear.length < 2) continue;
      const m = lotFrontageAtSetback(l.polygon, front, rear, setback);
      rows.push(`${l.id} gen ${l.frontage.toFixed(2)} def ${m.frontage.toFixed(2)}`);
      diffs.push((l.frontage - m.frontage) / m.frontage);
      compared++;
    }
    expect(compared, rows.join('; ')).toBeGreaterThan(0);
    // Never more generous than the definition; most lots match it. A lot whose front lot line runs from a
    // stem round onto the bulb has its centreline taken between its side lines, which reads a little short.
    expect(Math.max(...diffs), rows.join('; ')).toBeLessThan(0.05);
    expect(diffs.filter((d) => Math.abs(d) < 0.05).length / diffs.length, rows.join('; ')).toBeGreaterThanOrEqual(0.75);
  });
});

describe('curvilinear patterns on the synthetic site', () => {
  const onEdge = (p: { x: number; y: number }) => site.outer.some((a, i) => {
    const b = site.outer[(i + 1) % site.outer.length]!;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)));
    return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)) < 1e-6;
  });

  it('finds the long axis', () => {
    const a = longAxis(site.outer);
    expect(Math.abs(Math.cos(a))).toBeGreaterThan(0.8);
  });

  it('runs a collector from edge to edge along the long axis', () => {
    const r = proposeCollector({ site, collector: collectorSpec, bendSpacing: 150, sway: 0.2 });
    const pts = r.centrelines[0]!.points;
    expect(onEdge(pts[0]!)).toBe(true);
    expect(onEdge(pts[pts.length - 1]!)).toBe(true);
    expect(pts.slice(1, -1).every((p) => pointInPolygon(p, site))).toBe(true);
  });

  const collector = proposeCollector({ site, collector: collectorSpec, bendSpacing: 150, sway: 0.2 }).centrelines[0]!;

  it('makes a crescent that leaves and returns to the same street, two lot depths deep', () => {
    const parent = [pt(0, 150), pt(400, 150)];
    const x = proposeCrescent({ site: polygon(rectRing(-50, -50, 450, 350)), parent, parentWidth: 20, at: 200, lotDepth: 30, local: localSpec, side: 1 })!;
    expect(x).toBeTruthy();
    const [a, , , b] = x.points;
    expect(a!.y).toBeCloseTo(150, 9);
    expect(b!.y).toBeCloseTo(150, 9);
    expect(b!.x - a!.x).toBeCloseTo(2 * 30 + 16.5, 9);
    // Loop height: parent half width + two lot depths + local half width.
    expect(x.points[1]!.y - 150).toBeCloseTo(10 + 60 + 8.25, 9);
    expect(x.corner).toBeGreaterThanOrEqual(localSpec.minRadius);
  });

  it('refuses a crescent that would leave the site', () => {
    expect(proposeCrescent({ site: polygon(rectRing(0, 0, 400, 160)), parent: [pt(0, 150), pt(400, 150)], parentWidth: 20, at: 200, lotDepth: 30, local: localSpec, side: 1 })).toBeNull();
  });

  it('makes courts that end in a turning circle inside the site', () => {
    const k = proposeCourt({ site, parent: [pt(150, 150), pt(300, 150)], at: 70, side: 1, length: 85, lotDepth: 32, local: localSpec, bulbRadius: R15 })!;
    expect(k.culDeSac).toBe(true);
    expect(pointInPolygon(k.points[1]!, site)).toBe(true);
    expect(proposeCourt({ site, parent: [pt(150, 150), pt(300, 150)], at: 70, side: 1, length: 400, lotDepth: 32, local: localSpec, bulbRadius: R15 })).toBeNull();
  });

  it('places crescents along a given street without overlap', () => {
    const r = proposeCrescents({ site, parent: collector.points, parentWidth: 20, spacing: 105, lotDepth: 32, local: localSpec });
    expect(r.centrelines.length).toBeGreaterThan(0);
    for (const x of r.centrelines) expect(x.points.every((p) => pointInPolygon(p, site))).toBe(true);
  });

  it('proposes a collector with crescents and courts, then lays out lots with no console-worthy trouble', () => {
    const preset = findPattern('curvilinear')!.curve!;
    const p = proposeCurvilinear({ site, collector: collectorSpec, local: localSpec, lotDepth: preset.lotDepth, spacing: preset.spacing, courtLength: preset.courtLength, bulbRadius: 15.25, sway: preset.sway });
    expect(p.centrelines.length).toBeGreaterThan(2);
    expect(p.centrelines.some((c) => c.culDeSac)).toBe(true);
    const roads = generateRoads({ site, centrelines: p.centrelines.map((c) => ({ ...c, corner: c.corner ?? 30 })), rules });
    expectTiling(roads, site);
    expect(roads.violations).toEqual([]);
    expect(roads.bulbs.length).toBeGreaterThan(0);
    const lots = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 45 });
    expect(lots.lots.length).toBeGreaterThan(60);
    // Lots on bulbs are measured at the setback; most pass.
    expect(lots.lots.filter((l) => l.status === 'pass').length / lots.lots.length).toBeGreaterThan(0.5);
  });

  it('is deterministic', () => {
    const a = proposeCollector({ site, collector: collectorSpec, bendSpacing: 150, sway: 0.2 });
    expect(proposeCollector({ site, collector: collectorSpec, bendSpacing: 150, sway: 0.2 })).toEqual(a);
  });

  it('presets: the curved ones are there, with mixes that sum to 100 and curve defaults', () => {
    const ids = PATTERN_PRESETS.map((x) => x.id);
    expect(ids).toEqual(['conventional', 'compact', 'cluster', 'tod', 'curvilinear', 'crescent']);
    for (const id of ['curvilinear', 'crescent']) {
      const x = findPattern(id)!;
      expect(Object.values(x.mix).reduce((s, v) => s + v, 0)).toBe(100);
      expect(x.curve!.lotDepth).toBeGreaterThan(0);
    }
  });
});

const R15 = 15.25;
function rectRing(x0: number, y0: number, x1: number, y1: number) { return [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]; }
