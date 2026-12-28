/**
 * Streets round the ones the person keeps (SPEC 6.8). Kept streets and blocks stay exactly as they are given
 * (fitBlocks.ts adjusts the blocks first where that lets the streets meet properly). The land between
 * them falls into areas; each takes one row of lots facing the kept streets, and the land behind that row is laid out in
 * the chosen style as a site of its own, its ways in standing on the kept streets. Ways in on opposite sides of a kept
 * street line up or keep the junction spacing. One area can be laid out again with the others left alone.
 *
 * Pure functions. Sizes come from the caller; the values in KEPT are search settings and drawing tolerances.
 */
import { centroid, bufferLine, closestOnSegment, difference, intersection, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { circlePolygon } from '../generators/roads/ends.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { isLarge, placeBlocks, type BlockAsk, type PlacedBlock } from './blocks.ts';
import { accessGate } from './boundary.ts';
import { alongLine, distToLine, Layout, SEARCH, servedShare, type AccessPoint } from './curvilinear.ts';
import { blocksBetween, goodFrontage, HIERARCHY, KEPT_TOLERANCE, proposeStreetLayout, shapeOf, withRadius, type StreetLayout, type StreetLayoutInput } from './hierarchy.ts';
import { entriesOf, roadRank } from './mainStreets.ts';
import { classByTraffic } from './streetClasses.ts';
import { STREET_LOT, insertLanes, laneBeside, laneLand } from './lanes.ts';
import { ROUND, wantsWorth, type RoundWant } from './programme.ts';
import { EDGE, joinedSides, outsideLine, sidesFor, type EdgeChoice } from './siteEdges.ts';
import { rowDepths, sharedGrids, slideThatHelps, type NeighbourhoodFrame, type SharedGrid, type SharedGridInput, type Slide } from './sharedGrid.ts';
import { streetGrade } from './streetGrade.ts';
import { badMeetings, type BadMeeting, type MeetingLine } from './streetMeetings.ts';

export const KEPT = {
  /** Step between the places tried for a way in along a kept street (m). */
  step: 2,
  /** How far the row's back edge may lie from where the lot depth puts it (m), as it does on a curve or by a corner. */
  slack: 1,
  /** A block this near a street line fronts it (m), over at least `front` metres. */
  touch: 1,
  front: 6,
  /** A street end this near another street or the site edge meets it (m). */
  join: 2,
  /** Half the width of a line that only divides land (m). A drawing tolerance. */
  cut: 0.01,
  /** A block on the site edge is read this much smaller, so a street can be laid along its other sides (m). */
  shrink: 0.5,
  /** Share of an area curved streets should reach before a grid is tried there. */
  reach: 0.95,
  /** Land a layout may leave out of reach to be rid of one bad meeting (m2). */
  badMeeting: 5000,
  /** Two streets side by side count as one more bad meeting for every this many metres. */
  beside: 50,
} as const;

/** A street that stays as it is, with its right-of-way width. */
export interface KeptStreet extends Centreline { width: number }

export interface KeptInput {
  /** Streets the person keeps. They divide the site into areas. */
  streets: readonly KeptStreet[];
  /** Blocks the person drew or fixed in place. */
  blocks: readonly Polygon[];
  /** The design distance between ways in along one side of a kept street (m). */
  between: number;
  /** Lay out only the area this point is in. The rest of the network, given as `others`, stays. */
  only?: Pt;
  others?: readonly KeptStreet[];
  /** New streets that carry on from the end of a kept one. They divide the land as kept streets do. */
  runOn?: readonly KeptStreet[];
  /** The structure of each neighbourhood from last time (SPEC 6.12): its crossings stay where they can. */
  frames?: readonly NeighbourhoodFrame[];
  /** Fixed blocks to look for a better place for, a short way along the main street. They are not moved. */
  slide?: readonly boolean[];
  /** Which kept blocks are parks: a rear lane that reaches one is worth more. */
  parks?: readonly boolean[];
  /** What the person wants round each kept block (programme.ts). Ways that give more of it are used first. */
  wants?: readonly (readonly RoundWant[])[];
  /** Which kept blocks hold shops: others are placed for the homes these do not serve. */
  shops?: readonly boolean[];
  /** What homes do along the sides of the site (siteEdges.ts). */
  edges?: readonly EdgeChoice[];
}

export interface KeptLayout extends StreetLayout {
  /** The area laid out again, where one was asked for. */
  area?: Polygon;
  /** The structure of each neighbourhood laid out on one grid. */
  frames?: NeighbourhoodFrame[];
  /** For each kept block, a place a little along the main street that would leave less land without lots. */
  slides?: (Slide | null)[];
}

interface Line extends KeptStreet { shape: Pt[] }
interface Way { at: Pt; foot: Pt; line: number; s: number; side: number }

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);
const go = (p: Pt, v: Pt, d: number) => pt(p.x + v.x * d, p.y + v.y * d);
const shaped = (s: KeptStreet): Line => ({ ...s, shape: filletPolyline([...s.points], s.corner ?? 0) });

const shapedOutside = (points: Pt[], i: number, roadClass: string) => ({ ...shaped({ id: `outside${i}`, points, roadClass, width: EDGE.outside }), outside: true as const });

/** The right-of-way of a street, `more` metres wider each side, with its turning circle. */
const rowOf = (l: Line, bulb: number, more = 0): Polygon[] => [
  ...bufferLine(l.shape, l.width / 2 + more),
  ...(l.culDeSac && bulb > 0 ? [circlePolygon(alongLine(l.shape, Math.max(0, lineLength(l.shape) - bulb)).at, bulb + more, 0.5)] : []),
];

function stationOf(line: readonly Pt[], p: Pt): { s: number; d: number } {
  let best = { s: 0, d: Infinity }, run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const c = closestOnSegment(p, line[i]!, line[i + 1]!);
    if (c.dist < best.d) best = { d: c.dist, s: run + len(sub(c.pt, line[i]!)) };
    run += len(sub(line[i + 1]!, line[i]!));
  }
  return best;
}

/** Stations along a line where it meets the others. */
function meetings(l: Line, all: readonly Line[]): number[] {
  const out: number[] = [];
  for (const o of all) if (o !== l) {
    for (const e of [o.shape[0]!, o.shape[o.shape.length - 1]!]) { const at = stationOf(l.shape, e); if (at.d < KEPT.join) out.push(at.s); }
    let run = 0;
    for (let i = 0; i + 1 < l.shape.length; i++) {
      const a = l.shape[i]!, u = sub(l.shape[i + 1]!, a), n = len(u);
      for (let j = 0; j + 1 < o.shape.length; j++) {
        const c = o.shape[j]!, v = sub(o.shape[j + 1]!, c), den = u.x * v.y - u.y * v.x;
        if (Math.abs(den) < 1e-12) continue;
        const w = sub(c, a), t = (w.x * v.y - w.y * v.x) / den, k = (w.x * u.y - w.y * u.x) / den;
        if (t >= 0 && t <= 1 && k >= 0 && k <= 1) out.push(run + t * n);
      }
      run += n;
    }
  }
  return out;
}

