/**
 * Curvilinear street patterns (SPEC section 8): a collector that follows the
 * site's long axis, crescents that leave a street and return to it, and
 * cul-de-sac courts. Each function proposes centrelines the user then edits
 * like any sketched street; corners are rounded by the road generator.
 *
 * Pure functions. Every dimension is an input: widths come from the ruleset
 * for the road class, lot depth and spacing are design choices, and the
 * radius is a design floor for the proposal, not a standard.
 */
import { bounds, pointInRing, pt, rotatePt, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { distanceToRing } from '../generators/roads/ends.ts';

export interface ClassSpec {
  roadClass: string;
  /** Right-of-way width from the ruleset (m). */
  width: number;
  /** The tightest centreline curve the proposal may use (m): a design input. */
  minRadius: number;
}

export interface Proposal { centrelines: Centreline[]; notes: string[] }

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);
const lerp = (a: Pt, b: Pt, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);

/** Point and unit direction at a distance along a polyline. */
export function alongLine(points: readonly Pt[], s: number): { at: Pt; dir: Pt } {
  let rest = Math.max(0, s);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!, l = len(sub(b, a));
    if (rest <= l || i === points.length - 2) {
      const f = l > 0 ? Math.min(1, rest / l) : 0;
      return { at: lerp(a, b, f), dir: l > 0 ? pt((b.x - a.x) / l, (b.y - a.y) / l) : pt(1, 0) };
    }
    rest -= l;
  }
  return { at: points[0]!, dir: pt(1, 0) };
}

/** Direction, in radians, of the site's long axis: the long side of its smallest enclosing rectangle. */
export function longAxis(ring: readonly Pt[]): number {
  let best = { area: Infinity, angle: 0 };
  for (let deg = 0; deg < 180; deg++) {
    const a = (deg * Math.PI) / 180;
    const bb = bounds(ring.map((p) => rotatePt(p, -a)));
    const w = bb.maxX - bb.minX, h = bb.maxY - bb.minY, area = w * h;
    if (area < best.area - 1e-9) best = { area, angle: w >= h ? a : a + Math.PI / 2 };
  }
  return best.angle;
}

const inside = (ring: readonly Pt[], p: Pt, margin: number) => pointInRing(p, [...ring]) && distanceToRing(p, ring) >= margin;

/** Where segment a-b first meets the ring, as a point, or null. */
function firstHit(a: Pt, b: Pt, ring: readonly Pt[]): Pt | null {
  let best: { t: number; p: Pt } | null = null;
  const d = sub(b, a);
  for (let i = 0; i < ring.length; i++) {
    const c = ring[i]!, e = sub(ring[(i + 1) % ring.length]!, c);
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((c.x - a.x) * e.y - (c.y - a.y) * e.x) / den;
    const u = ((c.x - a.x) * d.y - (c.y - a.y) * d.x) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (!best || t < best.t)) best = { t, p: lerp(a, b, t) };
  }
  return best?.p ?? null;
}

/**
 * A collector that follows the site's long axis, swaying a little either side
 * of it so it reads as a curving street. Both ends run to the site edge.
 * `sway` is the sideways swing as a fraction of the distance between bends.
 */
export function proposeCollector(input: { site: Polygon; collector: ClassSpec; bendSpacing: number; sway: number; id?: string }): Proposal {
  const ring = input.site.outer;
  const a = longAxis(ring);
  const local = ring.map((p) => rotatePt(p, -a));
  const bb = bounds(local);
  const cy = (bb.minY + bb.maxY) / 2;
  const waypoints: Pt[] = [];
  const n = Math.max(2, Math.round((bb.maxX - bb.minX) / input.bendSpacing));
  for (let i = 0; i <= n; i++) {
    const x = bb.minX - 5 + ((bb.maxX - bb.minX + 10) * i) / n;
    const y = cy + (i % 2 ? 1 : -1) * (i === 0 || i === n ? 0 : 1) * input.sway * input.bendSpacing;
    waypoints.push(rotatePt(pt(x, y), a));
  }
  const ins = waypoints.map((p) => pointInRing(p, [...ring]));
  const first = ins.indexOf(true), last = ins.lastIndexOf(true);
  const notes: string[] = [];
  if (first < 0) return { centrelines: [], notes: ['The collector did not fit inside the site.'] };
  const path = waypoints.slice(first, last + 1);
  const head = first > 0 ? firstHit(waypoints[first - 1]!, waypoints[first]!, ring) : null;
  const tail = last < waypoints.length - 1 ? firstHit(waypoints[last + 1]!, waypoints[last]!, ring) : null;
  if (head) path.unshift(head);
  if (tail) path.push(tail);
  if (path.length < 2) return { centrelines: [], notes: ['The collector did not fit inside the site.'] };
  return { centrelines: [{ id: input.id ?? 'C1', points: path, roadClass: input.collector.roadClass, corner: input.collector.minRadius }], notes };
}

