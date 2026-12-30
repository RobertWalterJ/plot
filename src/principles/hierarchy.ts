/**
 * Street hierarchy and layout styles (SPEC 6.1, 6.3, 22.5, 22.6). One entry point,
 * `proposeStreetLayout`, lays out a site's streets in one of three styles:
 *
 * - `hierarchy` (curvilinear): through streets joining the access points first, then
 *   crescents on the parallel-band grid where land within a lot depth of a street is
 *   still unserved, then courts for what is left.
 * - `grid`: streets two lot depths apart one way and a block length apart the other,
 *   aligned to an orientation preference.
 * - `cluster`: a conservation subdivision: compact development nodes served from the
 *   access points, the rest of the site kept as conservation blocks (conservation.ts).
 *
 * Reserved park polygons (22.6), when given, are cut out of the site before the first
 * street is placed, and their edges count as frontage: a street is run along each park
 * edge that faces developable land, so lots face the park across it.
 *
 * Pure functions. Widths and the turning circle come from the ruleset through the
 * caller; lot depth, spacings and block length are design inputs; every other number
 * here is a search setting (named in HIERARCHY below), not a planning standard.
 */
import type { SlopeChoice } from './presets.ts';
import { badMeetings, MEET } from './streetMeetings.ts';
import { slopeCost, streetGrade } from './streetGrade.ts';
import { classByTraffic, type StreetLoad, type StreetTraffic } from './streetClasses.ts';
import { blockAmongCells, isLarge, placeBlocks, rangeOf, relationsOf, type BlockAsk, type BlockSite, type PlacedBlock, type Relation } from './blocks.ts';
import { bounds, bufferLine, closestOnSegment, difference, intersection, labelPoint, lineLength, offset, offsetRound, pointInPolygon, polygon, polygonArea, pt, rotatePt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { fillet, filletPolyline, leastSampledRadius, sampleAlignment } from '../geometry/alignment.ts';
import { circlePolygon } from '../generators/roads/ends.ts';
import type { Centreline } from '../generators/roads/index.ts';
import {
  add, alongLine, BOX_SLACK, boxDist, boxOfLine, bendSpacing, bindAll, courtEndOf, densify, junctionsOn, LINED_UP, collectorOffsets, crossesRing, distToLine, edgeDist, inside, Layout, longAxis, proposeCollector, layoutWithCollector, renumber, repair, reseat, SEARCH, roundedLine, spinePlaced, unit,
  type AccessPoint, type CurvilinearInput, type LinedSite, type Placed, type Proposal, type ClassSpec,
} from './curvilinear.ts';
import { accessGate, isEntry, NETWORK } from './boundary.ts';
import { classShort, entersSquare, entriesOf, joinEntries, MAIN, mainStreets, intoDeepLand, roadRank, squareMains, type Entry } from './mainStreets.ts';
import { checkNetwork } from '../generators/roads/networkCheck.ts';
import { settleCorners } from './corners.ts';
import { proposeConservation, stationsOf, withoutHoles } from './conservation.ts';

export type LayoutStyle = 'hierarchy' | 'grid' | 'cluster';

/** Grid style settings (SPEC 6.1). Design defaults, not standards. */
export interface GridStyle {
  /** Distance between cross streets, centreline to centreline (m): from the typology (a whole number of lots) via the caller. */
  blockLength: number;
  /** 'site': along the site's long axis (or the access points); 'east-west': within `tolerance` of east-west where that fits; a number: this bearing in degrees. */
  orientation: 'site' | 'east-west' | number;
  /** Which way east is (radians), where the streets are worked out in a frame of their own (SPEC 26.15); 0 where left out. */
  east?: number;
  /** How far from east-west the 'east-west' preference may turn (degrees). */
  tolerance: number;
}

/** Cluster (conservation subdivision) settings (SPEC 6.3, 22.5). Design defaults, not standards. */
export interface ClusterStyle {
  /** Share of the land, less natural features, kept as conservation blocks (0 to 1); the development nodes hold the rest. */
  openSpaceShare: number;
  /** How far development nodes keep off natural features, in lot depths. */
  featureSetback: number;
  /** Least open land between the blocks the person asked for, a group of their own, and the groups of houses (m). */
  groupGap: number;
}

export interface StreetLayoutInput extends CurvilinearInput {
  /** What the later stage makes of a finished layout and its blocks, so routes are compared as they end up (reachTheRest in the app). */
  complete?: (r: StreetLayout, site: Polygon) => StreetLayout;
  /** Lay the streets from the edges in, for the curvilinear style: corners as wide as its curves, and longer blocks with fewer crossings where they do better (SPEC 6.22). */
  edgeLed?: boolean;
  /** For the curvilinear style: lay it out from the edges in and off a main street, and keep the better; or only one of them (SPEC 6.22). Left out, off a main street, as when only part of a plan is laid out. */
  lead?: 'best' | 'edges' | 'main';
  /** The worth of a layout this one is compared with (edgesOrMain). */
  beat?: number;
  /** Stop before the finishing steps where the layout is one of several to compare (StreetLayout.finish). */
  rough?: boolean;
  style: LayoutStyle;
  /** The traffic the homes would make: streets that collect more than a local street should are drawn as collectors. */
  load?: StreetLoad;
  /** The local street between the narrowest and the collector, where the standard has one. */
  link?: ClassSpec;
  /** Reserved park polygons (SPEC 22.6), cut out before streets; their edges are frontage. */
  /** Blocks the person asked for, placed beside the main street before the streets are laid. */
  blocks?: readonly BlockAsk[];
  /** Blocks already placed, and the main street they front (set by aroundBlocks). */
  placed?: readonly Polygon[];
  /** The parks and ponds among them: a street runs along each edge that would otherwise have back yards on it. */
  lined?: readonly Polygon[];
  main?: readonly Placed[];
  reserved?: readonly Polygon[];
  /** The sharpest angle two streets may meet at (degrees), where a standard sets one. */
  minAngle?: number;
  /** Least distance along a street between two junctions on opposite sides that do not line up (m): a design spacing (rulesets/OPEN_QUESTIONS.md). */
  junctionSpacing: number;
  grid?: GridStyle;
  /** On sloping ground, how much frontage the streets give up to run less steeply. 'balanced' where not given. */
  slope?: SlopeChoice;
  /** Outside radius of the street line at a right-angle bend (m), from the town's standard or the design default. */
  bendRadius?: number;
  /** Blocks the person fixed in their exact shape: no street, nor the rounding of its bends, takes any of one. */
  exact?: readonly Polygon[];
  /** Rear lanes on: the lane and the lots beside it (m), for the grid to space its blocks by. */
  lanes?: { width: number; lotDepth: number; least: number; most: number; streetsOnly?: boolean };
  cluster?: ClusterStyle;
  /** No-build land (the survey's limit-line areas, the person's own open space): no street enters it, in any style, and lots back onto it. */
  noBuild?: readonly Polygon[];
  /** How much farther than its own half width a street round land inside the site stands off it (m; set where one would reach onto it). */
  edgeOff?: number;
  /** The site is what is left beside no-build land, whose mapped edge is ragged: streets along it are eased (set by aroundNoBuild). */
  ragged?: boolean;
  /** Beside streets the person keeps: grid streets that leave land too thin for lots are left out (set by layoutAroundKept). */
  trim?: boolean;
  /** Natural features kept whole (the survey's respected regions); the cluster style keeps its nodes off them. */
  features?: readonly Polygon[];
  /** Design default: frontage or walkway width a conservation block needs for access (m; OpenSpaceParams.conservationAccessWidth). */
  conservationAccessWidth?: number;
}

export interface StreetLayout extends Proposal {
  /** The traffic the classes were set from, and the streets before any was changed by it. */
  traffic?: StreetTraffic;
  plain?: Centreline[];
  /** What the search made of this network (networkWorth, less its bad meetings), where it compared several. */
  worth?: number;
  /** Land no street reaches (m2), where the search measured it, and the pieces it lies in once finished. */
  far?: number;
  farLand?: Polygon[];
  /** On a rough layout: does the finishing. */
  finish?: () => StreetLayout;
  /** Blocks placed for the brief, cut out before the streets. */
  blocks?: PlacedBlock[];
  /** Blocks asked for that found no room. */
  missed?: BlockAsk[];
  /** Open space the layout reserved (the input's reserved parks, plus conservation blocks in the cluster style). */
  openSpace: { polygon: Polygon; use: 'park' | 'landscape' | 'conservation' }[];
  /** How many streets of each tier were placed. */
  tiers: { through: number; crescents: number; courts: number };
  /** Separate groups of houses (the cluster style). */
  groups?: number;
}

/** Search settings for the hierarchy. None is a planning standard. */
export const HIERARCHY = {
  /** What a bad meeting of two streets costs, in metres of lot frontage: more than any gain in lots, so a layout without one is kept where there is one. */
  meeting: 2000,
  /** How far the end of a grid street may move along the street round the edge to meet it well (street widths), and the most it bends there (radians). */
  endReach: 3,
  endTurn: (60 * Math.PI) / 180,
  /** Moves the earlier way of putting street ends right may make, and how many of the best layouts of a large site it is tried on. */
  reaimRounds: 6,
  reaimBest: 2,
  /** The layout from the earlier way stays unless the other is worth more by this share of its street length (m of frontage per m of street). */
  steady: 0.05,
  /** Longer blocks tried from the edges in, as multiples of the block length: walkways are cut across them later. */
  longer: [1.5, 2],
  /** The main street stays unless it leaves more land than this out of reach that streets from the edges reach (lot depths squared): lots take in less. */
  leftBehind: 4,
  /** How far behind (m of frontage per m of street) a large layout off a main street is before its finishing is left out. */
  hopeless: 0.25,
  /** Other routes tried for the main street, of each kind, and the land out of reach in one piece that asks for them (blocks of two rows and a street). */
  routes: 3,
  /** How many of them are finished and compared as they end up. */
  routeFinal: 2,
  routeLand: 1,
  /** What a planning relationship is worth beside street frontage (m): about one face of a block. A preference, so a much better layout can still outweigh it. */
  relation: 120,
  /** A drawn curve is kept to within this of its line where its points are thinned (m). */
  thin: 0.05,
  /** The most blocks a grid is set by. */
  frames: 4,
  /** A corner of a street round a block sharper than this is cut off (radians off straight). */
  sharp: (95 * Math.PI) / 180,
  /** Station step along a parent street when looking for crescent legs (m). */
  station: 4,
  /** How far a street beside a ragged edge may stray from it to run straight, as a share of a lot depth. */
  ease: 0.15,
  /** An edge within this of the site's long axis runs along it (radians): the axis is searched in whole degrees. */
  alongEdge: Math.PI / 90,
  /** Share of the lengthwise edges that must agree for the property lines to set the grid's direction. */
  edgesAgree: 0.5,
  /** An access point within this of a part's edge is on it (m): a drawing tolerance. */
  onEdge: 0.5,
  /** A corner that turns more than this is a street bend, not a curve (radians). */
  bendTurn: Math.PI / 4,
  /** The side of a site the grid may run parallel to turns no more than this at one corner (radians). */
  sideTurn: Math.PI / 4,
  /** Cross streets that draw together keep this share of a block length between them, and a block takes another between two where it would leave each part this share. */
  shortBlock: 0.6,
  splitBlock: 0.75,
  /** Of a straight part cut in two at its middle, the share a curve may take: a little straight is left where the pieces meet. */
  endTangent: 0.42,
  /** Places across the site its depth is read at. */
  spans: 9,
  /** Leg positions tried inward from each end of a run of good band, over one court spacing. */
  legTries: 4,
  /** A crescent is kept when it serves at least this share of a lot depth per metre of street (the hierarchy prefers crescents to courts, so less than SEARCH.worth). */
  crescentWorth: 0.35,
  /** Shortest run of band, between its legs, worth a crescent, in court spacings. */
  minRun: 1,
  /** How far past the end of its band a crescent's leg may stand, in court spacings, and the step it is tried at (m). */
  cornerOut: 0.75,
  cornerStep: 8,
  /** Shares of the band's distance such a leg runs before the corner is cut off. */
  cornerCuts: [0.4, 0.55, 0.7, 0.85],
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
  /** Main street sets from the access points laid out in full. */
  mainOptions: 4,
  /** On a site over this area (m²) each layout takes seconds, so half the options are laid out and only the best `finished` of them are filled in. */
  largeSite: 250000,
  finished: 3,
  /** Metres of frontage a metre of dead end past the longest court costs. */
  deepCost: 2,
  /** Metres of well-fitted frontage a metre of street must earn when two networks are compared. */
  frontageCost: 1,
  /** Turns tried for a grid on sloping ground, in degrees from its own bearing. */
  gridTurns: [15, 30, 45, -30, -15],
  /** Most of its over-steep street a layout made for the slope may keep, as a share. */
  steepKeeps: 0.75,
  /** The frontage (m) such a layout may give up for each metre of street once over the limit that it saves, by what the person chose. */
  steepPrice: { lots: 0, balanced: 2, land: 8 },
  /** How much farther out a street round land no street may enter is tried (m), where a wider street or a rounded corner would reach onto it. */
  edgeOff: [2, 4, 6],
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
  // A line whose box the ray stays clear of is not crossed, so most streets are passed over without a look.
  const b = boxOfLine(line), x = at.x + n.x * cap, y = at.y + n.y * cap;
  if (Math.min(at.x, x) > b.x1 + BOX_SLACK || Math.max(at.x, x) < b.x0 - BOX_SLACK || Math.min(at.y, y) > b.y1 + BOX_SLACK || Math.max(at.y, y) < b.y0 - BOX_SLACK) return best;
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

/** One step along a street: its middle, its length, and a point on each edge of the right-of-way with the way straight out from it. */
interface Station { m: Pt; step: number; out: { from: Pt; n: Pt }[] }
/** What a street's stations meet, kept while the street keeps its shape: the search moves one street at a time. */
interface Sight { width: number; cap: number; at: Station[]; edges: WeakMap<Polygon, Float64Array>; others: WeakMap<readonly Pt[], { width: number; inside: Uint8Array; ray: Float64Array }> }
const sights = new WeakMap<readonly Pt[], Sight>();

function sightOf(p: Placed, cap: number): Sight {
  const kept = sights.get(p.shape);
  if (kept && kept.width === p.width && kept.cap === cap) return kept;
  const pts = densify(p.shape, HIERARCHY.station), at: Station[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k]!, b = pts[k + 1]!, step = len(sub(b, a));
    if (step < 1e-9) continue;
    const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2), t = unit(sub(b, a));
    at.push({ m, step, out: [1, -1].map((side) => { const n = pt(-t.y * side, t.x * side); return { from: add(m, n, p.width / 2), n }; }) });
  }
  const v: Sight = { width: p.width, cap, at, edges: new WeakMap(), others: new WeakMap() };
  sights.set(p.shape, v);
  return v;
}
/** For each station of a street: is it inside the other street's right-of-way, and how far out is that street on each side. */
function meets(s: Sight, o: Placed) {
  const kept = s.others.get(o.shape);
  if (kept && kept.width === o.width) return kept;
  const box = boxOfLine(o.shape), need = o.width / 2 + s.width / 2;
  const inside = Uint8Array.from(s.at, ({ m }) => (boxDist(m, box) < need + BOX_SLACK && distToLine(m, o.shape) < need ? 1 : 0));
  const ray = Float64Array.from(s.at.flatMap(({ out }) => out.map(({ from, n }) => rayToLine(o.shape, from, n, s.cap))));
  const v = { width: o.width, inside, ray };
  s.others.set(o.shape, v);
  return v;
}

/**
 * Street frontage that faces land of a depth lots fit well, in metres: at stations along each
 * street, each side, the land straight out to the site edge should hold one row of lots, and the
 * land out to another street two rows back to back, each between a squeezed lot depth and the
 * deepest lot. Frontage inside another street's right-of-way (at a junction) does not count.
 * Lot fabric follows this more closely than the share of land a street reaches. `most` holds it to a shallower lot.
 */
