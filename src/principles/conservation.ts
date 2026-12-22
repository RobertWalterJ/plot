/**
 * The cluster style as a conservation subdivision (SPEC 6.3, 22.5). Compact development
 * nodes are placed where the access points bring traffic in; the rest of the site is kept
 * as numbered conservation blocks.
 *
 * - A through street joins the entry points (a court street from the only one). It runs
 *   straight, so the nodes along it stay square.
 * - A node grows from its access point along that street: a comb of courts square to it,
 *   one each side at each station, two lot depths plus a local right-of-way apart, so the
 *   lots of neighbouring courts meet back to back and the node reads as one compact block.
 *   Lots line the through street along the node. With one access point the street ends
 *   in a turning circle just past the node.
 * - Nodes grow, the smaller first, until they hold `1 - openSpaceShare` of the land, or no
 *   court fits. They keep `featureSetback` lot depths off natural features (reserved open
 *   space and the survey's respected regions), which are kept whole.
 * - Every node edge away from a street is the back of a lot depth, so lots back onto the
 *   conservation land and no thin band of green is left behind them: open space narrower
 *   than half a lot depth goes to the node.
 * - Each conservation block needs public access (SPEC 22.1): street frontage of at
 *   least the access width, or else a trailhead, a gap of that width between the lots at
 *   the nearest turning circle, opening the block onto the court.
 *
 * Pure. Widths and the turning circle come from the caller's ruleset; lot depth, spacing,
 * share, setback and access width are design inputs; the other numbers are drawing
 * tolerances named below.
 */
import { difference, intersection, lineLength, offset, offsetRound, pointInPolygon, polygon, polygonArea, pt, totalArea, union, bounds, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { circlePolygon } from '../generators/roads/ends.ts';
import { sharedBoundary } from '../generators/parks/access.ts';
import { alongLine, bendSpacing, bindAll, courtEndOf, crossesRing, proposeCollector, renumber, type AccessPoint } from './curvilinear.ts';
import { isEntry, NETWORK } from './boundary.ts';
import { mainStreets } from './mainStreets.ts';
import type { StreetLayout, StreetLayoutInput } from './hierarchy.ts';

/** Drawing tolerances, not standards. */
const TOL = {
  /** A node that pokes outside the land it may use by less than this is taken to fit (m2). */
  fit: 1,
  /** Pieces of open space smaller than this are dropped from the list (m2). */
  speck: 1,
  /** Overlap that keeps a strip clear of the open space it is cut from (m). */
  join: 0.01,
  /** Radius inside corners of a node are measured at (m). */
  step: 2,
  /** Share of a square inside corner taken as none. */
  noStep: 0.25,
  /** Court lengths are tried down from the longest in this many steps. */
  lengthSteps: 12,
  /** Half the width of a gap between courts that is closed, in lot depths; with blocks on the street the courts beside one another differ more in length. */
  close: 0.25,
  closeBeside: 0.35,
  /** Half the depth, in lot depths, under which land beside the street holds no row of lots. */
  shallow: 0.4,
  /** Width of the cut that separates conservation blocks across a street, as a share of its half width. */
  cut: 0.5,
};

interface Court { line: Centreline; land: Polygon[]; bulb: Pt; dir: Pt }

const add = (a: Pt, d: Pt, t: number) => pt(a.x + d.x * t, a.y + d.y * t);
const len = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** A band of `half` either side of a polyline (butt ends). */
function band(points: readonly Pt[], half: number): Polygon[] {
  const out: Polygon[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!, l = len(a, b);
    if (l < 1e-9) continue;
    const n = pt((-(b.y - a.y) / l) * half, ((b.x - a.x) / l) * half);
    out.push(polygon([pt(a.x + n.x, a.y + n.y), pt(b.x + n.x, b.y + n.y), pt(b.x - n.x, b.y - n.y), pt(a.x - n.x, a.y - n.y)]));
  }
  return union(out);
}

/** The part of a polyline from station s0 to s1. */
function slice(points: readonly Pt[], s0: number, s1: number): Pt[] {
  const out: Pt[] = [alongLine(points, s0).at];
  let run = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    run += len(points[i]!, points[i + 1]!);
    if (run > s0 && run < s1) out.push(points[i + 1]!);
  }
  out.push(alongLine(points, s1).at);
  return out;
}

