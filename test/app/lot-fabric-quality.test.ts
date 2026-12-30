/**
 * Lot fabric quality on the sample suburb (curved streets, courts, a crescent)
 * and on the straight grid, run through the same pipeline the app uses.
 * These are layout checks a planner would make by eye: side lines square to
 * the street, no deep slivers, no lot spanning two streets, little unassigned
 * land, and every square metre accounted for.
 */
import { tookLand } from '../../src/generators/lots/validity.ts';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { closestOnSegment, difference, intersection, offset, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { freshDoc, makeRoot, bindingFor, centrelinesOf } from '../../src/app/docmodel.ts';
import { applyPattern } from '../../src/app/pattern.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { computeRoads, computeFabric, buildPrinciples } from '../../src/app/subdivide.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { passOrHeld } from '../fabricChecks.ts';

function run(which: 'suburb' | 'grid') {
  let doc = freshDoc();
  if (which === 'suburb') {
    doc = { ...doc, mode: 'subdivision', boundary: SAMPLE_SUBURB_SITE, engineeringId: 'toronto-dips/local-streets', streets: SAMPLE_SUBURB_STREETS.map((x) => ({ ...x })), zones: makeRoot(SAMPLE_SUBURB_SITE, 'subdivision') };
    doc = { ...doc, ...applyPattern(doc, findPattern('curvilinear')!) };
  } else {
    doc = { ...doc, mode: 'subdivision', boundary: SAMPLE_SUBDIVISION_SITE, streets: SAMPLE_SUBDIVISION_STREETS.map((x) => ({ ...x })), zones: makeRoot(SAMPLE_SUBDIVISION_SITE, 'subdivision') };
  }
  const binding = bindingFor(doc, doc.zones.id);
  const roads = computeRoads({ site: polygon(doc.boundary), streets: centrelinesOf(doc.streets), binding, minBlockArea: DEFAULTS.minBlockArea });
  const jobs = roads.blocks.map((p, i) => ({ id: `b${i}`, name: `B${i + 1}`, polygon: p, program: 'lot_fabric' as const, binding }));
  const fab = computeFabric({
    blocks: jobs, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: doc.lotMix.mixBasis, parkingParams: toParkingParams(doc.params),
    maxLotDepth: doc.maxLotDepth ?? undefined, lotDepth: DEFAULTS.lotDepth, maxDepthRatio: DEFAULTS.maxDepthRatio, principles: buildPrinciples(doc, roads),
  });
  return { doc, roads, fab };
}

const suburb = run('suburb');
const grid = run('grid');

/** Edges of a ring that lie along a right-of-way edge. */
function onStreet(a: Pt, b: Pt, rings: Pt[][], site: Pt[]): { dir: Pt } | null {
  const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  const onSite = (p: Pt) => site.some((s, k) => closestOnSegment(p, s, site[(k + 1) % site.length]!).dist < 0.02);
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    // A right-of-way edge along the site boundary (where a street is cut off at the edge) is not frontage.
    if (onSite(p) && onSite(q)) continue;
    if (closestOnSegment(m, p, q).dist < 0.02 && closestOnSegment(a, p, q).dist < 0.02 && closestOnSegment(b, p, q).dist < 0.02) {
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { dir: pt((q.x - p.x) / l, (q.y - p.y) / l) };
    }
  }
  return null;
}

/**
 * Angle (degrees) between each shared side lot line and the street normal
 * where it leaves the street. The street direction is read from the lot's own
 * front edges beside that point.
 */
function sideLineAngles(r: ReturnType<typeof run>): { lot: number; corner: boolean; angle: number }[] {
  const rings = r.roads.row.flatMap((p) => [p.outer, ...p.holes]);
  const lots = r.fab.lots;
  const out: { lot: number; corner: boolean; angle: number }[] = [];
  for (const l of lots) {
    const ring = l.polygon.outer, n = ring.length;
    const street = ring.map((a, i) => onStreet(a, ring[(i + 1) % n]!, rings, r.doc.boundary));
    for (let i = 0; i < n; i++) {
      // A side line starts where a run of street frontage ends.
      const prev = street[(i - 1 + n) % n], here = street[i];
      if (!(prev && !here) && !(!prev && here)) continue;
      const front = (prev ?? here)!.dir;
      const a = ring[i]!;
      // Follow the side line inward over its straight first stretch.
      const step = prev ? 1 : -1;
      const b = ring[(i + step + n) % n]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 2) continue;
      // Shared with a neighbour: a lot on the other side of its midpoint.
      const mid = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const probes = [pt(mid.x + nx * 0.05, mid.y + ny * 0.05), pt(mid.x - nx * 0.05, mid.y - ny * 0.05)];
      const owners = lots.filter((o) => o !== l && probes.some((p) => totalArea(intersection([o.polygon], [polygon([pt(p.x - 0.01, p.y - 0.01), pt(p.x + 0.01, p.y - 0.01), pt(p.x + 0.01, p.y + 0.01), pt(p.x - 0.01, p.y + 0.01)])])) > 0)).length;
      if (!owners) continue;
      const cos = Math.abs(((b.x - a.x) * front.x + (b.y - a.y) * front.y) / len);
      out.push({ lot: l.number, corner: l.corner, angle: (Math.asin(Math.min(1, cos)) * 180) / Math.PI });
    }
  }
  return out;
}

