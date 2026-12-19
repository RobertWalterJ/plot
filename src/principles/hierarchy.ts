/**
 * Street hierarchy and layout styles (SPEC 6.1, 6.3, 22.5, 22.6). One entry point,
 * `proposeStreetLayout`, lays out a site's streets in one of three styles:
 *
 * - `hierarchy` (curvilinear): through streets joining the access points first, then
 *   crescents on the parallel-band grid where land within a lot depth of a street is
 *   still unserved, then courts for what is left.
 * - `grid`: streets two lot depths apart one way and a block length apart the other,
 *   aligned to an orientation preference.
 * - `cluster`: the hierarchy around central greens and a landscape edge, so a larger
 *   share of the site is common open space; every green fronts a public street.
 *
 * Reserved park polygons (22.6), when given, are cut out of the site before the first
 * street is placed, and their edges count as frontage: a street is run along each park
 * edge that faces developable land, so lots face the park across it.
 *
 * Pure functions. Widths and the turning circle come from the ruleset through the
 * caller; lot depth, spacings and block length are design inputs; every other number
 * here is a search setting (named in HIERARCHY below), not a planning standard.
 */
import { bounds, difference, intersection, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, rotatePt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { Centreline } from '../generators/roads/index.ts';
import {
  add, alongLine, bendSpacing, bindAll, courtEndOf, densify, junctionsOn, collectorOffsets, crossesRing, distToLine, edgeDist, inside, Layout, longAxis, proposeCollector, layoutWithCollector, renumber, repair, SEARCH, spinePlaced, unit,
  type AccessPoint, type CurvilinearInput, type Placed, type Proposal,
} from './curvilinear.ts';
import { accessGate, isEntry, NETWORK } from './boundary.ts';

export type LayoutStyle = 'hierarchy' | 'grid' | 'cluster';

/** Grid style settings (SPEC 6.1). Design defaults, not standards. */
export interface GridStyle {
  /** Distance between cross streets, centreline to centreline (m): from the typology (a whole number of lots) via the caller. */
  blockLength: number;
  /** 'site': along the site's long axis (or the access points); 'east-west': within `tolerance` of east-west where that fits; a number: this bearing in degrees. */
  orientation: 'site' | 'east-west' | number;
  /** How far from east-west the 'east-west' preference may turn (degrees). */
  tolerance: number;
}

/** Cluster style settings (SPEC 22.5). Design defaults, not standards. */
export interface ClusterStyle {
  /** Share of the site held as common open space, greens and landscape edge together (0 to 1). */
  openSpaceShare: number;
  /** Share of that open space given to central greens; the rest is a landscape edge along the site boundary. */
  greenShare: number;
  /** Depth of a central green from the street it fronts, as a multiple of the lot depth. */
  greenDepth: number;
}

export interface StreetLayoutInput extends CurvilinearInput {
  style: LayoutStyle;
  /** Reserved park polygons (SPEC 22.6), cut out before streets; their edges are frontage. */
  reserved?: readonly Polygon[];
  /** Least distance along a street between two junctions on opposite sides that do not line up (m): a design spacing (rulesets/OPEN_QUESTIONS.md). */
  junctionSpacing: number;
  grid?: GridStyle;
  cluster?: ClusterStyle;
}

export interface StreetLayout extends Proposal {
  /** Open space the layout reserved (the input's reserved parks, plus greens and landscape edge in the cluster style). */
  openSpace: { polygon: Polygon; use: 'park' | 'landscape' }[];
  /** How many streets of each tier were placed. */
  tiers: { through: number; crescents: number; courts: number };
}

/** Search settings for the hierarchy. None is a planning standard. */
export const HIERARCHY = {
  /** Station step along a parent street when looking for crescent legs (m). */
  station: 4,
  /** Leg positions tried inward from each end of a run of good band, over one court spacing. */
  legTries: 4,
  /** A crescent is kept when it serves at least this share of a lot depth per metre of street (the hierarchy prefers crescents to courts, so less than SEARCH.worth). */
  crescentWorth: 0.35,
  /** Shortest run of band, between its legs, worth a crescent, in court spacings. */
  minRun: 1,
  /** Half-width of the moving average that smooths an edge-following band (m). */
  smoothing: 24,
  /** Band vertices closer than this to a straight line through their neighbours are dropped before rounding (m). */
  simplify: 0.5,
  /** Spacing of points along a band (m). */
  bandStep: 10,
  /** Band distances tried for a crescent, from two squeezed lot depths to two maximum depths. */
  bandDepths: 5,
  /** Most crescents placed off one side of one street in one tier. */
  perSide: 4,
  /** Collector alignments laid out in full. */
  collectorOptions: 4,
  /** Through-street connectors from further access points: longest, as a share of the site's long side. */
  connectorReach: 0.6,
  /** Metres of well-fitted frontage a metre of street must earn when two networks are compared. */
  frontageCost: 1,
} as const;

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);

/** Distance along a ray from `at` in direction `n` to the first edge of the polygon, or `cap`. */
function rayToEdge(site: Polygon, at: Pt, n: Pt, cap: number): number {
  let best = cap;
  for (const ring of [site.outer, ...site.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, e = sub(ring[(i + 1) % ring.length]!, a);
    const den = n.x * e.y - n.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - at.x) * e.y - (a.y - at.y) * e.x) / den;
    const u = ((a.x - at.x) * n.y - (a.y - at.y) * n.x) / den;
    if (t > 1e-6 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

/** A moving average over `half` samples each side. */
function smooth(xs: readonly number[], half: number): number[] {
  const h = Math.max(0, Math.round(half));
  return xs.map((_, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - h); k <= Math.min(xs.length - 1, i + h); k++) { s += xs[k]!; n++; } return s / n; });
}

