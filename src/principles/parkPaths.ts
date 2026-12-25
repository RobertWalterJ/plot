/**
 * Paths inside a park: a loop round its open middle that meets the streets and walkways at its edge, and paths straight
 * across where streets end at both sides, spaced so a full field fits between them. They join the pedestrian network, so
 * a park is a way through and not something to walk around. Pure functions.
 */
import { bufferLine, closestOnSegment, intersection, offset, pointInPolygon, polygonArea, pt, union, type Polygon, type Pt } from '../geometry/index.ts';
import type { NetLine } from './network.ts';
import { openMiddle } from './parkPlanting.ts';

export interface ParkPaths {
  /** Path centrelines, run on to the street centrelines they open onto. */
  lines: NetLine[];
  /** Where people walk in, on the park's edge. */
  entrances: Pt[];
  /** The paved paths, inside the park. */
  paving: Polygon[];
}
export interface ParkPathInput {
  id: string;
  park: Polygon;
  streets: readonly NetLine[];
  /** Ends of walkways that may open onto the park. */
  walkEnds?: readonly Pt[];
  width: number;
  /** Least distance between paths across the middle (m). */
  crossing: number;
  /** One path all the way round, this far inside the edge (m), and none across: a trail round a pond. */
  round?: number;
}

/** A place on the edge within this of a street's own line is on that street, past half its width; entrances nearer than the next are one; an end this near the edge opens onto the park (m). Drawing tolerances. */
const BESIDE = 6, SAME = 12, AT_EDGE = 0.5;
/** Most a path across leans from the straight way over (as a share of its length): past this the two streets do not line up. A drawing setting. */
const LEAN = 0.35;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const nearestOn = (p: Pt, line: readonly Pt[]) => { let best = { at: line[0]!, d: dist(p, line[0]!) }; for (let i = 1; i < line.length; i++) { const c = closestOnSegment(p, line[i - 1]!, line[i]!); if (c.dist < best.d) best = { at: c.pt, d: c.dist }; } return best; };
const closed = (r: readonly Pt[]) => [...r, r[0]!];

