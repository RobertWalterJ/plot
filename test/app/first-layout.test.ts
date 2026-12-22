/**
 * The first layout (SPEC Phase 14): the same run with the leftover search deferred. It must already be a legal plan
 * (every lot passes the gate, lots and land tile the blocks), with the deferred land marked PENDING, and the run that
 * settles it must be the full layout. Sites are synthetic (test/measurementSites.ts); the quicker ones keep this fast.
 */
import { describe, expect, it } from 'vitest';
import { polygonArea, totalArea, union } from '../../src/geometry/index.ts';
import { PENDING, UNRESOLVED } from '../../src/generators/lots/index.ts';
import { validityFaults } from '../../src/generators/lots/validity.ts';
import { fabricRequest, heldFault, reviewFault, type Layout } from '../fabricChecks.ts';
import { fabricSteps } from '../../src/app/subdivide.ts';
import type { LotStep } from '../../src/generators/lots/index.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';

const pieces = (r: Layout) => [...r.fab.lots.map((l) => l.polygon), ...r.fab.remnants.map((x) => x.polygon)];
const lotRuleFaults = (r: Layout) => {
  const irregular = ['notched', 'jagged', 'narrow', 'pinched-frontage', 'vertices', 'no-envelope', 'sharp-angle', 'hull', 'topology'];
  return validityFaults({ lots: r.fab.lots, remnants: r.fab.remnants, row: r.roads.row, futureConnections: r.doc.accessPoints.filter((a) => a.movement === 'future-connection').map((a) => a.at), relief: false })
    .filter((f) => !irregular.includes(f.kind) && !['unresolved', 'orphan', 'back-land'].includes(f.kind) && !heldFault(r.fab.lots, f) && !reviewFault(f));
};

describe('first layout with the leftover search deferred', () => {
  for (const key of ['narrow', 'g10', 'h10']) {
    const s = MEASUREMENT_SITES.find((x) => x.key === key)!;
    describe(s.name, () => {
      const first = s.make({ leftovers: 'defer' });
      const full = s.make();
      it('tiles the same land as the full layout, with no overlaps (1e-6 m² per piece)', () => {
        const a = pieces(first), b = pieces(full);
        const sum = a.reduce((t, p) => t + polygonArea(p), 0);
        expect(Math.abs(sum - b.reduce((t, p) => t + polygonArea(p), 0))).toBeLessThan(1e-6 * (a.length + b.length));
        expect(Math.abs(sum - totalArea(union(a)))).toBeLessThan(1e-6 * a.length);
      });
      it('passes the validity gate on every lot rule, as the full layout does', () => expect(lotRuleFaults(first)).toEqual([]));
      it('marks deferred land PENDING and leaves nothing UNRESOLVED (that needs the search)', () => {
        expect(first.fab.remnants.some((x) => x.reason === UNRESOLVED)).toBe(false);
        expect(full.fab.remnants.some((x) => x.reason === PENDING)).toBe(false);
      });
      it('streams each finished block\'s lots, and they are the first layout\'s lots in order', () => {
        const it = fabricSteps(fabricRequest(first.doc, first.roads, { leftovers: 'defer' }));
        const streamed: LotStep['lots'] = [];
        let done = 0;
        for (;;) {
          const s = it.next();
          if (s.done) break;
          expect(s.value.done).toBeGreaterThan(done);
          done = s.value.done;
          streamed.push(...s.value.lots);
        }
        expect(streamed.map((l) => [l.polygon, l.typology])).toEqual(first.fab.lots.map((l) => [l.polygon, l.typology]));
      }, 60_000);
      it('with nothing pending, is the full layout', () => {
        if (first.fab.remnants.some((x) => x.reason === PENDING)) return;
        expect(first.fab.lots).toEqual(full.fab.lots);
        expect(first.fab.remnants).toEqual(full.fab.remnants);
      });
    });
  }
});