export function goodFrontage(L: Layout, most?: number, graded = false): number {
  const { lotDepth: d, site } = L.input;
  const deep = Math.max(d, most ?? L.input.maxLotDepth ?? d);
  const lo = d * (1 - SEARCH.squeeze);
  const cap = 4 * deep;
  let total = 0;
  L.placed.forEach((p, i) => {
    const s = sightOf(p, cap), others = L.placed.flatMap((o, j) => (j === i ? [] : [meets(s, o)]));
    let edges = s.edges.get(site);
    if (!edges) { edges = Float64Array.from(s.at.flatMap(({ out }) => out.map(({ from, n }) => rayToEdge(site, from, n, cap)))); s.edges.set(site, edges); }
    for (let k = 0; k < s.at.length; k++) {
      if (others.some((o) => o.inside[k])) continue;
      for (let q = 2 * k; q < 2 * k + 2; q++) {
        const edge = edges[q]!;
        let street = cap, width = 0;
        for (const o of others) if (o.ray[q]! < street) { street = o.ray[q]!; width = o.width; }
        const ok = street < edge ? street - width / 2 >= 2 * lo && street - width / 2 <= 2 * deep : edge >= lo && edge <= deep;
        if (!graded || ok) { if (ok) total += s.at[k]!.step; continue; }
        // Graded: lots are cut at depths a little past these too, so frontage there counts for less, not for nothing. A row
        // between two streets too close for two rows stands on one of them only.
        const row = street < edge ? (street - width / 2) / 2 : edge, top = Math.max(deep, L.input.maxLotDepth ?? deep), low = d * (1 - 2 * SEARCH.squeeze);
        const part = row < lo ? (row - low) / (lo - low) : row <= top ? 1 - (0.5 * (row - deep)) / Math.max(1e-6, top - deep) : 0;
        total += s.at[k]!.step * Math.max(0, part, street < edge && 2 * row >= lo && 2 * row <= top ? 0.5 : 0);
      }
    }
  });
  return total;
}

const middleOf = (r: readonly Pt[]) => labelPoint(polygon([...r]));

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
  if (input.noBuild?.length) return aroundNoBuild(input);
  if (input.style === 'hierarchy' && input.grid && (input.lead === 'best' || input.lead === 'edges')) return edgesOrMain(input);
  if (input.blocks?.length) return input.style === 'cluster' && input.cluster ? centreInGreen(input) : aroundBlocks(input);
  // A rough layout, to compare several: the search is done and the finishing left to the one that is chosen.
  if (input.rough && input.style === 'hierarchy' && !input.ground) { const r = proposeHierarchy(input), { finish, ...own } = r; return finish ? { ...own, finish: () => classed({ ...input, rough: false }, finish()) } : classed({ ...input, rough: false }, own); }
  return classed(input, onGround(input, input.style === 'grid' ? proposeGridStyle : input.style === 'cluster' && input.cluster ? proposeConservation : (x) => proposeHierarchy(x)));
}

/** Where the roads outside single out two busier than the rest: do streets of the main class join those two ways in? True where they single out none. */
function joinsBusier(lines: readonly Centreline[], input: StreetLayoutInput): boolean {
  const ways = entriesOf(input).map((e) => ({ at: e.at, rank: roadRank(e.access.externalClass) })).sort((a, b) => b.rank - a.rank);
  if (ways.length < 3 || ways[1]!.rank === ways[2]!.rank) return true;
  const main = lines.filter((c) => c.roadClass === input.collector.roadClass).map(shapeOf), ends = (l: readonly Pt[]) => [l[0]!, l[l.length - 1]!];
  const reached = new Set(main.filter((l) => distToLine(ways[0]!.at, l) < NETWORK.join));
  for (let n = -1; n !== reached.size;) { n = reached.size; for (const l of main) if (!reached.has(l) && [...reached].some((o) => ends(l).some((q) => distToLine(q, o) < NETWORK.join) || ends(o).some((q) => distToLine(q, l) < NETWORK.join))) reached.add(l); }
  return [...reached].some((l) => distToLine(ways[1]!.at, l) < NETWORK.join);
}

/** Land kept open under a street that is only the arithmetic of two shared edges (m2). */
export const KEPT_TOLERANCE = 0.5;

/** The land kept open that streets take (m2), each at the width its class gives it. */
function landTaken(lines: readonly Centreline[], input: Pick<StreetLayoutInput, 'collector' | 'link' | 'local'>, land: readonly Polygon[]): number {
  if (!land.length || !lines.length) return 0;
  const width = (c: Centreline) => (c.roadClass === input.collector.roadClass ? input.collector : c.roadClass === input.link?.roadClass ? input.link : input.local).width;
  return totalArea(intersection(union(lines.flatMap((c) => bufferLine(shapeOf(c), width(c) / 2))), [...land]));
}

/**
 * The curvilinear style laid out two ways, and the better kept (SPEC 6.22): from the edges in, as ordinary draft plans
 * are (the shared geometry of the grid style, with wider corners and longer blocks), and off a main street between the
 * ways in, with its loops and courts. Both are compared as they end up, at the widths their classes give: a layout that
 * takes land kept open is out where the other does not. The one off a main street stays unless it
 * leaves a good deal more land out of reach, or in blocks larger than they may be. Then the better is used, and where the two come out level (their worths within
 * `HIERARCHY.steady` of the street length, which is less than the estimate can tell apart) the one that reaches the land.
 */
function edgesOrMain(input: StreetLayoutInput): StreetLayout {
  const { lead, ...rest } = input, d = input.lotDepth;
  const edges = proposeStreetLayout({ ...rest, style: 'grid', edgeLed: true }), alone = (): StreetLayout => proposeStreetLayout({ ...rest, lead: 'main' });
  if (!edges.centrelines.length) return alone();
  if (lead === 'edges') return edges;
  const spec = (c: Centreline) => (c.roadClass === input.collector.roadClass ? input.collector : c.roadClass === input.link?.roadClass ? input.link : input.local), entries = entriesOf(input);
  const read = (r: StreetLayout) => {
    const end = input.complete ? input.complete({ ...r, blocks: r.blocks ?? [], missed: r.missed ?? [] }, input.site) : r, blocks = end.blocks ?? [], reserved = input.reserved ?? [];
    const L = new Layout({ ...input, site: developable(input.site, [...reserved, ...blocks.map((b) => b.polygon)]) });
    for (const c of end.centrelines) L.push(spinePlaced(c, { collector: spec(c), bulbRadius: input.bulbRadius }));
    const lost = relationsOf(blocks, input.blocks ?? [], reserved, end.centrelines.filter((c) => c.roadClass === input.collector.roadClass).map((c) => ({ line: shapeOf(c), width: input.collector.width }))).filter((x) => !x.ok);
    const takes = landTaken(end.centrelines, input, [...(input.clear ?? []), ...(input.exact ?? [])]);
    // Beside land kept open frontage just past the even depths counts for less, not for nothing, for both alike (SPEC 6.16).
    const more = input.clear?.length ? goodFrontage(L, d * (1 + SEARCH.squeeze), true) - goodFrontage(L) : 0;
    // Land a block takes past the most it may be is no better used than land no street reaches: it was not asked for.
    const beyond = blocks.reduce((s, b) => { const ask = input.blocks?.find((x) => x.item === b.item); return s + (ask ? Math.max(0, polygonArea(b.polygon) - rangeOf(ask).most) : 0); }, 0);
    return { r, takes, joins: joinsBusier(end.centrelines, input), missed: end.missed?.length ?? 0, lost, beyond, far: totalArea(L.unserved()), length: L.length(), steep: input.ground ? L.placed.reduce((s, p) => s + streetGrade(p.shape, p.line.roadClass, input.ground!).over, 0) : 0, worth: networkWorth(L, entries) + more - meetingCost(L, input.minAngle) - HIERARCHY.relation * lost.length };
  };
  const a = read(edges), b = read(proposeStreetLayout({ ...rest, lead: 'main', beat: a.worth }));
  if (!b.r.centrelines.length) return edges;
  const kept = (x: typeof a) => x.takes < KEPT_TOLERANCE, first = kept(a) !== kept(b) ? kept(a) : b.joins && !a.joins ? false : a.missed !== b.missed ? a.missed < b.missed : a.steep > b.steep + 1e-6 || b.far + b.beyond - a.far - a.beyond <= HIERARCHY.leftBehind * d * d ? false : a.worth > b.worth - HIERARCHY.steady * Math.max(a.length, b.length);
  const ha = (v: number) => (v / 10_000).toFixed(1), used = first ? a : b, other = first ? b : a;
  const why = `Plot laid the streets out from the edges of the site in, and off a main street between the ways in. ${first ? 'The first is used' : 'The second is used'}: it leaves ${ha(used.far)} ha with no street near, against ${ha(other.far)} ha${used.missed < other.missed ? `, and has room for ${other.missed - used.missed} more of the blocks` : ''}.`;
  return { ...used.r, notes: [why, ...used.r.notes.filter((n) => !/^Plot compared \d+ routes/.test(n) || !first)] };
}

/** The streets with the classes their traffic gives, and set clear of land they then reach onto. */
function classed(input: StreetLayoutInput, r: StreetLayout): StreetLayout {
  if (!input.load || !r.centrelines.length || !input.accessPoints?.length) return r;
  const c = classByTraffic({ site: input.site, empty: input.clear ?? input.noBuild, lines: r.centrelines, access: input.accessPoints, collector: input.collector.roadClass, load: input.load });
  const own: StreetLayout = { ...r, centrelines: c.lines, traffic: c.traffic, plain: r.centrelines };
  // A street that traffic made wider than it was placed for, or that rounds a sharp corner, reaches onto the land it
  // runs beside. The streets round that land are placed again a little farther out, as far as it takes.
  const hold = [...(input.clear ?? []), ...(input.exact ?? [])];
  if (!hold.length || input.edgeOff !== undefined) return own;
  const widths: Record<string, number> = { [input.collector.roadClass]: input.collector.width, ...(input.link ? { [input.link.roadClass]: input.link.width } : {}) };
  const over = (x: StreetLayout) => totalArea(intersection(x.centrelines.flatMap((l) => bufferLine(filletPolyline(l.points, l.corner ?? 0), (widths[l.roadClass] ?? input.local.width) / 2)), hold));
  let best = own, least = over(own);
  for (const more of HIERARCHY.edgeOff) {
    if (least < 0.5) break;
    const x = proposeStreetLayout({ ...input, edgeOff: more }), o = x.centrelines.length ? over(x) : Infinity;
    if (o < least) { best = x; least = o; }
  }
  return best;
}

/** A network and its site, as drawn, for placing blocks between its streets. */
export interface StreetedSite {
  site: Polygon;
  streets: readonly { points: readonly Pt[]; corner: number; width: number; main: boolean; court: boolean }[];
  bulbRadius: number;
  lotDepth: number;
  accessPoints?: readonly AccessPoint[];
  /** Land no block may take. */
  taken: readonly Polygon[];
  parks: readonly Polygon[];
  low?: readonly Pt[] | undefined;
  /** Sides of the site with existing houses beside them. */
  houses?: readonly (readonly Pt[])[];
  /** Shops, and blocks of any use, that the person fixed. */
  shops?: readonly Polygon[]; fixed?: readonly Polygon[];
}

/** What the site's edges and ground say about where blocks go: low ground for ponds, existing houses to keep clear of. */
const lowOf = (input: Pick<CurvilinearInput, 'ground' | 'houses' | 'low'>) => ({ ...(input.low?.length ? { low: input.low } : input.ground?.low?.length ? { low: input.ground.low } : {}), ...(input.houses?.length ? { houses: input.houses } : {}) });

function landBetween(g: StreetedSite): BlockSite {
  const streets = g.streets.map((s) => ({ ...s, line: filletPolyline([...s.points], s.corner) }));
  const row = union(streets.flatMap((s) => [...bufferLine(s.line, s.width / 2), ...(s.court && g.bulbRadius > 0 ? [circlePolygon(alongLine(s.line, lineLength(s.line) - g.bulbRadius).at, g.bulbRadius, 0.5)] : [])]));
  return { site: g.site, streets, entries: byClass(g), free: difference([g.site], [...row, ...g.taken]), parks: g.parks, lotDepth: g.lotDepth, ...(g.low?.length ? { low: g.low } : {}), ...(g.houses?.length ? { houses: g.houses } : {}), ...(g.shops?.length ? { shops: g.shops } : {}), ...(g.fixed?.length ? { fixed: g.fixed } : {}) };
}

/** The ways in, the highest class of outside road first. */
const byClass = (g: Pick<CurvilinearInput, 'site' | 'accessPoints'>) => [...entriesOf(g)].sort((a, b) => roadRank(b.access.externalClass) - roadRank(a.access.externalClass)).map((e) => e.at);

/** Blocks on a network that stays as it is: what fits between its streets, and what does not. */
export const blocksBetween = (g: StreetedSite, asks: readonly BlockAsk[], centre?: Pt) => placeBlocks({ ...landBetween(g), ...(centre ? { centre } : {}) }, asks);

/** What is lost where a planning relationship does not hold, for a note. */
const RELATION_LOST: Record<Relation['id'], string> = { 'civic-park': 'the civic site would not be beside a park', 'school-park': 'the school would not be beside a park', 'shops-park': 'the shops would not be beside the park', 'shops-main': 'some shops would not be on the main street', 'asked-place': 'a block would not be near the place you marked for it' };
/** How far a line turns along its length (radians). */
const turning = (l: readonly Pt[]) => l.slice(2).reduce((t, q, i) => t + Math.abs(turnAt(l[i]!, l[i + 1]!, q)), 0);

/**
 * The streets with the blocks the person asked for (blocks.ts). Blocks that fit between two streets are cut from the land
 * once the streets are laid. A larger one is placed beside the main street first, that street kept as it is, and the side
 * streets are laid round it; in a grid it takes whole neighbouring blocks and the streets between them are given up. What
 * found no room in the first pass is placed first in a second one.
 */
