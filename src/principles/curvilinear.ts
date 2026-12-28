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
import { overGrade, slopeCost, type StreetGround } from './streetGrade.ts';
import { closestOnSegment, bounds, bufferLine, difference, intersection, labelPoint, lineLength, offset, pointInRing, polygonArea, pt, rotatePt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { circlePolygon, distanceToRing } from '../generators/roads/ends.ts';
import { accessGate, bindToAccess, courtBack, isEntry } from './boundary.ts';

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

type Shape = Polygon | readonly Pt[];
const ringsOf = (s: Shape): (readonly Pt[])[] => ('outer' in s ? [s.outer, ...s.holes] : [s]);
/** Distance from a point to the nearest edge of a ring, or of a polygon's outer ring and holes. */
export const edgeDist = (s: Shape, p: Pt) => Math.min(...ringsOf(s).filter((r) => !linedOf(s)?.includes(r)).map((r) => distanceToRing(p, r)));
/** A site some of whose holes (parks, ponds) have a street round them: lots stand across that street, not against the hole, so no room for lots is measured from it. */
export type LinedSite = Polygon & { lined?: readonly (readonly Pt[])[] };
const linedOf = (s: Shape) => ('outer' in s ? (s as LinedSite).lined : undefined);
/** Inside the ring (or the polygon, outside its holes) and at least `margin` from every edge. */
export const inside = (s: Shape, p: Pt, margin: number) => {
  const rs = ringsOf(s);
  return pointInRing(p, [...rs[0]!]) && !rs.slice(1).some((h) => pointInRing(p, [...h])) && edgeDist(s, p) >= margin;
};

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

/** Local y-intervals where the vertical line x = u crosses the rings (an outer ring and its holes). */
function chords(rings: readonly (readonly Pt[])[], u: number): [number, number][] {
  const ys: number[] = [];
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!, q = ring[(i + 1) % ring.length]!;
    if ((p.x <= u && q.x > u) || (q.x <= u && p.x > u)) ys.push(p.y + ((u - p.x) / (q.x - p.x)) * (q.y - p.y));
  }
  ys.sort((x, y) => x - y);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ys.length; i += 2) out.push([ys[i]!, ys[i + 1]!]);
  return out;
}

/**
 * Bend offsets for the collector that keep the land each side of it a depth
 * the lots can use: either one lot deep (lots back onto the site edge) or deep
 * enough for a court. Depths in between leave back land, so they are what the
 * search avoids. Each bend may sit up to twice the sway either side of the
 * long axis, in quarter steps, and the collector turns no more sharply than
 * the sway allows. Returns a few good options, best first.
 */
export function collectorOffsets(input: Pick<CurvilinearInput, 'site' | 'collector' | 'local' | 'lotDepth' | 'bulbRadius' | 'sway' | 'accessPoints'> & { bendSpacing: number; bands?: { maxLotDepth: number } }, count: number): number[][] {
  const { localRings, bb, n, xs, cy } = collectorFrame(input.site, input.bendSpacing, input.accessPoints);
  const swing = input.sway * input.bendSpacing;
  const levels = SEARCH.bendLevels;
  const step = swing / (levels / 2);
  // With bands the collector may sit further off the middle (to leave one row or whole bands each side); it still turns no more sharply.
  const span = input.bands ? levels * SEARCH.bandReach : levels;
  const ks = Array.from({ length: 2 * span + 1 }, (_, i) => i - span);
  const maxJump = levels; // a turn of at most twice the sway between bends
  const d = input.lotDepth, half = input.collector.width / 2;
  const lotsOnly = half + d * (1 + SEARCH.reachSlack);
  const courtMin = half + Math.max(2 * input.bulbRadius, input.local.width) + d;
  const courtBad = (D: number) => (D < half ? 4 * d : D < half + d * (1 - SEARCH.squeeze) ? half + d - D : D > lotsOnly && D < courtMin ? D - lotsOnly : 0);
  // With bands (the street hierarchy): good depths are one row of lots, or k crescent bands and a row, each
  // band two lot depths deep (squeezed a little, or stretched to two maximum depths) plus a local right-of-way.
  const max = input.bands?.maxLotDepth ?? d, w = input.local.width, sq = d * (1 - SEARCH.squeeze);
  const bandBad = (D: number) => {
    if (D < half) return 4 * d;
    let gap = Infinity;
    for (let k = 0; k < 6; k++) {
      const lo = half + k * (2 * sq + w) + sq, hi = half + k * (2 * max + w) + max;
      gap = Math.min(gap, D < lo ? lo - D : D > hi ? D - hi : 0);
    }
    return gap;
  };
  const bad = input.bands ? bandBad : courtBad;
  // Badness of the stretch between bend i and i+1 for offsets (ki, kj).
  const samples = xs.slice(0, -1).map((x0, i) => {
    const x1 = xs[i + 1]!, out: { t: number; c: [number, number][] }[] = [];
    for (let x = Math.max(x0, bb.minX); x < Math.min(x1, bb.maxX); x += SEARCH.depthSample) out.push({ t: (x - x0) / (x1 - x0), c: chords(localRings, x) });
    return out;
  });
  const cost = (i: number, ki: number, kj: number) => {
    let c = 0;
    for (const sm of samples[i]!) {
      const y = cy + step * (ki + (kj - ki) * sm.t);
      const hit = sm.c.find(([lo, hi]) => y >= lo && y <= hi);
      if (!hit) { c += 4 * d; continue; }
      c += bad(hit[1] - y) + bad(y - hit[0]);
    }
    return c * SEARCH.depthSample;
  };
  const table = Array.from({ length: n }, (_, i) => ks.map((ki) => ks.map((kj) => (Math.abs(ki - kj) <= maxJump ? cost(i, ki, kj) + SEARCH.slopeCost * d * Math.abs(ki - kj) * step : Infinity))));
  // Best path for each pair of end offsets (dynamic programming from the far end), so the options differ at both ends.
  const best: { c: number; path: number[] }[] = [];
  const bendCost = (k: number) => SEARCH.straightness * Math.abs(ks[k]!) * step;
  ks.forEach((_, e) => {
    let acc = ks.map((__, b) => (b === e ? bendCost(b) : Infinity));
    const back: number[][] = [];
    for (let i = n - 1; i >= 0; i--) {
      const next = ks.map((__, x) => { let m = Infinity, arg = 0; ks.forEach((___, y) => { const v = table[i]![x]![y]! + acc[y]!; if (v < m) { m = v; arg = y; } }); return [m + bendCost(x), arg] as const; });
      back.unshift(next.map((x) => x[1]));
      acc = next.map((x) => x[0]);
    }
    ks.forEach((__, a0) => {
      if (!Number.isFinite(acc[a0]!)) return;
      const path = [a0];
      for (let i = 0; i < n; i++) path.push(back[i]![path[i]!]!);
      best.push({ c: acc[a0]!, path: path.map((x) => ks[x]! * step) });
    });
  });
  return best.sort((x, y) => x.c - y.c).slice(0, count).map((b) => b.path);
}

/** Number of bends of a collector along the site's long axis, and the long-axis frame. */
export function collectorFrame(site: Polygon, bendSpacing: number, accessPoints?: readonly AccessPoint[]) {
  const ring = site.outer;
  const acc = accessFrame(site, accessPoints);
  const a = acc?.axis ?? longAxis(ring);
  const local = ring.map((p) => rotatePt(p, -a));
  const localRings = [local, ...site.holes.map((h) => h.map((p) => rotatePt(p, -a)))];
  const bb = bounds(local);
  const n = Math.max(2, Math.round((bb.maxX - bb.minX) / bendSpacing));
  const xs = Array.from({ length: n + 1 }, (_, i) => bb.minX - 5 + ((bb.maxX - bb.minX + 10) * i) / n);
  // Between two access points the collector sways about the line joining them; otherwise about the middle of the site.
  const ends = acc?.ends ?? [];
  const cy = ends.length === 2 ? (rotatePt(ends[0]!, -a).y + rotatePt(ends[1]!, -a).y) / 2 : (bb.minY + bb.maxY) / 2;
  return { ring, a, local, localRings, bb, n, xs, cy, ends };
}

/**
 * Where the site meets the external road network, as the user sets it (SPEC 4.4). The proposer starts its through
 * street from these: the collector runs between the two full-movement points farthest apart (or from the one there
 * is, ending in a court). Every other point is routed to by `bindToAccess` (boundary.ts): a full-movement or
 * right-in, right-out point gets a street joining the network, and a future connection a stub to the boundary.
 * Streets meet the site boundary nowhere else.
 */
