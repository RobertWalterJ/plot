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
import { planMetrics, runLayout, type Layout } from '../fabricChecks.ts';
import { validityFaults } from '../../src/generators/lots/validity.ts';
import { fixtureAccess, readJson } from '../helpers.ts';

const ring = (f: string): Pt[] => (readJson(f) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));

/*
 * Bounds after Phase 7d (December 2026). Every layout passes the validity gate (SPEC 7.3): no orphan pieces, every lot
 * within its rules, no jagged lot lines. Merged is counted two ways: the current counting (a fold of under
 * FOLD_MERGE_SHARE of a lot's area does not mark it merged) and the counting before Phase 7c (any fold over a sliver
 * marks it). Back land is every block without a public use, including blocks held for future development on a street.
 * Lot counts came down where the gate took out lots that failed a rule or had jagged lines, or where a block that reached
 * a street only through a hairline took the lot beside it; the grid bounds are the targets (185 and 195 lots); the
 * cluster is a conservation subdivision, with lots only in its development nodes. SPEC 7.3 has the table.
 */
const sites: { name: string; make: () => Layout; minLots: number; maxMerged: number; maxMergedOld: number; maxBackLand: number; maxRed: number; maxOversized: number }[] = [
  { name: 'Sample suburb', make: () => runLayout(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS as never, 'curvilinear'), minLots: 163, maxMerged: 0.068, maxMergedOld: 0.081, maxBackLand: 0.071, maxRed: 0, maxOversized: 2 },
  { name: 'curvilinear-site', make: () => runLayout(ring('fixtures/curvilinear-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-site.json')), minLots: 172, maxMerged: 0.036, maxMergedOld: 0.076, maxBackLand: 0.063, maxRed: 0, maxOversized: 3 },
  { name: 'curvilinear-l-site', make: () => runLayout(ring('fixtures/curvilinear-l-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-l-site.json')), minLots: 117, maxMerged: 0.052, maxMergedOld: 0.061, maxBackLand: 0.094, maxRed: 0, maxOversized: 3 },
  { name: 'curvilinear-narrow-site', make: () => runLayout(ring('fixtures/curvilinear-narrow-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-narrow-site.json')), minLots: 114, maxMerged: 0.01, maxMergedOld: 0.01, maxBackLand: 0.008, maxRed: 0, maxOversized: 1 },
  { name: '10 ha site, hierarchy', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS), minLots: 158, maxMerged: 0.026, maxMergedOld: 0.033, maxBackLand: 0.034, maxRed: 0, maxOversized: 14 },
  { name: '10 ha site, grid', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'grid', SAMPLE_SUBDIVISION_ACCESS), minLots: 185, maxMerged: 0.006, maxMergedOld: 0.032, maxBackLand: 0.0045, maxRed: 0, maxOversized: 7 },
  { name: '10 ha site, cluster', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'cluster', SAMPLE_SUBDIVISION_ACCESS), minLots: 80, maxMerged: 0.061, maxMergedOld: 0.072, maxBackLand: 0.033, maxRed: 0, maxOversized: 1 },
  { name: 'Sample suburb, grid', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'grid', SAMPLE_SUBURB_ACCESS), minLots: 195, maxMerged: 0.016, maxMergedOld: 0.021, maxBackLand: 0.012, maxRed: 0, maxOversized: 11 },
  { name: 'Sample suburb, cluster', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'cluster', SAMPLE_SUBURB_ACCESS), minLots: 90, maxMerged: 0.022, maxMergedOld: 0.054, maxBackLand: 0.03, maxRed: 0, maxOversized: 3 },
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
      it('passes the validity gate (SPEC 7.3)', () => expect(validityFaults({ lots: r.fab.lots, remnants: r.fab.remnants, row: r.roads.row, futureConnections: r.doc.accessPoints.filter((a) => a.movement === 'future-connection').map((a) => a.at), relief: false })).toEqual([]));
      it('leaves little back land', () => expect(m.backLandShare).toBeLessThanOrEqual(s.maxBackLand));
      it('leaves few red remnants over 1 m²', () => expect(m.redRemnants).toBeLessThanOrEqual(s.maxRed));
      it('has few lots over 1.6 times the median for their typology, bulb pie lots aside', () => expect(m.oversized.length, m.oversized.join(',')).toBeLessThanOrEqual(s.maxOversized));
    });
  }

  it('labels usable leftover land as a park or walkway block rather than back land', () => {
    // The 10 ha site: its leftover land beyond the outer rows is wide and open to a street.
    const m = planMetrics(runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS));
    expect(m.openSpaceShare).toBeGreaterThan(0);
  });
});
