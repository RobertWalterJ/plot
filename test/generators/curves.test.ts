import { DEFAULTS } from '../../src/app/defaults.ts';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { difference, intersection, polygon, polygonArea, pointInPolygon, pt, rect, totalArea, union, type Polygon } from '../../src/geometry/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { lotFrontageAtSetback, frontageViolation } from '../../src/generators/lots/frontage.ts';
import { isLine } from '../../src/geometry/width.ts';
import { combineRulesets, loadRuleset, resolve, type Ruleset } from '../../src/rules/index.ts';
import { proposeCollector, proposeCourt, proposeCrescent, proposeCrescents, proposeCurvilinear, longAxis } from '../../src/principles/curvilinear.ts';
import { findPattern, PATTERN_PRESETS } from '../../src/principles/presets.ts';
import { SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { fixtureAccess, readJson } from '../helpers.ts';
import { solverAccess } from '../../src/app/access.ts';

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
  // Rounding adds up along the edge cut: at most half a lattice step (0.5e-6 m) for each metre of right-of-way line.
  const edge = r.row.flatMap((p) => [p.outer, ...p.holes]).reduce((t, h) => t + h.reduce((q, c, i) => q + Math.hypot(c.x - h[(i + 1) % h.length]!.x, c.y - h[(i + 1) % h.length]!.y), 0), 0);
  expect(Math.abs(totalArea(r.row) + totalArea(parts) - polygonArea(s))).toBeLessThan(Math.max(tol, 0.5e-6 * edge));
  // The pieces themselves are cut on a 1e-6 m lattice, so a shared edge can show rounding when intersected: never wider than a line
  // anywhere, and no more of it than the edge is long.
  const over = intersection(r.row, parts); expect(over.filter((p) => !isLine(p))).toEqual([]); expect(totalArea(over)).toBeLessThan(Math.max(1e-4, 0.5e-6 * edge));
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) { const both = intersection([parts[i]!], [parts[j]!]); expect(both.filter((p) => !isLine(p))).toEqual([]); expect(totalArea(both)).toBeLessThan(1e-4); }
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

  it('tiles a sharp bend to within the lattice', () => {
    const r = generateRoads({ site: block, centrelines: [{ id: 'S0', roadClass: 'minor-local', points: [pt(256, 175), pt(262, 239), pt(137, 94)], corner: 0, culDeSac: false }], rules: dips });
    expectTiling(r, block);
  });

  it('counts rounding along a long street line as rounding (found by the property below: 1.4 millionths of a metre wide along 240 m)', () => {
    const streets = [[pt(207, 249), pt(67, 30)], [pt(30, 30), pt(68, 32)]];
    expectTiling(generateRoads({ site: block, centrelines: streets.map((points, i) => ({ id: `S${i}`, roadClass: 'minor-local', points, corner: 0, culDeSac: false })), rules: dips }), block);
  });

  it('property: blocks, remnants and right-of-way tile the site, with curves, bulbs and corners', async () => {
    const coord = fc.integer({ min: 30, max: 270 });
    const street = fc.record({
      pts: fc.array(fc.tuple(coord, coord), { minLength: 2, maxLength: 4 }),
      corner: fc.integer({ min: 0, max: 60 }),
      cul: fc.boolean(),
    });
    await fc.assert(fc.property(fc.array(street, { minLength: 1, maxLength: 3 }), (ss) => {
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

  // The by-law reading, independent of the generator: the front lot line is the run of the lot's boundary that lies on the
  // right-of-way (so it follows a court stem round onto its bulb), the rear lot line is the far end of the lot, and the
  // chord is taken where the centreline between their midpoints is the setback from the front lot line.
  const roads = generateRoads({ site: polygon(SAMPLE_SUBURB_SITE), centrelines: SAMPLE_SUBURB_STREETS.map((x) => ({ ...x, corner: x.corner ?? 30 })), rules });
  const lots = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 45 });
  const rowEdges = roads.row.flatMap((p) => [p.outer, ...p.holes].flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]!] as const)));
  const distSeg = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => {
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2)) : 0;
    return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
  };
  const onRow = (p: { x: number; y: number }, tol = 1e-3) => rowEdges.some(([a, b]) => distSeg(p, a, b) < tol);
  /** Drop spurs: a vertex where a line doubles back on itself. */
  const despur = (line: { x: number; y: number }[]) => {
    const out = [...line];
    for (let j = 1; j + 1 < out.length; ) {
      const a = out[j - 1]!, b = out[j]!, c = out[j + 1]!, ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      if (l > 0 && ux * vx + uy * vy < 0 && Math.abs(ux * vy - uy * vx) / l < 1e-3) { out.splice(j, 1); j = Math.max(1, j - 1); } else j++;
    }
    return out;
  };
  /**
   * Definition frontages of a lot: one per run of its boundary on the right-of-way. A lot with one street frontage has one
   * value. A through lot or a lot backing on another street has a front lot line on each, and the generator may take either.
   */
  const definitionFrontages = (ring: { x: number; y: number }[], frontSetback: number): number[] => {
    const n = ring.length;
    const on = ring.map((a, i) => onRow(a, 0.03) && onRow(ring[(i + 1) % n]!, 0.03) && onRow(pt((a.x + ring[(i + 1) % n]!.x) / 2, (a.y + ring[(i + 1) % n]!.y) / 2), 0.03));
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!on[i] || on[(i - 1 + n) % n]) continue;
      const run = [ring[i]!];
      let k = i;
      for (; on[k % n] && run.length <= n; k++) run.push(ring[(k + 1) % n]!);
      const front = despur(run);
      // A short stub at either end that turns sharply (over 45 degrees) is a street end beside a side lot line, not front lot line.
      const turnAt = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) => { const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
      const seg = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(b.x - a.x, b.y - a.y);
      let popped = 0, shifted = 0;
      while (front.length > 2 && seg(front[front.length - 2]!, front[front.length - 1]!) < 3 && turnAt(front[front.length - 3]!, front[front.length - 2]!, front[front.length - 1]!) > Math.PI / 4) { front.pop(); popped++; }
      while (front.length > 2 && seg(front[0]!, front[1]!) < 3 && turnAt(front[0]!, front[1]!, front[2]!) > Math.PI / 4) { front.shift(); shifted++; }
      if (front.slice(1).reduce((t, q, m) => t + Math.hypot(q.x - front[m]!.x, q.y - front[m]!.y), 0) < 1) continue;
      // Past the run: one side lot line, then the rear lot line, then the other side lot line back to the start.
      const first = (k + 1 - popped + n) % n, count = (i - 1 + shifted - first + 2 * n) % n + 1;
      const rear = despur(Array.from({ length: count }, (_, j) => ring[(first + j) % n]!));
      if (front.length >= 2 && rear.length >= 2) out.push(lotFrontageAtSetback(polygon(ring), front, rear, frontSetback).frontage);
    }
    return out;
  };

  it('matches what the lot generator reports for lots around a turning circle', () => {
    const c = roads.bulbs[1]!.centre;
    const rows: string[] = [], diffs: number[] = [], over: number[] = [];
    for (const l of lots.lots) {
      if (!l.polygon.outer.some((v) => Math.abs(Math.hypot(v.x - c.x, v.y - c.y) - R) < 0.05)) continue;
      const ds = definitionFrontages(l.polygon.outer, l.requirements.front!.value);
      if (!ds.length) continue;
      // The generator measures the front it was cut for: it matches one of the lot's front lot lines and exceeds none.
      const d = ds.reduce((best, x) => (Math.abs(x - l.frontage) < Math.abs(best - l.frontage) ? x : best));
      rows.push(`${l.id} gen ${l.frontage.toFixed(2)} def ${ds.map((x) => x.toFixed(2)).join('/')}`);
      over.push((l.frontage - Math.max(...ds)) / Math.max(...ds));
      diffs.push((l.frontage - d) / d);
    }
    expect(diffs.length, rows.join('; ')).toBeGreaterThan(0);
    // Never more generous than the definition, and most lots match it.
    expect(Math.max(...over), rows.join('; ')).toBeLessThan(1e-6);
    expect(diffs.filter((d) => Math.abs(d) < 0.05).length / diffs.length, rows.join('; ')).toBeGreaterThanOrEqual(0.75);
  });

  it('never reports more frontage than the definition, for every lot on the sample suburb', () => {
    const over: string[] = [];
    let compared = 0;
    for (const l of lots.lots) {
      // A corner lot's front lot line is the shorter of its two street lines (800.50(430)), a different reading from the curve definition.
      if (l.corner) continue;
      const ds = definitionFrontages(l.polygon.outer, l.requirements.front!.value);
      if (!ds.length) continue;
      compared++;
      if (l.frontage > Math.max(...ds) + 1e-6) over.push(`${l.id} gen ${l.frontage.toFixed(3)} def ${ds.map((x) => x.toFixed(3)).join('/')}`);
    }
    expect(compared).toBeGreaterThan(lots.lots.filter((l) => !l.corner).length * 0.8);
    expect(over, over.join('; ')).toEqual([]);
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

  // About 12 minutes with two test workers: lots are generated in the test, and the leftover steps are slow until the
  // redesign's Steps 1 to 4 replace them (docs/proposals/decision.md).
  it('proposes a collector with crescents and courts, then lays out lots with no console-worthy trouble', () => {
    const preset = findPattern('curvilinear')!.curve!;
    const accessPoints = solverAccess(fixtureAccess('fixtures/curvilinear-site.json'), site.outer);
    const p = proposeCurvilinear({ site, accessPoints, collector: collectorSpec, local: localSpec, lotDepth: DEFAULTS.lotDepth, spacing: preset.spacing, courtLength: preset.courtLength, bulbRadius: 15.25, sway: preset.sway });
    expect(p.centrelines.length).toBeGreaterThan(2);
    expect(p.centrelines.some((c) => c.culDeSac)).toBe(true);
    const roads = generateRoads({ site, centrelines: p.centrelines.map((c) => ({ ...c, corner: c.corner ?? 30 })), rules });
    expectTiling(roads, site);
    // Junctions across a street line up or sit 60 m apart (OPEN_QUESTIONS Y4, Y5), so four-way crossings are drawn and carry their traffic control advisory; nothing else is flagged.
    expect(roads.violations.filter((v) => v.ruleId !== 'design.junction.trafficControl')).toEqual([]);
    expect(roads.bulbs.length).toBeGreaterThan(0);
    const lots = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 45 });
    expect(lots.lots.length).toBeGreaterThan(60);
    // Lots on bulbs are measured at the setback; most pass.
    expect(lots.lots.filter((l) => l.status === 'pass').length / lots.lots.length).toBeGreaterThan(0.5);
    // A whole proposal and lot fabric on a 9 ha site: a few seconds, more on a loaded machine.
  }, 1_500_000);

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
      // Lot depth comes from the typology (designLotDepth), not the preset.
      expect((x.curve as Record<string, unknown>).lotDepth).toBeUndefined();
      expect(x.curve!.spacing).toBeGreaterThan(0);
    }
  });
});

const R15 = 15.25;
function rectRing(x0: number, y0: number, x1: number, y1: number) { return [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]; }