export interface AccessPoint {
  /** Where the access meets the site boundary (m, projected); snapped to the nearest point on the boundary. */
  at: Pt;
  /** Road class of the external road it connects to (a road class id in the engineering ruleset). */
  externalClass: string;
  /** Turning movements allowed at the access; a future connection is a road stub to neighbouring land, set by the user. */
  movement: 'full' | 'right-in-right-out' | 'future-connection';
  /** Least distance to the next access, and from the access to the first internal junction (the throat), in metres, when the user or a ruleset sets one. */
  minSpacing?: number;
  id?: string;
}

/**
 * The collector's axis and pinned ends from the full-movement access points, or null to infer them from the site.
 * Two points are joined only where the line between them runs through the site, clear of the boundary between its
 * ends (`SEARCH.pairClear`): two points on one edge would put the street along the boundary.
 */
function accessFrame(site: Polygon, accessPoints?: readonly AccessPoint[]): { axis: number | null; ends: Pt[] } | null {
  const list = accessPoints ?? [];
  // Full-movement points frame the collector; with none (a right-in, right-out site, SPEC 4.4) the entry points do.
  const pick = list.some((x) => x.movement === 'full') ? list.filter((x) => x.movement === 'full') : list.filter(isEntry);
  const full = pick.map((x) => nearestOnRing(x.at, site.outer));
  if (!full.length) return null;
  let best: [Pt, Pt] | null = null;
  for (let i = 0; i < full.length; i++) for (let j = i + 1; j < full.length; j++) {
    const a = full[i]!, b = full[j]!, gap = len(sub(a, b));
    let clear = gap > 0;
    for (let t = SEARCH.pairClear; t <= 1 - SEARCH.pairClear + 1e-9 && clear; t += SEARCH.pairClear) clear = inside(site.outer, lerp(a, b, t), SEARCH.pairMargin);
    if (!clear) continue;
    if (!best || gap > len(sub(best[0], best[1]))) best = [a, b];
  }
  if (!best) return { axis: null, ends: [full[0]!] };
  return { axis: Math.atan2(best[1].y - best[0].y, best[1].x - best[0].x), ends: best };
}

function nearestOnRing(p: Pt, ring: readonly Pt[]): Pt {
  let best = ring[0]!, d = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const q = pt(a.x + t * dx, a.y + t * dy), e = len(sub(p, q));
    if (e < d) { d = e; best = q; }
  });
  return best;
}

/**
 * A collector that follows the site's long axis, swaying a little either side
 * of it so it reads as a curving street. Both ends run to the site edge.
 * `sway` is the sideways swing as a fraction of the distance between bends.
 * `offsets`, when given, sets each bend's distance from the long axis instead
 * (one per bend, ends included; see collectorOffsets).
 */
export function proposeCollector(input: { site: Polygon; collector: ClassSpec; bendSpacing: number; sway: number; id?: string; offsets?: readonly number[]; accessPoints?: readonly AccessPoint[]; court?: CourtEnd }): Proposal {
  const { ring, a, n, xs, cy, ends } = collectorFrame(input.site, input.bendSpacing, input.accessPoints);
  const waypoints: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const y = cy + (input.offsets?.[i] ?? (i % 2 ? 1 : -1) * (i === 0 || i === n ? 0 : 1) * input.sway * input.bendSpacing);
    waypoints.push(rotatePt(pt(xs[i]!, y), a));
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
  // The collector's ends at the access points: each replaces the end nearer it.
  const pinned = [false, false];
  for (const e of ends) {
    const k = len(sub(e, path[0]!)) <= len(sub(e, path[path.length - 1]!)) ? 0 : path.length - 1;
    path[k] = e;
    pinned[k === 0 ? 0 : 1] = true;
  }
  // With access points set, an end that is not on one stops inside the site in a court (SPEC 4.4).
  if (input.court && ends.length && !(pinned[0] && pinned[1])) {
    const shape = filletPolyline(path, input.collector.minRadius);
    const free: 0 | 1 = pinned[0] ? 1 : 0;
    const kept = courtBack(shape, free, { site: input.site, lotDepth: input.court.lotDepth, bulbRadius: input.court.bulbRadius }, input.collector.width / 2 + input.court.minStem);
    if (!kept) return { centrelines: [], notes: ['The collector did not fit inside the site from the access point.'] };
    // Stored from the access point inward, so the turning circle is at the end.
    return { centrelines: [{ id: input.id ?? 'C1', points: free === 0 ? [...kept].reverse() : kept, roadClass: input.collector.roadClass, corner: 0, culDeSac: true }], notes };
  }
  return { centrelines: [{ id: input.id ?? 'C1', points: path, roadClass: input.collector.roadClass, corner: input.collector.minRadius }], notes };
}

/** What a collector needs to end in a court where it has only one access point. */
export interface CourtEnd { lotDepth: number; bulbRadius: number; minStem: number }

/** The court end settings for a proposal's input. */
export const courtEndOf = (input: Pick<CurvilinearInput, 'lotDepth' | 'bulbRadius' | 'local'>): CourtEnd => ({ lotDepth: input.lotDepth, bulbRadius: input.bulbRadius, minStem: Math.max(2 * input.bulbRadius, input.local.width) });

/** Rounded lines already drawn. A search asks for the same street many times, and what it has worked out about a street is kept with its line. */
const rounded = new Map<string, Pt[]>();
const ROUNDED = 5000;
/** A street's line with its corners rounded: the same line for the same street, which nothing may change. */
export function roundedLine(points: readonly Pt[], corner: number): Pt[] {
  let key = `${corner}`;
  for (const p of points) key += `|${p.x},${p.y}`;
  let line = rounded.get(key);
  if (!line) { if (rounded.size >= ROUNDED) rounded.clear(); rounded.set(key, (line = filletPolyline([...points], corner))); }
  return line;
}

/** The collector as a placed street: a court collector (one access point) carries its turning circle. */
export function spinePlaced(spine: Centreline, input: Pick<CurvilinearInput, 'collector' | 'bulbRadius'>): Placed {
  const shape = roundedLine(spine.points, spine.corner ?? 0);
  const bulb = spine.culDeSac && input.bulbRadius > 0 ? alongLine(shape, lineLength(shape) - input.bulbRadius).at : null;
  return { line: spine, shape, width: input.collector.width, bulb, parent: -1, side: 0 };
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
  /** Junctions across a street line up or sit at least this far apart (m): a design spacing, where the caller has one. */
  junctionSpacing?: number;
  site: Polygon;
  collector: ClassSpec;
  local: ClassSpec;
  /** Land no right-of-way may touch, close to an access point too (set by aroundNoBuild). */
  clear?: readonly Polygon[];
  /** Design choice: depth of a lot (m). Blocks are two lot depths deep. */
  lotDepth: number;
  /** Distance along the collector between bends (m), as a design default. */
  spacing: number;
  /** Design default: the longest court the proposal draws is twice this (m). */
  courtLength: number;
  /** No side street may line up with one across from it: T junctions only, apart from where main streets cross. */
  teesOnly?: boolean;
  /** Served land already drawn, shared by the networks one proposal compares (Layout.servedBy). A cache: it never changes a result. */
  served?: Map<string, Polygon[]>;
  /** Turning circle street line radius from the ruleset (m), or 0 when none is loaded. */
  bulbRadius: number;
  sway: number;
  /** Where the site meets the external road network, set by the user (SPEC 4.4). None: the proposers propose nothing and say why. */
  accessPoints?: readonly AccessPoint[];
  /** Design choice: the deepest lot (m). Given, land along the site edge within it of a street counts as served, as the lots run back to the boundary. */
  maxLotDepth?: number;
  /** Where ponds go for want of ground levels, such as beside a stream on the map. */
  low?: readonly Pt[];
  /** The existing ground, where there is a topographic survey: streets steeper than their class allows cost a network, and ponds go low (SPEC Phase 16). */
  ground?: StreetGround;
  /** Sides of the site with existing houses beside them: tall and busy blocks keep away. */
  houses?: readonly (readonly Pt[])[];
}

/**
 * Search settings for the proposer. None of these is a planning standard:
 * they set how finely the proposer searches and how it trades street length
 * against land that no street reaches.
 */
