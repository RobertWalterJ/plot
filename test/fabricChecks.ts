/**
 * Shared layout checks for lot fabric tests: run a site and its streets
 * through the same pipeline the app uses, and measure what a planner checks
 * by eye (side lines square to the street, lots on one street, back land).
 */
import { closestOnSegment, intersection, labelPoint, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../src/geometry/index.ts';
import { DEFAULT_VALIDITY_PARAMS } from '../src/generators/lots/validity.ts';
import { DEFAULT_OPEN_SPACE_PARAMS, type LotCache } from '../src/generators/lots/index.ts';
import { freshDoc, makeRoot, bindingFor, centrelinesOf, defaultPresetIds, type Doc, type Street } from '../src/app/docmodel.ts';
import { applyHouseStyle, applyPattern, curvedStreets } from '../src/app/pattern.ts';
import { findPattern, HOUSE_STYLES } from '../src/principles/presets.ts';
import { computeRoads, computeFabric, buildPrinciples, type FabricRequest } from '../src/app/subdivide.ts';
import { toParkingParams } from '../src/app/params.ts';
import { DEFAULTS } from '../src/app/defaults.ts';
import { loadCombined, roadClasses } from '../src/app/rulesets.ts';
import type { StreetGround } from '../src/principles/streetGrade.ts';
import type { SiteAccess } from '../src/app/access.ts';

export type Layout = ReturnType<typeof runLayout>;

/**
 * Lots for a site on the Toronto DIPS streets, with a pattern preset applied.
 * `streets` 'propose' asks the pattern's street proposer for them, as the
 * Propose streets button does, with the given confirmed access points.
 */
/** Milliseconds per stage of runLayout, for the timing harness (scripts/timing.ts). */
export interface StageTimes { streets: number; roads: number; fabric: number }
/** Options for runLayout: stage times to fill in, and whether the leftover search runs (SPEC Phase 14). */
export interface RunOptions { /** Where the curvilinear streets are laid out from (SPEC 6.22); left out, the better of the two. */ lead?: 'best' | 'edges' | 'main'; /** Regular rows (LotInput.regular). */ regular?: boolean; /** Blocks finished side by side; left out, by the size of the site. */ sideBySide?: boolean; /** Whether the site is planned as a neighbourhood; left out, Plot's own choice by size. */ plan?: 'auto' | 'on' | 'off'; /** Walkways across blocks longer than 120 m. */ walkways?: boolean; /** A zoning preset by id, in place of Toronto's. */ zoning?: string; /** Road standards by id, in place of Toronto's. */ engineering?: string; times?: StageTimes; leftovers?: 'resolve' | 'defer' | 'held'; share?: { part: number; of: number }; cache?: LotCache; ownMix?: boolean; /** A house style by id (SPEC section 8). */ houses?: string; /** Rear lanes on for the whole layout (SPEC 7.5). */ lanes?: boolean; /** Main street rows, with rear lanes. */ rows?: boolean; /** The existing ground (SPEC Phase 16). */ levels?: StreetGround }

/** The streets of a layout, as proposed or given, and the rights-of-way drawn from them: runLayout without its lots. */
export function layoutStreets(site: Pt[], streets: readonly Street[] | 'propose', patternId?: string, style?: 'hierarchy' | 'grid' | 'cluster', accessPoints: readonly SiteAccess[] = [], { times, houses, lanes, rows, walkways, levels, zoning, engineering, regular, plan, lead }: RunOptions = {}) {
  let doc: Doc = freshDoc();
  if (regular !== undefined) doc = { ...doc, lotMix: { ...doc.lotMix, regular } };
  if (plan) doc = { ...doc, centres: { ...doc.centres, plan } };
  if (zoning) doc = { ...doc, zoningId: zoning };
  doc = { ...doc, mode: 'subdivision', boundary: site, engineeringId: engineering ?? 'toronto-dips/local-streets', streets: [], zones: makeRoot(site, 'subdivision'), accessPoints: accessPoints.map((a) => ({ ...a, at: { ...a.at } })) };
  const preset = patternId ? findPattern(patternId) : undefined;
  if (preset) doc = { ...doc, ...applyPattern(doc, preset) };
  if (style) doc = { ...doc, principles: { ...doc.principles, layout: { ...doc.principles.layout, style } } };
  if (lead) doc = { ...doc, principles: { ...doc.principles, layout: { ...doc.principles.layout, lead } } };
  if (walkways) doc = { ...doc, principles: { ...doc.principles, midblock: { ...doc.principles.midblock, on: true, maxBlockLength: 120 } } };
  if (lanes) doc = { ...doc, principles: { ...doc.principles, lanes: { ...doc.principles.lanes, on: true } } };
  if (rows) doc = { ...doc, principles: { ...doc.principles, lanes: { ...doc.principles.lanes, on: true, rows: true } } };
  const houseStyle = HOUSE_STYLES.find((h) => h.id === houses);
  if (houseStyle) doc = { ...doc, ...applyHouseStyle(doc, houseStyle) };
  let notes: string[] = [];
  if (streets === 'propose') {
    if (!preset) throw new Error('Proposing streets needs a pattern');
    const t0 = performance.now();
    const r = curvedStreets({ ...doc, ...(levels ? { levels } : {}) }, preset, loadCombined(defaultPresetIds(doc)), roadClasses(defaultPresetIds(doc)));
    if (times) times.streets = performance.now() - t0;
    doc = { ...doc, streets: r.streets, openSpace: r.openSpace, planned: r.planned, brief: r.brief };
    notes = r.notes;
  } else {
    doc = { ...doc, streets: streets.map((x) => ({ ...x, points: x.points.map((p) => ({ ...p })) })) };
  }
  const binding = bindingFor(doc, doc.zones.id);
  const t1 = performance.now();
  const roads = computeRoads({ site: polygon(doc.boundary), streets: centrelinesOf(doc.streets), binding, minBlockArea: DEFAULTS.minBlockArea, regular: doc.lotMix.regular });
  if (times) times.roads = performance.now() - t1;
  return { doc, roads, notes };
}

export function runLayout(site: Pt[], streets: readonly Street[] | 'propose', patternId?: string, style?: 'hierarchy' | 'grid' | 'cluster', accessPoints: readonly SiteAccess[] = [], options: RunOptions = {}) {
  const { times, leftovers, cache, ownMix, share, sideBySide } = options;
  const { doc, roads, notes } = layoutStreets(site, streets, patternId, style, accessPoints, options);
  const t2 = performance.now();
  const fab = computeFabric(fabricRequest(doc, roads, { leftovers, ownMix, share, sideBySide }), cache);
  if (times) times.fabric = performance.now() - t2;
  return { doc, roads, fab, notes };
}

/** The fabric request runLayout sends for a layout's blocks (every block a lot block under the site's binding). */
export function fabricRequest(doc: Doc, roads: ReturnType<typeof computeRoads>, { leftovers, ownMix, share, sideBySide }: Pick<RunOptions, 'leftovers' | 'ownMix' | 'share' | 'sideBySide'> = {}): FabricRequest {
  const binding = bindingFor(doc, doc.zones.id);
  const jobs = roads.blocks.map((p, i) => ({ id: `b${i}`, name: `B${i + 1}`, polygon: p, program: 'lot_fabric' as const, binding }));
  return {
    blocks: jobs, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: doc.lotMix.mixBasis, parkingParams: toParkingParams(doc.params),
    maxLotDepth: doc.maxLotDepth ?? undefined, lotDepth: DEFAULTS.lotDepth, maxDepthRatio: DEFAULTS.maxDepthRatio, regular: doc.lotMix.regular, principles: buildPrinciples(doc, roads), leftovers, ownMix, ...(share ? { share } : {}), ...(sideBySide !== undefined ? { sideBySide } : {}), access: doc.accessPoints,
  };
}

/** Headline numbers: lots, net density (lots per block hectare), back land share, street length per lot. */
export function measures(r: Layout) {
  const blocks = totalArea(r.roads.blocks);
  const back = totalArea(r.fab.remnants.filter((x) => x.kind === 'block').map((x) => x.polygon));
  const unassigned = totalArea(r.fab.remnants.filter((x) => x.kind !== 'block').map((x) => x.polygon));
  const streetLength = r.doc.streets.reduce((s, x) => s + lineLength(x.points), 0);
  return {
    lots: r.fab.lots.length,
    net: r.fab.lots.length / (blocks / 1e4),
    backShare: back / blocks,
    unassignedShare: unassigned / blocks,
    streetLength,
    streetPerLot: streetLength / Math.max(1, r.fab.lots.length),
  };
}

/** Edges of a ring that lie along a right-of-way edge. */
function onStreet(a: Pt, b: Pt, rings: Pt[][], site: Pt[]): { dir: Pt } | null {
  const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  const onSite = (p: Pt) => site.some((s, k) => closestOnSegment(p, s, site[(k + 1) % site.length]!).dist < 0.02);
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    // A right-of-way edge along the site boundary (where a street is cut off at the edge) is not frontage.
    if (onSite(p) && onSite(q)) continue;
    if (closestOnSegment(m, p, q).dist < 0.02 && closestOnSegment(a, p, q).dist < 0.02 && closestOnSegment(b, p, q).dist < 0.02) {
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { dir: pt((q.x - p.x) / l, (q.y - p.y) / l) };
    }
  }
  return null;
}