const unassignedShare = (r: ReturnType<typeof run>) =>
  totalArea(r.fab.remnants.filter((x) => x.kind !== 'block').map((x) => x.polygon)) / totalArea(r.roads.blocks);

describe('lot fabric on the sample suburb (curvilinear pattern)', () => {
  it('reaches a suburban net density (one unit a lot, over block area)', () => {
    const net = suburb.fab.lots.length / (totalArea(suburb.roads.blocks) / 1e4);
    // Before this rework: 81 lots, 8.7 units/ha. The rest of the blocks are labelled back land.
    // The improved sample streets gave 178 lots (20.5 units/ha) before the lot shape rules; with them, at first 134 (15.4),
    // and 167 (19.2) once the generator cut well-shaped lots in the first place rather than merging the misshapen ones.
    // The validity gate (SPEC 7.3) then took it to 163 (18.8): blocks that reached the street only through a hairline
    // of no width, or through a ring pinched to a point, are orphans, and each took the lot beside it to become a
    // block on the street. Phase 7e (no land left out of the lots, regular lots) took it to 162.
    // The Phase 8 cutter (every lot passes the whole gate as cut, no repair) takes it to 123.
    expect(suburb.fab.lots.length).toBeGreaterThanOrEqual(123);
    // 14.3 units/ha net with the Phase 8 cutter (over 18.5 before).
    expect(net).toBeGreaterThan(14);
  });

  it('runs interior side lot lines within 5 degrees of the street normal', () => {
    const interior = sideLineAngles(suburb).filter((s) => !s.corner);
    // Fewer lots with the Phase 8 cutter (123 from 162), so fewer interior side lot lines: 187 (from over 200).
    expect(interior.length).toBeGreaterThan(180);
    const off = interior.filter((s) => s.angle > 5);
    // A few lots meet a court stem where it opens into its bulb, or the inside of the crescent. 3% before Phase 7e:
    // a side lot line now runs straight from front to rear across a lot that took in leftover land.
    expect(off.length / interior.length, JSON.stringify(off)).toBeLessThan(0.04);
  });

  it('meets every standard as of right, with almost no lot deeper than five times its width', () => {
    // A lot that took leftover land is for a person to review, and may pass Plot's own shape limits only (SPEC 7.3).
    const review = suburb.fab.lots.filter(tookLand);
    expect(review.length).toBeLessThanOrEqual(2);
    expect(review.every((l) => l.violations.every((v) => v.ruleId.startsWith('lot.shape.')))).toBe(true);
    expect(suburb.fab.lots.filter((l) => !tookLand(l)).every(passOrHeld)).toBe(true);
    const narrow = suburb.fab.lots.filter((l) => l.depth / l.frontage > DEFAULTS.maxDepthRatio);
    expect(narrow.length).toBeLessThanOrEqual(3);
    // 1.1 times before Phase 7e: a lot that takes in the leftover land behind it may run deeper (SPEC 7.3, Leftovers).
    expect(Math.max(...suburb.fab.lots.map((l) => l.depth / l.frontage))).toBeLessThan(1.3 * DEFAULTS.maxDepthRatio);
  });

  it('keeps each lot on one street, or two that meet at its corner', () => {
    const roads = suburb.roads.roads;
    const touching = suburb.fab.lots.map((l) => roads.filter((rd) => totalArea(intersection(offset([l.polygon], 0.05), rd.row)) > 0.01));
    const meet = (a: typeof roads[number], b: typeof roads[number]) => totalArea(intersection(offset(a.row, 0.05), b.row)) > 0.01;
    const bad = touching.filter((ts) => ts.some((a, i) => ts.slice(i + 1).some((b) => !meet(a, b))));
    // None before Phase 7e. A leftover piece with its own frontage that no lot could take keeping one street now joins
    // the lot behind it as a last resort (SPEC 7.3, Leftovers): a lot on two streets beats land left out of the lots.
    expect(bad.length).toBeLessThanOrEqual(6);
  });

  it('leaves under 8% of the blocks unassigned; the rest of the non-lot land is labelled', () => {
    expect(unassignedShare(suburb)).toBeLessThan(0.08);
    for (const x of suburb.fab.remnants) expect(x.reason.length).toBeGreaterThan(0);
  });

  it('tiles the site: right-of-way, lots, remnants and walkways, with no gaps or overlaps', () => {
    const site = polygon(suburb.doc.boundary);
    const pieces: Polygon[] = [...suburb.roads.row, ...suburb.roads.remnants, ...suburb.fab.lots.map((l) => l.polygon), ...suburb.fab.remnants.map((r) => r.polygon), ...suburb.fab.walkways.flatMap((w) => w.polygon), ...suburb.fab.openSpace];
    const sum = pieces.reduce((s, p) => s + polygonArea(p), 0);
    // Arcs put new vertices on Clipper's micron lattice: the tolerance is that of the curved road tests.
    expect(Math.abs(sum - polygonArea(site))).toBeLessThan(0.05);
    expect(totalArea(difference([site], pieces))).toBeLessThan(0.05);
  });
});