export const SEARCH = {
  /** Step when running a court on toward the site edge (m). */
  courtStep: 1,
  /** Positions tried for the first court on each side, per court spacing. */
  phases: 24,
  /** Collector alignments laid out in full; the best is kept. */
  collectorOptions: 6,
  /** Offsets a bend may take each side of the long axis, in steps of half the sway. */
  bendLevels: 4,
  /** With bands (the street hierarchy), how many times further than twice the sway a bend may sit off the middle. */
  bandReach: 3,
  /** Spacing of the depth samples when placing the collector (m). */
  depthSample: 5,
  /** Small cost per metre of a bend's offset, so a straighter collector wins a tie. */
  straightness: 1,
  /** Cost of the collector swinging sideways between bends, in lot depths per metre: side streets off a steep stretch turn more. */
  slopeCost: 0,
  /** Land within a lot depth plus this share of it from a street counts as served. */
  reachSlack: 0.1,
  /** Two streets may squeeze the two rows of lots between them by this share of their depth. */
  squeeze: 0.15,
  /** Where no deepest lot is set, streets sharing out a width evenly may leave lots this share deeper than the design depth. */
  stretch: 0.25,
  /** A turning circle may squeeze the lots behind it by this share. */
  bulbSqueeze: 0.25,
  /** A street is worth adding when it serves at least this share of a lot depth per metre of its length. */
  worth: 0.5,
  /** Unserved pieces smaller than this share of a square lot depth are ignored. */
  minPiece: 1,
  /** Two full-movement access points are joined by the collector only where the line between them, sampled at this share of its length, stays inside the site away from its ends. */
  pairClear: 0.1,
  /** ...and at least this far (m) from the boundary: a drawing tolerance, so two points on one edge are not joined along it. */
  pairMargin: 1,
  /** Most streets added to serve leftover land. */
  maxRepairs: 12,
  /** Sampling step along streets for clearance checks (m). */
  sample: 2,
  /** Cost of a side street turning after it leaves the collector, in square lot depths per radian: lots beside the turn are less regular. */
  turnCost: 2,
  /** A side street meets the collector at most this far off square (radians); where the collector swings more, none is placed. A search setting: no intersection angle standard is loaded (see OPEN_QUESTIONS). */
  maxTurn: Math.PI / 9,
  /** Furthest a linking street may meet the streets at either end off square (radians). A search setting. */
  linkSkew: Math.PI / 18,
  /** Cost of a four-way crossing, in square lot depths: a T is preferred where one fits, as in built suburbs. */
  crossing: 0.5,
  /**
   * A short court: the gap between its turning circle and the street it leaves, as a share of a lot depth. Its lots stand
   * round the circle and the street's own row stops each side of it, so no row stands between the two. A search setting:
   * no least length of a cul-de-sac is loaded (see OPEN_QUESTIONS Y63).
   */
  shortGap: 0.5,
} as const;

/** Junctions across a street from each other line up when they are within this of one point (m): a drawing tolerance. Anything wider is a jog. */
export const LINED_UP = 0.5;

export interface Placed {
  line: Centreline;
  /** Sampled centreline. */
  shape: Pt[];
  width: number;
  /** Turning circle centre, for a court. */
  bulb: Pt | null;
  /** Index of the street it leaves, or -1 (the collector). */
  parent: number;
  /** How far its lots reach from its right-of-way (m), where deeper than a lot depth (a crescent's block deeper than two lot depths). */
  reach?: number;
  side: 1 | -1 | 0;
  /** How far the street turns after leaving its parent (radians). */
  turn?: number;
  /** A court whose turning circle stands beside the street it leaves (SEARCH.shortGap). */
  short?: boolean;
}

export const unit = (v: Pt) => { const l = len(v) || 1; return pt(v.x / l, v.y / l); };
export const add = (a: Pt, v: Pt, k: number) => pt(a.x + v.x * k, a.y + v.y * k);

export function distToLine(p: Pt, line: readonly Pt[]): number {
  // The nearest is found by squares, which are quick, and its distance worked out once.
  let best = Infinity, x = Infinity, y = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const u = p.x - (a.x + t * dx), v = p.y - (a.y + t * dy), q = u * u + v * v;
    if (q < best) { best = q; x = u; y = v; }
  }
  return line.length === 1 ? len(sub(p, line[0]!)) : Math.hypot(x, y);
}

/** Bounding box of a line, and the distance from a point to it (0 inside): a lower bound on the distance to the line. */
type LineBox = { x0: number; y0: number; x1: number; y1: number };
const lineBoxes = new WeakMap<readonly Pt[], LineBox>();
export function boxOfLine(line: readonly Pt[]): LineBox {
  let b = lineBoxes.get(line);
  if (!b) {
    b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const q of line) { b.x0 = Math.min(b.x0, q.x); b.y0 = Math.min(b.y0, q.y); b.x1 = Math.max(b.x1, q.x); b.y1 = Math.max(b.y1, q.y); }
    lineBoxes.set(line, b);
  }
  return b;
}
export const boxDist = (p: Pt, b: LineBox) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
/** Allowance on the box test for rounding (m): a point is measured exactly whenever the box is within this of `need`. */
export const BOX_SLACK = 1e-6;

export function densify(line: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [line[0]!];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, n = Math.max(1, Math.ceil(len(sub(b, a)) / step));
    for (let k = 1; k <= n; k++) out.push(lerp(a, b, k / n));
  }
  return out;
}

/** True when segment a-b crosses the ring. */
export const crossesRing = (a: Pt, b: Pt, s: Shape) => ringsOf(s).some((r) => firstHit(a, b, r) !== null);

/** Does a street leave from the very point another ends at, heading the opposite way (the two legs of a crossing)? */
function facesAcross(shape: readonly Pt[], o: Pick<Placed, 'shape' | 'bulb'>): boolean {
  const n = o.shape.length, dir = unit(sub(shape[1]!, shape[0]!));
  const ends: [Pt, Pt][] = [[o.shape[0]!, o.shape[1]!], ...(o.bulb ? [] : [[o.shape[n - 1]!, o.shape[n - 2]!] as [Pt, Pt]])];
  return ends.some(([e, next]) => { const v = unit(sub(next, e)); return len(sub(e, shape[0]!)) <= LINED_UP && v.x * dir.x + v.y * dir.y < -Math.cos(SEARCH.maxTurn); });
}

/**
 * The layout context: the site, the sizes, and the land each street serves
 * (within a lot depth of its right-of-way, or of its turning circle).
 */
export class Layout {
  readonly placed: Placed[] = [];
  readonly reach: number;
  readonly gap: number;
  private unservedCache: Polygon[] | null = null;
  constructor(readonly input: CurvilinearInput) {
    this.servedMemo = input.served ?? new Map();
    this.reach = input.lotDepth * (1 + SEARCH.reachSlack);
    this.gap = input.local.width + 2 * input.lotDepth;
  }
  /** Served land by street shape, width, turning circle and reach: the search asks for the same street's many times. */
  private servedMemo: Map<string, Polygon[]>;
  servedBy(p: Pick<Placed, 'shape' | 'width' | 'bulb'> & { reach?: number }): Polygon[] {
    const reach = Math.max(this.reach, p.reach ?? 0);
    const key = `${p.shape.map((q) => `${q.x},${q.y}`).join(';')}|${p.width}|${p.bulb ? `${p.bulb.x},${p.bulb.y},${this.input.bulbRadius}` : '-'}|${reach}`;
    const kept = this.servedMemo.get(key);
    if (kept) return kept;
    const body = bufferLine(p.shape, p.width / 2 + reach);
    const out = p.bulb && this.input.bulbRadius > 0 ? union(body, [circlePolygon(p.bulb, this.input.bulbRadius + reach, 0.5)]) : body;
    this.servedMemo.set(key, out);
    return out;
  }
  /**
   * The site less the served land. With a maximum lot depth, land along the site edge that is
   * within it of a street also counts as served: the lots there run back to the boundary.
   */
  uncovered(served: readonly Polygon[], deepOf?: () => Polygon[]): Polygon[] {
    const rest = difference([this.input.site], served);
    const max = this.input.maxLotDepth;
    if (!(max && max > this.reach) || !rest.length) return rest;
    const deep = deepOf ? deepOf() : union(this.placed.flatMap((p) => this.servedBy({ ...p, reach: max })));
    return rest.flatMap((piece) => (piece.outer.some((q) => edgeDist(this.input.site, q) < SEARCH.sample) ? difference([piece], deep) : [piece]));
  }
  rowOf(p: Pick<Placed, 'shape' | 'width' | 'bulb'>): Polygon[] {
    const body = bufferLine(p.shape, p.width / 2);
    return p.bulb && this.input.bulbRadius > 0 ? union(body, [circlePolygon(p.bulb, this.input.bulbRadius, 0.5)]) : body;
  }
  /**
   * While one street is tried in several shapes (swap), the land the others serve is worked out once and the street's own
   * added to it each time. The land is the same either way; only the work is less.
   */
  private moving: { i: number; served: Polygon[] | null; deep: Polygon[] | null } | null = null;
  unserved(): Polygon[] {
    if (this.unservedCache) return this.unservedCache;
    const m = this.moving, max = this.input.maxLotDepth ?? 0;
    if (!m) return (this.unservedCache = this.uncovered(union(this.placed.flatMap((p) => this.servedBy(p)))));
    const others = this.placed.filter((_, k) => k !== m.i), own = this.placed[m.i]!;
    m.served ??= union(others.flatMap((p) => this.servedBy(p)));
    return (this.unservedCache = this.uncovered(union([...m.served, ...this.servedBy(own)]), () => union([...(m.deep ??= union(others.flatMap((p) => this.servedBy({ ...p, reach: max })))), ...this.servedBy({ ...own, reach: max })])));
  }
  /** The same streets in a layout of its own, to try a change on. */
  copy(): Layout {
    const c = new Layout(this.input);
    c.fitMemo = this.fitMemo;
    c.placed.push(...this.placed);
    return c;
  }
  push(p: Placed) { this.placed.push(p); this.unservedCache = null; this.moving = null; }
  /** One street in place of another: its place in the list, and what leaves it, stay. */
  swap(i: number, p: Placed) { this.placed[i] = p; this.unservedCache = null; if (this.moving?.i !== i) this.moving = { i, served: null, deep: null }; }
  remove(idx: number[]) {
    const keep = this.placed.filter((_, i) => !idx.includes(i));
    const old = [...this.placed];
    this.placed.length = 0;
    for (const p of keep) this.placed.push({ ...p, parent: p.parent < 0 ? -1 : keep.indexOf(old[p.parent]!) });
    this.unservedCache = null;
    this.moving = null;
  }
  length(): number { return this.placed.reduce((s, p) => s + lineLength(p.shape), 0); }
  /** Land no street reaches, net of the cost of the streets, in square metres: lower is better. */
  score(): number {
    const d = this.input.lotDepth;
    return totalArea(this.unserved()) + SEARCH.worth * d * this.length() + d * slopeCost(this.placed, this.input.ground) + SEARCH.turnCost * d * d * this.placed.reduce((s, p) => s + (p.turn ?? 0), 0);
  }

