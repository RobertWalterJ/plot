import type { Pt, Ring } from '../geometry/index.ts';
import { COLLINEAR_TOL_DEG, azimuthDeg, canonicalAzimuth, distance, fitCurve, turnDeg, type CurveFit } from './cogo.ts';

/**
 * Break polygon rings into labelled limits. A limit is a straight run (one
 * bearing, one distance), a circular curve (one curve number and a row in the
 * curve table), or, where a chain is neither, its separate edges.
 */

/** A turn at or above this ends a run (degrees): a corner, not a curve. A drawing tolerance. */
export const CORNER_TURN_DEG = 20;
/** Edges shorter than this are ignored (m): closure noise, not a limit. */
export const MIN_LIMIT_LENGTH = 0.05;
/** An edge drawn for part of a curve may cut inside the circle by this much at its middle (m); a longer edge is a straight limit. A drawing tolerance. */
export const CHORD_SAG_TOL = 0.1;
/** A fitted curve turns by at least this much (degrees). A drawing tolerance. */
export const MIN_CURVE_DEG = 2;
/** Straight runs on the same line: bearings within this many degrees and offsets within this many metres share one bearing label. */
export const SAME_LINE_ANGLE_DEG = 0.002;
export const SAME_LINE_OFFSET = 0.005;

export interface Run {
  kind: 'straight' | 'curve';
  a: Pt;
  b: Pt;
  /** Vertices from a to b. */
  pts: Pt[];
  fit?: CurveFit;
}

/** Key for a run that is the same from either polygon: rounded end points, order independent. */
export function runKey(r: Run): string {
  const k = (p: Pt) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
  const [p, q] = [k(r.a), k(r.b)].sort();
  return `${r.kind[0]}:${p}|${q}`;
}

/** A circle a curve may lie on: a street centreline arc and the limits either side of it, or a rounded corner. */
export interface KnownArc { centre: Pt; radii: readonly number[] }

/** The chain as a curve on a given circle. Lot corners sit on the straight edges the curve was drawn with, and a street limit drawn at an offset has its corners just outside the circle, so a point may be off it by the sag. */
function onCircle(chain: readonly Pt[], centre: Pt, radius: number): CurveFit | null {
  const inside = (p: Pt) => radius - distance(centre, p);
  for (let i = 0; i < chain.length; i++) {
    const p = chain[i]!, q = chain[i + 1];
    if (Math.abs(inside(p)) > CHORD_SAG_TOL) return null;
    if (q && inside({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }) > CHORD_SAG_TOL) return null;
  }
  const a = chain[0]!, b = chain[chain.length - 1]!, chord = distance(a, b);
  if (chord >= 2 * radius) return null;
  const delta = 2 * Math.asin(chord / (2 * radius)), left = (b.x - a.x) * (centre.y - a.y) - (b.y - a.y) * (centre.x - a.x) > 0;
  return { centre, radius, delta: (delta * 180) / Math.PI, arcLength: radius * delta, chordLength: chord, chordAzimuth: canonicalAzimuth(a, b).az, direction: left ? 'left' : 'right', maxDeviation: Math.max(...chain.map((p) => Math.abs(inside(p)))) };
}

/** A curve through the whole chain: on a known circle, or on one fitted to its inner points. */
function curveThrough(chain: Pt[], arcs: readonly KnownArc[]): CurveFit | null {
  for (const c of arcs) for (const r of c.radii) { const f = onCircle(chain, c.centre, r); if (f) return f; }
  // A point left partway along an edge by a neighbour's line is not on the circle, so only the bends are fitted.
  const bends = chain.filter((p, i) => i === 0 || i === chain.length - 1 || Math.abs(turnDeg(chain[i - 1]!, p, chain[i + 1]!)) > COLLINEAR_TOL_DEG);
  const inner = bends.length > 4 ? fitCurve(bends.slice(1, -1)) : null, whole = !inner && bends.length > 3 ? fitCurve(bends) : null, f = inner ?? whole;
  // A nearly straight line cut by its neighbours' corners is a line, not a flat curve.
  const c = f ? onCircle(chain, f.centre, f.radius) : null;
  return c && c.delta >= MIN_CURVE_DEG ? c : null;
}