/** Douglas-Peucker: drop vertices within `tol` of the line through their neighbours, so a band's corner is one vertex to round. */
export function simplify(points: readonly Pt[], tol: number): Pt[] {
  if (points.length < 3) return [...points];
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let far = -1, fd = tol;
    for (let k = i + 1; k < j; k++) { const e = distToLine(points[k]!, [points[i]!, points[j]!]); if (e > fd) { fd = e; far = k; } }
    if (far >= 0) { keep[far] = true; stack.push([i, far], [far, j]); }
  }
  return points.filter((_, k) => keep[k]);
}
const len = (v: Pt) => Math.hypot(v.x, v.y);

/** Distance along a ray to the first crossing of an open polyline, or `cap`. */
function rayToLine(line: readonly Pt[], at: Pt, n: Pt, cap: number): number {
  let best = cap;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, e = sub(line[i + 1]!, a);
    const den = n.x * e.y - n.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - at.x) * e.y - (a.y - at.y) * e.x) / den;
    const u = ((a.x - at.x) * n.y - (a.y - at.y) * n.x) / den;
    if (t > 1e-6 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

/**
 * Street frontage that faces land of a depth lots fit well, in metres: at stations along each
 * street, each side, the land straight out to the site edge should hold one row of lots, and the
 * land out to another street two rows back to back, each between a squeezed lot depth and the
 * deepest lot. Frontage inside another street's right-of-way (at a junction) does not count.
 * Lot fabric follows this more closely than the share of land a street reaches.
 */
export function goodFrontage(L: Layout): number {
  const { lotDepth: d } = L.input;
  const deep = Math.max(d, L.input.maxLotDepth ?? d);
  const lo = d * (1 - SEARCH.squeeze);
  const cap = 4 * deep;
  let total = 0;
  L.placed.forEach((p, i) => {
    const pts = densify(p.shape, HIERARCHY.station);
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k]!, b = pts[k + 1]!, step = len(sub(b, a));
      if (step < 1e-9) continue;
      const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (L.placed.some((o, j) => j !== i && distToLine(m, o.shape) < o.width / 2 + p.width / 2)) continue;
      const t = unit(sub(b, a));
      for (const side of [1, -1]) {
        const n = pt(-t.y * side, t.x * side);
        const from = add(m, n, p.width / 2);
        const edge = rayToEdge(L.input.site, from, n, cap);
        let street = cap, width = 0;
        L.placed.forEach((o, j) => { if (j === i) return; const r = rayToLine(o.shape, from, n, cap); if (r < street) { street = r; width = o.width; } });
        const ok = street < edge ? street - width / 2 >= 2 * lo && street - width / 2 <= 2 * deep : edge >= lo && edge <= deep;
        if (ok) total += step;
      }
    }
  });
  return total;
}

/** The site less the reserved parks: the largest remaining piece. */
function developable(site: Polygon, reserved: readonly Polygon[]): Polygon {
  if (!reserved.length) return site;
  const parts = difference([site], reserved).sort((a, b) => polygonArea(b) - polygonArea(a));
  return parts[0] ?? site;
}

/**
 * Lay out a site's streets in the chosen style. Returns centrelines with fresh ids,
 * the open space reserved, notes, and a count of streets per tier.
 */
export function proposeStreetLayout(input: StreetLayoutInput): StreetLayout {
  // No confirmed access point, no streets (SPEC 4.4): the proposer asks for one rather than inventing it.
  const gate = accessGate(input.accessPoints);
  if (gate) return { centrelines: [], notes: [gate], openSpace: (input.reserved ?? []).map((p) => ({ polygon: p, use: 'park' as const })), tiers: { through: 0, crescents: 0, courts: 0 } };
  if (input.style === 'grid') return proposeGridStyle(input);
  if (input.style === 'cluster') return proposeCluster(input);
  return proposeHierarchy(input);
}