function aroundBlocks({ blocks: asks = [], ...input }: StreetLayoutInput): StreetLayout {
  const reserved = [...(input.reserved ?? [])], site = developable(input.site, reserved), d = input.lotDepth;
  const base: CurvilinearInput = { ...input, site };
  const entries = byClass(base);
  const spec = (c: Centreline) => (c.roadClass === input.collector.roadClass ? input.collector : c.roadClass === input.link?.roadClass ? input.link : input.local);
  /** The land between the streets of a layout, and the streets. */
  const between = (r: StreetLayout, placed: readonly PlacedBlock[]): BlockSite => landBetween({
    site, bulbRadius: input.bulbRadius, lotDepth: d, ...lowOf(input), accessPoints: input.accessPoints,
    streets: r.centrelines.map((c) => ({ points: c.points, corner: c.corner ?? 0, width: spec(c).width, main: c.roadClass === input.collector.roadClass, court: !!c.culDeSac })),
    taken: [...r.openSpace.map((o) => o.polygon), ...placed.map((b) => b.polygon)], parks: [...reserved, ...placed.filter((b) => b.use === 'park').map((b) => b.polygon)],
  });
  let got: { r: StreetLayout; placed: PlacedBlock[]; missed: BlockAsk[] } | null = null;
  const routeNotes: string[] = [];
  const attempt = (first: readonly BlockAsk[], rest: readonly BlockAsk[]) => {
    const placed: PlacedBlock[] = [], missed: BlockAsk[] = [];
    let r: StreetLayout;
    if (input.style === 'grid' || !first.length) {
      r = proposeStreetLayout(input);
      // The perimeter and the park loops are the grid's own frame, and the through street its way in.
      const fixed = r.centrelines.filter((c) => c.roadClass === input.collector.roadClass || c.id.startsWith('P') || c.futureConnection).map((c) => c.points);
      const take = (ask: BlockAsk) => {
        const at = between(r, placed), polygon = blockAmongCells(at, ask, input.local.width, fixed, placed);
        if (!polygon) { missed.push(ask); return; }
        placed.push({ item: ask.item, use: ask.use, polygon });
        r = { ...r, centrelines: withoutStreetsIn(r.centrelines, polygon, input.local.width / 2) };
      };
      first.forEach(take);
      if (input.style === 'grid') {
        // The shops of a centre choose first, a whole street block or part of one, so no street is left with a strip of one.
        const whole = rest.filter((a) => a.core === 'centre' && a.use !== 'park');
        for (const ask of whole) take(ask);
        const again = whole.filter((a) => missed.includes(a));
        for (const a of again) missed.splice(missed.indexOf(a), 1);
        const small = placeBlocks(between(r, placed), [...again, ...rest.filter((a) => !whole.includes(a))]);
        placed.push(...small.placed);
        small.missed.forEach(take);
        return { r, placed, missed };
      }
    } else {
      const line = (got?.r.plain ?? got?.r.centrelines)?.find((c) => c.roadClass === input.collector.roadClass);
      const lone = mainStreets(base, 1)[0], deep = lone ? intoDeepLand(base, lone) : null;
      // Where no direct main street fits, the one the plain layout found is used.
      let own = line ?? null;
      if (!lone && !own) { r = proposeStreetLayout(input); own = r.centrelines.find((c) => c.roadClass === input.collector.roadClass) ?? null; if (!own) return { r, placed, missed: [...first, ...rest] }; }
      const withMain = (main: Placed[]) => {
        const streets = main.map((m) => ({ line: m.shape, width: m.width, main: true }));
        const big = placeBlocks({ site, streets, entries, free: difference([site], union(main.flatMap((m) => bufferLine(m.shape, m.width / 2)))), parks: reserved, lotDepth: d, ...lowOf(input) }, first);
        const laid = proposeStreetLayout({ ...input, rough: true, ...(big.placed.length ? { main, placed: big.placed.map((b) => b.polygon), lined: big.placed.filter((b) => (asks.some((a) => a.item === b.item && a.core) && OPEN_USES.includes(b.use)) || b.use === 'school').map((b) => b.polygon) } : {}) });
        return { big, laid, main };
      };
      type Option = ReturnType<typeof withMain>;
      // A street into land far from the main streets (intoDeepLand) has to earn its place: the site is laid out with it
      // and without it, and it stays only where no more blocks are left without room and the network is worth more.
      let pick = withMain(deep ?? lone ?? [spinePlaced(own!, input)]);
      if (deep && lone && deep.length > lone.length) {
        const bare = withMain(lone);
        if (bare.big.missed.length < pick.big.missed.length || (bare.big.missed.length === pick.big.missed.length && (bare.laid.worth ?? -Infinity) > (pick.laid.worth ?? -Infinity))) pick = bare;
      }
      // Other routes for the main street compete before the network is settled, each with the blocks placed on it anew
      // (SPEC 6.20). Tried where the first leaves land out of reach or a block without room, and taken only where clearly better.
      const read = (o: Option) => {
        const small = placeBlocks(between(o.laid, o.big.placed), rest), all = [...o.big.placed, ...small.placed], relations = relationsOf(all, asks, reserved, o.main.map((m) => ({ line: m.shape, width: m.width })));
        const kept = relations.filter((x) => x.ok).length;
        return { o, missed: o.big.missed.length + small.missed.length, bad: 0, kept, lost: relations.filter((x) => !x.ok).map((x) => x.id), of: relations.length, far: o.laid.far ?? 0, value: (o.laid.worth ?? -Infinity) - HIERARCHY.relation * (relations.length - kept) - MAIN.bendCost * d * o.main.reduce((t, m) => t + turning(m.shape), 0) };
      };
      type Read = ReturnType<typeof read>;
      const now = read(pick);
      const settled = pick.laid.finish ? pick.laid.finish() : pick.laid, half = d / 4, block = (2 * d + input.local.width) ** 2;
      // Land in one piece, without its necks and slivers: many small corners are for the side streets, not the main one.
      const coherent = (settled.farLand ?? []).flatMap((p) => offset(offset([p], -half), half)).filter((p) => polygonArea(p) >= HIERARCHY.routeLand * block);
      if (now.missed || coherent.length) {
        const others = [...mainStreets(base, HIERARCHY.routes).slice(1), ...squareMains(base, HIERARCHY.routes, asks.flatMap((a) => [a.at, a.near].filter((q): q is Pt => !!q)))].map((m) => read(withMain(m)));
        const length = (o: Option) => o.laid.centrelines.reduce((t, c) => t + lineLength(shapeOf(c)), 0);
        const list = others.filter((o) => o.missed <= now.missed).sort((x, y) => x.missed - y.missed || y.value - x.value).slice(0, HIERARCHY.routeFinal);
        // The few best are finished, and what the later stage adds to them is counted: a poor start may end well.
        const whole = (o: Read): Read => {
          const laid = o.o.laid.finish ? o.o.laid.finish() : o.o.laid, small = placeBlocks(between(laid, o.o.big.placed), rest), blocks = [...o.o.big.placed, ...small.placed];
          const end = input.complete!({ ...laid, blocks, missed: [...o.o.big.missed, ...small.missed] }, site), all = end.blocks ?? blocks, free: LinedSite = developable(site, all.map((b) => b.polygon));
          const L = new Layout({ ...input, site: free });
          for (const c of end.centrelines) L.push(spinePlaced(c, { collector: spec(c), bulbRadius: input.bulbRadius }));
          const relations = relationsOf(all, asks, reserved, o.o.main.map((m) => ({ line: m.shape, width: m.width }))), kept = relations.filter((x) => x.ok).length;
          const cost = meetingCost(L, input.minAngle), worth = goodFrontage(L) - HIERARCHY.frontageCost * L.length() - totalArea(L.unserved()) / d - cost;
          return { o: { ...o.o, laid: { ...laid, worth } }, missed: end.missed?.length ?? 0, bad: Math.floor(cost / HIERARCHY.meeting), kept, lost: relations.filter((x) => !x.ok).map((x) => x.id), of: relations.length, far: totalArea(L.unserved()), value: worth - HIERARCHY.relation * (relations.length - kept) - MAIN.bendCost * d * o.o.main.reduce((t, m) => t + turning(m.shape), 0) };
        };
        const ends = input.complete ? list.map(whole) : list, was = input.complete ? whole(now) : now;
        const best = ends.filter((o) => o.missed <= was.missed).sort((x, y) => x.missed - y.missed || y.value - x.value)[0];
        if (best && (best.missed < was.missed || best.value > was.value + HIERARCHY.steady * length(pick))) {
          routeNotes.push(`Plot compared ${others.length + 1} routes for the main street. The one used leaves ${(best.far / 10_000).toFixed(1)} ha with no street near, against ${(was.far / 10_000).toFixed(1)} ha for the most direct one${best.missed < was.missed ? `, and has room for ${was.missed - best.missed} more of the blocks` : ''}.${best.far > was.far ? ` It was chosen all the same because ${[best.bad < was.bad ? 'the direct one turns or meets other streets too sharply' : '', best.kept / Math.max(1, best.of) > was.kept / Math.max(1, was.of) ? `it keeps a planning relationship the direct one loses (${RELATION_LOST[was.lost[0]!]})` : ''].filter(Boolean).join(', and ') || 'more of its street frontage suits lots'}.` : ''}`);
          pick = best.o;
        } else {
          const more = ends.filter((o) => o.kept < was.kept && (o.o.laid.worth ?? -Infinity) > (was.o.laid.worth ?? 0) + HIERARCHY.steady * length(pick))[0];
          if (more) routeNotes.push(`Another route for the main street would reach more land, but ${RELATION_LOST[more.lost.find((x) => !was.lost.includes(x)) ?? more.lost[0]!]}. The route that keeps this was used.`);
        }
      }
      placed.push(...pick.big.placed); missed.push(...pick.big.missed);
      r = pick.laid.finish ? pick.laid.finish() : pick.laid;
    }
    const small = placeBlocks(between(r, placed), rest);
    return { r, placed: [...placed, ...small.placed], missed: [...missed, ...small.missed] };
  };
  // The centre of a neighbourhood is set on the main streets before any side street, so they run through it.
  const large = asks.filter((a) => isLarge(a, d) || (input.style !== 'grid' && !!a.core));
  got = attempt(large, asks.filter((a) => !large.includes(a)));
  const again = got.missed.filter((a) => !large.includes(a));
  if (again.length && input.style !== 'grid') {
    const first = [...large, ...again], next = attempt(first, asks.filter((a) => !first.includes(a)));
    if (next.missed.length < got.missed.length) got = next;
  }
  return { ...got.r, notes: [...got.r.notes, ...new Set(routeNotes)], blocks: got.placed, missed: got.missed };
}

/** Uses that are open land themselves, so they may lie between the groups of a cluster. */
export const OPEN_USES: readonly string[] = ['park', 'stormwater'];
/** How far in from a way in the centre is looked for, as a share of the main street. A search setting. */
const CENTRE_IN = 0.1;
const pdist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The cluster style with the blocks the person asked for. The built ones (shops, mixed use, apartments, a school) are a
 * group of their own on the main street, the centre; the groups of houses are laid out clear of it by `groupGap`, with
 * conservation land between; and parks and ponds go in that open land beside the centre, never in a group of houses.
 * The centre goes to the middle of the street where groups of houses fit on both sides, or else near the busiest way in
 * that leaves the most room for houses.
 */
function centreInGreen({ blocks: asks = [], ...input }: StreetLayoutInput): StreetLayout {
  const reserved = [...(input.reserved ?? [])], site = developable(input.site, reserved), d = input.lotDepth, gap = input.cluster!.groupGap;
  const alone = proposeStreetLayout(input), main = (alone.plain ?? alone.centrelines).find((c) => c.roadClass === input.collector.roadClass);
  if (!main) return { ...alone, blocks: [], missed: [...asks] };
  const spine = spinePlaced({ ...main, culDeSac: false }, input), length = lineLength(spine.shape);
  const built = asks.filter((a) => !OPEN_USES.includes(a.use)), green = asks.filter((a) => OPEN_USES.includes(a.use)), entries = byClass({ ...input, site });
  const row = bufferLine(spine.shape, spine.width / 2), features = [...(input.features ?? [])];
  const at = (centre: Pt, free: Polygon[], streets: BlockSite['streets'], parks: Polygon[]): BlockSite => ({ site, streets, entries, free, parks, lotDepth: d, centre, ...lowOf(input) });
  let best: { r: StreetLayout; placed: PlacedBlock[]; missed: BlockAsk[]; score: number[] } | null = null;
  const fromStart = !entries.length || pdist(entries[0]!, spine.shape[0]!) <= pdist(entries[0]!, spine.shape[spine.shape.length - 1]!), ends = [CENTRE_IN, 1 - CENTRE_IN];
  const gather = (share: number) => {
    const centre = alongLine(spine.shape, share * length).at;
    return { centre, group: placeBlocks(at(centre, difference([site], [...row, ...features]), [{ line: spine.shape, width: spine.width, main: true }], reserved), built) };
  };
  // Blocks seldom lie evenly about the place they gather round, so the middle is found by moving that place over once.
  let middle = 0.5;
  if (built.length) {
    const span = stationsOf(spine.shape, offset(gather(middle).group.placed.map((b) => b.polygon), spine.width / 2 + 1));
    if (span) middle = Math.min(1 - CENTRE_IN, Math.max(CENTRE_IN, 1 - (span[0] + span[1]) / 2 / length));
  }
  for (const share of built.length ? [middle, ...(fromStart ? ends : ends.reverse())] : [middle]) {
    const { centre, group } = gather(share);
    const own = group.placed.map((b) => b.polygon);
    const r = own.length ? proposeStreetLayout({ ...input, main: [spine], placed: own }) : alone;
    // The style's open land runs partway under the streets: what is free is the part between them.
    const land = landBetween({
      site, bulbRadius: input.bulbRadius, lotDepth: d, ...lowOf(input), taken: own, parks: reserved,
      streets: r.centrelines.map((c) => { const m = c.roadClass === input.collector.roadClass; return { points: c.points, corner: c.corner ?? 0, width: (m ? input.collector : input.local).width, main: m, court: !!c.culDeSac }; }),
    });
    const open = intersection(land.free, r.openSpace.filter((o) => o.use === 'conservation').map((o) => o.polygon));
    const parks = placeBlocks(at(centre, open, land.streets, reserved), green);
    const placed = [...group.placed, ...parks.placed], missed = [...group.missed, ...parks.missed];
    // Every block first, then the most courts of houses, then the most groups of them, then the middle of the street.
    const score = [-missed.length, r.tiers.courts, r.groups ?? 0];
    const first = best ? score.findIndex((x, i) => x !== best!.score[i]) : 0;
    if (!best || (first >= 0 && score[first]! > best.score[first]!)) best = { r, placed, missed, score };
  }
  const { r, placed, missed } = best!, own = placed.map((b) => b.polygon);
  // The open land runs on under the blocks, which are cut out when the plan is drawn: land a moved block gives up is open again.
  const under = union([...r.openSpace.filter((o) => o.use === 'conservation').map((o) => o.polygon), ...own]).flatMap(withoutHoles);
  return { ...r, openSpace: [...r.openSpace.filter((o) => o.use !== 'conservation'), ...under.map((p) => ({ polygon: p, use: 'conservation' as const }))], blocks: placed, missed };
}

/** Streets less the parts that run through a block, each cut end stopping on the centreline of the street round it. */
function withoutStreetsIn(lines: readonly Centreline[], block: Polygon, half: number): Centreline[] {
  const core = offset([block], -half)[0] ?? block, wide = offset([block], half + 0.05)[0] ?? block;
  return lines.flatMap((c) => {
    if (!c.points.some((q, i) => i > 0 && crossesRing(c.points[i - 1]!, q, core.outer))) return [c];
    const shape = densify(filletPolyline(c.points, c.corner ?? 0), 0.5), out: Pt[][] = [[]];
    for (const q of shape) { if (pointInPolygon(q, wide)) { if (out[out.length - 1]!.length) out.push([]); } else out[out.length - 1]!.push(q); }
    return out.filter((q) => q.length > 1 && lineLength(q) > 2 * half).map((q, k) => ({ ...c, id: k ? `${c.id}.${k}` : c.id, points: simplify(q, 0.01), corner: 0 }));
  });
}

/**
 * The site less its no-build land, laid out part by part. Each part takes its streets from the access points on its own
 * edge. A street across no-build land is a decision for the person (SPEC 21.12), so it is never drawn, only named.
 */