/** A smooth chain of straights and curves (a street limit running into a rounded corner), cut where one becomes the other. */
function smoothRuns(chain: Pt[], arcs: readonly KnownArc[]): Run[] {
  const runs: Run[] = [], last = chain.length - 1;
  let i = 0;
  while (i < last) {
    let j = i + 1;
    while (j < last && Math.abs(turnDeg(chain[j - 1]!, chain[j]!, chain[j + 1]!)) <= COLLINEAR_TOL_DEG) j++;
    // The longest stretch from here that is one curve. A short one may not fit by itself, so every length is tried.
    let fit: CurveFit | null = null, end = i;
    for (let k = last; k > i && !fit; k--) { fit = curveThrough(chain.slice(i, k + 1), arcs); end = k; }
    if (fit && end >= j) j = end; else fit = null;
    const a = chain[i]!, b = chain[j]!;
    if (distance(a, b) >= MIN_LIMIT_LENGTH) runs.push(fit ? { kind: 'curve', a, b, pts: chain.slice(i, j + 1), fit } : { kind: 'straight', a, b, pts: chain.slice(i, j + 1) });
    i = j;
  }
  return runs;
}

/** Split a closed ring into runs. */
export function ringRuns(ring: Ring, arcs: readonly KnownArc[] = []): Run[] {
  const n = ring.length;
  if (n < 3) return [];
  const turns = ring.map((q, i) => turnDeg(ring[(i + n - 1) % n]!, q, ring[(i + 1) % n]!));
  const breaks: number[] = [];
  turns.forEach((t, i) => { if (Math.abs(t) >= CORNER_TURN_DEG) breaks.push(i); });
  const start = breaks.length ? breaks[0]! : 0;
  const stops = breaks.length ? breaks : [0];
  const runs: Run[] = [];
  const pushEdges = (pts: Pt[]) => {
    for (let i = 0; i < pts.length - 1; i++) {
      if (distance(pts[i]!, pts[i + 1]!) >= MIN_LIMIT_LENGTH) runs.push({ kind: 'straight', a: pts[i]!, b: pts[i + 1]!, pts: [pts[i]!, pts[i + 1]!] });
    }
  };
  let i = start;
  do {
    const chain: Pt[] = [ring[i]!];
    let j = i;
    do {
      j = (j + 1) % n;
      chain.push(ring[j]!);
    } while (!stops.includes(j) && j !== start);
    i = j;
    if (chain.length < 2) continue;
    const a = chain[0]!, b = chain[chain.length - 1]!;
    if (distance(a, b) < MIN_LIMIT_LENGTH && chain.length > 2) { pushEdges(chain); continue; }
    let straight = true;
    for (let k = 1; k < chain.length - 1; k++) if (Math.abs(turnDeg(chain[k - 1]!, chain[k]!, chain[k + 1]!)) > COLLINEAR_TOL_DEG) { straight = false; break; }
    if (straight && !(arcs.length && curveThrough(chain, arcs))) { if (distance(a, b) >= MIN_LIMIT_LENGTH) runs.push({ kind: 'straight', a, b, pts: chain }); continue; }
    const fit = fitCurve(chain);
    if (fit && !straight && fit.delta >= MIN_CURVE_DEG) runs.push({ kind: 'curve', a, b, pts: chain, fit });
    else runs.push(...smoothRuns(chain, arcs));
  } while (i !== start);
  return runs;
}

/** Straight runs on one infinite line share a bearing. */
export interface LineGroup { az: number; offset: number; runs: Run[] }

export function groupStraight(runs: readonly Run[], origin: Pt): LineGroup[] {
  const groups: LineGroup[] = [];
  for (const r of runs) {
    if (r.kind !== 'straight') continue;
    const { az } = canonicalAzimuth(r.a, r.b);
    const rad = (az * Math.PI) / 180;
    // Signed distance of the line from the origin, along its normal.
    const nx = Math.cos(rad), ny = -Math.sin(rad);
    const off = (r.a.x - origin.x) * nx + (r.a.y - origin.y) * ny;
    const g = groups.find((q) => {
      let d = Math.abs(q.az - az);
      if (d > 180) d = 360 - d;
      return d < SAME_LINE_ANGLE_DEG && Math.abs(q.offset - off) < SAME_LINE_OFFSET;
    });
    if (g) g.runs.push(r); else groups.push({ az, offset: off, runs: [r] });
  }
  return groups;
}

export { azimuthDeg };
