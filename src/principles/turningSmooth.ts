/**
 * Steady driving: takes a way found by the search, which moves in short steps with a few steering positions, and drives it
 * again with as little steering as it can (SPEC section 6, vehicle turning check).
 *
 * The way is improved as a whole by an iterative linear-quadratic method: the steering and the length of every step are
 * changed together to lower the steering, the bending and the length, while the vehicle keeps clear and still ends where it
 * should. The vehicle moves exactly as in vehiclePath.ts, and the caller tests the result again before using it.
 * Pure functions.
 */
import { move, type Pose, type Vehicle } from './vehiclePath.ts';

/** Room at a point of the vehicle, written to `out`: value (m) and its slope in x and y. */
export type Room = (x: number, y: number, out: Float64Array) => void;
/** Points to keep clear, ahead and to the left of the rear wheels (or of the hitch, for a trailer), against one map of room. */
export interface Guard { pts: Float64Array; room: Room; trailer: boolean; /** Only while reversing. */ back: boolean; /** Least room (m). */ gap: number }
export interface SmoothWay { poses: readonly Pose[]; /** For each step, 1 forward or -1 in reverse. */ dirs: readonly number[] }

/** Weights and settings of the method, not standards. `ease` is room it prefers beyond the least (m). */
const S = { steer: 0.6, turn: 14, length: 0.5, end: 40, ease: 0.35, soft: 0.6, firm: 30, press: 10, margin: 0.08, step: 0.5, least: 0.08, most: 0.65, rounds: 40 };
const N = 5, M = 2, D = N + M;

/** Every second place of a way, keeping each change of direction. */
function coarser(way: SmoothWay): SmoothWay {
  const poses = [way.poses[0]!], dirs: number[] = [];
  for (let i = 0; i < way.dirs.length; ) { const two = way.dirs[i + 1] === way.dirs[i] ? 2 : 1; dirs.push(way.dirs[i]!); i += two; poses.push(way.poses[i]!); }
  return { poses, dirs };
}

