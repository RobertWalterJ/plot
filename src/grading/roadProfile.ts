/**
 * Rule-based road centreline profile: existing ground at stations, smoothed,
 * then held within the ruleset's minimum and maximum grades. If the ruleset
 * has no road grade rule the profile only follows the smoothed ground and the
 * grade checks are reported as not checked. Pinned stations never move.
 */
import { closestOnSegment, lineLength, type Pt } from '../geometry/index.ts';
import type { RuleBook } from './rulebook.ts';
import type { GradingRoad, GradingViolation, Pin, RoadProfile, RoadStation } from './types.ts';

export const ROAD_GRADE_MAX_RULE = 'road.grade.max';
export const ROAD_GRADE_MIN_RULE = 'road.grade.min';

/** Two stations this near are one (m): a junction drawn a hair from a street's end is at its end. A drawing tolerance. */
const SAME = 0.01;

/** Streets that meet a road this near each other (m) meet it at one place: the same pavement, so one level. A drawing tolerance. */
const MEET = 3;

export interface ProfileOptions {
  stationInterval: number;
  smoothHalfWindow: number;
  pins: readonly Extract<Pin, { kind: 'roadStation' }>[];
  /** Points where another road crosses or meets this one. Each gets a station so both roads share a vertex there. */
  junctions?: readonly { p: Pt; other: string }[];
  /** Levels its two ends are held at: a rear lane meets the street lines there. */
  ends?: readonly [number, number];
}

function stationsAlong(points: readonly Pt[], interval: number): { s: number; p: Pt }[] {
  const total = lineLength(points);
  const n = Math.max(1, Math.ceil(total / interval - 1e-9));
  const out: { s: number; p: Pt }[] = [];
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
  for (let k = 0; k <= n; k++) {
    const s = Math.min(total, (k * total) / n);
    let i = 1;
    while (i < cum.length - 1 && cum[i]! < s) i++;
    const seg = cum[i]! - cum[i - 1]!;
    const t = seg > 0 ? (s - cum[i - 1]!) / seg : 0;
    out.push({ s, p: { x: points[i - 1]!.x + t * (points[i]!.x - points[i - 1]!.x), y: points[i - 1]!.y + t * (points[i]!.y - points[i - 1]!.y) } });
  }
  return out;
}

/** Arc length of the closest point of a polyline to a point. */
function arcLengthOf(points: readonly Pt[], q: Pt): number {
  let best = Infinity, at = 0, acc = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const len = Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y);
    const c = closestOnSegment(q, points[i]!, points[i + 1]!);
    if (c.dist < best) { best = c.dist; at = acc + c.t * len; }
    acc += len;
  }
  return at;
}

/** Where two road centrelines cross or meet (a point on each), for sharing a station. */
export function roadJunctions(roads: readonly GradingRoad[]): Map<string, { p: Pt; other: string }[]> {
  const out = new Map<string, { p: Pt; other: string }[]>();
  const add = (id: string, p: Pt, other: string) => { (out.get(id) ?? out.set(id, []).get(id)!).push({ p, other }); };
  for (let a = 0; a < roads.length; a++) for (let b = a + 1; b < roads.length; b++) {
    const A = roads[a]!.centreline, B = roads[b]!.centreline;
    for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < B.length; j++) {
      const p = A[i]!, r = { x: A[i + 1]!.x - p.x, y: A[i + 1]!.y - p.y };
      const q = B[j]!, s2 = { x: B[j + 1]!.x - q.x, y: B[j + 1]!.y - q.y };
      const den = r.x * s2.y - r.y * s2.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((q.x - p.x) * s2.y - (q.y - p.y) * s2.x) / den;
      const u = ((q.x - p.x) * r.y - (q.y - p.y) * r.x) / den;
      // A tolerance of a few centimetres lets a street that stops at another street's edge count as meeting it.
      const tol = 1e-6;
      if (t < -tol || t > 1 + tol || u < -tol || u > 1 + tol) continue;
      const x = { x: p.x + t * r.x, y: p.y + t * r.y };
      add(roads[a]!.id, x, roads[b]!.id);
      add(roads[b]!.id, x, roads[a]!.id);
    }
  }
  return out;
}

/** Fill NaN entries by linear interpolation along the index, extending the ends flat. */
function fillGaps(a: number[]): boolean {
  const ok = a.map((v) => !Number.isNaN(v));
  if (!ok.some(Boolean)) return false;
  let first = ok.indexOf(true);
  for (let i = 0; i < first; i++) a[i] = a[first]!;
  let last = ok.lastIndexOf(true);
  for (let i = last + 1; i < a.length; i++) a[i] = a[last]!;
  for (let i = first; i < last; i++) {
    if (ok[i]) continue;
    let j = i; while (!ok[j]) j++;
    const i0 = i - 1;
    for (let k = i; k < j; k++) a[k] = a[i0]! + ((a[j]! - a[i0]!) * (k - i0)) / (j - i0);
  }
  return true;
}

