import { closestOnSegment, pointInPolygon, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { ZoneNode } from '../core/zones.ts';
import type { Street } from './docmodel.ts';
import type { PlacedLot, PlacedMassing } from './subdivide.ts';

/** Snap a point onto the nearest line segment within `tol` metres, if any. */
export function snapToSegments(p: Pt, segs: readonly (readonly [Pt, Pt])[], tol: number): Pt | null {
  let best: { pt: Pt; d: number } | null = null;
  for (const [a, b] of segs) {
    const c = closestOnSegment(p, a, b);
    if (c.dist <= tol && (!best || c.dist < best.d)) best = { pt: c.pt, d: c.dist };
  }
  return best?.pt ?? null;
}

/** The segments a new street end can snap onto: the site edge and other streets. */
export function snapSegments(boundary: Ring, streets: readonly Street[], skipId?: string): [Pt, Pt][] {
  const out: [Pt, Pt][] = boundary.map((a, i) => [a, boundary[(i + 1) % boundary.length]!]);
  for (const s of streets) {
    if (s.id === skipId) continue;
    for (let i = 0; i + 1 < s.points.length; i++) out.push([s.points[i]!, s.points[i + 1]!]);
  }
  return out;
}

/** Nodes a new street node can snap to: the site corners and the nodes of other streets. */
export const snapNodes = (boundary: Ring, streets: readonly Street[], skipId?: string): Pt[] => [
  ...boundary,
  ...streets.filter((s) => s.id !== skipId).flatMap((s) => s.points),
];

/** What is under a point: a lot first, otherwise the block it lies in. */
export function pickZone(p: Pt, lots: readonly PlacedLot[], blocks: readonly ZoneNode[], remnants: readonly { polygon: Polygon }[] = [], massings: readonly Pick<PlacedMassing, 'polygon'>[] = []): { lot?: PlacedLot; block?: ZoneNode; remnant?: number; massing?: number } {
  const lot = lots.find((l) => pointInPolygon(p, l.polygon));
  if (lot) return { lot, block: blocks.find((b) => b.id === lot.blockId) };
  const mi = massings.findIndex((m) => pointInPolygon(p, m.polygon));
  if (mi >= 0) return { massing: mi, block: blocks.find((b) => b.kind === 'block' && pointInPolygon(p, b.geometry)) };
  const ri = remnants.findIndex((r) => pointInPolygon(p, r.polygon));
  if (ri >= 0) return { remnant: ri, block: blocks.find((b) => b.kind === 'block' && pointInPolygon(p, b.geometry)) };
  return { block: blocks.find((b) => b.kind === 'block' && pointInPolygon(p, b.geometry)) };
}

/** Does the street have an end that is not joined to another street or the site edge? Needs the generated roads. */
export function freeEnds(street: Pick<Street, 'id' | 'points'>, roads: { junctions: { at: Pt }[]; roads: { id: string; centreline: Pt[] }[] } | undefined, boundary: Ring): boolean {
  const road = roads?.roads.find((r) => r.id === street.id);
  const pts = road?.centreline ?? street.points;
  const ends = [pts[0], pts[pts.length - 1]].filter((p): p is Pt => !!p);
  const joined = (p: Pt) => (roads?.junctions ?? []).some((j) => Math.hypot(j.at.x - p.x, j.at.y - p.y) < 1e-6)
    || boundary.some((a, i) => closestOnSegment(p, a, boundary[(i + 1) % boundary.length]!).dist < 1e-6);
  return ends.some((p) => !joined(p));
}