/**
 * Angle (degrees) between each shared side lot line and the street normal
 * where it leaves the street. The street direction is read from the lot's own
 * front edges beside that point.
 */
export function sideLineAngles(r: Layout): { lot: number; corner: boolean; angle: number }[] {
  const rings = r.roads.row.flatMap((p) => [p.outer, ...p.holes]);
  const lots = r.fab.lots;
  const out: { lot: number; corner: boolean; angle: number }[] = [];
  for (const l of lots) {
    const ring = l.polygon.outer, n = ring.length;
    const street = ring.map((a, i) => onStreet(a, ring[(i + 1) % n]!, rings, r.doc.boundary));
    for (let i = 0; i < n; i++) {
      // A side line starts where a run of street frontage ends.
      const prev = street[(i - 1 + n) % n], here = street[i];
      if (!(prev && !here) && !(!prev && here)) continue;
      const front = (prev ?? here)!.dir;
      const a = ring[i]!;
      // Follow the side line inward over its straight first stretch.
      const step = prev ? 1 : -1;
      const b = ring[(i + step + n) % n]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 2) continue;
      // Shared with a neighbour: a lot on the other side of its midpoint.
      const mid = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const probes = [pt(mid.x + nx * 0.05, mid.y + ny * 0.05), pt(mid.x - nx * 0.05, mid.y - ny * 0.05)];
      const owners = lots.filter((o) => o !== l && probes.some((p) => totalArea(intersection([o.polygon], [polygon([pt(p.x - 0.01, p.y - 0.01), pt(p.x + 0.01, p.y - 0.01), pt(p.x + 0.01, p.y + 0.01), pt(p.x - 0.01, p.y + 0.01)])])) > 0)).length;
      if (!owners) continue;
      const cos = Math.abs(((b.x - a.x) * front.x + (b.y - a.y) * front.y) / len);
      out.push({ lot: l.number, corner: l.corner, angle: (Math.asin(Math.min(1, cos)) * 180) / Math.PI });
    }
  }
  return out;
}

