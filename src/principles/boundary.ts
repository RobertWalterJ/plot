/**
 * The street network bound to the user's access points (SPEC 4.4, 6.3). A generated street meets
 * the site boundary only at a confirmed access point; everywhere else the network is internal:
 * streets loop back to other streets or end in a court with its turning circle inside the site.
 *
 * `accessGate` says whether a proposal may start at all (it needs a confirmed point that carries traffic today;
 * a right-in, right-out point alone is allowed and flagged by the app, SPEC 4.4),
 * and `bindToAccess` is the last step of every layout style: it pulls any street end that reaches
 * the boundary away from it (into a court, or off the network), connects every confirmed access
 * point, adds the user's future connections as stubs, keeps junctions out of a throat where a
 * spacing is given, and drops pieces of street the network no longer reaches.
 *
 * Pure functions. Widths, the turning circle and the lot depth come in through the caller; the
 * tolerances named in NETWORK are drawing tolerances, not planning standards.
 */
import { lineLength, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { distanceToRing } from '../generators/roads/ends.ts';
import type { AccessPoint } from './curvilinear.ts';

/** Drawing tolerances. None is a planning standard. */
export const NETWORK = {
  /** A street end this close to the site boundary meets it (m): the road generator's snap distance. */
  boundary: 2,
  /** A street end this close to an access point is on it (m). */
  atAccess: 1,
  /** A street end this close to another street joins it (m): the road generator's snap distance. */
  join: 2,
  /** Step when pulling an end back from the boundary or sampling a street (m). */
  step: 1,
} as const;

/** The plain line the app shows when no street can be proposed for want of an access point. */
export const NO_ACCESS_NOTE = 'Set an access point first (Step 1, Access points): streets meet the site boundary only where you say traffic enters.';
/** The line shown when every confirmed point is a future connection: nothing carries traffic in today. */
export const NO_FULL_ACCESS_NOTE = 'Set an access point that carries traffic today: a future connection cannot be the only way in.';

/** Points that carry traffic in and out today (full movement and right-in, right-out). */
export const isEntry = (a: AccessPoint) => a.movement === 'full' || a.movement === 'right-in-right-out';

/** Null when a proposal may go ahead, else the reason it cannot. */
export function accessGate(points: readonly AccessPoint[] | undefined): string | null {
  const list = points ?? [];
  if (!list.length) return NO_ACCESS_NOTE;
  if (!list.some(isEntry)) return NO_FULL_ACCESS_NOTE;
  return null;
}

/** What the binding step needs to know about the streets it may reshape. */
export interface BindInput {
  site: Polygon;
  accessPoints: readonly AccessPoint[];
  /** Road class and right-of-way width of new connectors and stubs (the local class). */
  local: { roadClass: string; width: number };
  /** Right-of-way widths by road class, for clearance (m). */
  widthOf: (roadClass: string) => number;
  /** Design lot depth (m): a court end keeps this much land behind it. */
  lotDepth: number;
  /** Turning circle street line radius (m), or 0 when none is loaded. */
  bulbRadius: number;
}

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);

export const shapeOf = (c: Pick<Centreline, 'points' | 'corner'>): Pt[] => (c.corner && c.points.length >= 3 ? filletPolyline(c.points, c.corner) : [...c.points]);

const edgeDist = (site: Polygon, p: Pt) => Math.min(...[site.outer, ...site.holes].map((r) => distanceToRing(p, r)));

function pointInRing(p: Pt, r: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
const inSite = (site: Polygon, p: Pt) => pointInRing(p, site.outer) && !site.holes.some((h) => pointInRing(p, h));

function nearestOn(line: readonly Pt[], p: Pt): { at: Pt; d: number; s: number } {
  let best = { at: line[0]!, d: Infinity, s: 0 }, run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const q = pt(a.x + t * dx, a.y + t * dy), d = len(sub(q, p));
    if (d < best.d) best = { at: q, d, s: run + t * l };
    run += l;
  }
  return best;
}

/** Does segment a-b cross the boundary between its ends (touching at an end does not count)? */
function crossesBoundary(site: Polygon, a: Pt, b: Pt): boolean {
  const d = sub(b, a);
  for (const ring of [site.outer, ...site.holes]) for (let i = 0; i < ring.length; i++) {
    const c = ring[i]!, e = sub(ring[(i + 1) % ring.length]!, c);
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((c.x - a.x) * e.y - (c.y - a.y) * e.x) / den;
    const u = ((c.x - a.x) * d.y - (c.y - a.y) * d.x) / den;
    if (t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1) return true;
  }
  return false;
}

