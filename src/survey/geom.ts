/** Small pure geometry helpers for the survey review. Metres, local or projected. */
import { bufferLine, closestOnSegment, pointInRing, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { ConstraintGeometry } from './types.ts';

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

export function boxOf(points: readonly Pt[]): Box | null {
  if (!points.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; }
  return { minX, minY, maxX, maxY };
}

export const boxesTouch = (a: Box, b: Box, pad = 0): boolean =>
  a.minX <= b.maxX + pad && a.maxX >= b.minX - pad && a.minY <= b.maxY + pad && a.maxY >= b.minY - pad;

/** Distance from a point to a polyline, or to a ring's edges when `closed`. */
export function distanceToPath(p: Pt, pts: readonly Pt[], closed: boolean): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(p.x - pts[0]!.x, p.y - pts[0]!.y);
  let d = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) d = Math.min(d, closestOnSegment(p, pts[i]!, pts[(i + 1) % pts.length]!).dist);
  return d;
}

/** The vertex lists of a geometry as paths, with whether each is closed. */
export function pathsOf(g: ConstraintGeometry): { pts: Pt[]; closed: boolean }[] {
  if (g.type === 'line') return [{ pts: g.points, closed: false }];
  return [{ pts: g.polygon.outer, closed: true }, ...g.polygon.holes.map((h) => ({ pts: h, closed: true }))];
}

export const pointsOfGeometry = (g: ConstraintGeometry): Pt[] => pathsOf(g).flatMap((p) => p.pts);

const orient = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

/** Smallest distance between two geometries; 0 when they cross or one holds the other. */
export function geometryDistance(a: ConstraintGeometry, b: ConstraintGeometry): number {
  const pa = pathsOf(a), pb = pathsOf(b);
  let best = Infinity;
  for (const x of pa) for (const y of pb) {
    const nx = x.closed ? x.pts.length : x.pts.length - 1, ny = y.closed ? y.pts.length : y.pts.length - 1;
    for (let i = 0; i < nx; i++) {
      const a0 = x.pts[i]!, a1 = x.pts[(i + 1) % x.pts.length]!;
      for (let j = 0; j < ny; j++) {
        const b0 = y.pts[j]!, b1 = y.pts[(j + 1) % y.pts.length]!;
        if (segmentsCross(a0, a1, b0, b1)) return 0;
        best = Math.min(best, closestOnSegment(a0, b0, b1).dist, closestOnSegment(a1, b0, b1).dist, closestOnSegment(b0, a0, a1).dist, closestOnSegment(b1, a0, a1).dist);
      }
    }
  }
  const polyA = a.type === 'polygon' ? a.polygon : null, polyB = b.type === 'polygon' ? b.polygon : null;
  const firstA = pa[0]?.pts[0], firstB = pb[0]?.pts[0];
  if (polyA && firstB && pointInRing(firstB, polyA.outer)) return 0;
  if (polyB && firstA && pointInRing(firstA, polyB.outer)) return 0;
  return best;
}

/** The area a constraint covers: its polygon, or its line widened to its width. A line with no width covers no area. */
export function constraintRegion(g: ConstraintGeometry): Polygon[] {
  if (g.type === 'polygon') return [g.polygon];
  if (g.width && g.width > 0 && g.points.length >= 2) return bufferLine(g.points, g.width / 2);
  return [];
}

export const polygonAreaOf = (p: Polygon) => polygonArea(p);

/** Length of an open path that lies inside a polygon (m). Counts only the part strictly inside. */
export function lengthInside(line: readonly Pt[], poly: Polygon): number {
  const rings = [poly.outer, ...poly.holes];
  let total = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const ts = [0, 1];
    for (const r of rings) {
      for (let k = 0; k < r.length; k++) {
        const c = r[k]!, d = r[(k + 1) % r.length]!;
        const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
        if (den === 0) continue;
        const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
        const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
    }
    ts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k]!, t1 = ts[k + 1]!;
      if (t1 - t0 < 1e-12) continue;
      const m = { x: a.x + ((t0 + t1) / 2) * (b.x - a.x), y: a.y + ((t0 + t1) / 2) * (b.y - a.y) };
      if (pointInRing(m, poly.outer) && !poly.holes.some((h) => pointInRing(m, h))) total += (t1 - t0) * len;
    }
  }
  return total;
}