/** Lots that touch two streets that do not meet at the lot's corner (a through lot). */
export function throughLots(r: Layout) {
  const roads = r.roads.roads;
  const touching = r.fab.lots.map((l) => roads.filter((rd) => totalArea(intersection(offset([l.polygon], 0.05), rd.row)) > 0.01));
  const meet = (a: typeof roads[number], b: typeof roads[number]) => totalArea(intersection(offset(a.row, 0.05), b.row)) > 0.01;
  return touching.filter((ts) => ts.some((a, i) => ts.slice(i + 1).some((b) => !meet(a, b))));
}

/** Is the lot a pie lot round a turning circle: two or more of its corners on the circle's street line? */
function bulbPie(r: Layout, l: Layout['fab']['lots'][number]): boolean {
  return r.roads.bulbs.some((b) => l.polygon.outer.filter((q) => Math.abs(Math.hypot(q.x - b.centre.x, q.y - b.centre.y) - b.fittedStreetLineRadius) < 0.2).length >= 2);
}

/** Length of a piece's boundary along the right-of-way (m), read as the area of a thin skin over it. */
export function frontageOn(piece: Polygon, row: readonly Polygon[]): number {
  const skin = 0.05;
  return totalArea(intersection(offset([piece], skin), [...row])) / skin;
}