/** Hold a profile to the maximum grade by moving unlocked stations (a few passes up and down the road). */
function clampGrades(p: number[], d: readonly number[], locked: readonly boolean[], maxG: number | null): void {
  if (maxG === null) return;
  const n = p.length;
  for (let pass = 0; pass < 60; pass++) {
    let changed = false;
    for (let i = 0; i + 1 < n; i++) {
      const lim = maxG * d[i + 1]!;
      const diff = p[i + 1]! - p[i]!;
      if (Math.abs(diff) <= lim + 1e-12) continue;
      const target = p[i]! + Math.sign(diff) * lim;
      if (!locked[i + 1]) { p[i + 1] = target; changed = true; }
      else if (!locked[i]) { p[i] = p[i + 1]! - Math.sign(diff) * lim; changed = true; }
    }
    for (let i = n - 2; i >= 0; i--) {
      const lim = maxG * d[i + 1]!;
      const diff = p[i]! - p[i + 1]!;
      if (Math.abs(diff) <= lim + 1e-12) continue;
      if (!locked[i]) { p[i] = p[i + 1]! + Math.sign(diff) * lim; changed = true; }
    }
    if (!changed) break;
  }
}

/** Clamp to the maximum grade, then tilt runs flatter than the minimum grade toward their lower end, then clamp again. */
function conformGrades(p: number[], s: readonly number[], locked: readonly boolean[], minG: number | null, maxG: number | null): void {
  const n = p.length;
  const d = s.map((v, i) => (i === 0 ? 0 : v - s[i - 1]!));
  clampGrades(p, d, locked, maxG);
  if (minG !== null && n >= 2) {
    let i = 0;
    while (i + 1 < n) {
      if (Math.abs((p[i + 1]! - p[i]!) / d[i + 1]!) >= minG - 1e-12) { i++; continue; }
      let j = i + 1;
      while (j + 1 < n && Math.abs((p[j + 1]! - p[j]!) / d[j + 1]!) < minG - 1e-12) j++;
      const dir = p[i]! >= p[j]! ? -1 : 1;
      for (let k = i + 1; k <= j; k++) if (!locked[k]) p[k] = p[i]! + dir * minG * (s[k]! - s[i]!);
      i = j;
    }
    clampGrades(p, d, locked, maxG);
  }
}

export interface ProfiledRoad {
  profile: RoadProfile;
  violations: GradingViolation[];
  /** Stations that never move: pinned stations and stations shared with another road. */
  locked: boolean[];
  /** Stations at a junction with another road, and which road. */
  junctions: { index: number; other: string }[];
  /** Whether a pin sits on this road (its profile is not shifted to balance earthwork). */
  pinned: boolean;
}

