/**
 * Lot geometry for grading: which edges are street, side or rear, a frame
 * (u along the frontage, v into the lot), and the house footprint's depths.
 * Classification tolerances here are geometric, not planning standards.
 */
import { polygonArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { GradingLot } from './types.ts';

/** An edge counts as lying on the right-of-way when its midpoint is this close to its boundary (m). */
export const STREET_EDGE_TOLERANCE = 0.05;
/** A non-street edge is a rear edge when its direction is this close to parallel to the frontage (cosine)... */
const REAR_PARALLEL = 0.7;
/** ...and its midpoint lies beyond this share of the lot depth. */
const REAR_DEPTH_SHARE = 0.5;

/** 'lane': an edge on a rear lane. Its level is set by the lane, as a street edge's is by the street, and it is never the front. */
export type EdgeRole = 'street' | 'side' | 'rear' | 'lane';

export interface Edge { ia: number; ib: number; a: Pt; b: Pt; role: EdgeRole; length: number }

export interface LotFrame {
  lot: GradingLot;
  ring: Pt[];
  edges: Edge[];
  /** Origin at the start of the front chain. */
  o: Pt;
  /** Unit vector along the frontage and unit vector into the lot. */
  t: Pt;
  n: Pt;
  depth: number;
  frontMid: Pt;
  frontLength: number;
  streetVertex: boolean[];
  /** Corners on a rear lane that no street edge reaches. */
  laneVertex: boolean[];
  house: Ring | null;
  /** Depth of the house front and rear walls from the front lot line. */
  d1: number;
  d2: number;
  uMid: number;
  /** Nearest distance from the house to a side lot line. */
  sideClear: number;
  hasFrontage: boolean;
}

export const vOf = (f: Pick<LotFrame, 'o' | 'n'>, p: Pt) => (p.x - f.o.x) * f.n.x + (p.y - f.o.y) * f.n.y;
export const uOf = (f: Pick<LotFrame, 'o' | 't'>, p: Pt) => (p.x - f.o.x) * f.t.x + (p.y - f.o.y) * f.t.y;
export const pointAt = (f: LotFrame, u: number, v: number): Pt => ({ x: f.o.x + u * f.t.x + v * f.n.x, y: f.o.y + u * f.t.y + v * f.n.y });

function distToSegments(p: Pt, segs: readonly [Pt, Pt][]): number {
  let best = Infinity;
  for (const [a, b] of segs) {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (d < best) best = d;
  }
  return best;
}

export function rowSegments(row: readonly Polygon[]): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  for (const p of row) for (const r of [p.outer, ...p.holes]) for (let i = 0; i < r.length; i++) out.push([r[i]!, r[(i + 1) % r.length]!]);
  return out;
}