/** How far straight out from a point the edge of an area is. */
function edgeAlong(p: Polygon, at: Pt, n: Pt): number {
  let best = Infinity;
  for (const r of [p.outer, ...p.holes]) for (let i = 0; i < r.length; i++) {
    const a = r[i]!, e = sub(r[(i + 1) % r.length]!, a), den = n.x * e.y - n.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const w = sub(a, at), t = (w.x * e.y - w.y * e.x) / den, u = (w.x * n.y - w.y * n.x) / den;
    if (t > 1e-6 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

const onRing = (p: Polygon, q: Pt) => Math.min(...[p.outer, ...p.holes].map((r) => distToLine(q, [...r, r[0]!])));
const segments = (p: Polygon): [Pt, Pt][] => [p.outer, ...p.holes].flatMap((r) => r.map((q, i): [Pt, Pt] => [q, r[(i + 1) % r.length]!]));
const corridor = (a: Pt, b: Pt, half: number) => bufferLine([a, b], half);

/** Is a block on a street already? */
const fronts = (b: Polygon, rows: readonly Polygon[]) => totalArea(intersection(offset([b], KEPT.touch), rows)) >= KEPT.touch * KEPT.front;

/** The areas kept streets, no-build land and blocks divide a site into, largest first. */
export function keptAreas(site: Polygon, streets: readonly KeptStreet[], out: readonly Polygon[] = [], bulb = 0, reach = 0): Polygon[] {
  const lines = streets.map(shaped), row = lines.flatMap((l) => rowOf(l, bulb));
  return difference([site], [...row, ...out, ...shortOf(site, lines, out, reach)]).sort((a, b) => polygonArea(b) - polygonArea(a));
}

/** The ends of streets that stop inside the site less than `reach` short of its edge, or of land kept clear, and how far short each is. */
export function shortEnds(site: Polygon, lines: readonly { shape: readonly Pt[]; culDeSac?: boolean | undefined }[], out: readonly Polygon[], reach: number): { line: number; end: Pt; dir: Pt; short: number; edge: boolean }[] {
  if (reach <= 0) return [];
  const bars = [site, ...out].flatMap((g, k) => [g.outer, ...g.holes].map((ring) => ({ ring, edge: k === 0 })));
  return lines.flatMap((l, line) => (l.culDeSac ? [] : [[l.shape[0]!, l.shape[1]!], [l.shape[l.shape.length - 1]!, l.shape[l.shape.length - 2]!]].flatMap(([e, back]) => {
    if (!pointInPolygon(e!, site) || out.some((g) => pointInPolygon(e!, g))) return [];
    const v0 = sub(e!, back!), d = pt(v0.x / len(v0), v0.y / len(v0));
    let short = Infinity, edge = false;
    for (const { ring, edge: own } of bars) ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]!, v = sub(b, a), w = sub(a, e!), den = d.x * v.y - d.y * v.x, t = (w.x * v.y - w.y * v.x) / den, k = (w.x * d.y - w.y * d.x) / den; if (Math.abs(den) > 1e-9 && t > 0 && k >= 0 && k <= 1 && t < short) { short = t; edge = own; } });
    return short <= reach ? [{ line, end: e!, dir: d, short, edge }] : [];
  })));
}

/** Lines on from those ends: with no room there for a row of lots, the two sides are apart all the same. */
const shortOf = (site: Polygon, lines: readonly Line[], out: readonly Polygon[], reach: number): Polygon[] =>
  shortEnds(site, lines, out, reach).flatMap((x) => bufferLine([go(x.end, x.dir, -0.1), go(x.end, x.dir, x.short + 0.1)], KEPT.cut));

/** A neighbourhood: the land between the streets of the highest class kept and the site edge, with the longest other street kept in it. */
export interface Neighbourhood { land: Polygon; spine: number; inside: number[]; round: number[] }

/** The neighbourhoods a set of kept streets makes, by their places in the list. Streets all of one class make the whole site one, but for those along its edge. */
export function neighbourhoodsOf(site: Polygon, streets: readonly KeptStreet[], out: readonly Polygon[] = [], reach = 0): Neighbourhood[] {
  const ranks = streets.map((s) => roadRank(s.roadClass)), top = Math.max(...ranks), one = ranks.every((r) => r === top), lines = streets.map(shaped);
  // A street along the site edge has land on one side only, so it is round a neighbourhood and never its main street.
  const edge = (i: number) => { const l = lines[i]!, long = lineLength(l.shape); return [0.25, 0.5, 0.75].every((f) => onRing(site, alongLine(l.shape, f * long).at) < l.width); };
  const round = streets.flatMap((_, i) => ((!one && ranks[i] === top) || edge(i) ? [i] : [])), rest = streets.flatMap((_, i) => (round.includes(i) ? [] : [i]));
  return keptAreas(site, round.map((i) => streets[i]!), out, 0, reach).flatMap((land) => {
    const own = rest.filter((i) => pointInPolygon(alongLine(lines[i]!.shape, lineLength(lines[i]!.shape) / 2).at, land)).sort((a, b) => lineLength(lines[b]!.shape) - lineLength(lines[a]!.shape));
    return own.length ? [{ land, spine: own[0]!, inside: own.slice(1), round }] : [];
  });
}

/**
 * The streets round the kept ones. A kept street that stops partway across the land leaves an area that wraps round its
 * end, which no style fits well. Where the streets there meet badly, the kept street is also carried on across the land,
 * and the plan that reaches more, less what its bad meetings cost, is the one used.
 */
export function layoutAroundKept(given: StreetLayoutInput, kept: KeptInput): KeptLayout {
  const first = clearOfFixed(given, kept);
  if (!first.centrelines.length) return first;
  const score = (r: KeptLayout) => scoreOf(given, kept, r);
  const now = score(first), runOn = now.bad ? carriedOn(given, kept) : [];
  if (!runOn.length) return first;
  const next = clearOfFixed(given, { ...kept, runOn });
  return next.centrelines.length > runOn.length && score(next).worth > now.worth + 1e-6 ? next : first;
}

/** With one street left out, do the others still hang together, end on a street where they did, and reach the ways in? */
function joinedUp(rest: readonly Pt[][], all: readonly Pt[][], ways: readonly Pt[]): boolean {
  const meets = (q: Pt, lines: readonly Pt[][], not?: Pt[]) => lines.some((l) => l !== not && distToLine(q, l) < KEPT.join), ends = (l: Pt[]) => [l[0]!, l[l.length - 1]!];
  if (ways.some((w) => meets(w, all) && !meets(w, rest)) || rest.some((l) => ends(l).some((q) => meets(q, all, l) && !meets(q, rest, l)))) return false;
  return connected(rest, KEPT.join);
}

/** Do the lines make one network, each reached from the first along the others? */
function connected(lines: readonly (readonly Pt[])[], join: number): boolean {
  if (!lines.length) return true;
  const ends = (l: readonly Pt[]) => [l[0]!, l[l.length - 1]!], seen = new Set([lines[0]!]), next = [lines[0]!];
  while (next.length) {
    const l = next.pop()!;
    for (const o of lines) if (!seen.has(o) && (ends(l).some((q) => distToLine(q, o) < join) || ends(o).some((q) => distToLine(q, l) < join) || l.some((q, i) => i > 0 && o.some((v, k) => k > 0 && crossing(l[i - 1]!, q, o[k - 1]!, v))))) { seen.add(o); next.push(o); }
  }
  return seen.size === lines.length;
}