export function profileRoad(road: GradingRoad, ground: (x: number, y: number) => number, rb: RuleBook, opts: ProfileOptions): ProfiledRoad {
  const st = stationsAlong(road.centreline, opts.stationInterval);
  // A station at every junction, replacing any ordinary station within a quarter interval of it.
  const jIdx: { s: number; other: string; p: Pt }[] = [];
  for (const j of opts.junctions ?? []) jIdx.push({ s: arcLengthOf(road.centreline, j.p), other: j.other, p: j.p });
  jIdx.sort((a, b) => a.s - b.s);
  for (let i = 1, first = jIdx[0]; i < jIdx.length; i++) { if (jIdx[i]!.s - first!.s < MEET) jIdx[i] = { ...jIdx[i]!, s: first!.s, p: first!.p }; else first = jIdx[i]; }
  const near = opts.stationInterval / 4;
  const kept = st.filter((q, i) => i === 0 || i === st.length - 1 || !jIdx.some((j) => Math.abs(j.s - q.s) < near));
  for (const j of jIdx) {
    const at = kept.findIndex((q) => Math.abs(q.s - j.s) < SAME);
    if (at >= 0) { kept[at] = { s: kept[at]!.s, p: j.p }; continue; }
    kept.push({ s: j.s, p: j.p });
  }
  kept.sort((a, b) => a.s - b.s);
  st.length = 0; st.push(...kept);
  const ex = st.map((q) => ground(q.p.x, q.p.y));
  const hasGround = fillGaps(ex);
  const n = st.length;
  const d = st.map((q, i) => (i === 0 ? 0 : q.s - st[i - 1]!.s));
  const gmax = rb.req(ROAD_GRADE_MAX_RULE, { roadClass: road.roadClass });
  const gmin = rb.req(ROAD_GRADE_MIN_RULE, { roadClass: road.roadClass });
  const maxG = gmax ? gmax.value / 100 : null;
  const minG = gmin ? gmin.value / 100 : null;
  if (!gmax) rb.skip(ROAD_GRADE_MAX_RULE, 'No maximum road grade is loaded, so road grades are not limited or checked.');
  if (!gmin) rb.skip(ROAD_GRADE_MIN_RULE, 'No minimum road grade is loaded, so road grades are not checked for drainage.');

  // Smooth: moving average with the ends held.
  const w = opts.smoothHalfWindow;
  const p = ex.map((_, i) => {
    if (i === 0 || i === n - 1) return ex[i]!;
    const lo = Math.max(0, i - w), hi = Math.min(n - 1, i + w);
    let sum = 0; for (let k = lo; k <= hi; k++) sum += ex[k]!;
    return sum / (hi - lo + 1);
  });
  const locked = new Array<boolean>(n).fill(false);
  if (opts.ends) {
    // Held at both ends, it follows the ground in between, raised or lowered evenly from one end's change to the other's: no step beside a street that was cut or filled.
    const [a, b] = [opts.ends[0] - p[0]!, opts.ends[1] - p[n - 1]!], long = st[n - 1]!.s || 1;
    for (let i = 0; i < n; i++) p[i] = p[i]! + a + ((b - a) * st[i]!.s) / long;
    p[0] = opts.ends[0]; p[n - 1] = opts.ends[1]; locked[0] = locked[n - 1] = true;
  }
  let pinned = false;
  for (const pin of opts.pins.filter((q) => q.roadId === road.id)) {
    let best = 0, bd = Infinity;
    st.forEach((q, i) => { const dd = Math.hypot(q.p.x - pin.x, q.p.y - pin.y); if (dd < bd) { bd = dd; best = i; } });
    p[best] = pin.z; locked[best] = true; pinned = true;
  }
  conformGrades(p, st.map((q) => q.s), locked, minG, maxG);

  const junctions = jIdx.map((j) => ({ index: st.findIndex((q) => Math.abs(q.s - j.s) < SAME), other: j.other })).filter((j) => j.index >= 0);
  const stations: RoadStation[] = st.map((q, i) => ({ s: q.s, x: q.p.x, y: q.p.y, existing: ex[i]!, z: p[i]! }));
  const profile: RoadProfile = { roadId: road.id, stations, grades: [], limits: { min: minG, max: maxG }, lowPoints: [], shift: 0 };
  refreshProfile(profile);
  const violations = hasGround ? roadViolations(profile, rb, road) : [];
  return { profile, violations, locked, junctions, pinned };
}

/** Recompute the grades and low points of a profile after its levels changed. */
export function refreshProfile(profile: RoadProfile): void {
  const S = profile.stations;
  profile.grades = S.slice(1).map((q, i) => (q.z - S[i]!.z) / (q.s - S[i]!.s));
  const low: Pt[] = [];
  S.forEach((q, i) => {
    const prev = S[i - 1], next = S[i + 1];
    if ((prev === undefined || prev.z > q.z + 1e-9) && (next === undefined || next.z > q.z + 1e-9)) low.push({ x: q.x, y: q.y });
  });
  profile.lowPoints = low;
}

/** The steepest and flattest grades tested against the ruleset's limits. */
export function roadViolations(profile: RoadProfile, rb: RuleBook, road: GradingRoad): GradingViolation[] {
  const out: GradingViolation[] = [];
  const { grades, stations } = profile;
  let worstMax = 0, worstMin = Infinity, wi = -1, mi = -1;
  grades.forEach((g, i) => {
    if (Math.abs(g) > worstMax) { worstMax = Math.abs(g); wi = i; }
    if (Math.abs(g) < worstMin) { worstMin = Math.abs(g); mi = i; }
  });
  if (wi >= 0) { const v = rb.test(ROAD_GRADE_MAX_RULE, worstMax * 100, `road:${road.id}@${stations[wi]!.s.toFixed(0)}`, 'violation', { roadClass: road.roadClass }); if (v) out.push(v); }
  if (mi >= 0) { const v = rb.test(ROAD_GRADE_MIN_RULE, worstMin * 100, `road:${road.id}@${stations[mi]!.s.toFixed(0)}`, 'violation', { roadClass: road.roadClass }); if (v) out.push(v); }
  return out;
}

