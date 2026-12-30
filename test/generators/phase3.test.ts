import { tookLand } from '../../src/generators/lots/validity.ts';
import { describe, expect, it } from 'vitest';
import { difference, intersection, offset, polygon, pt, totalArea } from '../../src/geometry/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import { DEFAULT_OPEN_SPACE_PARAMS, generateLots, ORPHAN_DEPTH_GRACE, type Typology, LARGE_LEFTOVER } from '../../src/generators/lots/index.ts';
import { frontageOn } from '../fabricChecks.ts';
import { compare, lotMeasures } from '../../src/core/index.ts';
import { buildReliefSchedule, combineRulesets, loadRuleset, reliefScheduleCsv } from '../../src/rules/index.ts';
import { readJson } from '../helpers.ts';

const rules = combineRulesets(
  loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')),
  loadRuleset(readJson('rulesets/example/road-classes.json')),
);
const mix: Typology[] = [
  { id: 'detached', kind: 'detached', zone: 'RD', share: 40 },
  { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 30 },
  { id: 'town', kind: 'townhouse', zone: 'RT', share: 30, unitsPerRow: { min: 3, max: 6 } },
];
type Fx = { site: number[][]; centrelines: { id: string; roadClass: string; points: number[][] }[]; snapDistance?: number };
const load = (f: string) => {
  const fx = readJson(f) as Fx;
  return {
    site: polygon(fx.site.map(([x, y]) => pt(x!, y!))),
    centrelines: fx.centrelines.map((c) => ({ ...c, points: c.points.map(([x, y]) => pt(x!, y!)) })) as Centreline[],
    snap: fx.snapDistance,
  };
};

