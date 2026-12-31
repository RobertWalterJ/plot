/** A lot that meets every rule stays a lot, however long it is: land is not handed back as belonging to nothing for being more than a lot wants. */
import { expect, it } from 'vitest';
import { blocksWithProgram } from '../../src/app/docmodel.ts';
import { evaluatePlan } from '../../src/app/planEvaluation.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import type { Pt } from '../../src/geometry/index.ts';
import { FORM_SITES } from '../formSites.ts';
const span = (r: readonly Pt[]) => Math.max(...r.flatMap((a) => r.map((b) => Math.hypot(a.x - b.x, a.y - b.y))));

it('keeps the long lots of a site whose streets, park and school are fixed, and counts their land past the wanted depth', () => {
  const d = FORM_SITES.fixed!, doc = { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) }, { roads, fabric: f } = layoutOf(doc), e = evaluatePlan(doc, roads, f), long = f.lots.filter((l) => span(l.polygon.outer) > 100);
  expect(f.remnants.filter((r) => r.use).map((r) => r.use).sort()).toEqual(['park', 'school']);
  expect(long.length).toBeGreaterThan(0); expect(long.every((l) => l.status === 'pass' && !!l.review)).toBe(true);
  expect(e.undecided.open).toBeLessThan(18_000); expect(e.deep.idle).toBeGreaterThan(10_000);
}, 120_000);