export function parkPaths(q: ParkPathInput): ParkPaths {
  const none: ParkPaths = { lines: [], entrances: [], paving: [] }, middle = [...(q.round === undefined ? openMiddle(q.park) : offset([q.park], -q.round))].sort((a, b) => polygonArea(b) - polygonArea(a))[0];
  if (!middle) return none;
  const edge = closed(q.park.outer), loop = closed(middle.outer);
  // Places on the network a person would step off from: street ends and corners beside the park.
  const spots: { street: Pt; edge: Pt; rank: number }[] = [];
  const beside = q.streets.map((s) => ({ s, half: (s.width ?? 0) / 2 })), lines = beside.filter(({ s, half }) => s.points.some((p, i) => i > 0 && nearSeg(s.points[i - 1]!, p, edge, half + BESIDE)));
  const add = (p: Pt, half: number, rank: number) => { const e = nearestOn(p, edge); if (e.d < half * Math.SQRT2 + BESIDE) spots.push({ street: p, edge: e.at, rank }); };
  for (const { s, half } of lines) for (const o of beside) {
    if (o.s === s) continue;
    // Another street's end on this one, or a bend shared by two: a junction beside the park.
    for (const p of [o.s.points[0]!, o.s.points[o.s.points.length - 1]!]) if (nearestOn(p, s.points).d < 0.1) add(p, half, 0);
  }
  for (const c of q.park.outer) for (const { s, half } of lines) { const n = nearestOn(c, s.points); if (n.d < half + BESIDE && cornerTurn(q.park.outer, c)) spots.push({ street: n.at, edge: c, rank: 1 }); }
  for (const e of q.walkEnds ?? []) { const n = nearestOn(e, edge); if (n.d < AT_EDGE) spots.push({ street: e, edge: n.at, rank: -1 }); }
  // With no junction beside it, the middle of each street side.
  if (!spots.length) for (const { s, half } of lines) { const m = [...q.park.outer].map((a, i) => { const b = q.park.outer[(i + 1) % q.park.outer.length]!; return { at: pt((a.x + b.x) / 2, (a.y + b.y) / 2), l: dist(a, b) }; }).filter((x) => nearestOn(x.at, s.points).d < half + BESIDE).sort((a, b) => b.l - a.l)[0]; if (m) spots.push({ street: nearestOn(m.at, s.points).at, edge: m.at, rank: 2 }); }
  const kept: typeof spots = [];
  for (const s of [...spots].sort((a, b) => a.rank - b.rank)) if (!kept.some((k) => dist(k.edge, s.edge) < SAME && s.rank >= 0)) kept.push(s);
  if (!kept.length) return none;

  const out: Pt[][] = [loop], join = (s: (typeof kept)[number]) => { const m = nearestOn(s.edge, loop); return m.at; };
  const stubs = kept.map((s) => { const m = join(s); out.push([s.street, ...(dist(s.street, s.edge) > 0.05 ? [s.edge] : []), m]); return { s, m }; });
  // Straight across between entrances on opposite sides, the longest way round first.
  const round = (() => { const at = [0]; loop.forEach((p, i) => { if (i) at.push(at[i - 1]! + dist(loop[i - 1]!, p)); }); return { total: at[at.length - 1]!, along: (p: Pt) => { let best = { d: Infinity, s: 0 }; for (let i = 1; i < loop.length; i++) { const c = closestOnSegment(p, loop[i - 1]!, loop[i]!); if (c.dist < best.d) best = { d: c.dist, s: at[i - 1]! + dist(loop[i - 1]!, c.pt) }; } return best.s; } }; })();
  const across = q.round !== undefined ? [] : stubs.flatMap((a, i) => stubs.slice(i + 1).map((b) => {
    const l = dist(a.m, b.m), g = Math.abs(round.along(a.m) - round.along(b.m)), way = Math.min(g, round.total - g);
    return { a: a.m, b: b.m, l, gain: way - l, lean: leanOf(a.m, b.m, loop) };
  })).filter((c) => c.l > SAME && c.gain > c.l * 0.5 && c.lean < LEAN && inside(c.a, c.b, middle)).sort((x, y) => y.gain / y.l - x.gain / x.l);
  const cross: { a: Pt; b: Pt }[] = [];
  for (const c of across) {
    const mid = pt((c.a.x + c.b.x) / 2, (c.a.y + c.b.y) / 2);
    if (cross.some((k) => Math.min(nearestOn(mid, [k.a, k.b]).d, nearestOn(c.a, [k.a, k.b]).d, nearestOn(c.b, [k.a, k.b]).d) < q.crossing)) continue;
    cross.push(c); out.push([c.a, c.b]);
  }
  return {
    lines: out.map((points, i) => ({ id: `${q.id}-${i + 1}`, points, kind: 'walkway' })),
    entrances: kept.map((s) => s.edge),
    paving: intersection(union(out.flatMap((l) => bufferLine(l, q.width / 2))), [q.park]),
  };
}

/** Whether a stretch of street comes within a distance of an outline. */
const nearSeg = (a: Pt, b: Pt, edge: readonly Pt[], d: number) => { const n = Math.max(1, Math.ceil(dist(a, b) / BESIDE)); for (let k = 0; k <= n; k++) if (nearestOn(pt(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n), edge).d < d) return true; return false; };
/** Whether an outline turns a real corner here (over 45 degrees). */
function cornerTurn(ring: readonly Pt[], c: Pt): boolean {
  const i = ring.indexOf(c), a = ring[(i - 1 + ring.length) % ring.length]!, b = ring[(i + 1) % ring.length]!, u = pt(c.x - a.x, c.y - a.y), v = pt(b.x - c.x, b.y - c.y);
  return u.x * v.x + u.y * v.y < Math.SQRT1_2 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
}
/** How far a line leans from square to the side it starts on, 0 square to 1 along it. */
function leanOf(a: Pt, b: Pt, loop: readonly Pt[]): number {
  const l = dist(a, b);
  let most = 0;
  for (const p of [a, b]) {
    let side = { d: Infinity, t: 0 };
    for (let i = 1; i < loop.length; i++) { const u = loop[i - 1]!, v = loop[i]!, s = dist(u, v), c = closestOnSegment(p, u, v); if (s > SAME / 2 && c.dist < side.d) side = { d: c.dist, t: Math.abs(((v.x - u.x) * (b.x - a.x) + (v.y - u.y) * (b.y - a.y)) / (s * l)) }; }
    most = Math.max(most, side.t);
  }
  return most;
}
const inside = (a: Pt, b: Pt, p: Polygon) => [0.1, 0.3, 0.5, 0.7, 0.9].every((t) => pointInPolygon(pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), p));
