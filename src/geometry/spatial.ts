/**
 * A static spatial index over polygon bounding boxes, for the overlap and
 * snapping queries of the constraint inputs (SPEC 21.13): which exclusions
 * lie near a block, a lot or a parking field. Pure.
 */
// Uses flatbush (ISC). Credited in NOTICE.
import Flatbush from 'flatbush';
import { bounds, difference, type Polygon } from './index.ts';

export interface PolygonIndex {
  /** Indices of the polygons whose boxes touch the box. */
  near(box: { minX: number; minY: number; maxX: number; maxY: number }): number[];
  /** The polygons whose boxes touch a polygon's box. */
  nearPolygon(p: Polygon): Polygon[];
}

export function polygonIndex(polys: readonly Polygon[]): PolygonIndex {
  const live = polys.map((p, i) => (p.outer.length >= 3 ? i : -1)).filter((i) => i >= 0);
  if (!live.length) return { near: () => [], nearPolygon: () => [] };
  const fb = new Flatbush(live.length);
  for (const i of live) { const b = bounds(polys[i]!.outer); fb.add(b.minX, b.minY, b.maxX, b.maxY); }
  fb.finish();
  const near = (b: { minX: number; minY: number; maxX: number; maxY: number }) => fb.search(b.minX, b.minY, b.maxX, b.maxY).map((k) => live[k]!).sort((a, c) => a - c);
  return { near, nearPolygon: (p) => (p.outer.length >= 3 ? near(bounds(p.outer)).map((i) => polys[i]!) : []) };
}

/** Each polygon less the exclusions that touch it (only those near it are passed to the boolean). */
export function subtractNear(polys: readonly Polygon[], exclusions: readonly Polygon[]): Polygon[] {
  if (!exclusions.length) return [...polys];
  const idx = polygonIndex(exclusions);
  return polys.flatMap((p) => { const near = idx.nearPolygon(p); return near.length ? difference([p], near) : [p]; });
}