  /**
   * Does a new street keep two rows of lots (squeezed a little at most)
   * between itself and every other street, apart from where it leaves its parent?
   */
  clear(c: Pick<Placed, 'shape' | 'width' | 'bulb' | 'short'>, parent: number, ignore: readonly number[] = []): boolean {
    const d = this.input.lotDepth, R = this.input.bulbRadius;
    const pts = densify(c.shape, SEARCH.sample);
    const origin = c.shape[0]!;
    for (let i = 0; i < this.placed.length; i++) {
      if (ignore.includes(i)) continue;
      const o = this.placed[i]!;
      const need = (o.width + c.width) / 2 + 2 * d * (1 - SEARCH.squeeze);
      // Straight across a crossing from it: the two run away from each other.
      if (i !== parent && facesAcross(c.shape, o)) continue;
      // A point farther than `need` from the street's bounding box is farther than that from the street: no need to
      // measure it (a lower bound only, so the answer is unchanged).
      const bx = boxOfLine(o.shape);
      for (const q of pts) {
        // Where it leaves its parent the two right-of-ways meet: skip that stretch.
        if (i === parent && len(sub(q, origin)) < need) continue;
        if (i !== parent && len(sub(q, origin)) < o.width / 2 + c.width / 2 && distToLine(origin, o.shape) < o.width / 2 + 1e-6) continue;
        if (boxDist(q, bx) <= need + BOX_SLACK && distToLine(q, o.shape) < need) return false;
        if (o.bulb && len(sub(q, o.bulb)) < R + c.width / 2 + 2 * d * (1 - SEARCH.bulbSqueeze)) return false;
      }
      if (c.bulb) {
        // A short court has no row of lots between its circle and the street it leaves; every other street keeps two.
        if (!(c.short && i === parent) && distToLine(c.bulb, o.shape) < R + o.width / 2 + 2 * d * (1 - SEARCH.bulbSqueeze)) return false;
        if (o.bulb && len(sub(c.bulb, o.bulb)) < 2 * R + 2 * d * (1 - SEARCH.bulbSqueeze)) return false;
      }
    }
    return true;
  }

  /**
   * The longest court that starts along `prefix` (its first point on the
   * parent street) and then runs on along `dir`, up to `maxLen` in all, whose
   * turning circle and the lots behind it stay inside the site, and whose stem
   * keeps close to a lot depth from the edge each side. Null when even the
   * shortest court (its circle clear of the parent street) does not fit.
   */
  /** Fits asked for before, by their arguments: a fit reads only the site and the sizes, and the search repeats them. */
  private fitMemo: Map<string, unknown> = new Map();
  private fitKey = (kind: string, prefix: readonly Pt[], dir: Pt, parentWidth: number, maxLen: number) =>
    `${kind}|${prefix.map((q) => `${q.x},${q.y}`).join(';')}|${dir.x},${dir.y}|${parentWidth}|${maxLen}`;
  fitCourt(prefix: readonly Pt[], dir: Pt, parentWidth: number, maxLen: number): { points: Pt[]; bulb: Pt | null; length: number } | null {
    const k = this.fitKey('court', prefix, dir, parentWidth, maxLen);
    if (this.fitMemo.has(k)) return this.fitMemo.get(k) as ReturnType<Layout['fitCourt']>;
    const r = this.fitCourtOf(prefix, dir, parentWidth, maxLen);
    this.fitMemo.set(k, r);
    return r;
  }
  private fitCourtOf(prefix: readonly Pt[], dir: Pt, parentWidth: number, maxLen: number): { points: Pt[]; bulb: Pt | null; length: number } | null {
    const { lotDepth: d, bulbRadius: R, local } = this.input;
    const ring = this.input.site;
    const base = prefix[prefix.length - 1]!;
    const head = lineLength(prefix);
    for (let i = 0; i + 1 < prefix.length; i++) if (crossesRing(prefix[i]!, prefix[i + 1]!, ring)) return null;
    const minLen = Math.max(parentWidth / 2 + Math.max(2 * R, local.width), head + R);
    const side = local.width / 2 + d * (1 - SEARCH.squeeze);
    let best: { points: Pt[]; bulb: Pt | null; length: number } | null = null;
    let checked = parentWidth / 2;
    for (let L = minLen; L <= maxLen; L += SEARCH.courtStep) {
      const end = add(base, dir, L - head), centre = add(end, dir, -R);
      if (!inside(ring, end, d) || !inside(ring, centre, R + d) || crossesRing(base, end, ring)) break;
      // Lots each side of the stem need room before the edge.
      const path = [...prefix, end];
      let ok = true;
      for (; checked <= L - R; checked += SEARCH.sample) if (edgeDist(ring, alongLine(path, checked).at) < side) { ok = false; break; }
      if (!ok) break;
      best = { points: path, bulb: R > 0 ? centre : null, length: L };
    }
    return best;
  }

  /**
   * The longest leg of a crescent from `prefix` on along `dir`: like a court,
   * but with no turning circle, so it may run on until the crescent's far
   * side, with a row of lots behind it, meets the site edge.
   */
  fitLeg(prefix: readonly Pt[], dir: Pt, parentWidth: number, maxLen: number): { points: Pt[]; length: number } | null {
    const k = this.fitKey('leg', prefix, dir, parentWidth, maxLen);
    if (this.fitMemo.has(k)) return this.fitMemo.get(k) as ReturnType<Layout['fitLeg']>;
    const r = this.fitLegOf(prefix, dir, parentWidth, maxLen);
    this.fitMemo.set(k, r);
    return r;
  }
  private fitLegOf(prefix: readonly Pt[], dir: Pt, parentWidth: number, maxLen: number): { points: Pt[]; length: number } | null {
    const { lotDepth: d, local } = this.input;
    const ring = this.input.site;
    if (!prefix.length) return null;
    const base = prefix[prefix.length - 1]!;
    const head = lineLength(prefix);
    for (let i = 0; i + 1 < prefix.length; i++) if (crossesRing(prefix[i]!, prefix[i + 1]!, ring)) return null;
    const minLen = Math.max(parentWidth / 2 + this.gap / 2 + local.width / 2, head);
    const side = local.width / 2 + d * (1 - SEARCH.squeeze);
    let best: { points: Pt[]; length: number } | null = null;
    let checked = parentWidth / 2;
    for (let L = minLen; L <= maxLen; L += SEARCH.courtStep) {
      const end = add(base, dir, L - head);
      if (!inside(ring, end, side) || crossesRing(base, end, ring)) break;
      const path = [...prefix, end];
      let ok = true;
      for (; checked <= L; checked += SEARCH.sample) if (edgeDist(ring, alongLine(path, checked).at) < side) { ok = false; break; }
      if (!ok) break;
      best = { points: path, length: L };
    }
    return best;
  }

