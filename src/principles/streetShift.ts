/**
 * Moving a street that is already there, a little, in place of adding one (SPEC 26.10). Two blocks share a street: where one
 * is too deep for the rows it has and the other has depth to spare, the street between them can settle both. A trial, tried
 * only when the person asks for it. Lines only: the plan's own street and lot layouts say whether it works. Pure functions.
 */
import { closestOnSegment, polygon, type Polygon, type Pt } from '../geometry/index.ts';
import { COMPOSE, streetSides, type CompositionInput } from './blockComposition.ts';

export interface ShiftStreet { id: string; points: readonly Pt[]; /** Half its right-of-way (m). */ half: number }
export interface Shift {
  id: string; /** How far it moves (m), and which way. */ by: number; toward: Pt;
  /** Every street whose line changes: the one that moves, and those that end on it. */
  lines: Map<string, Pt[]>;
  /** Depth of this block and of the one across the street, before and after (m). */
  depth: [number, number]; across: [number, number];
}
/** Search limits, not standards: the most and the least a street moves (m), and how near a line must pass to count as meeting it (m). */
export const SHIFT = { most: 30, least: 2, meet: 0.5 } as const;

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a: Pt, b: Pt): Pt => { const l = len(a, b) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
const move = (p: Pt, d: Pt, by: number): Pt => ({ x: p.x + d.x * by, y: p.y + d.y * by });
/** Where two endless lines cross. */
const cross = (p: Pt, d: Pt, a: Pt, b: Pt): Pt | null => { const e = unit(a, b), c = d.x * e.y - d.y * e.x; return Math.abs(c) < 0.2 ? null : move(p, d, ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / c); };
const pairs = (ps: readonly Pt[], ring = false): [Pt, Pt][] => (ring ? ps.map((p, i): [Pt, Pt] => [p, ps[(i + 1) % ps.length]!]) : ps.slice(1).map((p, i): [Pt, Pt] => [ps[i]!, p]));
/** Along `d` from `p`, every place an outline is met. */
const hits = (p: Pt, d: Pt, ring: readonly Pt[]) => pairs(ring, true).flatMap(([a, b]) => { const e = { x: b.x - a.x, y: b.y - a.y }, c = d.x * e.y - d.y * e.x; if (Math.abs(c) < 1e-9) return []; const w = { x: a.x - p.x, y: a.y - p.y }, t = (w.x * e.y - w.y * e.x) / c, s = (w.x * d.y - w.y * d.x) / c; return t > 1e-6 && s >= 0 && s <= 1 ? [t] : []; }).sort((a, b) => a - b);
/** The middle depth of a block read square to one side of it, and whether a street runs along the far side. */
function depthFrom(block: Polygon, a: Pt, b: Pt, inward: Pt, row: readonly Polygon[]): { depth: number; street: boolean } | null {
  const d = unit(a, b), read: { t: number; street: boolean }[] = [], near = row.flatMap((p) => [p.outer, ...p.holes].flatMap((r) => pairs(r, true)));
  for (let t = COMPOSE.step; t < len(a, b); t += COMPOSE.step) { const p = move(move(a, d, t), inward, 1e-3), far = hits(p, inward, block.outer).at(-1); if (far) { const e = move(p, inward, far); read.push({ t: far, street: near.some(([x, y]) => closestOnSegment(e, x, y).dist < 0.1) }); } }
  if (!read.length) return null;
  return { depth: read.map((r) => r.t).sort((x, y) => x - y)[read.length >> 1]!, street: read.filter((r) => r.street).length > read.length / 2 };
}

/** The moves that leave both blocks a whole number of rows deep, the shortest first. A street that bends is left where it is. */
export function streetShifts(q: Pick<CompositionInput, 'block' | 'row' | 'depth'>, blocks: readonly Polygon[], streets: readonly ShiftStreet[], boundary: readonly Pt[]): Shift[] {
  const out: Shift[] = [];
  for (const [a, b] of streetSides(q.block, q.row)) {
    const d = unit(a, b), inward = { x: -d.y, y: d.x }, middle = move(a, d, len(a, b) / 2);
    const s = streets.find((x) => { const e = unit(x.points[0]!, x.points[x.points.length - 1]!); return Math.abs(e.x * d.x + e.y * d.y) > COMPOSE.alike && pairs(x.points).every(([p, r]) => { const f = unit(p, r); return Math.abs(f.x * e.x + f.y * e.y) > 0.999; }) && pairs(x.points).some(([p, r]) => closestOnSegment(middle, p, r).dist < x.half + SHIFT.meet); });
    if (!s || out.some((o) => o.id === s.id)) continue;
    // The block on the other side of it.
    const over = move(middle, inward, -(2 * s.half + 1)), other = blocks.find((p) => p !== q.block && hits(over, d, p.outer).length % 2 === 1); if (!other) continue;
    const back = { x: -inward.x, y: -inward.y }, own = depthFrom(q.block, a, b, inward, q.row), far = depthFrom(other, move(a, back, 2 * s.half), move(b, back, 2 * s.half), back, q.row); if (!own || !far) continue;
    const rows = own.street ? 2 : 1, rows2 = far.street ? 2 : 1, fits = (v: number, n: number) => v >= n * q.depth.least && v <= n * q.depth.most;
    if (fits(own.depth, rows)) continue;
    // Far enough for this block to reach the depth of its rows, then as far as the depth a lot is wanted to have.
    const nearest = own.depth > rows * q.depth.most ? rows * q.depth.most : rows * q.depth.least;
    for (const to of [nearest, rows * q.depth.target]) {
      const by = Math.round((own.depth - to) * 10) / 10, size = Math.abs(by), slack = by > 0 ? Math.ceil(by * 2) / 2 : Math.floor(by * 2) / 2;
      if (size < SHIFT.least || size > SHIFT.most || !fits(far.depth + slack, rows2) || out.some((o) => o.id === s.id && Math.abs(o.by - Math.abs(slack)) < SHIFT.least)) continue;
      const toward = slack > 0 ? inward : back, lines = slid(s, toward, Math.abs(slack), streets, boundary);
      out.push({ id: s.id, by: Math.abs(slack), toward, lines, depth: [own.depth, own.depth - slack], across: [far.depth, far.depth + slack] });
    }
  }
  return out.sort((x, y) => x.by - y.by);
}

/** The street moved square to itself. Its ends stay on what they met, and a street that ended on it ends on it still. */
function slid(s: ShiftStreet, n: Pt, by: number, streets: readonly ShiftStreet[], boundary: readonly Pt[]): Map<string, Pt[]> {
  const at = s.points.map((p) => move(p, n, by)), first = s.points[0]!, last = s.points[s.points.length - 1]!, dir = unit(first, last), out = new Map<string, Pt[]>();
  const edges = [...streets.filter((x) => x.id !== s.id).flatMap((x) => pairs(x.points)), ...pairs(boundary, true)];
  [0, at.length - 1].forEach((i) => { const on = edges.find(([a, b]) => closestOnSegment(s.points[i]!, a, b).dist < SHIFT.meet && cross(at[i]!, dir, a, b)); if (on) at[i] = cross(at[i]!, dir, ...on)!; });
  out.set(s.id, at);
  for (const x of streets) {
    if (x.id === s.id || x.points.length < 2) continue;
    const pts = [...x.points]; let moved = false;
    for (const [i, j] of [[0, 1], [pts.length - 1, pts.length - 2]] as const) {
      const inner = pairs(s.points).some(([a, b]) => closestOnSegment(x.points[i]!, a, b).dist < SHIFT.meet) && len(x.points[i]!, first) > SHIFT.meet && len(x.points[i]!, last) > SHIFT.meet; if (!inner) continue;
      const to = cross(x.points[i]!, unit(x.points[j]!, x.points[i]!), at[0]!, at[at.length - 1]!); if (to) { pts[i] = to; moved = true; }
    }
    if (moved) out.set(x.id, pts);
  }
  return out;
}
/** Land a straight street takes, for checking what it would lie on. */
export const strip = (points: readonly Pt[], half: number): Polygon => { const a = points[0]!, b = points[points.length - 1]!, d = unit(a, b), n = { x: -d.y, y: d.x }; return polygon([move(a, n, -half), move(b, n, -half), move(b, n, half), move(a, n, half)]); };