const crossing = (a: Pt, b: Pt, c: Pt, d: Pt) => { const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };

/** How badly the streets marked as new meet: one for each place, more where they run side by side. */
const weightOf = (ms: readonly BadMeeting[]) => ms.filter((m) => m.ids.some((id) => id.startsWith('+'))).reduce((sum, m) => sum + 1 + (m.kind === 'overlap' ? m.length / KEPT.beside : 0), 0);

const meetingLine = (c: Centreline, input: Pick<StreetLayoutInput, 'local' | 'collector'>): MeetingLine => ({ id: c.id, points: c.points, shape: shapeOf(c), width: c.roadClass === input.collector.roadClass ? input.collector.width : input.local.width });

/** Each kept street that stops on open land, carried straight on to one row of lots short of what lies ahead. */
function carriedOn(given: StreetLayoutInput, kept: KeptInput): KeptStreet[] {
  const lines = kept.streets.map(shaped), all = [...lines, ...(kept.others ?? []).map(shaped)], out: KeptStreet[] = [], d = given.lotDepth, bulb = given.bulbRadius;
  const open = difference([given.site], [...all.flatMap((l) => rowOf(l, bulb)), ...(given.noBuild ?? []), ...(given.reserved ?? []), ...kept.blocks]);
  for (const l of lines) if (!l.culDeSac) for (const last of [true, false]) {
    const total = lineLength(l.shape), end = last ? l.shape[l.shape.length - 1]! : l.shape[0]!, dir = alongLine(l.shape, last ? total : 0).dir, u = last ? dir : pt(-dir.x, -dir.y);
    if (!pointInPolygon(end, given.site) || onRing(given.site, end) < KEPT.join || all.some((o) => o !== l && distToLine(end, o.shape) < KEPT.join)) continue;
    const from = go(end, u, KEPT.join), cell = open.find((p) => pointInPolygon(from, p));
    const ahead = cell ? edgeAlong(cell, from, u) + KEPT.join - d - bulb : 0;
    if (ahead < 2 * d) continue;
    out.push({ id: `on${out.length}`, points: [end, go(end, u, ahead)], roadClass: given.local.roadClass, width: given.local.width, ...(bulb > 0 ? { culDeSac: true } : {}) });
  }
  return out;
}

/** How much of its land a layout reaches, less what its bad meetings cost, and those meetings. */
function scoreOf(given: StreetLayoutInput, kept: KeptInput, r: KeptLayout): { bad: number; worth: number } {
  const mine = r.centrelines.map((c, i) => meetingLine({ ...c, id: `+${i}` }, given)), rest = [...kept.streets, ...(kept.others ?? [])].map(shaped);
  const bad = weightOf(badMeetings([...rest, ...mine], given.minAngle));
  const land = r.area ?? given.site, out = [...(given.noBuild ?? []), ...(given.reserved ?? []), ...kept.blocks];
  return { bad, worth: 1 - totalArea(difference(servedShare({ site: land, lotDepth: given.lotDepth, bulbRadius: given.bulbRadius, local: given.local, collector: given.collector }, [...rest, ...r.centrelines]).unserved, out)) / polygonArea(land) - (KEPT.badMeeting * bad) / polygonArea(land) };
}

/**
 * The streets round the kept ones, off every block fixed in its exact shape. A street that its traffic made wider than
 * it was placed for reaches onto the block beside it, and one hard against a block can be left meeting its neighbours
 * badly. Either way the streets round the block are tried a little farther out, and used there where they do better.
 */
function clearOfFixed(given: StreetLayoutInput, kept: KeptInput): KeptLayout {
  const own = around(given, kept), exact = kept.blocks.filter((_, i) => kept.slide?.[i]);
  if (!exact.length || given.edgeOff !== undefined || !own.centrelines.length) return own;
  const { local, collector, link } = given, widthOf = (c: string) => (c === collector.roadClass ? collector.width : c === link?.roadClass ? link.width : local.width);
  const read = (r: KeptLayout) => ({ r, over: totalArea(intersection(r.centrelines.flatMap((l) => bufferLine(filletPolyline(l.points, l.corner ?? 0), widthOf(l.roadClass) / 2)), exact)), ...scoreOf(given, kept, r) });
  const clear = (x: { over: number }) => x.over < KEPT_TOLERANCE;
  let best = read(own);
  const wider = (collector.width - local.width) / 2, most = HIERARCHY.edgeOff[1]!;
  for (const edgeOff of wider > 0 && wider < most ? [wider, most] : [most]) {
    if (clear(best) && !best.bad) break;
    const r = around({ ...given, edgeOff }, kept);
    if (!r.centrelines.length) continue;
    const x = read(r);
    if (clear(x) !== clear(best) ? clear(x) : clear(x) ? x.worth > best.worth + 1e-6 : x.over < best.over) best = x;
  }
  return best.r;
}