  /** Two neighbouring legs joined across their far ends into a crescent, shortened until its far side clears the edge; or null. */
  fitLoop(A: { prefix: Pt[]; dir: Pt; leg: { length: number } | null }, B: { prefix: Pt[]; dir: Pt; leg: { length: number } | null }, parentWidth: number): Pick<Placed, 'line' | 'shape' | 'width' | 'bulb'> | null {
    if (!A.leg || !B.leg) return null;
    const { lotDepth: d, local } = this.input;
    const ring = this.input.site;
    const side = local.width / 2 + d * (1 - SEARCH.squeeze);
    const endOf = (g: typeof A, L: number) => add(g.prefix[g.prefix.length - 1]!, g.dir, L - lineLength(g.prefix));
    const minA = Math.max(parentWidth / 2 + this.gap / 2 + local.width / 2, lineLength(A.prefix));
    const minB = Math.max(parentWidth / 2 + this.gap / 2 + local.width / 2, lineLength(B.prefix));
    for (let cut = 0; ; cut += SEARCH.courtStep * 2) {
      const la = A.leg.length - cut, lb = B.leg.length - cut;
      if (la < minA || lb < minB) return null;
      const ea = endOf(A, la), eb = endOf(B, lb);
      const radius = Math.max(local.minRadius, len(sub(ea, eb)) / 2);
      const points = [...A.prefix, ea, eb, ...[...B.prefix].reverse()];
      const shape = filletPolyline(points, radius);
      const far = shape.filter((q) => distToLine(q, [A.prefix[0]!, B.prefix[0]!]) > parentWidth / 2 + local.width);
      if (far.every((q) => inside(ring, q, side))) {
        return { line: { id: 'X', points, roadClass: local.roadClass, corner: radius }, shape, width: local.width, bulb: null };
      }
    }
  }
}

/** Where the collector crosses the line x = u in the long-axis frame, with its station and direction. */
export function crossAt(spineLocal: readonly Pt[], spine: readonly Pt[], u: number): { at: Pt; s: number; dir: Pt } | null {
  let s = 0;
  for (let i = 0; i + 1 < spineLocal.length; i++) {
    const a = spineLocal[i]!, b = spineLocal[i + 1]!, l = len(sub(spine[i + 1]!, spine[i]!));
    if ((a.x - u) * (b.x - u) <= 0 && a.x !== b.x) {
      const t = (u - a.x) / (b.x - a.x);
      return { at: lerp(spine[i]!, spine[i + 1]!, t), s: s + t * l, dir: unit(sub(spine[i + 1]!, spine[i]!)) };
    }
    s += l;
  }
  return null;
}

/**
 * A collector with courts and crescents off it. Courts on each side run
 * parallel, square to the site's long axis, spaced so the land between two
 * stems holds two rows of lots back to back, and each runs on until the lots
 * round its turning circle back onto the site edge. Land that no street then
 * reaches within a lot depth is served by adding streets one at a time (a
 * court aimed at it, a court off a court, or two courts joined into a
 * crescent), each kept only if it serves enough land for its length. The
 * collector is tried at a few sideways shifts and the best layout kept.
 */
export function proposeCurvilinear(input: CurvilinearInput): Proposal {
  // No confirmed access point, no streets (SPEC 4.4): the proposer never invents one.
  const gate = accessGate(input.accessPoints);
  if (gate) return { centrelines: [], notes: [gate] };
  let best: { layout: Layout; score: number; notes: string[] } | null = null;
  for (const offsets of collectorOffsets({ ...input, bendSpacing: bendSpacing(input) }, SEARCH.collectorOptions)) {
    const r = layoutWithCollector(input, offsets);
    if (!r) continue;
    const score = r.layout.score();
    if (!best || score < best.score - 1e-6) best = { layout: r.layout, score, notes: r.notes };
  }
  const col = best ? null : proposeCollector({ site: input.site, collector: input.collector, bendSpacing: bendSpacing(input), sway: input.sway, accessPoints: input.accessPoints, court: courtEndOf(input) });
  const raw = best ? best.layout.placed.map((p) => p.line) : col!.centrelines;
  const notes = best ? [...best.notes] : [...col!.notes];
  const bound = bindAll(raw, input);
  if (best && bound.centrelines.length === 1) notes.push('Only the collector fit: the site is too narrow for crescents or courts at this lot depth.');
  return { centrelines: renumber(bound.centrelines), notes: [...notes, ...bound.notes] };
}

/** The binding step (boundary.ts) with this proposal's sizes. */
export function bindAll(cs: readonly Centreline[], input: CurvilinearInput): { centrelines: Centreline[]; notes: string[] } {
  return bindToAccess(cs, {
    site: input.site, accessPoints: input.accessPoints ?? [], local: input.local,
    widthOf: (rc) => (rc === input.collector.roadClass ? input.collector.width : input.local.width),
    lotDepth: input.lotDepth, bulbRadius: input.bulbRadius,
  });
}

export const bendSpacing = (input: CurvilinearInput) => Math.max(input.spacing * 1.5, 2 * input.collector.minRadius);

export function renumber(cs: Centreline[]): Centreline[] {
  let k = 0, x = 0, a = 0, f = 0;
  return cs.map((c, i) => ({ ...c, id: i === 0 ? c.id : c.futureConnection ? `F${++f}` : c.id === 'A' ? `A${++a}` : c.culDeSac ? `K${++k}` : `X${++x}` }));
}

/** Measures of a proposal against its site: land within a lot depth of a street, and street length. */
export function servedShare(input: Pick<CurvilinearInput, 'site' | 'lotDepth' | 'bulbRadius' | 'local' | 'collector'>, centrelines: readonly Centreline[]): { served: number; unserved: Polygon[]; streetLength: number } {
  const L = new Layout({ ...input, spacing: 0, courtLength: 0, sway: 0 });
  for (const c of centrelines) {
    const shape = c.corner ? filletPolyline(c.points, c.corner) : [...c.points];
    const width = c.roadClass === input.collector.roadClass ? input.collector.width : input.local.width;
    const bulb = c.culDeSac && input.bulbRadius > 0 ? alongLine(shape, lineLength(shape) - input.bulbRadius).at : null;
    L.push({ line: c, shape, width, bulb, parent: -1, side: 0 });
  }
  const unserved = L.unserved();
  const rows = union(L.placed.flatMap((p) => L.rowOf(p)));
  const blocks = totalArea(difference([input.site], rows));
  return { served: blocks > 0 ? 1 - totalArea(unserved) / blocks : 0, unserved, streetLength: L.length() };
}

