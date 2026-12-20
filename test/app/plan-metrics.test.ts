/**
 * Plan quality on the curvilinear test sites, measured the way a subdivision planner reads a draft plan:
 * how many lots, how many had to be merged, how much land is left as back land (blocks and remnants that are not
 * a deliberate park or walkway), orphan pieces, red remnants over 1 m², and lots far larger than the median for their typology.
 * The bounds hold today's results so a change that makes the plan worse shows up; SPEC.md 7.3 gives the targets.
 * Sites: the Sample suburb and the 10 ha site (src/app/sample.ts) and fixtures/curvilinear-*.json, all synthetic.
 * The style rows propose streets in the grid and cluster layout styles (SPEC 6.1); the others use the default hierarchy.
 */
import { describe, expect, it } from 'vitest';
import { pt, type Pt } from '../../src/geometry/index.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { lotSizedOpenLand, planMetrics, runLayout, splittableLots, type Layout } from '../fabricChecks.ts';
import { validityFaults } from '../../src/generators/lots/validity.ts';
import { fixtureAccess, readJson } from '../helpers.ts';

const ring = (f: string): Pt[] => (readJson(f) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));

/*
 * Bounds after Phase 9 (December 2026): leftover frontage pieces become lots where a legal lot fits (as drawn, cut square
 * to the street, or sharing the side line with the lot beside), lots with room for two legal lots are split, and a
 * strip takes one typology, or runs of one, so a face keeps few widths. Lot counts on the hand-sketched Sample suburb,
 * the curvilinear sites and the cluster sites recovered; the 10 ha hierarchy and grid rows fell slightly, since lots no
 * longer run past the depth grace and the mix is kept within its target. The open land and splittable lot counts start
 * here; their target is 0.
 * Bounds after the Phase 8 cutter (December 2026). Lot counts dropped from Phase 7e (SPEC 7.3 table): every lot now
 * passes the whole gate as it is cut, with no repair pass, and runs no division passes are left open. On the L site
 * five lots took landlocked corner land (merged 6.1%). On the 10 ha grid four knuckle lots at inside bends are over
 * 1.6 times the median (OPEN_QUESTIONS Y19).
 * Earlier: bounds after Phase 7e (December 2026). Leftover land goes to the lots (SPEC 7.3): what is not a lot is street,
 * a park or walkway block meeting its rules, or a conservation block the cluster style placed. So no orphan, no lot
 * failing a rule, no hairline block, and back land 0 on every row but one: the grid style on the Sample suburb keeps
 * three pieces (a triangle at the west corner and two slivers at the east row ends) that no lot can take within its
 * rules. The gate also reads shape regularity (notched and jagged lots, parts narrower than the width floor, a street
 * contact under the minimum, more corners than the budget); those faults are bounded here at today's counts until the
 * run re-cut clears them. Merged is counted two ways: the current counting (a fold of under
 * FOLD_MERGE_SHARE of a lot's area does not mark it merged) and the counting before Phase 7c (any fold over a sliver
 * marks it), which now counts every lot that took leftover land. SPEC 7.3 has the table.
 */
