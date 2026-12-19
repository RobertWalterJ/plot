/**
 * Plan quality on the curvilinear test sites, measured the way a subdivision planner reads a draft plan:
 * how many lots, how many had to be merged, how much land is left as back land (blocks and remnants that are not
 * a deliberate park or walkway), red remnants over 1 m², and lots far larger than the median for their typology.
 * The bounds hold today's results so a change that makes the plan worse shows up; SPEC.md 7.3 gives the targets.
 * Sites: the Sample suburb and the 10 ha site (src/app/sample.ts) and fixtures/curvilinear-*.json, all synthetic.
 * The style rows propose streets in the grid and cluster layout styles (SPEC 6.1); the others use the default hierarchy.
 */
import { describe, expect, it } from 'vitest';
import { pt, type Pt } from '../../src/geometry/index.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { planMetrics, runLayout, type Layout } from '../fabricChecks.ts';
import { fixtureAccess, readJson } from '../helpers.ts';

const ring = (f: string): Pt[] => (readJson(f) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));

/*
 * Bounds after Phase 7c (December 2026). Two changes moved them, so both baselines are kept here (SPEC 7.3 has the table):
 * the network now meets the boundary only at the confirmed access points (each site has synthetic ones), which changed
 * the proposed streets; then the lot generator keeps side lot lines square through the curb return where a court's
 * stem opens into its turning circle, and a fold of under a tenth of a lot's area no longer marks it merged.
 */
const sites: { name: string; make: () => Layout; minLots: number; maxMerged: number; maxBackLand: number; maxRed: number; maxOversized: number }[] = [
  { name: 'Sample suburb', make: () => runLayout(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS as never, 'curvilinear'), minLots: 174, maxMerged: 0.1, maxBackLand: 0.027, maxRed: 21, maxOversized: 3 },
  { name: 'curvilinear-site', make: () => runLayout(ring('fixtures/curvilinear-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-site.json')), minLots: 182, maxMerged: 0.09, maxBackLand: 0.028, maxRed: 22, maxOversized: 3 },
  { name: 'curvilinear-l-site', make: () => runLayout(ring('fixtures/curvilinear-l-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-l-site.json')), minLots: 130, maxMerged: 0.1, maxBackLand: 0.055, maxRed: 12, maxOversized: 4 },
  { name: 'curvilinear-narrow-site', make: () => runLayout(ring('fixtures/curvilinear-narrow-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-narrow-site.json')), minLots: 116, maxMerged: 0.01, maxBackLand: 1e-6, maxRed: 0, maxOversized: 1 },
  // Phase 7a layout styles on the 10 ha site and the Sample suburb.
  { name: '10 ha site, hierarchy', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS), minLots: 164, maxMerged: 0.06, maxBackLand: 0.007, maxRed: 6, maxOversized: 14 },
  { name: '10 ha site, grid', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'grid', SAMPLE_SUBDIVISION_ACCESS), minLots: 184, maxMerged: 0.09, maxBackLand: 0.009, maxRed: 13, maxOversized: 6 },
  { name: '10 ha site, cluster', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'cluster', SAMPLE_SUBDIVISION_ACCESS), minLots: 75, maxMerged: 0.01, maxBackLand: 0.044, maxRed: 1, maxOversized: 1 },
  { name: 'Sample suburb, grid', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'grid', SAMPLE_SUBURB_ACCESS), minLots: 189, maxMerged: 0.08, maxBackLand: 0.101, maxRed: 16, maxOversized: 3 },
  { name: 'Sample suburb, cluster', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'cluster', SAMPLE_SUBURB_ACCESS), minLots: 87, maxMerged: 0.07, maxBackLand: 0.015, maxRed: 6, maxOversized: 2 },
];

describe('plan metrics on the curvilinear test sites', () => {
  for (const s of sites) {
    describe(s.name, () => {
      const m = planMetrics(s.make());
      it('keeps its lot count', () => expect(m.lots).toBeGreaterThanOrEqual(s.minLots));
      it('merges few lots', () => expect(m.mergedShare).toBeLessThanOrEqual(s.maxMerged));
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
