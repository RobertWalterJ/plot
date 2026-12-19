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
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { planMetrics, runLayout, type Layout } from '../fabricChecks.ts';
import { readJson } from '../helpers.ts';

const ring = (f: string): Pt[] => (readJson(f) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));

const sites: { name: string; make: () => Layout; minLots: number; maxMerged: number; maxBackLand: number; maxRed: number; maxOversized: number }[] = [
  { name: 'Sample suburb', make: () => runLayout(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS as never, 'curvilinear'), minLots: 171, maxMerged: 0.21, maxBackLand: 0.035, maxRed: 19, maxOversized: 1 },
  { name: 'curvilinear-site', make: () => runLayout(ring('fixtures/curvilinear-site.json'), 'propose', 'curvilinear'), minLots: 178, maxMerged: 0.18, maxBackLand: 0.035, maxRed: 14, maxOversized: 3 },
  { name: 'curvilinear-l-site', make: () => runLayout(ring('fixtures/curvilinear-l-site.json'), 'propose', 'curvilinear'), minLots: 127, maxMerged: 0.11, maxBackLand: 0.055, maxRed: 9, maxOversized: 5 },
  { name: 'curvilinear-narrow-site', make: () => runLayout(ring('fixtures/curvilinear-narrow-site.json'), 'propose', 'curvilinear'), minLots: 117, maxMerged: 0, maxBackLand: 1e-6, maxRed: 0, maxOversized: 0 },
  // Phase 7a layout styles on the 10 ha site and the Sample suburb.
  { name: '10 ha site, hierarchy', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'hierarchy'), minLots: 166, maxMerged: 0.08, maxBackLand: 0.01, maxRed: 7, maxOversized: 11 },
  { name: '10 ha site, grid', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'grid'), minLots: 185, maxMerged: 0.09, maxBackLand: 0.005, maxRed: 1, maxOversized: 6 },
  { name: '10 ha site, cluster', make: () => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'cluster'), minLots: 113, maxMerged: 0.06, maxBackLand: 0.005, maxRed: 5, maxOversized: 3 },
  { name: 'Sample suburb, grid', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'grid'), minLots: 195, maxMerged: 0.09, maxBackLand: 0.025, maxRed: 21, maxOversized: 12 },
  { name: 'Sample suburb, cluster', make: () => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'cluster'), minLots: 118, maxMerged: 0.12, maxBackLand: 0.01, maxRed: 5, maxOversized: 3 },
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
    const m = planMetrics(runLayout(ring('fixtures/curvilinear-l-site.json'), 'propose', 'curvilinear'));
    expect(m.openSpaceShare).toBeGreaterThan(0);
  });
});
