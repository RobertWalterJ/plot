/**
 * How a vehicle moves at walking pace, and the ground it covers (SPEC section 6, vehicle turning check).
 *
 * The middle of the rear wheels follows the vehicle's heading and the front wheels steer it: on a curve the rear wheels run
 * at wheelbase / tan(steering angle) from its centre. A trailer follows its hitch the same way. The wheels turn no faster
 * than the time given from full left to full right allows, so a vehicle never starts a curve at full lock. Two shapes come
 * out: the body, which has to miss walls, parked cars and trees, and the wheels, which have to stay on the pavement.
 * Pure functions.
 */
import { polygon, pt, type Polygon, type Pt } from '../geometry/index.ts';

export interface Vehicle {
  length: number; width: number;
  /** Front bumper to front wheels, and front wheels to rear wheels (m). */
  front: number; wheelbase: number;
  /** Most the front wheels turn from straight ahead (degrees). */
  steer: number;
  /** Seconds from full left to full right. */
  lock: number;
  trailer?: { /** Hitch behind the rear wheels of the tractor, hitch to trailer wheels, front of the trailer ahead of the hitch, and its length (m). */ hitch: number; wheelbase: number; ahead: number; length: number; /** Most it folds (degrees). */ fold: number };
}
/** Middle of the rear wheels, heading (radians), steering angle (radians, left positive) and heading of the trailer. */
export interface Pose { x: number; y: number; h: number; steer: number; tail: number }

const RAD = Math.PI / 180;
export const poseAt = (at: Pt, h: number, steer = 0): Pose => ({ x: at.x, y: at.y, h, steer, tail: h });

/** One short move of `ds` metres, back where negative, with the wheels turning toward `want` (radians). `speed` in m/s; null lets the wheels turn while standing. */
export function move(v: Vehicle, p: Pose, ds: number, want: number, speed: number | null): Pose {
  const most = v.steer * RAD, aim = Math.max(-most, Math.min(most, want)), swing = speed === null ? Infinity : ((2 * most) / v.lock) * (Math.abs(ds) / speed);
  const steer = p.steer + Math.max(-swing, Math.min(swing, aim - p.steer)), mean = (p.steer + steer) / 2, dh = (ds * Math.tan(mean)) / v.wheelbase, h = p.h + dh / 2;
  const next = { x: p.x + Math.cos(h) * ds, y: p.y + Math.sin(h) * ds, h: p.h + dh, steer, tail: p.h + dh };
  if (v.trailer) { // By the heading of the trailer halfway along the step.
    const t = v.trailer, by = (a: number) => (ds * Math.sin(a) - dh * t.hitch * Math.cos(a)) / t.wheelbase, a = h - p.tail; next.tail = p.tail + by(a - by(a) / 2); }
  return next;
}
/** The angle between a tractor and its trailer (degrees). */
export const fold = (v: Vehicle, p: Pose): number => (v.trailer ? Math.abs(p.h - p.tail) / RAD : 0);

const quad = (x: number, y: number, h: number, back: number, ahead: number, half: number): Pt[] => {
  const c = Math.cos(h), s = Math.sin(h);
  return [[ahead, half], [back, half], [back, -half], [ahead, -half]].map(([u, w]) => pt(x + u! * c - w! * s, y + u! * s + w! * c));
};
const hitchOf = (v: Vehicle, p: Pose) => ({ x: p.x - Math.cos(p.h) * (v.trailer?.hitch ?? 0), y: p.y - Math.sin(p.h) * (v.trailer?.hitch ?? 0) });
/** The outline of each body: the vehicle, or the tractor back to its rear wheels and the trailer. Front left, rear left, rear right, front right. */
export function bodies(v: Vehicle, p: Pose, grow = 0): Pt[][] {
  const half = v.width / 2 + grow, t = v.trailer, main = quad(p.x, p.y, p.h, t ? -t.hitch : v.front + v.wheelbase - v.length - grow, v.wheelbase + v.front + grow, half);
  if (!t) return [main];
  const k = hitchOf(v, p);
  return [main, quad(k.x, k.y, p.tail, t.ahead - t.length - grow, t.ahead, half)];
}
/** The ground between the wheels: front to rear, and hitch to trailer wheels. */
export function wheels(v: Vehicle, p: Pose): Pt[][] {
  const main = quad(p.x, p.y, p.h, 0, v.wheelbase, v.width / 2), t = v.trailer;
  if (!t) return [main];
  const k = hitchOf(v, p);
  return [main, quad(k.x, k.y, p.tail, -t.wheelbase, 0, v.width / 2)];
}
export const shape = (ring: readonly Pt[]): Polygon => polygon([...ring]);

