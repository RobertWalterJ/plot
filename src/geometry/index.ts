// Uses clipper2-ts (BSL-1.0; Clipper2 by Angus Johnson, TypeScript port by Jeremy Tribby). Credited in NOTICE.
/**
 * Geometry primitives. All coordinates are metres in a projected CRS, double
 * precision. Nothing here rounds; rounding happens only at display time.
 *
 * Rings are arrays of points with the closing point implied (first point is
 * not repeated). Outer rings are counter-clockwise (positive area); holes are
 * clockwise. Functions normalise orientation where it matters.
 */
import '../core/sameMath.ts'; // Before the polygon library, for scripts that load neither the app nor its tests.
import { differenceD, EndType, FillRule, inflatePathsD, intersectD, JoinType, unionD, type PathsD } from 'clipper2-ts';

export interface Pt { x: number; y: number }
export type Ring = Pt[];
/** Points closer than this are one place on a street network (m): a drawing tolerance, not a standard. Every reader of the network uses the same one. */
export const SAME_PLACE = 0.01;

export interface Polygon { outer: Ring; holes: Ring[] }

/** Decimal places Clipper keeps internally (1e-6 m = a micron). */
const PRECISION = 6;
export const EPS = 1e-9;

/**
 * A figure to rank by, counted in steps of `to`, a millionth unless told. Browsers differ in the last digit of a
 * sine or an arctangent, so two choices that are equal on paper can come out either way round; counted in steps they are a
 * tie, and the first in order is taken (SPEC 26.12). The step is far finer than anything on a
 * plan: a step of 1 cm or a tenth of a degree reordered choices that really differ, and cost lots. The steps change over
 * at a point no plan dimension falls on, so that a length of 28.375 m is not itself split by its last digit.
 */
export const steady = (v: number, to = 1e-6): number => (Number.isFinite(v) ? Math.floor(v / to + STEP_SHIFT) : v);
const STEP_SHIFT = 0.381966;
export const pt = (x: number, y: number): Pt => ({ x, y });

export function signedArea(r: Ring): number {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i]!, q = r[(i + 1) % n]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export const ringArea = (r: Ring) => Math.abs(signedArea(r));
export const polygonArea = (p: Polygon) => ringArea(p.outer) - p.holes.reduce((s, h) => s + ringArea(h), 0);
export const totalArea = (ps: readonly Polygon[]) => ps.reduce((s, p) => s + polygonArea(p), 0);

export const ccw = (r: Ring): Ring => (signedArea(r) < 0 ? [...r].reverse() : r);
export const cw = (r: Ring): Ring => (signedArea(r) > 0 ? [...r].reverse() : r);
export const polygon = (outer: Ring, holes: Ring[] = []): Polygon => ({ outer: ccw(outer), holes: holes.map(cw) });

/** A point this close to the line of the edge before it lies on that line (m): ten times the Clipper lattice. */
const SPIKE_TOL = 1e-5;

/**
 * A ring without zero-width spikes: a vertex where the outline runs out and straight back along itself (as a boolean
 * union of pieces that touch along a line can leave) is dropped, and so are repeated points, until none is left. The
 * area is unchanged; a spike's line along a street is no frontage.
 */
export function despikeRing(r: Ring): Ring {
  let out = [...r];
  for (let changed = true; changed && out.length >= 3; ) {
    changed = false;
    for (let i = 0; i < out.length && out.length >= 3; i++) {
      const n = out.length, a = out[(i - 1 + n) % n]!, b = out[i]!, c = out[(i + 1) % n]!;
      const abx = b.x - a.x, aby = b.y - a.y, bcx = c.x - b.x, bcy = c.y - b.y;
      const lab = Math.hypot(abx, aby), lbc = Math.hypot(bcx, bcy);
      const repeated = lab <= SPIKE_TOL;
      // c turns back along ab: on its line, and the two edges point opposite ways.
      const back = !repeated && lbc > SPIKE_TOL && Math.abs(abx * bcy - aby * bcx) / Math.max(lab, lbc) <= SPIKE_TOL && abx * bcx + aby * bcy < 0;
      if (repeated || back) { out.splice(i, 1); changed = true; i--; }
    }
  }
  return out.length >= 3 ? out : [];
}

