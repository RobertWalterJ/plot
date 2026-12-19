/**
 * The validity gate (SPEC 7.3): every layout Plot returns has no orphan piece, every lot within its frontage, area
 * and shape rules, no jagged side or rear lot lines, and no hairline blocks. Property test over random four-sided
 * sites, every layout style and random access points. Sites and access points are synthetic.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { pt, type Pt } from '../../src/geometry/index.ts';
import type { SiteAccess } from '../../src/app/access.ts';
import { validityFaults } from '../../src/generators/lots/validity.ts';
import { orphans, runLayout } from '../fabricChecks.ts';

const STYLES = ['hierarchy', 'grid', 'cluster'] as const;

/** A point a share of the way along edge i of the ring. */
const along = (ring: Pt[], i: number, t: number): Pt => {
  const a = ring[i % ring.length]!, b = ring[(i + 1) % ring.length]!;
  return pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
};

describe('the validity gate holds on every layout (property)', () => {
  it('random sites, styles and access points: no orphans, no failing or jagged lots, no hairline blocks', async () => {
    const corner = fc.tuple(fc.integer({ min: -30, max: 30 }), fc.integer({ min: -30, max: 30 }));
    const access = fc.record({ edge: fc.integer({ min: 0, max: 3 }), t: fc.integer({ min: 25, max: 75 }), riro: fc.boolean() });
    await fc.assert(fc.asyncProperty(
      fc.tuple(corner, corner, corner, corner), fc.constantFrom(...STYLES), fc.array(access, { minLength: 1, maxLength: 2 }),
      async (k, style, pts) => {
        const site = [pt(k[0][0], k[0][1]), pt(320 + k[1][0], k[1][1]), pt(320 + k[2][0], 240 + k[2][1]), pt(k[3][0], 240 + k[3][1])];
        // Two points never share an edge, so the street between them does not run along the boundary.
        const seen = new Set<number>();
        const points: SiteAccess[] = pts.filter((p) => !seen.has(p.edge) && seen.add(p.edge)).map((p, i) => ({
          id: `a${i}`, at: along(site, p.edge, p.t / 100), externalClass: 'major-local', movement: p.riro && i > 0 ? 'right-in-right-out' : 'full',
        }));
        const r = runLayout(site, 'propose', 'curvilinear', style, points);
        const faults = validityFaults({ lots: r.fab.lots, remnants: r.fab.remnants, row: r.roads.row });
        expect(faults, `${style} ${JSON.stringify(k)} ${JSON.stringify(pts)}: ${faults.map((f) => `${f.kind} ${f.ref} ${f.detail}`).join('; ')}`).toEqual([]);
        expect(orphans(r)).toEqual([]);
        expect(r.fab.remnants.every((x) => x.kind === 'block')).toBe(true);
      },
    ), { numRuns: 9, seed: 23 });
  }, 600_000);
});
