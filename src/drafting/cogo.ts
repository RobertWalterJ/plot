import type { Pt } from '../geometry/index.ts';

/**
 * Coordinate geometry for labels: grid bearings from coordinates, quadrant
 * bearing text, and label placement along a line that never reads upside
 * down. Pure functions, metres in, strings out. Nothing is rounded except
 * when a label string is made.
 */

const DEG = 180 / Math.PI;

/** Seconds of arc are rounded to a multiple of this in bearing labels (1 = nearest second; 5 or 10 are common survey practice). */
export const DEFAULT_SECONDS_STEP = 1;
/** A chain of edges is a circular curve only if every vertex lies within this distance of the fitted circle (m). A drawing tolerance. */
export const CURVE_FIT_TOL = 0.01;
/** Turns smaller than this are collinear (degrees). A drawing tolerance. */
export const COLLINEAR_TOL_DEG = 0.01;

export const distance = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** Grid azimuth of a to b, clockwise from grid north (+y), degrees in [0, 360). */
export function azimuthDeg(a: Pt, b: Pt): number {
  const z = Math.atan2(b.x - a.x, b.y - a.y) * DEG;
  return z < 0 ? z + 360 : z;
}

export interface Dms { deg: number; min: number; sec: number }

/** Degrees to degrees, minutes, seconds, with seconds rounded to `step` and carried upward. */
export function toDms(deg: number, step = DEFAULT_SECONDS_STEP): Dms {
  const unit = step > 0 ? step : 1;
  let total = Math.round((deg * 3600) / unit) * unit;
  const d = Math.floor(total / 3600);
  total -= d * 3600;
  const m = Math.floor(total / 60);
  return { deg: d, min: m, sec: total - m * 60 };
}

export interface QuadrantBearing { ns: 'N' | 'S'; ew: 'E' | 'W'; angle: number }

/** Quadrant form of an azimuth: 30 is N 30 E, 150 is S 30 E, 210 is S 30 W, 330 is N 30 W. */
export function quadrant(az: number): QuadrantBearing {
  const a = ((az % 360) + 360) % 360;
  if (a <= 90) return { ns: 'N', ew: 'E', angle: a };
  if (a <= 180) return { ns: 'S', ew: 'E', angle: 180 - a };
  if (a <= 270) return { ns: 'S', ew: 'W', angle: a - 180 };
  return { ns: 'N', ew: 'W', angle: 360 - a };
}

const two = (n: number) => String(n).padStart(2, '0');

/** `N 72°15'30" E`. */
export function formatQuadrant(az: number, step = DEFAULT_SECONDS_STEP): string {
  const q = quadrant(az);
  // Rounding can carry 89°59'59.7" to 90°00'00": that is still the same bearing as written.
  const d = toDms(q.angle, step);
  const { ns, ew } = q;
  return `${ns} ${d.deg}\u00b0${two(d.min)}'${two(d.sec)}" ${ew}`;
}

/** Plain degrees, minutes, seconds: `72°15'30"`. */
export function formatDmsAngle(deg: number, step = DEFAULT_SECONDS_STEP): string {
  const d = toDms(deg, step);
  return `${d.deg}\u00b0${two(d.min)}'${two(d.sec)}"`;
}

/**
 * The azimuth to print for the line between a and b, and whether a and b were
 * swapped to get it. A line has two directions; labels use the northward one
 * (N...E or N...W), and due east-west lines read N 90 E. This keeps two
 * lots' shared side line labelled the same way from either side.
 */
export function canonicalAzimuth(a: Pt, b: Pt): { az: number; reversed: boolean } {
  const az = azimuthDeg(a, b);
  if (az > 90 + 1e-9 && az <= 270 + 1e-9) return { az: (az + 180) % 360, reversed: true };
  return { az, reversed: false };
}

/** Distance label to 0.01 m. */
export const formatDistance = (d: number) => d.toFixed(2);

export interface Placement {
  /** Text insertion point (baseline, centre aligned). */
  at: Pt;
  /** Degrees in (-90, 90]: text never reads upside down. */
  rotation: number;
  /** Unit vector along the text. */
  along: Pt;
  /** Unit vector from the baseline towards the cap line. */
  up: Pt;
}

/** Normalise a direction angle (degrees) so text along it reads left to right or bottom to top. */
export function readableRotation(deg: number): number {
  let r = deg;
  while (r > 90 + 1e-9) r -= 180;
  while (r <= -90 + 1e-9) r += 180;
  return r;
}

/**
 * Place a label along the line a to b, parallel to it. `side` is relative to
 * the way the text reads: above puts the baseline `gap` above the line,
 * below puts the cap line `gap` below it. `t` is the position along the line.
 */