/** The drive with less steering, two places for each step it was improved by, or null. */
export function smoothDrive(v: Vehicle, whole: SmoothWay, end: Pose, guards: readonly Guard[], speed: number, opts: { /** Longest reverse (m). */ reverse: number; /** The wheels stay straight in reverse. */ straight: boolean; /** Finish with the wheels straight. */ square: boolean }): { poses: Pose[]; dirs: number[] } | null {
  const way = coarser(whole), n = way.dirs.length; if (n < 4) return null;
  const lock = (v.steer * Math.PI) / 180, swing = (2 * lock) / v.lock / speed, t = v.trailer; let firm = S.firm;
  const by = (ds: number, dh: number, a: number) => (ds * Math.sin(a) - dh * t!.hitch * Math.cos(a)) / t!.wheelbase, tailBy = (ds: number, dh: number, a: number) => by(ds, dh, a - by(ds, dh, a) / 2);
  // One step, as move() makes it while the steering stays within its rate.
  const next = (s: ArrayLike<number>, a: number, l: number, sign: number, out: Float64Array) => {
    const ds = sign * l, dh = (ds * Math.tan(s[3]! + a / 2)) / v.wheelbase, h = s[2]! + dh / 2;
    out[0] = s[0]! + Math.cos(h) * ds; out[1] = s[1]! + Math.sin(h) * ds; out[2] = s[2]! + dh; out[3] = s[3]! + a;
    out[4] = t ? s[4]! + tailBy(ds, dh, h - s[4]!) : s[2]! + dh;
  };
  const turnOf = (a: number, b: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const X = Array.from({ length: n + 1 }, () => new Float64Array(N)), U = Array.from({ length: n }, () => new Float64Array(M));
  const p0 = way.poses[0]!; X[0]!.set([p0.x, p0.y, p0.h, p0.steer, p0.tail]);
  for (let k = 0; k < n; k++) { const a = way.poses[k]!, b = way.poses[k + 1]!; U[k]!.set([b.steer - a.steer, Math.hypot(b.x - a.x, b.y - a.y)]); next(X[k]!, U[k]![0]!, U[k]![1]!, way.dirs[k]!, X[k + 1]!); }
  const goal = [end.x, end.y, turnOf(X[n]![2]!, end.h), 0, 0];

  // The longest each step may be: a reverse as a whole keeps to its limit.
  const most = way.dirs.map(() => S.most);
  for (let i = 0; i < n; ) { let j = i; while (j < n && way.dirs[j] === way.dirs[i]) j++; if (way.dirs[i]! < 0) most.fill(Math.min(S.most, (opts.reverse - 0.05) / (j - i)), i, j); i = j; }

  // Every cost is a square: `each` hands over the value and its slopes by state and control.
  type Take = (r: number, g: Float64Array) => void;
  const g = new Float64Array(D), at3 = new Float64Array(3), reach = guards.map((q) => { let r = 0; for (let i = 0; i < q.pts.length; i += 2) r = Math.max(r, Math.hypot(q.pts[i]!, q.pts[i + 1]!)); return r; });
  const stage = (s: ArrayLike<number>, u: ArrayLike<number> | null, k: number, take: Take) => {
    const sign = way.dirs[k]!, top = most[k]!;
    const put = (r: number, at: number, slope: number) => { g.fill(0); g[at] = slope; take(r, g); };
    if (u) {
      const a = u[0]!, l = u[1]!;
      put((S.turn * a) / Math.sqrt(S.step), N, S.turn / Math.sqrt(S.step));
      put(S.length * l, N + 1, S.length);
      put(S.steer * s[3]!, 3, S.steer);
      const over = Math.abs(a) - 0.97 * swing * l; if (over > 0) { g.fill(0); g[N] = Math.sign(a) * 400; g[N + 1] = -0.97 * swing * 400; take(over * 400, g); }
      if (l < S.least) put((S.least - l) * 100, N + 1, -100); if (l > top) put((l - top) * 100, N + 1, 100);
    }
    const past = Math.abs(s[3]!) - 0.995 * lock; if (past > 0) put(past * 300, 3, Math.sign(s[3]!) * 300);
    if (sign < 0 && opts.straight) put(s[3]! * 300, 3, 300);
    for (const [qi, q] of guards.entries()) {
      if (q.back && sign > 0) continue;
      const tail = q.trailer, h = tail ? s[4]! : s[2]!, c = Math.cos(h), w = Math.sin(h), ch = Math.cos(s[2]!), sh = Math.sin(s[2]!), hitch = tail ? t!.hitch : 0, ox = s[0]! - ch * hitch, oy = s[1]! - sh * hitch;
      q.room(ox, oy, at3); if (at3[0]! > reach[qi]! + q.gap + S.ease + 0.5) continue;
      for (let i = 0; i < q.pts.length; i += 2) {
        const a = q.pts[i]!, b = q.pts[i + 1]!, dx = a * c - b * w, dy = a * w + b * c; q.room(ox + dx, oy + dy, at3);
        const d = at3[0]!, gx = at3[1]!, gy = at3[2]!; if (d >= q.gap + S.ease) continue;
        for (let z = 0; z < 2; z++) {
          const want = z ? q.gap + S.margin : q.gap + S.ease, k = z ? firm : S.soft; if (d >= want) break;
          g.fill(0); g[0] = -k * gx; g[1] = -k * gy; g[tail ? 4 : 2] = -k * (-gx * dy + gy * dx);
          if (tail) g[2]! += -k * (gx * sh - gy * ch) * hitch;
          take(k * (want - d), g);
        }
      }
    }
  };
  const finish = (s: ArrayLike<number>, take: Take) => { for (let i = 0; i < (opts.square ? 4 : 3); i++) { const k = i === 3 ? S.end / 4 : i === 2 ? S.end * 3 : S.end; g.fill(0); g[i] = k; take((s[i]! - goal[i]!) * k, g); } };
  const total = (x: Float64Array[], u: Float64Array[]): number => { let c = 0; const add: Take = (r) => { c += r * r; }; for (let k = 0; k < n; k++) stage(x[k]!, u[k]!, k, add); stage(x[n]!, null, n - 1, add); finish(x[n]!, add); return c; };

  const K = Array.from({ length: n }, () => new Float64Array(M * N)), ff = Array.from({ length: n }, () => new Float64Array(M));
  let cost = total(X, U), mu = 1e-3, x2 = X.map((x) => x.slice()), u2 = U.map((u) => u.slice()), x1 = X, u1 = U;
  const J = new Float64Array(N * D), base = new Float64Array(N), off = new Float64Array(N), z = new Float64Array(D);
  // First with some give at the edges, then from there with hardly any.
  for (let part = 0; part < 2; part++) { if (part) { firm *= S.press; cost = total(x1, u1); mu = 1e-3; } for (let round = 0; round < S.rounds; round++) {
    // Backward: the best change of each step, given the best of those after it.
    let H = new Float64Array(D * D), q = new Float64Array(D);
    const take: Take = (r, d) => { for (let i = 0; i < D; i++) { const e = d[i]!; if (!e) continue; q[i]! += r * e; for (let j = 0; j < D; j++) H[i * D + j]! += e * d[j]!; } };
    stage(x1[n]!, null, n - 1, take); finish(x1[n]!, take);
    const P = new Float64Array(N * N), p = new Float64Array(N);
    for (let i = 0; i < N; i++) { p[i] = q[i]!; for (let j = 0; j < N; j++) P[i * N + j] = H[i * D + j]!; }
    for (let k = n - 1; k >= 0; k--) {
      const s = x1[k]!, u = u1[k]!, sign = way.dirs[k]!, e = 1e-6;
      for (let i = 0; i < N; i++) z[i] = s[i]!; z[N] = u[0]!; z[N + 1] = u[1]!;
      next(z, z[N]!, z[N + 1]!, sign, base);
      for (let j = 0; j < D; j++) { const was = z[j]!; z[j] = was + e; next(z, z[N]!, z[N + 1]!, sign, off); z[j] = was; for (let i = 0; i < N; i++) J[i * D + j] = (off[i]! - base[i]!) / e; }
      H = new Float64Array(D * D); q = new Float64Array(D);
      stage(s, u, k, take);
      const PJ = new Float64Array(N * D);
      for (let i = 0; i < N; i++) for (let j = 0; j < D; j++) { let a = 0; for (let m = 0; m < N; m++) a += P[i * N + m]! * J[m * D + j]!; PJ[i * D + j] = a; }
      for (let i = 0; i < D; i++) { for (let m = 0; m < N; m++) q[i]! += J[m * D + i]! * p[m]!; for (let j = 0; j < D; j++) { let a = 0; for (let m = 0; m < N; m++) a += J[m * D + i]! * PJ[m * D + j]!; H[i * D + j]! += a; } }
      const at = (i: number, j: number) => H[i * D + j]!, a = at(N, N) * (1 + mu) + mu, b = at(N, N + 1), d = at(N + 1, N + 1) * (1 + mu) + mu, det = a * d - b * b;
      const solve = (r0: number, r1: number): [number, number] => [-(d * r0 - b * r1) / det, -(a * r1 - b * r0) / det];
      [ff[k]![0], ff[k]![1]] = solve(q[N]!, q[N + 1]!);
      for (let j = 0; j < N; j++) [K[k]![j], K[k]![N + j]] = solve(at(N, j), at(N + 1, j));
      for (let i = 0; i < N; i++) {
        p[i] = q[i]! + at(i, N) * ff[k]![0]! + at(i, N + 1) * ff[k]![1]!;
        for (let j = 0; j < N; j++) P[i * N + j] = at(i, j) + at(i, N) * K[k]![j]! + at(i, N + 1) * K[k]![N + j]!;
      }
      for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) P[i * N + j] = P[j * N + i] = (P[i * N + j]! + P[j * N + i]!) / 2;
    }
    // Forward: as much of the change as lowers the cost.
    let better = false, gain = 0;
    for (const share of [1, 0.5, 0.25, 0.1, 0.03]) {
      x2[0]!.set(x1[0]!);
      for (let k = 0; k < n; k++) { for (let c = 0; c < M; c++) { let a = u1[k]![c]! + share * ff[k]![c]!; for (let j = 0; j < N; j++) a += K[k]![c * N + j]! * (x2[k]![j]! - x1[k]![j]!); u2[k]![c] = a; } next(x2[k]!, u2[k]![0]!, u2[k]![1]!, way.dirs[k]!, x2[k + 1]!); }
      const c = total(x2, u2);
      if (c < cost) { gain = (cost - c) / cost; cost = c; [x1, x2] = [x2, x1]; [u1, u2] = [u2, u1]; better = true; break; }
    }
    mu = better ? Math.max(1e-7, mu / 4) : mu * 10;
    if (better ? gain < 1e-3 : mu > 1e5) break;
  } }
  // Driven once more by the vehicle model itself, which holds the wheels to their rate.
  const poses: Pose[] = [p0], dirs: number[] = [];
  for (let k = 0; k < n; k++) {
    const l = u1[k]![1]!, sign = way.dirs[k]!, from = x1[k]![3]!, to = x1[k + 1]![3]!; if (!(l > 0)) return null;
    for (const s of [(from + to) / 2, to]) { poses.push(move(v, poses.at(-1)!, (sign * l) / 2, s, speed)); dirs.push(sign); }
  }
  return { poses, dirs };
}

/** How steadily a drive is steered: its length (m), all the turning of the wheels added up (degrees), and how often they pass from one side to the other. */
export function steadiness(poses: readonly Pose[]): { length: number; steering: number; sways: number } {
  let length = 0, steering = 0, sways = 0, side = 0;
  for (const [i, p] of poses.entries()) {
    const q = poses[i - 1]; if (q) { length += Math.hypot(p.x - q.x, p.y - q.y); steering += Math.abs(p.steer - q.steer) * (180 / Math.PI); }
    const s = Math.abs(p.steer) > 0.03 ? Math.sign(p.steer) : 0; if (s && side && s !== side) sways++; if (s) side = s;
  }
  return { length, steering, sways };
}