const sites: { name: string; make: () => Layout; minLots: number; maxMerged: number; maxMergedOld: number; maxBackLand: number; maxRed: number; maxOversized: number; maxIrregular: number; maxOpenLotSized: number; maxSplittable: number }[] = [
  { name: 'Sample suburb', make: () => runLayout(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS as never, 'curvilinear'), minLots: 138, maxMerged: 0.069, maxMergedOld: 0.341, maxBackLand: 0, maxRed: 0, maxOversized: 5, maxIrregular: 220, maxOpenLotSized: 4, maxSplittable: 4 },
  { name: 'curvilinear-site', make: () => runLayout(ring('fixtures/curvilinear-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-site.json')), minLots: 143, maxMerged: 0.036, maxMergedOld: 0.263, maxBackLand: 0, maxRed: 0, maxOversized: 4, maxIrregular: 184, maxOpenLotSized: 3, maxSplittable: 7 },
  { name: 'curvilinear-l-site', make: () => runLayout(ring('fixtures/curvilinear-l-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-l-site.json')), minLots: 90, maxMerged: 0.062, maxMergedOld: 0.206, maxBackLand: 0, maxRed: 0, maxOversized: 6, maxIrregular: 146, maxOpenLotSized: 2, maxSplittable: 2 },
  { name: 'curvilinear-narrow-site', make: () => runLayout(ring('fixtures/curvilinear-narrow-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-narrow-site.json')), minLots: 114, maxMerged: 0.01, maxMergedOld: 0.027, maxBackLand: 0, maxRed: 0, maxOversized: 3, maxIrregular: 64, maxOpenLotSized: 0, maxSplittable: 0 },
  { name: '10 ha site, hierarchy', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS), minLots: 127, maxMerged: 0.026, maxMergedOld: 0.128, maxBackLand: 0, maxRed: 0, maxOversized: 25, maxIrregular: 49, maxOpenLotSized: 3, maxSplittable: 2 },
  { name: '10 ha site, grid', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'grid', SAMPLE_SUBDIVISION_ACCESS), minLots: 182, maxMerged: 0.006, maxMergedOld: 0.037, maxBackLand: 0, maxRed: 0, maxOversized: 11, maxIrregular: 35, maxOpenLotSized: 1, maxSplittable: 2 },
  { name: '10 ha site, cluster', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'cluster', SAMPLE_SUBDIVISION_ACCESS), minLots: 67, maxMerged: 0.061, maxMergedOld: 0.194, maxBackLand: 0, maxRed: 0, maxOversized: 2, maxIrregular: 90, maxOpenLotSized: 8, maxSplittable: 0 },
  { name: 'Sample suburb, grid', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'grid', SAMPLE_SUBURB_ACCESS), minLots: 176, maxMerged: 0.016, maxMergedOld: 0.042, maxBackLand: 0.0062, maxRed: 0, maxOversized: 11, maxIrregular: 134, maxOpenLotSized: 5, maxSplittable: 2 },
  { name: 'Sample suburb, cluster', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'cluster', SAMPLE_SUBURB_ACCESS), minLots: 66, maxMerged: 0.022, maxMergedOld: 0.212, maxBackLand: 0, maxRed: 0, maxOversized: 4, maxIrregular: 123, maxOpenLotSized: 9, maxSplittable: 0 },
];

describe('plan metrics on the curvilinear test sites', () => {
  for (const s of sites) {
    describe(s.name, () => {
      const r = s.make();
      const m = planMetrics(r);
      it('keeps its lot count', () => expect(m.lots).toBeGreaterThanOrEqual(s.minLots));
      it('merges few lots', () => expect(m.mergedShare).toBeLessThanOrEqual(s.maxMerged));
      it('merges few lots, counted as before Phase 7c', () => expect(m.mergedOldShare).toBeLessThanOrEqual(s.maxMergedOld));
      it('leaves no orphan piece (SPEC 7.3)', () => expect(m.orphans).toBe(0));
      const faults = validityFaults({ lots: r.fab.lots, remnants: r.fab.remnants, row: r.roads.row, futureConnections: r.doc.accessPoints.filter((a) => a.movement === 'future-connection').map((a) => a.at), relief: false });
      const irregular = (k: string) => ['notched', 'jagged', 'narrow', 'pinched-frontage', 'vertices', 'no-envelope', 'sharp-angle', 'hull', 'topology'].includes(k);
      it('passes the validity gate on every lot rule and leftover piece (SPEC 7.3)', () => expect(faults.filter((f) => !irregular(f.kind) && !(f.kind === 'back-land' && s.maxBackLand > 0))).toEqual([]));
      it('holds shape faults (notches, bends, width, corners, envelope, angles, hull, topology) to today\'s count (SPEC 7.3)', () => expect(faults.filter((f) => irregular(f.kind)).length).toBeLessThanOrEqual(s.maxIrregular));
      it('leaves little back land', () => expect(m.backLandShare).toBeLessThanOrEqual(s.maxBackLand));
      it('leaves few red remnants over 1 m²', () => expect(m.redRemnants).toBeLessThanOrEqual(s.maxRed));
      it('has few lots over 1.6 times the median for their typology, bulb pie lots aside', () => expect(m.oversized.length, m.oversized.join(',')).toBeLessThanOrEqual(s.maxOversized));
      // Target 0 for both (SPEC 7.3): bounded at today's counts until the cutter can make every such piece a lot.
      it('leaves little open land with the frontage and area of a lot (conservation land aside)', () => expect(lotSizedOpenLand(r).length).toBeLessThanOrEqual(s.maxOpenLotSized));
      it('leaves few lots with room for two legal lots (corner, knuckle and pocket lots within 2.5 times the median aside)', () => { const big = splittableLots(r); expect(big.length, big.join(',')).toBeLessThanOrEqual(s.maxSplittable); });
    });
  }

  it('labels usable leftover land as a park or walkway block rather than back land', () => {
    // The 10 ha site: its leftover land beyond the outer rows is wide and open to a street.
    const m = planMetrics(runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS));
    expect(m.openSpaceShare).toBeGreaterThan(0);
  });
});
