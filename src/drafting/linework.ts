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

/** Split a closed ring into runs. */
export function ringRuns(ring: Ring): Run[] {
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
    if (straight) { if (distance(a, b) >= MIN_LIMIT_LENGTH) runs.push({ kind: 'straight', a, b, pts: chain }); continue; }
    const fit = fitCurve(chain);
    if (fit) runs.push({ kind: 'curve', a, b, pts: chain, fit });
    else pushEdges(chain);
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