/** Through streets, then crescents, then courts, on the site less any reserved parks. */
export function proposeHierarchy(input: StreetLayoutInput, extraReserve?: (L: Layout) => Polygon[]): StreetLayout {
  const reserved = [...(input.reserved ?? [])];
  const site = developable(input.site, reserved);
  const base: CurvilinearInput = { ...input, site };
  let best: { L: Layout; score: number; notes: string[]; tiers: StreetLayout['tiers']; open: Polygon[] } | null = null;
  for (const offsets of collectorOffsets({ ...base, bendSpacing: bendSpacing(base), bands: { maxLotDepth: Math.max(input.lotDepth, input.maxLotDepth ?? input.lotDepth) } }, HIERARCHY.collectorOptions)) {
    const col = proposeCollector({ site, collector: input.collector, bendSpacing: bendSpacing(base), sway: input.sway, offsets, accessPoints: input.accessPoints, court: courtEndOf(input) });
    const spine = col.centrelines[0];
    if (!spine) continue;
    let L = new Layout(base);
    L.push(spinePlaced(spine, input));
    const notes = [...col.notes];
    // Open space the style reserves once the through street is known (cluster greens), cut out like a reserved park.
    const more = extraReserve ? extraReserve(L) : [];
    if (more.length) {
      const next = new Layout({ ...base, site: developable(site, more) });
      for (const p of L.placed) next.push(p);
      L = next;
    }
    const through = 1 + throughConnectors(L, input.accessPoints ?? []);
    for (const park of [...reserved, ...more]) parkFrontage(L, park);
    const before = L.placed.length;
    crescentTiers(L, input);
    const crescents = L.placed.length - before;
    const k = L.placed.length;
    repair(L, L.placed[0]!.shape, 2 * input.courtLength, input.junctionSpacing);
    const courts = L.placed.slice(k).filter((p) => p.bulb).length;
    const score = L.score();
    if (!best || score < best.score - 1e-6) best = { L, score, notes, tiers: { through, crescents: crescents + L.placed.slice(k).filter((p) => !p.bulb).length, courts }, open: more };
  }
  // Where nothing is cut out, the through street with courts and crescents square to the long axis
  // competes: on some shapes (an L) the parallel bands leave land the courts reach. The two are
  // compared on frontage facing land lots fit, less the street length it costs.
  if (!reserved.length && !extraReserve) {
    const worth = (L: Layout) => goodFrontage(L) - HIERARCHY.frontageCost * L.length();
    let alt: { L: Layout; score: number; notes: string[] } | null = null;
    for (const offsets of collectorOffsets({ ...base, bendSpacing: bendSpacing(base) }, SEARCH.collectorOptions)) {
      const r = layoutWithCollector(base, offsets);
      if (!r) continue;
      const L = new Layout(base);
      for (const p of r.layout.placed) L.push(p);
      const score = L.score();
      if (!alt || score < alt.score - 1e-6) alt = { L, score, notes: r.notes };
    }
    if (alt && (!best || worth(alt.L) > worth(best.L) + 1e-6)) {
      const courts = alt.L.placed.filter((p) => p.bulb).length;
      best = { ...alt, tiers: { through: 1, crescents: alt.L.placed.length - 1 - courts, courts }, open: [] };
    }
  }
  const openSpace = [...reserved.map((p) => ({ polygon: p, use: 'park' as const }))];
  if (!best) {
    const col = proposeCollector({ site, collector: input.collector, bendSpacing: bendSpacing(base), sway: input.sway, accessPoints: input.accessPoints, court: courtEndOf(input) });
    const bound = bindAll(col.centrelines, base);
    return { centrelines: renumber(bound.centrelines), notes: [...col.notes, ...bound.notes], openSpace, tiers: { through: Math.min(1, bound.centrelines.length), crescents: 0, courts: 0 } };
  }
  // The network bound to the access points (SPEC 4.4): every entry point connected, ends on the boundary only there.
  const bound = bindAll(best.L.placed.map((p) => p.line), base);
  const centrelines = renumber(bound.centrelines);
  const notes = [...best.notes, ...bound.notes];
  if (centrelines.length === 1) notes.push('Only the through street fit: the site is too narrow for crescents or courts at this lot depth.');
  return { centrelines, notes, openSpace: [...openSpace, ...best.open.map((p) => ({ polygon: p, use: 'park' as const }))], tiers: best.tiers };
}

/**
 * Every other entry point (full movement, or right-in, right-out) gets a through-street
 * connector before the crescents are laid: a local street from the access point to the
 * nearest point on a street it reaches inside the site (SPEC 4.4). Returns how many were placed.
 */
function throughConnectors(L: Layout, access: readonly AccessPoint[]): number {
  const { input } = L;
  const spine = L.placed[0]!.shape;
  const ends = [spine[0]!, spine[spine.length - 1]!];
  let n = 0;
  for (const a of access.filter(isEntry)) {
    if (ends.some((e) => len(sub(e, a.at)) < NETWORK.atAccess)) continue;
    let bestHit: { at: Pt; pi: number; d: number } | null = null;
    L.placed.forEach((p, pi) => {
      const total = lineLength(p.shape);
      for (let s = 0; s <= total; s += SEARCH.sample) {
        const q = alongLine(p.shape, s).at, d = len(sub(q, a.at));
        if (bestHit && d >= bestHit.d) continue;
        if (crossesRing(add(a.at, unit(sub(q, a.at)), 1e-3), q, input.site)) continue;
        bestHit = { at: q, pi, d };
      }
    });
    const hit = bestHit as { at: Pt; pi: number; d: number } | null;
    if (!hit) continue;
    // Stored from the access point inward, as the binding step expects.
    L.push({ line: { id: 'T', points: [a.at, hit.at], roadClass: input.local.roadClass }, shape: [a.at, hit.at], width: input.local.width, bulb: null, parent: hit.pi, side: 0 });
    n++;
  }
  return n;
}

/**
 * A street along each reserved park edge that faces developable land and is not
 * already on a street, joined to the nearest street at both ends, so the park has
 * frontage and the lots across it face the park.
 */
function parkFrontage(L: Layout, park: Polygon) {
  const { input } = L;
  const w = input.local.width;
  const rows = union(L.placed.flatMap((p) => L.rowOf(p)));
  const ring = offset([park], w / 2)[0]?.outer;
  if (!ring) return;
  const dense: Pt[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, k = Math.max(1, Math.ceil(len(sub(b, a)) / SEARCH.sample));
    for (let j = 0; j < k; j++) dense.push(pt(a.x + ((b.x - a.x) * j) / k, a.y + ((b.y - a.y) * j) / k));
  }
  // Measured from the site edge, not from the park itself (a hole in the developable site).
  const ok = dense.map((q) => inside(input.site.outer, q, w / 2 + input.lotDepth * (1 - SEARCH.squeeze)) && !rows.some((r) => pointInPolygon(q, r)));
  if (ok.every(Boolean)) {
    // A park on its own: open the ring where it is nearest a street and join it there.
    let k0 = 0, bestD = Infinity, pi0 = 0;
    dense.forEach((q, k) => L.placed.forEach((p, pi) => { const d = distToLine(q, p.shape); if (d < bestD) { bestD = d; k0 = k; pi0 = pi; } }));
    const loop = [...dense.slice(k0), ...dense.slice(0, k0)];
    const mid = Math.floor(loop.length / 2);
    const foot = nearestOn(L.placed[pi0]!.shape, loop[0]!);
    const a: Placed = { line: { id: 'P', points: [foot, ...loop.slice(0, mid + 1)], roadClass: input.local.roadClass }, shape: [foot, ...loop.slice(0, mid + 1)], width: w, bulb: null, parent: pi0, side: 0 };
    const other = [loop[0]!, ...loop.slice(mid).reverse()];
    const b: Placed = { line: { id: 'P', points: other, roadClass: input.local.roadClass }, shape: other, width: w, bulb: null, parent: L.placed.length, side: 0 };
    L.push(a);
    L.push(b);
    return;
  }
  // Runs of the frontage ring that need a street: from one street to the next.
  const n = dense.length;
  const startAt = ok.findIndex((v, i) => !v && ok[(i + 1) % n]);
  if (startAt < 0) return;
  let run: Pt[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (startAt + k) % n;
    if (ok[i]) { run.push(dense[i]!); continue; }
    if (run.length * SEARCH.sample >= input.lotDepth) addRun(L, run);
    run = [];
  }
}