/** A polygon with its rings despiked (despikeRing); holes left with no area are dropped. */
export function despike(p: Polygon): Polygon {
  return { outer: despikeRing(p.outer), holes: p.holes.map(despikeRing).filter((h) => h.length >= 3) };
}

export function rect(x0: number, y0: number, x1: number, y1: number): Polygon {
  return polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]);
}

export function bounds(r: Ring): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of r) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function centroid(r: Ring): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i]!, q = r[(i + 1) % n]!;
    const f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < EPS) return r[0] ?? pt(0, 0);
  return pt(cx / (3 * a), cy / (3 * a));
}

/**
 * A point inside the polygon for a label: the centroid when it is inside,
 * otherwise the grid point inside that is farthest from the edges (blocks
 * that wrap around a turning circle have their centroid in the street).
 */
export function labelPoint(poly: Polygon): Pt {
  const c = centroid(poly.outer);
  if (pointInPolygon(c, poly)) return c;
  const bb = bounds(poly.outer);
  let best = { d: -1, p: poly.outer[0] ?? c };
  const N = 40;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const p = pt(bb.minX + ((bb.maxX - bb.minX) * i) / N, bb.minY + ((bb.maxY - bb.minY) * j) / N);
    if (!pointInPolygon(p, poly)) continue;
    let d = Infinity;
    for (const r of [poly.outer, ...poly.holes]) for (let k = 0; k < r.length; k++) {
      const a = r[k]!, b = r[(k + 1) % r.length]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      d = Math.min(d, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
    }
    if (d > best.d) best = { d, p };
  }
  return best.p;
}

export function rotatePt(p: Pt, angleRad: number, about: Pt = pt(0, 0)): Pt {
  const c = Math.cos(angleRad), s = Math.sin(angleRad);
  const dx = p.x - about.x, dy = p.y - about.y;
  return pt(about.x + dx * c - dy * s, about.y + dx * s + dy * c);
}
export const rotateRing = (r: Ring, a: number, about?: Pt): Ring => r.map((p) => rotatePt(p, a, about));
export const rotatePolygon = (p: Polygon, a: number, about?: Pt): Polygon => ({
  outer: rotateRing(p.outer, a, about),
  holes: p.holes.map((h) => rotateRing(h, a, about)),
});