/** A polygon with holes cut into pieces without (each piece is stored as one ring): split across each hole. */
export function withoutHoles(p: Polygon): Polygon[] {
  if (!p.holes.length) return [p];
  const h = p.holes[0]!;
  const bb = bounds(p.outer);
  const cx = h.reduce((s, q) => s + q.x, 0) / h.length;
  const left = polygon([pt(bb.minX - 1, bb.minY - 1), pt(cx, bb.minY - 1), pt(cx, bb.maxY + 1), pt(bb.minX - 1, bb.maxY + 1)]);
  const right = polygon([pt(cx, bb.minY - 1), pt(bb.maxX + 1, bb.minY - 1), pt(bb.maxX + 1, bb.maxY + 1), pt(cx, bb.maxY + 1)]);
  return [...intersection([p], [left]), ...intersection([p], [right])].flatMap(withoutHoles);
}

/** The first and last station of a line inside some land, or null. */
function stationsOf(line: readonly Pt[], land: readonly Polygon[]): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let s = 0, total = lineLength(line); s <= total; s++) if (land.some((p) => pointInPolygon(alongLine(line, s).at, p))) { lo = Math.min(lo, s); hi = Math.max(hi, s); }
  return hi >= lo ? [lo, hi] : null;
}

const fits = (land: Polygon[], room: Polygon[]) => totalArea(difference(land, room)) <= TOL.fit;