/** A run along a park edge as a street, joined at each end to the nearest street within reach. */
function addRun(L: Layout, run: Pt[]) {
  const { input } = L;
  const w = input.local.width;
  const join = (q: Pt) => {
    let best: { at: Pt; pi: number; d: number } | null = null;
    L.placed.forEach((p, pi) => { const at = nearestOn(p.shape, q), d = len(sub(at, q)); if (!best || d < best.d) best = { at, pi, d }; });
    const b = best as { at: Pt; pi: number; d: number } | null;
    return b && b.d <= 2 * w ? b : null;
  };
  const a = join(run[0]!), b = join(run[run.length - 1]!);
  if (!a) return;
  const pts = [a.at, ...run, ...(b ? [b.at] : [])];
  L.push({ line: { id: 'P', points: pts, roadClass: input.local.roadClass, ...(b ? {} : { culDeSac: true }) }, shape: pts, width: w, bulb: null, parent: a.pi, side: 0 });
}

/** Nearest point on a closed ring. */
function nearestOnRing(ring: readonly Pt[], p: Pt): Pt { return nearestOn([...ring, ring[0]!], p); }

function nearestOn(line: readonly Pt[], p: Pt): Pt {
  let best = line[0]!, d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const q = pt(a.x + t * dx, a.y + t * dy), e = len(sub(q, p));
    if (e < d) { d = e; best = q; }
  }
  return best;
}

/** A crescent's band: the far side, parallel to its parent. Kept on the Placed record for crescents off crescents. */
const bands = new WeakMap<Placed, { line: Pt[]; side: 1 | -1 }>();

/**
 * Crescents on the parallel-band grid: off each through street, each side, a street
 * that leaves it, runs parallel to it two lot depths (plus the right-of-ways) away and
 * returns, so the block between them holds two rows of lots back to back. Then, where
 * land is still unserved beyond a crescent's band, a crescent off that band, and so on.
 */
function crescentTiers(L: Layout, input: StreetLayoutInput) {
  const parents: { pi: number; line: Pt[]; sides: (1 | -1)[] }[] = [];
  L.placed.forEach((p, pi) => { if (!p.bulb && pi === 0) parents.push({ pi, line: p.shape, sides: [1, -1] }); });
  for (let tier = 0; tier < 3 && parents.length; tier++) {
    const next: typeof parents = [];
    for (const par of parents) {
      for (const side of par.sides) {
        for (const c of crescentsOff(L, par.pi, par.line, side, input)) {
          L.push(c.placed);
          bands.set(c.placed, { line: c.band, side });
          next.push({ pi: L.placed.length - 1, line: c.band, sides: [side] });
        }
      }
    }
    parents.length = 0;
    parents.push(...next);
  }
}

/**
 * Crescents off one side of a parent line. The band may sit at a few distances from the parent:
 * two lot depths squeezed a little, two target depths, or deeper up to two maximum depths, so the
 * land beyond the band is one row of lots to the site edge rather than a strip too deep for one
 * row and too shallow for another band. The best crescent (most land served for its length) is
 * taken, then the next, until none serves enough.
 */