/**
 * Give the roads that meet at a junction one level there (the mean of the
 * levels they have), easing the correction out over `blend` metres along each
 * road, then hold the grade limits again with the junction stations fixed.
 * Pinned stations never move. Pure: returns new station levels per road.
 */
export function reconcileJunctions(
  roads: readonly ProfiledRoad[], levels: ReadonlyMap<string, number[]>, blend: number,
): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const r of roads) out.set(r.profile.roadId, [...levels.get(r.profile.roadId)!]);
  const byId = new Map(roads.map((r) => [r.profile.roadId, r]));
  // The roads that meet at one place, however many, share one level: the mean of theirs, or of the pinned ones where any is.
  const key = (id: string, i: number) => `${id}@${i}`, up = new Map<string, string>(), top = (k: string): string => { let t = k; while (up.has(t)) t = up.get(t)!; return t; };
  const at = new Map<string, { z: number; pinned: boolean }>();
  for (const r of roads) for (const j of r.junctions) {
    const o = byId.get(j.other), S = r.profile.stations[j.index]!;
    const oj = o?.junctions.find((q) => { const T = o.profile.stations[q.index]!; return q.other === r.profile.roadId && Math.hypot(T.x - S.x, T.y - S.y) < 2 * MEET; });
    if (!o || !oj) continue;
    const a = key(r.profile.roadId, j.index), b = key(o.profile.roadId, oj.index);
    at.set(a, { z: levels.get(r.profile.roadId)![j.index]!, pinned: r.locked[j.index]! });
    at.set(b, { z: levels.get(o.profile.roadId)![oj.index]!, pinned: o.locked[oj.index]! });
    if (top(a) !== top(b)) up.set(top(a), top(b));
  }
  const groups = new Map<string, { z: number; pinned: boolean }[]>();
  for (const [k, v] of at) (groups.get(top(k)) ?? groups.set(top(k), []).get(top(k))!).push(v);
  const shared = (k: string): number => { const g = groups.get(top(k))!, own = g.some((v) => v.pinned) ? g.filter((v) => v.pinned) : g; return own.reduce((sum, v) => sum + v.z, 0) / own.length; };
  const delta = new Map<string, { index: number; dz: number }[]>();
  for (const r of roads) {
    const id = r.profile.roadId, own = [...new Set(r.junctions.map((j) => j.index))].filter((i) => at.has(key(id, i)));
    if (own.length) delta.set(id, own.map((index) => ({ index, dz: shared(key(id, index)) - levels.get(id)![index]! })));
  }
  for (const r of roads) {
    const z = out.get(r.profile.roadId)!;
    const S = r.profile.stations;
    const dl = delta.get(r.profile.roadId) ?? [];
    if (!dl.length) continue;
    for (let i = 0; i < z.length; i++) {
      const own = dl.find((q) => q.index === i);
      if (own) { z[i]! += own.dz; continue; }
      if (r.locked[i]) continue;
      let add = 0;
      for (const q of dl) add += q.dz * Math.max(0, 1 - Math.abs(S[i]!.s - S[q.index]!.s) / blend);
      z[i]! += add;
    }
    const lock = r.locked.map((l, i) => l || r.junctions.some((j) => j.index === i));
    // The junction stations now hold the shared level; the grade limits are held around them.
    conformGrades(z, S.map((q) => q.s), lock, r.profile.limits.min, r.profile.limits.max);
  }
  return out;
}

/** Where a point sits along the nearest road: elevation of its centreline there. */
export function nearestRoadElevation(profiles: readonly RoadProfile[], roads: readonly GradingRoad[], x: number, y: number): { z: number; dist: number; roadId: string } | null {
  let best: { z: number; dist: number; roadId: string } | null = null;
  for (const road of roads) {
    const prof = profiles.find((q) => q.roadId === road.id);
    if (!prof) continue;
    const pts = road.centreline;
    for (let i = 0; i + 1 < pts.length; i++) {
      const c = closestOnSegment({ x, y }, pts[i]!, pts[i + 1]!);
      if (best && c.dist >= best.dist) continue;
      // Elevation at the nearest point from the two surrounding stations.
      let along = c.t * Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y);
      for (let k = 0; k < i; k++) along += Math.hypot(pts[k + 1]!.x - pts[k]!.x, pts[k + 1]!.y - pts[k]!.y);
      const S = prof.stations;
      let j = 1;
      while (j < S.length - 1 && S[j]!.s < along) j++;
      const a = S[j - 1]!, b = S[j]!;
      const t = b.s > a.s ? Math.min(1, Math.max(0, (along - a.s) / (b.s - a.s))) : 0;
      best = { z: a.z + t * (b.z - a.z), dist: c.dist, roadId: road.id };
    }
  }
  return best;
}