/** A vehicle seen from above: the outline of each body, its tires with the front pair turned as they are steered, and lines for the cab and windows. */
export interface PlanView { outline: Pt[][]; tires: Pt[][]; lines: Pt[][]; /** The middle of it. */ at: Pt }
/** How a vehicle is drawn, not standards (m): tires, how far a cab reaches behind the front wheels, and the longest vehicle drawn as a car. */
const LOOK = { tire: [1, 0.3], small: [0.65, 0.2], cab: 1, car: 6 };
export function planView(v: Vehicle, p: Pose): PlanView {
  const c = Math.cos(p.h), s = Math.sin(p.h), half = v.width / 2, front = v.wheelbase + v.front, back = v.trailer ? -v.trailer.hitch : front - v.length, on = (u: number, w: number) => pt(p.x + u * c - w * s, p.y + u * s + w * c);
  const [long, wide] = v.length <= LOOK.car ? LOOK.small : LOOK.tire, tire = (q: Pt, h: number) => quad(q.x, q.y, h, -long! / 2, long! / 2, wide! / 2), side = half - wide! / 2, across = (u: number, w: number) => [on(u, w), on(u, -w)];
  const tires = [side, -side].flatMap((w) => [tire(on(v.wheelbase, w), p.h + p.steer), tire(on(0, w), p.h)]);
  const lines = v.length <= LOOK.car ? [across(v.wheelbase - 0.1, 0.85 * half), across(v.wheelbase - 0.75, 0.7 * half), across(back + 1.4, 0.7 * half), across(back + 0.7, 0.85 * half)] : [across(v.wheelbase - LOOK.cab, half), across(front - 0.5, 0.85 * half)];
  if (v.trailer) { const k = hitchOf(v, p), tc = Math.cos(p.tail), ts = Math.sin(p.tail), t = v.trailer; tires.push(...[side, -side].map((w) => tire(pt(k.x - t.wheelbase * tc - w * ts, k.y - t.wheelbase * ts + w * tc), p.tail))); }
  return { outline: bodies(v, p), tires, lines, at: on((front + back) / 2, 0) };
}
/** The line each wheel leaves along a drive: the front pair, and the rear pair with those of a trailer. */
export function wheelTracks(v: Vehicle, poses: readonly Pose[]): { front: Pt[][]; rear: Pt[][] } {
  const at = poses.map((p) => wheels(v, p)), line = (body: number, corner: number) => at.map((w) => w[body]![corner]!);
  return { front: [line(0, 0), line(0, 3)], rear: [line(0, 1), line(0, 2), ...(v.trailer ? [line(1, 1), line(1, 2)] : [])] };
}

/** Circles at full lock round one centre (m): the inside rear wheel, the outside front wheel (curb to curb) and the outside front corner (wall to wall). */
export function lockCircles(v: Vehicle): { inside: number; curb: number; wall: number } {
  const r = v.wheelbase / Math.tan(v.steer * RAD), half = v.width / 2;
  return { inside: Math.max(0, r - half), curb: Math.hypot(r + half, v.wheelbase), wall: Math.hypot(r + half, v.wheelbase + v.front) };
}

export interface CornerQuery {
  /** Width of the lane the vehicle leaves and of the pavement it may end in, from the curb on its right (m). */
  lane: number; receive: number;
  /** Between the two streets (degrees). */
  angle: number;
  /** Metres a second, and the gap kept to curbs and lane lines (m). */
  speed: number; gap: number;
}
/** Step along the path, of the curb radius and along the side of the vehicle (m): search settings, not standards. */
const DS = 0.1, LATER = 0.05, SIDE = 0.5;

/**
 * The least curb radius for a right turn from the curb lane, starting straight in the lane (m): the way Toronto's curb
 * radius guideline tests a corner. The turn starts as late as the far side of the street it ends in allows.
 */
