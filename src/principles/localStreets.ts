/**
 * Streets to try where a gap is left between a block that stays and the rows of lots (SPEC 26.4). Each is a line a planner
 * would draw first: along the edge of the block that stays, along one side of it to a court, or through the middle of the
 * land. Lines only: whether one works is for the plan's own layout and rules to say.
 */
import { bounds, closestOnSegment, offset, pointInPolygon, polygonArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';

export type LocalStreetKind = 'edge' | 'side' | 'court' | 'middle';
export interface LocalStreet { kind: LocalStreetKind; points: Pt[]; culDeSac: boolean; /** The block it runs along. */ along?: string }
export interface LocalStreetInput {
  /** The street block the gap is in, as the streets leave it, and the gap itself. */
  land: Polygon; gap: Polygon;
  /** Blocks that stay where they are, by id. */
  fixed: readonly { id: string; polygon: Polygon }[];
  streets: readonly { id: string; points: readonly Pt[] }[];
  /** Right-of-way of the new street, and the depth of a usual lot (m). */
  width: number; depth: number;
}

/** Search limits, not standards: the shortest straight worth a street (m), how far a line is carried on to reach a street (m), how near a fixed block must be to the gap (m), the most a line turns and still counts as one side (radians). */
const LEG = 25, REACH = 90, NEAR = 3, SIDE = 0.2;
type Seg = [Pt, Pt];
const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a: Pt, b: Pt) => { const l = len(a, b) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
const ringSegs = (r: Ring): Seg[] => r.map((p, i) => [p, r[(i + 1) % r.length]!]);
const nearRing = (p: Pt, r: Ring) => Math.min(...ringSegs(r).map(([a, b]) => closestOnSegment(p, a, b).dist));
function meet(p: Pt, d: Pt, q: Pt, e: Pt): number | null { const c = d.x * e.y - d.y * e.x; return Math.abs(c) < 1e-6 ? null : ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / c; }

/** Carried on from `p` along `d`, the first street met and how far off it is. */
function reach(p: Pt, d: Pt, streets: LocalStreetInput['streets']): Pt | null {
  let best = Infinity;
  for (const s of streets) for (let i = 0; i + 1 < s.points.length; i++) {
    const a = s.points[i]!, b = s.points[i + 1]!, e = unit(a, b), t = meet(p, d, a, e); if (t === null || t < 0 || t > REACH) continue;
    const at = { x: p.x + d.x * t, y: p.y + d.y * t }, u = (at.x - a.x) * e.x + (at.y - a.y) * e.y; if (u < 0 || u > len(a, b)) continue;
    best = Math.min(best, t);
  }
  return Number.isFinite(best) ? { x: p.x + d.x * best, y: p.y + d.y * best } : null;
}

/** The straight sides of a ring, each as one segment: short pieces round a corner are left out, and a side in several pieces is one. */
function straights(r: Ring): Seg[] {
  const out: Seg[] = [], turn = (a: Seg, b: Seg) => { const p = unit(...a), q = unit(...b); return Math.abs(Math.atan2(p.x * q.y - p.y * q.x, p.x * q.x + p.y * q.y)); };
  for (const s of ringSegs(r)) { if (len(...s) < 0.5) continue; const last = out[out.length - 1]; if (last && turn(last, s) < SIDE / 4 && len(last[1], s[0]) < 1) out[out.length - 1] = [last[0], s[1]]; else out.push(s); }
  if (out.length > 1 && turn(out[out.length - 1]!, out[0]!) < SIDE / 4) { const l = out.pop()!; out[0] = [l[0], out[0]![1]]; }
  return out.filter(([a, b]) => len(a, b) >= LEG / 2);
}

export function localStreets(input: LocalStreetInput): LocalStreet[] {
  const { land, gap, fixed, streets, width, depth } = input, out: LocalStreet[] = [];
  const open = (p: Pt) => pointInPolygon(p, land) && !fixed.some((f) => pointInPolygon(p, f.polygon));
  for (const f of fixed) {
    if (!f.polygon.outer.some((p) => nearRing(p, gap.outer) < NEAR) && !gap.outer.some((p) => nearRing(p, f.polygon.outer) < NEAR)) continue;
    const moved = offset([f.polygon], width / 2).sort((a, b) => polygonArea(b) - polygonArea(a))[0]; if (!moved) continue;
    const sides = straights(moved.outer).map((s) => ({ s, open: open({ x: (s[0].x + s[1].x) / 2, y: (s[0].y + s[1].y) / 2 }) }));
    // Runs of open sides, in order round the block.
    const from = Math.max(0, sides.findIndex((x) => !x.open)), order = sides.map((_, i) => sides[(from + i) % sides.length]!), runs: Seg[][] = [];
    if (sides.every((x) => x.open)) continue;
    let run: Seg[] = [];
    for (const x of [...order, { s: order[0]!.s, open: false }]) { if (x.open) run.push(x.s); else { if (run.length) runs.push(run); run = []; } }
    for (const r of runs) {
      const line = joined(r), a = line && reach(line[0]!, unit(line[1]!, line[0]!), streets), b = line && reach(line[line.length - 1]!, unit(line[line.length - 2]!, line[line.length - 1]!), streets);
      if (line && r.length > 1 && a && b) out.push({ kind: 'edge', points: [a, ...line.slice(1, -1), b], culDeSac: false, along: f.id });
      for (const [p, q] of r) {
        if (len(p, q) < LEG) continue;
        const d = unit(p, q), at = reach(p, { x: -d.x, y: -d.y }, streets), to = reach(q, d, streets);
        if (at && to) out.push({ kind: 'side', points: [at, to], culDeSac: false, along: f.id });
        else if (at && len(at, q) > depth) out.push({ kind: 'court', points: [at, q], culDeSac: true, along: f.id });
        else if (to && len(to, p) > depth) out.push({ kind: 'court', points: [to, p], culDeSac: true, along: f.id });
      }
    }
  }
  // Through the middle of the gap, along its longest side.
  const long = ringSegs(gap.outer).sort((a, b) => len(...b) - len(...a))[0];
  if (long) {
    const d = unit(...long), b = bounds(gap.outer), n = { x: -d.y, y: d.x }, off = gap.outer.map((p) => p.x * n.x + p.y * n.y), mid = (Math.min(...off) + Math.max(...off)) / 2;
    const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, k = mid - (c.x * n.x + c.y * n.y), at = { x: c.x + n.x * k, y: c.y + n.y * k };
    const p = reach(at, { x: -d.x, y: -d.y }, streets), q = reach(at, d, streets);
    if (p && q && len(p, q) > LEG) out.push({ kind: 'middle', points: [p, q], culDeSac: false });
  }
  return out;
}

/** Sides in order as one line, cornered where each meets the next. */
function joined(r: readonly Seg[]): Pt[] | null {
  const pts: Pt[] = [r[0]![0]];
  for (let i = 0; i + 1 < r.length; i++) {
    const [a, b] = r[i]!, [p, q] = r[i + 1]!, t = meet(a, unit(a, b), p, unit(p, q)); if (t === null) return null;
    const d = unit(a, b), at = { x: a.x + d.x * t, y: a.y + d.y * t }; if (len(at, b) > REACH / 2 || len(at, p) > REACH / 2) return null;
    pts.push(at);
  }
  return [...pts, r[r.length - 1]![1]];
}