export function proposeConservation(input: StreetLayoutInput): StreetLayout {
  const c = input.cluster!;
  const d = input.lotDepth, wl = input.local.width, wc = input.collector.width, R = input.bulbRadius;
  const reserved = [...(input.reserved ?? [])];
  const features = [...reserved, ...(input.features ?? [])];
  const parks = reserved.map((p) => ({ polygon: p, use: 'park' as const }));
  const empty = (note: string): StreetLayout => ({ centrelines: [], notes: [note], openSpace: parks, tiers: { through: 0, crescents: 0, courts: 0 } });
  // Land the streets may use: the site less reserved open space. Land the nodes may use: that, kept off every feature.
  const free = reserved.length ? difference([input.site], reserved).sort((x, y) => polygonArea(y) - polygonArea(x))[0] ?? input.site : input.site;
  // Blocks already placed are a group of their own: the houses keep the group gap off them.
  const placed = input.placed ?? [];
  const room = features.length || placed.length ? difference([free], [...offset(features, Math.max(0, c.featureSetback) * d), ...offset(placed, c.groupGap)]) : [free];
  // The blocks count toward the built share of the land.
  const built = totalArea(placed), target = Math.max(0, Math.max(0, 1 - c.openSpaceShare) * (totalArea(features.length ? difference([free], features) : [free])) - built);

  // The through street, straight between the entry points (or a court street from the only one).
  const col = proposeCollector({ site: free, collector: input.collector, bendSpacing: bendSpacing(input), sway: 0, accessPoints: input.accessPoints, court: courtEndOf(input) });
  // Straight, unless a park or no-build land stands in the way: then the best route round it.
  const blocked = (line: readonly Pt[]) => free.holes.some((h) => line.some((q, i) => i > 0 && crossesRing(line[i - 1]!, q, h)));
  const straight = input.main ? input.main[0]?.line : col.centrelines[0];
  const spine = straight && blocked(straight.points) ? mainStreets({ ...input, site: free }, 1)[0]?.[0]?.line : straight;
  if (straight && !spine) return empty('No main street gets round the open space between the access points with lots beside it: draw one, or move an access point.');
  if (!spine) return empty(col.notes[0] ?? 'No street fits this site from the access points.');
  let shape = filletPolyline(spine.points, spine.corner ?? 0);
  const total = lineLength(shape);
  const entries = (input.accessPoints ?? []).filter(isEntry);
  const atEntry = (p: Pt): AccessPoint | undefined => entries.find((a) => len(a.at, p) < NETWORK.atAccess);
  const ends: { from: 0 | 1; access: AccessPoint }[] = [];
  const a0 = atEntry(shape[0]!), a1 = atEntry(shape[shape.length - 1]!);
  if (a0) ends.push({ from: 0, access: a0 });
  if (a1 && !spine.culDeSac) ends.push({ from: 1, access: a1 });
  if (!ends.length) ends.push({ from: 0, access: entries[0] ?? { at: shape[0]!, externalClass: input.collector.roadClass, movement: 'full' } });
  const twoEnded = ends.length === 2;

  // Stations along the through street, from each entry inward.
  const step = 2 * d + wl;
  // With blocks on the street, each group of houses grows up to the gap before them; from a single way in, on either side.
  const centre = placed.length ? stationsOf(shape, offset(placed, c.groupGap + wc / 2)) : null;
  const reachOf = (from: 0 | 1) => (!twoEnded ? total - (spine.culDeSac ? R + d : 0) : !centre ? total / 2 : from === 0 ? centre[0] : total - centre[1]);
  const start = (a: AccessPoint) => Math.max(input.junctionSpacing, a.minSpacing ?? 0, d + wl / 2);
  const lMax = 2 * input.courtLength, lMin = wc / 2 + courtEndOf(input).minStem;
  const pos = (from: 0 | 1, s: number) => (from === 0 ? s : total - s);

  /** The longest court that fits at station s on one side, or null. */
  const courtAt = (from: 0 | 1, s: number, side: 1 | -1): Court | null => {
    const { at, dir } = alongLine(shape, pos(from, s));
    const n = pt(-dir.y * side, dir.x * side);
    for (let k = 0; k <= TOL.lengthSteps; k++) {
      const l = lMax - ((lMax - lMin) * k) / TOL.lengthSteps;
      if (l < lMin) break;
      const end = add(at, n, l), bulb = add(at, n, Math.max(wc / 2, l - R));
      // The stem's band and the bulb's ring, joined with a curve of one lot depth where the ring stands out from the
      // band, so the lots' rear line runs round the bulb with no step in it.
      const land = offsetRound(offsetRound(union([...band([at, add(at, n, Math.max(wc / 2, l - R))], wl / 2 + d), circlePolygon(bulb, R + d)]), d), -d);
      if (!fits(land, room)) continue;
      return { line: { id: 'K', roadClass: input.local.roadClass, points: [at, end], corner: 0, culDeSac: true }, land, bulb, dir: n };
    }
    return null;
  };

  interface Node { from: 0 | 1; access: AccessPoint; next: number; courts: Court[]; last: number; first: number; done: boolean }
  const nodes: Node[] = ends.map((e) => ({ ...e, next: start(e.access), courts: [], last: 0, first: 0, done: false }));
  const nodeLand = (): Polygon[] => {
    const parts: Polygon[] = [];
    for (const nd of nodes) {
      if (!nd.last) continue;
      const s1 = Math.min(nd.last + wl / 2 + d, twoEnded ? Math.max(total / 2, reachOf(nd.from)) : total);
      // Past the blocks, a group starts at its first court.
      const s0 = centre && !twoEnded && nd.first > centre[1] ? nd.first - wl / 2 - d : 0;
      const along = nd.from === 0 ? slice(shape, s0, s1) : slice(shape, total - s1, total - s0);
      // Land beside the street too shallow for a row of lots stays open.
      const beside = difference(intersection(band(along, wc / 2 + d), room), band(along, wc / 2));
      parts.push(...intersection(band(along, wc / 2), room), ...beside.filter((p) => offset([p], -d * TOL.shallow).length));
      for (const k of nd.courts) parts.push(...k.land);
    }
    return union(parts);
  };
  const area = () => totalArea(intersection(nodeLand(), room));

  // Grow the nodes, the smaller first, a station at a time.
  for (let guard = 0; guard < 200; guard++) {
    const open = nodes.filter((nd) => !nd.done);
    if (!open.length || area() >= target) break;
    const nd = open.sort((x, y) => x.courts.length - y.courts.length)[0]!;
    if (nd.next + wl / 2 + d > reachOf(nd.from)) { nd.done = true; continue; }
    const got = ([1, -1] as const).map((side) => courtAt(nd.from, nd.next, side)).filter((k): k is Court => !!k);
    if (!got.length) {
      // Before the first court, look further in for one; after it, the node is complete.
      if (nd.courts.length) nd.done = true; else nd.next += step / 2;
      continue;
    }
    // Take both courts, one, or none: whichever leaves the node land nearest the target.
    const before = area(), lastBefore = nd.last;
    const trial = (ks: Court[]) => { nd.courts.push(...ks); nd.last = ks.length ? nd.next : lastBefore; const x = area(); nd.courts.splice(nd.courts.length - ks.length, ks.length); nd.last = lastBefore; return x; };
    const options = [got, ...(got.length > 1 ? [[got[0]!], [got[1]!]] : [])].map((ks) => ({ ks, gap: Math.abs(trial(ks) - target) }));
    const pick = options.sort((x, y) => x.gap - y.gap)[0]!;
    if (Math.abs(before - target) <= pick.gap && nd.courts.length) { nd.done = true; continue; }
    nd.courts.push(...pick.ks);
    nd.last = nd.next;
    if (!nd.first) nd.first = nd.next;
    nd.next += step;
    if (pick.ks.length < got.length) nd.done = true;
  }
  if (!nodes.some((nd) => nd.courts.length)) return empty('No development node fits this site at this lot depth and feature setback.');

  // A single entry: the through street ends in a turning circle just past its node.
  const streets: Centreline[] = [];
  let spineLine: Centreline = { ...spine, points: shape, corner: 0 };
  let spineBulb: Pt | null = null;
  if (!twoEnded) {
    const nd = nodes[0]!;
    const s1 = Math.min(total, nd.last + wl / 2 + d + R);
    const pts = nd.from === 0 ? slice(shape, 0, s1) : slice(shape, total - s1, total).reverse();
    shape = pts;
    spineLine = { ...spine, points: pts, corner: 0, culDeSac: true };
    spineBulb = alongLine(pts, lineLength(pts) - R).at;
  }
  streets.push(spineLine);
  for (const nd of nodes) for (const k of nd.courts) streets.push(k.line);

  /** The land left open: the blocks and this land taken out. */
  const openBut = (built: readonly Polygon[]) => difference([free], [...built, ...placed]);
  let land = nodeLand();
  if (spineBulb) land = union([...land, ...intersection([circlePolygon(spineBulb, R + d)], room)]);
  // Close the small gaps between courts and give the node open space too thin to use.
  const close = d * (placed.length ? TOL.closeBeside : TOL.close);
  land = intersection(offset(offset(land, close), -close), room);
  let open = openBut(land);
  const thin = open.filter((p) => !offset([p], -d / 4).length);
  if (thin.length) { land = union([...land, ...thin]); open = openBut(land); }
  // So does a thin part of a larger piece (a strip between a turning circle's lots and the site edge) where that takes a
  // step out of the node's outline and leaves none: a step in the line behind the lots is a notch in one of them.
  /** Square inside corners of the node's outline along a strip, as many as their rounding would fill. */
  const stepsAt = (ps: Polygon[], strip: Polygon) => totalArea(intersection(difference(offsetRound(offsetRound(ps, TOL.step), -TOL.step), ps), offset([strip], TOL.step))) / (TOL.step ** 2 * (1 - Math.PI / 4));
  // Only a dead end is given up: a strip that links two pieces of open space stays, so neither is cut off.
  const blocks = (ps: readonly Polygon[]) => ps.filter((p) => polygonArea(p) >= (d / 4) ** 2).length;
  for (const strip of intersection(difference(open, offset(offset(open, -d / 4), d / 4 + TOL.join)), room)) {
    const more = union([...land, strip]), left = openBut(more);
    if (stepsAt(land, strip) > TOL.noStep && stepsAt(more, strip) <= TOL.noStep && blocks(left) <= blocks(open)) { land = more; open = left; }
  }

  // Public access for each conservation block: frontage, or a trailhead at the nearest turning circle.
  const row = union([band(shape, wc / 2), ...streets.slice(1).map((s) => band(s.points, wl / 2)), ...nodes.flatMap((nd) => nd.courts.map((k) => circlePolygon(k.bulb, R))), ...(spineBulb ? [circlePolygon(spineBulb, R)] : [])].flat());
  const need = input.conservationAccessWidth ?? 0;
  const courts = nodes.flatMap((nd) => nd.courts);
  if (need > 0) {
    for (const piece of difference(open, row)) {
      if (polygonArea(piece) < TOL.speck || sharedBoundary(piece, row) >= need) continue;
      const near = courts
        .map((k) => ({ k, gap: Math.min(...piece.outer.map((q) => len(q, k.bulb))) }))
        .sort((x, y) => x.gap - y.gap)[0];
      if (!near) continue;
      const k = near.k;
      const head = band([k.bulb, add(k.bulb, k.dir, R + d + near.gap)], need / 2);
      if (!intersection(head, [piece]).length) continue;
      land = difference(land, head);
    }
    open = openBut(land);
  }

  // Conservation blocks: cut apart along the streets (the app clips them to the blocks exactly), kept off the features.
  const cut = union([band(shape, (wc / 2) * TOL.cut), ...streets.slice(1).map((s) => band(s.points, (wl / 2) * TOL.cut))].flat());
  let kept = difference(open, cut);
  if (input.features?.length) kept = difference(kept, input.features);
  const conservation = kept.flatMap(withoutHoles).filter((p) => polygonArea(p) >= TOL.speck);

  const bound = bindAll(streets, { ...input, site: free });
  const centrelines = renumber(bound.centrelines);
  const share = polygonArea(input.site) > 0 ? totalArea(conservation) / polygonArea(input.site) : 0;
  const notes = [...col.notes, ...bound.notes, `Conservation layout: ${nodes.filter((nd) => nd.courts.length).length} development node${nodes.filter((nd) => nd.courts.length).length === 1 ? '' : 's'} with ${courts.length} courts; about ${(share * 100).toFixed(0)}% of the site is kept as conservation blocks.`];
  return {
    centrelines, notes,
    openSpace: [...parks, ...conservation.map((p) => ({ polygon: p, use: 'conservation' as const }))],
    tiers: { through: 1, crescents: 0, courts: courts.length }, groups: nodes.filter((nd) => nd.courts.length).length,
  };
}
