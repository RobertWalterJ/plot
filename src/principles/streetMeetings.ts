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
} as const;

export interface MeetingLine { id: string; shape: readonly Pt[]; /** The corners before they are rounded. */ points?: readonly Pt[]; width: number }
export interface BadMeeting { kind: 'overlap' | 'corner' | 'slant' | 'jog'; ids: string[]; at: Pt; /** Length over which the rights-of-way overlap (m). */ length: number }

const box = (l: MeetingLine) => { const m = l.width / 2; return { x0: Math.min(...l.shape.map((q) => q.x)) - m, x1: Math.max(...l.shape.map((q) => q.x)) + m, y0: Math.min(...l.shape.map((q) => q.y)) - m, y1: Math.max(...l.shape.map((q) => q.y)) + m }; };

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

export function badMeetings(lines: readonly MeetingLine[], minAngle = 0): BadMeeting[] {
  const out: BadMeeting[] = [], boxes = lines.map(box), along = new Map<number, Pt[]>();
  const stations = (i: number) => { let q = along.get(i); if (!q) along.set(i, (q = samples(lines[i]!.shape, MEET.step))); return q; };
  lines.forEach((a, i) => {
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j]!, p = boxes[i]!, q = boxes[j]!;
      if (p.x0 > q.x1 || q.x0 > p.x1 || p.y0 > q.y1 || q.y0 > p.y1) continue;
      const half = (a.width + b.width) / 2, nodes = nodesOf(a.shape, b.shape);
      let length = 0, at: Pt | null = null, near = Infinity;
      for (const here of stations(i)) {
        if (here.x < q.x0 - half || here.x > q.x1 + half || here.y < q.y0 - half || here.y > q.y1 + half) continue;
        const d = distToLine(here, b.shape);
        if (d >= half - MEET.slack || nodes.some((n) => Math.hypot(n.x - here.x, n.y - here.y) < half * MEET.reach)) continue;
        length += MEET.step;
        if (d < near) { near = d; at = here; }
      }
      const slants = minAngle ? nodes.filter((n, k) => (angleAt(a.shape, b.shape, n) ?? 90) < minAngle - 0.5 && !nodes.slice(0, k).some((o) => Math.hypot(o.x - n.x, o.y - n.y) < half)) : [];
      for (const at of slants) out.push({ kind: 'slant', ids: [a.id, b.id], at, length: 0 });
      if (at) out.push({ kind: 'overlap', ids: [a.id, b.id], at, length });
    }
    const pts = a.points ?? a.shape;
    for (let k = 1; k + 1 < pts.length; k++) {
      const u = { x: pts[k]!.x - pts[k - 1]!.x, y: pts[k]!.y - pts[k - 1]!.y }, v = { x: pts[k + 1]!.x - pts[k]!.x, y: pts[k + 1]!.y - pts[k]!.y };
      const turn = (Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * 180) / Math.PI;
      if (turn > MEET.turn) out.push({ kind: 'corner', ids: [a.id], at: pts[k]!, length: 0 });
    }
  });
  // Ends of streets that stand on another street, or where two others meet end to end.
  const ends = lines.flatMap((a, i) => [a.shape[0]!, a.shape[a.shape.length - 1]!].filter((e) => {
    const there = lines.filter((b, j) => j !== i && distToLine(e, b.shape) < MEET.join);
    return there.length > 1 || there.some((b) => !directionAt(b.shape, e).end);
  }).map((at) => ({ at, i })));
  ends.forEach((a, k) => {
    for (const b of ends.slice(k + 1)) {
      const d = Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y), ids = [lines[a.i]!.id, lines[b.i]!.id];
      if (a.i !== b.i && d > LINED_UP && d < (lines[a.i]!.width + lines[b.i]!.width) / 2 && !out.some((m) => m.kind !== 'corner' && ids.every((id) => m.ids.includes(id)))) out.push({ kind: 'jog', ids, at: a.at, length: d });
    }
  });
  return out;
}