function crescentsOff(L: Layout, pi: number, line: readonly Pt[], side: 1 | -1, input: StreetLayoutInput): { placed: Placed; band: Pt[] }[] {
  const par = L.placed[pi]!;
  const d = input.lotDepth, w = input.local.width;
  const max = Math.max(d, input.maxLotDepth ?? d);
  const total = lineLength(line);
  const behind = w / 2 + d * (1 - SEARCH.squeeze);
  const S = L.gap;
  const lo = 2 * d * (1 - SEARCH.squeeze), hi = 2 * max;
  const depths = Array.from({ length: HIERARCHY.bandDepths }, (_, k) => lo + ((hi - lo) * k) / Math.max(1, HIERARCHY.bandDepths - 1));
  const out: { placed: Placed; band: Pt[] }[] = [];
  const frame: { at: Pt; n: Pt }[] = [];
  for (let s = 0; s <= total; s += HIERARCHY.station) {
    const { at, dir } = alongLine(line, s);
    frame.push({ at, n: pt(-dir.y * side, dir.x * side) });
  }
  for (let round = 0; round < HIERARCHY.perSide; round++) {
    const across = junctionsOn(L, pi).filter((j) => j.side !== side).map((j) => j.at);
    const before = totalArea(L.unserved());
    let best: { net: number; placed: Placed; band: Pt[] } | null = null;
    // Fixed band distances, and one that follows the site edge (a lot depth in from it) within the same limits.
    const Bmin = par.width / 2 + lo + w / 2, Bmax = par.width / 2 + hi + w / 2;
    const toEdge = frame.map(({ at, n }) => rayToEdge(input.site, at, n, Bmax + w + 2 * max));
    const follow = smooth(toEdge.map((E) => Math.max(Bmin, Math.min(Bmax, E - w / 2 - d))), HIERARCHY.smoothing / HIERARCHY.station);
    const options: number[][] = [...depths.map((inner) => frame.map(() => par.width / 2 + inner + w / 2)), follow];
    for (const Bs of options) {
      const inner = Math.max(...Bs) - par.width / 2 - w / 2;
      const reach = inner / 2;
      let last: Pt | null = null;
      const stations = frame.map(({ at, n }, k) => {
        const B = Bs[k]!;
        const band = add(at, n, B);
        // A band that runs backwards (folded inside a tight bend of its parent) is not good.
        const back = last !== null && (band.x - last.x) * (frame[k]!.n.y * side) - (band.y - last.y) * (frame[k]!.n.x * side) < 0;
        last = band;
        // Good band: inside the site with a row of lots behind it, not folded back over its parent, and clear of other streets.
        const good = !back && inside(input.site, band, behind) && distToLine(band, line) > B - 1 && L.placed.every((o, i) => i === pi || distToLine(band, o.shape) >= o.width / 2 + w / 2 + 2 * d * (1 - SEARCH.squeeze));
        return { at, band, good, B };
      });
      const legOk = (k: number) => {
        const st = stations[k]!;
        // The leg's outer lots need room before the site edge; and junctions on the parent line up or sit apart.
        for (let t = par.width / 2 + d; t <= st.B; t += SEARCH.sample) if (edgeDist(input.site, add(st.at, unit(sub(st.band, st.at)), t)) < behind) return false;
        if (crossesRing(st.at, st.band, input.site)) return false;
        return across.every((e) => { const g = len(sub(e, st.at)); return g < w / 2 || g >= input.junctionSpacing; });
      };
      for (let i0 = 0; i0 < stations.length;) {
        if (!stations[i0]!.good) { i0++; continue; }
        let i1 = i0;
        while (i1 + 1 < stations.length && stations[i1 + 1]!.good) i1++;
        const run: [number, number] = [i0, i1];
        i0 = i1 + 1;
        if ((run[1] - run[0]) * HIERARCHY.station < HIERARCHY.minRun * S) continue;
        // Snap a leg to a junction across the parent where one is near, so the crossing is four-way.
        const snapped = (k: number) => {
          const near = across.find((e) => len(sub(e, stations[k]!.at)) < input.junctionSpacing);
          if (!near) return k;
          let bk = k, bd = Infinity;
          for (let j = run[0]; j <= run[1]; j++) { const g = len(sub(stations[j]!.at, near)); if (g < bd) { bd = g; bk = j; } }
          return bd < HIERARCHY.station ? bk : -1;
        };
        const step = Math.max(1, Math.round(S / HIERARCHY.legTries / HIERARCHY.station));
        for (let a = 0; a <= HIERARCHY.legTries; a++) for (let b = 0; b <= HIERARCHY.legTries; b++) {
          const k0 = snapped(run[0] + a * step), k1 = snapped(run[1] - b * step);
          if (k0 < 0 || k1 < 0 || k1 <= k0 || (k1 - k0) * HIERARCHY.station < HIERARCHY.minRun * S) continue;
          if (!legOk(k0) || !legOk(k1)) continue;
          const every = Math.max(1, Math.round(HIERARCHY.bandStep / HIERARCHY.station));
          const bandPts: Pt[] = [];
          for (let k = k0; k < k1; k += every) bandPts.push(stations[k]!.band);
          bandPts.push(stations[k1]!.band);
          const points = simplify([stations[k0]!.at, ...bandPts, stations[k1]!.at], HIERARCHY.simplify);
          const shape = filletPolyline(points, input.local.minRadius);
          const c: Placed = { line: { id: 'X', points, roadClass: input.local.roadClass, corner: input.local.minRadius }, shape, width: w, bulb: null, parent: pi, side, ...(reach > L.reach ? { reach } : {}) };
          const half = Math.ceil(shape.length / 2);
          if (!L.clear({ ...c, shape: shape.slice(0, half) }, pi, [pi]) || !L.clear({ ...c, shape: shape.slice(half - 1).reverse() }, pi, [pi])) continue;
          // Quick bound first: the land it could serve at most, before the exact measure.
          const reachable = totalArea(intersection(L.unserved(), L.servedBy({ ...c, reach: max })));
          const length = lineLength(shape);
          if (reachable - HIERARCHY.crescentWorth * d * length <= (best?.net ?? 0)) continue;
          L.push(c);
          const gain = before - totalArea(L.unserved());
          L.remove([L.placed.length - 1]);
          const net = gain - HIERARCHY.crescentWorth * d * length;
          // The band as drawn (rounded), where it runs at its full distance from the parent: crescents off it meet it on its centreline.
          const drawn = shape.filter((q) => distToLine(q, line) >= Math.min(...Bs.slice(k0, k1 + 1)) - 1);
          if (net > 0 && (!best || net > best.net + 1e-6)) best = { net, placed: c, band: drawn.length >= 2 ? drawn : bandPts };
        }
      }
    }
    if (!best) break;
    out.push({ placed: best.placed, band: best.band });
    L.push(best.placed);
  }
  // The caller places them; take back the pushes made here so it sees them in order.
  if (out.length) L.remove(out.map((o) => L.placed.indexOf(o.placed)));
  return out;
}

