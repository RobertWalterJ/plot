/**
 * Where streets meet badly (SPEC 6.4): two rights-of-way that run into each other away from an intersection, an
 * intersection so slanted that they do so beside it, one sharper than the municipality allows, two streets that meet a
 * third across from each other less than a street's width out of line (a jog), and a street that turns back on itself in
 * one corner.
 *
 * Pure functions. The values in MEET are drawing tolerances and search settings, not standards.
 */
import { closestOnSegment, pt, type Pt } from '../geometry/index.ts';
import { distToLine, LINED_UP } from './curvilinear.ts';

export const MEET = {
  /** Step along a street between the places looked at (m). */
  step: 2,
  /** Streets this near each other meet (m). */
  join: 1.5,
  /** Rights-of-way may touch by this much without counting (m). */
  slack: 0.5,
  /** An intersection takes up this many times half the two widths along each street: square ones take one, and 65 degrees a little more. */
  reach: 1.35,
  /** The sharpest corner one street turns (degrees off straight). */
  turn: 100,
  /** A street that turns more than this within its own width doubles back (degrees off straight). */
  back: 135,
} as const;

export interface MeetingLine { id: string; shape: readonly Pt[]; /** The corners before they are rounded. */ points?: readonly Pt[]; width: number }
export interface BadMeeting { kind: 'overlap' | 'corner' | 'slant' | 'jog'; ids: string[]; at: Pt; /** Length over which the rights-of-way overlap (m). */ length: number }


/** Where two lines cross or an end of one stands on the other. */
function nodesOf(a: readonly Pt[], b: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const [p, q] of [[a, b], [b, a]] as const) for (const e of [p[0]!, p[p.length - 1]!]) if (distToLine(e, q) < MEET.join) out.push(e);
  for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j + 1 < b.length; j++) {
    const p = a[i]!, c = b[j]!, ux = a[i + 1]!.x - p.x, uy = a[i + 1]!.y - p.y, vx = b[j + 1]!.x - c.x, vy = b[j + 1]!.y - c.y, den = ux * vy - uy * vx;
    if (Math.abs(den) < 1e-12) continue;
    const wx = c.x - p.x, wy = c.y - p.y, t = (wx * vy - wy * vx) / den, k = (wx * uy - wy * ux) / den;
    if (t >= 0 && t <= 1 && k >= 0 && k <= 1) out.push(pt(p.x + t * ux, p.y + t * uy));
  }
  return out;
}

/** A line's direction at a point on it, and whether the point is one of its ends. */
function directionAt(l: readonly Pt[], at: Pt): { end: boolean; dx: number; dy: number } {
  let best = Infinity, dx = 1, dy = 0;
  for (let i = 0; i + 1 < l.length; i++) {
    const c = closestOnSegment(at, l[i]!, l[i + 1]!), x = l[i + 1]!.x - l[i]!.x, y = l[i + 1]!.y - l[i]!.y, n = Math.hypot(x, y);
    if (n > 0 && c.dist < best) { best = c.dist; dx = x / n; dy = y / n; }
  }
  return { end: [l[0]!, l[l.length - 1]!].some((e) => Math.hypot(e.x - at.x, e.y - at.y) < MEET.join), dx, dy };
}

/** The angle two lines make where they meet (degrees, 90 is square), or null where one runs on as the other. */
function angleAt(a: readonly Pt[], b: readonly Pt[], at: Pt): number | null {
  const p = directionAt(a, at), q = directionAt(b, at);
  return p.end && q.end ? null : (Math.acos(Math.min(1, Math.abs(p.dx * q.dx + p.dy * q.dy))) * 180) / Math.PI;
}

/** Points along a line, `step` apart. */
function samples(l: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  let next = 0, run = 0;
  for (let i = 0; i + 1 < l.length; i++) {
    const a = l[i]!, b = l[i + 1]!, n = Math.hypot(b.x - a.x, b.y - a.y);
    for (; next <= run + n && n > 0; next += step) { const t = (next - run) / n; out.push(pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)); }
    run += n;
  }
  return out;
}

/** What one pair of streets does, from their shapes alone. */
interface Pair {
  slants: Pt[];
  /** Where the rights-of-way run into each other clear of any intersection of the two: places along the first, and how far off the second is. */
  close: { at: Pt; d: number }[];
  /** Where the two meet or cross. */
  nodes: Pt[];
  /** For each end of the first and of the second: does it stand on the other, and is that one of the other's own ends? */
  ends: { on: boolean; tip: boolean }[];
}

