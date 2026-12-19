/**
 * Mid-block connections (SPEC section 9). Any block whose street edge runs
 * longer than the maximum block length gets a pedestrian connection cut
 * across it at the middle of that edge; this repeats until every edge fits.
 *
 * The maximum block length and walkway width are the user's design inputs
 * (or a pattern preset's). Pure function.
 */
import { difference, intersection, bufferLine, polygonArea, pt, union, type Polygon, type Pt } from '../geometry/index.ts';
import type { NetLine } from './network.ts';

export interface MidblockInput {
  blocks: readonly Polygon[];
  maxBlockLength: number;
  walkwayWidth: number;
  /** Consecutive edges turning less than this are one block face (degrees). A drawing tolerance. */
  faceTurn?: number;
  /** Safety stop on the number of connections. */
  maxConnections?: number;
}

export interface MidblockResult {
  blocks: Polygon[];
  walkways: { id: string; centreline: Pt[]; polygon: Polygon[] }[];
  /** Walkway centrelines, ready for the pedestrian network. */
  lines: NetLine[];
  metrics: { maxBlockLength: number; faces: number; compliantFaces: number; percentCompliant: number };
}

/** Block faces: runs of edges that turn gently, as polylines. */
export function blockFaces(block: Polygon, faceTurn = 20): Pt[][] {
  const r = block.outer;
  const n = r.length;
  if (n < 3) return [];
  const heading = (i: number) => { const a = r[i]!, b = r[(i + 1) % n]!; return Math.atan2(b.y - a.y, b.x - a.x); };
  const turn = (i: number) => { let d = heading(i) - heading((i - 1 + n) % n); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d) * 180 / Math.PI; };
  const breaks = [...Array(n).keys()].filter((i) => turn(i) >= faceTurn);
  if (!breaks.length) return [[...r, r[0]!]];
  const faces: Pt[][] = [];
  for (let k = 0; k < breaks.length; k++) {
    const s = breaks[k]!, e = breaks[(k + 1) % breaks.length]!;
    const pts: Pt[] = [];
    for (let i = s; ; i = (i + 1) % n) { pts.push(r[i]!); if (i === e && pts.length > 1) break; if (pts.length > n + 1) break; }
    faces.push(pts);
  }
  return faces;
}

const len = (ps: readonly Pt[]) => ps.reduce((s, p, i) => (i ? s + Math.hypot(p.x - ps[i - 1]!.x, p.y - ps[i - 1]!.y) : 0), 0);

/** The point halfway along a polyline, with the unit direction there. */
function midpoint(ps: readonly Pt[]): { at: Pt; dir: Pt } {
  let half = len(ps) / 2;
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1]!, b = ps[i]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (half <= l || i === ps.length - 1) {
      const t = l ? Math.min(1, half / l) : 0;
      return { at: pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), dir: pt((b.x - a.x) / (l || 1), (b.y - a.y) / (l || 1)) };
    }
    half -= l;
  }
  return { at: ps[0]!, dir: pt(1, 0) };
}

export function insertMidblockConnections(input: MidblockInput): MidblockResult {
  const { maxBlockLength: max, walkwayWidth: w } = input;
  const turnTol = input.faceTurn ?? 20;
  const limit = input.maxConnections ?? 200;
  let blocks = [...input.blocks];
  const walkways: MidblockResult['walkways'] = [];
  const originalFaces = input.blocks.flatMap((b) => blockFaces(b, turnTol).map(len));

  for (let guard = 0; guard < limit; guard++) {
    // The longest face over the limit, across all blocks.
    let worst: { b: number; face: Pt[]; l: number } | null = null;
    blocks.forEach((b, bi) => {
      for (const f of blockFaces(b, turnTol)) { const l = len(f); if (l > max + 1e-9 && (!worst || l > worst.l)) worst = { b: bi, face: f, l }; }
    });
    if (!worst) break;
    const { b, face } = worst as { b: number; face: Pt[]; l: number };
    const block = blocks[b]!;
    const { at, dir } = midpoint(face);
    // Inward normal: the block ring is counter-clockwise, so inside is to the left.
    const nrm = pt(-dir.y, dir.x);
    const probe = pt(at.x + nrm.x * 1e-3, at.y + nrm.y * 1e-3);
    const depth = rayExit(block, probe, nrm);
    if (!(depth > 0)) break;
    // Run the walkway from just outside the face to just past the far side.
    const reach = depth + w;
    const centre = [pt(at.x - nrm.x * w, at.y - nrm.y * w), pt(at.x + nrm.x * reach, at.y + nrm.y * reach)];
    const strip = intersection([block], bufferLine(centre, w / 2));
    const cut = difference([block], strip).filter((p) => polygonArea(p) > 1e-6);
    // A scrap the walkway cuts off a block corner (smaller than a square of the walkway width) is part of the
    // walkway block, not a block of its own: it could hold no lot and would have no frontage (SPEC 7.3).
    const scraps = cut.filter((p) => polygonArea(p) < w * w);
    const rest = cut.filter((p) => polygonArea(p) >= w * w);
    if (!strip.length || rest.length < 2) break; // the cut did not split the block: stop rather than loop
    const id = `W${walkways.length + 1}`;
    const exit = pt(at.x + nrm.x * depth, at.y + nrm.y * depth);
    walkways.push({ id, centreline: [at, exit], polygon: scraps.length ? union(strip, scraps) : strip });
    blocks = [...blocks.slice(0, b), ...rest, ...blocks.slice(b + 1)];
  }

  const faces = blocks.flatMap((b) => blockFaces(b, turnTol).map(len));
  const compliant = faces.filter((l) => l <= max + 1e-9).length;
  return {
    blocks,
    walkways,
    lines: walkways.map((x) => ({ id: x.id, points: x.centreline, kind: 'walkway' as const })),
    metrics: {
      maxBlockLength: Math.max(0, ...originalFaces),
      faces: faces.length,
      compliantFaces: compliant,
      percentCompliant: faces.length ? (100 * compliant) / faces.length : 100,
    },
  };
}

/** Distance along a ray from an inside point to where it first leaves the polygon. */
function rayExit(poly: Polygon, p: Pt, d: Pt): number {
  let best = Infinity;
  for (const r of [poly.outer, ...poly.holes]) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      const e = pt(b.x - a.x, b.y - a.y);
      const den = d.x * e.y - d.y * e.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / den;
      const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
      if (u >= 0 && u <= 1 && t > 1e-9) best = Math.min(best, t);
    }
  }
  return Number.isFinite(best) ? best : 0;
}
