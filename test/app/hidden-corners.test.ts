/** Land behind a curve that no street reaches is divided by carrying the side lot lines through it, not wrapped by one lot (SPEC 7.3, OPEN_QUESTIONS Y23). */
import { expect, it } from 'vitest';
import { polygonArea, pt, totalArea, union } from '../../src/geometry/index.ts';
import { validityFaults } from '../../src/generators/lots/validity.ts';
import type { SiteAccess } from '../../src/app/access.ts';
import { runLayout } from '../fabricChecks.ts';

it('shares the corners outside a loop street among the lots that face them', () => {
  // Synthetic: a four-sided site a little off square, entered from the south and the north, with a loop inside, off a main street.
  const site = [pt(-1, -29), pt(329, 1), pt(324, 234), pt(3, 241)];
  const at = (id: string, a: number, b: number, t: number): SiteAccess => ({ id, at: pt(site[a]!.x + (site[b]!.x - site[a]!.x) * t, site[a]!.y + (site[b]!.y - site[a]!.y) * t), externalClass: 'local', movement: 'full' });
  const r = runLayout(site, 'propose', 'curvilinear', 'hierarchy', [at('n', 2, 3, 0.48), at('s', 0, 1, 0.56)], { lead: 'main' });
  expect(r.fab.remnants).toEqual([]);
  const faults = validityFaults({ lots: r.fab.lots, remnants: r.fab.remnants, row: r.roads.row });
  expect(faults.filter((f) => ['hull', 'jagged', 'notched', 'rear-neighbours', 'orphan', 'unresolved'].includes(f.kind))).toEqual([]);
  // The lots tile the blocks: no gap and no overlap.
  const lots = r.fab.lots.map((l) => l.polygon), sum = lots.reduce((s, p) => s + polygonArea(p), 0), walks = totalArea(r.fab.walkways.flatMap((w) => w.polygon));
  expect(Math.abs(sum - totalArea(union(lots)))).toBeLessThan(0.05);
  expect(Math.abs(sum + walks - totalArea(r.roads.blocks))).toBeLessThan(0.05);
}, 60_000);