/** The polyline cut `back` metres short at one end. */
function cutEnd(points: readonly Pt[], back: number, end: 0 | 1): Pt[] {
  const p = end === 1 ? [...points] : [...points].reverse();
  let rest = back;
  for (let i = p.length - 1; i > 0; i--) {
    const a = p[i]!, b = p[i - 1]!, l = len(sub(a, b));
    if (rest < l) {
      const f = l > 0 ? rest / l : 0;
      const kept = [...p.slice(0, i), pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f)];
      return end === 1 ? kept : kept.reverse();
    }
    rest -= l;
  }
  return [];
}

/** The point `back` metres in from one end of a polyline. */
function inFrom(points: readonly Pt[], back: number, end: 0 | 1): Pt | null {
  const c = cutEnd(points, back, end);
  return c.length ? c[end === 1 ? c.length - 1 : 0]! : null;
}

/** Is an end of a street on the site boundary, and is it at an access point? */
const onBoundary = (site: Polygon, p: Pt) => edgeDist(site, p) < NETWORK.boundary;
const atPoint = (points: readonly AccessPoint[], p: Pt) => points.some((a) => len(sub(a.at, p)) < NETWORK.atAccess);

/**
 * Street ends on the site boundary that are not at a confirmed access point: what SPEC 4.4 rules out.
 * Used by the binding step and by tests.
 */
export function strayEnds(centrelines: readonly Pick<Centreline, 'id' | 'points'>[], site: Polygon, points: readonly AccessPoint[]): { id: string; at: Pt }[] {
  const out: { id: string; at: Pt }[] = [];
  for (const c of centrelines) for (const p of [c.points[0]!, c.points[c.points.length - 1]!]) if (onBoundary(site, p) && !atPoint(points, p)) out.push({ id: c.id, at: p });
  return out;
}

/** Which streets meet which: an end on another street, or a crossing in the middle. */
function adjacency(cs: readonly Centreline[]): number[][] {
  const shapes = cs.map(shapeOf);
  const adj = cs.map(() => [] as number[]);
  const link = (i: number, j: number) => { if (!adj[i]!.includes(j)) { adj[i]!.push(j); adj[j]!.push(i); } };
  for (let i = 0; i < cs.length; i++) for (let j = 0; j < cs.length; j++) {
    if (i === j) continue;
    const s = shapes[i]!;
    if ([s[0]!, s[s.length - 1]!].some((e) => nearestOn(shapes[j]!, e).d < NETWORK.join)) link(i, j);
    else if (j > i && polylinesCross(s, shapes[j]!)) link(i, j);
  }
  return adj;
}

function polylinesCross(a: readonly Pt[], b: readonly Pt[]): boolean {
  for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j + 1 < b.length; j++) {
    const p = a[i]!, r = sub(a[i + 1]!, p), q = b[j]!, s = sub(b[j + 1]!, q);
    const den = r.x * s.y - r.y * s.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / den, u = ((q.x - p.x) * r.y - (q.y - p.y) * r.x) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
  }
  return false;
}

/**
 * A court end for a street whose end `end` lies on the boundary away from any access point: the end
 * is pulled back along the street until it keeps a lot depth of land behind it and its turning circle,
 * with a lot depth round it, lies inside the site. Null when no such end leaves a usable stem.
 */
export function courtBack(points: readonly Pt[], end: 0 | 1, inp: Pick<BindInput, 'site' | 'lotDepth' | 'bulbRadius'>, minStem: number): Pt[] | null {
  const total = lineLength(points);
  const { lotDepth: d, bulbRadius: R, site } = inp;
  for (let back = NETWORK.step; total - back >= minStem; back += NETWORK.step) {
    const kept = cutEnd(points, back, end);
    if (kept.length < 2) return null;
    const tip = kept[end === 1 ? kept.length - 1 : 0]!;
    if (!inSite(site, tip) || edgeDist(site, tip) < d) continue;
    const centre = R > 0 ? inFrom(kept, R, end) : tip;
    if (!centre || edgeDist(site, centre) < R + d) continue;
    return kept;
  }
  return null;
}

/**
 * Bind a proposed network to the access points (SPEC 4.4). Returns the streets, with ends on the
 * boundary only at confirmed points, every entry point connected, the user's future connections as
 * stubs, and notes for anything the user should know (a throat or spacing that could not be kept).
 */