/** Pairs already worked out. A search moves one street at a time, so the others are asked for again and again. */
const known = new WeakMap<readonly Pt[], WeakMap<readonly Pt[], { key: string; pair: Pair }>>();
const boxes = new WeakMap<readonly Pt[], { x0: number; x1: number; y0: number; y1: number }>();
const APART: Pair = { slants: [], close: [], nodes: [], ends: [0, 1, 2, 3].map(() => ({ on: false, tip: false })) };

function boxOf(l: readonly Pt[]) {
  let b = boxes.get(l);
  if (!b) { b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }; for (const q of l) { b.x0 = Math.min(b.x0, q.x); b.x1 = Math.max(b.x1, q.x); b.y0 = Math.min(b.y0, q.y); b.y1 = Math.max(b.y1, q.y); } boxes.set(l, b); }
  return b;
}

function pairOf(a: MeetingLine, b: MeetingLine, minAngle: number): Pair {
  const half = (a.width + b.width) / 2, p = boxOf(a.shape), q = boxOf(b.shape), room = Math.max(half, MEET.join);
  if (p.x0 > q.x1 + room || q.x0 > p.x1 + room || p.y0 > q.y1 + room || q.y0 > p.y1 + room) return APART;
  const key = `${a.width}/${b.width}/${minAngle}`;
  let of = known.get(a.shape);
  if (!of) known.set(a.shape, (of = new WeakMap()));
  const had = of.get(b.shape);
  if (had?.key === key) return had.pair;
  const nodes = nodesOf(a.shape, b.shape);
  const close: Pair['close'] = [];
  for (const here of samples(a.shape, MEET.step)) {
    if (here.x < q.x0 - room || here.x > q.x1 + room || here.y < q.y0 - room || here.y > q.y1 + room) continue;
    const d = distToLine(here, b.shape);
    if (d >= half - MEET.slack || nodes.some((n) => Math.hypot(n.x - here.x, n.y - here.y) < half * MEET.reach)) continue;
    close.push({ at: here, d });
  }
  const slants = minAngle ? nodes.filter((n, k) => (angleAt(a.shape, b.shape, n) ?? 90) < minAngle - 0.5 && !nodes.slice(0, k).some((o) => Math.hypot(o.x - n.x, o.y - n.y) < half)) : [];
  const ends = ([[a.shape, b.shape], [b.shape, a.shape]] as const).flatMap(([l, o]) => [l[0]!, l[l.length - 1]!].map((e) => { const on = distToLine(e, o) < MEET.join; return { on, tip: on && directionAt(o, e).end }; }));
  const pair: Pair = { slants, close, nodes, ends };
  of.set(b.shape, { key, pair });
  return pair;
}

export function badMeetings(lines: readonly MeetingLine[], minAngle = 0): BadMeeting[] {
  const out: BadMeeting[] = [], touching = lines.map(() => [{ on: 0, through: false, by: -1 }, { on: 0, through: false, by: -1 }]);
  const pairs = lines.map((a, i) => lines.map((b, j) => (j > i ? pairOf(a, b, minAngle) : null)));
  const between = (i: number, j: number) => (i < j ? pairs[i]![j]! : pairs[j]![i]!);
  lines.forEach((_, i) => { for (let j = i + 1; j < lines.length; j++) between(i, j).ends.forEach((e, k) => { if (e.on) { const t = touching[k < 2 ? i : j]![k % 2]!; t.on++; t.through ||= !e.tip; t.by = k < 2 ? j : i; } }); });
  // A street drawn in pieces that run on end to end is one street. Where another meets one piece, the next piece is only
  // the rest of the street it meets, so the room that intersection takes is no fault on either.
  const goesOn = (i: number): number[] => touching[i]!.flatMap((t) => (t.on === 1 && !t.through ? [t.by] : []));
  const parts = lines.map((_, i) => goesOn(i));
  lines.forEach((a, i) => {
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j]!, pair = between(i, j);
      for (const at of pair.slants) out.push({ kind: 'slant', ids: [a.id, b.id], at, length: 0 });
      if (!pair.close.length) continue;
      const reach = ((a.width + b.width) / 2) * MEET.reach, met = [...parts[j]!.filter((o) => o !== i).flatMap((o) => between(i, o).nodes), ...parts[i]!.filter((o) => o !== j).flatMap((o) => between(j, o).nodes)];
      const close = pair.close.filter((c) => !met.some((n) => Math.hypot(n.x - c.at.x, n.y - c.at.y) < reach));
      if (close.length) out.push({ kind: 'overlap', ids: [a.id, b.id], at: close.reduce((x, y) => (y.d < x.d ? y : x)).at, length: close.length * MEET.step });
    }
    const pts = a.points ?? a.shape;
    for (let k = 1; k + 1 < pts.length; k++) {
      const u = { x: pts[k]!.x - pts[k - 1]!.x, y: pts[k]!.y - pts[k - 1]!.y }, v = { x: pts[k + 1]!.x - pts[k]!.x, y: pts[k + 1]!.y - pts[k]!.y };
      const turn = (Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * 180) / Math.PI;
      if (turn > MEET.turn) out.push({ kind: 'corner', ids: [a.id], at: pts[k]!, length: 0 });
    }
  });
  // Ends of streets that stand on another street, or where two others meet end to end.
  const ends = lines.flatMap((a, i) => [a.shape[0]!, a.shape[a.shape.length - 1]!].flatMap((at, k) => { const t = touching[i]![k]!; return t.on > 1 || t.through ? [{ at, i }] : []; }));
  ends.forEach((a, k) => {
    for (const b of ends.slice(k + 1)) {
      const d = Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y), ids = [lines[a.i]!.id, lines[b.i]!.id];
      if (a.i !== b.i && d > LINED_UP && d < (lines[a.i]!.width + lines[b.i]!.width) / 2 && !out.some((m) => m.kind !== 'corner' && ids.every((id) => m.ids.includes(id)))) out.push({ kind: 'jog', ids, at: a.at, length: d });
    }
  });
  return out;
}

