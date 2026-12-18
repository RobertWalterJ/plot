import type { Pt } from '../geometry/index.ts';

/**
 * Curve data for centrelines. Arc streets reach the drafting stage as
 * polylines cut into equal straight pieces, so an arc is recovered as a run
 * of three or more segments of equal length that turn by the same angle.
 * The tolerances below are drawing tolerances, not planning standards.
 */

/** Segment lengths in one run may differ by this share of the first segment. */
export const ARC_LENGTH_TOL_REL = 0.01;
/** Turn angles in one run may differ from the first turn by this share of it, plus the absolute allowance below (degrees). */
export const ARC_TURN_TOL_REL = 0.02;
export const ARC_TURN_TOL_DEG = 0.005;
/** Turns below this are a straight line with noise, not a curve (degrees). Pieces of 2 m reach this at a radius near 2.3 km. */
export const ARC_MIN_TURN_DEG = 0.05;
/** Turns above this are a corner, not a curve (degrees). */
export const ARC_MAX_TURN_DEG = 45;
/** Fewest segments that make an arc. */
export const ARC_MIN_SEGMENTS = 3;

export interface CurveData {
  /** Index of the first and last vertex of the run in the input polyline. */
  startIndex: number;
  endIndex: number;
  start: Pt;
  end: Pt;
  centre: Pt;
  radius: number;
  arcLength: number;
  chordLength: number;
  /** Azimuth of the chord from grid north, clockwise, degrees in [0, 360). */
  chordBearing: number;
  /** Central angle, degrees (always positive). */
  delta: number;
  /** Which way the street turns, looking along the polyline. */
  direction: 'left' | 'right';
}

const DEG = 180 / Math.PI;

/** Azimuth from grid north, clockwise, in degrees [0, 360). */
export function azimuth(a: Pt, b: Pt): number {
  const z = Math.atan2(b.x - a.x, b.y - a.y) * DEG;
  return z < 0 ? z + 360 : z;
}

function circumcentre(a: Pt, b: Pt, c: Pt): Pt | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  return {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
}

/** Find the arcs in a polyline, in order along it. */
export function detectArcs(points: readonly Pt[]): CurveData[] {
  const n = points.length - 1; // segments
  if (n < ARC_MIN_SEGMENTS) return [];
  const len: number[] = [];
  const dir: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[i]!, b = points[i + 1]!;
    len.push(Math.hypot(b.x - a.x, b.y - a.y));
    dir.push(Math.atan2(b.y - a.y, b.x - a.x));
  }
  // Signed turn at the vertex between segment i and i + 1, radians in (-pi, pi].
  const turn: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    let t = dir[i + 1]! - dir[i]!;
    while (t > Math.PI) t -= 2 * Math.PI;
    while (t <= -Math.PI) t += 2 * Math.PI;
    turn.push(t);
  }
  const minT = ARC_MIN_TURN_DEG / DEG, maxT = ARC_MAX_TURN_DEG / DEG, tolAbs = ARC_TURN_TOL_DEG / DEG;
  const out: CurveData[] = [];
  let i = 0;
  while (i <= n - ARC_MIN_SEGMENTS) {
    const t0 = turn[i]!;
    const ok = (j: number) => Math.abs(len[j]! - len[i]!) <= ARC_LENGTH_TOL_REL * len[i]!
      && Math.sign(turn[j - 1]!) === Math.sign(t0) && Math.abs(turn[j - 1]! - t0) <= tolAbs + ARC_TURN_TOL_REL * Math.abs(t0);
    if (len[i]! < 1e-9 || Math.abs(t0) < minT || Math.abs(t0) > maxT) { i++; continue; }
    // Run covers segments i..j; it needs turns i..j-1 to match the first.
    let j = i + 1;
    while (j < n && ok(j) && Math.abs(turn[j - 1]!) >= minT) j++;
    j--; // last segment that matched
    if (j - i + 1 >= ARC_MIN_SEGMENTS) {
      out.push(curveFrom(points, i, j + 1, turn.slice(i, j)));
      i = j + 1;
    } else i++;
  }
  return out;
}

function curveFrom(points: readonly Pt[], v0: number, v1: number, turns: number[]): CurveData {
  const start = points[v0]!, end = points[v1]!;
  const segs = v1 - v0;
  const theta = turns.reduce((s, t) => s + t, 0) / turns.length; // signed mean turn per vertex
  const delta = Math.abs(theta) * segs;                           // each segment subtends one step
  let seg = 0;
  for (let k = v0; k < v1; k++) seg += Math.hypot(points[k + 1]!.x - points[k]!.x, points[k + 1]!.y - points[k]!.y);
  seg /= segs;
  const radius = seg / (2 * Math.sin(Math.abs(theta) / 2));
  const mid = points[Math.floor((v0 + v1) / 2)]!;
  const centre = circumcentre(start, mid, end) ?? mid;
  return {
    startIndex: v0, endIndex: v1, start, end, centre, radius,
    arcLength: radius * delta,
    chordLength: Math.hypot(end.x - start.x, end.y - start.y),
    chordBearing: azimuth(start, end),
    delta: delta * DEG,
    direction: theta > 0 ? 'left' : 'right',
  };
}

/** Degrees as D°MM'SS" (labels only; the value itself is never rounded in storage). */
export function formatDms(deg: number): string {
  let total = Math.round(deg * 3600);
  const d = Math.floor(total / 3600);
  total -= d * 3600;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${d}\u00b0${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"`;
}