export function bindToAccess(input: readonly Centreline[], inp: BindInput): { centrelines: Centreline[]; notes: string[] } {
  const { site } = inp;
  // Each point snaps to the nearest point on the boundary, as the collector's ends do.
  const accessPoints = inp.accessPoints.map((a) => ({ ...a, at: nearestOnBoundary(site, a.at) }));
  const notes: string[] = [];
  const entries = accessPoints.filter(isEntry);
  const futures = accessPoints.filter((a) => a.movement === 'future-connection');
  let cs: Centreline[] = input.map((c) => ({ ...c, points: c.points.map((p) => pt(p.x, p.y)) }));

  // 1. Ends on the boundary away from an access point become courts, or the stretch is dropped.
  const minStem = (c: Centreline) => inp.widthOf(c.roadClass) / 2 + Math.max(2 * inp.bulbRadius, inp.local.width);
  const next: Centreline[] = [];
  for (const c of cs) {
    const stray = ([0, 1] as const).filter((end) => { const tip = c.points[end === 1 ? c.points.length - 1 : 0]!; return onBoundary(site, tip) && !atPoint(accessPoints, tip); });
    if (!stray.length) { next.push(c); continue; }
    // A rounded street that is cut is kept as its sampled shape, which already holds its curves.
    let pts: Pt[] | null = shapeOf(c);
    for (const end of stray) { pts = pts && courtBack(pts, end, inp, minStem(c)); }
    if (!pts || pts.length < 2) continue;
    // Corner 0: the sampled shape is kept as drawn.
    next.push({ ...c, points: pts, corner: 0, culDeSac: true });
  }
  cs = next;

  // 2. Every entry point is connected to the network: a street from the point to the nearest street it can reach inside the site.
  const connect = (a: AccessPoint, flag?: 'future') => {
    if (cs.some((c) => [c.points[0]!, c.points[c.points.length - 1]!].some((e) => len(sub(e, a.at)) < NETWORK.atAccess))) return;
    let best: { at: Pt; d: number } | null = null;
    for (const c of cs) {
      const s = shapeOf(c), total = lineLength(s);
      for (let k = 0; k <= total; k += NETWORK.step) {
        const q = alongAt(s, k), d = len(sub(q, a.at));
        if (d < NETWORK.atAccess) continue;
        if (best && d >= best.d) continue;
        if (crossesBoundary(site, a.at, q)) continue;
        best = { at: q, d };
      }
    }
    const id = flag ? 'F' : 'A';
    if (best) {
      cs.push({ id, points: [a.at, best.at], roadClass: inp.local.roadClass, ...(flag ? { futureConnection: true } : {}) });
      return;
    }
    if (flag) return;
    // No street to join: a court straight in from the point.
    const stem = courtIn(a.at, inp);
    if (stem) cs.push({ id, points: stem, roadClass: inp.local.roadClass, culDeSac: true });
    else notes.push(`Access point ${label(a, accessPoints)} could not be connected: Plot found no street from there that fits inside the site.`);
  };
  for (const a of entries) connect(a);

  // 3. Junctions kept out of each access point's throat where the point sets a spacing.
  for (const a of entries) {
    if (!(a.minSpacing && a.minSpacing > 0)) continue;
    const own = cs.findIndex((c) => [c.points[0]!, c.points[c.points.length - 1]!].some((e) => len(sub(e, a.at)) < NETWORK.atAccess));
    if (own < 0) continue;
    const ownShape = shapeOf(cs[own]!);
    const fromStart = len(sub(ownShape[0]!, a.at)) < NETWORK.atAccess;
    const total = lineLength(ownShape);
    const stationOf = (p: Pt) => { const s = nearestOn(ownShape, p).s; return fromStart ? s : total - s; };
    const drop: number[] = [];
    cs.forEach((c, i) => {
      if (i === own || atPoint(entries, c.points[0]!) || atPoint(entries, c.points[c.points.length - 1]!)) return;
      const ends = [c.points[0]!, c.points[c.points.length - 1]!].filter((e) => nearestOn(ownShape, e).d < NETWORK.join);
      if (ends.some((e) => stationOf(e) < a.minSpacing!)) drop.push(i);
    });
    if (drop.length) {
      cs = cs.filter((_, i) => !drop.includes(i));
      notes.push(`Access point ${label(a, accessPoints)}: ${drop.length === 1 ? 'one street was' : `${drop.length} streets were`} left out to keep junctions ${a.minSpacing} m from the access.`);
    }
    // The connector's own far end is the first junction: report it when it is too close.
    const conn = cs.find((c) => len(sub(c.points[0]!, a.at)) < NETWORK.atAccess && c.id === 'A');
    if (conn && lineLength(conn.points) < a.minSpacing) notes.push(`Access point ${label(a, accessPoints)}: the first junction is ${Math.round(lineLength(conn.points))} m in, under the ${a.minSpacing} m spacing set.`);
  }

  // 4. One network: the piece that reaches the most entry points (then the longest) is kept, and any entry point it
  // does not reach gets a street joining it, so a street left hanging from an access point does not count.
  cs = mainPiece(cs, entries);
  for (const a of entries) connect(a);

  // 5. Future connections the user set: a stub from the network to the boundary there.
  for (const f of futures) connect(f, 'future');

  // 6. Spacing between access points, where a point sets one. The points are the user's: reported, not moved.
  for (let i = 0; i < accessPoints.length; i++) for (let j = i + 1; j < accessPoints.length; j++) {
    const a = accessPoints[i]!, b = accessPoints[j]!, need = Math.max(a.minSpacing ?? 0, b.minSpacing ?? 0);
    const gap = len(sub(a.at, b.at));
    if (need > 0 && gap < need) notes.push(`Access points ${i + 1} and ${j + 1} are ${Math.round(gap)} m apart, under the ${need} m spacing set.`);
  }
  return { centrelines: cs, notes };
}