/**
 * The use a piece has, or the one Plot says it could have. A leftover piece has been given no use since 2026-12-28 (SPEC
 * 7.3). These checks still tell land with a purpose anyone could name from land with none, so their limits did not change.
 */
const purpose = (x: { use?: string; could?: string }) => x.use ?? x.could;
/**
 * Pieces of land a plan of subdivision could not create (SPEC 7.3 item 5): anything that is not a lot, the right-of-way,
 * or a public block (park, walkway, landscape, conservation), unless it is a block that fronts a public street for at
 * least the access width or touches a future-connection access point. Every labelled remnant is one, whatever its size.
 */
export function orphans(r: Layout): Polygon[] {
  const future = r.doc.accessPoints.filter((a) => a.movement === 'future-connection').map((a) => a.at);
  const touchesFuture = (p: Polygon) => future.some((f) => totalArea(intersection([p], [polygon([pt(f.x - 1, f.y - 1), pt(f.x + 1, f.y - 1), pt(f.x + 1, f.y + 1), pt(f.x - 1, f.y + 1)])])) > 0);
  return r.fab.remnants.filter((x) => {
    if (purpose(x)) return false;
    if (x.kind !== 'block') return true;
    return frontageOn(x.polygon, r.roads.row) < DEFAULT_OPEN_SPACE_PARAMS.accessWidth && !touchesFuture(x.polygon);
  }).map((x) => x.polygon);
}

/**
 * What a subdivision planner checks on a plan: merged lots (counted both ways, see mergedOld), back land (blocks
 * that are not a deliberate park or walkway, plus remnants) as a share of the
 * site, remnants over a square metre, and lots far larger than the median for
 * their typology that are not pie lots round a turning circle.
 */
export function planMetrics(r: Layout, bigFactor = 1.6) {
  const site = Math.abs(r.doc.boundary.reduce((s, p, i) => { const q = r.doc.boundary[(i + 1) % r.doc.boundary.length]!; return s + p.x * q.y - q.x * p.y; }, 0) / 2);
  const back = totalArea(r.fab.remnants.filter((x) => !purpose(x)).map((x) => x.polygon));
  const open = totalArea(r.fab.remnants.filter((x) => purpose(x)).map((x) => x.polygon));
  const byType = new Map<string, number[]>();
  for (const l of r.fab.lots) byType.set(l.typology, [...(byType.get(l.typology) ?? []), l.area]);
  const median = new Map([...byType].map(([k, v]) => { const s = [...v].sort((a, b) => a - b); return [k, s[Math.floor(s.length / 2)]!] as const; }));
  return {
    lots: r.fab.lots.length,
    merged: r.fab.lots.filter((l) => l.merged).length,
    mergedShare: r.fab.lots.filter((l) => l.merged).length / Math.max(1, r.fab.lots.length),
    // The counting before Phase 7c: a lot that took in any leftover piece over a sliver counts as merged, however small
    // the piece next to the lot (SPEC 7.3, FOLD_MERGE_SHARE).
    mergedOld: r.fab.lots.filter((l) => l.merged || l.folded).length,
    mergedOldShare: r.fab.lots.filter((l) => l.merged || l.folded).length / Math.max(1, r.fab.lots.length),
    backLandShare: back / site,
    openSpaceShare: open / site,
    redRemnants: r.fab.remnants.filter((x) => x.kind !== 'block' && totalArea([x.polygon]) > 1).length,
    orphans: orphans(r).length,
    oversized: r.fab.lots.filter((l) => l.area > bigFactor * median.get(l.typology)! && !bulbPie(r, l) && !l.review).map((l) => l.number),
    review: r.fab.lots.filter((l) => l.review).length,
  };
}