export function placeAlong(a: Pt, b: Pt, o: { side: 'above' | 'below'; gap: number; height: number; t?: number }): Placement {
  const rotation = readableRotation(Math.atan2(b.y - a.y, b.x - a.x) * DEG);
  const r = rotation / DEG;
  const along = { x: Math.cos(r), y: Math.sin(r) };
  const up = { x: -along.y, y: along.x };
  const t = o.t ?? 0.5;
  const m = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  const k = o.side === 'above' ? o.gap : -(o.gap + o.height);
  return { at: { x: m.x + up.x * k, y: m.y + up.y * k }, rotation, along, up };
}

export interface LineLabels {
  bearing: string;
  distance: string;
  /** Bearing above the line, distance below it, both parallel to it. */
  bearingAt: Placement;
  distanceAt: Placement;
}

/** Bearing text above and distance text below a straight line. */
export function labelLine(a: Pt, b: Pt, o: { gap: number; height: number; secondsStep?: number }): LineLabels {
  const { az } = canonicalAzimuth(a, b);
  return {
    bearing: formatQuadrant(az, o.secondsStep),
    distance: formatDistance(distance(a, b)),
    bearingAt: placeAlong(a, b, { side: 'above', gap: o.gap, height: o.height }),
    distanceAt: placeAlong(a, b, { side: 'below', gap: o.gap, height: o.height }),
  };
}

export interface CurveFit {
  centre: Pt;
  radius: number;
  /** Central angle, degrees. */
  delta: number;
  arcLength: number;
  chordLength: number;
  /** Canonical chord azimuth (northward direction), degrees. */
  chordAzimuth: number;
  direction: 'left' | 'right';
  /** Largest distance of any vertex from the fitted circle (m). */
  maxDeviation: number;
}

function circumcentre(a: Pt, b: Pt, c: Pt): Pt | null {
  const d = 2 * ((a.x - c.x) * (b.y - c.y) - (b.x - c.x) * (a.y - c.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = (a.x - c.x) ** 2 + (a.y - c.y) ** 2, b2 = (b.x - c.x) ** 2 + (b.y - c.y) ** 2;
  return {
    x: c.x + (a2 * (b.y - c.y) - b2 * (a.y - c.y)) / d,
    y: c.y + (b2 * (a.x - c.x) - a2 * (b.x - c.x)) / d,
  };
}

/**
 * Fit one circular arc through a chain of at least three vertices (first,
 * middle, last). Returns null if the chain is straight, turns both ways,
 * is a major arc, or any vertex is further than CURVE_FIT_TOL from the circle.
 */
export function fitCurve(points: readonly Pt[], tol = CURVE_FIT_TOL): CurveFit | null {
  if (points.length < 3) return null;
  const first = points[0]!, last = points[points.length - 1]!;
  const mid = points[Math.floor(points.length / 2)]!;
  const centre = circumcentre(first, mid, last);
  if (!centre) return null;
  const radius = distance(centre, first);
  let dev = 0;
  for (const p of points) dev = Math.max(dev, Math.abs(distance(centre, p) - radius));
  if (dev > tol) return null;
  // Every turn must be the same way.
  let sign = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i - 1]!, q = points[i]!, r = points[i + 1]!;
    const cr = (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
    if (Math.abs(cr) < 1e-12) continue;
    if (sign !== 0 && Math.sign(cr) !== sign) return null;
    sign = Math.sign(cr);
  }
  if (sign === 0) return null;
  const chord = distance(first, last);
  if (chord >= 2 * radius - 1e-9) return null;
  const delta = 2 * Math.asin(Math.min(1, chord / (2 * radius)));
  // Reject major arcs: the middle vertex must be on the short side.
  if (distance(mid, first) > chord + 1e-9 && distance(mid, last) > chord + 1e-9) return null;
  const { az } = canonicalAzimuth(first, last);
  return { centre, radius, delta: delta * DEG, arcLength: radius * delta, chordLength: chord, chordAzimuth: az, direction: sign > 0 ? 'left' : 'right', maxDeviation: dev };
}

/** Signed turn at vertex q between p to q and q to r, degrees (positive is left). */
export function turnDeg(p: Pt, q: Pt, r: Pt): number {
  let t = Math.atan2(r.y - q.y, r.x - q.x) - Math.atan2(q.y - p.y, q.x - p.x);
  while (t > Math.PI) t -= 2 * Math.PI;
  while (t <= -Math.PI) t += 2 * Math.PI;
  return t * DEG;
}
