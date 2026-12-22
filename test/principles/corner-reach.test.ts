/** Loop streets and courts reach the corners of a site (SPEC 6.3). Synthetic fixtures, streets only. */
import { describe, expect, it } from 'vitest';
import { difference, offset, polygon, pt, totalArea } from '../../src/geometry/index.ts';
import { layoutStreets } from '../fabricChecks.ts';
import { fixtureAccess, readJson } from '../helpers.ts';

/** Share of a site farther from every street than a deep lot (45 m), with its shape stretched by `sx` and `sy`. */
const unreached = (file: string, sx = 1, sy = 1) => {
  const site = (readJson(file) as { site: number[][] }).site.map(([x, y]) => pt(x! * sx, y! * sy));
  const access = fixtureAccess(file).map((a) => ({ ...a, at: pt(a.at.x * sx, a.at.y * sy) }));
  const { roads } = layoutStreets(site, 'propose', 'curvilinear', undefined, access);
  return totalArea(difference([polygon(site)], offset(roads.row, 45))) / totalArea([polygon(site)]);
};

describe('streets reach the corners of the site', () => {
  // The site as drawn, and stretched: one shape alone would not show the rule holds.
  for (const [sx, sy, most] of [[1, 1, 0.02], [0.97, 1, 0.025], [1.02, 1.02, 0.046]] as const) {
    it(`leaves little of the curvilinear site beyond a deep lot (stretched ${sx} by ${sy})`, () => {
      expect(unreached('fixtures/curvilinear-site.json', sx, sy)).toBeLessThan(most);
    }, 60_000);
  }
  it('brings the last court of the L-shaped site within 60 m of the far corner', () => {
    const file = 'fixtures/curvilinear-l-site.json';
    const site = (readJson(file) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));
    const { roads } = layoutStreets(site, 'propose', 'curvilinear', undefined, fixtureAccess(file));
    // The corner at the foot of the L, away from its upright: farthest right, then lowest.
    const c = site.reduce((m, q) => (q.x - q.y > m.x - m.y ? q : m));
    const gap = Math.min(...roads.row.flatMap((p) => p.outer).map((q) => Math.hypot(q.x - c.x, q.y - c.y)));
    // It was 80 m off, and the corner had no way in.
    expect(gap).toBeLessThan(60);
  }, 60_000);
  it('gives the right-of-way no spike or empty piece along the site boundary', () => {
    const file = 'fixtures/curvilinear-l-site.json';
    const site = (readJson(file) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));
    const { roads } = layoutStreets(site, 'propose', 'curvilinear', undefined, fixtureAccess(file));
    // No street runs to a corner of this site, so no corner is a point of the right-of-way: one was, on a spike of no width.
    expect(site.filter((c) => roads.row.some((p) => p.outer.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < 0.01)))).toEqual([]);
    expect(roads.row.length).toBe(1);
  }, 60_000);
});
