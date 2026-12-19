/**
 * Lot shape checks: real street frontage, no necks, no spikes. These are
 * generator parameters (design judgement), not by-law standards: the by-law
 * sets the minimum frontage, and the width test borrows it, scaled by a stated
 * fraction (see rulesets/OPEN_QUESTIONS.md). Pure functions.
 */
import { pt, type Polygon, type Pt } from '../../geometry/index.ts';
import { midpointOf } from './frontage.ts';

export interface ShapeParams {
  /** A lot is no narrower than this fraction of the minimum lot frontage anywhere between the setback and the rear. */
  minWidthFraction: number;
  /** Interior angles below this (degrees) are spikes. Edges shorter than `minEdgeForAngle` are ignored (arc facets, lattice noise). */
  minAngleDeg: number;
  minEdgeForAngle: number;
  /** Lot area over (widest width x depth): below this the lot is a wedge or a notched shape. */
  minCompactness: number;
  /** Spacing of width samples along the lot centreline (m). */
  step: number;
}

export const DEFAULT_SHAPE_PARAMS: ShapeParams = { minWidthFraction: 0.6, minAngleDeg: 30, minEdgeForAngle: 1, minCompactness: 0.5, step: 1 };

export interface ShapeMeasure {
  /** No usable front lot line: the lot does not reach a street. */
  landlocked: boolean;
  /** Narrowest width, perpendicular to the lot centreline, from the front setback to the rear (m). */
  minWidth: number;
  /** Distance along the centreline from the front lot line midpoint where it is narrowest (m). */
  minWidthAt: number;
  widestWidth: number;
  /** Smallest interior angle (degrees) over vertices between edges of at least `minEdgeForAngle`. */
  minAngle: number;
  /** Area over widest width x centreline depth. */
  compactness: number;
}

/** A ring without repeated vertices and without spurs (a vertex where the boundary doubles straight back), which boolean cutting leaves behind. */
export function cleanRing(ring: readonly Pt[]): Pt[] {
  let out = [...ring];
  for (let pass = 0; pass < 8; pass++) {
    const before = out.length;
    out = out.filter((p, i) => len(p, out[(i + 1) % out.length]!) > 1e-3);
    for (let i = 0; out.length > 3 && i < out.length; ) {
      const a = out[(i - 1 + out.length) % out.length]!, b = out[i]!, c = out[(i + 1) % out.length]!;
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      if (l > 0 && ux * vx + uy * vy < 0 && Math.abs(ux * vy - uy * vx) / l < 1e-2) out.splice(i, 1); else i++;
    }
    if (out.length === before) break;
  }
  return out;
}

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** Length of the stretch of a line through p (direction d) that lies inside the polygon and contains p; 0 when p is outside. */
export function widthThrough(poly: Polygon, p: Pt, d: Pt): number {
  const ts: number[] = [];
  for (const r of [poly.outer, ...poly.holes]) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      const ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den;
      const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
      if (u >= 0 && u < 1) ts.push(t);
    }
  }
  ts.sort((x, y) => x - y);
  for (let i = 0; i + 1 < ts.length; i += 2) if (ts[i]! <= 1e-9 && ts[i + 1]! >= -1e-9) return ts[i + 1]! - ts[i]!;
  return 0;
}

function distanceToLine(p: Pt, line: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}

/** Smallest interior angle of a ring (degrees), counting only vertices whose two edges are both at least minEdge long. */
export function minInteriorAngle(ring: readonly Pt[], minEdge: number): number {
  const n = ring.length;
  let area2 = 0;
  for (let i = 0; i < n; i++) area2 += ring[i]!.x * ring[(i + 1) % n]!.y - ring[(i + 1) % n]!.x * ring[i]!.y;
  const sign = area2 >= 0 ? 1 : -1;
  let best = 180;
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n]!, b = ring[i]!, c = ring[(i + 1) % n]!;
    if (len(a, b) < minEdge || len(b, c) < minEdge) continue;
    const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
    const cross = sign * (vx * uy - vy * ux), dot = ux * vx + uy * vy;
    let ang = Math.atan2(cross, dot) * 180 / Math.PI;
    if (ang < 0) ang += 360;
    if (ang < best) best = ang;
  }
  return best;
}

/**
 * Measure a lot's shape. `front` and `rear` are the front and rear lot lines; the centreline joins their midpoints
 * (800.50(430)); `setback` is the required front yard setback. Widths are taken square to the centreline.
 */
export function measureShape(poly: Polygon, front: readonly Pt[], rear: readonly Pt[], setback: number, area: number, params: ShapeParams): ShapeMeasure {
  const frontLen = front.slice(1).reduce((s, q, i) => s + len(front[i]!, q), 0);
  const landlocked = front.length < 2 || frontLen < 1e-6 || rear.length < 1;
  const clean: Polygon = { outer: cleanRing(poly.outer), holes: poly.holes };
  const minAngle = minInteriorAngle(clean.outer, params.minEdgeForAngle);
  if (landlocked) return { landlocked: true, minWidth: 0, minWidthAt: 0, widestWidth: 0, minAngle, compactness: 0 };
  const mf = midpointOf(front), mr = rear.length >= 2 ? midpointOf(rear) : rear[0]!;
  const total = len(mf, mr) || 1;
  const d = pt((mr.x - mf.x) / total, (mr.y - mf.y) / total), n = pt(-d.y, d.x);
  const at = (s: number) => pt(mf.x + d.x * s, mf.y + d.y * s);
  // Where the centreline is `setback` from the front lot line.
  let lo = 0, hi = total;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (distanceToLine(at(mid), front) < setback) lo = mid; else hi = mid; }
  const s0 = (lo + hi) / 2;
  let minWidth = Infinity, minAt = s0, widest = 0;
  const steps = Math.max(1, Math.ceil((total - s0) / params.step));
  for (let k = 0; k <= steps; k++) {
    // Stop half a metre short of the rear lot line, where the chord runs along the boundary.
    const s = Math.min(s0 + (k * (total - s0)) / steps, total - 0.5);
    const w = widthThrough(clean, at(s), n);
    // Past the point where the rear lot line is nearer than half the width, the chord is cut by the rear lot line,
    // not the side lot lines: on a rear that turns a corner (a lot on a site corner) it would read the corner as a
    // neck. A lot tapering to a point still reads narrow, since its sides close in faster than the rear comes near.
    if (k > 0 && distanceToLine(at(s), rear) < w / 2) break;
    if (w < minWidth) { minWidth = w; minAt = s; }
    if (w > widest) widest = w;
  }
  return { landlocked: false, minWidth, minWidthAt: minAt, widestWidth: widest, minAngle, compactness: widest > 0 ? area / (widest * total) : 0 };
}