export function lotFrame(lot: GradingLot, rowSegs: readonly [Pt, Pt][], house: Ring | null, laneSegs: readonly [Pt, Pt][] = []): LotFrame {
  const ring = lot.polygon.outer;
  const n = ring.length;
  const lies = (segs: readonly [Pt, Pt][]) => ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    return distToSegments({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, segs) <= STREET_EDGE_TOLERANCE;
  });
  const roleStreet = lies(rowSegs), roleLane = laneSegs.length ? lies(laneSegs).map((l, i) => l && !roleStreet[i]) : ring.map(() => false);
  // Chains of consecutive street edges (cyclic).
  const chains: number[][] = [];
  if (roleStreet.some(Boolean)) {
    let start = roleStreet.findIndex((s, i) => s && !roleStreet[(i + n - 1) % n]);
    if (start < 0) start = 0;
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n;
      if (!roleStreet[i]) continue;
      if (k > 0 && roleStreet[(i + n - 1) % n]) chains[chains.length - 1]!.push(i);
      else chains.push([i]);
    }
  }
  const len = (i: number) => Math.hypot(ring[(i + 1) % n]!.x - ring[i]!.x, ring[(i + 1) % n]!.y - ring[i]!.y);
  let hasFrontage = chains.length > 0;
  let front: number[];
  if (chains.length) {
    // The front is the shorter chain: a corner lot's frontage is its shorter street side.
    front = chains.reduce((best, c) => (c.reduce((s, i) => s + len(i), 0) < best.reduce((s, i) => s + len(i), 0) ? c : best));
  } else {
    // No frontage on a right-of-way: use the longest edge.
    let bi = 0, bl = -1;
    for (let i = 0; i < n; i++) if (len(i) > bl) { bl = len(i); bi = i; }
    front = [bi];
    hasFrontage = false;
  }
  const first = ring[front[0]!]!;
  const last = ring[(front[front.length - 1]! + 1) % n]!;
  const fl = Math.hypot(last.x - first.x, last.y - first.y) || 1;
  const t = { x: (last.x - first.x) / fl, y: (last.y - first.y) / fl };
  const nrm = { x: -t.y, y: t.x };
  const frame0 = { o: first, t, n: nrm };
  const vs = ring.map((p) => vOf(frame0, p));
  const depth = Math.max(...vs);
  const frontIdx = new Set(front);
  const edges: Edge[] = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    let role: EdgeRole;
    if (roleStreet[i] || frontIdx.has(i)) role = 'street';
    else if (roleLane[i]) role = 'lane';
    else {
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      const par = Math.abs((dx * t.x + dy * t.y) / l);
      const vm = (vs[i]! + vs[(i + 1) % n]!) / 2;
      role = par >= REAR_PARALLEL && vm > REAR_DEPTH_SHARE * depth ? 'rear' : 'side';
    }
    return { ia: i, ib: (i + 1) % n, a, b, role, length: len(i) };
  });
  const streetVertex = ring.map((_, i) => edges[i]!.role === 'street' || edges[(i + n - 1) % n]!.role === 'street');
  const laneVertex = ring.map((_, i) => !streetVertex[i] && (edges[i]!.role === 'lane' || edges[(i + n - 1) % n]!.role === 'lane'));
  // Chain length along the front.
  let frontLength = 0;
  for (const i of front) frontLength += len(i);
  const frontMid = (() => {
    let acc = 0;
    const half = frontLength / 2;
    for (const i of front) {
      const l = len(i);
      if (acc + l >= half) { const f = l > 0 ? (half - acc) / l : 0; return { x: ring[i]!.x + f * (ring[(i + 1) % n]!.x - ring[i]!.x), y: ring[i]!.y + f * (ring[(i + 1) % n]!.y - ring[i]!.y) }; }
      acc += l;
    }
    return first;
  })();

  let d1 = 0, d2 = 0, uMid = 0, sideClear = Infinity;
  if (house && house.length >= 3) {
    const hv = house.map((p) => vOf(frame0, p));
    d1 = Math.max(0, Math.min(...hv));
    d2 = Math.min(depth, Math.max(...hv));
    const hu = house.map((p) => uOf(frame0, p));
    uMid = (Math.min(...hu) + Math.max(...hu)) / 2;
    const sideSegs: [Pt, Pt][] = edges.filter((e) => e.role === 'side').map((e) => [e.a, e.b]);
    if (sideSegs.length) for (const p of house) sideClear = Math.min(sideClear, distToSegments(p, sideSegs));
    else sideClear = Math.max(0.1, (Math.max(...ring.map((p) => uOf(frame0, p))) - Math.min(...ring.map((p) => uOf(frame0, p)))) / 2);
  }
  return { lot, ring, edges, o: first, t, n: nrm, depth, frontMid, frontLength, streetVertex, laneVertex, house, d1, d2, uMid, sideClear, hasFrontage };
}

export function houseFootprint(lot: GradingLot, override?: Polygon): Ring | null {
  const p = override ?? lot.envelope;
  return p && p.outer.length >= 3 && polygonArea(p) > 0 ? p.outer : null;
}