function aroundNoBuild({ noBuild, blocks: asks = [], ...input }: StreetLayoutInput): StreetLayout {
  const reserved = input.reserved ?? [], least = input.lotDepth ** 2, neck = input.lotDepth / 2;
  // Land narrower than a row of lots takes no street, such as a sliver between a mapped area and the property line. Lots
  // still reach into it.
  const parts = offset(offset(difference([input.site], noBuild ?? []), -neck), neck).flatMap((p) => intersection([p], difference([input.site], noBuild ?? []))).filter((p) => polygonArea(p) >= least).sort((a, b) => polygonArea(b) - polygonArea(a));
  const out: StreetLayout & { blocks: PlacedBlock[]; missed: BlockAsk[] } = { centrelines: [], notes: [], openSpace: reserved.map((p) => ({ polygon: p, use: 'park' as const })), tiers: { through: 0, crescents: 0, courts: 0 }, blocks: [], missed: [...asks] };
  const points = input.accessPoints ?? [], used = new Set<AccessPoint>();
  for (const site of parts) {
    const accessPoints = points.filter((a) => distToLine(a.at, [...site.outer, site.outer[0]!]) <= HIERARCHY.onEdge);
    for (const a of accessPoints) used.add(a);
    if (accessGate(accessPoints)) {
      out.notes.push(`${(polygonArea(site) / 10_000).toFixed(1)} ha is cut off by no-build land and has no confirmed access point: add one on its edge, or draw a street across.`);
      continue;
    }
    // Blocks go on the largest part first; what finds no room there is asked of the next.
    const lay = (style: LayoutStyle, how: Partial<StreetLayoutInput> = {}) => proposeStreetLayout({ ...input, ...how, clear: input.clear ?? noBuild!, style, site, accessPoints, ragged: true, ...(out.missed.length ? { blocks: out.missed } : {}) });
    let r = lay(input.style);
    // A piece too narrow for a grid still takes a street with lots.
    if (input.style === 'grid' && !r.centrelines.length) {
      r = lay('hierarchy');
      if (r.centrelines.length) out.notes.push(`The ${(polygonArea(site) / 10_000).toFixed(1)} ha cut off by no-build land is too narrow for a grid, so its streets follow its shape.`);
    }
    // A layout whose streets run over land kept open is not a layout of this land, whatever else it does well.
    const over = (x: StreetLayout) => landTaken(x.centrelines, input, noBuild ?? []), m2 = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m2`;
    const took = over(r);
    if (took >= KEPT_TOLERANCE) {
      const other = input.style === 'hierarchy' && input.lead !== 'edges' && input.grid ? lay('hierarchy', { lead: 'edges' }) : null;
      if (other?.centrelines.length && over(other) < KEPT_TOLERANCE) {
        r = other;
        out.notes.push(`Streets laid out off a main street would have crossed ${m2(took)} of land kept open. They are laid out from the edges of the site instead.`);
      } else out.notes.push(`Needs a decision: these streets cross ${m2(took)} of land kept open, and Plot found no layout that does not. Move the streets, add a way in, or change the land kept open.`);
    }
    out.blocks.push(...(r.blocks ?? []));
    if (r.missed) out.missed = r.missed;
    out.centrelines.push(...r.centrelines);
    out.notes.push(...r.notes);
    out.openSpace.push(...r.openSpace.slice(reserved.length));
    for (const k of ['through', 'crescents', 'courts'] as const) out.tiers[k] += r.tiers[k];
  }
  for (const a of points) if (!used.has(a)) out.notes.push(`Access point ${a.id ?? ''} is on no-build land, so no street joins it.`.replace('  ', ' '));
  if (parts.length > 1) out.centrelines = renumber(out.centrelines);
  return out;
}

/** Through streets, then crescents, then courts, on the site less any reserved parks. */
export function proposeHierarchy(input: StreetLayoutInput, extraReserve?: (L: Layout) => Polygon[]): StreetLayout {
  const reserved = [...(input.reserved ?? [])];
  const site: LinedSite = developable(input.site, [...reserved, ...(input.placed ?? [])]);
  if (input.lined?.length) site.lined = site.holes.filter((h) => input.lined!.some((p) => pointInPolygon(middleOf(h), p)));
  const base: CurvilinearInput = { ...input, site, served: new Map() };
  const searched: Searched = new Map();
  interface Laid { L: Layout; worth: number; crossings: number; unserved: number; notes: string[]; tiers: StreetLayout['tiers']; open: Polygon[]; streets: Placed[] }
  const laid: Laid[] = [];
  const entries = entriesOf(base);
  const large = totalArea([site]) > HIERARCHY.largeSite, half = (n: number) => (large ? Math.ceil(n / 2) : n);
  const finish = (L: Layout) => repair(L, L.placed[0]!.shape, 2 * input.courtLength, input.junctionSpacing);
  const consider = (L: Layout, notes: string[], through: number, open: Polygon[], streets: Placed[]) => {
    // Streets that meet badly cost more than the lots they bring, as in the grid (SPEC 6.4).
    const w = networkWorth(L, entries) - meetingCost(L, input.minAngle);
    const added = L.placed.slice(through), courts = added.filter((p) => p.bulb).length;
    laid.push({ L, worth: w, crossings: crossingsIn(L, entries), unserved: totalArea(L.unserved()), notes, tiers: { through, crescents: added.length - courts, courts }, open, streets });
  };
  // The main streets come first, from the access points (mainStreets.ts). Swaying through streets that suit the depth of
  // the land compete with them where they too enter square and every other point joins them square.
  // Land farther from every main street than side streets reach takes a through street of its own (intoDeepLand). The
  // option keeps its streets without it as well, so that the addition has to earn its place below.
  const withDeep = (streets: Placed[], notes: string[]) => { const deep = intoDeepLand(base, streets); return { streets: deep, notes, ...(deep.length > streets.length ? { plain: streets } : {}) }; };
  const options: { streets: Placed[]; notes: string[]; plain?: Placed[] }[] = input.main ? [{ streets: [...input.main], notes: [] }] : mainStreets(base, half(HIERARCHY.mainOptions)).map((streets) => withDeep(streets, []));
  if (!input.main) for (const offsets of collectorOffsets({ ...base, bendSpacing: bendSpacing(base), bands: { maxLotDepth: Math.max(input.lotDepth, input.maxLotDepth ?? input.lotDepth) } }, half(HIERARCHY.collectorOptions))) {
    const col = proposeCollector({ site, collector: input.collector, bendSpacing: bendSpacing(base), sway: input.sway, offsets, accessPoints: input.accessPoints, court: courtEndOf(input) });
    if (!col.centrelines[0]) continue;
    const spine = spinePlaced(col.centrelines[0], input);
    if (options.length && !entersSquare(spine.shape, entries)) continue;
    const L = new Layout(base);
    L.push(spine);
    const missed = joinEntries(L, entries);
    if (missed && options.length) continue;
    options.push(withDeep([...L.placed], col.notes));
  }
  // The busier outside roads are joined by the main street wherever any option does it (SPEC 4.4).
  const taken = options.map((o) => (input.clear?.length ? Math.round(totalArea(intersection(o.streets.flatMap((p) => bufferLine(p.shape, p.width / 2)), input.clear))) : 0)), off = Math.min(...taken);
  // Off the land no street may enter, wherever any option is; then the join.
  const dry = options.filter((_, i) => taken[i] === off), least = Math.min(...dry.map((o) => classShort(o.streets[0]!.shape, entries)));
  const usable = dry.filter((o) => classShort(o.streets[0]!.shape, entries) <= least);
  const layOut = ({ streets, notes }: (typeof options)[number], teesOnly: boolean, first: 1 | -1 = 1) => {
    let L = new Layout({ ...base, teesOnly });
    for (const p of streets) L.push(p);
    // Open space the style reserves once the through street is known (cluster greens), cut out like a reserved park.
    const more = extraReserve ? extraReserve(L) : [];
    if (more.length) {
      const next = new Layout({ ...base, teesOnly, site: developable(site, more) });
      for (const p of L.placed) next.push(p);
      L = next;
    }
    for (const park of [...reserved, ...more, ...(input.lined ?? [])]) parkFrontage(L, park);
    crescentTiers(L, { ...input, site }, streets.length, first, searched);
    if (!large) finish(L);
    consider(L, notes, streets.length, more, streets);
    if (first < 0) return;
    // Where nothing is cut out, side streets square to the main street compete: on some shapes the parallel bands leave
    // land they reach. A loop from a single entrance has no straight main street to stand them on.
    if (reserved.length || input.lined?.length || extraReserve || streets[1]?.parent === 0 && streets[1].line.id === 'X') return;
    const comb = layoutWithCollector({ ...base, teesOnly }, [], streets, !large);
    if (comb) consider(comb.layout, notes, streets.length, [], streets);
  };
  const finishBest = (from: number, keep: number) => {
    const first = laid.splice(from).sort((x, y) => y.worth - x.worth).slice(0, keep);
    for (const x of first) { finish(x.L); consider(x.L, x.notes, x.tiers.through, x.open, x.streets); }
  };
  // T junctions first. Four-way crossings are tried only while land is left that no street reaches: past that point the
  // rule below would turn every one of them down. On a large site they are tried on the best main street alone.
  const spare = input.lotDepth ** 2 * SEARCH.minPiece, landLeft = () => laid.every((x) => x.unserved > spare);
  for (const o of usable) layOut(o, true);
  if (large) finishBest(0, HIERARCHY.finished);
  // The best option is laid out again without its street into the far land, and the better of the two is kept.
  const lead = laid.reduce<Laid | null>((b, x) => (!b || x.worth > b.worth ? x : b), null), led = usable.find((o) => o.streets === lead?.streets);
  if (led?.plain) {
    const from = laid.length, bare = { streets: led.plain, notes: led.notes };
    usable.push(bare);
    layOut(bare, true);
    if (large) finishBest(from, 1);
  }
  if (landLeft()) {
    const from = laid.length, best = laid.reduce<Laid | null>((b, x) => (!b || x.worth > b.worth ? x : b), null);
    for (const o of large ? usable.filter((o) => o.streets === best?.streets) : usable) if (landLeft()) {
      layOut(o, false);
      // The second side lines its legs up with the first's, so which side goes first matters: the other order is tried too.
      if (landLeft()) layOut(o, false, -1);
    }
    if (large) finishBest(from, 1);
  }
  // A crossing is used only where T junctions leave land no street reaches (maintainer's rule, OPEN_QUESTIONS Y26).
  const allowed = laid.filter((x) => !laid.some((t) => t.crossings < x.crossings && t.unserved <= x.unserved + spare));
  const best = allowed.reduce<Laid | null>((b, x) => (!b || x.worth > b.worth + 1e-6 ? x : b), null);
  const openSpace = [...reserved.map((p) => ({ polygon: p, use: 'park' as const }))];
  if (!best) {
    const col = proposeCollector({ site, collector: input.collector, bendSpacing: bendSpacing(base), sway: input.sway, accessPoints: input.accessPoints, court: courtEndOf(input) });
    const bound = bindAll(col.centrelines, base);
    return { centrelines: renumber(bound.centrelines), notes: [...col.notes, ...bound.notes], openSpace, tiers: { through: Math.min(1, bound.centrelines.length), crescents: 0, courts: 0 } };
  }
  const finishing = (): StreetLayout => {
  // On a large site the finishing takes most of the time. It is left out where the layout this one is compared with is so
  // far ahead that finishing has not been seen to close such a gap.
  if (large && input.beat !== undefined && best.worth < input.beat - HIERARCHY.hopeless * best.L.length()) return { centrelines: renumber(bindAll(best.L.placed.map((p) => p.line), base).centrelines), notes: [], openSpace, tiers: best.tiers, worth: best.worth, far: totalArea(best.L.unserved()), farLand: [] };
  // On the plan chosen, courts put in early give way to ones that reach more land.
  const spine = best.L.placed[0]!.shape, longest = 2 * input.courtLength;
  repair(best.L, spine, longest, input.junctionSpacing, { swaps: true });
  const settle = () => settleCorners(best.L, (x, floor) => networkWorth(x, entries, floor), input.junctionSpacing);
  settle();
  // Then, on a large site, short courts, where land is still out of reach and too shallow for a full one, and each court
  // tried out of the way of the others. On a small site the lots reach the corners without them (SPEC 6.3).
  if (large) {
    const was = best.L.placed.map((p) => p.shape), worth = (x: Layout) => networkWorth(x, entries);
    repair(best.L, spine, longest, input.junctionSpacing, { short: true });
    reseat(best.L, worth, spine, longest, input.junctionSpacing);
    // The corners once more, now that land they could not mend is reached.
    if (best.L.placed.length !== was.length || best.L.placed.some((p, i) => p.shape !== was[i])) settle();
  }
  // The network bound to the access points (SPEC 4.4): every entry point connected, ends on the boundary only there.
  const bound = bindAll(best.L.placed.map((p) => p.line), base);
  const centrelines = renumber(bound.centrelines);
  const notes = [...best.notes, ...bound.notes];
  if (centrelines.length === 1) notes.push('Only the through street fit: the site is too narrow for crescents or courts at this lot depth.');
  return { centrelines, notes, openSpace: [...openSpace, ...best.open.map((p) => ({ polygon: p, use: 'park' as const }))], tiers: best.tiers, worth: best.worth, far: totalArea(best.L.unserved()), farLand: best.L.unserved() };
  };
  if (!input.rough) return finishing();
  // Finishing works on the network itself, so it is done once, however often it is asked for.
  let done: StreetLayout | null = null;
  return { centrelines: best.L.placed.map((p) => p.line), notes: [], openSpace, tiers: best.tiers, worth: best.worth, far: totalArea(best.L.unserved()), finish: () => (done ??= finishing()) };
}

/** What the bad meetings of a network cost (SPEC 6.4). */
const meetingCost = (L: Layout, minAngle?: number) => badMeetings(L.placed.map((p, i) => ({ id: String(i), shape: p.shape, points: p.line.points, width: p.width })), minAngle).reduce((sum, m) => sum + HIERARCHY.meeting + m.length, 0);

/** Places where four or more street legs meet. */
const crossingsIn = (L: Layout, entries: readonly Entry[]) => networkOf(L, entries).nodes.filter((n) => n.legs > 3).length;
const networkOf = (L: Layout, entries: readonly Entry[]) => checkNetwork(L.placed.map((p, i) => ({ id: String(i), centreline: p.shape, width: p.width, minRadius: null })), entries.map((e) => e.at));

/**
 * What a network is worth, in metres of street frontage lots fit well: that frontage, less what it costs in street
 * length, land no street reaches (its area over a lot depth), four-way crossings, and homes a long way down one way in.
 */
export function networkWorth(L: Layout, entries: readonly Entry[], floor = -Infinity): number {
  const { input } = L, d = input.lotDepth;
  // What is left to take off only makes it less, so a network already at or under `floor` is not worked out further: the
  // cheap parts first, the check of every junction last.
  const plain = goodFrontage(L) - HIERARCHY.frontageCost * L.length() - slopeCost(L.placed, L.input.ground);
  if (plain <= floor) return -Infinity;
  const far = plain - totalArea(L.unserved()) / d;
  if (far <= floor) return -Infinity;
  const net = networkOf(L, entries);
  const crossings = net.nodes.filter((n) => n.legs > 3).length;
  // A dead end longer than the longest court is charged twice over: every home past that point has one way out.
  const deep = net.deadEnds.reduce((s, e) => s + Math.max(0, (e.length ?? L.length()) - 2 * input.courtLength), 0);
  return far - SEARCH.crossing * d * crossings - HIERARCHY.deepCost * deep;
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
  const ok = dense.map((q) => inside(input.site.outer, q, w / 2 + input.lotDepth * (1 - SEARCH.squeeze)) && !(input.clear ?? []).some((c) => pointInPolygon(q, c) || distToLine(q, [...c.outer, c.outer[0]!]) < w / 2) && !rows.some((r) => pointInPolygon(q, r)));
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

/** Crescents found off a side of a street, by the network they were found on (crescentTiers). */
type Searched = Map<string, { placed: Placed; band: Pt[] }[]>;

/**
 * Crescents on the parallel-band grid: off each through street, each side, a street
 * that leaves it, runs parallel to it two lot depths (plus the right-of-ways) away and
 * returns, so the block between them holds two rows of lots back to back. Then, where
 * land is still unserved beyond a crescent's band, a crescent off that band, and so on.
 */
function crescentTiers(L: Layout, input: StreetLayoutInput, through: number, first: 1 | -1 = 1, searched: Searched = new Map()) {
  const parents: { pi: number; line: Pt[]; sides: (1 | -1)[] }[] = [];
  // Every through street carries crescents both sides, even where it ends in a turning circle (a site with one entry).
  L.placed.forEach((p, pi) => { if (pi < through) parents.push({ pi, line: p.shape, sides: first > 0 ? [1, -1] : [-1, 1] }); });
  for (let tier = 0; tier < 3 && parents.length; tier++) {
    const next: typeof parents = [];
    for (const par of parents) {
      for (const side of par.sides) {
        // With nothing across the street yet, whether crossings are allowed makes no difference: the search is not repeated.
        const open = !junctionsOn(L, par.pi).some((j) => j.side !== side);
        const key = open ? JSON.stringify([par.pi, side, par.line, L.input.site, L.placed.map((p) => [p.shape, p.width, p.bulb, p.reach, p.parent])]) : '';
        const found = (open && searched.get(key)) || crescentsOff(L, par.pi, par.line, side, input);
        if (open) searched.set(key, found);
        for (const c of found) {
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
    interface Best { net: number; placed: Placed; band: Pt[]; Bs: number[]; k0: number; k1: number; leg0: number; leg1: number; cut0: number; cut1: number; run: [number, number] }
    let best = null as Best | null;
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
        // Clear of the parent's own turning circle, as a court must be: two rows of lots (squeezed a little) between them.
        const offBulb = !par.bulb || len(sub(band, par.bulb)) >= input.bulbRadius + w / 2 + 2 * d * (1 - SEARCH.bulbSqueeze);
        const good = !back && offBulb && inside(input.site, band, behind) && distToLine(band, line) > B - 1 && L.placed.every((o, i) => i === pi || distToLine(band, o.shape) >= o.width / 2 + w / 2 + 2 * d * (1 - SEARCH.squeeze));
        return { at, band, good, B };
      });
      /** Where a leg leaves the parent: exactly across from a junction there, where one is within a station. */
      const legAt = (k: number): Pt => across.find((e) => len(sub(e, stations[k]!.at)) < HIERARCHY.station) ?? stations[k]!.at;
      const legOk = (k: number, cut = 0) => {
        const st = stations[k]!, to = cut ? add(st.at, frame[k]!.n, st.B * cut) : st.band;
        // The leg's outer lots need room before the site edge; and junctions on the parent line up or sit apart.
        for (let t = par.width / 2 + d; t <= (cut || 1) * st.B; t += SEARCH.sample) if (edgeDist(input.site, add(st.at, unit(sub(st.band, st.at)), t)) < behind) return false;
        if (crossesRing(st.at, to, input.site)) return false;
        return across.every((e) => { const g = len(sub(e, legAt(k))); return (g < LINED_UP && !L.input.teesOnly) || g >= input.junctionSpacing; });
      };
      const slantOk = (p: Pt, q: Pt) => !crossesRing(p, q, input.site) && densify([p, q], SEARCH.sample).every((x) => edgeDist(input.site, x) >= behind);
      /** Tries a crescent with its band from station k0 to k1 and its legs at g0 and g1, each run to the band or, where the leg stands farther out, a share `cut` of the way and then slantwise to the band's end. */
      const consider = (g0: number, g1: number, k0: number, k1: number, cut0: number, cut1: number, run: [number, number]) => {
        if (!legOk(g0, cut0) || !legOk(g1, cut1)) return;
        const every = Math.max(1, Math.round(HIERARCHY.bandStep / HIERARCHY.station));
        const bandPts: Pt[] = [];
        for (let k = k0; k < k1; k += every) bandPts.push(stations[k]!.band);
        bandPts.push(stations[k1]!.band);
        const turn = (g: number, cut: number): Pt[] => (cut ? [add(stations[g]!.at, frame[g]!.n, stations[g]!.B * cut)] : []);
        const corners = [...turn(g0, cut0), ...turn(g1, cut1)];
        // The slanted part keeps a row of lots between it and the edge too.
        if (cut0 && !slantOk(corners[0]!, stations[k0]!.band) || cut1 && !slantOk(corners.at(-1)!, stations[k1]!.band)) return;
        const points = simplify([legAt(g0), ...turn(g0, cut0), ...bandPts, ...turn(g1, cut1), legAt(g1)], HIERARCHY.simplify);
        const shape = filletPolyline(points, input.local.minRadius);
        const c: Placed = { line: { id: 'X', points, roadClass: input.local.roadClass, corner: input.local.minRadius }, shape, width: w, bulb: null, parent: pi, side, ...(reach > L.reach ? { reach } : {}) };
        const half = Math.ceil(shape.length / 2);
        if (!L.clear({ ...c, shape: shape.slice(0, half) }, pi, [pi]) || !L.clear({ ...c, shape: shape.slice(half - 1).reverse() }, pi, [pi])) return;
        // Quick bound first: the land it could serve at most, before the exact measure.
        const crossed = SEARCH.crossing * d * d * [g0, g1].filter((k) => across.some((e) => len(sub(e, legAt(k))) <= LINED_UP)).length;
        const reachable = totalArea(intersection(L.unserved(), L.servedBy({ ...c, reach: max })));
        const cost = d * (HIERARCHY.crescentWorth * lineLength(shape) + slopeCost([c], input.ground)) + crossed;
        if (reachable - cost <= (best?.net ?? 0)) return;
        L.push(c);
        const gain = before - totalArea(L.unserved());
        L.remove([L.placed.length - 1]);
        const net = gain - cost;
        // The band as drawn (rounded), where it runs at its full distance from the parent: crescents off it meet it on its centreline.
        const drawn = shape.filter((q) => distToLine(q, line) >= Math.min(...Bs.slice(k0, k1 + 1)) - 1);
        if (net > 0 && (!best || net > best.net + 1e-6)) best = { net, placed: c, band: drawn.length >= 2 ? drawn : bandPts, Bs, k0, k1, leg0: g0, leg1: g1, cut0, cut1, run };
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
          consider(k0, k1, k0, k1, 0, 0, run);
        }
      }
      // Where the band has to stop short of a slanted edge, a leg may stand farther out than the band, the crescent's
      // corner cut off along the edge between them, so the lots off that corner reach the site's own.
      const own = best;
      const far = Math.floor((HIERARCHY.cornerOut * S) / HIERARCHY.station), step = Math.round(HIERARCHY.cornerStep / HIERARCHY.station);
      if (own && own.Bs === Bs) for (const end of [0, 1] as const) {
        // From the end of the band as found, and from the end of the good run it lies in: a junction across the street can have kept a square leg off that.
        for (const from of new Set(end ? [own.k1, own.run[1]] : [own.k0, own.run[0]])) for (let by = 1; by <= far; by++) {
          const k = end ? from + by : from - by;
          if (k < 0 || k >= stations.length) break;
          // At even steps, and across from a junction there.
          if (by % step && !across.some((e) => len(sub(e, stations[k]!.at)) < HIERARCHY.station)) continue;
          for (const cut of HIERARCHY.cornerCuts) {
            const b = best!;
            if (end) consider(b.leg0, k, b.k0, from, b.cut0, cut, own.run); else consider(k, b.leg1, from, b.k1, cut, b.cut1, own.run);
          }
        }
      }
    }
    if (!best) break;
    out.push({ placed: best.placed, band: best.band });
    L.push(best.placed);
  }
  // The caller places them; take back the pushes made here so it sees them in order.
  // They are the last ones on the list; the search copies the list as it goes, so they are not found by identity.
  const first = L.placed.length - out.length;
  if (out.length) L.remove(out.map((_, i) => first + i));
  return out;
}

/* ------------------------------------------------------------------ grid style */

/**
 * The direction of the property lines along the site's long axis: that of the longest edge near the axis. Null where
 * less than half of the edges that run lengthwise (within 45 degrees of it) agree with it, so no direction is the site's own.
 */
function edgeAxis(ring: readonly Pt[]): number | null {
  const axis = longAxis(ring), turn = (x: number) => { const v = ((x % Math.PI) + Math.PI) % Math.PI; return v > Math.PI / 2 ? v - Math.PI : v; };
  const edges = ring.map((a, i) => { const b = ring[(i + 1) % ring.length]!; return { l: len(sub(b, a)), off: turn(Math.atan2(b.y - a.y, b.x - a.x) - axis) }; }).filter((e) => Math.abs(e.off) <= Math.PI / 4);
  const best = edges.filter((e) => Math.abs(e.off) <= HIERARCHY.alongEdge).sort((a, b) => b.l - a.l)[0];
  if (!best) return null;
  const sum = (of: typeof edges) => of.reduce((n, e) => n + e.l, 0);
  return sum(edges.filter((e) => Math.abs(turn(e.off - best.off)) <= HIERARCHY.alongEdge)) >= HIERARCHY.edgesAgree * sum(edges) ? axis + best.off : null;
}

/**
 * The grid's bearing (radians) for the orientation setting: parallel to the property lines where they agree on a direction.
 * Where they do not, along the line between the first two full-movement ways in (or two of any kind), else the long axis.
 */
export function gridBearing(site: Polygon, g: GridStyle, access: readonly AccessPoint[] = []): number {
  if (typeof g.orientation === 'number') return (g.orientation * Math.PI) / 180;
  const full = access.some((a) => a.movement === 'full') ? access.filter((a) => a.movement === 'full') : access.filter(isEntry);
  const axis = edgeAxis(site.outer) ?? (full.length >= 2 ? Math.atan2(full[1]!.at.y - full[0]!.at.y, full[1]!.at.x - full[0]!.at.x) : longAxis(site.outer));
  if (g.orientation === 'site') return axis;
  // East-west: the long streets run within the tolerance of east-west; take the site's axis if it is already that close.
  const tol = (g.tolerance * Math.PI) / 180;
  const wrap = (x: number) => { let v = x % Math.PI; if (v > Math.PI / 2) v -= Math.PI; if (v < -Math.PI / 2) v += Math.PI; return v; };
  const east = g.east ?? 0, off = wrap(axis - east);
  return east + (Math.abs(off) <= tol ? off : Math.sign(off) * tol);
}

/**
 * A layout on the ground there is (SPEC Phase 16). The style lays the site out as it would on level land first, and that
 * stands where its streets keep within the grades their classes allow. Where they do not, it is laid out again with slope
 * counted in every choice (a grid is turned instead, unless the person set its bearing), and a new layout is taken only
 * where it does away with a good part of the over-steep street and costs little frontage: grading can take a street a
 * little past the limit back within it, and that is cheaper than losing lots.
 */
function onGround(input: StreetLayoutInput, lay: (input: StreetLayoutInput) => StreetLayout): StreetLayout {
  const ground = input.ground;
  const own = lay(ground ? { ...input, ground: { ...ground, maxGrade: {} } } : input);
  if (!ground || !own.centrelines.length) return own;
  const site = developable(input.site, [...(input.reserved ?? []), ...(input.placed ?? [])]);
  const spec = (c: Centreline) => (c.roadClass === input.collector.roadClass ? input.collector : input.local);
  const read = (r: StreetLayout) => {
    const L = new Layout({ ...input, site });
    let over = 0, steep = 0;
    for (const c of r.centrelines) {
      const p = spinePlaced(c, { collector: spec(c), bulbRadius: input.bulbRadius }), g = streetGrade(p.shape, c.roadClass, ground);
      L.push(p); over += g.over; steep += g.steep;
    }
    return { r, over, steep, worth: goodFrontage(L) - HIERARCHY.frontageCost * L.length() - totalArea(L.unserved()) / input.lotDepth };
  };
  const was = read(own), g = input.grid;
  if (was.steep < 1) return own;
  const turned = input.style === 'grid' && g && typeof g.orientation !== 'number' ? (gridBearing(site, g, input.accessPoints) * 180) / Math.PI : null;
  const others = input.style !== 'grid' ? [lay(input)] : turned === null ? [] : HIERARCHY.gridTurns.map((t) => lay({ ...input, grid: { ...g!, orientation: turned + t } }));
  const price = HIERARCHY.steepPrice[input.slope ?? 'balanced'], tries = others.filter((r) => r.centrelines.length).map(read);
  let best = was;
  for (const x of tries) {
    if (x.over > HIERARCHY.steepKeeps * was.over || x.worth < was.worth - price * (was.over - x.over)) continue;
    if (best === was || x.worth - price * x.over > best.worth - price * best.over) best = x;
  }
  const m = (v: number) => `${Math.round(v / 10) * 10} m`;
  if (best === was) {
    // Say what following the land would cost, so the choice is the person's.
    const kept = tries.filter((x) => x.over <= HIERARCHY.steepKeeps * was.over).sort((x, y) => (y.worth - price * y.over) - (x.worth - price * x.over))[0];
    return { ...own, notes: [...own.notes, `${m(was.steep)} of street is steeper than its grade limit on the ground as it is, so grading would have to cut or fill there.${kept ? ` Streets laid out to follow the land would have ${m(kept.steep)}, and about ${m(was.worth - kept.worth)} less good lot frontage.` : ''}`] };
  }
  return { ...best.r, notes: [...best.r.notes, `The streets are laid out to suit the slope: ${m(best.steep)} of street is over the grade limit on the ground as it is, instead of ${m(was.steep)}, for about ${m(Math.max(0, was.worth - best.worth))} less good lot frontage.`] };
}

/** How the grid is laid: one lot depth for the whole site, and the site's edge its long streets run parallel to (else straight at the bearing). */
interface GridWay { depth?: number; along?: 'low' | 'high'; /** Set the streets by the blocks inside the site: a street along each side, square to the grid. */ frame?: boolean; /** Keep a row of lots between the streets and land kept open, as lots back onto it, instead of a street along its edge. */ back?: boolean;
  /** Where the land between it and the edge of the site is too shallow for that, the street round the edge runs along it, with one row of lots on the far side. */ past?: boolean;
  /** Block length, as a multiple of the one asked for. */ block?: number }

/**
 * The grid style (SPEC 6.1): the street pattern is worked out from the lot. One lot depth is found that divides the site
 * into whole blocks from edge to edge, near the depth asked for, so every block is two of it deep and the rows round the
 * edge one. The long streets run straight at the grid's bearing, or, where a long side of the site bends, parallel to
 * that side, each curve sharing its centre with the next and every cross street square to them all. The way with the
 * most frontage on land of an even lot depth is kept.
 */
export function proposeGridStyle(input: StreetLayoutInput): StreetLayout {
  const own = layGrid(input);
  if (!own.centrelines.length) return own;
  // Lanes set the depth of the rows themselves. Street ends are still put right, which is never worse than leaving them.
  if (input.lanes) return metSquare(own, input);
  const g = input.grid!, d = input.lotDepth, w = input.local.width, site = developable(input.site, input.reserved ?? []), a = gridBearing(site, g, input.accessPoints);
  const most = Math.max(d, input.maxLotDepth ?? d), ring = site.outer.map((q) => rotatePt(q, -a)), b = bounds(ring);
  // Clear across the site at a few places, less the ragged ends.
  const spans = Array.from({ length: HIERARCHY.spans }, (_, k) => { const x = b.minX + ((k + 1) * (b.maxX - b.minX)) / (HIERARCHY.spans + 1), hit = clipToPolygon(polygon(ring), pt(x, b.minY - 1), pt(x, b.maxY + 1)); return hit.length ? Math.max(...hit.map(([u, v]) => len(sub(v, u)))) : 0; }).sort((x, y) => x - y);
  const depths = [...new Set([b.maxY - b.minY, spans[spans.length >> 1]!].flatMap((span) => {
    const n = Math.round((span - w) / (2 * d + w));
    return [n - 1, n, n + 1].filter((k) => k >= 1).map((k) => (span - (k + 1) * w) / (2 * k + 2));
  }).filter((x) => x >= d * (1 - SEARCH.squeeze) && x <= Math.min(most, d * (1 + SEARCH.squeeze))).map((x) => Math.round(x * 100) / 100))];
  const framed = !input.ragged && site.holes.length > 0 && site.holes.length <= HIERARCHY.frames;
  const backs = !!input.clear?.length && site.holes.length > 0 && site.holes.length <= HIERARCHY.frames;
  const ways: GridWay[] = [...depths, d].flatMap((depth) => [{ depth }, ...(framed ? [{ depth, frame: true }] : []), ...(backs ? [{ depth, back: true }, { depth, back: true, frame: true }, { depth, back: true, frame: true, past: true }] : []), ...(typeof g.orientation === 'number' ? [] : [{ depth, along: 'low' as const }, { depth, along: 'high' as const }])]).flatMap((way): GridWay[] => (input.edgeLed ? [way, ...HIERARCHY.longer.map((block) => ({ ...way, block }))] : [way]));
  // Beside land kept open the rows seldom divide evenly, so frontage just past the even depths is graded (SPEC 6.16).
  // Two ways of drawing the grid often come to the same streets.
  const known = new Map<string, number>();
  const worth = (r: StreetLayout) => {
    const key = r.centrelines.map((c) => `${c.roadClass}/${c.corner ?? 0}/${c.culDeSac ? 1 : 0}/${c.points.map((p) => `${p.x},${p.y}`).join(' ')}`).join('|'), had = known.get(key);
    if (had !== undefined) return had;
    const v = worthOf(r);
    known.set(key, v);
    return v;
  };
  const worthOf = (r: StreetLayout) => {
    const L = new Layout({ ...input, site });
    for (const c of r.centrelines) L.push(spinePlaced(c, { collector: c.roadClass === input.collector.roadClass ? input.collector : input.local, bulbRadius: input.bulbRadius }));
    // Streets that run into each other away from an intersection, or turn back on themselves, cost more than the lots they bring.
    const bad = meetingCost(L, input.minAngle) + (input.edgeLed ? SEARCH.crossing * d * crossingsIn(L, entriesOf({ ...input, site })) : 0);
    const plain = goodFrontage(L, input.trim ? most : d * (1 + SEARCH.squeeze), !!input.clear?.length) - HIERARCHY.frontageCost * L.length() - totalArea(L.unserved()) / d - bad;
    if (!input.trim) return plain;
    // Land between streets too thin for a row of lots costs what it would have held on both sides.
    const free = difference([site], L.placed.flatMap((p) => bufferLine(p.shape, p.width / 2))), half = (d * (1 - SEARCH.squeeze)) / 2;
    return plain - (2 * Math.max(0, totalArea(free) - totalArea(intersection(offset(offset(free, -half), half), free)))) / d;
  };
  const scored = (r: StreetLayout) => (input.trim ? trimmed(r, input, worth) : { r, worth: worth(r) });
  type Scored = ReturnType<typeof scored>;
  // Street ends are put right two ways (metSquare, and the earlier reaimed). Each way keeps its own best layout, and the
  // earlier way's stays unless the other is clearly better: by more than a share of the street length, in lot frontage.
  // On a large site the earlier way is slow, so it is tried on the best few layouts only.
  const large = totalArea([site]) > HIERARCHY.largeSite, given = new Map<StreetLayout, StreetLayout>();
  const better = (a: Scored | null, b: Scored) => (!a || b.worth > a.worth + 1e-6 ? b : a);
  let bent: Scored | null = null, aimed: Scored | null = null;
  const tried: Scored[] = [];
  const take = (r: StreetLayout) => { const v = scored(metSquare(r, input)); given.set(v.r, r); tried.push(v); bent = better(bent, v); if (!large) aimed = better(aimed, scored(reaimed(r, input))); };
  // No street runs through a park, a block or land kept open.
  const core = [...offset(input.reserved ?? [], -w / 4), ...(input.clear ?? [])], enters = (r: StreetLayout) => core.length > 0 && r.centrelines.some((c) => totalArea(intersection(bufferLine(filletPolyline(c.points, c.corner ?? 0), 0.5), core)) > 1);
  const cuts = (r: StreetLayout) => !!input.exact?.length && landTaken(r.centrelines, input, input.exact) >= KEPT_TOLERANCE, spoilt: StreetLayout[] = [];
  const consider = (r: StreetLayout) => { if (enters(r)) return; if (cuts(r)) spoilt.push(r); else take(r); };
  consider(own);
  for (const way of ways) { const r = layGrid(input, way); if (r.centrelines.length) consider(r); }
  // A street round a fixed block that would clip its corners is used only where nothing else can be laid.
  if (!tried.length) spoilt.forEach(take);
  // Where every grid does, the plain one stands, and the plan says what its streets take.
  if (!tried.length) take(own);
  if (large) for (const v of [...tried].sort((x, y) => y.worth - x.worth).slice(0, HIERARCHY.reaimBest)) aimed = better(aimed, scored(reaimed(given.get(v.r)!, input)));
  const first = bent as Scored | null, second = aimed as Scored | null;
  if (!second) return first!.r;
  const margin = HIERARCHY.steady * second.r.centrelines.reduce((n, c) => n + lineLength(shapeOf(c)), 0);
  return first && first.worth > second.worth + margin ? first.r : second.r;
}

const shapes = new WeakMap<Centreline, Pt[]>();
/** A street's line with its corners rounded, worked out once. */
export function shapeOf(c: Centreline): Pt[] {
  let s = shapes.get(c);
  if (!s) shapes.set(c, (s = roundedLine(c.points, c.corner ?? 0)));
  return s;
}

/** A street that bends with its radius said: the bend standard's at a right-angle bend, the least a local street may have at a slighter one. */
export function withRadius<T extends Centreline>(c: T, input: Pick<StreetLayoutInput, 'local' | 'collector' | 'bendRadius'>): T {
  if (c.corner !== undefined || c.points.length < 3) return c;
  const main = c.roadClass === input.collector.roadClass, elbow = Math.max(0, (input.bendRadius ?? 0) - input.local.width / 2);
  const most = Math.max(...c.points.slice(1, -1).map((q, i) => Math.abs(turnAt(c.points[i]!, q, c.points[i + 2]!))));
  return most > HIERARCHY.bendTurn && elbow && !main ? { ...c, corner: elbow, bend: true } : { ...c, corner: (main ? input.collector : input.local).minRadius };
}

/** The bad meetings of a layout's streets. */
function meetingsOf(centrelines: readonly Centreline[], input: StreetLayoutInput, widthOf: (c: Centreline) => number = (c) => (c.roadClass === input.collector.roadClass ? input.collector : input.local).width) {
  return badMeetings(centrelines.map((c) => ({ id: c.id, shape: shapeOf(c), points: c.points, width: widthOf(c) })), input.minAngle);
}

/**
 * The grid with the ends of its streets put right where they meet the street round the edge badly. Such an end moves
 * along that street and bends to meet it square. Only the last stretch of the street changes: the rest keeps its line,
 * so the rows of lots beside it keep their depth. One curve is used where one can do it, and two where it cannot. A move is kept only where it leaves fewer bad meetings and every
 * street that joined still joins, so the work ends, and what is kept is never worse than what it started from. Of the
 * places an end may go, the nearest is taken, less what the move would cost in lots where it leaves less than two rows
 * between street ends.
 */
function metSquare(r: StreetLayout, input: StreetLayoutInput): StreetLayout {
  const w = input.local.width, reach = HIERARCHY.endReach * w, radius = input.local.minRadius, rows = 2 * input.lotDepth * (1 - SEARCH.squeeze) + w, wide = Math.max(w, input.collector.width, input.link?.width ?? 0);
  let all = r.centrelines, bad = meetingsOf(all, input);
  const inner = (c: Centreline) => c.id.startsWith('G') && !(input.accessPoints ?? []).some((q) => distToLine(q.at, c.points) < NETWORK.join);
  for (let moved = true; moved && bad.length;) {
    moved = false;
    for (const id of [...new Set(bad.flatMap((b) => b.ids))]) for (const last of [true, false]) {
      const c = all.find((x) => x.id === id);
      if (!c || !inner(c) || !bad.length) continue;
      const drawn = shapeOf(c), shape = last ? drawn : [...drawn].reverse(), tip = shape[shape.length - 1]!;
      if (!bad.some((b) => b.ids.includes(c.id) && len(sub(b.at, tip)) < reach)) continue;
      const others = all.filter((x) => x !== c), edges = others.filter((x) => x.id.startsWith('P'));
      // The ends of the other streets, each with a point a little way back along its street.
      const tips = others.flatMap((x) => { const l = shapeOf(x), n = lineLength(l); return [{ at: l[0]!, back: alongLine(l, Math.min(w, n / 2)).at }, { at: l[l.length - 1]!, back: alongLine(l, Math.max(n - w, n / 2)).at }]; });
      const held = tips.map((e) => e.at).filter((q) => len(sub(q, tip)) > NETWORK.join && distToLine(q, drawn) < NETWORK.join);
      // Other street ends on the street round the edge: the blocks between them and this one.
      const stands = tips.filter((e) => edges.some((x) => distToLine(e.at, shapeOf(x)) < NETWORK.join)), gap = (q: Pt) => Math.min(rows, ...stands.map((e) => len(sub(e.at, q))));
      const own = alongLine(shape, Math.max(lineLength(shape) - w, 0)).at, sideOf = (q: Pt, at: Pt, u: Pt) => Math.sign(u.x * (q.y - at.y) - u.y * (q.x - at.x));
      const feet = edges.flatMap((e) => e.points.slice(1).flatMap((q, i) => {
        const p = e.points[i]!, long = len(sub(q, p)), u = unit(sub(q, p));
        // Across from a street that comes in from the other side, the two line up. One on this side would share its end.
        return [...stands.filter((j) => distToLine(j.at, [p, q]) < NETWORK.join && sideOf(j.back, j.at, u) * sideOf(own, j.at, u) < 0).map((j) => ({ at: j.at, u })), ...Array.from({ length: Math.floor(long / HIERARCHY.station) + 1 }, (_, k) => ({ at: add(p, u, k * HIERARCHY.station), u }))];
      })).filter((f) => len(sub(f.at, tip)) < reach)
        // Not a street's width out of line with another street end, whatever class the streets are given later.
        .filter((f) => !stands.some((e) => { const g = len(sub(e.at, f.at)); return (g > 1e-6 || sideOf(e.back, e.at, f.u) * sideOf(own, e.at, f.u) >= 0) && g < wide + MEET.slack; }));
      let best: { all: Centreline[]; bad: typeof bad; cost: number } | null = null;
      const tryLine = (f: (typeof feet)[number], line: { points: Pt[]; corner: number; turn: number }) => {
        const { bend: _b, ...plain } = c, movedTo: Centreline = { ...plain, points: last ? line.points : [...line.points].reverse(), corner: line.corner };
        const now = shapeOf(movedTo), tight = leastSampledRadius(now);
        // No curve tighter than the one asked for, such as one cut short because the street is.
        if (held.some((q) => distToLine(q, now) >= NETWORK.join) || (tight !== null && tight < Math.min(radius, c.corner || radius) - HIERARCHY.thin)) return;
        const next = all.map((x) => (x === c ? movedTo : x)), left = meetingsOf(next, input);
        const cost = left.length * 1000 + len(sub(f.at, tip)) + radius * line.turn + 2 * Math.max(0, gap(tip) - gap(f.at));
        if (left.length < bad.length && (!best || cost < best.cost)) best = { all: next, bad: left, cost };
      };
      const bent = (twice: boolean) => { for (const f of feet) { const line = endBent(c.points.length === 2 ? shape : null, shape, f.at, f.u, w, radius, reach, twice); if (line) tryLine(f, line); } };
      bent(false);
      // Where the end cannot be put right on its own, the street is aimed at the new place from farther back, as a last resort.
      if (!best) {
        const pts = last ? [...c.points] : [...c.points].reverse(), kept = [pts[0]!, ...pts.slice(1, -1).filter((q) => len(sub(q, tip)) > reach)], from = kept[kept.length - 1]!;
        for (const f of feet) {
          const side = f.u.x * (from.y - f.at.y) - f.u.y * (from.x - f.at.x) > 0 ? 1 : -1, n = pt(-f.u.y * side, f.u.x * side), d = unit(sub(f.at, from)), off = Math.acos(Math.min(1, Math.max(-1, -(d.x * n.x + d.y * n.y))));
          if (off > HIERARCHY.endTurn) continue;
          const straight = off <= SEARCH.maxTurn, bend = add(f.at, n, w + radius * Math.tan(off / 2));
          if (!straight && len(sub(bend, from)) < w + radius * Math.tan(off / 2)) continue;
          tryLine(f, { points: straight ? [...kept, f.at] : [...kept, bend, f.at], corner: straight ? c.corner ?? 0 : Math.max(c.corner ?? 0, radius), turn: off });
        }
      }
      // Two curves, an S, only where nothing simpler does it.
      if (!best) bent(true);
      if (best) { ({ all, bad } = best); moved = true; }
    }
  }
  return all === r.centrelines ? r : { ...r, centrelines: all };
}

/**
 * The same repair, the earlier way: the end moves along the street round the edge and the whole street is aimed at the
 * new place. It can change the rows beside the street along its length, so it is kept as a second way that has to score
 * better than the first (proposeGridStyle), and stops after a set number of moves.
 */
function reaimed(r: StreetLayout, input: StreetLayoutInput): StreetLayout {
  const w = input.local.width, reach = HIERARCHY.endReach * w, radius = input.local.minRadius;
  let all = r.centrelines, bad = meetingsOf(all, input);
  const inner = (c: Centreline) => c.id.startsWith('G') && !(input.accessPoints ?? []).some((q) => distToLine(q.at, c.points) < NETWORK.join);
  for (let round = 0; bad.length && round < HIERARCHY.reaimRounds; round++) {
    const edges = all.filter((c) => c.id.startsWith('P')), joints = all.filter((c) => !c.id.startsWith('P') && !inner(c)).flatMap((c) => [c.points[0]!, c.points[c.points.length - 1]!]).filter((q) => edges.some((e) => distToLine(q, shapeOf(e)) < NETWORK.join));
    let best: { all: Centreline[]; bad: typeof bad; cost: number } | null = null;
    for (const c of all) if (inner(c) && bad.some((b) => b.ids.includes(c.id))) for (const last of [true, false]) {
      const pts = last ? [...c.points] : [...c.points].reverse(), tip = pts[pts.length - 1]!, start = pts[0]!;
      if (!bad.some((b) => b.ids.includes(c.id) && len(sub(b.at, tip)) < reach)) continue;
      const others = all.filter((x) => x !== c), before = shapeOf(c), held = others.flatMap((x) => [x.points[0]!, x.points[x.points.length - 1]!]).filter((q) => len(sub(q, tip)) > NETWORK.join && distToLine(q, before) < NETWORK.join);
      const feet = edges.flatMap((e) => e.points.slice(1).flatMap((q, i) => {
        const p = e.points[i]!, long = len(sub(q, p)), u = unit(sub(q, p));
        return [...joints.filter((j) => distToLine(j, [p, q]) < NETWORK.join).map((at) => ({ at, u, cost: 0 })), ...Array.from({ length: Math.floor(long / HIERARCHY.station) + 1 }, (_, k) => ({ at: add(p, u, k * HIERARCHY.station), u, cost: 1 }))];
      })).filter((f) => len(sub(f.at, tip)) < reach);
      const kept = [start, ...pts.slice(1, -1).filter((q) => len(sub(q, tip)) > reach)], from = kept[kept.length - 1]!;
      for (const f of feet) {
        const side = f.u.x * (from.y - f.at.y) - f.u.y * (from.x - f.at.x) > 0 ? 1 : -1, n = pt(-f.u.y * side, f.u.x * side), d = unit(sub(f.at, from)), off = Math.acos(Math.min(1, Math.max(-1, -(d.x * n.x + d.y * n.y))));
        if (off > HIERARCHY.endTurn) continue;
        const straight = off <= SEARCH.maxTurn, bend = add(f.at, n, w + radius * Math.tan(off / 2));
        if (!straight && len(sub(bend, from)) < w + radius * Math.tan(off / 2)) continue;
        const now = straight ? [...kept, f.at] : [...kept, bend, f.at], moved: Centreline = { ...c, points: last ? now : now.reverse(), ...(straight ? {} : { corner: Math.max(c.corner ?? 0, radius) }) };
        const line = shapeOf(moved);
        if (held.some((q) => distToLine(q, line) >= NETWORK.join)) continue;
        const next = all.map((x) => (x === c ? moved : x)), left = meetingsOf(next, input), cost = left.length * 1000 + f.cost * reach + len(sub(f.at, tip));
        if (left.length < bad.length && (!best || cost < best.cost)) best = { all: next, bad: left, cost };
      }
    }
    if (!best) break;
    ({ all, bad } = best);
  }
  return all === r.centrelines ? r : { ...r, centrelines: all };
}

/**
 * A street's line with its end taken to `foot` on another street, meeting it square. The street keeps its own line up
 * to where the bend begins. A straight street stays two straights and a curve of the given radius; one that curves
 * already is kept as drawn, point by point.
 */
function endBent(straight: readonly Pt[] | null, shape: readonly Pt[], foot: Pt, u: Pt, w: number, radius: number, reach: number, twiceOnly: boolean): { points: Pt[]; corner: number; turn: number } | null {
  const total = lineLength(shape), angle = (p: Pt, q: Pt) => Math.acos(Math.min(1, Math.max(-1, p.x * q.x + p.y * q.y)));
  const head = (upTo: number) => { const out: Pt[] = []; let run = 0; for (let i = 0; i < shape.length && run < upTo - 1e-6; i++) { out.push(shape[i]!); if (i + 1 < shape.length) run += len(sub(shape[i + 1]!, shape[i]!)); } return thin(out, HIERARCHY.thin); };
  let twice: { points: Pt[]; corner: number; turn: number } | null = null;
  for (let back = w; back <= 2 * reach && back < total - w; back += HIERARCHY.station) {
    const { at, dir } = alongLine(shape, total - back), side = u.x * (at.y - foot.y) - u.y * (at.x - foot.x) > 0 ? 1 : -1, n = pt(-u.y * side, u.x * side), square = pt(-n.x, -n.y);
    const off = angle(dir, square), to = sub(foot, at), aim = unit(to);
    if (off <= SEARCH.maxTurn) {
      // Near enough square already: the last stretch runs straight to the foot.
      if (angle(aim, dir) > SEARCH.maxTurn) continue;
      if (twiceOnly) return null;
      return straight ? { points: [straight[0]!, at, foot], corner: radius, turn: 0 } : { points: [...head(total - back), at, foot], corner: 0, turn: 0 };
    }
    // One curve: where the street's own line meets the square line from the foot is the corner it rounds.
    const den = dir.x * n.y - dir.y * n.x, t = Math.abs(den) < 1e-9 ? -1 : (to.x * n.y - to.y * n.x) / den, m = Math.abs(den) < 1e-9 ? -1 : (to.x * dir.y - to.y * dir.x) / den, tangent = radius * Math.tan(off / 2);
    if (off <= HIERARCHY.endTurn && t >= tangent && m >= tangent + w) {
      if (twiceOnly) return null;
      const corner = add(at, dir, t);
      return straight ? { points: [straight[0]!, corner, foot], corner: radius, turn: 0 } : { points: [...head(total - back), ...filletPolyline([at, corner, foot], radius)], corner: 0, turn: 0 };
    }
    if (twice || !twiceOnly) continue;
    // Two curves, where one cannot do it: the street turns aside first, then bends to meet the other square.
    let last = angle(aim, square), bend = add(foot, n, w + radius * Math.tan(last / 2));
    last = angle(unit(sub(bend, at)), square); bend = add(foot, n, w + radius * Math.tan(last / 2));
    const leg = sub(bend, at), first = angle(dir, unit(leg)), lead = radius * Math.tan(first / 2);
    if (last > HIERARCHY.endTurn || first > HIERARCHY.endTurn || len(leg) < lead + radius * Math.tan(last / 2) || total - back - lead < w) continue;
    const from = alongLine(shape, total - back - lead).at;
    twice = straight ? { points: [straight[0]!, at, bend, foot], corner: radius, turn: first } : { points: [...head(total - back - lead), ...filletPolyline([from, at, bend, foot], radius)], corner: 0, turn: first };
  }
  return twice;
}

/** A line with the points left out that lie within `tol` of the line through their neighbours. */
function thin(line: readonly Pt[], tol: number): Pt[] {
  if (line.length < 3) return [...line];
  const keep = line.map(() => false);
  keep[0] = keep[line.length - 1] = true;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let worst = 0, k = -1;
    for (let q = i + 1; q < j; q++) { const d = closestOnSegment(line[q]!, line[i]!, line[j]!).dist; if (d > worst) { worst = d; k = q; } }
    if (k >= 0 && worst > tol) { keep[k] = true; stack.push([i, k], [k, j]); }
  }
  return line.filter((_, i) => keep[i]);
}

/**
 * The grid without the streets inside it that run too close beside another for two rows of lots between them, where the
 * lots do better without. A straight one is judged stretch by stretch between its junctions, and what is left is one
 * street again.
 */
function trimmed(given: StreetLayout, input: StreetLayoutInput, worth: (r: StreetLayout) => number): { r: StreetLayout; worth: number } {
  const whole = given.centrelines, room = 2 * input.lotDepth * (1 - SEARCH.squeeze) + input.local.width;
  const start = { ...given, centrelines: whole.flatMap((c) => (c.id.startsWith('G') && c.points.length === 2 ? stretches(c, whole) : [c])) };
  let best = { r: start, worth: worth(start) };
  for (let again = true; again;) {
    again = false;
    for (const c of best.r.centrelines.filter((x) => x.id.startsWith('G'))) {
      const rest = best.r.centrelines.filter((x) => x !== c), r = { ...best.r, centrelines: rest };
      if (!crowded(c, rest, room) || hangs(rest, best.r.centrelines) || (input.accessPoints ?? []).some((q) => distToLine(q.at, c.points) < NETWORK.join)) continue;
      const v = worth(r);
      if (v > best.worth + 1e-6) { best = { r, worth: v }; again = true; }
    }
  }
  const joined: Centreline[] = [];
  for (const c of best.r.centrelines) {
    const last = joined[joined.length - 1];
    if (last && c.id.includes('/') && last.id.split('/')[0] === c.id.split('/')[0] && len(sub(last.points[last.points.length - 1]!, c.points[0]!)) < 1e-6) joined[joined.length - 1] = { ...last, points: [last.points[0]!, c.points[c.points.length - 1]!] };
    else joined.push(c);
  }
  return { r: { ...best.r, centrelines: joined.map((c) => ({ ...c, id: c.id.replace('/', '.') })) }, worth: best.worth };
}

/** A straight street cut where others meet it. */
function stretches(c: Centreline, all: readonly Centreline[]): Centreline[] {
  const [a, b] = [c.points[0]!, c.points[1]!], total = len(sub(b, a)), u = unit(sub(b, a)), at: number[] = [];
  for (const o of all) if (o !== c) {
    const line = filletPolyline([...o.points], o.corner ?? 0), hit = rayToLine(line, a, u, total);
    if (hit < total) at.push(hit);
    for (const e of [line[0]!, line[line.length - 1]!]) if (distToLine(e, c.points) < NETWORK.join) { const v = sub(e, a); at.push(v.x * u.x + v.y * u.y); };
  }
  const cuts = [0, ...at.sort((x, y) => x - y).filter((s, i, l) => s > NETWORK.join && s < total - NETWORK.join && (!i || s - l[i - 1]! > NETWORK.join)), total];
  return cuts.slice(1).map((s, i) => ({ ...c, id: `${c.id}/${i + 1}`, points: [i ? add(a, u, cuts[i]!) : a, i === cuts.length - 2 ? b : add(a, u, s)] }));
}

/** Does a street run closer than `least` beside another for half its length or more? */
function crowded(c: Centreline, rest: readonly Centreline[], least: number): boolean {
  const shape = filletPolyline([...c.points], c.corner ?? 0), total = lineLength(shape), others = rest.map((o) => filletPolyline([...o.points], o.corner ?? 0));
  const count = [0, 0];
  let n = 0;
  for (let s = HIERARCHY.station; s < total; s += HIERARCHY.station) {
    const { at, dir } = alongLine(shape, s);
    n++;
    [1, -1].forEach((side, k) => { const v = pt(-dir.y * side, dir.x * side), from = add(at, v, 1); if (others.some((o) => rayToLine(o, from, v, least) < least - 1)) count[k]!++; });
  }
  return n > 0 && Math.max(...count) >= n / 2;
}

/** Does leaving a street out leave another with an end on nothing? */
function hangs(rest: readonly Centreline[], all: readonly Centreline[]): boolean {
  const met = (c: Centreline, q: Pt, others: readonly Centreline[]) => others.some((o) => o !== c && distToLine(q, filletPolyline([...o.points], o.corner ?? 0)) < NETWORK.join);
  return rest.some((c) => [c.points[0]!, c.points[c.points.length - 1]!].some((q) => met(c, q, all) && !met(c, q, rest)));
}

/**
 * A street round a block, open where it runs so close to the street round the edge that no row of lots fits between: it
 * ends on that street each side of the gap, and the lots there run back to the block.
 */
function openLoop(loop: readonly Pt[], edge: readonly Pt[], least: number): Pt[] | null {
  const ring = [...edge, edge[0]!], pts = densify([...loop, loop[0]!], SEARCH.sample).slice(0, -1), n = pts.length;
  const near = pts.map((q) => distToLine(q, ring) < least);
  if (!near.includes(true) || !near.includes(false)) return null;
  // The longest stretch clear of the edge.
  let best = { from: 0, count: 0 };
  for (let i = 0; i < n; i++) if (!near[i] && near[(i + n - 1) % n]) { let k = 0; while (!near[(i + k) % n]) k++; if (k > best.count) best = { from: i, count: k }; }
  const run = Array.from({ length: best.count }, (_, k) => pts[(best.from + k) % n]!);
  if (run.length < 2) return null;
  return simplify([nearestOn(ring, run[0]!), ...run, nearestOn(ring, run[run.length - 1]!)], HIERARCHY.simplify);
}

/**
 * The line of the street round the edge where land in the way leaves a strip along the edge of the site that takes a
 * street and one row of lots, and no more: there it runs right along the land in the way, and the row is as deep as the
 * strip allows. Elsewhere it stands a lot depth in, as usual. Null where no piece leaves such a strip.
 */
function pastStrips(site: Polygon, { d, w, most }: { d: number; w: number; most: number }): { inset: Polygon[]; holes: number[] } | null {
  const ring = site.outer, n = ring.length, least = d * (1 - 2 * SEARCH.squeeze), depth = ring.map(() => d), at = new Set<number>();
  site.holes.forEach((h, k) => ring.forEach((a, i) => {
    const b = ring[(i + 1) % n]!, close = [...h, h[0]!], gap = Math.min(...h.map((q) => distToLine(q, [a, b])), ...densify([a, b], SEARCH.sample).map((q) => distToLine(q, close)));
    // Room for a row and the street, and not for a second row behind it.
    const row = gap - w;
    if (row < least || row > most || gap >= 2 * d * (1 - SEARCH.squeeze) + w) return;
    depth[i] = Math.min(depth[i]!, row); at.add(k);
  }));
  if (!at.size) return null;
  const low = Math.min(...depth), whole = offset([polygon(ring)], -(low + w / 2));
  const more = ring.flatMap((a, i) => { if (depth[i]! <= low + 1e-6) return []; const b = ring[(i + 1) % n]!, u = unit(sub(b, a)); return bufferLine([add(a, u, -depth[i]!), add(b, u, depth[i]!)], depth[i]! + w / 2); });
  return { inset: difference(whole, more), holes: [...at] };
}

/**
 * The grid at one bearing: a perimeter street one lot depth (plus half its right-of-way) in from the site boundary, so the edge
 * land is one row of lots backing onto the boundary; inside it, long streets two lot depths (plus the right-of-way)
 * apart and cross streets a block length apart, each spacing stretched or shrunk to a whole number of blocks between
 * the perimeter's sides, every grid street ending on the perimeter. A reserved park takes a loop street half a
 * right-of-way out from its edge, so it keeps its frontage, and the grid ends on that loop. The network stays inside
 * the site (SPEC 4.4): the binding step joins each access point to the nearest street.
 */
function layGrid(given: StreetLayoutInput, way: GridWay = {}): StreetLayout {
  const input = way.depth ? { ...given, lotDepth: way.depth } : given, g = input.grid && way.block ? { ...input.grid, blockLength: input.grid.blockLength * way.block } : input.grid;
  const reserved = [...(input.reserved ?? [])];
  const site = developable(input.site, reserved);
  const openSpace = reserved.map((p) => ({ polygon: p, use: 'park' as const }));
  if (!g || !(g.blockLength > 0)) return { centrelines: [], notes: ['No block length is set for the grid.'], openSpace, tiers: { through: 0, crescents: 0, courts: 0 } };
  const w = input.local.width, own = gridBearing(site, g, input.accessPoints);
  // With rear lanes the blocks inside the perimeter are two lane lots and the lane deep, and half of the wider through street (SPEC 7.5).
  const ln = input.lanes, more = ln ? ln.width + w + Math.max(0, input.collector.width - w) / 2 : 0, band = ln ? [2 * ln.lotDepth + more, 2 * ln.least + more, 2 * ln.most + more] as const : null;
  // Where they do not go evenly into the site, the lots round its edge give up a little depth.
  const goes = (bearing: number, depth: number, least: number) => {
    const at = offset([polygon(site.outer.map((p) => rotatePt(p, -bearing)))], -(depth + w / 2)).sort((x, y) => polygonArea(y) - polygonArea(x))[0];
    if (!at || !band) return false;
    const b = bounds(at.outer), span = b.maxY - b.minY, n = Math.max(1, Math.round(span / band[0]));
    return [n, n + 1, n - 1].some((k) => k >= 1 && span / k >= least - 1e-6 && span / k <= band[2]);
  };
  const give = [0, 1 / 3, 2 / 3, 1].map((k) => input.lotDepth * (1 - k * SEARCH.squeeze));
  // Where no depth works on the grid's own bearing, the rows run the other way, unless the person set the bearing.
  const bearings = band && typeof g.orientation !== 'number' ? [own, own + Math.PI / 2] : [own];
  const rows = band ? bearings.flatMap((b) => { const x = give.find((k) => goes(b, k, band[0])) ?? give.find((k) => goes(b, k, band[1])); return x === undefined ? [] : [{ b, d: x }]; })[0] : undefined;
  const a = rows?.b ?? own, d = rows?.d ?? input.lotDepth;
  const max = Math.max(d, input.maxLotDepth ?? d);
  // The perimeter: the outer ring of the site, a lot depth and half a street in; each park, half a street out.
  const outerOnly = polygon(site.outer);
  // A creek or a wood has a ragged edge: a street along it keeps its distance in smooth lines, not round every notch.
  const ease = input.ragged ? d * HIERARCHY.ease : HIERARCHY.simplify;
  const strips = way.past ? pastStrips(site, { d, w, most: max }) : null;
  if (way.past && !strips) return { centrelines: [], notes: [], openSpace, tiers: { through: 0, crescents: 0, courts: 0 } };
  const inset = strips ? strips.inset : input.ragged ? offset(offsetRound([outerOnly], -(1.5 * d + w / 2), 0.5), d / 2) : offset([outerOnly], -(d + w / 2)), holes = site.holes.map((h) => polygon(h)), edge = w / 2 + (input.edgeOff ?? 0) + (way.back ? d : 0);
  // Land cut out near the edge, where the perimeter would run through it: the perimeter turns in along its side instead.
  const cutting = holes.filter((h, i) => { if (strips?.holes.includes(i)) return false; const wide = offset([h], edge); return totalArea(intersection(wide, inset)) > 0 && totalArea(difference(wide, inset)) > 0; });
  const ring = (cutting.length ? difference(inset, offset(cutting, edge)) : inset).sort((x, y) => polygonArea(y) - polygonArea(x))[0];
  if (!ring || polygonArea(ring) < (2 * d + w) * (2 * d + w)) return { centrelines: [], notes: ['No grid fits this site at this lot depth: the site is too small for a perimeter street with lots on both sides.'], openSpace, tiers: { through: 0, crescents: 0, courts: 0 } };
  const whole = holes.filter((h) => !cutting.includes(h));
  const loops = [blunt(simplify(ring.outer, ease), w / 2), ...(way.frame ? [] : whole).map((h) => offset([h], edge)[0]?.outer).filter((h): h is Pt[] => !!h && h.length >= 3).map((h) => blunt(simplify(h, HIERARCHY.simplify), edge))];
  const insideLoops = difference([polygon(loops[0]!)], loops.slice(1).map((h) => polygon(h)));
  const opened = loops.map((l, i) => (i && input.trim ? openLoop(l, loops[0]!, w + d * (1 - SEARCH.squeeze)) : null));
  const inner = insideLoops.sort((x, y) => polygonArea(y) - polygonArea(x))[0] ?? polygon(loops[0]!);
  const local = inner.outer.map((p) => rotatePt(p, -a));
  const localInner = polygon(local, inner.holes.map((h) => h.map((p) => rotatePt(p, -a))));
  const bb = bounds(local);
  // Spacings stretched or shrunk to a whole number of blocks between the perimeter's sides: across, within two squeezed
  // lot depths and two maximum depths (plus a street); along, the block length.
  const fit = (span: number, want: number, lo: number, hi: number) => {
    const n = Math.max(1, Math.round(span / want));
    for (const k of [n, n + 1, n - 1, n + 2]) if (k >= 1 && span / k >= lo && span / k <= hi) return span / k;
    return span / n;
  };
  // A street along each side of a block, unless the street round the edge is too close for lots between: that street serves it then.
  const near = d * (1 - SEARCH.squeeze) + w, frames = (way.frame ? whole : []).map((h) => {
    const b = bounds(h.outer.map((p) => rotatePt(p, -a))), x0 = b.minX - edge, x1 = b.maxX + edge, y0 = b.minY - edge, y1 = b.maxY + edge;
    return { x0: x0 - bb.minX < near ? bb.minX - 1 : x0, x1: bb.maxX - x1 < near ? bb.maxX + 1 : x1, y0: y0 - bb.minY < near ? bb.minY - 1 : y0, y1: bb.maxY - y1 < near ? bb.maxY + 1 : y1 };
  });
  const across = band ? fit(bb.maxY - bb.minY, ...band) : fit(bb.maxY - bb.minY, 2 * d + w, 2 * d * (1 - SEARCH.squeeze) + w, 2 * max + w);
  const along = fit(bb.maxX - bb.minX, g.blockLength, g.blockLength * (1 - SEARCH.squeeze), g.blockLength * (1 + SEARCH.squeeze));
  const out: Centreline[] = [];
  const lines: { kind: 'long' | 'cross'; at: number; u: Pt; v: Pt }[] = [];
  const elbow = input.edgeLed ? input.local.minRadius : Math.max(0, (input.bendRadius ?? 0) - w / 2), sharpBend = elbow && !input.edgeLed ? { bend: true } : {};
  const family = way.along ? alongSide(localInner, way.along, { d, w, blockLength: g.blockLength, curve: input.ragged ? 0 : input.local.minRadius, elbow }) : null;
  if (way.along && !family) return { centrelines: [], notes: [], openSpace, tiers: { through: 0, crescents: 0, courts: 0 } };
  // Where the streets go between two edges: at the blocks' sides, the land between shared out evenly. One close to an entry point lines up with it.
  const doors = (input.accessPoints ?? []).filter(isEntry).map((p) => rotatePt(p.at, -a)), EPS = 1e-6;
  const places = (lo: number, hi: number, step: number, sides: number[], entries: number[]) => {
    const fixed = [...new Set(sides.filter((s) => s > lo + EPS && s < hi - EPS))].sort((x, y) => x - y).filter((s, i, l) => !i || s - l[i - 1]! > w), stops = [lo, ...fixed, hi], own = new Set(fixed);
    const at = stops.slice(1).flatMap((to, i) => { const from = stops[i]!, n = fixed.length ? Math.max(1, Math.round((to - from) / step)) : Math.round((to - from) / step); return Array.from({ length: Math.max(0, n - 1) }, (_, k) => from + ((k + 1) * (to - from)) / n).concat(i + 2 < stops.length ? [to] : []); });
    return at.map((s) => { const e = own.has(s) ? undefined : entries.filter((q) => Math.abs(q - s) < 2 * w).sort((x, y) => Math.abs(x - s) - Math.abs(y - s))[0]; return e ?? s; });
  };
  const ys = places(bb.minY, bb.maxY, across, frames.flatMap((f) => [f.y0, f.y1]), doors.filter((q) => q.x < bb.minX || q.x > bb.maxX).map((q) => q.y));
  const xs = places(bb.minX, bb.maxX, along, frames.flatMap((f) => [f.x0, f.x1]), doors.filter((q) => q.y < bb.minY || q.y > bb.maxY).map((q) => q.x));
  /** The land a grid street at one place can cross: not a block it would run through. */
  const land = (key: 'x' | 'y', at: number) => { const cut = frames.filter((f) => at > f[`${key}0`] + EPS && at < f[`${key}1`] - EPS); return cut.length ? difference([localInner], cut.map((f) => polygon([pt(f.x0, f.y0), pt(f.x1, f.y0), pt(f.x1, f.y1), pt(f.x0, f.y1)]))) : [localInner]; };
  if (!family) for (const y of ys) for (const [u, v] of land('y', y).flatMap((q) => clipToPolygon(q, pt(bb.minX - 1, y), pt(bb.maxX + 1, y)))) if (len(sub(v, u)) >= d + w) lines.push({ kind: 'long', at: y, u, v });
  if (!family) for (const x of xs) for (const [u, v] of land('x', x).flatMap((q) => clipToPolygon(q, pt(x, bb.minY - 1), pt(x, bb.maxY + 1)))) if (len(sub(v, u)) >= d + w) lines.push({ kind: 'cross', at: x, u, v });
  // The long line nearest the first entry point is the grid's through street (the collector class).
  const entry = (input.accessPoints ?? []).filter(isEntry).sort((p, q) => Number(q.movement === 'full') - Number(p.movement === 'full'))[0];
  const ey = entry ? rotatePt(entry.at, -a).y : (bb.minY + bb.maxY) / 2;
  const longs = lines.filter((l) => l.kind === 'long');
  // It keeps off the sides of a fixed block, which the narrower streets fit against.
  const beside = (y: number) => !!input.exact?.length && frames.some((f) => Math.abs(y - f.y0) < EPS || Math.abs(y - f.y1) < EPS), clearLongs = longs.filter((l) => !beside(l.at));
  const through = longs.length ? (clearLongs.length ? clearLongs : longs).reduce((x, y) => (Math.abs(y.at - ey) < Math.abs(x.at - ey) ? y : x)).at : null;
  for (const l of lines) {
    const roadClass = l.kind === 'long' && l.at === through ? input.collector.roadClass : input.local.roadClass;
    const minRadius = roadClass === input.collector.roadClass ? input.collector.minRadius : input.local.minRadius;
    const pts = [rotatePt(l.u, a), rotatePt(l.v, a)];
    const start = squareEnd([pts[1]!, pts[0]!], loops, minRadius, w), end = squareEnd(pts, loops, minRadius, w);
    // A street too short to bend at both ends bends at neither.
    const bent = [...(start ? [start[1], start[0]] : [pts[0]!]), ...(end ?? [pts[1]!])];
    const room = lineLength(pts) - (start ? len(sub(start[0], pts[0]!)) : 0) - (end ? len(sub(end[0], pts[1]!)) : 0);
    out.push({ id: 'G', points: room > 2 * minRadius ? bent : pts, roadClass, ...((start || end) && room > 2 * minRadius ? { corner: minRadius } : {}) });
  }
  if (family) {
    const middle = family.long.length ? family.long.reduce((x, y) => { const off = (l: Pt[]) => Math.abs(l[l.length >> 1]!.y - ey); return off(y.points) < off(x.points) ? y : x; }) : null;
    for (const l of family.long) out.push({ id: 'G', points: l.points.map((q) => rotatePt(q, a)), roadClass: l.offset === middle?.offset ? input.collector.roadClass : input.local.roadClass, corner: l.points.length > 2 ? l.radius : 0 });
    for (const l of family.cross) out.push({ id: 'G', points: l.map((q) => rotatePt(q, a)), roadClass: input.local.roadClass });
  }
  // Each loop in pieces that meet end to end in the middle of a straight edge, so nothing is drawn twice. A right-angle
  // bend takes the bend standard's radius, a slight one a curve; a piece holds corners of one kind.
  for (const [at, loop] of loops.entries()) {
    const open = opened[at];
    if (open) { out.push({ id: 'P', points: open, roadClass: input.local.roadClass, corner: elbow, ...sharpBend }); continue; }
    const n = loop.length;
    const mid = (i: number) => pt((loop[i % n]!.x + loop[(i + 1) % n]!.x) / 2, (loop[i % n]!.y + loop[(i + 1) % n]!.y) / 2);
    const radius = loop.map((q, i) => (Math.abs(turnAt(loop[(i + n - 1) % n]!, q, loop[(i + 1) % n]!)) > HIERARCHY.bendTurn ? elbow : input.ragged ? 0 : family?.bends.find((x) => len(sub(rotatePt(x.at, a), q)) < 1e-6)?.radius ?? input.local.minRadius));
    // Pieces start at a change of kind; a loop of one kind is cut in two.
    const cuts = radius.flatMap((r, i) => (r !== radius[(i + n - 1) % n] ? [i] : []));
    if (cuts.length < 2) cuts.splice(0, cuts.length, 1, Math.floor(n / 2) + 1);
    cuts.forEach((from, k) => {
      const to = cuts[(k + 1) % cuts.length]!, count = (to - from + n) % n || n;
      out.push({ id: 'P', points: [mid(from + n - 1), ...Array.from({ length: count }, (_, j) => loop[(from + j) % n]!), mid(from + count - 1)], roadClass: input.local.roadClass, corner: radius[from]!, ...(radius[from] === elbow ? sharpBend : {}) });
    });
  }
  const bound = bindAll(out, input);
  const centrelines = bound.centrelines.map((c, i) => ({ ...c, id: `${c.futureConnection ? 'F' : c.id.startsWith('P') ? 'P' : 'G'}${i + 1}` }));
  return {
    centrelines,
    notes: band && !rows ? [...bound.notes, 'This site does not divide into rows deep enough for lots on both sides of a lane, so the grid is laid out without room for lanes.'] : bound.notes,
    openSpace,
    tiers: { through: centrelines.filter((c) => c.roadClass === input.collector.roadClass).length, crescents: loops.length, courts: centrelines.filter((c) => c.culDeSac).length },
  };
}

/**
 * The end of a street that meets a loop too far off square (SEARCH.maxTurn, as side streets are held to), turned to meet
 * it square: the bend and the new end, or null where the end is square enough or the loop's edge has no room for it.
 */
function squareEnd([from, tip]: Pt[], loops: readonly (readonly Pt[])[], radius: number, w: number): [Pt, Pt] | null {
  const dir = unit(sub(tip!, from!));
  for (const loop of loops) for (let i = 0; i < loop.length; i++) {
    const p = loop[i]!, q = loop[(i + 1) % loop.length]!;
    if (distToLine(tip!, [p, q]) > LINED_UP) continue;
    const e = unit(sub(q, p)), along = dir.x * e.x + dir.y * e.y, off = Math.asin(Math.min(1, Math.abs(along)));
    if (off <= SEARCH.maxTurn + 1e-9) return null;
    // Back far enough for the curve to finish half a street before the loop's edge.
    const back = (radius * Math.tan(off / 2) + w) / Math.cos(off);
    const bend = add(tip!, dir, -back), foot = add(tip!, e, -back * along);
    const s = (foot.x - p.x) * e.x + (foot.y - p.y) * e.y;
    return s > w && s < len(sub(q, p)) - w ? [bend, foot] : null;
  }
  return null;
}

/** The long grid line through the first access point that phases the long streets, else the middle one: the through street of the grid. */
function longThroughAt(pieces: readonly { kind: 'long' | 'cross'; at: number }[], accY: number | undefined): number | null {
  const ys = [...new Set(pieces.filter((p) => p.kind === 'long').map((p) => p.at))];
  if (!ys.length) return null;
  const target = accY ?? (Math.min(...ys) + Math.max(...ys)) / 2;
  return ys.sort((x, y) => Math.abs(x - target) - Math.abs(y - target))[0]!;
}

/** A street round a block or round the edge of the site with its sharp corners cut off, no further from the block there than along its sides, so no corner turns back on itself. */
function blunt(ring: readonly Pt[], off: number): Pt[] {
  const n = ring.length;
  return ring.flatMap((q, i) => {
    const p = ring[(i + n - 1) % n]!, r = ring[(i + 1) % n]!, turn = Math.abs(turnAt(p, q, r));
    if (turn <= HIERARCHY.sharp) return [q];
    const back = Math.min((off / Math.cos(turn / 2) - off) / Math.sin(turn / 2), len(sub(p, q)) / 2, len(sub(r, q)) / 2);
    return [add(q, unit(sub(p, q)), back), add(q, unit(sub(r, q)), back)];
  });
}

/** The turn at b on the way from a to c (radians, left positive). */
function turnAt(a: Pt, b: Pt, c: Pt): number {
  const u = sub(b, a), v = sub(c, b);
  return Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y);
}

/** A line moved sideways (left positive), its straight parts still meeting at corners, and its ends run on by `more`. */
function beside(line: readonly Pt[], off: number, more: number): Pt[] {
  const dirs = line.slice(1).map((q, i) => unit(sub(q, line[i]!)));
  return line.map((q, i) => {
    const u = dirs[Math.max(0, i - 1)]!, v = dirs[Math.min(dirs.length - 1, i)]!, half = Math.max(0.2, (1 + u.x * v.x + u.y * v.y) / 2);
    const n = pt(-(u.y + v.y) / 2 / half, (u.x + v.x) / 2 / half), at = add(q, n, off);
    return i === 0 ? add(at, v, -more) : i === line.length - 1 ? add(at, u, more) : at;
  });
}

/** The parts of a line inside a polygon, corners kept. */
function clipLineTo(poly: Polygon, line: readonly Pt[]): Pt[][] {
  const out: Pt[][] = [];
  for (let i = 0; i + 1 < line.length; i++) for (const [u, v] of clipToPolygon(poly, line[i]!, line[i + 1]!)) {
    const last = out[out.length - 1], end = last?.[last.length - 1];
    if (end && len(sub(end, u)) < 1e-6 && len(sub(u, line[i]!)) < 1e-6) last.push(v);
    else out.push([u, v]);
  }
  return out;
}

/**
 * Long streets parallel to one side of the street round the edge, a whole block apart, and cross streets square to them
 * (in the grid's own frame). The curves of neighbouring streets share a centre, so a block keeps its depth round a bend,
 * and a cross street stands at a bend where one is near. Null where that side is one straight line, or turns too much.
 */
function alongSide(inner: Polygon, side: 'low' | 'high', p: { d: number; w: number; blockLength: number; curve: number; elbow: number }): { long: { points: Pt[]; radius: number; offset: number }[]; cross: [Pt, Pt][]; bends: { at: Pt; radius: number }[] } | null {
  const ring = inner.outer, n = ring.length, step = 2 * p.d + p.w, b = bounds(ring);
  // The side: the longest run of edges that go lengthwise, on the low or the high part of the ring.
  const mid = (b.minY + b.maxY) / 2, level = (i: number) => { const u = ring[i % n]!, v = ring[(i + 1) % n]!; return Math.abs(v.y - u.y) < Math.abs(v.x - u.x) * Math.tan(HIERARCHY.sideTurn) && ((u.y + v.y) / 2 < mid) === (side === 'low'); };
  let best: Pt[] = [];
  for (let i = 0; i < n; i++) {
    if (!level(i) || level(i + n - 1)) continue;
    const run = [ring[i]!];
    for (let k = i; level(k) && run.length <= n; k++) run.push(ring[(k + 1) % n]!);
    if (lineLength(run) > lineLength(best)) best = run;
  }
  if (best.length < 3) return null;
  const guide = best[0]!.x < best[best.length - 1]!.x ? best : [...best].reverse(), into = side === 'low' ? 1 : -1;
  const turns = guide.slice(1, -1).map((q, i) => turnAt(guide[i]!, q, guide[i + 2]!) * into);
  if (Math.max(...turns.map(Math.abs)) > HIERARCHY.sideTurn) return null;
  const steep = (u: Pt, v: Pt) => Math.abs(v.y - u.y) > Math.abs(v.x - u.x);
  const far = b.maxX - b.minX + b.maxY - b.minY, count = Math.floor((b.maxY - b.minY) / step), long: { points: Pt[]; radius: number; offset: number }[] = [];
  const all = turns.every((t) => t >= 0) ? 1 : turns.every((t) => t <= 0) ? -1 : 0;
  // The curves share a centre. Where the side turns toward the others it is the outermost, as wide as its straight parts
  // leave room for: its end parts are shared with the street round the edge past them.
  const share = guide.map((_, i) => (i > 0 && i + 1 < guide.length ? Math.tan(Math.abs(turns[i - 1]!) / 2) : 0));
  const room = Math.min(...guide.slice(1).map((q, i) => { const l = len(sub(q, guide[i]!)), t = share[i]! + share[i + 1]!; return t > 1e-9 ? ((i === 0 || i + 2 === guide.length ? HIERARCHY.endTangent : 1) * l) / t : Infinity; }));
  const guideRadius = all > 0 ? Math.max(Math.min(p.curve, room), Math.min(p.curve + count * step, room)) : p.curve;
  const radiusAt = (k: number) => Math.max(p.curve, guideRadius - all * k * step);
  const bends = all ? guide.slice(1, -1).map((q) => ({ at: q, radius: guideRadius })) : [];
  // The street round the edge as it is drawn, its corners rounded, which the others end on.
  const start = pt((ring[0]!.x + ring[n - 1]!.x) / 2, (ring[0]!.y + ring[n - 1]!.y) / 2), round = [start, ...ring, start];
  const edge = polygon(sampleAlignment(fillet(round, (i) => { const q = round[i]!, turn = turnAt(round[Math.max(0, i - 1)]!, q, round[Math.min(n + 1, i + 1)]!); return Math.abs(turn) > HIERARCHY.bendTurn ? p.elbow : bends.find((x) => len(sub(x.at, q)) < 1e-6)?.radius ?? p.curve; }).alignment).slice(0, -1));
  for (let k = 1; k <= count; k++) for (const piece of clipLineTo(edge, beside(guide, into * k * step, far))) {
    if (lineLength(piece) < p.d + p.w) continue;
    // Room for the rows between it and the street round the edge on the far side.
    const ends = densify(piece, p.d / 2), near = ends.filter((q) => Math.min(...ring.map((r, i) => ([r, ring[(i + 1) % n]!].every((v) => distToLine(v, guide) < 1e-6) ? Infinity : distToLine(q, [r, ring[(i + 1) % n]!])))) < step * 0.6).length;
    if (near > ends.length / 2) continue;
    long.push({ points: piece, radius: radiusAt(k), offset: k });
  }
  // Cross streets at even steps along the line through the middle, each moved to a bend that is near, and spare ones half
  // way between, for where the curve opens out.
  const middle = beside(guide, (into * (b.maxY - b.minY)) / 2, 0), total = lineLength(middle), parts = Math.max(1, Math.round(total / p.blockLength));
  const at = middle.map((_, i) => lineLength(middle.slice(0, i + 1))), used = new Set<number>(), smooth = long.map((l) => filletPolyline(l.points, l.radius));
  const across = (s0: number, bends: boolean): [Pt, Pt][] => {
    let s = s0, bend = -1;
    if (bends) for (let i = 1; i + 1 < at.length; i++) if (!used.has(i) && Math.abs(at[i]! - s0) < total / parts / 3 && (bend < 0 || Math.abs(at[i]! - s0) < Math.abs(at[bend]! - s0))) bend = i;
    if (bend > 0) { s = at[bend]!; used.add(bend); }
    const i = bend > 0 ? bend : Math.max(0, at.findIndex((x) => x > s) - 1), dirs = [bend > 0 ? i - 1 : i, i].map((j) => unit(sub(middle[j + 1]!, middle[j]!)));
    const o = bend > 0 ? middle[i]! : add(middle[i]!, dirs[1]!, s - at[i]!), t = unit(pt(dirs[0]!.x + dirs[1]!.x, dirs[0]!.y + dirs[1]!.y)), nrm = pt(-t.y, t.x);
    // In parts from one long street to the next.
    return clipToPolygon(edge, add(o, nrm, -far), add(o, nrm, far)).filter(([u, v]) => len(sub(v, u)) >= p.d + p.w).flatMap(([u, v]) => {
      const dir = unit(sub(v, u)), on = [0, ...smooth.map((l) => rayToLine(l, u, dir, Infinity)).filter((x) => x < len(sub(v, u))), len(sub(v, u))].sort((x, y) => x - y);
      return on.slice(1).flatMap((x, k): [Pt, Pt][] => (x - on[k]! > 1e-6 ? [[add(u, dir, on[k]!), add(u, dir, x)]] : []));
    });
  };
  // Where they draw together some stop at a long street, every other one first, so no block is left short.
  const cross: [Pt, Pt][] = [], tries = [...Array.from({ length: parts - 1 }, (_, k) => k + 1).sort((x, y) => (x % 2) - (y % 2) || x - y).map((k) => ({ s: (total * k) / parts, main: true })), ...Array.from({ length: parts }, (_, k) => ({ s: (total * (k + 0.5)) / parts, main: false }))];
  for (const t of tries) {
    const least = p.blockLength * (t.main ? HIERARCHY.shortBlock : HIERARCHY.splitBlock);
    const fits = across(t.s, t.main).map((q) => ({ q, ok: cross.every((o) => distToLine(q[0], o) >= least && distToLine(q[1], o) >= least) && (t.main || q.every((e) => ring.every((r, i) => !steep(r, ring[(i + 1) % n]!) || distToLine(e, [r, ring[(i + 1) % n]!]) >= least))) }));
    // One run of parts that touch, the longest.
    let run: [Pt, Pt][] = [], best: [Pt, Pt][] = [];
    for (const f of fits) { run = f.ok ? (run.length && len(sub(run[run.length - 1]![1], f.q[0])) < 1e-6 ? [...run, f.q] : [f.q]) : []; if (run.length > best.length) best = run; }
    if (best.length) cross.push([best[0]![0], best[best.length - 1]![1]]);
  }
  return long.length || cross.length ? { long, cross, bends } : null;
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

/** The cluster style is a conservation subdivision: see conservation.ts. */
export { proposeConservation as proposeCluster };