/**
 * A crescent: a street that leaves `parent` at one station and returns to it
 * at another, bulging to one side. The block inside the loop is two lot
 * depths deep, so lots face both the parent and the loop. The loop is
 * rounded as a half circle where its width allows, otherwise at the minimum
 * radius. Returns null when neither side fits inside the site.
 */
export function proposeCrescent(input: {
  site: Polygon; parent: readonly Pt[]; parentWidth: number; at: number; lotDepth: number; local: ClassSpec;
  side?: 1 | -1; id?: string;
}): Centreline | null {
  const w = 2 * input.lotDepth + input.local.width;
  const h = input.parentWidth / 2 + 2 * input.lotDepth + input.local.width / 2;
  const A = alongLine(input.parent, input.at - w / 2), B = alongLine(input.parent, input.at + w / 2);
  const sides: (1 | -1)[] = input.side ? [input.side] : [1, -1];
  for (const side of sides) {
    const nA = pt(-A.dir.y * side, A.dir.x * side), nB = pt(-B.dir.y * side, B.dir.x * side);
    const points = [A.at, pt(A.at.x + nA.x * h, A.at.y + nA.y * h), pt(B.at.x + nB.x * h, B.at.y + nB.y * h), B.at];
    const radius = Math.max(input.local.minRadius, w / 2);
    const sampled = filletPolyline(points, radius);
    // The loop's outer lots need room behind them, so keep the road a lot depth from the site edge.
    if (sampled.slice(1, -1).every((p) => inside(input.site.outer, p, input.lotDepth))) {
      return { id: input.id ?? 'X1', points, roadClass: input.local.roadClass, corner: radius };
    }
  }
  return null;
}

/**
 * A cul-de-sac court: a short street off `parent` at a station, ending in a
 * turning circle. `bulbRadius` (the street line radius, from the ruleset, or
 * 0 when none is loaded) keeps the circle and its lots inside the site.
 */
export function proposeCourt(input: {
  site: Polygon; parent: readonly Pt[]; at: number; side: 1 | -1; length: number; lotDepth: number; local: ClassSpec; bulbRadius: number; id?: string;
}): Centreline | null {
  const p = alongLine(input.parent, input.at);
  const n = pt(-p.dir.y * input.side, p.dir.x * input.side);
  const end = pt(p.at.x + n.x * input.length, p.at.y + n.y * input.length);
  const centre = pt(end.x - n.x * input.bulbRadius, end.y - n.y * input.bulbRadius);
  if (!inside(input.site.outer, end, input.lotDepth) || !inside(input.site.outer, centre, input.bulbRadius + input.lotDepth)) return null;
  return { id: input.id ?? 'K1', points: [p.at, end], roadClass: input.local.roadClass, culDeSac: true };
}

const polylineGap = (a: readonly Pt[], b: readonly Pt[]) => {
  let best = Infinity;
  for (const p of a) for (const q of b) best = Math.min(best, len(sub(p, q)));
  return best;
};

/** Crescents along an existing street, alternating sides where they fit and clear of `avoid` (other street polylines). */
export function proposeCrescents(input: {
  site: Polygon; parent: readonly Pt[]; parentWidth: number; spacing: number; lotDepth: number; local: ClassSpec; avoid?: readonly (readonly Pt[])[];
}): Proposal {
  const shape = filletPolyline([...input.parent], 0);
  const total = shape.slice(1).reduce((s, p, i) => s + len(sub(p, shape[i]!)), 0);
  const gap = input.local.width + 2 * input.lotDepth;
  const placed: Pt[][] = [...(input.avoid ?? [])].map((l) => [...l]);
  const out: Centreline[] = [];
  const width = 2 * input.lotDepth + input.local.width;
  let k = 0;
  for (let s = Math.max(input.spacing / 2, width); s + width / 2 < total; s += input.spacing, k++) {
    const order: (1 | -1)[] = k % 2 === 0 ? [1, -1] : [-1, 1];
    for (const side of order) {
      const x = proposeCrescent({ site: input.site, parent: shape, parentWidth: input.parentWidth, at: s, lotDepth: input.lotDepth, local: input.local, side, id: `X${out.length + 1}` });
      if (!x) continue;
      const line = filletPolyline(x.points, x.corner ?? 0);
      const free = line.filter((p) => polylineGap([p], shape) > input.parentWidth);
      if (placed.some((q) => free.some((p) => polylineGap([p], q) < gap))) continue;
      placed.push(free);
      out.push(x);
      break;
    }
  }
  return { centrelines: out, notes: out.length ? [] : ['No crescent fits along this street at this lot depth.'] };
}