/** Even-odd point in ring test. Points exactly on an edge may go either way. */
export function pointInRing(p: Pt, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export const pointInPolygon = (p: Pt, poly: Polygon) => pointInRing(p, poly.outer) && !poly.holes.some((h) => pointInRing(p, h));

/** Geometric tolerance for containment tests: a micron, matching Clipper's precision. */
export const TOL = 1e-6;

/** Do segments ab and cd properly cross, by more than TOL on each side? */
function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  // Signed distance of r from the line through p and q.
  const dist = (p: Pt, q: Pt, r: Pt) => ((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / (Math.hypot(q.x - p.x, q.y - p.y) || 1);
  const d1 = dist(c, d, a), d2 = dist(c, d, b), d3 = dist(a, b, c), d4 = dist(a, b, d);
  return ((d1 > TOL && d2 < -TOL) || (d1 < -TOL && d2 > TOL)) && ((d3 > TOL && d4 < -TOL) || (d3 < -TOL && d4 > TOL));
}

/**
 * Is a convex ring (a stall, an aisle chunk) wholly inside a polygon? True
 * when every corner is inside, no polygon vertex lies strictly inside the
 * ring, and no edges properly cross. Touching the boundary counts as inside.
 * Much faster than a boolean difference, which matters in the packing loop.
 */
export function convexInside(convex: Ring, poly: Polygon): boolean {
  for (const c of convex) if (!pointInPolygon(nudgeInward(c, convex), poly)) return false;
  const rings = [poly.outer, ...poly.holes];
  for (const r of rings) {
    for (const v of r) if (strictlyInsideConvex(v, convex)) return false;
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      for (let j = 0; j < convex.length; j++) {
        if (segmentsCross(a, b, convex[j]!, convex[(j + 1) % convex.length]!)) return false;
      }
    }
  }
  return true;
}

/** Move a corner a hair toward the convex ring's centre so boundary-touching corners test as inside. */
function nudgeInward(c: Pt, convex: Ring): Pt {
  const m = centroid(convex);
  const dx = m.x - c.x, dy = m.y - c.y, len = Math.hypot(dx, dy) || 1;
  return pt(c.x + (dx / len) * TOL, c.y + (dy / len) * TOL);
}

function strictlyInsideConvex(p: Pt, convex: Ring): boolean {
  const sign = Math.sign(signedArea(convex));
  for (let i = 0; i < convex.length; i++) {
    const a = convex[i]!, b = convex[(i + 1) % convex.length]!;
    const cross = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    if (cross * sign <= TOL) return false;
  }
  return true;
}

// ---- Clipper wrappers: polygons with holes <-> flat path lists ----

const toPaths = (ps: readonly Polygon[]): PathsD => ps.flatMap((p) => [ccw(p.outer), ...p.holes.map(cw)]);

/** How far inside a hole its probe point sits (m): ten times the Clipper lattice. */
const HOLE_PROBE = 1e-5;

/** A point inside a clockwise hole ring: the middle of its longest edge, moved a hair to the right (into the hole). */
function holeProbe(h: Ring): Pt {
  let best = 0, bl = -1;
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > bl) { bl = l; best = i; }
  }
  const a = h[best]!, b = h[(best + 1) % h.length]!, l = bl || 1;
  return pt((a.x + b.x) / 2 + ((b.y - a.y) / l) * HOLE_PROBE, (a.y + b.y) / 2 - ((b.x - a.x) / l) * HOLE_PROBE);
}

/** Rebuild polygons-with-holes from Clipper's flat output by orientation and containment. */
function fromPaths(paths: PathsD): Polygon[] {
  const outers: Polygon[] = [];
  const holes: Ring[] = [];
  for (const path of paths) {
    const r = path.map((q) => pt(q.x, q.y));
    if (r.length < 3) continue;
    if (signedArea(r) > 0) outers.push({ outer: r, holes: [] });
    else holes.push(r);
  }
  for (const h of holes) {
    // A hole's vertices can lie on its owner's outline (a hole that touches it), so probe just inside the
    // hole, beside the middle of its longest edge, rather than at a vertex.
    const probe = holeProbe(h);
    const owner = outers
      .filter((o) => pointInRing(probe, o.outer))
      .sort((a, b) => ringArea(a.outer) - ringArea(b.outer))[0]
      ?? outers.filter((o) => pointInRing(h[0]!, o.outer)).sort((a, b) => ringArea(a.outer) - ringArea(b.outer))[0];
    owner?.holes.push(h);
  }
  return outers;
}

export const intersection = (a: readonly Polygon[], b: readonly Polygon[]) =>
  fromPaths(intersectD(toPaths(a), toPaths(b), FillRule.NonZero, PRECISION));
export const difference = (a: readonly Polygon[], b: readonly Polygon[]) =>
  fromPaths(differenceD(toPaths(a), toPaths(b), FillRule.NonZero, PRECISION));
export const union = (a: readonly Polygon[], b: readonly Polygon[] = []) =>
  fromPaths(unionD(toPaths(a), toPaths(b), FillRule.NonZero, PRECISION));

/** The land inside an outline that its area does not say: gone round twice, or the wrong way round, where the outline crosses itself or a hole lies outside it. */
export function misread(p: Polygon): Polygon[] {
  const paths = toPaths([p]), by = (rule: FillRule) => fromPaths(unionD(paths, [], rule, PRECISION)), all = by(FillRule.NonZero), once = by(FillRule.EvenOdd), forward = by(FillRule.Positive), a = totalArea(all), least = 1e-10 + a * 1e-13;
  return [once, forward].flatMap((x) => (Math.abs(a - totalArea(x)) > least ? difference(all, x) : []));
}