describe('lot fabric on the straight grid', () => {
  it('keeps the grid layout: lots square to the street, nothing left over', () => {
    // 254 lots before the rework: 6 m town lots 33.5 m deep sit within six times their width, so none are widened.
    // 240 with the Phase 8 cutter (249 before): end lots now take the corner widening and the driveway clamp.
    expect(grid.fab.lots.length).toBeGreaterThanOrEqual(240);
    expect(sideLineAngles(grid).every((s) => s.angle < 1e-3)).toBe(true);
    expect(grid.fab.remnants.length).toBe(0);
    expect(grid.fab.lots.every((l) => l.status === 'pass')).toBe(true);
  });
});

/**
 * Clipper keeps coordinates on a 1e-6 m lattice, and each lot is cut from its band by its own boolean
 * operations, so edges shared by neighbours can each move by a micron: the same tolerance as the curved
 * road tests (a 100 mm by 1 mm sliver over a whole block). Phase 8 loosens it to 2e-4: the cutter drops hairline
 * crumbs of the lattice under 1e-4 m² each (LATTICE_CRUMB in src/generators/lots/index.ts) that no piece can take
 * within its rules, and two of them on one block reach 1.1e-4 m².
 */
const LATTICE = 2e-4;

describe('lot fabric partitions any block it is given', () => {
  const lotsFor = (block: Polygon, row: Polygon[]) => {
    const binding = bindingFor(grid.doc, grid.doc.zones.id);
    return computeFabric({
      blocks: [{ id: 'b0', name: 'B1', polygon: block, program: 'lot_fabric', binding }], row, typologies: grid.doc.lotMix.typologies, mixBasis: grid.doc.lotMix.mixBasis,
      parkingParams: toParkingParams(grid.doc.params), maxLotDepth: 45, lotDepth: DEFAULTS.lotDepth, maxDepthRatio: DEFAULTS.maxDepthRatio,
    });
  };

  it('lots and remnants fill a skewed block between two streets exactly (property)', async () => {
    await fc.assert(fc.property(
      fc.integer({ min: 50, max: 90 }), fc.integer({ min: 120, max: 260 }), fc.integer({ min: -25, max: 25 }), fc.integer({ min: -15, max: 15 }),
      (depth, length, skew, tilt) => {
        const a = pt(0, 0), b = pt(length, tilt), c = pt(length + skew, depth + tilt), d = pt(skew, depth);
        const block = polygon([a, b, c, d]);
        const row = [polygon([pt(-40, -20), pt(length + 40, tilt - 20), b, a]), polygon([d, c, pt(length + skew + 40, depth + tilt + 20), pt(skew - 40, depth + 20)])];
        const f = lotsFor(block, row);
        const pieces = [...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon)];
        const gap = totalArea(difference([block], pieces));
        let overlap = 0;
        for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) overlap += totalArea(intersection([pieces[i]!], [pieces[j]!]));
        return gap < LATTICE && overlap < LATTICE && totalArea(difference(pieces, [block])) < LATTICE && f.lots.length > 0;
      },
    ), { numRuns: 25, seed: 7 });
  }, 60_000);

  it('lots and remnants fill a block wrapped round a curve exactly (property)', async () => {
    await fc.assert(fc.property(fc.integer({ min: 40, max: 120 }), fc.integer({ min: 60, max: 150 }), (radius, sweep) => {
      // An annular sector: street on the inside arc, back land beyond.
      const arc = (r: number) => Array.from({ length: 25 }, (_, k) => { const t = (k / 24) * (sweep * Math.PI / 180); return pt(r * Math.cos(t), r * Math.sin(t)); });
      const inner = arc(radius), outer = arc(radius + 60).reverse();
      const block = polygon([...inner, ...outer]);
      const row = [polygon([...arc(radius - 16.5), ...[...inner].reverse()])];
      const f = lotsFor(block, row);
      const pieces = [...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon)];
      const gap = totalArea(difference([block], pieces));
      let overlap = 0;
      for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) overlap += totalArea(intersection([pieces[i]!], [pieces[j]!]));
      return gap < LATTICE && overlap < LATTICE && totalArea(difference(pieces, [block])) < LATTICE;
    }), { numRuns: 20, seed: 11 });
  }, 60_000);
});