/* ------------------------------------------------------------------ grid style */

/** The grid's bearing (radians) for the orientation setting. */
export function gridBearing(site: Polygon, g: GridStyle, access?: readonly AccessPoint[]): number {
  if (typeof g.orientation === 'number') return (g.orientation * Math.PI) / 180;
  const full = (access ?? []).filter((a) => a.movement === 'full');
  const axis = full.length >= 2 ? Math.atan2(full[1]!.at.y - full[0]!.at.y, full[1]!.at.x - full[0]!.at.x) : longAxis(site.outer);
  if (g.orientation === 'site') return axis;
  // East-west: the long streets run within the tolerance of east-west; take the site's axis if it is already that close.
  const tol = (g.tolerance * Math.PI) / 180;
  const wrap = (x: number) => { let v = x % Math.PI; if (v > Math.PI / 2) v -= Math.PI; if (v < -Math.PI / 2) v += Math.PI; return v; };
  const off = wrap(axis);
  return Math.abs(off) <= tol ? off : Math.sign(off) * tol;
}

/**
 * The grid style: long streets two lot depths (plus the right-of-way) apart, cross
 * streets a block length apart, both clipped to the site less any reserved parks.
 * Each direction is phased through an access point on an edge that crosses it, or so
 * the edge rows are one lot deep. The grid stays inside the site (SPEC 4.4): a street
 * runs on to the boundary only at an access point; elsewhere it stops at the last
 * street it crosses, or, where the land beyond is deeper than one row of lots, runs on
 * and ends in a court (made by the binding step).
 */
export function proposeGridStyle(input: StreetLayoutInput): StreetLayout {
  const g = input.grid;
  const reserved = [...(input.reserved ?? [])];
  const site = developable(input.site, reserved);
  const openSpace = reserved.map((p) => ({ polygon: p, use: 'park' as const }));
  if (!g || !(g.blockLength > 0)) return { centrelines: [], notes: ['No block length is set for the grid.'], openSpace, tiers: { through: 0, crescents: 0, courts: 0 } };
  const a = gridBearing(site, g, input.accessPoints);
  const local = site.outer.map((p) => rotatePt(p, -a));
  const holes = site.holes.map((h) => h.map((p) => rotatePt(p, -a)));
  const bb = bounds(local);
  const d = input.lotDepth, w = input.local.width;
  const across = 2 * d + w;
  let along = g.blockLength;
  const localSite = polygon(local, holes);
  // Entry points in the grid frame, and the direction each one's boundary edge runs: a point on an edge running
  // along the long streets phases the cross streets, and one on an edge running across them the long streets.
  const acc = (input.accessPoints ?? []).filter(isEntry).sort((p, q) => Number(q.movement === 'full') - Number(p.movement === 'full')).map((x) => {
    const at = rotatePt(x.at, -a);
    let best = { d: Infinity, dir: pt(1, 0) };
    for (let i = 0; i < local.length; i++) {
      const p = local[i]!, q = local[(i + 1) % local.length]!, e = sub(q, p), l2 = e.x * e.x + e.y * e.y;
      const t = l2 ? Math.max(0, Math.min(1, ((at.x - p.x) * e.x + (at.y - p.y) * e.y) / l2)) : 0;
      const dd = len(sub(pt(p.x + e.x * t, p.y + e.y * t), at));
      if (dd < best.d) best = { d: dd, dir: unit(e) };
    }
    return { at, alongLong: Math.abs(best.dir.x) >= Math.SQRT1_2 };
  });
  const accY = acc.find((x) => !x.alongLong)?.at.y, accX = acc.find((x) => x.alongLong)?.at.x;
  const phase = (lo: number, hi: number, spacing: number, at: number | undefined) => {
    if (at !== undefined) return ((at - lo) % spacing + spacing) % spacing;
    const first = w / 2 + d;
    const span = hi - lo - 2 * first;
    if (span <= 0) return (hi - lo) / 2;
    const n = Math.floor(span / spacing + 1e-9);
    return first + (span - n * spacing) / 2;
  };
  const py = phase(bb.minY, bb.maxY, across, accY);
  // Where no access point phases the cross streets, the block length stretches or shrinks (to the nearest whole number
  // of blocks) so the outer cross streets sit one row of lots in from the ends: the grid stops at them (SPEC 4.4), and
  // a deeper end strip would be back land.
  const first = w / 2 + d, spanX = bb.maxX - bb.minX - 2 * first;
  if (accX === undefined && spanX > 0) along = spanX / Math.max(1, Math.round(spanX / along));
  const px = accX === undefined && spanX > 0 ? first : phase(bb.minX, bb.maxX, along, accX);
  // Pieces of each grid line inside the site, as [low, high] along the line, with the line's fixed coordinate.
  interface Piece { kind: 'long' | 'cross'; at: number; lo: number; hi: number; open: [boolean, boolean] }
  let pieces: Piece[] = [];
  const atAccess = (p: Pt) => acc.some((x) => len(sub(x.at, p)) < NETWORK.atAccess);
  const addPieces = (kind: Piece['kind'], p0: Pt, p1: Pt, at: number) => {
    for (const [u, v] of clipToPolygon(localSite, p0, p1)) {
      // A piece shorter than a lot depth plus the street, or hugging the edge (no row of lots each side), is left out.
      if (len(sub(v, u)) < d + w) continue;
      const mid = pt((u.x + v.x) / 2, (u.y + v.y) / 2);
      if (edgeDist(localSite, mid) < w / 2 + d * (1 - SEARCH.squeeze)) continue;
      const [lo, hi] = kind === 'long' ? [u.x, v.x] : [u.y, v.y];
      pieces.push({ kind, at, lo: Math.min(lo, hi), hi: Math.max(lo, hi), open: [atAccess(lo <= hi ? u : v), atAccess(lo <= hi ? v : u)] });
    }
  };
  for (let y = bb.minY + py; y < bb.maxY; y += across) addPieces('long', pt(bb.minX - 1, y), pt(bb.maxX + 1, y), y);
  for (let x = bb.minX + px; x < bb.maxX; x += along) addPieces('cross', pt(x, bb.minY - 1), pt(x, bb.maxY + 1), x);
  // Trim each piece back from the boundary to the last street it crosses, unless it meets an access point there or the
  // land beyond is deeper than one row of lots (then it runs on, and the binding step ends it in a court). Repeat, since
  // a trimmed or dropped piece changes what the others cross.
  // A stretch beyond the last crossing runs on only where it holds a court: its turning circle a lot depth in from the
  // boundary and its stem clear of the street it crosses.
  const R = input.bulbRadius;
  const holdsCourt = (k: Piece['kind']) => R + d + (k === 'long' ? w : input.collector.width) / 2 + Math.max(2 * R, w);
  for (let round = 0; round < 8; round++) {
    let changed = false;
    const next: Piece[] = [];
    for (const p of pieces) {
      const ts = pieces.filter((o) => o.kind !== p.kind && o.at >= p.lo - 1e-6 && o.at <= p.hi + 1e-6 && p.at >= o.lo - 1e-6 && p.at <= o.hi + 1e-6).map((o) => o.at).sort((x, y) => x - y);
      let lo = p.lo, hi = p.hi;
      if (!ts.length) {
        if (!p.open[0] && !p.open[1]) { changed = true; continue; }
      } else {
        if (!p.open[0] && ts[0]! - p.lo < holdsCourt(p.kind)) lo = ts[0]!;
        if (!p.open[1] && p.hi - ts[ts.length - 1]! < holdsCourt(p.kind)) hi = ts[ts.length - 1]!;
      }
      if (hi - lo < 1e-6) { changed = true; continue; }
      if (lo !== p.lo || hi !== p.hi) changed = true;
      next.push({ ...p, lo, hi });
    }
    pieces = next;
    if (!changed) break;
  }
  const through = longThroughAt(pieces, accY);
  const out: Centreline[] = pieces.map((p) => {
    const [u, v] = p.kind === 'long' ? [pt(p.lo, p.at), pt(p.hi, p.at)] : [pt(p.at, p.lo), pt(p.at, p.hi)];
    return { id: 'G', points: [rotatePt(u, a), rotatePt(v, a)], roadClass: p.kind === 'long' && p.at === through ? input.collector.roadClass : input.local.roadClass };
  });
  const bound = bindAll(out, input);
  const centrelines = bound.centrelines.map((c, i) => ({ ...c, id: c.futureConnection ? `F${i + 1}` : `G${i + 1}` }));
  const longs = centrelines.filter((c) => c.roadClass === input.collector.roadClass).length;
  return {
    centrelines,
    notes: centrelines.length ? bound.notes : ['No grid fits this site at this lot depth and block length.', ...bound.notes],
    openSpace,
    tiers: { through: longs, crescents: 0, courts: centrelines.filter((c) => c.culDeSac).length },
  };
}