export function leastCorner(v: Vehicle, q: CornerQuery): number {
  const turn = Math.PI - q.angle * RAD, half = v.width / 2;
  // Ahead is +x and the curb on the right is y = 0. The second street runs off at `turn` to the right.
  const start = Math.max(q.gap + half, q.lane - q.gap - half), dir = { x: Math.cos(turn), y: -Math.sin(turn) }, side = { x: -dir.y, y: dir.x };
  const rate = (2 * v.steer * RAD) / v.lock / q.speed, off = (s: number) => { let a = 0; for (let x = s; x < 0; x += rate * DS) a += Math.tan(-x) * DS; return a / v.wheelbase; };
  /** One turn: `first` and `then` are shares of full lock, changed at `at` of the turn. */
  const drive = (first: number, then: number, at: number, under: number): number => {
    const inner: Pt[] = [];
    let p = poseAt(pt(0, start), 0), far = -Infinity;
    const note = () => { for (const ring of bodies(v, p)) { const r = ring[2]!, f = ring[3]!, n = Math.ceil(Math.hypot(f.x - r.x, f.y - r.y) / SIDE); for (let i = 0; i <= n; i++) inner.push(pt(r.x + ((f.x - r.x) * i) / n, r.y + ((f.y - r.y) * i) / n)); for (const c of [ring[0]!, f]) far = Math.max(far, c.x * side.x + c.y * side.y); } };
    note();
    for (let n = 0; n < 2000 && p.h > -turn + 1e-4; n++) { const out = off(p.steer) >= turn + p.h; p = move(v, p, DS, out ? 0 : -v.steer * RAD * (-p.h < turn * at ? first : then), q.speed); note(); if (out && p.steer > -1e-6) break; }
    for (let n = 0; n < (v.trailer ? 300 : 40); n++) { p = move(v, p, DS, 0, q.speed); note(); }
    // Everything slides along the first street until `far` meets the far side of the second.
    const slide = (q.receive - q.gap - far) / side.x;
    return curbFor(inner.map((c) => pt(c.x + slide, c.y)), side, q.gap, turn, under);
  };
  // A wide net first, then small changes to the best turn found.
  let best = { r: 60, first: 1, then: 1, at: 0.5 };
  const attempt = (first: number, then: number, at: number) => { const r = drive(first, then, at, best.r); if (r < best.r - 1e-6) best = { r, first, then, at }; };
  for (const first of [1, 0.75, 0.5, 0.3]) for (const then of [1, 0.75, 0.5, 0.3]) for (const at of first === then ? [0.5] : [0.25, 0.5, 0.75]) attempt(first, then, at);
  for (const d of [0.1, 0.05]) for (let n = 0, was = Infinity; n < 6 && best.r < was - 1e-6; n++) { was = best.r; const b = best; for (const [i, k, m] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [-1, -1, 0]] as const) { const f = b.first + i * d, t = b.then + k * d, a = b.at + m * d; if (f > 0.1 && f <= 1 && t > 0.1 && t <= 1 && a > 0 && a < 1) attempt(f, t, a); } }
  return best.r < 60 ? best.r : Infinity;
}
/** The least radius of a curb arc, tangent to both curbs, that keeps every point `gap` clear. */
function curbFor(points: readonly Pt[], side: Pt, gap: number, turn: number, under: number): number {
  const ok = (r: number) => {
    // Middle of the arc: r inside both curbs, on the side of the block.
    const y = -r, x = (-r - y * side.y) / side.x, t1 = x, e = { x: Math.cos(turn), y: -Math.sin(turn) }, t2 = x * e.x + y * e.y;
    return points.every((c) => {
      const before = c.x <= t1, past = c.x * e.x + c.y * e.y >= t2;
      if (before) return c.y >= gap - 1e-9;
      if (past) return c.x * side.x + c.y * side.y >= gap - 1e-9;
      return Math.hypot(c.x - x, c.y - y) >= r + gap - 1e-9;
    });
  };
  // A larger arc gives more pavement at the corner, so it clears whatever a smaller one does.
  if (!ok(under)) return Infinity;
  if (ok(0)) return 0;
  let lo = 0, hi = under;
  while (hi - lo > LATER) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
  return hi;
}
