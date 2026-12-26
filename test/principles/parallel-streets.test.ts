/** The grid worked out from the lot (SPEC 6.3): one lot depth, parallel curves that share a centre, bends and street-line corners. */
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt, totalArea, difference, intersection, type Pt } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { distToLine } from '../../src/principles/curvilinear.ts';
import { proposeStreetLayout, type StreetLayoutInput } from '../../src/principles/hierarchy.ts';
import { generateRoads, type RoadInput } from '../../src/generators/roads/index.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { LAYOUT_DEFAULTS } from '../../src/principles/presets.ts';
import { layoutStreets } from '../fabricChecks.ts';
import { streetChecks } from '../../src/app/streetModel.ts';
import { readJson } from '../helpers.ts';

const D = 32, W = 18;
const input = (ring: Pt[], at: Pt, extra: Partial<StreetLayoutInput> = {}): StreetLayoutInput => ({
  site: polygon(ring), accessPoints: [{ id: 'a', at, externalClass: 'collector', movement: 'full' }],
  collector: { roadClass: 'collector', width: W, minRadius: 70 }, local: { roadClass: 'local', width: W, minRadius: 40 },
  lotDepth: D, maxLotDepth: 45, spacing: 105, courtLength: 85, bulbRadius: 0, sway: 0.2, style: 'grid', junctionSpacing: 60,
  bendRadius: 16, grid: { ...LAYOUT_DEFAULTS.grid }, cluster: { ...LAYOUT_DEFAULTS.cluster }, ...extra,
});
/** An invented site whose long top side bends twice, and one that is a plain rectangle. */
const BENT = [pt(0, 0), pt(620, 0), pt(700, 330), pt(420, 470), pt(200, 470), pt(-80, 330)];
const PLAIN = [pt(0, 0), pt(420, 0), pt(420, 330), pt(0, 330)];

describe('streets worked out from the lot', () => {
  it('finds one lot depth for the rows round the edge and the rows inside', () => {
    const r = proposeStreetLayout(input(PLAIN, pt(100, 0)));
    const ys = [...new Set(r.centrelines.flatMap((c) => c.points.slice(1).flatMap((q, i) => (Math.abs(q.y - c.points[i]!.y) < 1e-6 && Math.abs(q.x - c.points[i]!.x) > D ? [q.y.toFixed(3)] : []))))].map(Number).sort((a, b) => a - b);
    const edge = ys[0]! - W / 2, inside = (ys[1]! - ys[0]! - W) / 2;
    expect(ys.length).toBeGreaterThanOrEqual(3);
    // Within half a metre: the depths are found to that and no closer where other ways of laying the grid tie.
    expect(Math.abs(edge - inside)).toBeLessThan(0.5);
    expect(Math.abs(edge - D) / D).toBeLessThanOrEqual(0.15);
  });

  it('runs the long streets parallel to a side that bends, on curves that share a centre', () => {
    const r = proposeStreetLayout(input(BENT, pt(300, 0)));
    const long = r.centrelines.filter((c) => c.id.startsWith('G') && c.points.length > 2).map((c) => filletPolyline(c.points, c.corner ?? 0));
    expect(long.length).toBeGreaterThanOrEqual(2);
    long.sort((a, b) => a[a.length >> 1]!.y - b[b.length >> 1]!.y);
    // The same way apart all along the middle half of the two, round the bends too.
    const [a, b] = [long[0]!, long[1]!], gaps = a.slice(Math.floor(a.length / 4), Math.ceil((a.length * 3) / 4)).map((q) => distToLine(q, b));
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.5);
    expect(gaps[0]!).toBeGreaterThan(2 * D * 0.85 + W - 0.5);
    expect(gaps[0]!).toBeLessThan(2 * D * 1.15 + W + 0.5);
  });

  it('gives the same streets each time, and straight ones at a bearing the person typed', () => {
    const at = pt(300, 0), sig = (x: StreetLayoutInput) => JSON.stringify(proposeStreetLayout(x).centrelines.map((c) => c.points));
    expect(sig(input(BENT, at))).toBe(sig(input(BENT, at)));
    const typed = proposeStreetLayout(input(BENT, at, { grid: { ...LAYOUT_DEFAULTS.grid, orientation: 0 } }));
    for (const c of typed.centrelines.filter((x) => x.id.startsWith('G') && x.roadClass === 'collector' && x.points.length === 2)) expect(Math.min(Math.abs(c.points[0]!.y - c.points[1]!.y), Math.abs(c.points[0]!.x - c.points[1]!.x))).toBeLessThan(1e-6);
  });

  it('turns right-angle corners on the bend radius, marked as bends', () => {
    const bends = proposeStreetLayout(input(PLAIN, pt(100, 0))).centrelines.filter((c) => c.bend);
    expect(bends.length).toBeGreaterThan(0);
    for (const c of bends) expect(c.corner! + W / 2).toBeCloseTo(16, 9);
  });
});