function around(given: StreetLayoutInput, kept: KeptInput): KeptLayout {
  const { noBuild = [], blocks: asks = [], load, ...input } = given, { site, lotDepth: d, bulbRadius: bulb } = input;
  const reserved = input.reserved ?? [], access = input.accessPoints ?? [], local = input.local.width;
  const none: KeptLayout = { centrelines: [], notes: [], openSpace: reserved.map((p) => ({ polygon: p, use: 'park' as const })), tiers: { through: 0, crescents: 0, courts: 0 }, blocks: [], missed: [...asks] };
  // An access point on the right-of-way of a street that stays is joined by it already.
  const points = access.filter((p) => !kept.streets.some((s) => distToLine(p.at, shaped(s).shape) <= s.width / 2));
  const gate = accessGate(access);
  if (gate) return { ...none, notes: [gate] };
  const runOn = kept.runOn ?? [], lines = [...kept.streets, ...runOn].map(shaped), others = (kept.others ?? []).map(shaped), all = [...lines, ...others];
  const row = union(lines.flatMap((l) => rowOf(l, bulb)));
  // Roads outside that homes face, as lines just outside the site, and sides with a street of the site along them.
  const outside = sidesFor(site.outer, kept.edges, 'face').map((side, i): Line & { outside: true } => shapedOutside(outsideLine(site.outer, side), i, input.local.roadClass)), sideStreets = joinedSides(sidesFor(site.outer, kept.edges, 'street'));
  const facing = kept.blocks.filter((b) => fronts(b, row)), inner = kept.blocks.filter((b) => !facing.includes(b));
  const area = kept.only && keptAreas(site, kept.streets, [], bulb, input.lotDepth).find((p) => pointInPolygon(kept.only!, p));
  if (kept.only && !area) return { ...none, notes: ['Point to land between the streets you kept.'] };
  const ground = area ? [area] : [site], notes: string[] = [], made: Centreline[] = [];
  for (const { width: _, ...c } of runOn) made.push(c);

  // Shops, and blocks too large for the land between two side streets, go on the kept streets first.
  let free = difference(ground, [...row, ...noBuild, ...kept.blocks, ...reserved]);
  const theirs = { parks: kept.blocks.filter((_, i) => kept.parks?.[i]), shops: kept.blocks.filter((_, i) => kept.shops?.[i]) };
  const main = lines.some((l) => roadRank(l.roadClass) > 0), low = input.low?.length ? input.low : input.ground?.low;
  // A pond Plot adds is placed for the whole site: taken one area at a time, it would go in the first with room, not on the lowest ground.
  const ponds = !area && low?.length ? asks.filter((a) => a.use === 'stormwater' && a.core && !a.at && !a.near) : [], first = asks.filter((a) => isLarge(a, d) || a.core === 'centre' || ponds.includes(a));
  const front = lines.length && first.length ? placeBlocks({
    site, streets: lines.map((l) => ({ line: l.shape, width: l.width, main: !main || roadRank(l.roadClass) > 0 })), entries: entriesOf(input).map((e) => e.at), free, parks: [...reserved, ...theirs.parks], shops: theirs.shops, fixed: kept.blocks, lotDepth: d,
    ...(input.low?.length ? { low: input.low } : input.ground?.low?.length ? { low: input.ground.low } : {}), ...(input.houses?.length ? { houses: input.houses } : {}),
  }, first) : { placed: [], missed: first };
  const placed: PlacedBlock[] = [...front.placed];
  // What finds no room on them waits for the rest of the streets, then has the whole site to choose from.
  const waits = front.missed.filter((a) => ponds.includes(a));
  let missed: BlockAsk[] = [...front.missed.filter((a) => !waits.includes(a)), ...asks.filter((a) => !first.includes(a))];
  const taken = [...facing, ...placed.map((b) => b.polygon)];
  free = difference(ground, [...row, ...noBuild, ...taken]);

  // The land behind the row of lots along each kept street. Land too narrow for a row of its own goes to the lots.
  const behind = difference(free, lines.flatMap((l) => rowOf(l, bulb, d)));
  const cells = offset(offset(behind, -d / 2), d / 2).flatMap((p) => intersection([p], behind)).filter((p) => polygonArea(p) >= d * d).sort((a, b) => polygonArea(b) - polygonArea(a));
  const areaAt = (at: Pt) => cells.map((c) => ({ c, d: pointInPolygon(at, c) ? 0 : onRing(c, at) })).sort((a, b) => a.d - b.d)[0]?.c;
  const used = new Set<AccessPoint>(), stations = lines.map((l) => meetings(l, all).map((s) => ({ s, side: 0 })));
  const openSpace = [...none.openSpace], tiers = { ...none.tiers };

  /** A way in from a kept street, `s` metres along it. */
  const wayAt = (cell: Polygon, line: number, s: number, side: number): Way | null => {
    const l = lines[line]!, { at: foot, dir } = alongLine(l.shape, s), n = pt(-dir.y * side, dir.x * side), want = l.width / 2 + d;
    const out = edgeAlong(cell, foot, n);
    return Math.abs(out - want) <= KEPT.slack ? { at: go(foot, n, out), foot, line, s, side } : null;
  };
  const clear = (w: Way) => {
    const n = sub(w.at, w.foot), u = pt(n.x / len(n), n.y / len(n)), lane = corridor(go(w.foot, u, lines[w.line]!.width / 2), w.at, local / 2);
    return totalArea(difference(lane, free)) < 0.01 * totalArea(lane) && !inner.some((b) => totalArea(intersection(lane, [b])) > 0);
  };
  const apart = (w: Way) => stations[w.line]!.every((j) => Math.abs(j.s - w.s) >= input.junctionSpacing || (j.side === -w.side && Math.abs(j.s - w.s) < 0.01));

  // Laid out from the edges in, the curvilinear style takes its ways in, and what the two sides of a kept street share, as the grid does.
  const edgeLed = input.style === 'hierarchy' && !!input.lead && input.lead !== 'main';
  const waysInto = (cell: Polygon): Way[] => {
    const out: Way[] = [];
    // A kept street that stops at the edge of the area runs on into it.
    lines.forEach((l, line) => {
      if (l.culDeSac) return;
      const total = lineLength(l.shape);
      for (const s of [0, total]) {
        const end = s ? l.shape[l.shape.length - 1]! : l.shape[0]!, dir = alongLine(l.shape, s).dir, n = s ? dir : pt(-dir.x, -dir.y);
        if (!pointInPolygon(end, site) || onRing(site, end) < KEPT.join || all.some((o) => o !== l && distToLine(end, o.shape) < KEPT.join)) continue;
        const reach = edgeAlong(cell, go(end, n, -KEPT.join), n) - KEPT.join;
        if (reach > 2 * d) continue;
        const at = go(end, n, Math.max(reach, KEPT.join)), lane = corridor(end, at, local / 2);
        if (totalArea(difference(lane, free)) < 0.05 * totalArea(lane) + 1) out.push({ at, foot: end, line, s, side: 0 });
      }
    });
    const runs: { line: number; side: number; at: Way[] }[] = [];
    lines.forEach((l, line) => {
      const total = lineLength(l.shape);
      for (const side of [1, -1]) {
        let run: Way[] = [];
        const close = () => { if (run.length * KEPT.step >= local) runs.push({ line, side, at: run }); run = []; };
        // Where another way in or a junction is, so a street can cross there.
        const here = [...Array.from({ length: Math.floor(total / KEPT.step) + 1 }, (_, k) => k * KEPT.step), ...stations[line]!.map((x) => x.s)].sort((a, b) => a - b);
        for (const s of here) { const w = wayAt(cell, line, s, side); if (w) run.push(w); else close(); }
        close();
      }
    });
    runs.sort((a, b) => b.at.length - a.at.length);
    for (const { line, at } of runs) {
      // The streets round an area run a row of lots in from its other edges, so ways in that far from its corners carry straight on into them.
      const l = lines[line]!, back = l.width / 2 + d, far = segments(cell).filter(([p, q]) => Math.abs(distToLine(pt((p.x + q.x) / 2, (p.y + q.y) / 2), l.shape) - back) > KEPT.slack);
      const inFrom = (w: Way) => Math.min(Infinity, ...far.map(([p, q]) => closestOnSegment(w.at, p, q).dist)) >= d + local / 2 - KEPT.step / 2;
      const a = at.find(inFrom)?.s, b = [...at].reverse().find(inFrom)?.s, mid = at[at.length >> 1]!.s;
      const n = a === undefined || b === undefined || b - a < input.junctionSpacing ? 0 : Math.max(1, Math.round((b - a) / kept.between));
      // Streets that follow the shape of the land come in near the middle of a side, as few as the walk allows.
      const few = Math.max(1, Math.round((at[at.length - 1]!.s - at[0]!.s) / (2 * kept.between)));
      const wants = input.style !== 'grid' && !edgeLed ? Array.from({ length: few }, (_, k) => at[Math.floor(((k + 0.5) * at.length) / few)]!.s) : n ? Array.from({ length: n + 1 }, (_, k) => a! + (k * (b! - a!)) / n) : [a ?? mid], reach = (input.style === 'grid' || edgeLed) && n ? Math.min(input.junctionSpacing, (b! - a!) / (2 * n)) : Infinity;
      for (const want of wants) {
        const tries = [...at].sort((x, y) => Math.abs(x.s - want) - Math.abs(y.s - want));
        const w = tries.find((x) => apart(x) && Math.abs(x.s - want) <= reach && clear(x));
        if (w) { out.push(w); stations[line]!.push({ s: w.s, side: w.side }); }
      }
    }
    if (!out.length && !points.some((p) => onRing(cell, p.at) <= HIERARCHY.onEdge)) {
      const w = runs.flatMap((r) => r.at.slice(r.at.length >> 1)).find(clear);
      if (w) { out.push(w); stations[w.line]!.push({ s: w.s, side: w.side }); notes.push('One street joins a street you kept closer to another junction than the junction spacing, because its area has no other way in.'); }
    }
    return out;
  };

  let bare = 0;
  const exact = kept.blocks.filter((_, i) => kept.slide?.[i]);
  const frames: NeighbourhoodFrame[] = [], slides: (Slide | null)[] = kept.blocks.map(() => null);
  const there = (): MeetingLine[] => [...all.map((l) => ({ id: l.id, points: l.points, shape: l.shape, width: l.width })), ...made.slice(runOn.length).map((c, i) => meetingLine({ ...c, id: `=${i}` }, input))];
  const byCell = (cells: readonly Polygon[]) => { for (const cell of cells) {
    // A block with a preferred location waits for the area that holds it. Where it does not fit there, the areas after it can take it.
    const offer = missed.filter((a) => { const at = a.at ?? a.near; return !at || order.indexOf(areaAt(at)!) <= order.indexOf(cell); });
    const ways = waysInto(cell), own = points.filter((p) => onRing(cell, p.at) <= HIERARCHY.onEdge);
    for (const p of own) used.add(p);
    const accessPoints: AccessPoint[] = [...own, ...ways.map((w, i) => ({ id: `kept${i}`, at: w.at, externalClass: lines[w.line]!.roadClass, movement: 'full' as const }))];
    const ha = (polygonArea(cell) / 10_000).toFixed(1);
    if (accessGate(accessPoints)) { bare++; notes.push(`${ha} ha has no way in from a street you kept or from an access point: draw a street to it.`); continue; }
    // A block on the edge of the area is read a little smaller, so a street can run along its other sides.
    const inside = [...reserved, ...inner].flatMap((b) => (totalArea(intersection([b], [cell])) < 1 ? [] : onEdge(b, cell) ? offset([b], -KEPT.shrink) : [b])).flatMap((b) => intersection([b], offset([cell], -KEPT.shrink)));
    const laid = new Map<string, StreetLayout>(), lay = (style: StreetLayoutInput['style'], ways: AccessPoint[], eased = false) => { const key = `${style} ${eased} ${ways.map((w) => w.id).join()}`; let had = laid.get(key); if (!had) laid.set(key, (had = laidOut(style, ways, eased))); return had; };
    const laidOut = (style: StreetLayoutInput['style'], ways: AccessPoint[], eased: boolean) => proposeStreetLayout({ ...input, style, site: cell, accessPoints: ways, reserved: inside, trim: true, ragged: eased || input.ragged || [...noBuild, ...(edgeLed ? front.placed.map((b) => b.polygon) : [])].some((b) => totalArea(intersection(offset([b], KEPT.touch), [cell])) > 0), ...(offer.length ? { blocks: offer } : {}), ...(exact.length ? { exact } : {}) });
    // Each street that comes in through the row of lots runs on to the kept street's centreline.
    const joined = (r: StreetLayout) => r.centrelines.map((c) => {
      const q = [...c.points];
      for (const w of ways) { if (len(sub(q[0]!, w.at)) < 1) q.unshift(w.foot); else if (len(sub(q[q.length - 1]!, w.at)) < 1) q.push(w.foot); }
      return withRadius({ ...c, points: straight(q) }, input);
    });
    // How many places the streets of this area meet each other or the streets there already badly (SPEC 6.4).
    const badly = (r: StreetLayout) => weightOf(badMeetings([...there(), ...joined(r).map((c, i) => meetingLine({ ...c, id: `+${i}` }, input))], input.minAngle));
    // A street through a block fixed in its exact shape: such a layout is used only where every other has one too.
    const cuts = (x: StreetLayout) => totalArea(intersection(x.centrelines.flatMap((l) => bufferLine(shapeOf(l), (l.roadClass === input.collector.roadClass ? input.collector.width : local) / 2)), exact)) >= KEPT_TOLERANCE;
    let r = lay(input.style, accessPoints);
    // Streets eased round what is in the way often keep off a fixed block where straight ones run into it.
    if (r.centrelines.length && cuts(r)) { const x = lay(input.style, accessPoints, true); if (x.centrelines.length && !cuts(x)) r = x; }
    if (!r.centrelines.length && input.style === 'grid') r = lay('hierarchy', accessPoints);
    // Curved streets can leave the edges of a small area out of reach: a grid takes their place where it reaches more of it.
    const reach = (x: StreetLayout) => 1 - totalArea(difference(servedShare({ site: cell, lotDepth: d, bulbRadius: input.bulbRadius, local: input.local, collector: input.collector }, x.centrelines).unserved, inside)) / polygonArea(cell);
    if (r.centrelines.length && input.style !== 'grid') {
      const now = reach(r);
      if (now < KEPT.reach) {
        const g = lay('grid', accessPoints);
        if (g.centrelines.length && !(cuts(g) && !cuts(r)) && reach(g) > now + (1 - KEPT.reach)) { r = g; notes.push(`${ha} ha is laid out as a grid, which reaches more of it than curved streets would.`); }
      }
    }
    // Streets that meet badly give way to another style, or to one way in fewer, that does better.
    const bad = r.centrelines.length ? badly(r) : 0, spoilt = r.centrelines.length > 0 && cuts(r);
    if (bad || spoilt) {
      const price = KEPT.badMeeting / polygonArea(cell), entries = accessPoints.filter((p) => !own.includes(p)), fewer = accessPoints.length > 1 ? entries.map((p) => accessPoints.filter((q) => q !== p)).filter((x) => !accessGate(x)) : [];
      const styles = [...new Set([input.style, 'hierarchy', 'grid'] as const)], worth = (x: StreetLayout, n: number) => reach(x) - price * n;
      /** The layout without the streets the others can do without, where leaving one out is worth more than the land it reaches. */
      const pared = (x: StreetLayout, n: number): StreetLayout => {
        let got = worth(x, n);
        for (let again = n > 0; again;) {
          again = false;
          for (const c of x.centrelines) {
            const rest = x.centrelines.filter((o) => o !== c);
            if (!rest.length || !joinedUp(rest.map((o) => shapeOf(o)), x.centrelines.map((o) => shapeOf(o)), accessPoints.map((p) => p.at))) continue;
            const y = { ...x, centrelines: rest }, m = badly(y);
            if (m >= n) continue;
            const now = worth(y, m);
            if (now > got + 1e-6) { x = y; n = m; got = now; again = n > 0; break; }
          }
        }
        return x;
      };
      let best = { x: r, n: bad, got: worth(r, bad), cut: spoilt };
      for (const points of [accessPoints, ...fewer]) {
        if (!best.n && !best.cut) break;
        for (const style of styles) {
          const x = lay(style, points);
          if (!x.centrelines.length) continue;
          const n = badly(x), got = worth(x, n), cut = cuts(x);
          if (cut === best.cut ? got > best.got + 1e-6 : best.cut) best = { x, n, got, cut };
        }
      }
      r = pared(best.x, best.n);
    }
    // An area numbers its own ways in: the person knows access points by their number on the site.
    if (!r.centrelines.length) { notes.push(...r.notes.flatMap((n) => { const m = /^Access point (\d+)/.exec(n), p = m && accessPoints[Number(m[1]) - 1]; return !m ? [n] : p && access.includes(p) ? [n.replace(m[0], `Access point ${access.indexOf(p) + 1}`)] : []; })); continue; }
    if (r.missed) missed = [...missed.filter((a) => !offer.includes(a)), ...r.missed];
    placed.push(...(r.blocks ?? []));
    openSpace.push(...r.openSpace.slice(inside.length));
    notes.push(...r.notes.filter((n) => !/^Access point/.test(n)));
    for (const k of ['through', 'crescents', 'courts'] as const) tiers[k] += r.tiers[k];
    made.push(...joined(r));
  } };

  // The grid, and the curvilinear style from the edges in, is one for each neighbourhood, on both sides of the street through it, where that serves the lots better than
  // a grid for each piece of land between the kept streets (SPEC 6.12).
  const most = input.lanes ? input.lanes.most + input.lanes.width / 2 : Math.max(d * (1 + SEARCH.squeeze), input.maxLotDepth ?? d);
  const worth = (land: Polygon, mine: readonly Centreline[]) => {
    const rest = taken.concat(inner), open = difference([land], [...rest, ...noBuild, ...reserved]).sort((a, b) => polygonArea(b) - polygonArea(a))[0] ?? land;
    const L = new Layout({ site: open, lotDepth: input.lanes?.lotDepth ?? d, bulbRadius: bulb, local: input.local, collector: input.collector, spacing: 0, courtLength: 0, sway: 0 });
    const put = (c: Centreline, width: number) => { const shape = shapeOf(c); L.push({ line: c, shape, width, bulb: c.culDeSac && bulb > 0 ? alongLine(shape, Math.max(0, lineLength(shape) - bulb)).at : null, parent: -1, side: 0 }); };
    for (const l of [...all, ...outside]) put({ ...l, points: l.shape, corner: 0 }, l.width);
    for (const c of mine) put(c, c.roadClass === input.collector.roadClass ? input.collector.width : input.local.width);
    const bad = weightOf(badMeetings([...there(), ...mine.map((c, i) => meetingLine({ ...c, id: `+${i}` }, input))], input.minAngle));
    const half = (d * (1 - SEARCH.squeeze)) / 2, free = difference([open], L.placed.flatMap((p) => L.rowOf(p))), thin = totalArea(free) - totalArea(intersection(offset(offset(free, -half), half), free));
    const steep = input.ground ? mine.reduce((sum, c) => sum + streetGrade(shapeOf(c), c.roadClass, input.ground!).over, 0) : 0;
    return goodFrontage(L, most) - HIERARCHY.frontageCost * mine.reduce((sum, c) => sum + lineLength(shapeOf(c)), 0) - (totalArea(intersection(L.unserved(), [open])) + 2 * Math.max(0, thin)) / d - HIERARCHY.meeting * bad - HIERARCHY.steepPrice[input.slope ?? 'balanced'] * steep;
  };
  const groups = (input.style === 'grid' || edgeLed) && !runOn.length ? neighbourhoodsOf(site, kept.streets, noBuild, d) : [], order: Polygon[] = [], left = new Set(cells);
  for (const g of groups) {
    const mine = cells.filter((c) => left.has(c) && totalArea(intersection([c], [g.land])) > 0.5 * polygonArea(c));
    // One area on its own is laid to its neighbourhood's record, with the streets outside it as they are.
    const spine = lines[g.spine]!, held = kept.frames?.find((f) => f.spine === spine.id);
    if (!mine.length || (kept.only && !held)) continue;
    for (const c of mine) left.delete(c);
    order.push(...mine);
    // As it is laid out piece by piece, and what that changed, so it can be taken back.
    const was = { missed: [...missed], placed: placed.length, openSpace: openSpace.length, notes: notes.length, made: made.length, bare, tiers: { ...tiers }, used: [...used], stations: stations.map((x) => x.length) };
    byCell(mine);
    const pieces = worth(g.land, made.slice(was.made));
    const now = { missed, placed: placed.slice(was.placed), openSpace: openSpace.slice(was.openSpace), notes: notes.slice(was.notes), made: made.slice(was.made), bare, tiers: { ...tiers }, used: [...used], stations: stations.map((x, i) => x.slice(was.stations[i]!)) };
    missed = was.missed; placed.length = was.placed; openSpace.length = was.openSpace; notes.length = was.notes; made.length = was.made; bare = was.bare; Object.assign(tiers, was.tiers);
    used.clear(); for (const p of was.used) used.add(p);
    stations.forEach((x, i) => { x.length = was.stations[i]!; });
    const doors = points.filter((p) => onRing(g.land, p.at) <= HIERARCHY.onEdge && !lines.some((l) => distToLine(p.at, l.shape) < l.width / 2));
    const shared: SharedGridInput = {
      land: g.land, site, noBuild, blocks: [...kept.blocks, ...placed.map((b) => b.polygon), ...reserved].filter((b) => totalArea(intersection([b], [g.land])) > 1),
      spine, inside: g.inside.map((i) => lines[i]!), round: [...g.round.map((i) => lines[i]!), ...outside.filter((l) => totalArea(intersection(bufferLine(l.shape, l.width / 2 + KEPT.touch), [g.land])) > KEPT.touch)],
      junctions: g.round.flatMap((i) => stations[i]!.map((j) => { const { at, dir } = alongLine(lines[i]!.shape, j.s); return { at, line: lines[i]!.id, from: go(at, pt(-dir.y * j.side, dir.x * j.side), 10) }; })),
      junctionSpacing: input.junctionSpacing, doors: doors.map((p) => p.at), local: input.local, bendRadius: edgeLed ? input.local.minRadius : input.bendRadius ?? 0, edgeDepth: d, row: rowDepths(d, input.maxLotDepth ?? d, input.lanes), blockLength: input.grid!.blockLength,
      minAngle: ((input.minAngle ?? 60) * Math.PI) / 180, ...(held ? { held } : {}),
      ...(sideStreets.length ? { along: sideStreets } : {}),
      ...(kept.only && area ? { only: { area, others: all.slice(lines.length) } } : {}),
    };
    // With rear lanes, streets are also tried a plain row apart, and every way is read with the best lanes its blocks can take:
    // the lanes and the streets are chosen together (SPEC 7.5). How the streets do without lanes still counts for half: it
    // holds how they meet, and their slope.
    const known = new Map<string, number>(), laneInput = (x: SharedGrid, blocks: readonly Polygon[]) => {
      const row = lines.concat(x.centrelines.map((c) => ({ ...lines[0]!, shape: shapeOf(c), width: input.local.width }))).flatMap((l) => bufferLine(l.shape, l.width / 2));
      return { blocks: difference([g.land], [...row, ...blocks, ...noBuild]), row, width: input.lanes?.width ?? 0, fixed: { land: blocks.map((polygon) => ({ polygon, park: !!kept.parks?.[kept.blocks.indexOf(polygon)] })), streetDepth: STREET_LOT * d }, ...(input.lanes?.streetsOnly ? { streetsOnly: true } : {}), ...(outside.length ? { outside: outside.flatMap((l) => bufferLine(l.shape, l.width / 2)) } : {}) };
    }, withLanes = (x: SharedGrid, blocks: readonly Polygon[]) => laneLand(laneInput(x, blocks), known) + (worth(g.land, x.centrelines) * d) / 2;
    const rows = input.lanes ? [shared, { ...shared, row: rowDepths(d, input.maxLotDepth ?? d) }] : [shared];
    // The curvilinear style shares the geometry, with corners as wide as its curves, and longer blocks where they do better (SPEC 6.22).
    const ways = edgeLed ? rows.flatMap((s) => [s, ...HIERARCHY.longer.map((k) => ({ ...s, blockLength: s.blockLength * k }))]) : rows;
    // Many ways come out the same, so each is read once.
    const seen = new Set<string>(), fresh = (s: SharedGridInput) => sharedGrids(s).flatMap((x) => { const k = x.centrelines.map((c) => c.points.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(' ')).sort().join('|'); return seen.has(k) ? [] : (seen.add(k), [{ s, x }]); });
    const read = ({ s, x }: { s: SharedGridInput; x: SharedGrid }) => ({ s, x, v: worth(g.land, x.centrelines), by: input.lanes ? withLanes(x, s.blocks) : 0 });
    type Try = ReturnType<typeof read>;
    const better = (a: Try | null, b: Try) => (!a || (input.lanes ? b.by > a.by + 1e-6 : b.v > a.v + 1e-6) ? b : a), pick = (l: readonly Try[]) => l.reduce<Try | null>(better, null);
    let best = pick(ways.flatMap(fresh).map(read));
    // What the person wants round a block comes before the score: streets are also set from the block, and a way that gives
    // more of it is used (SPEC 25.1). Among equals the score decides, so nothing is given up for a wish already met.
    const asks = shared.blocks.flatMap((polygon) => { const w = kept.wants?.[kept.blocks.indexOf(polygon)] ?? []; return w.length ? [{ polygon, wants: w }] : []; });
    let asked = false;
    if (best && asks.length) {
      const gives = (x: SharedGrid, blocks: readonly Polygon[]) => {
        const q = laneInput(x, blocks), near = offset(asks.map((a) => a.polygon), ROUND.across + 2 * d), land = q.blocks.filter((b) => totalArea(intersection(near, [b])) > 1);
        return wantsWorth(asks, { row: q.row, land, most: input.lanes?.most ?? d, lanes: input.lanes ? insertLanes({ ...q, blocks: land }).lanes.map((l) => ({ polygon: l.polygon, line: l.centreline })) : [] });
      };
      const row = shared.row.lane ? shared.row.lane + shared.row.target : shared.row.target, offs = [null, 0, row], first = best, had = gives(first.x, first.s.blocks);
      const give = (l: { s: SharedGridInput; x: SharedGrid }[]) => l.map((t) => ({ t, g: gives(t.x, t.s.blocks) }));
      const order = (l: ReturnType<typeof give>) => [...l].sort((p, q) => q.g.met - p.g.met || q.g.share - p.g.share);
      // Cross streets first, then streets behind the block, off the few best of those.
      const all = asks.flatMap((a) => {
        const way = first.x.frame.across, on = (low: number | null, high: number | null, near: number | null = null, far: number | null = null) => fresh({ ...shared, way, from: [{ block: a.polygon, low, high, near, far }] });
        const across = give(offs.flatMap((low) => offs.flatMap((high) => (low === null && high === null ? [] : on(low, high)))));
        const bases = [[null, null] as const, ...order(across).slice(0, 3).map(({ t }) => [t.s.from![0]!.low, t.s.from![0]!.high] as const)];
        return [...across, ...give(bases.flatMap(([low, high]) => offs.flatMap((near) => offs.flatMap((far) => (near === null && far === null ? [] : on(low, high, near, far))))))];
      }).filter(({ g: q }) => q.met > had.met || (q.met === had.met && q.share > had.share + ROUND.least / 100));
      const most = Math.max(0, ...all.map(({ g: q }) => q.met)), full = all.filter(({ g: q }) => q.met === most), top = Math.max(0, ...full.map(({ g: q }) => q.share));
      const won = pick(full.filter(({ g: q }) => q.share > top - ROUND.least / 100).map(({ t }) => read(t)));
      if (won) { best = won; asked = true; }
    }
    // The other layouts cannot follow a choice for the sides of the site, so the grid is used wherever it can be laid.
    const chosen = shared.round.some((l) => l.outside) || sideStreets.some((l) => totalArea(intersection(bufferLine(l, KEPT.touch), [g.land])) > KEPT.touch);
    if (best && (held || chosen || asked || best.v > pieces + 1e-6)) {
      const lots = blocksBetween({
        site: g.land, bulbRadius: bulb, lotDepth: d, accessPoints: points, parks: [...reserved, ...theirs.parks], shops: theirs.shops, fixed: kept.blocks, taken: [...kept.blocks, ...placed.map((b) => b.polygon), ...reserved, ...noBuild], ...(input.low?.length ? { low: input.low } : {}), ...(input.houses?.length ? { houses: input.houses } : {}),
        streets: [...lines.map((l) => ({ points: l.shape, corner: 0, width: l.width, main: roadRank(l.roadClass) > 0, court: !!l.culDeSac })), ...best.x.centrelines.map((c) => ({ points: c.points, corner: c.corner ?? 0, width: input.local.width, main: false, court: false }))],
      }, missed.filter((a) => { const at = a.at ?? a.near; return !at || pointInPolygon(at, g.land); }));
      // A fixed block that throws the two sides out of step could move a little. That is the person's to say.
      if (kept.slide?.some(Boolean) && !kept.only) {
        const own = shared.blocks.map((b) => kept.blocks.indexOf(b)), help = slideThatHelps(best.s, best.x, own.map((i) => i >= 0 && !!kept.slide![i]), difference([g.land], [...row, ...noBuild, ...reserved]));
        // With lanes, the new place must still be better once the lanes are laid.
        const there = help ? best.s.blocks.map((b, i) => (i === help.index ? help.slide.ring : b)) : [];
        if (help && (!input.lanes || withLanes(help.grid, there) > best.by)) {
          // What accepting it would cost is said with it, before the person decides.
          const loses = !!input.lanes && laneBeside(laneInput(best.x, best.s.blocks), best.s.blocks[help.index]!) && !laneBeside(laneInput(help.grid, there), help.slide.ring);
          slides[own[help.index]!] = { ...help.slide, ...(loses ? { losesLane: true as const } : {}) };
        }
      }
      placed.push(...lots.placed);
      missed = [...missed.filter((a) => { const at = a.at ?? a.near; return at && !pointInPolygon(at, g.land); }), ...lots.missed];
      made.push(...best.x.centrelines); frames.push(kept.only ? held! : best.x.frame); tiers.through += best.x.centrelines.length;
      for (const p of doors) if (best.x.centrelines.some((c) => distToLine(p.at, c.points) < KEPT.join)) used.add(p);
      // Where its streets meet the ones round it, so the next neighbourhood lines up with them.
      for (const c of best.x.centrelines) { const q = shapeOf(c); for (const [e, back] of [[q[0]!, q[1]!], [q[q.length - 1]!, q[q.length - 2]!]] as const) for (const i of g.round) {
        const at = stationOf(lines[i]!.shape, e), dir = alongLine(lines[i]!.shape, at.s).dir;
        if (at.d < 0.1) stations[i]!.push({ s: at.s, side: dir.x * (back.y - e.y) - dir.y * (back.x - e.x) > 0 ? 1 : -1 });
      } }
      continue;
    }
    ({ missed } = now); placed.push(...now.placed); openSpace.push(...now.openSpace); notes.push(...now.notes); made.push(...now.made); bare = now.bare; Object.assign(tiers, now.tiers);
    used.clear(); for (const p of now.used) used.add(p);
    now.stations.forEach((x, i) => stations[i]!.push(...x));
  }
  const alone = cells.filter((c) => left.has(c));
  order.push(...alone);
  byCell(alone);
  if (waits.length) {
    const spare = [...kept.blocks, ...placed.map((b) => b.polygon), ...reserved, ...noBuild];
    const got = blocksBetween({ site, bulbRadius: bulb, lotDepth: d, accessPoints: points, parks: [...reserved, ...theirs.parks, ...placed.filter((b) => b.use === 'park').map((b) => b.polygon)], shops: [...theirs.shops, ...placed.filter((b) => b.use === 'commercial' || b.use === 'mixed_use').map((b) => b.polygon)], fixed: kept.blocks, taken: spare, low, ...(input.houses?.length ? { houses: input.houses } : {}),
      streets: [...all.map((l) => ({ points: l.shape, corner: 0, width: l.width, main: roadRank(l.roadClass) > 0, court: !!l.culDeSac })), ...made.slice(runOn.length).map((c) => ({ points: c.points, corner: c.corner ?? 0, width: input.local.width, main: false, court: !!c.culDeSac }))] }, waits);
    placed.push(...got.placed);
    missed.push(...got.missed);
  }
  // Why it is there, so the person can judge it (SPEC 6.8).
  for (const b of placed.filter((x) => ponds.some((a) => a.item === x.item))) {
    const m = centroid(b.polygon.outer), q = low![placed.filter((x) => x.use === 'stormwater').indexOf(b) % low!.length]!, to = Math.hypot(q.x - m.x, q.y - m.y), off = Math.min(...[...kept.blocks, ...reserved, ...placed.filter((x) => x !== b).map((x) => x.polygon)].map((p) => distToLine(m, [...p.outer, p.outer[0]!])));
    notes.push(`Why the stormwater pond is there: of the places with room, it balances being near ${input.ground ? 'where the levels show most water leaving the site' : 'the nearest mapped stream'} with being clear of the parks, shops and fixed blocks. It is about ${Math.round(to / 10) * 10} m from there${Number.isFinite(off) ? `, and about ${Math.round(off / 10) * 10} m from the nearest park, shops or fixed block` : ''}. ${input.ground ? '' : 'No ground levels are loaded, so this does not show that the land there is low. '}Move it, or remove it from the block list.`);
  }
  // An access point beside a kept street, with no street of its own yet, is joined to it.
  for (const p of points) {
    if (used.has(p) || all.some((l) => distToLine(p.at, l.shape) < KEPT.join) || (area && onRing(area, p.at) > KEPT.join)) continue;
    const near = lines.map((l) => ({ l, ...stationOf(l.shape, p.at) })).sort((a, b) => a.d - b.d)[0];
    const at = near && alongLine(near.l.shape, near.s).at;
    if (at && near.d <= near.l.width / 2 + 2 * d && totalArea(difference(corridor(p.at, at, local / 2), [...free, ...row])) < local) made.push({ id: 'A', points: [p.at, at], roadClass: input.local.roadClass, ...(p.movement === 'future-connection' ? { futureConnection: true } : {}) });
    else {
      const wet = noBuild.some((g) => onRing(g, p.at) <= KEPT.join || pointInPolygon(p.at, g));
      notes.push(wet ? `Needs a decision: Access point ${access.indexOf(p) + 1} opens onto land to keep clear, so no street joins it. A street there needs the approval of the authority for that land. Or remove the access point.` : `Access point ${access.indexOf(p) + 1} is not joined to a street: draw one from it.`);
    }
  }
  const fresh = made.map((c, i) => ({ ...c, id: `N${i + 1}` })), openLand = [...openSpace];
  const out: KeptLayout = { centrelines: fresh, notes: [...new Set(notes)], openSpace: openLand, tiers, blocks: placed, missed, ...(area ? { area } : {}), ...(frames.length ? { frames } : {}), ...(slides.some(Boolean) ? { slides } : {}) };
  if (!load || !(fresh.length || lines.length)) return out;
  // The classes come from the traffic of the whole network. A street the person keeps keeps its class.
  const own = all.filter((l) => !runOn.some((o) => o.id === l.id)), stay = new Set(own.map((l) => l.id)), c = classByTraffic({ site, empty: given.clear ?? noBuild, lines: [...own, ...fresh] as Centreline[], access: points, collector: input.collector.roadClass, load, fixed: stay });
  return { ...out, centrelines: c.lines.filter((l) => !stay.has(l.id)), traffic: c.traffic, notes: [...out.notes, ...(c.heavy.length && !bare ? [`${c.heavy.length === 1 ? 'One street you kept' : `${c.heavy.length} streets you kept`} would carry more traffic than a local street should. Change ${c.heavy.length === 1 ? 'its' : 'their'} class to a collector, or add a way in.`] : [])] };
}

const onEdge = (b: Polygon, cell: Polygon) => b.outer.some((q) => onRing(cell, q) < KEPT.touch || !pointInPolygon(q, cell));

/** A line without the vertices that lie on the straight between their neighbours. */
function straight(q: readonly Pt[]): Pt[] {
  return q.filter((p, i) => {
    const a = q[i - 1], b = q[i + 1];
    if (!a || !b) return true;
    const u = sub(p, a), v = sub(b, p);
    return Math.abs(u.x * v.y - u.y * v.x) > 1e-3 * len(u) * len(v) || u.x * v.x + u.y * v.y < 0;
  });
}