/** `finish`: fill what is left with courts and links (repair); false leaves that to the caller. */
export function layoutWithCollector(input: CurvilinearInput, offsets: readonly number[], through?: readonly Placed[], finish = true): { layout: Layout; notes: string[] } | null {
  // The through streets are given (mainStreets.ts), or the collector is proposed here.
  const col = through?.length ? { centrelines: [through[0]!.line], notes: [] } : proposeCollector({ site: input.site, collector: input.collector, bendSpacing: bendSpacing(input), sway: input.sway, offsets, accessPoints: input.accessPoints, court: courtEndOf(input) });
  const spine = col.centrelines[0];
  if (!spine) return null;
  const L = new Layout(input);
  const sp = through?.[0] ?? spinePlaced(spine, input);
  const spineShape = sp.shape;
  L.push(sp);
  for (const p of through?.slice(1) ?? []) L.push(p);
  const main = L.placed.length;
  const a = through?.length ? longestRun(spineShape) : collectorFrame(input.site, bendSpacing(input), input.accessPoints).a;
  const spineLocal = spineShape.map((p) => rotatePt(p, -a));
  const bb = bounds(input.site.outer.map((p) => rotatePt(p, -a)));
  const S = L.gap;
  const maxLen = 2 * input.courtLength;
  const local = input.local;

  // Side streets each side, straight and parallel, square to the long axis, at the phase that serves most
  // for its length. Parallel straight streets a court spacing apart leave exactly two lot depths of land
  // between their street lines, so the lots back onto each other along one rear line. Where the collector
  // swings, a side street meets it a little off square rather than bending to come back into line: a bend
  // would open a wedge between it and its straight neighbour. Neighbours may be joined at their far ends into a crescent.
  interface Leg { prefix: Pt[]; dir: Pt; turn: number; court: Placed | null; leg: { points: Pt[]; length: number } | null }
  const evenly = (phase: number) => { const us: number[] = []; for (let u = bb.minX + phase; u < bb.maxX; u += S) us.push(u); return us; };
  /**
   * Side streets that share out the width on one side of the main street evenly, as a person would: each stretch
   * between the site's edges and the further through streets holds a whole number of streets, with a row of lots of one
   * depth each side of every one, between the shallowest the squeeze allows and the deepest a lot may be.
   */
  const runsOn = (side: 1 | -1): [number, number][] => {
    const ring = input.site.outer.map((p) => rotatePt(p, -a));
    const v = spineLocal.reduce((s, p) => s + p.y, 0) / spineLocal.length + side * (input.collector.width / 2 + input.lotDepth);
    const cuts = ring.flatMap((p, i) => { const q = ring[(i + 1) % ring.length]!; return (p.y > v) !== (q.y > v) ? [p.x + ((q.x - p.x) * (v - p.y)) / (q.y - p.y)] : []; }).sort((x, y) => x - y);
    let runs: [number, number][] = [];
    for (let i = 0; i + 1 < cuts.length; i += 2) runs.push([cuts[i]!, cuts[i + 1]!]);
    for (const o of L.placed.slice(1, main)) {
      const us = densify(o.shape, SEARCH.sample).map((p) => rotatePt(p, -a)).filter((p) => (p.y - v) * side > 0).map((p) => p.x);
      if (!us.length || Math.max(...us) - Math.min(...us) > S / 2) continue;
      const lo = Math.min(...us) - o.width / 2, hi = Math.max(...us) + o.width / 2;
      runs = runs.flatMap(([x, y]): [number, number][] => (hi <= x || lo >= y ? [[x, y]] : [[x, lo], [hi, y]]));
    }
    return runs;
  };
  const deepest = input.maxLotDepth ?? input.lotDepth * (1 + SEARCH.stretch), least = input.lotDepth * (1 - SEARCH.squeeze);
  const shared = (side: 1 | -1): number[][] => {
    let out: number[][] = [[]];
    for (const [x, y] of runsOn(side)) {
      const choices: number[][] = [];
      for (let n = 1; (y - x) / n >= local.width + 2 * least; n++) {
        const pitch = (y - x) / n;
        if (pitch <= local.width + 2 * deepest) choices.push(Array.from({ length: n }, (_, k) => x + pitch * (k + 0.5)));
      }
      // A stretch too narrow for a street is left to the main street's own lots.
      if (choices.length) out = out.flatMap((o) => choices.map((c) => [...o, ...c])).slice(0, SEARCH.phases);
    }
    return out.filter((o) => o.length);
  };
  /**
   * Side streets straight across from some of those on the other side (`across`), with the width left at each end of them
   * shared out evenly the same way, so the last street does not stop short of the site's edge.
   */
  const pinned = (side: 1 | -1, across: readonly number[]): number[][] => {
    const out: number[][] = [];
    /** Streets from a pinned one (at 0) out to the edge `width` away: each way of sharing it evenly. */
    const onward = (width: number): number[][] => {
      const ways: number[][] = width <= local.width / 2 + deepest ? [[]] : [];
      for (let n = 1; width / (n + 0.5) >= local.width + 2 * least; n++) {
        const pitch = width / (n + 0.5);
        if (pitch <= local.width + 2 * deepest) ways.push(Array.from({ length: n }, (_, k) => pitch * (k + 1)));
      }
      return ways.length ? ways : [[]];
    };
    for (const [x, y] of runsOn(side)) {
      const at = across.filter((u) => u > x && u < y).sort((p, q) => p - q);
      for (let i = 0; i < at.length; i++) for (let j = i; j < at.length; j++) {
        for (const lo of onward(at[i]! - x)) for (const hi of onward(y - at[j]!)) out.push([...lo.map((v) => at[i]! - v).reverse(), ...at.slice(i, j + 1), ...hi.map((v) => at[j]! + v)]);
      }
    }
    return out.slice(0, SEARCH.phases);
  };
  const legsFor = (side: 1 | -1, us: readonly number[]): Leg[] => {
    const n = rotatePt(pt(0, side), a);
    const out: Leg[] = [];
    for (const u of us) {
      const hit = crossAt(spineLocal, spineShape, u);
      const m = hit ? pt(-hit.dir.y * side, hit.dir.x * side) : null;
      // How far off square it meets the collector: the lots at the junction are less regular, so it costs like a turn.
      const skew = m ? Math.acos(Math.max(-1, Math.min(1, m.x * n.x + m.y * n.y))) : Infinity;
      // Off square by more than the junction allows: no side street here.
      if (!hit || skew > SEARCH.maxTurn) { out.push({ prefix: [], dir: n, turn: 0, court: null, leg: null }); continue; }
      const prefix = [hit.at];
      const fit = L.fitCourt(prefix, n, input.collector.width, maxLen);
      const court: Placed | null = fit ? { line: { id: 'K', points: fit.points, roadClass: local.roadClass, culDeSac: true }, shape: fit.points, width: local.width, bulb: fit.bulb, parent: 0, side, turn: skew } : null;
      out.push({ prefix, dir: n, turn: skew, court, leg: L.fitLeg(prefix, n, input.collector.width, maxLen) });
    }
    return out;
  };
  // Courts only (pair < 0), or neighbours joined into crescents starting with the first or second leg.
  const sideStreets = (legs: Leg[], pair: -1 | 0 | 1): Placed[] => {
    const out: Placed[] = [];
    for (let i = 0; i < legs.length; i++) {
      const A = legs[i]!, B = legs[i + 1];
      if (pair >= 0 && i % 2 === pair && B) {
        const loop = A.leg && B.leg ? L.fitLoop(A, B, input.collector.width) : null;
        if (loop) { out.push({ ...loop, parent: 0, side: 0, turn: A.turn + B.turn }); i++; continue; }
      }
      if (A.court) out.push(A.court);
    }
    // Beside further through streets, only side streets that leave them two rows of lots, and no jog across from them.
    if (main === 1) return out;
    const rest = L.placed.map((_, i) => i).filter((i) => i >= main), spacing = input.junctionSpacing ?? 0;
    return out.filter((c) => {
      const ends = [c.shape[0]!, ...(c.bulb ? [] : [c.shape[c.shape.length - 1]!])];
      return L.clear(c, 0, c.bulb ? rest : [0, ...rest]) && ends.every((e) => !junctionsOn(L, 0).some((j) => { const g = len(sub(j.at, e)); return g > LINED_UP && g < spacing && L.placed.findIndex((o) => o.shape.includes(j.at)) < main; }) && !(input.teesOnly && ends.some((e) => junctionsOn(L, 0).some((j) => len(sub(j.at, e)) <= LINED_UP))));
    });
  };
  const stationsOf = (ps: readonly Placed[]) => ps.flatMap((p) => [p.shape[0]!, ...(p.bulb ? [] : [p.shape[p.shape.length - 1]!])]).map((q) => crossAt(spineLocal, spineShape, rotatePt(q, -a).x)?.s ?? 0);
  // Each side's options, then the pair of them that serves most: junctions across the collector line up (a four-way
  // crossing) or sit the design spacing apart. With no spacing given, a short jog costs a lot depth of frontage. Choosing one side first and the other to suit
  // would leave the second side to jog or go without.
  interface Option { us: readonly number[]; pair: -1 | 0 | 1; net: number; stations: number[]; at: number[] }
  const base = L.unserved(), baseArea = totalArea(base);
  const none: Option = { us: [], pair: -1, net: 0, stations: [], at: [] };
  const optionsFor = (side: 1 | -1, ways: readonly (readonly number[])[]): Option[] => {
    const out: Option[] = [none];
    for (const us of ways) {
      const legs = legsFor(side, us);
      for (const pair of [-1, 0, 1] as const) {
        const streets = sideStreets(legs, pair);
        if (!streets.length) continue;
        const gain = baseArea - totalArea(difference(base, union(streets.flatMap((c) => L.servedBy(c)))));
        const net = gain - SEARCH.worth * input.lotDepth * streets.reduce((s, c) => s + lineLength(c.shape), 0) - SEARCH.turnCost * input.lotDepth ** 2 * streets.reduce((s, c) => s + (c.turn ?? 0), 0);
        if (net > 0) out.push({ us, pair, net, stations: stationsOf(streets), at: streets.flatMap((c) => [c.shape[0]!, ...(c.bulb ? [] : [c.shape[c.shape.length - 1]!])]).map((q) => rotatePt(q, -a).x) });
      }
    }
    return out;
  };
  const jogCost = (a: Option, b: Option) => b.stations.reduce((sum, s) => {
    const jog = Math.min(...a.stations.map((o) => Math.abs(o - s)), Infinity);
    return sum + (jog <= LINED_UP ? (input.teesOnly ? Infinity : SEARCH.crossing) : jog >= (input.junctionSpacing ?? input.collector.width / 2 + input.lotDepth) ? 0 : input.junctionSpacing ? Infinity : 1);
  }, 0) * input.lotDepth * input.lotDepth;
  const waysOn = (side: 1 | -1) => [...Array.from({ length: SEARCH.phases }, (_, k) => evenly((S * k) / SEARCH.phases)), ...shared(side)];
  let chosen = { a: none, b: none, net: 0 };
  const choose = (as: readonly Option[], bs: readonly Option[]) => {
    for (const a of as) for (const b of bs) {
      const net = a.net + b.net - jogCost(a, b);
      if (net > chosen.net + 1e-6) chosen = { a, b, net };
    }
  };
  choose(optionsFor(1, waysOn(1)), optionsFor(-1, waysOn(-1)));
  // Where streets line up across the main street, each side is shared out again round those of the other.
  if (!input.teesOnly) {
    choose([chosen.a], optionsFor(-1, pinned(-1, chosen.a.at)));
    choose(optionsFor(1, pinned(1, chosen.b.at)), [chosen.b]);
  }
  // Placed one side at a time, so the second is fitted clear of the first.
  for (const [side, o] of [[1, chosen.a], [-1, chosen.b]] as const) if (o !== none) for (const c of sideStreets(legsFor(side, o.us), o.pair)) L.push(c);

  if (finish) repair(L, spineShape, maxLen, input.junctionSpacing);
  return { layout: L, notes: col.notes };
}

