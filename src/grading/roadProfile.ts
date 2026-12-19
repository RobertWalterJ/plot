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

export interface ProfileOptions {
  stationInterval: number;
  smoothHalfWindow: number;
  pins: readonly Extract<Pin, { kind: 'roadStation' }>[];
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

export function profileRoad(road: GradingRoad, ground: (x: number, y: number) => number, rb: RuleBook, opts: ProfileOptions): { profile: RoadProfile; violations: GradingViolation[] } {
  const st = stationsAlong(road.centreline, opts.stationInterval);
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
  for (const pin of opts.pins.filter((q) => q.roadId === road.id)) {
    let best = 0, bd = Infinity;
    st.forEach((q, i) => { const dd = Math.hypot(q.p.x - pin.x, q.p.y - pin.y); if (dd < bd) { bd = dd; best = i; } });
    p[best] = pin.z; locked[best] = true;
  }

  const clamp = () => {
    if (maxG === null) return;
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
  };
  clamp();

  // Drainage: where a run of stations is flatter than the minimum grade, tilt it toward its lower end.
  if (minG !== null && n >= 2) {
    let i = 0;
    while (i + 1 < n) {
      if (Math.abs((p[i + 1]! - p[i]!) / d[i + 1]!) >= minG - 1e-12) { i++; continue; }
      let j = i + 1;
      while (j + 1 < n && Math.abs((p[j + 1]! - p[j]!) / d[j + 1]!) < minG - 1e-12) j++;
      const dir = p[i]! >= p[j]! ? -1 : 1;
      for (let k = i + 1; k <= j; k++) if (!locked[k]) p[k] = p[i]! + dir * minG * (st[k]!.s - st[i]!.s);
      i = j;
    }
    clamp();
  }

  const stations: RoadStation[] = st.map((q, i) => ({ s: q.s, x: q.p.x, y: q.p.y, existing: ex[i]!, z: p[i]! }));
  const grades = stations.slice(1).map((q, i) => (q.z - stations[i]!.z) / d[i + 1]!);
  const lowPoints: Pt[] = [];
  stations.forEach((q, i) => {
    const prev = stations[i - 1], next = stations[i + 1];
    if ((prev === undefined || prev.z > q.z + 1e-9) && (next === undefined || next.z > q.z + 1e-9)) lowPoints.push({ x: q.x, y: q.y });
  });
  const violations: GradingViolation[] = [];
  if (hasGround) {
    let worstMax = 0, worstMin = Infinity, wi = -1, mi = -1;
    grades.forEach((g, i) => {
      if (Math.abs(g) > worstMax) { worstMax = Math.abs(g); wi = i; }
      if (Math.abs(g) < worstMin) { worstMin = Math.abs(g); mi = i; }
    });
    if (wi >= 0) { const v = rb.test(ROAD_GRADE_MAX_RULE, worstMax * 100, `road:${road.id}@${stations[wi]!.s.toFixed(0)}`, 'violation', { roadClass: road.roadClass }); if (v) violations.push(v); }
    if (mi >= 0) { const v = rb.test(ROAD_GRADE_MIN_RULE, worstMin * 100, `road:${road.id}@${stations[mi]!.s.toFixed(0)}`, 'violation', { roadClass: road.roadClass }); if (v) violations.push(v); }
  }
  return { profile: { roadId: road.id, stations, grades, limits: { min: minG, max: maxG }, lowPoints }, violations };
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