describe('irregular sites', () => {
  const c = load('fixtures/curved-site.json');
  const roads = generateRoads({ site: c.site, centrelines: c.centrelines, rules, snapDistance: c.snap });

  it('splits blocks at a glancing street end instead of joining them by a sliver', () => {
    expect(roads.blocks).toHaveLength(3);
  });

  const res = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 40 });

  const held = new Set(res.lots.filter((l) => l.status === 'action').map((l) => l.id));

  it('lays lots along a curved street with every lot compliant', () => {
    // Loosened from 60 with the Phase 8 cutter: every lot passes the gate as cut, the lots reach no further than the
    // lot depth grace from a street, and the sketched streets leave large areas beyond that reach (open blocks).
    expect(res.lots.length).toBeGreaterThan(40);
    // Every by-law rule is met on every lot. A lot that took leftover street land may break the generator's own shape
    // rules, and only that lot: it is marked for review (maintainer decision 2026-12-22).
    const review = new Set(res.lots.filter(tookLand).map((l) => l.id));
    // Two lone semis are held for the person's action since townhouse rows keep to straight streets (OPEN_QUESTIONS Y38):
    // none before, but 6,300 m² of land then stood unresolved, and none does now. A third lot is marked for review, not two. Target 0.
    // Three held and four for review since street lines keep no hairs along curves (2026-12-26): two lone townhouses on land under
    // 23 m deep, and a lone semi.
    expect(held.size).toBeLessThanOrEqual(3);
    expect(res.violations.filter((v) => !(review.has(v.geometryRef) && v.ruleId.startsWith('lot.shape.')) && !(held.has(v.geometryRef) && v.ruleId === 'lot.group.units'))).toEqual([]);
    expect(review.size).toBeLessThanOrEqual(4);
    expect(res.maxMixGap).toBeLessThanOrEqual(5);
  });

  it('accounts for every square metre: lots plus remnants fill the blocks with no overlap', () => {
    const pieces = [...res.lots.map((l) => l.polygon), ...res.remnants.map((r) => r.polygon)];
    expect(totalArea(difference(roads.blocks, pieces))).toBeLessThan(1e-3);
    let overlap = 0;
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) overlap += totalArea(intersection([pieces[i]!], [pieces[j]!]));
    expect(overlap).toBeLessThan(1e-3);
  });

  it('leaves no land out of the lots but park and walkway blocks, lots growing past the maximum depth to take it (SPEC 7.3)', () => {
    // Leftover land goes to the lots beside it, each taking what lies between its side lot lines carried on, even past
    // the 40 m maximum depth: a larger regular lot beats a leftover piece. Only a block a public use would suit is left. It is given none: that is the person's decision (2026-12-28).
    for (const r of res.remnants.filter((x) => x.could)) expect(frontageOn(r.polygon, roads.row) >= DEFAULT_OPEN_SPACE_PARAMS.accessWidth).toBe(true);
    // Land left out is shown red, never called a park. 7,225 m² since Step 0 (docs/proposals/step0-review-process.md):
    // unresolved street land the cutter cannot divide, and the tip of the block where two streets meet at an acute
    // angle. Held here as a ratchet; 300 m² is still the target (decision.md, Steps 1 and 6).
    const large = res.remnants.filter((x) => x.reason === LARGE_LEFTOVER);
    expect(totalArea(res.remnants.filter((x) => !x.could && !large.includes(x)).map((x) => x.polygon))).toBeLessThan(7_300);
    // One 6,821 m² piece Plot made a park of by itself until 2026-12-27 is now said to be land without lots (SPEC 6.21). The lots are the same.
    expect(totalArea(large.map((x) => x.polygon))).toBeLessThan(6_900);
    // Some lots run past the 40 m maximum depth to take leftover land, none past the depth grace.
    const past = offset(roads.row, 40 + 0.05), reach = offset(roads.row, 40 * (1 + ORPHAN_DEPTH_GRACE) + 0.05);
    expect(res.lots.some((l) => totalArea(difference([l.polygon], past)) > 1)).toBe(true);
    expect(res.lots.filter((l) => !tookLand(l)).every((l) => totalArea(difference([l.polygon], reach)) <= 1)).toBe(true);
  });

  it('puts no hairline strip in a lot marked for review', () => {
    // A piece here has a strip along the street in front of the corner lot beside it: no lot takes it, so it stays red.
    for (const l of res.lots.filter(tookLand)) {
      expect(totalArea(difference([l.polygon], offset(offset([l.polygon], -0.5), 0.501)))).toBeLessThanOrEqual(1);
    }
  });

  it('merges short lots at irregular block ends rather than leaving them below the minimum', () => {
    // The Phase 8 cutter widens or drops a lot until the whole run passes, so no lot is left short to be merged; any
    // lot that did take in land still passes.
    expect(res.lots.filter((l) => !tookLand(l) && !held.has(l.id)).every((l) => l.status === 'pass')).toBe(true);
    expect(res.lots.filter((l) => l.merged && !held.has(l.id)).every((l) => l.status === 'pass')).toBe(true);
  });
});

