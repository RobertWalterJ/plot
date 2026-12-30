/**
 * How far the lots of a plan move for a change in the land that no one could measure, with the streets held as they are
 * (SPEC 26.17). Three things are kept apart. The same input gives the same plan (repeatable). The same land in another form
 * gives the same plan (forms.ts). Nearly the same land gives nearly the same plan (steady), which is what this measures.
 */
import { intersection, labelPoint, offset, pointInPolygon, polygonArea, totalArea, type Polygon, type Pt } from '../src/geometry/index.ts';
import type { Doc } from '../src/app/docmodel.ts';
import { computeFabric, computeRoads, roadsAsked } from '../src/app/subdivide.ts';
import { fabricRequest } from './fabricChecks.ts';
import { FORM_SITES, outcome, proposed, siteOf, type Laid, type Outcome } from './formSites.ts';
import { FORMS, shared } from './forms.ts';

/** The review's own sites (2026-12-30), beside those of formSites.ts. */
const OF_REVIEW: Record<string, () => Doc> = {
  five: () => siteOf([[0, 0], [280, -30], [340, 170], [180, 300], [-30, 210]], [140, -15]),
  trapezoid: () => siteOf([[0, 0], [520, 40], [500, 190], [20, 160]], [260, 20]),
  nearSquare: () => siteOf([[0, 0], [300, 0], [300, 299], [0, 300]], [150, 0]),
};
export const STEADY_SITES: readonly string[] = [...Object.keys(FORM_SITES), ...Object.keys(OF_REVIEW)];
export const steadySite = (key: string): Doc => FORM_SITES[key] ?? OF_REVIEW[key]!();
/** How far a corner is moved (m): a rounding, a tenth and a whole millimetre, a survey's own error. */
export const NUDGES = [0.000005, 0.0001, 0.001, 0.01] as const;
/** The first corner of the outline, and the one half way round. */
export const cornersOf = (d: Doc): number[] => [0, d.boundary.length >> 1];
export const nudged = (d: Doc, corner: number, by: number): Doc => ({ ...d, boundary: d.boundary.map((p, i) => (i === corner ? { x: p.x + by, y: p.y } : p)) });

/** The lots of a project on the streets it holds. `more` is for a trial. */
export function laidOn(doc: Doc): Laid {
  const roads = computeRoads(roadsAsked(doc)); return { doc, roads, fabric: computeFabric(fabricRequest(doc, roads)) };
}
type Lot = { polygon: Polygon; typology: string };
const near = (a: Pt, b: Pt, d: number) => Math.hypot(a.x - b.x, a.y - b.y) < d;
/** The lot of `b` that stands where each lot of `a` does, whole outline against whole outline: all but a hundredth of either is on both. */
export function matched(a: readonly Lot[], b: readonly Lot[]): (number | null)[] {
  const at = b.map((l) => labelPoint(l.polygon));
  return a.map((l) => { const c = labelPoint(l.polygon), n = polygonArea(l.polygon), k = b.findIndex((o, i) => near(at[i]!, c, 5) && totalArea(intersection([l.polygon], [o.polygon])) > 0.99 * Math.max(n, polygonArea(o.polygon))); return k < 0 ? null : k; });
}
/** Which lots touch which along a line, by their place in the list. */
function touching(lots: readonly Lot[]): Set<string> {
  const out = new Set<string>(), grown = lots.map((l) => offset([l.polygon], 0.05)), at = lots.map((l) => labelPoint(l.polygon));
  for (let i = 0; i < lots.length; i++) for (let j = i + 1; j < lots.length; j++) if (near(at[i]!, at[j]!, 90) && totalArea(intersection(grown[i]!, [lots[j]!.polygon])) > 0.05) out.add(`${i}|${j}`);
  return out;
}
export interface Steady extends Outcome {
  /** Lots in the same place with the same kind of home. */ sameHome: number;
  /** Pairs of lots side by side or back to back that are so in both plans, of all such pairs in the first. */ sameBeside: number; beside: number;
  /** Street blocks, and those whose lots are all the same lots of the same kinds. */ blocks: number; sameBlocks: number;
  /** Whether each street block came out the same, by a place in it, in the order of the list. */ changed: Pt[];
  /** How much of the lot land is in blocks that the moved corner is not on, and changed all the same (m2). */ carried: number;
}
/** One plan set beside another on the same streets. `moved` is where the land was changed. */
export function steadiness(a: Laid, base: Laid, moved: Pt | null): Steady {
  const A = a.fabric!, B = base.fabric!, to = matched(B.lots, A.lots), pairs = touching(B.lots), also = touching(A.lots);
  const homes = to.map((k, i) => k !== null && A.lots[k]!.typology === B.lots[i]!.typology), order = (i: number, j: number) => (i < j ? `${i}|${j}` : `${j}|${i}`);
  const jobs = base.roads.blocks.map((b) => ({ polygon: b, of: B.lots.map((l, i) => ({ i, l })).filter(({ l }) => pointInPolygon(labelPoint(l.polygon), b)).map((x) => x.i), now: A.lots.filter((l) => pointInPolygon(labelPoint(l.polygon), b)).length })).filter((b) => b.of.length);
  const off = jobs.filter((b) => b.now !== b.of.length || b.of.some((i) => !homes[i])), here = (p: Polygon) => !!moved && offset([p], 1).some((q) => pointInPolygon(moved, q));
  return {
    ...outcome(a, FORMS[0]!, base), sameLots: to.filter((k) => k !== null).length, sameHome: homes.filter(Boolean).length, beside: pairs.size,
    sameBeside: [...pairs].filter((p) => { const [i, j] = p.split('|').map((x) => to[Number(x)]) as [number | null, number | null]; return i !== null && j !== null && also.has(order(i, j)); }).length,
    blocks: jobs.length, sameBlocks: jobs.length - off.length, changed: off.map((b) => labelPoint(b.polygon)),
    carried: off.filter((b) => !here(b.polygon)).reduce((n, b) => n + totalArea(b.of.map((i) => B.lots[i]!.polygon)), 0),
  };
}
export { proposed, shared };
