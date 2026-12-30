/**
 * Hard lot shape rules: every lot has real street frontage at the required
 * front yard setback (800.50(445)), keeps its width along its whole depth (no
 * necks), and has no spikes or wedges. The tolerances are generator
 * parameters (DEFAULT_SHAPE_PARAMS), and the width scale is the zoning
 * minimum frontage. Checked on every lot of the sample suburb and the three
 * curvilinear fixture sites, then as a property on random blocks.
 */
import { tookLand } from '../../src/generators/lots/validity.ts';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { closestOnSegment, polygon, pt, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { generateLots, DEFAULT_SHAPE_PARAMS, type Typology } from '../../src/generators/lots/index.ts';
import { distanceToRing } from '../../src/generators/roads/ends.ts';
import { lotFrontageAtSetback } from '../../src/generators/lots/frontage.ts';
import { cleanRing, measureShape, minInteriorAngle, widthThrough } from '../../src/generators/lots/shape.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { runLayout, type Layout } from '../fabricChecks.ts';
import { fixtureAccess, readJson } from '../helpers.ts';

const P = DEFAULT_SHAPE_PARAMS;
const ring = (f: { site: number[][] }): Pt[] => f.site.map(([x, y]) => pt(x!, y!));
const sites: [string, () => Layout][] = [
  ['Sample suburb (sample streets)', () => runLayout(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS as never, 'curvilinear')],
  ['curvilinear-site', () => runLayout(ring(readJson('fixtures/curvilinear-site.json') as never), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-site.json'))],
  ['curvilinear-l-site', () => runLayout(ring(readJson('fixtures/curvilinear-l-site.json') as never), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-l-site.json'))],
  ['curvilinear-narrow-site', () => runLayout(ring(readJson('fixtures/curvilinear-narrow-site.json') as never), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-narrow-site.json'))],
];

/** A polyline without spurs: vertices where it doubles straight back. */
function despur(line: Pt[]): Pt[] {
  const out = [...line];
  for (let j = 1; j + 1 < out.length; ) {
    const a = out[j - 1]!, b = out[j]!, c = out[j + 1]!, ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (l > 0 && ux * vx + uy * vy < 0 && Math.abs(ux * vy - uy * vx) / l < 1e-3) { out.splice(j, 1); j = Math.max(1, j - 1); } else j++;
  }
  return out;
}

/** The lot's front and rear lot lines read from its own boundary: the longest run on the right-of-way, and the boundary beyond the next side lot line. */
function lines(lotRing: Pt[], row: Polygon[]): { front: Pt[]; rear: Pt[] } | null {
  const edges = row.flatMap((p) => [p.outer, ...p.holes].flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]!] as const)));
  const nearestEdge = (p: Pt) => edges.reduce((best, e) => (closestOnSegment(p, e[0], e[1]).dist < closestOnSegment(p, best[0], best[1]).dist ? e : best), edges[0]!);
  const near = (p: Pt) => edges.some(([a, b]) => closestOnSegment(p, a, b).dist < 0.03);
  const n = lotRing.length;
  const on = lotRing.map((a, i) => { const b = lotRing[(i + 1) % n]!; return near(a) && near(b) && closestOnSegment(pt((a.x + b.x) / 2, (a.y + b.y) / 2), ...nearestEdge(pt((a.x + b.x) / 2, (a.y + b.y) / 2))).dist < 0.15; });
  let best: { front: Pt[]; rear: Pt[] } | null = null, bestLen = 0;
  for (let i = 0; i < n; i++) {
    if (!on[i] || on[(i - 1 + n) % n]) continue;
    const run = [lotRing[i]!];
    let k = i;
    for (; on[k % n] && run.length <= n; k++) run.push(lotRing[(k + 1) % n]!);
    const front = despur(run);
    const len = front.slice(1).reduce((t, q, m) => t + Math.hypot(q.x - front[m]!.x, q.y - front[m]!.y), 0);
    if (len <= bestLen) continue;
    const first = (k + 1) % n, count = (i - 1 - first + 2 * n) % n + 1;
    best = { front, rear: despur(Array.from({ length: count }, (_, j) => lotRing[(first + j) % n]!)) };
    bestLen = len;
  }
  return best;
}

describe('lot shape rules on the sample suburb and the fixture sites', () => {
  for (const [name, make] of sites) {
    describe(name, () => {
      const r = make();
      const minFrontage = (l: Layout['fab']['lots'][number]) => l.requirements.frontage!.value;
      const row = r.roads.row;

      // Three on the curvilinear site since sites are read from their own end (2026-12-30, SPEC 26.15, roadmap C42).
      if (name === 'curvilinear-site') it.fails('has at most two lots marked for review: not met now (C42)', () => expect(r.fab.lots.filter(tookLand).length).toBeLessThanOrEqual(2));
      it('has lots, all passing, none carrying a shape violation', () => {
        expect(r.fab.lots.length).toBeGreaterThan(20);
        // A lot that took leftover land is marked for a person to review: at most two, breaking only Plot's own shape limits
        // (or held for a missing partner, as any lot may be).
        const review = r.fab.lots.filter(tookLand);
        // On the L site, eight townhouse lots stand on land 20 to 22 m deep that no house plan fits, flagged where it was one 133 m wide lot before.
        expect(review.length).toBeLessThanOrEqual(name === 'curvilinear-l-site' ? 8 : name === 'curvilinear-site' ? 3 : 2);
        for (const l of review) expect(l.violations.filter((v) => !v.ruleId.startsWith('lot.shape.') && v.ruleId !== 'lot.group.units'), l.id).toEqual([]);
        for (const l of r.fab.lots.filter((x) => !tookLand(x))) {
          // pass, or held for the person's action with the group violation alone (SPEC 7.3).
          expect(l.status === 'pass' || (l.status === 'action' && l.violations.every((v) => v.ruleId === 'lot.group.units')), l.id).toBe(true);
          expect(l.violations.filter((v) => v.ruleId.startsWith('lot.shape')), l.id).toEqual([]);
        }
      });

      it('1. every lot reaches a street and meets the minimum frontage at the setback', () => {
        let wholeBlocks = 0;
        for (const l of r.fab.lots) {
          expect(l.frontage, l.id).toBeGreaterThanOrEqual(minFrontage(l) - 1e-6);
          // One lot on the L site is a whole block, inside the crescent, with a street all round it and so no rear line to
          // read: too small a block for two rows. Held at that one lot until the court work sizes crescents to their lots.
          const reached = l.polygon.outer.some((v) => row.some((q) => distanceToRing(v, q.outer) < 1e-3 || q.holes.some((h) => distanceToRing(v, h) < 1e-3)));
          expect(reached, `${l.id} has no boundary on a right-of-way`).toBe(true);
          if (!lines(l.polygon.outer, row)) wholeBlocks++;
        }
        expect(wholeBlocks).toBeLessThanOrEqual(name === 'curvilinear-l-site' ? 1 : 0);
      });

      /** Lots whose front and rear lines, read independently from the right-of-way, give the same frontage the generator reports. */
      const agreed = () => r.fab.lots.flatMap((l) => {
        const ln = lines(l.polygon.outer, row);
        if (!ln || l.corner || ln.front.length < 2 || ln.rear.length < 2) return [];
        const f = lotFrontageAtSetback(l.polygon, ln.front, ln.rear, l.requirements.front!.value).frontage;
        return Math.abs(f - l.frontage) <= 0.005 * l.frontage ? [{ l, ln }] : [];
      });

      it('reads most lots the same way twice, so the width and spike checks below cover them', () => {
        expect(agreed().length).toBeGreaterThan(0.5 * r.fab.lots.length);
      });

      it('2. no lot is narrower than the width limit anywhere between the setback and the rear', () => {
        const worst: string[] = [];
        // A lot marked for review took in leftover land and may be narrower somewhere: it is listed for the person instead.
        for (const { l, ln } of agreed().filter((x) => !tookLand(x.l))) {
          const m = measureShape(l.polygon, ln.front, ln.rear, l.requirements.front!.value, l.area, P);
          if (m.minWidth < P.minWidthFraction * minFrontage(l) - 1e-6) worst.push(`${l.id} ${m.minWidth.toFixed(2)} at ${m.minWidthAt.toFixed(1)} m`);
        }
        expect(worst, worst.join('; ')).toEqual([]);
      });

      it('3. no spikes: no interior angle under the limit, no wedge or notch', () => {
        const bad: string[] = [];
        for (const l of r.fab.lots) {
          const a = minInteriorAngle(cleanRing(l.polygon.outer), P.minEdgeForAngle);
          if (a < P.minAngleDeg - 1e-6) bad.push(`${l.id} angle ${a.toFixed(1)}`);
        }
        for (const { l, ln } of agreed()) {
          const m = measureShape(l.polygon, ln.front, ln.rear, l.requirements.front!.value, l.area, P);
          if (m.compactness < P.minCompactness - 1e-6) bad.push(`${l.id} compactness ${m.compactness.toFixed(2)}`);
        }
        expect(bad, bad.join('; ')).toEqual([]);
      });
    });
  }
});

describe('lot shape measures', () => {
  const rect = (w: number, d: number) => polygon([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]);
  it('reads a rectangle as full width, square corners, fully compact', () => {
    const m = measureShape(rect(12, 30), [pt(0, 0), pt(12, 0)], [pt(0, 30), pt(12, 30)], 6, 360, P);
    expect(m.landlocked).toBe(false);
    expect(m.minWidth).toBeCloseTo(12, 6);
    expect(m.minAngle).toBeCloseTo(90, 6);
    expect(m.compactness).toBeCloseTo(1, 2);
  });
  it('finds a neck partway along the depth', () => {
    const l = polygon([pt(0, 0), pt(12, 0), pt(12, 12), pt(8, 14), pt(8, 20), pt(12, 22), pt(12, 32), pt(0, 32), pt(0, 22), pt(4, 20), pt(4, 14), pt(0, 12)]);
    const m = measureShape(l, [pt(0, 0), pt(12, 0)], [pt(0, 32), pt(12, 32)], 6, 12 * 32 - 2 * 4 * 6 - 8 * 2, P);
    expect(m.minWidth).toBeCloseTo(4, 6);
    expect(m.minWidthAt).toBeGreaterThan(12);
    expect(m.minWidth).toBeLessThan(P.minWidthFraction * 12);
  });
  it('finds a spike and a wedge', () => {
    const spike = polygon([pt(0, 0), pt(12, 0), pt(12, 20), pt(40, 22), pt(12, 24), pt(12, 30), pt(0, 30)]);
    expect(minInteriorAngle(spike.outer, 1)).toBeLessThan(P.minAngleDeg);
    // A wide front with a thin arm running back: area over widest width times depth is low, and the arm fails the width test.
    const arm = polygon([pt(0, 0), pt(12, 0), pt(12, 16), pt(2, 16), pt(2, 40), pt(0, 40)]);
    const m = measureShape(arm, [pt(0, 0), pt(12, 0)], [pt(0, 40), pt(2, 40)], 6, 240, P);
    expect(m.compactness).toBeCloseTo(240 / (12 * Math.hypot(5, 40)), 2);
    expect(m.minWidth).toBeLessThan(P.minWidthFraction * 12);
  });
  it('calls a lot with no front lot line landlocked', () => {
    expect(measureShape(rect(12, 30), [], [pt(0, 30), pt(12, 30)], 6, 360, P).landlocked).toBe(true);
    expect(widthThrough(rect(12, 30), pt(20, 5), pt(1, 0))).toBe(0);
  });
});

describe('property: lots cut from random blocks keep their shape', () => {
  const rules = combineRulesets(loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')), loadRuleset(readJson('rulesets/toronto-dips/local-streets.json')));
  const mix: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 60 }, { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 40 }];
  it('every lot has street frontage, a steady width and no sharp angle', async () => {
    const skew = fc.integer({ min: -25, max: 25 });
    await fc.assert(fc.property(fc.integer({ min: 40, max: 160 }), fc.integer({ min: 30, max: 50 }), skew, skew, (w, d, sw, se) => {
      const block = polygon([pt(0, 0), pt(w, 0), pt(w + se, d), pt(sw, d)]);
      const row = [polygon([pt(-50, -18), pt(w + 50, -18), pt(w + 50, 0), pt(-50, 0)])];
      const res = generateLots({ blocks: [block], row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });
      for (const l of res.lots) {
        expect(l.violations.filter((v) => v.ruleId.startsWith('lot.shape')), l.id).toEqual([]);
        const o = l.polygon.outer;
        const front = o.filter((p) => Math.abs(p.y) < 1e-6).sort((a, b) => a.x - b.x);
        expect(front.length, l.id).toBeGreaterThanOrEqual(2);
        const top = Math.max(...o.map((p) => p.y));
        const rear = o.filter((p) => p.y > top - 1e-6).sort((a, b) => a.x - b.x);
        if (rear.length >= 2) {
          const m = measureShape(l.polygon, front, rear, l.requirements.front!.value, l.area, P);
          // Slack: the rear read here is the lot's top edge, which can differ from its own rear line on a skewed block.
          expect(m.minWidth, l.id).toBeGreaterThanOrEqual(0.9 * P.minWidthFraction * l.requirements.frontage!.value);
        }
        expect(minInteriorAngle(cleanRing(o), P.minEdgeForAngle), l.id).toBeGreaterThanOrEqual(P.minAngleDeg - 1e-6);
      }
    }), { numRuns: 40 });
  }, 120000);
});
