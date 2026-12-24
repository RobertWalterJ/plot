/**
 * Lot frontage as the Toronto Zoning By-law 569-2013 defines it, for lots on
 * curves and bulbs (800.50(445)): the horizontal distance between the side
 * lot lines, or their projections, measured along a straight line drawn
 * perpendicular to the lot centreline at the required minimum front yard
 * setback. The lot centreline joins the midpoint of the front lot line to
 * the midpoint of the rear lot line (800.50(430)). So frontage is a chord at
 * the setback, not the length of the arc along the street.
 *
 * Other by-laws measure a lot that is not square along a line parallel to the
 * chord of its front lot line (`lotFrontageBy` with `chord`).
 *
 * Pure functions. The distance is an input: the caller reads it from the ruleset.
 */
import { chordLength, pt, type Polygon, type Pt } from '../../geometry/index.ts';
import { check, type Requirement, type Violation } from '../../rules/index.ts';

export interface FrontageMeasure {
  /** The by-law frontage: chord across the lot at the setback. */
  frontage: number;
  /** Where the chord is taken, on the lot centreline. */
  at: Pt;
  /** Unit direction of the lot centreline, front to rear. */
  centreline: Pt;
  /** Length of the front lot line itself (what a lot-line measure would give). */
  frontLineLength: number;
}

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** The point halfway along a polyline, by length. */
export function midpointOf(line: readonly Pt[]): Pt {
  const total = line.slice(1).reduce((s, p, i) => s + len(line[i]!, p), 0);
  let rest = total / 2;
  for (let i = 0; i + 1 < line.length; i++) {
    const l = len(line[i]!, line[i + 1]!);
    if (rest <= l) { const f = l > 0 ? rest / l : 0; return pt(line[i]!.x + (line[i + 1]!.x - line[i]!.x) * f, line[i]!.y + (line[i + 1]!.y - line[i]!.y) * f); }
    rest -= l;
  }
  return line[line.length - 1]!;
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

/**
 * Measure a lot's frontage. `front` and `rear` are the front and rear lot
 * lines as polylines along the lot's boundary. The chord is taken where the
 * lot centreline is `setback` from the front lot line (a right-angle distance).
 */
export function lotFrontageAtSetback(lot: Polygon, front: readonly Pt[], rear: readonly Pt[], setback: number): FrontageMeasure {
  const mf = midpointOf(front), mr = midpointOf(rear);
  const total = len(mf, mr) || 1;
  const d = pt((mr.x - mf.x) / total, (mr.y - mf.y) / total);
  const at = (s: number) => pt(mf.x + d.x * s, mf.y + d.y * s);
  // Distance from the front lot line grows along the centreline, so bisect for the setback.
  let lo = 0, hi = total;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (distanceToLine(at(mid), front) < setback) lo = mid; else hi = mid;
  }
  const p = at((lo + hi) / 2);
  return {
    frontage: chordLength(lot, p, pt(-d.y, d.x)),
    at: p,
    centreline: d,
    frontLineLength: front.slice(1).reduce((s, q, i) => s + len(front[i]!, q), 0),
  };
}

/** Side lot lines this close to parallel (radians), and a front lot line this close to straight (m), count as so. A drawing tolerance. */
const PARALLEL = 0.01, STRAIGHT = 0.05;

/** Where a by-law measures lot width: how far from the front lot line, and whether a lot that is not square is measured parallel to the chord of that line. */
export interface WidthLine { at: number; chord?: boolean }

/**
 * Lot width by the by-law's own rule. Without `chord`, square to the lot centreline. With it, a lot whose side lot lines
 * are not parallel, or whose front lot line is not straight, is measured along a line `at` metres back from the straight
 * line joining its two front corners and parallel to it; any other lot at right angles between its side lot lines.
 */
export function lotFrontageBy(lot: Polygon, front: readonly Pt[], rear: readonly Pt[], line: WidthLine): number {
  if (line.chord) {
    const a = front[0]!, b = front[front.length - 1]!, l = len(a, b) || 1, u = pt((b.x - a.x) / l, (b.y - a.y) / l);
    const near = (p: Pt) => (len(rear[0]!, p) < len(rear[rear.length - 1]!, p) ? rear[0]! : rear[rear.length - 1]!);
    const ra = near(a), rb = near(b), va = pt(ra.x - a.x, ra.y - a.y), vb = pt(rb.x - b.x, rb.y - b.y);
    const turn = Math.abs(va.x * vb.y - va.y * vb.x) / ((Math.hypot(va.x, va.y) * Math.hypot(vb.x, vb.y)) || 1);
    const bow = Math.max(0, ...front.map((p) => Math.abs((p.x - a.x) * u.y - (p.y - a.y) * u.x)));
    if (ra === rb || turn > PARALLEL || bow > STRAIGHT) {
      const mr = midpointOf(rear), side = Math.sign((mr.y - a.y) * u.x - (mr.x - a.x) * u.y) || 1;
      return chordLength(lot, pt((a.x + b.x) / 2 - u.y * side * line.at, (a.y + b.y) / 2 + u.x * side * line.at), u);
    }
  }
  return lotFrontageAtSetback(lot, front, rear, line.at).frontage;
}

/** A violation when the by-law frontage falls short of the required minimum, otherwise null. */
export const frontageViolation = (req: Requirement, measure: FrontageMeasure, geometryRef: string): Violation | null => check(req, measure.frontage, geometryRef);