/** Direction (radians) of the longest straight run of a street: side streets stand square to it. */
function longestRun(shape: readonly Pt[]): number {
  let best = { l: 0, a: 0 }, l = 0, a = 0;
  for (let i = 0; i + 1 < shape.length; i++) {
    const v = sub(shape[i + 1]!, shape[i]!), dir = Math.atan2(v.y, v.x);
    l = i && Math.abs(Math.sin(dir - a)) < 1e-3 ? l + len(v) : len(v);
    a = dir;
    if (l > best.l) best = { l, a };
  }
  return best.a;
}

/** Distance from a street's far end back to its first through street, along courts: how far its homes are down one way in and out. */
export function deadRun(L: Layout, i: number): number {
  let total = 0;
  for (let k = i; k >= 0 && L.placed[k]!.bulb && L.placed[k]!.parent >= 0;) {
    const p = L.placed[k]!, par = L.placed[p.parent]!;
    total += lineLength(p.shape);
    // The stretch of a parent court back from here is counted from its own start.
    if (par.bulb && par.parent >= 0) total -= lineLength(par.shape) - stationNear(par.shape, p.shape[0]!);
    k = p.parent;
  }
  return total;
}

/** Which side of a line a point is on: 1 left, -1 right (by the nearest segment). */
export function sideOf(line: readonly Pt[], p: Pt): 1 | -1 {
  let best = Infinity, sgn: 1 | -1 = 1;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const e = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (e < best) { best = e; sgn = dx * (p.y - a.y) - dy * (p.x - a.x) >= 0 ? 1 : -1; }
  }
  return sgn;
}

/** Junctions on a street: other streets' ends on its centreline, with the side each leaves to. */
export function junctionsOn(L: Layout, pi: number): { at: Pt; side: 1 | -1 }[] {
  const par = L.placed[pi]!;
  const out: { at: Pt; side: 1 | -1 }[] = [];
  L.placed.forEach((p, i) => {
    if (i === pi || p.shape.length < 2) return;
    const n = p.shape.length;
    const ends: [Pt, Pt][] = [[p.shape[0]!, p.shape[1]!], ...(p.bulb ? [] : [[p.shape[n - 1]!, p.shape[n - 2]!] as [Pt, Pt]])];
    for (const [e, next] of ends) if (distToLine(e, par.shape) < par.width / 2 + 1e-3) out.push({ at: e, side: sideOf(par.shape, next) });
  });
  return out;
}

/**
 * Would a junction at `at`, leaving to `side`, jog against one across the street: closer than
 * `spacing` to a junction on the other side without lining up with it? Junctions on the same side
 * are kept apart by the clearance check instead.
 */
export function jogsAt(L: Layout, pi: number, at: Pt, side: 1 | -1, spacing: number): boolean {
  if (!(spacing > 0)) return false;
  return junctionsOn(L, pi).some((j) => { const g = len(sub(j.at, at)); return j.side !== side && g > LINED_UP && g < spacing; });
}

/** Distance along a line to its point nearest `p`. */
function stationNear(line: readonly Pt[], p: Pt): number {
  let best = { d: Infinity, s: 0 }, run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const c = closestOnSegment(p, line[i]!, line[i + 1]!);
    if (c.dist < best.d) best = { d: c.dist, s: run + len(sub(c.pt, line[i]!)) };
    run += len(sub(line[i + 1]!, line[i]!));
  }
  return best.s;
}

/**
 * A straight street from `at` on street `pi` along `dir` to the next street it meets, near square to it, away from
 * other junctions there, with two rows of lots to every other street. Null when there is none.
 */
function linkFrom(L: Layout, pi: number, at: Pt, dir: Pt, spacing: number): { street: Placed; skew: number } | null {
  const { input } = L;
  let hit: { t: number; k: number; dir: Pt } | null = null;
  L.placed.forEach((o, k) => {
    for (let i = 0; i + 1 < o.shape.length; i++) {
      const a = o.shape[i]!, e = sub(o.shape[i + 1]!, a), den = dir.x * e.y - dir.y * e.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - at.x) * e.y - (a.y - at.y) * e.x) / den, u = ((a.x - at.x) * dir.y - (a.y - at.y) * dir.x) / den;
      if (t > L.placed[pi]!.width && u >= 0 && u <= 1 && (!hit || t < hit.t)) hit = { t, k, dir: unit(e) };
    }
  });
  const h = hit as { t: number; k: number; dir: Pt } | null;
  if (!h) return null;
  const far = L.placed[h.k]!, end = add(at, dir, h.t);
  if (Math.abs(h.dir.x * dir.x + h.dir.y * dir.y) > Math.sin(SEARCH.linkSkew) || h.t < L.gap) return null;
  if (far.bulb && len(sub(end, far.bulb)) < input.bulbRadius + input.lotDepth) return null;
  if (crossesRing(at, end, input.site)) return null;
  const from = lineLength(far.shape), s = stationNear(far.shape, end);
  if (Math.min(s, from - s) < input.lotDepth && far.parent < 0) return null;
  const side = sideOf(far.shape, at);
  if (junctionsOn(L, h.k).some((j) => { const g = len(sub(j.at, end)); return g < spacing && !(g <= LINED_UP && j.side !== side && !input.teesOnly); })) return null;
  const mid = add(at, dir, h.t / 2), half = (a: Pt): Placed => ({ line: { id: 'X', points: [at, end], roadClass: input.local.roadClass }, shape: [a, mid], width: input.local.width, bulb: null, parent: pi, side: 0 });
  // Each half is measured from the street it leaves; across from there it must stand clear of every other street.
  if (!L.clear(half(at), pi, [h.k]) || !L.clear(half(end), h.k, [pi])) return null;
  return { street: { ...half(at), shape: [at, end] }, skew: Math.asin(Math.min(1, Math.abs(h.dir.x * dir.x + h.dir.y * dir.y))) };
}

export interface RepairOptions {
  /** A court nothing leads off may give up its place to one that reaches more land. */
  swaps?: boolean;
  /** Try short courts too (SEARCH.shortGap). */
  short?: boolean;
  /** A court being moved (reseat): not put back where it was. */
  ban?: Placed;
}