/** The long grid line through the first access point that phases the long streets, else the middle one: the through street of the grid. */
function longThroughAt(pieces: readonly { kind: 'long' | 'cross'; at: number }[], accY: number | undefined): number | null {
  const ys = [...new Set(pieces.filter((p) => p.kind === 'long').map((p) => p.at))];
  if (!ys.length) return null;
  const target = accY ?? (Math.min(...ys) + Math.max(...ys)) / 2;
  return ys.sort((x, y) => Math.abs(x - target) - Math.abs(y - target))[0]!;
}

/** The pieces of segment p0-p1 inside a polygon (outside its holes). */
function clipToPolygon(poly: Polygon, p0: Pt, p1: Pt): [Pt, Pt][] {
  const dd = sub(p1, p0);
  const ts: number[] = [0, 1];
  for (const ring of [poly.outer, ...poly.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, e = sub(b, a);
    const den = dd.x * e.y - dd.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - p0.x) * e.y - (a.y - p0.y) * e.x) / den;
    const u = ((a.x - p0.x) * dd.y - (a.y - p0.y) * dd.x) / den;
    if (u >= 0 && u < 1 && t > 0 && t < 1) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const out: [Pt, Pt][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const m = (ts[i]! + ts[i + 1]!) / 2;
    if (ts[i + 1]! - ts[i]! < 1e-9 || !pointInPolygon(pt(p0.x + dd.x * m, p0.y + dd.y * m), poly)) continue;
    out.push([pt(p0.x + dd.x * ts[i]!, p0.y + dd.y * ts[i]!), pt(p0.x + dd.x * ts[i + 1]!, p0.y + dd.y * ts[i + 1]!)]);
  }
  return out;
}

/* --------------------------------------------------------------- cluster style */

/**
 * The cluster style: a landscape edge along the site boundary and central greens on
 * the through street are reserved first, then the hierarchy fills the rest. Each
 * green fronts the through street (public access, SPEC 22.1) and a crescent runs
 * round its other sides, so the lots across it face the green.
 */