/**
 * Open land that could be a lot: a leftover block (not conservation land, not open space reserved before the streets)
 * with street frontage of at least the smallest minimum lot frontage in the mix and at least the smallest minimum lot
 * area. The cutter makes such land a lot, or joins it to a lot, where a legal lot fits (SPEC 7.3).
 */
export function lotSizedOpenLand(r: Layout): Polygon[] {
  const lots = r.fab.lots;
  const minF = Math.min(...lots.map((l) => l.requirements.frontage?.value ?? Infinity));
  const minA = Math.min(...lots.map((l) => l.requirements.area?.value ?? Infinity));
  return r.fab.remnants
    .filter((x) => x.use !== 'conservation' && !x.reason.includes('reserved before'))
    .filter((x) => frontageOn(x.polygon, r.roads.row) >= minF && polygonArea(x.polygon) >= minA)
    .map((x) => x.polygon);
}

/**
 * Lots that are genuinely splittable: with the frontage and area of two legal lots of their typology (twice the
 * minimum frontage and twice the minimum area), halves no deeper for their width than the design depth ratio allows
 * (DEFAULTS.maxDepthRatio, which the generator applies to every lot but corner and knuckle lots), and not refused by
 * the oversized-lot split (`splitRefused`: no cut it tried gave two lots that pass the gate). A lot that meets the
 * first two only is potentially splittable: one lot by design or by the gate, counted apart. A corner, knuckle or
 * pocket lot within 2.5 times the median area of its typology is allowed.
 */
export function splittableLots(r: Layout): string[] {
  return splittable(r).genuine;
}

/** Both counts: genuinely splittable lots (as `splittableLots`) and those that are only potentially splittable. */
export function splittable(r: Layout): { genuine: string[]; potential: string[] } {
  const big = potentiallySplittable(r);
  const lots = new Map(r.fab.lots.map((l) => [l.id, l]));
  const ratio = DEFAULTS.maxDepthRatio;
  const halvesFit = (id: string) => { const l = lots.get(id)!; return !l.splitRefused && (l.corner || l.knuckle || l.depth <= (ratio * l.frontage) / 2 + 1e-9); };
  return { genuine: big.filter(halvesFit), potential: big.filter((id) => !halvesFit(id)) };
}

function potentiallySplittable(r: Layout): string[] {
  const lots = r.fab.lots;
  const median = (t: string) => { const a = lots.filter((l) => l.typology === t).map((l) => l.area).sort((x, y) => x - y); return a[a.length >> 1] ?? 0; };
  return lots.filter((l) => {
    const f = l.requirements.frontage?.value, a = l.requirements.area?.value;
    if (f === undefined || a === undefined || l.frontage < 2 * f || l.area < 2 * a) return false;
    return !((l.corner || l.knuckle || l.pocket) && l.area <= 2.5 * median(l.typology));
  }).map((l) => l.id);
}

/** Why a piece of land is not a legal lot, as Step 0 of the cutter redesign classes it (docs/proposals/decision.md). */
export type FailureCause =
  /** Open land with lot frontage and area, deep enough for a lot, along one street: the cutter failed to divide it. */
  | 'run'
  /** Open land with lot frontage and area but shallower than the least lot depth: the street layout's to fix. */
  | 'depth'
  /** Open land whose frontage turns a corner or a curve of CENSUS_CORNER_DEG or more (a corner or turning circle). */
  | 'corner'
  /** Open land with lot frontage and area that fits none of the above (deeper than the maximum lot depth, say). */
  | 'other'
  /** A piece with no frontage and no public use (an orphan). */
  | 'landlocked'
  /** A lot with room for two legal lots of its typology. */
  | 'split';

