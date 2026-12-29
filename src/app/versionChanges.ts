/**
 * What changed between two saved versions of a plan (SPEC 24.6): the lots, streets and blocks of one against the other,
 * read from the finished geometry each was saved with. Nothing is laid out again to compare them. Pure functions.
 */
import { bounds, intersection, polygon, polygonArea, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { Lot } from '../generators/lots/index.ts';
import { BLOCK_LABELS } from './brief.ts';
import type { Doc } from './docmodel.ts';
import { parcelNow, staleDecisions } from './parcels.ts';
import type { FabricResult } from './subdivide.ts';

export interface VersionPlan { doc: Doc; fabric: Pick<FabricResult, 'lots' | 'remnants'> }
export interface LotChange { state: 'changed' | 'split' | 'merged' | 'gone' | 'new'; ring: Pt[]; /** The lot's number in the version it is in: the later one for a new lot, the earlier one for the rest. */ number: number }
export interface VersionChanges {
  lots: { same: number; /** The same outline, for another kind of home. */ rehoused: number; changes: LotChange[] };
  /** Names of the streets and blocks added, taken out or changed. */
  streets: { added: string[]; removed: string[]; changed: string[] }; blocks: { added: string[]; removed: string[]; changed: string[] };
  /** Decisions about lots in the later version that no longer sit on the lot they were made for. */
  stale: string[];
}
/** A lot is new where less than this share of it was in one lot before. */
const NEW = 0.5;
type Shape = Pick<Lot, 'polygon'>;
const covered = (l: Shape, by: readonly Shape[]): number => { const b = bounds(l.polygon.outer); return Math.max(0, ...by.map((o) => { const c = bounds(o.polygon.outer); return c.minX > b.maxX || c.maxX < b.minX || c.minY > b.maxY || c.maxY < b.minY ? 0 : totalArea(intersection([l.polygon], [o.polygon])); })) / polygonArea(l.polygon); };
const listed = <T extends { id: string }>(a: readonly T[], b: readonly T[], name: (x: T) => string, alike: (x: T, y: T) => boolean) => {
  const was = new Map(a.map((x) => [x.id, x])), now = new Map(b.map((x) => [x.id, x]));
  return { added: b.filter((x) => !was.has(x.id)).map(name), removed: a.filter((x) => !now.has(x.id)).map(name), changed: b.filter((x) => was.has(x.id) && !alike(was.get(x.id)!, x)).map(name) };
};
const text = (...x: unknown[]) => JSON.stringify(x);

export function versionChanges(a: VersionPlan, b: VersionPlan, streetName: (doc: Doc, id: string) => string = (_, id) => id): VersionChanges {
  let same = 0, rehoused = 0; const changes: LotChange[] = [], byId = new Map(b.fabric.lots.map((l) => [l.id, l]));
  for (const l of a.fabric.lots) {
    const now = parcelNow({ ring: l.polygon.outer }, b.fabric.lots);
    if (now.state === 'same') { if (byId.get(now.lot!)?.typology === l.typology) same++; else rehoused++; } else changes.push({ state: now.state, ring: l.polygon.outer, number: l.number });
  }
  for (const l of b.fabric.lots) if (covered(l, a.fabric.lots) < NEW) changes.push({ state: 'new', ring: l.polygon.outer, number: l.number });
  // A block's size is the one on the plan, once the streets and land beside it are settled.
  const blocks = (v: VersionPlan) => v.doc.planned.map((p) => { const own = v.fabric.remnants.filter((r) => r.planned === p.id); return { ...p, size: own.length ? own.reduce((n, r) => n + polygonArea(r.polygon), 0) : polygonArea(polygon(p.ring)) }; });
  return {
    lots: { same, rehoused, changes },
    streets: (() => { const at = new Map([...a.doc.streets.map((s) => [s.id, streetName(a.doc, s.id)] as const), ...b.doc.streets.map((s) => [s.id, streetName(b.doc, s.id)] as const)]); return listed(a.doc.streets, b.doc.streets, (s) => at.get(s.id)!, (x, y) => text(x.points, x.roadClass, x.corner, x.culDeSac) === text(y.points, y.roadClass, y.corner, y.culDeSac)); })(),
    blocks: listed(blocks(a), blocks(b), (p) => `${BLOCK_LABELS[p.use]}, ${(p.size / 10_000).toFixed(2)} ha`, (x, y) => text(x.use, x.ring) === text(y.use, y.ring)),
    stale: staleDecisions(b.doc, b.fabric.lots).map((s) => s.title),
  };
}
/** Everything in the plan's own coordinates, for the small drawing of what changed. */
export const planRings = (p: VersionPlan): Polygon[] => p.fabric.lots.map((l) => l.polygon);