/** Add streets one at a time where land is left that no street reaches. */
export function repair(L: Layout, spineShape: readonly Pt[], maxLen: number, junctionSpacing = 0, { swaps = false, short = false, ban }: RepairOptions = {}) {
  const banDir = ban ? unit(sub(ban.shape[1]!, ban.shape[0]!)) : null;
  const { input } = L;
  // Junctions across a street line up (a four-way crossing) or sit at least `junctionSpacing` apart, a design spacing.
  const jogs = (pi: number, at: Pt, dir: Pt) => jogsAt(L, pi, at, sideOf(L.placed[pi]!.shape, add(at, dir, 1)), junctionSpacing);
  const d = input.lotDepth, local = input.local;
  const worth = SEARCH.worth * d;
  for (let round = 0; round < SEARCH.maxRepairs; round++) {
    const unserved = L.unserved().filter((p) => polygonArea(p) >= SEARCH.minPiece * d * d);
    if (!unserved.length) return;
    let best: { net: number; add: Placed[]; drop: number[] } | null = null;
    const consider = (add: Placed[], drop: number[], cost = 0) => {
      const before = totalArea(L.unserved());
      let gain: number;
      if (drop.length) {
        const keep = L.placed.filter((_, i) => !drop.includes(i));
        gain = before - totalArea(L.uncovered(union([...keep, ...add].flatMap((p) => L.servedBy(p)))));
      } else {
        gain = totalArea(intersection(L.unserved(), union(add.flatMap((p) => L.servedBy(p)))));
      }
      const extra = add.reduce((s, p) => s + lineLength(p.shape), 0) - drop.reduce((s, i) => s + lineLength(L.placed[i]!.shape), 0);
      const net = gain - worth * extra - cost;
      if (net > 0 && (!best || net > best.net + 1e-6)) best = { net, add, drop };
    };

    // Courts another court alone keeps out, tried in its place below where nothing else gains.
    const kept: { c: Placed; pi: number }[] = [];
    for (const piece of unserved) {
      const target = labelPoint(piece);
      // Courts off any street, from the stations nearest the piece, aimed square to it or at the piece.
      L.placed.forEach((par, pi) => {
        const shape = par.shape;
        const total = lineLength(shape);
        let near = 0, nd = Infinity;
        for (let s = 0; s <= total; s += SEARCH.sample) { const q = alongLine(shape, s).at, dd = len(sub(q, target)); if (dd < nd) { nd = dd; near = s; } }
        if (nd > maxLen + par.width) return;
        // Off a court, keep clear of its own turning circle.
        const limit = par.bulb ? total - input.bulbRadius - local.width / 2 - d : total;
        // The stations near the piece, and the places exactly across from a junction, so a crossing can line up.
        const at8 = Array.from({ length: 17 }, (_, k) => near + ((k - 8) * L.gap) / 8);
        const facing = junctionsOn(L, pi).map((j) => stationNear(shape, j.at)).filter((s) => Math.abs(s - near) <= L.gap);
        // A court off a court is only as long as the whole way in allows.
        const inFar = par.bulb && par.parent >= 0 ? deadRun(L, pi) - total : 0;
        for (const s of [...at8, ...facing]) {
          if (s < par.width / 2 + d && pi !== 0) continue;
          if (s < 0 || s > limit) continue;
          const { at, dir } = alongLine(shape, s);
          const toward = unit(sub(target, at));
          const side = dir.x * toward.y - dir.y * toward.x >= 0 ? 1 : -1;
          const square = pt(-dir.y * side, dir.x * side);
          for (const n of [square, toward]) {
            if (n.x * square.x + n.y * square.y < Math.cos(SEARCH.maxTurn)) continue; // keep junctions near square
            if (jogs(pi, at, n)) continue;
            // A four-way crossing costs, so a T junction is taken where one serves the land as well.
            const facingOne = junctionsOn(L, pi).some((j) => len(sub(j.at, at)) <= LINED_UP);
            if (facingOne && input.teesOnly) continue;
            const cross = facingOne ? SEARCH.crossing * d * d : 0;
            // A street on to the next street across serves both sides and gives a second way out.
            const link = n.x * square.x + n.y * square.y >= Math.cos(SEARCH.linkSkew) ? linkFrom(L, pi, at, n, junctionSpacing) : null;
            // Off square it leaves wedge lots at both ends, so it costs like a turn.
            if (link) consider([link.street], [], cross + SEARCH.turnCost * d * d * (link.skew + Math.acos(Math.min(1, n.x * square.x + n.y * square.y))));
            if (ban && banDir && len(sub(at, ban.shape[0]!)) < L.gap / 2 && n.x * banDir.x + n.y * banDir.y > Math.cos(SEARCH.maxTurn)) continue;
            const most = par.bulb && par.parent >= 0 ? maxLen - inFar - s : maxLen;
            const shortest = par.width / 2 + Math.max(2 * input.bulbRadius, local.width) + SEARCH.shortGap * d;
            // Land too deep for one row of lots and too shallow for a full court takes a short one.
            for (const cap of short && input.bulbRadius > 0 && shortest < most ? [most, shortest] : [most]) {
              const fit = L.fitCourt([at], n, par.width, cap);
              if (!fit) continue;
              const c: Placed = { line: { id: 'K', points: fit.points, roadClass: local.roadClass, culDeSac: true }, shape: fit.points, width: local.width, bulb: fit.bulb, parent: pi, side: 0, ...(short && fit.length <= shortest + 1e-6 ? { short: true } : {}) };
              // It saves too little to be worth a street past the ruleset's grade limit.
              if (c.short && overGrade([c], input.ground) > 0) continue;
              if (L.clear(c, pi)) consider([c], [], cross);
              else if (swaps && !cross) kept.push({ c, pi });
            }
          }
        }
      });
    }
    // Two courts off the same street joined into a crescent, where that reaches land their turning circles do not.
    for (let i = 1; i < L.placed.length; i++) for (let j = i + 1; j < L.placed.length; j++) {
      const p = L.placed[i]!, q = L.placed[j]!;
      if (!p.bulb || !q.bulb || p.parent !== q.parent) continue;
      // Courts on opposite sides of their street (a four-way crossing) cannot be joined.
      const apart = len(sub(p.shape[0]!, q.shape[0]!));
      if (apart > 2 * L.gap || apart < local.width) continue;
      const cp = sub(p.shape[1]!, p.shape[0]!), cq = sub(q.shape[1]!, q.shape[0]!);
      if (cp.x * cq.x + cp.y * cq.y <= 0) continue;
      const radius = Math.max(local.minRadius, len(sub(p.shape[0]!, q.shape[0]!)) / 2);
      const pts = [p.shape[0]!, p.shape[1]!, q.shape[1]!, q.shape[0]!];
      const shape = filletPolyline(pts, radius);
      if (!shape.slice(1, -1).every((x) => inside(input.site, x, d + local.width / 2 - d * SEARCH.squeeze))) continue;
      // The block inside has a street all round it, so it holds two rows of lots or the loop is no use.
      if (!offset([{ outer: shape, holes: [] }], -(local.width / 2 + d * (1 - SEARCH.squeeze))).length) continue;
      const c: Placed = { line: { id: 'X', points: pts, roadClass: local.roadClass, corner: radius }, shape, width: local.width, bulb: null, parent: p.parent, side: 0 };
      // A crescent's two ends both meet the parent, so check clearance against the others only.
      const others = L.placed.map((_, k) => k).filter((k) => k === i || k === j || k === p.parent);
      if (!L.clear({ ...c, shape: shape.slice(0, Math.ceil(shape.length / 2)) }, p.parent, others) || !L.clear({ ...c, shape: shape.slice(Math.floor(shape.length / 2)).reverse() }, p.parent, others)) continue;
      consider([c], [i, j]);
    }
    // A court put in early can keep out one that serves more land: it gives up its place, and the land it leaves is
    // looked at again next round. Only a court nothing leads off.
    // Taking a court out only leaves more land unserved, so a swap is worth at most what the new court adds, less its
    // extra length: the most promising are tried first, and those that cannot beat the best found are not measured.
    if (!best && kept.length) {
      const leaves = L.placed.map((_, j) => j).filter((j) => j > 0 && L.placed[j]!.bulb && !L.placed.some((p) => p.parent === j));
      const most = kept.map((k) => ({ ...k, adds: totalArea(intersection(L.unserved(), union(L.servedBy(k.c)))) - worth * lineLength(k.c.shape) }))
        .flatMap((k) => leaves.filter((j) => j !== k.pi).map((j) => ({ ...k, j, most: k.adds + worth * lineLength(L.placed[j]!.shape) }))).filter((k) => k.most > 0).sort((a, b) => b.most - a.most);
      for (const { c, pi, j, most: top } of most) {
        if (top <= ((best as { net: number } | null)?.net ?? 0)) break;
        if (L.clear(c, pi, [j])) consider([{ ...c, parent: pi > j ? pi - 1 : pi }], [j]);
      }
    }
    if (!best) return;
    const b: { add: Placed[]; drop: number[] } = best;
    if (b.drop.length) L.remove(b.drop);
    for (const p of b.add) L.push(p);
  }
}

/**
 * Courts are added one at a time, each the best on its own, so an early one can keep out two that serve more between
 * them. Each court nothing leads off is taken out in turn and the land filled again without it; the result is kept where
 * `worth` of the whole network is higher, less land is left out of reach and no more street is past its grade limit. One pass, in the order they were added.
 */
export function reseat(L: Layout, worth: (L: Layout) => number, spineShape: readonly Pt[], maxLen: number, junctionSpacing: number): void {
  let now: number | null = null;
  // A layout copies its streets when one is taken out, so a court is known by its line of points, which is kept.
  for (const shape of L.placed.filter((p) => p.bulb && p.line.id === 'K').map((p) => p.shape)) {
    const i = L.placed.findIndex((p) => p.shape === shape);
    if (i < 0 || L.placed.some((p) => p.parent === i)) continue;
    const T = L.copy(), was = L.placed[i]!;
    T.remove([i]);
    repair(T, spineShape, maxLen, junctionSpacing, { short: true, ban: was });
    if (totalArea(T.unserved()) >= totalArea(L.unserved()) || overGrade(T.placed, L.input.ground) > overGrade(L.placed, L.input.ground) + 1e-9) continue;
    now ??= worth(L);
    const then = worth(T);
    if (then <= now + 1e-6) continue;
    now = then;
    L.placed.length = 0;
    for (const p of T.placed) L.push(p);
  }
}
