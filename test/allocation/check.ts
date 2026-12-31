/** What every plan with its land allocated is held to. */
import { expect } from 'vitest';
import { allocate, GROWTH, landlocked, noStreet, planOf, unallocated, type Allocated } from '../../src/app/allocate.ts';
import { migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { polygonArea } from '../../src/geometry/index.ts';
import { undecided } from '../../src/generators/lots/hand.ts';

export function held(doc: Doc): Allocated {
  const got = allocate(doc); if ('none' in got) throw new Error(got.none); const { plan } = got.plan, f = plan.fabric;
  expect(unallocated(f)).toEqual([]); expect(noStreet(f.lots)).toBe(0); expect(landlocked(plan)).toEqual([]);
  expect(f.lots.filter((l) => l.status === 'action').map((l) => l.id)).toEqual([]);
  // Pieces too small to be land are rounding, and are counted.
  for (const r of f.remnants.filter(undecided)) expect(polygonArea(r.polygon)).toBeLessThan(0.5);
  // A block that is fixed keeps its outline, and grows no more than it may.
  for (const b of doc.planned.filter((x) => x.keep)) expect(plan.doc.planned.find((x) => x.id === b.id)!.ring).toEqual(b.ring);
  for (const j of got.plan.joined ?? []) expect(j.share).toBeLessThanOrEqual(GROWTH + 1e-3);
  // It comes out the same from its saved form.
  const again = planOf(migrateDoc(JSON.parse(JSON.stringify(plan.doc)))).fabric;
  expect(again.lots.map((l) => l.polygon)).toEqual(f.lots.map((l) => l.polygon)); expect(again.lanes.map((l) => l.polygon)).toEqual(f.lanes.map((l) => l.polygon));
  return got.plan;
}