export interface FailureEntry {
  cause: FailureCause;
  /** A point inside the piece, rounded to 0.1 m, to find it again. */
  at: [number, number];
  area: number;
  frontage: number;
  /** Median depth along rays square to the street from the piece's frontage (m); 0 without frontage. */
  depth: number;
  /** The least depth that holds a lot on this site: front setback, the gate's building depth and rear setback (m). */
  minDepth: number;
  /** The lot's id, for a splittable lot. */
  lot?: string;
}

/** A bend in a piece's frontage of this many degrees or more is a corner (SPEC 7.3 chains: a single bend of 60 degrees). A census setting. */
const CENSUS_CORNER_DEG = 60;
/** Spacing of the depth rays along a frontage (m), and the shortest frontage edge read for its heading. Census settings. */
const CENSUS_RAY_STEP = 1;
const CENSUS_MIN_EDGE = 1;

/** The least lot depth on a layout: per typology, its front and rear setbacks (from the lots' lot lines) plus the gate's building depth. */
function leastDepth(r: Layout): number {
  const best = new Map<string, number>();
  for (const l of r.fab.lots) {
    const front = Math.max(0, ...l.lines.filter((x) => x.role === 'front').map((x) => x.setback));
    const rear = Math.max(0, ...l.lines.filter((x) => x.role === 'rear').map((x) => x.setback));
    if (!l.lines.some((x) => x.role === 'rear')) continue;
    const d = front + DEFAULT_VALIDITY_PARAMS.buildDepth + rear;
    best.set(l.typology, Math.min(best.get(l.typology) ?? Infinity, d));
  }
  return Math.min(...best.values());
}

/** Frontage edges of a piece (counter-clockwise ring): edges whose outside, just past the midpoint, is right-of-way. */
function frontEdges(p: Polygon, row: readonly Polygon[]): [Pt, Pt][] {
  let ring = p.outer;
  if (ring.reduce((s, a, i) => { const b = ring[(i + 1) % ring.length]!; return s + a.x * b.y - b.x * a.y; }, 0) < 0) ring = [...ring].reverse();
  const out: [Pt, Pt][] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1e-6) continue;
    const probe = pt((a.x + b.x) / 2 + ((b.y - a.y) / l) * 0.05, (a.y + b.y) / 2 - ((b.x - a.x) / l) * 0.05);
    if (row.some((q) => pointInPolygon(probe, q))) out.push([a, b]);
  }
  return out;
}

/** Median length of rays square to the street, from points along a piece's frontage to where they leave it (m). */
function rayDepth(p: Polygon, fronts: readonly [Pt, Pt][]): number {
  const edges: [Pt, Pt][] = [p.outer, ...p.holes].flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]!] as [Pt, Pt]));
  const ds: number[] = [];
  for (const [a, b] of fronts) {
    const l = Math.hypot(b.x - a.x, b.y - a.y), u = pt((b.x - a.x) / l, (b.y - a.y) / l), n = pt(-u.y, u.x);
    for (let s = CENSUS_RAY_STEP / 2; s < l; s += CENSUS_RAY_STEP) {
      const o = pt(a.x + u.x * s, a.y + u.y * s);
      let best = Infinity;
      for (const [c, d] of edges) {
        const ex = d.x - c.x, ey = d.y - c.y, den = n.x * ey - n.y * ex;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((c.x - o.x) * ey - (c.y - o.y) * ex) / den, v = ((c.x - o.x) * n.y - (c.y - o.y) * n.x) / den;
        if (t > 1e-6 && v >= 0 && v <= 1) best = Math.min(best, t);
      }
      if (Number.isFinite(best)) ds.push(best);
    }
  }
  ds.sort((x, y) => x - y);
  return ds.length ? ds[ds.length >> 1]! : 0;
}

