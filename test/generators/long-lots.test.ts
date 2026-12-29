/** Undivided land is not one long lot (SPEC 26.4, roadmap C15). Invented sites. */
import { describe, expect, it } from 'vitest';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { layoutStreets } from '../fabricChecks.ts';

const box = (w: number, h: number) => [pt(0, 0), pt(w, 0), pt(w, h), pt(0, h)];
/** A block between two streets, `w` m along them and `deep` m from one to the other, less the streets' own halves. */
function between(w: number, deep: number): Doc {
  const d = migrateDoc({
    ...layoutStreets(box(300, 300), [], 'curvilinear', 'grid').doc, mode: 'subdivision', maxLotDepth: 45, accessPoints: [], planned: [], brief: [], openSpace: [], boundary: box(w, deep + 20),
    streets: [{ id: 's', points: [pt(0, 10), pt(w, 10)], roadClass: 'minor-local' }, { id: 'n', points: [pt(0, deep + 10), pt(w, deep + 10)], roadClass: 'minor-local' }],
  } as never);
  return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) };
}
const reach = (r: readonly Pt[]) => Math.max(...r.flatMap((a) => r.map((b) => Math.hypot(a.x - b.x, a.y - b.y))));

describe('land too deep for lots', () => {
  it('is left undecided, not hidden in one lot that runs through the block', () => {
    const { lots, remnants } = layoutOf(between(36, 180)).fabric;
    for (const l of lots) expect(reach(l.polygon.outer), l.id).toBeLessThan(130);
    expect(remnants.reduce((s, r) => s + polygonArea(r.polygon), 0)).toBeGreaterThan(36 * 60);
  }, 60_000);
});