/** Grow (positive) or shrink (negative) by a distance in metres, with mitred corners. */
export function offset(ps: readonly Polygon[], delta: number): Polygon[] {
  if (delta === 0) return ps.map((p) => ({ outer: [...p.outer], holes: p.holes.map((h) => [...h]) }));
  return fromPaths(inflatePathsD(toPaths(ps), delta, JoinType.Miter, EndType.Polygon, 4, PRECISION));
}

/** Grow or shrink with round corners (arcs of the offset distance). Opening a shape (shrink, then grow) rounds its convex corners. */
export function offsetRound(ps: readonly Polygon[], delta: number, arcTolerance = 0.01): Polygon[] {
  if (delta === 0) return ps.map((p) => ({ outer: [...p.outer], holes: p.holes.map((h) => [...h]) }));
  return fromPaths(inflatePathsD(toPaths(ps), delta, JoinType.Round, EndType.Polygon, 2, PRECISION, arcTolerance));
}

/**
 * Buffer an open polyline (a road centreline) by half a width on each side,
 * with square-cut ends and mitred bends. Returns polygons.
 */
export function bufferLine(points: readonly Pt[], halfWidth: number): Polygon[] {
  if (points.length < 2 || halfWidth <= 0) return [];
  return fromPaths(inflatePathsD([points.map((p) => ({ x: p.x, y: p.y }))], halfWidth, JoinType.Miter, EndType.Butt, 4, PRECISION));
}

/** Length of an open polyline. */
export const lineLength = (points: readonly Pt[]) =>
  points.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

/** The closest point to p on segment ab, with its parameter t in [0, 1]. */
export function closestOnSegment(p: Pt, a: Pt, b: Pt): { pt: Pt; t: number; dist: number } {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  const q = pt(a.x + t * dx, a.y + t * dy);
  return { pt: q, t, dist: Math.hypot(p.x - q.x, p.y - q.y) };
}

/**
 * Length of the part of an infinite line (through p, along dir) that lies
 * inside a polygon, holes excluded. Used for frontage and depth measured
 * along a line, as by-law definitions do.
 */
export function chordLength(poly: Polygon, p: Pt, dir: Pt): number {
  const len = Math.hypot(dir.x, dir.y) || 1;
  const d = pt(dir.x / len, dir.y / len);
  const ts: number[] = [];
  for (const r of [poly.outer, ...poly.holes]) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      const e = pt(b.x - a.x, b.y - a.y);
      const den = d.x * e.y - d.y * e.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / den;
      const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
      if (u >= 0 && u < 1) ts.push(t);
    }
  }
  ts.sort((x, y) => x - y);
  let total = 0;
  for (let i = 0; i + 1 < ts.length; i += 2) total += ts[i + 1]! - ts[i]!;
  return total;
}

/** The half-plane to the left of the directed line a->b, as a large square clipped polygon. */
export function halfPlane(a: Pt, b: Pt, size = 1e5): Polygon {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const d = pt((b.x - a.x) / len, (b.y - a.y) / len);
  const n = pt(-d.y, d.x);
  const p0 = pt(a.x - d.x * size, a.y - d.y * size), p1 = pt(a.x + d.x * size, a.y + d.y * size);
  return polygon([p0, p1, pt(p1.x + n.x * size, p1.y + n.y * size), pt(p0.x + n.x * size, p0.y + n.y * size)]);
}

/** Directions (radians, in [0, PI)) of a ring's edges, longest first, deduplicated to within ~1 degree. */
export function edgeDirections(r: Ring): number[] {
  const dirs: { a: number; len: number }[] = [];
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    let a = Math.atan2(q.y - p.y, q.x - p.x);
    if (a < 0) a += Math.PI;
    if (a >= Math.PI) a -= Math.PI;
    dirs.push({ a, len: Math.hypot(q.x - p.x, q.y - p.y) });
  }
  dirs.sort((u, v) => v.len - u.len);
  const out: number[] = [];
  for (const d of dirs) {
    if (!out.some((o) => Math.min(Math.abs(o - d.a), Math.PI - Math.abs(o - d.a)) < 0.0175)) out.push(d.a);
  }
  return out;
}
