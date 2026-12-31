/** A long lot stays a lot, and what it holds past a wanted depth is counted, not hidden (SPEC 26.4, roadmap C15). Until 2026-12-31 its land was given back as undecided. Invented sites. */
import { describe, expect, it } from 'vitest';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { evaluatePlan } from '../../src/app/planEvaluation.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { pt, type Pt } from '../../src/geometry/index.ts';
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
  it('stays in a lot that meets every rule, marked for review, with the land past the wanted depth counted as idle', () => {
    const doc = between(36, 180), { roads, fabric } = layoutOf(doc), long = fabric.lots.filter((l) => reach(l.polygon.outer) > 130), { undecided, deep } = evaluatePlan(doc, roads, fabric);
    expect(long.length).toBeGreaterThan(0); for (const l of long) { expect(l.status, l.id).toBe('pass'); expect(l.review, l.id).toBeTruthy(); }
    expect(undecided.open + deep.idle).toBeGreaterThan(36 * 60); expect(deep.idle).toBeGreaterThan(0);
  }, 60_000);
});