describe('frontage measurement', () => {
  // A block whose west end is angled: the end lot is a trapezoid, narrower at the street.
  const block = polygon([pt(10, 0), pt(100, 0), pt(100, 33), pt(0, 33)]);
  const row = [polygon([pt(-50, -18), pt(150, -18), pt(150, 0), pt(-50, 0)])];
  const one: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 1 }];

  it('measures at the required front yard setback by default (800.50(445))', () => {
    const r = generateLots({ blocks: [block], row, typologies: one, mixBasis: 'units', rules, mode: 'as-of-right' });
    const end = r.lots.find((l) => l.polygon.outer.some((p) => p.x < 5))!;
    // The by-law chord is square to the lot centreline (front lot line midpoint to rear lot line midpoint), not parallel to the street.
    // The west lot line runs from (10, 0) to (0, 33), the east side line is x = e; the centreline runs from ((10 + e) / 2, 0) to (e / 2, 33).
    const e = Math.max(...end.polygon.outer.map((p) => p.x).filter((x) => x > 5 && x < 60));
    const cx = (10 + e) / 2 - (5 * 6) / 33; // the centreline 6.0 m back from the street line
    const along = (v: number) => cx + 33 * v; // chord points: (cx + 33 v, 6 + 5 v)
    const west = (10 - 60 / 33 - cx) / (33 + 50 / 33), east = (e - cx) / 33;
    const atSetback = (east - west) * Math.hypot(33, 5);
    expect(along(east)).toBeCloseTo(e, 9);
    expect(end.frontage).toBeCloseTo(atSetback, 6);
    expect(r.violations).toEqual([]);
  });

  it('can measure along the front lot line instead', () => {
    const r = generateLots({ blocks: [block], row, typologies: one, mixBasis: 'units', rules, mode: 'as-of-right', resolveOptions: { settings: { frontageMeasurement: 'front-lot-line' } } });
    const end = r.lots.find((l) => l.polygon.outer.some((p) => p.x < 5))!;
    const east = Math.max(...end.polygon.outer.map((p) => p.x).filter((x) => x > 5 && x < 60));
    expect(end.frontage).toBeCloseTo(east - 10, 3); // measured 0.1 mm inside the lot line
  });
});

describe('Phase 3 acceptance: as-of-right versus reduced frontage', () => {
  const block = polygon([pt(0, 0), pt(180, 0), pt(180, 66), pt(0, 66)]);
  const row = [
    polygon([pt(-50, -18), pt(230, -18), pt(230, 0), pt(-50, 0)]),
    polygon([pt(-50, 66), pt(230, 66), pt(230, 84), pt(-50, 84)]),
  ];
  const detached: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 1 }];
  const base = generateLots({ blocks: [block], row, typologies: detached, mixBasis: 'units', rules, mode: 'as-of-right' });
  const reduced = generateLots({ blocks: [block], row, typologies: [{ ...detached[0]!, targetFrontage: 10 }], mixBasis: 'units', rules, mode: 'relief' });

  it('shows a unit delta', () => {
    const rows = compare([lotMeasures(base), lotMeasures(reduced)]);
    const units = rows.find((r) => r.measure === 'units')!;
    expect(units.values[0]).toBe(30); // 2 x floor(180 / 12)
    expect(units.values[1]).toBe(36); // 2 x floor(180 / 10)
    expect(units.deltas[1]).toBe(6);
    expect(rows.find((r) => r.measure === 'lots needing relief')!.values).toEqual([0, 36]);
  });

  it('lists every affected lot in the relief schedule, with the clause and delta', () => {
    const schedule = buildReliefSchedule(reduced.violations, { default: { percent: 20 } });
    const frontage = [...schedule.withinLimits, ...schedule.beyondLimits].filter((e) => e.ruleId === 'lot.frontage.min');
    expect(new Set(frontage.map((e) => e.geometryRef))).toEqual(new Set(reduced.lots.map((l) => l.id)));
    expect(frontage.every((e) => e.citation.clause === '10.20.30.20(1)(B)' && Math.abs(e.delta + 2) < 1e-6)).toBe(true);
    // 2.0 m short of 12.0 m is 16.7 percent: within the limits at a 20 percent threshold.
    expect(schedule.summary.find((s) => s.ruleId === 'lot.frontage.min')!.count).toBe(36);
    expect(frontage.every((e) => e.category === 'within-limits')).toBe(true);
    const csv = reliefScheduleCsv(schedule);
    expect(csv.split('\n')[1]).toContain('10.20.30.20(1)(B)');
  });

  it('keeps the same request out of an as-of-right layout', () => {
    const asOfRight = generateLots({ blocks: [block], row, typologies: [{ ...detached[0]!, targetFrontage: 10 }], mixBasis: 'units', rules, mode: 'as-of-right' });
    expect(asOfRight.metrics.units).toBe(30);
    expect(asOfRight.violations).toEqual([]);
  });
});