export interface CurvilinearInput {
  site: Polygon;
  collector: ClassSpec;
  local: ClassSpec;
  /** Design choice: depth of a lot (m). Blocks are two lot depths deep. */
  lotDepth: number;
  /** Distance along the collector between side streets (m). */
  spacing: number;
  courtLength: number;
  bulbRadius: number;
  sway: number;
}

/** Step used when running a court on toward the site edge (m): a search increment, not a standard. */
const COURT_STEP = 1;

/** A collector with crescents and courts off it, alternating along its length; courts run on until their lots back onto the site edge. */
export function proposeCurvilinear(input: CurvilinearInput): Proposal {
  const col = proposeCollector({ site: input.site, collector: input.collector, bendSpacing: Math.max(input.spacing * 1.5, 2 * input.collector.minRadius), sway: input.sway });
  const notes = [...col.notes];
  const out: Centreline[] = [...col.centrelines];
  const spine = col.centrelines[0];
  if (!spine) return { centrelines: out, notes };
  const spineLine = filletPolyline(spine.points, spine.corner ?? 0);
  const total = spineLine.slice(1).reduce((s, p, i) => s + len(sub(p, spineLine[i]!)), 0);
  const gap = input.local.width + 2 * input.lotDepth;
  const placed: Pt[][] = [];
  let k = 0, c = 0;
  for (let s = input.spacing / 2; s < total - input.spacing / 4; s += input.spacing, k++) {
    const candidates: Centreline[] = [];
    if (k % 2 === 0) {
      const x = proposeCrescent({ site: input.site, parent: spineLine, parentWidth: input.collector.width, at: s, lotDepth: input.lotDepth, local: input.local, id: `X${k + 1}` });
      if (x) candidates.push(x);
    }
    const sides: (1 | -1)[] = [1, -1];
    for (const side of sides) {
      // A court shares a station with a crescent only on the side the crescent did not take.
      if (candidates[0] && candidates[0].points[1] && sideOf(spineLine, s, candidates[0].points[1]) === side) continue;
      const base = { site: input.site, parent: spineLine, at: s, side, lotDepth: input.lotDepth, local: input.local, bulbRadius: input.bulbRadius, id: `K${++c}` };
      let court = proposeCourt({ ...base, length: input.courtLength });
      // Run the court on toward the site edge until its lots back onto it, so no strip of back land is left
      // between the bulb lots and the boundary (up to twice the preset length).
      for (let l = input.courtLength + COURT_STEP; court && l <= 2 * input.courtLength; l += COURT_STEP) {
        const longer = proposeCourt({ ...base, length: l });
        if (!longer) break;
        court = longer;
      }
      if (court) candidates.push(court);
    }
    for (const cand of candidates) {
      const shape = cand.corner ? filletPolyline(cand.points, cand.corner) : cand.points;
      // Keep clear of what is already placed, apart from the attachment to the collector.
      const free = shape.filter((p) => polylineGap([p], spineLine) > input.collector.width);
      if (placed.some((q) => free.some((p) => polylineGap([p], q) < gap))) continue;
      placed.push(free);
      out.push(cand);
    }
  }
  if (out.length === 1) notes.push('Only the collector fit: the site is too narrow for crescents or courts at this lot depth.');
  return { centrelines: out, notes };
}

function sideOf(parent: readonly Pt[], s: number, p: Pt): 1 | -1 {
  const a = alongLine(parent, s);
  return a.dir.x * (p.y - a.at.y) - a.dir.y * (p.x - a.at.x) >= 0 ? 1 : -1;
}