const label = (a: AccessPoint, all: readonly AccessPoint[]) => String(all.indexOf(a) + 1);

function nearestOnBoundary(site: Polygon, p: Pt): Pt {
  let best = { at: p, d: Infinity };
  for (const r of [site.outer, ...site.holes]) { const q = nearestOn([...r, r[0]!], p); if (q.d < best.d) best = { at: q.at, d: q.d }; }
  return best.at;
}

function alongAt(line: readonly Pt[], s: number): Pt {
  let rest = s;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, l = len(sub(b, a));
    if (rest <= l) { const f = l > 0 ? rest / l : 0; return pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f); }
    rest -= l;
  }
  return line[line.length - 1]!;
}

/** How many separate pieces the network falls into (1 when every street is joined to the rest). Used by tests. */
export function networkPieces(cs: readonly Centreline[]): number {
  const adj = adjacency(cs);
  const seen = new Set<number>();
  let n = 0;
  for (let s = 0; s < cs.length; s++) {
    if (seen.has(s)) continue;
    n++;
    const stack = [s];
    while (stack.length) { const i = stack.pop()!; if (seen.has(i)) continue; seen.add(i); stack.push(...adj[i]!); }
  }
  return n;
}

/** The connected piece of the network that reaches the most entry points, then the longest. */
function mainPiece(cs: Centreline[], entries: readonly AccessPoint[]): Centreline[] {
  const adj = adjacency(cs);
  const seen = new Set<number>();
  let best: { idx: number[]; reach: number; length: number } | null = null;
  for (let s = 0; s < cs.length; s++) {
    if (seen.has(s)) continue;
    const idx: number[] = [];
    const stack = [s];
    while (stack.length) { const i = stack.pop()!; if (seen.has(i)) continue; seen.add(i); idx.push(i); stack.push(...adj[i]!); }
    const reach = entries.filter((a) => idx.some((i) => atPoint([a], cs[i]!.points[0]!) || atPoint([a], cs[i]!.points[cs[i]!.points.length - 1]!))).length;
    const length = idx.reduce((t, i) => t + lineLength(shapeOf(cs[i]!)), 0);
    if (!best || reach > best.reach || (reach === best.reach && length > best.length + 1e-6)) best = { idx, reach, length };
  }
  return best ? cs.filter((_, i) => best!.idx.includes(i)) : [];
}

/** A court straight into the site from a boundary point, square to the boundary, or null. */
function courtIn(at: Pt, inp: BindInput): Pt[] | null {
  const { site, lotDepth: d, bulbRadius: R } = inp;
  // Inward normal: the direction from the point that gets furthest from the edge soonest.
  let best: { dir: Pt; gain: number } | null = null;
  for (let k = 0; k < 72; k++) {
    const a = (k * Math.PI) / 36, dir = pt(Math.cos(a), Math.sin(a));
    const q = pt(at.x + dir.x * d, at.y + dir.y * d);
    if (!inSite(site, q)) continue;
    const gain = edgeDist(site, q);
    if (!best || gain > best.gain) best = { dir, gain };
  }
  if (!best) return null;
  let out: Pt[] | null = null;
  for (let L = inp.local.width + 2 * R; L <= 8 * d; L += NETWORK.step) {
    const tip = pt(at.x + best.dir.x * L, at.y + best.dir.y * L), centre = pt(tip.x - best.dir.x * R, tip.y - best.dir.y * R);
    if (!inSite(site, tip) || crossesBoundary(site, at, tip)) break;
    if (edgeDist(site, tip) >= d && edgeDist(site, centre) >= R + d) { out = [at, tip]; break; }
  }
  return out;
}