export function proposeCluster(input: StreetLayoutInput): StreetLayout {
  const c = input.cluster;
  if (!c) return proposeHierarchy(input);
  const siteArea = polygonArea(input.site);
  const target = Math.max(0, c.openSpaceShare) * siteArea;
  const greenArea = target * Math.max(0, Math.min(1, c.greenShare));
  const edgeArea = target - greenArea;
  // The landscape edge: a strip along the boundary of the width that gives its share of the site.
  const edge = edgeArea > 0 ? edgeStrip(input.site, edgeArea) : { strip: [] as Polygon[], width: 0 };
  const inner = edge.strip.length ? difference([input.site], edge.strip).sort((x, y) => polygonArea(y) - polygonArea(x))[0] ?? input.site : input.site;
  // The hierarchy is laid inside the strip, with each access point carried in to the inner edge; the streets that end
  // there are then carried back out across the strip to the access point itself, and nowhere else (SPEC 4.4).
  const carried = (input.accessPoints ?? []).map((a) => ({ outer: a, inner: { ...a, at: nearestOnRing(inner.outer, a.at) } }));
  const res = proposeHierarchy({ ...input, site: inner, accessPoints: carried.map((c) => c.inner) }, (L) => (greenArea > 0 ? greensOn(L, greenArea, c.greenDepth * input.lotDepth) : []));
  const links: Pt[][] = [];
  const centrelines = res.centrelines.map((cl) => {
    const pts = [...cl.points];
    const out = (p: Pt) => carried.find((k) => len(sub(k.inner.at, p)) < NETWORK.atAccess && len(sub(k.inner.at, k.outer.at)) > 1e-6);
    const head = out(pts[0]!), tail = out(pts[pts.length - 1]!);
    if (head) { pts.unshift(head.outer.at); links.push([head.outer.at, head.inner.at]); }
    if (tail) { pts.push(tail.outer.at); links.push([tail.inner.at, tail.outer.at]); }
    return head || tail ? { ...cl, points: pts } : cl;
  });
  const widest = Math.max(input.collector.width, input.local.width);
  const strips = edge.strip.length ? difference(edge.strip, union(links.flatMap((l) => bufferOf(l, widest / 2)))) : [];
  return {
    ...res,
    centrelines,
    openSpace: [...res.openSpace, ...strips.flatMap(withoutHoles).filter((p) => polygonArea(p) > 1).map((p) => ({ polygon: p, use: 'landscape' as const }))],
  };
}

const bufferOf = (points: readonly Pt[], half: number) => {
  const out: Polygon[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!, u = unit(sub(b, a)), n = pt(-u.y * half, u.x * half);
    out.push(polygon([pt(a.x + n.x, a.y + n.y), pt(b.x + n.x, b.y + n.y), pt(b.x - n.x, b.y - n.y), pt(a.x - n.x, a.y - n.y)]));
  }
  return union(out);
};

/** A polygon with holes cut into pieces without (each piece is stored as one ring): split across each hole. */
function withoutHoles(p: Polygon): Polygon[] {
  if (!p.holes.length) return [p];
  const h = p.holes[0]!;
  const bb = bounds(p.outer);
  const cx = h.reduce((s, q) => s + q.x, 0) / h.length;
  const left = polygon([pt(bb.minX - 1, bb.minY - 1), pt(cx, bb.minY - 1), pt(cx, bb.maxY + 1), pt(bb.minX - 1, bb.maxY + 1)]);
  const right = polygon([pt(cx, bb.minY - 1), pt(bb.maxX + 1, bb.minY - 1), pt(bb.maxX + 1, bb.maxY + 1), pt(cx, bb.maxY + 1)]);
  return [...intersection([p], [left]), ...intersection([p], [right])].flatMap(withoutHoles);
}

/** A strip of the given area along the inside of the boundary. */
function edgeStrip(site: Polygon, area: number): { strip: Polygon[]; width: number } {
  let lo = 0, hi = Math.sqrt(polygonArea(site)) / 4;
  for (let k = 0; k < 30; k++) {
    const m = (lo + hi) / 2;
    const a = polygonArea(site) - totalArea(offset([site], -m));
    if (a < area) lo = m; else hi = m;
  }
  return { strip: difference([site], offset([site], -hi)), width: hi };
}

/**
 * Central greens beside the through street: one rectangle of `area` (two if the street
 * is long enough to want one on each side), its long side on the street line at the
 * street's middle, `depth` deep, on the side with more land.
 */
function greensOn(L: Layout, area: number, depth: number): Polygon[] {
  const spine = L.placed[0]!;
  const total = lineLength(spine.shape);
  const length = Math.min(total / 2, area / depth);
  const mid = total / 2;
  const half = spine.width / 2;
  const best: { side: 1 | -1; room: number }[] = ([1, -1] as const).map((side) => {
    const { at, dir } = alongLine(spine.shape, mid);
    const n = pt(-dir.y * side, dir.x * side);
    let room = 0;
    for (let t = half; t < half + 4 * depth; t += 2) { if (!inside(L.input.site, add(at, n, t), 0)) break; room = t; }
    return { side, room };
  }).sort((x, y) => y.room - x.room);
  const side = best[0]!.side;
  const pts: Pt[] = [];
  const steps = Math.max(2, Math.ceil(length / HIERARCHY.bandStep));
  for (let k = 0; k <= steps; k++) {
    const { at, dir } = alongLine(spine.shape, mid - length / 2 + (length * k) / steps);
    pts.push(add(at, pt(-dir.y * side, dir.x * side), half));
  }
  const far = [...pts].reverse().map((p, k) => {
    const { dir } = alongLine(spine.shape, mid + length / 2 - (length * k) / steps);
    return add(p, pt(-dir.y * side, dir.x * side), Math.min(depth, Math.max(0, best[0]!.room - half - L.input.lotDepth - L.input.local.width)));
  });
  const g = intersection([polygon([...pts, ...far])], [L.input.site]);
  return g.filter((p) => polygonArea(p) > 1);
}
