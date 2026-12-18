/**
 * Cluster open space (SPEC section 9). Sets aside a target share of the site
 * as common open space, taking the blocks nearest a chosen point (the site's
 * centre by default) whole and cutting the last one to the exact area. The
 * blocks that remain take the lot fabric, usually at reduced lot sizes.
 *
 * The target share is a design input. Pure function.
 */
import {
  bounds, centroid, difference, edgeDirections, halfPlane, intersection, polygonArea, pt, rotateRing, totalArea, type Polygon, type Pt,
} from '../geometry/index.ts';

export interface ClusterInput {
  blocks: readonly Polygon[];
  /** Area the share is taken of, normally the whole site (m2). */
  siteArea: number;
  /** Share of the site to keep as common open space, 0 to 1. */
  targetShare: number;
  /** Open space gathers around this point; the blocks' centre if omitted. */
  focus?: Pt;
}

export interface ClusterResult {
  openSpace: Polygon[];
  blocks: Polygon[];
  /** Achieved share of the site. */
  share: number;
}

export function clusterOpenSpace(input: ClusterInput): ClusterResult {
  const target = Math.max(0, input.targetShare) * input.siteArea;
  const all = input.blocks.filter((b) => polygonArea(b) > 0);
  if (!all.length || target <= 0) return { openSpace: [], blocks: [...all], share: 0 };
  const focus = input.focus ?? weightedCentre(all);
  const order = all.map((b, i) => ({ i, d: dist(centroid(b.outer), focus) })).sort((a, b) => a.d - b.d);
  const open: Polygon[] = [];
  const keep = new Set(all.map((_, i) => i));
  const extra: Polygon[] = [];
  let got = 0;
  for (const { i } of order) {
    if (got >= target - 1e-6) break;
    const b = all[i]!;
    const a = polygonArea(b);
    keep.delete(i);
    if (got + a <= target + 1e-6) { open.push(b); got += a; continue; }
    const [part, rest] = cutToArea(b, target - got, focus);
    open.push(...part);
    extra.push(...rest);
    got += totalArea(part);
  }
  return {
    openSpace: open,
    blocks: [...all.filter((_, i) => keep.has(i)), ...extra],
    share: input.siteArea > 0 ? got / input.siteArea : 0,
  };
}

/** Cut a block across its main direction so the part nearest the focus has the given area. */
function cutToArea(b: Polygon, area: number, focus: Pt): [Polygon[], Polygon[]] {
  const ang = edgeDirections(b.outer)[0] ?? 0;
  // Measure along the main direction, starting from the end nearer the focus.
  const local = rotateRing(b.outer, -ang);
  const bb = bounds(local);
  const fx = rotateRing([focus], -ang)[0]!.x;
  const fromLow = Math.abs(fx - bb.minX) <= Math.abs(fx - bb.maxX);
  const along = (s: number) => {
    // The cut line sits at s along the main direction; keep the side toward the start.
    const x = fromLow ? bb.minX + s : bb.maxX - s;
    const base = rotateRing([pt(x, 0), pt(x, 1)], ang);
    // halfPlane keeps the left side: heading +y keeps lower x, heading -y keeps higher x.
    const [p, q] = fromLow ? [base[0]!, base[1]!] : [base[1]!, base[0]!];
    return intersection([b], [halfPlane(p, q)]);
  };
  let lo = 0, hi = bb.maxX - bb.minX;
  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;
    if (totalArea(along(mid)) < area) lo = mid; else hi = mid;
  }
  const part = along(hi);
  return [part, difference([b], part)];
}

function weightedCentre(ps: readonly Polygon[]): Pt {
  let x = 0, y = 0, w = 0;
  for (const p of ps) { const a = polygonArea(p), c = centroid(p.outer); x += c.x * a; y += c.y * a; w += a; }
  return pt(x / w, y / w);
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