/**
 * Streets that turn back on themselves within their own width: in one corner, in several close together, or where two
 * meet end to end. The land inside the turn can hold nothing, and a vehicle cannot make it. Said to the person, with
 * the place; the search above does not weigh it, since avoiding it there costs far more land than it saves.
 */
export function doublesBack(lines: readonly MeetingLine[]): BadMeeting[] {
  const out: BadMeeting[] = [], touching = lines.map(() => [{ on: 0, through: false, by: -1 }, { on: 0, through: false, by: -1 }]);
  lines.forEach((a, i) => { for (let j = i + 1; j < lines.length; j++) pairOf(a, lines[j]!, 0).ends.forEach((e, k) => { if (e.on) { const t = touching[k < 2 ? i : j]![k % 2]!; t.on++; t.through ||= !e.tip; t.by = k < 2 ? j : i; } }); });
  lines.forEach((a, i) => {
    // The street, and as far as the next corner or two of one that carries it on: nothing else meets it there.
    const own = a.points ?? a.shape, on = (k: 0 | 1): Pt[] => {
      const t = touching[i]![k]!, o = t.on === 1 && !t.through && t.by > i ? lines[t.by]! : null, q = o && (o.points ?? o.shape), e = k ? own[own.length - 1]! : own[0]!;
      if (!q) return [];
      const far = (x: Pt) => Math.hypot(x.x - e.x, x.y - e.y);
      return (far(q[0]!) <= far(q[q.length - 1]!) ? q : [...q].reverse()).slice(1, 6).filter((x) => far(x) > MEET.join);
    };
    const before = on(0).reverse(), pts = [...before, ...own, ...on(1)], turns = pts.map((q, k) => {
      if (!k || k === pts.length - 1) return 0;
      const u = { x: q.x - pts[k - 1]!.x, y: q.y - pts[k - 1]!.y }, v = { x: pts[k + 1]!.x - q.x, y: pts[k + 1]!.y - q.y };
      return (Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) * 180) / Math.PI;
    });
    for (let k = 1; k + 1 < pts.length; k++) {
      // A turn made in short steps is as sharp as the same turn made at once.
      let sum = turns[k]!, run = 0, n = k;
      while (Math.abs(sum) <= MEET.back && n + 2 < pts.length && (run += Math.hypot(pts[n + 1]!.x - pts[n]!.x, pts[n + 1]!.y - pts[n]!.y)) < a.width) sum += turns[++n]!;
      // What the other street does by itself is counted with that street.
      if (Math.abs(sum) > MEET.back && turns[k] && n >= before.length && k < before.length + own.length) { out.push({ kind: 'corner', ids: [...new Set([a.id, ...(k < before.length ? [lines[touching[i]![0]!.by]!.id] : []), ...(n >= before.length + own.length ? [lines[touching[i]![1]!.by]!.id] : [])])], at: pts[k]!, length: run }); k = n; }
    }
  });
  return out;
}