describe('street bends and corners in the right-of-way', () => {
  const rules = combineRulesets(loadRuleset(readJson('rulesets/example/road-classes.json')));
  const site = polygon([pt(0, 0), pt(300, 0), pt(300, 260), pt(0, 260)]);
  const lay = (extra: Partial<RoadInput> = {}, lines: RoadInput['centrelines'] = [
    { id: 'P', roadClass: 'local', points: [pt(60, 0), pt(60, 180), pt(300, 180)], corner: 8, bend: true },
    { id: 'G', roadClass: 'local', points: [pt(200, 0), pt(200, 180)] },
  ]) => generateRoads({ site, rules, centrelines: lines, ...extra });

  it('reports the outside radius of a bend and does not judge it as a curve', () => {
    const road = lay().roads.find((r) => r.id === 'P')!;
    expect(road.minRadius).toBeNull();
    expect(road.bendRadius).toBeCloseTo(8 + road.width / 2, 9);
  });

  it('rounds corners of the street line where the rules give no radius, and tiles the site', () => {
    const square = lay(), round = lay({ streetLineCorner: 5 });
    expect(totalArea(round.row)).toBeGreaterThan(totalArea(square.row) + 2 * 25 * (1 - Math.PI / 4) - 0.5);
    for (const r of [square, round]) {
      const all = [...r.row, ...r.blocks, ...r.remnants];
      expect(Math.abs(totalArea(all) - polygonArea(site))).toBeLessThan(1e-3);
      expect(totalArea(difference([site], all))).toBeLessThan(1e-3);
      expect(totalArea(intersection(r.row, r.blocks))).toBeLessThan(1e-3);
    }
  });

  it('leaves no step in the street line where a street narrows round a curve', () => {
    const arc = Array.from({ length: 12 }, (_, i) => { const a = Math.PI - (i * 6 * Math.PI) / 180; return pt(260 + 160 * Math.cos(a), 60 + 160 * Math.sin(a)); });
    const r = lay({}, [{ id: 'A', roadClass: 'collector', points: [pt(100, 0), arc[0]!] }, { id: 'B', roadClass: 'local', points: arc }]);
    expect(r.roads[0]!.width).toBeGreaterThan(r.roads[1]!.width);
    for (const b of r.blocks) b.outer.forEach((q, i, ring) => {
      const p = ring[(i + ring.length - 1) % ring.length]!, n = ring[(i + 1) % ring.length]!, l = Math.hypot(n.x - q.x, n.y - q.y), m = Math.hypot(q.x - p.x, q.y - p.y);
      // A step is a very short edge set square across the line.
      if (Math.min(l, m) > 1e-4 && l < 0.05) expect(Math.abs((q.x - p.x) * (n.y - q.y) - (q.y - p.y) * (n.x - q.x)) / (l * m)).toBeLessThan(0.7);
    });
  });

  it('says what a bend is judged by, and that no standard was found where there is none', () => {
    const at = [{ id: 'a0', at: pt(100, 0), externalClass: 'collector', movement: 'full' }] as never;
    for (const [town, status] of [['vaughan', 'meets'], ['kitchener', 'note']] as const) {
      const { doc, roads } = layoutStreets(PLAIN, 'propose', 'curvilinear', 'grid', at, { engineering: `street-standards/${town}`, regular: true, plan: 'off' });
      const bend = roads.roads.find((r) => r.bendRadius !== undefined)!;
      expect(streetChecks(doc, roads, null, bend.id).find((x) => x.id === 'bend')!.status).toBe(status);
      if (town === 'kitchener') expect(streetChecks(doc, roads, null, bend.id).find((x) => x.id === 'bend')!.text).toContain('No standard was found');
    }
  });
});