/** The largest change in heading between frontage edges of at least CENSUS_MIN_EDGE (degrees). */
function frontageTurn(fronts: readonly [Pt, Pt][]): number {
  const h = fronts.filter(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y) >= CENSUS_MIN_EDGE).map(([a, b]) => Math.atan2(b.y - a.y, b.x - a.x));
  let worst = 0;
  for (const x of h) for (const y of h) worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y))));
  return (worst * 180) / Math.PI;
}

/** The cause for a piece of open land with lot frontage and area, and its median depth square to the street (m). */
export function classifyOpenPiece(p: Polygon, row: readonly Polygon[], minDepth: number, maxDepth: number): { cause: FailureCause; depth: number } {
  const fronts = frontEdges(p, row);
  const depth = rayDepth(p, fronts);
  const cause: FailureCause = depth < minDepth ? 'depth' : frontageTurn(fronts) >= CENSUS_CORNER_DEG ? 'corner' : depth > maxDepth ? 'other' : 'run';
  return { cause, depth };
}

/**
 * Every place a layout falls short of "every piece a legal lot or a public block" (docs/proposals/decision.md, Step 0):
 * lot-sized open land classed by cause, landlocked pieces, and lots with room for two. Pieces in ring order of the
 * remnants list, then lots in number order, so the list is stable for a given layout.
 */
export function failureCensus(r: Layout): FailureEntry[] {
  const minDepth = leastDepth(r);
  const maxDepth = r.doc.maxLotDepth ?? Infinity;
  const round = (p: Pt): [number, number] => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
  const inside = (p: Polygon): Pt => labelPoint(p);
  const out: FailureEntry[] = [];
  const open = lotSizedOpenLand(r);
  for (const p of open) {
    const { cause, depth } = classifyOpenPiece(p, r.roads.row, minDepth, maxDepth);
    out.push({ cause, at: round(inside(p)), area: Math.round(polygonArea(p)), frontage: Math.round(frontageOn(p, r.roads.row) * 10) / 10, depth: Math.round(depth * 10) / 10, minDepth: Math.round(minDepth * 10) / 10 });
  }
  // Street land left uncut is counted once, by its cause above, though the orphan count includes it too.
  for (const p of orphans(r).filter((x) => !open.includes(x))) out.push({ cause: 'landlocked', at: round(inside(p)), area: Math.round(polygonArea(p)), frontage: Math.round(frontageOn(p, r.roads.row) * 10) / 10, depth: 0, minDepth: Math.round(minDepth * 10) / 10 });
  const big = new Set(splittableLots(r));
  for (const l of r.fab.lots) if (big.has(l.id)) out.push({ cause: 'split', at: round(inside(l.polygon)), area: Math.round(l.area), frontage: Math.round(l.frontage * 10) / 10, depth: Math.round(l.depth * 10) / 10, minDepth: Math.round(minDepth * 10) / 10, lot: l.id });
  return out;
}

/**
 * A gate fault that marks a lot held for the person's action (status 'action': a lone semi-detached lot or a short
 * townhouse row none of the group fixes could repair, SPEC 7.3). It is shown red and listed, never passed off; the
 * tests count such lots against a bound instead of failing on them.
 */
export const heldFault = (lots: readonly { id: string; status: string }[], f: { kind: string; ref: string; detail: string }) =>
  f.kind === 'lot-rule' && f.detail === 'lot.group.units' && lots.some((l) => l.id === f.ref && l.status === 'action');

/**
 * A gate fault on a lot that took in leftover street land (maintainer decision 2026-12-22): a design target, not a by-law
 * rule, listed for the person's review. The tests count such lots against a bound instead of failing on them.
 */
export const reviewFault = (f: { review?: boolean }) => !!f.review;

/** A lot that passes, or one held for the person's action with the group violation alone (SPEC 7.3). */
export const passOrHeld = (l: { status: string; violations: readonly { ruleId: string }[] }) =>
  l.status === 'pass' || (l.status === 'action' && l.violations.every((v) => v.ruleId === 'lot.group.units'));
