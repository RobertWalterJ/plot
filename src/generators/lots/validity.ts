/**
 * The validity gate (SPEC 7.3, "Legal and logical before yield"). A layout passes when:
 *
 * - no piece is an orphan: every piece that is not a lot or the right-of-way is a public block (park, walkway,
 *   landscape, conservation) or a block that fronts a public street for at least the access width, or touches a
 *   future-connection access point;
 * - every lot meets the frontage, area and shape rules (its violations carry none of those rule ids);
 * - no lot line is jagged: the side and rear lot lines, simplified to `jagTolerance`, turn by `jagTurnDeg` or more
 *   at no more than `maxTurns` points. A rectangle turns at two; three allows one bend in the rear lot line where it
 *   meets the lot behind at the end of a run, or a pie lot's two-edged rear (a clean pentagon);
 * - no lot has a notch: away from the street its outline never turns back on itself (a reflex corner) by
 *   `reflexTurnDeg` or more. Along a curved street the front lot line is not read, so a lot on the inside of a curve
 *   passes. Lots in a run share one continuous rear line: a step or a kink in a shared line is a reflex corner of
 *   one of the two lots, so this check holds it too;
 * - nothing is left out of the lots but public land: every piece that is not a lot or the right-of-way is a park,
 *   walkway, landscape or conservation block. A block held for future development or back land is a fault (land the
 *   person reserves is labelled with its use, so passes);
 * - no block or open space piece is a hairline strip.
 *
 * The thresholds are design defaults (rulesets/OPEN_QUESTIONS.md), not standards. Pure functions.
 */
import { bounds, EPS, closestOnSegment, intersection, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../geometry/index.ts';
import { nearby } from '../../geometry/nearby.ts';
import { designCitation, designDefault } from './designDefaults.ts';

export interface ValidityParams {
  /** Street frontage a block needs to be held for future development (m): OpenSpaceParams.accessWidth. */
  accessWidth: number;
  /** Simplification tolerance for reading a lot line's turns (m). */
  jagTolerance: number;
  /** A turn of at least this (degrees) counts. */
  jagTurnDeg: number;
  /** Most counted turns along a lot's side and rear lot lines together. */
  maxTurns: number;
  /** Mean width under which a block is a hairline strip (m). */
  thinWidth: number;
  /** A reflex corner (a notch) of at least this (degrees) away from the street fails the lot. */
  reflexTurnDeg: number;
  /** A corner turning less than this (degrees) is a straight line: dropped when counting a lot's vertices. */
  straightDeg: number;
  /** Most corners a lot may have, a run of corners along the street (an arc frontage) counting as one edge. */
  maxVertices: number;
  /**
   * Every part of a lot is at least this share of its zone's minimum lot frontage wide: the lot, eroded by half that
   * width, survives as one piece, and opening it again (erode then dilate) loses at most `narrowLoss` of its area.
   */
  narrowWidthShare: number;
  /** Most of a lot's area that may lie in parts narrower than the width floor (corners always lose a little). */
  narrowLoss: number;
  /**
   * Least length along which a lot meets the street (m), whatever its legal frontage at the setback: no lot reaches the
   * street on a near-zero edge or a corner point. A pie lot on a turning circle meets the arc for about 5 m.
   */
  minStreetContact: number;
  /** Least buildable rectangle (m): `buildWidth` along the frontage by `buildDepth` deep fits inside the envelope. */
  buildWidth: number;
  buildDepth: number;
  /** For a narrower typology, the rectangle's width is at most this share of the zone's minimum lot frontage. */
  buildWidthShare: number;
  /** No interior angle sharper than this (degrees), but the rear apex of a pie lot. */
  minAngleDeg: number;
  /** Least lot area over its convex hull's area. */
  minHullRatio: number;
  /** Shortest edge (m) after near-straight corners are dropped: no micro-edges. */
  minEdge: number;
  /** A side lot line two lots share is within this angle (degrees) of square to the street at its front corner. */
  sideSkewDeg: number;
  /** Largest area ratio between two lots sharing a side lot line (corner, knuckle and pocket lots exempt). */
  neighbourArea: number;
  /** Most lots behind one lot. */
  rearNeighbours: number;
  /** Largest share of lots that are through lots (percent). */
  throughShare: number;
  /** A point at least this far inside every lot carries its label (m). */
  labelInset: number;
  /** What that distance may be missed by: rounding, not a smaller lot (m). */
  labelRounding: number;
  /** Least angle (degrees) between a corner lot's two longest street frontages. */
  cornerFrontAngleDeg: number;
}

/** Corners of lots are kept to a millionth of a metre, so a lot exactly twice the label's distance wide, as a 6 m townhouse lot is, could miss it by that and be widened by a metre where the one beside it was not (SPEC 26.20). Rounding, not a smaller lot. */
export const LABEL_ROUNDING = 1e-5;

export const DEFAULT_VALIDITY_PARAMS: ValidityParams = {
  accessWidth: designDefault('design.gate.accessWidth'), jagTolerance: designDefault('design.gate.jagTolerance'),
  jagTurnDeg: designDefault('design.gate.jagTurn'), maxTurns: designDefault('design.gate.maxTurns'),
  thinWidth: designDefault('design.gate.thinWidth'), reflexTurnDeg: designDefault('design.gate.reflexTurn'),
  straightDeg: designDefault('design.gate.straightTurn'), maxVertices: designDefault('design.gate.maxVertices'),
  narrowWidthShare: designDefault('design.gate.narrowWidthShare'), narrowLoss: designDefault('design.gate.narrowLoss'),
  minStreetContact: designDefault('design.gate.minStreetContact'), buildWidth: designDefault('design.gate.buildWidth'),
  buildDepth: designDefault('design.gate.buildDepth'), buildWidthShare: designDefault('design.gate.buildWidthShare'),
  minAngleDeg: designDefault('design.gate.minAngle'), minHullRatio: designDefault('design.gate.minHullRatio'),
  minEdge: designDefault('design.gate.minEdge'),
  sideSkewDeg: designDefault('design.lot.sideSkew'), neighbourArea: designDefault('design.lot.neighbourArea'),
  rearNeighbours: designDefault('design.lot.rearNeighbours'), throughShare: designDefault('design.lot.throughShare'),
  labelInset: designDefault('design.lot.labelInset'), labelRounding: 0, cornerFrontAngleDeg: designDefault('design.lot.cornerFrontAngle'),
};

/** Where the gate's thresholds come from: rulesets/plot-design-defaults/lot-layout.json (OPEN_QUESTIONS Y15, Y18). */
export const VALIDITY_CITATION = designCitation('design.gate.narrowWidthShare');

export interface ValidityFault {
  kind: 'orphan' | 'unresolved' | 'lot-rule' | 'jagged' | 'notched' | 'back-land' | 'thin-block' | 'narrow' | 'pinched-frontage' | 'vertices' | 'no-envelope' | 'sharp-angle' | 'hull' | 'topology'
    | 'no-label' | 'skewed-side' | 'uneven' | 'rear-neighbours' | 'through-lots' | 'wedge';
  /** The day the person accepted the shortfall as it is. */
  accepted?: string;
  /** Lot id, or `piece-<n>` for a leftover piece. */
  ref: string;
  detail: string;
  /**
   * The fault falls on a lot that took in leftover street land (`review` set, maintainer decision 2026-12-22): it breaks
   * a design target, never a by-law rule, and is listed for the person to review rather than counted as a failure.
   */
  review?: boolean;
}

/**
 * Fault kinds that are design targets of the generator, not by-law rules: on a lot marked for review they are listed, not
 * failed. A lot with no room for a building or a broken outline is never excused, nor is the site's share of through lots.
 */
export const DESIGN_FAULTS: readonly ValidityFault['kind'][] = ['jagged', 'notched', 'narrow', 'pinched-frontage', 'vertices', 'sharp-angle', 'hull', 'skewed-side', 'uneven', 'rear-neighbours', 'wedge'];
/** Lot rules that are the generator's own shape settings (a lot with no street frontage aside). */
const OWN_SHAPE = /^lot\.shape\.(?!streetFrontage)/;

/** Rule ids the gate holds every lot to: frontage, area, the lot shape rules and the building type group (a lone semi-detached lot, a short townhouse row). */
const GATE_RULES = /^(lot\.frontage\.min|lot\.area\.min|lot\.shape\.|lot\.group\.)/;
/** In relief mode a lot short of the frontage or area minimum is a deliberate request for relief, listed in the relief schedule: the gate holds it to the shape and group rules only. */
const SHAPE_RULES = /^(lot\.shape\.|lot\.group\.)/;

/** Room for rounding (m) where a limit gives way to exactly what the by-law leaves. A tolerance, not a standard. */
const ROUNDING = 0.01;

export const LONG_REVIEW = 'Runs well past the maximum depth: the land at its back has no use of its own. Check whether a street, a lane or another use could reach it.';
/** A lot whose shape the person is asked to look at. It may miss Plot's own shape limits; a lot that is only deep may not. */
export const tookLand = (l: { review?: string }): boolean => !!l.review && l.review !== LONG_REVIEW;
interface GateLot { id: string; polygon: Polygon; violations: readonly { ruleId: string }[]; requirements?: { frontage?: { value: number }; side?: { value: number } }; kind?: string; envelope?: Polygon | null; corner?: boolean; knuckle?: boolean; pocket?: boolean; wideEnd?: true; review?: string; typology?: string; frontage?: number }
interface GatePiece { polygon: Polygon; kind?: 'block' | 'remnant'; use?: string; reason?: string }

/** Length of a polygon's boundary along the right-of-way (m), read as the area of a thin skin over it. */
export function frontageLength(p: Polygon, row: readonly Polygon[]): number {
  const skin = 0.05;
  const grown = offset([p], skin);
  if (!grown.length) return 0;
  return totalArea(intersection(grown, [...nearby(row, bounds(grown.flatMap((g) => g.outer)))])) / skin;
}

/** Mean width of a polygon: twice its area over its perimeter (m). */
export function meanWidth(p: Polygon): number {
  const r = p.outer;
  const per = r.reduce((s, a, i) => s + Math.hypot(r[(i + 1) % r.length]!.x - a.x, r[(i + 1) % r.length]!.y - a.y), 0);
  return per > 0 ? (2 * polygonArea(p)) / per : 0;
}

/** Douglas-Peucker simplification of an open polyline. */
function simplifyLine(points: readonly Pt[], tol: number): Pt[] {
  if (points.length < 3) return [...points];
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let far = -1, fd = tol;
    for (let k = i + 1; k < j; k++) { const d = closestOnSegment(points[k]!, points[i]!, points[j]!).dist; if (d > fd + EPS) { fd = d; far = k; } }
    if (far >= 0) { keep[far] = true; stack.push([i, far], [far, j]); }
  }
  return points.filter((_, k) => keep[k]);
}

/** Grid cell size for the right-of-way edge index (m): a search setting. */
const CELL = 10;
type EdgeIndex = Map<string, [Pt, Pt][]>;
const indexes = new WeakMap<readonly Polygon[], EdgeIndex>();

/** The right-of-way boundary edges bucketed on a grid, built once per right-of-way array. */
function edgeIndex(row: readonly Polygon[]): EdgeIndex {
  let idx = indexes.get(row);
  if (idx) return idx;
  idx = new Map();
  for (const r of row.flatMap((x) => [x.outer, ...x.holes])) for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    const x0 = Math.floor((Math.min(p.x, q.x) - 0.1) / CELL), x1 = Math.floor((Math.max(p.x, q.x) + 0.1) / CELL);
    const y0 = Math.floor((Math.min(p.y, q.y) - 0.1) / CELL), y1 = Math.floor((Math.max(p.y, q.y) + 0.1) / CELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = `${x},${y}`;
      const list = idx.get(k);
      if (list) list.push([p, q]); else idx.set(k, [[p, q]]);
    }
  }
  indexes.set(row, idx);
  rowsOf.set(idx, row);
  return idx;
}
const rowsOf = new WeakMap<EdgeIndex, readonly Polygon[]>();

/** The outer edges of the right-of-way with their bounding boxes, built once per right-of-way: x1, y1, x2, y2, then min x, min y, max x, max y. */
const rowEdgeBoxes = new WeakMap<readonly Polygon[], Float64Array>();
/** Numbers in a group of 16 edges, and each group's box: a search setting. */
const GROUP = 16 * 8, rowGroupBoxes = new WeakMap<Float64Array, Float64Array>();

/**
 * Distance from a point to the nearest outer edge of the right-of-way. Edges whose bounding box is already farther
 * than the nearest found are skipped, so the answer is the same as measuring every edge.
 */
export function distToRow(q: Pt, row: readonly Polygon[]): number {
  let e = rowEdgeBoxes.get(row);
  if (!e) {
    const list: number[] = [];
    for (const x of row) for (let k = 0; k < x.outer.length; k++) {
      const a = x.outer[k]!, b = x.outer[(k + 1) % x.outer.length]!;
      list.push(a.x, a.y, b.x, b.y, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y));
    }
    e = Float64Array.from(list);
    rowEdgeBoxes.set(row, e);
  }
  let best = Infinity;
  // Edges in groups with a box each: a group whose box is farther than the nearest found is skipped whole.
  let g = rowGroupBoxes.get(e);
  if (!g) {
    g = new Float64Array(Math.ceil(e.length / GROUP) * 4);
    for (let k = 0; k * GROUP < e.length; k++) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = k * GROUP; i < Math.min(e.length, (k + 1) * GROUP); i += 8) { x0 = Math.min(x0, e[i + 4]!); y0 = Math.min(y0, e[i + 5]!); x1 = Math.max(x1, e[i + 6]!); y1 = Math.max(y1, e[i + 7]!); }
      g.set([x0, y0, x1, y1], k * 4);
    }
    rowGroupBoxes.set(e, g);
  }
  for (let i = 0; i < e.length; i += 8) {
    if (i % GROUP === 0) {
      const k = (i / GROUP) * 4, gx = Math.max(g[k]! - q.x, 0, q.x - g[k + 2]!), gy = Math.max(g[k + 1]! - q.y, 0, q.y - g[k + 3]!);
      if (gx * gx + gy * gy > best * best) { i += GROUP - 8; continue; }
    }
    const dx = Math.max(e[i + 4]! - q.x, 0, q.x - e[i + 6]!), dy = Math.max(e[i + 5]! - q.y, 0, q.y - e[i + 7]!);
    if (dx * dx + dy * dy > best * best) continue;
    const d = closestOnSegment(q, pt(e[i]!, e[i + 1]!), pt(e[i + 2]!, e[i + 3]!)).dist;
    if (d < best) best = d;
  }
  if (rowReads) rowReads.push(q.x, q.y, best);
  return best;
}

/** While set, every distance to the right-of-way measured is recorded (x, y, distance), for the lot generator's store of finished blocks (pieceCache.ts). */
let rowReads: number[] | null = null;
/**
 * Runs fn and returns, with its value, each point the gate measured a distance to the right-of-way from and that
 * distance: no edge farther than that from the point took part. The only reading of the right-of-way beyond the
 * edges a polygon touches.
 */
export function withRowReads<T>(fn: () => T): { value: T; reads: number[] } {
  const outer = rowReads;
  const mine: number[] = [];
  rowReads = mine;
  try {
    const value = fn();
    return { value, reads: mine };
  } finally {
    rowReads = outer;
    if (outer) outer.push(...mine);
  }
}
/** How far beside an edge the right-of-way has to reach for the edge to front it (m): a hairline of right-of-way along a site boundary is not a street. A drawing tolerance. */
const ROW_BESIDE = 0.3;

/** onRow answers by edge, per right-of-way index: the same edge is asked about many times while lots are cut and checked. */
const onRowSeen = new WeakMap<EdgeIndex, Map<string, boolean>>();

/** Is an edge on the right-of-way boundary? Its midpoint, its quarter points and its ends each lie within the skin of the boundary (a curb return drawn with other vertices than the block's still counts). */
function onRow(a: Pt, b: Pt, idx: EdgeIndex): boolean {
  let seen = onRowSeen.get(idx);
  if (!seen) { seen = new Map(); onRowSeen.set(idx, seen); }
  const key = `${a.x},${a.y},${b.x},${b.y}`;
  const had = seen.get(key);
  if (had !== undefined) return had;
  const got = onRowNow(a, b, idx);
  seen.set(key, got);
  return got;
}

function onRowNow(a: Pt, b: Pt, idx: EdgeIndex): boolean {
  const near = (q: Pt) => (idx.get(`${Math.floor(q.x / CELL)},${Math.floor(q.y / CELL)}`) ?? []).some(([p, r]) => closestOnSegment(q, p, r).dist < 0.05);
  const at = (t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  if (![0.5, 0, 1, 0.25, 0.75].every((t) => near(at(t)))) return false;
  // And the right-of-way lies beside it, on one side or the other, not as a hairline along it.
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, m = at(0.5), nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
  const rows = rowsOf.get(idx) ?? [];
  return [1, -1].some((sgn) => { const q = pt(m.x + sgn * nx * ROW_BESIDE, m.y + sgn * ny * ROW_BESIDE); return nearby(rows, { minX: q.x, minY: q.y, maxX: q.x, maxY: q.y }).some((r) => pointInPolygon(q, r)); });
}

/** A spike back on itself with less area than this (m²) is a drafting hair, read as the line it sits on. */
const HAIR_AREA = 0.01;
/** A turn sharper than this (radians) is a spike back on itself. */
const HAIR_TURN = (150 * Math.PI) / 180;

/**
 * The ring as it reads: doubled points dropped, and hair spikes (a vertex where the outline runs out less than `tol`
 * and straight back, enclosing under HAIR_AREA) read as the line they sit on. The lot outline itself is not changed,
 * and the partition check still holds the hair's area.
 */
function hairless(ring: readonly Pt[], tol: number): Pt[] {
  let r = [...ring];
  for (let changed = true; changed && r.length > 3;) {
    changed = false;
    for (let i = 0; i < r.length && r.length > 3; i++) {
      const a = r[(i - 1 + r.length) % r.length]!, b = r[i]!, c = r[(i + 1) % r.length]!;
      const lab = Math.hypot(b.x - a.x, b.y - a.y), lbc = Math.hypot(c.x - b.x, c.y - b.y);
      if (lab < 1e-6) { r.splice(i, 1); changed = true; break; }
      const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      const t = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
      if (t > HAIR_TURN && (Math.min(lab, lbc) < tol || area < HAIR_AREA / 10) && area < HAIR_AREA) { r.splice(i, 1); changed = true; break; }
    }
  }
  return r;
}

/**
 * The corners along a lot's boundary away from the street (its side and rear lot lines), after simplifying each run
 * to `jagTolerance`: turns of at least `jagTurnDeg`, and reflex corners (turning against the outline) of at least
 * `reflexTurnDeg`. The points where a run leaves the street are not counted.
 */
export function lotLineShape(ring: readonly Pt[], row: readonly Polygon[], p: ValidityParams = DEFAULT_VALIDITY_PARAMS): { turns: number; reflex: number; notches: { at: Pt; prev: Pt; next: Pt }[] } {
  const idx = edgeIndex(row);
  ring = hairless(ring, p.jagTolerance);
  const n = ring.length;
  if (n < 3) return { turns: 0, reflex: 0, notches: [] };
  const front = ring.map((a, i) => onRow(a, ring[(i + 1) % n]!, idx));
  const runs: Pt[][] = [];
  if (!front.some(Boolean)) runs.push([...ring, ring[0]!, ring[1]!]);
  else {
    const start = front.findIndex((f, i) => f && !front[(i + 1) % n]);
    let run: Pt[] = [];
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (front[i]) { if (run.length) { run.push(ring[i]!); runs.push(run); run = []; } continue; }
      run.push(ring[i]!);
    }
    if (run.length) { run.push(ring[(start + 1) % n]!); runs.push(run); }
  }
  // Orientation of the outline: a reflex corner turns the other way.
  let twice = 0;
  for (let i = 0; i < n; i++) { const a = ring[i]!, b = ring[(i + 1) % n]!; twice += a.x * b.y - b.x * a.y; }
  const sense = twice >= 0 ? 1 : -1;
  const lim = (p.jagTurnDeg * Math.PI) / 180, rlim = (p.reflexTurnDeg * Math.PI) / 180;
  let turns = 0, reflex = 0;
  const notches: { at: Pt; prev: Pt; next: Pt }[] = [];
  for (const r of runs) {
    const s = simplifyLine(r, p.jagTolerance);
    for (let i = 1; i + 1 < s.length; i++) {
      const a = s[i - 1]!, b = s[i]!, c = s[i + 1]!;
      const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      const t = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(t) >= lim) turns++;
      if (t * sense <= -rlim) { reflex++; notches.push({ at: b, prev: a, next: c }); }
    }
  }
  return { turns, reflex, notches };
}

/** Turns of at least `jagTurnDeg` along a lot's side and rear lot lines (see lotLineShape). */
export function lotLineTurns(ring: readonly Pt[], row: readonly Polygon[], p: ValidityParams = DEFAULT_VALIDITY_PARAMS): number {
  return lotLineShape(ring, row, p).turns;
}

/**
 * Corners of a lot as drawn, the way a surveyor counts them: near-straight corners (under `straightDeg`) dropped, and a
 * run of corners along the street (an arc frontage on a curve or a turning circle) counted as one edge, so its two ends
 * are the only corners it adds.
 */
export function lotVertices(ring: readonly Pt[], row: readonly Polygon[], p: ValidityParams = DEFAULT_VALIDITY_PARAMS): number {
  const idx = edgeIndex(row);
  let r = hairless(ring, p.jagTolerance);
  const lim = (p.straightDeg * Math.PI) / 180;
  const turn = (a: Pt, b: Pt, c: Pt) => { const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
  for (let changed = true; changed && r.length > 3;) {
    changed = false;
    for (let i = 0; i < r.length && r.length > 3; i++) {
      if (turn(r[(i - 1 + r.length) % r.length]!, r[i]!, r[(i + 1) % r.length]!) < lim) { r.splice(i, 1); changed = true; break; }
    }
  }
  const n = r.length;
  const front = r.map((a, i) => onRow(a, r[(i + 1) % n]!, idx));
  // Signed turn at each corner; a gentle one (under `jagTurnDeg`) beside another gentle one turning the same way is
  // inside an arc (a rear line parallel to a curved street, say) and is not counted, nor is a corner between two street
  // edges (an arc frontage). A gentle corner on its own is a kink and counts.
  const signed = r.map((b, i) => { const a = r[(i - 1 + n) % n]!, c = r[(i + 1) % n]!; const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.atan2(Math.sin(d), Math.cos(d)); });
  const gentle = (i: number) => Math.abs(signed[(i + n) % n]!) < (p.jagTurnDeg * Math.PI) / 180;
  const arc = (i: number) => gentle(i) && ((gentle(i - 1) && signed[(i - 1 + n) % n]! * signed[i]! > 0) || (gentle(i + 1) && signed[(i + 1) % n]! * signed[i]! > 0));
  return r.filter((_, i) => !(front[i] && front[(i - 1 + n) % n]) && !arc(i)).length;
}

/**
 * Share of a lot's area in parts narrower than `w` (the area an opening, erode by w/2 then dilate, takes away), and
 * whether the eroded core is one piece. A long thin strip or a neck fails; a lot of full width loses only its corners.
 */
export function narrowParts(poly: Polygon, w: number): { loss: number; pieces: number } {
  const a = polygonArea(poly);
  if (a <= 0 || w <= 0) return { loss: 0, pieces: 1 };
  const core = offset([poly], -w / 2).filter((q) => polygonArea(q) > 1e-6);
  if (!core.length) return { loss: 1, pieces: 0 };
  return { loss: Math.max(0, 1 - totalArea(intersection(offset(core, w / 2), [poly])) / a), pieces: core.length };
}

/**
 * Which of a lot's checks to run: all of them, or only those read off its corners (`cheap`), or only those that need
 * polygon offsets or the building envelope (`costly`). The two parts together are the whole, so a lot with a fault in
 * the cheap part fails the gate whatever the costly part would say (lotFailsGate).
 */
export type GatePart = 'all' | 'cheap' | 'costly';

/** The new shape checks for one lot (width floor, street contact, corner count): fault kinds and details. */
export function lotShapeFaults(l: GateLot, row: readonly Polygon[], params: Partial<ValidityParams> = {}, part: GatePart = 'all'): { kind: 'narrow' | 'pinched-frontage' | 'vertices'; detail: string }[] {
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...params };
  const out: { kind: 'narrow' | 'pinched-frontage' | 'vertices'; detail: string }[] = [];
  const fr = l.requirements?.frontage?.value ?? 0;
  if (fr > 0 && part !== 'cheap') {
    const w = p.narrowWidthShare * fr, n = narrowParts(l.polygon, w);
    if (n.pieces !== 1 || n.loss > p.narrowLoss) out.push({ kind: 'narrow', detail: `${(100 * n.loss).toFixed(0)}% of it narrower than ${w.toFixed(1)} m${n.pieces > 1 ? `, in ${n.pieces} parts` : ''}` });
  }
  if (part === 'costly') return out;
  const f = frontageLength(l.polygon, row);
  if (f < p.minStreetContact) out.push({ kind: 'pinched-frontage', detail: `meets the street along ${f.toFixed(1)} m, under ${p.minStreetContact} m` });
  const v = lotVertices(l.polygon.outer, row, p);
  if (v > p.maxVertices) out.push({ kind: 'vertices', detail: `${v} corners, over ${p.maxVertices}` });
  return out;
}


/** Area of the convex hull of a ring (monotone chain). */
function hullArea(ring: readonly Pt[]): number {
  const p = [...ring].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], hi: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop(); hi.push(q); }
  const h = [...lo.slice(0, -1), ...hi.slice(0, -1)];
  return h.length < 3 ? 0 : polygonArea(polygon(h));
}

/** Does a `w` by `d` rectangle, `w` along unit direction `u`, fit inside a polygon? Searched on a grid of placements. */
export function rectangleFits(poly: Polygon, u: Pt, w: number, d: number): boolean {
  const v = pt(-u.y, u.x), r = poly.outer;
  const along = r.map((q) => q.x * u.x + q.y * u.y), across = r.map((q) => q.x * v.x + q.y * v.y);
  const a0 = Math.min(...along), a1 = Math.max(...along), c0 = Math.min(...across), c1 = Math.max(...across);
  if (a1 - a0 < w - 1e-9 || c1 - c0 < d - 1e-9) return false;
  const at = (a: number, c: number) => pt(u.x * a + v.x * c, u.y * a + v.y * c);
  // Points round the rectangle's outline at most RECT_STEP apart, all inside, and no polygon vertex strictly inside.
  const ring = (a: number, c: number) => {
    const out: Pt[] = [];
    const nw = Math.ceil(w / RECT_STEP), nd = Math.ceil(d / RECT_STEP);
    for (let i = 0; i <= nw; i++) out.push(at(a + (w * i) / nw, c), at(a + (w * i) / nw, c + d));
    for (let j = 1; j < nd; j++) out.push(at(a, c + (d * j) / nd), at(a + w, c + (d * j) / nd));
    return out;
  };
  const steps = RECT_SEARCH;
  for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
    const a = a0 + ((a1 - a0 - w) * i) / steps, c = c0 + ((c1 - c0 - d) * j) / steps;
    if (!ring(a, c).every((q) => pointInPolygon(q, poly))) continue;
    if (r.some((q) => { const s = (q.x * u.x + q.y * u.y) - a, t = (q.x * v.x + q.y * v.y) - c; return s > 1e-6 && s < w - 1e-6 && t > 1e-6 && t < d - 1e-6 ; })) continue;
    return true;
  }
  return false;
}
/** Search settings for rectangleFits (m and placements per axis): not planning values. */
const RECT_STEP = 1.5;
const RECT_SEARCH = 12;

/** Do two segments cross (proper intersection, not sharing an end)? */
function crosses(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/**
 * Envelope, angle, hull and topology checks for one lot (SPEC 7.3): the least buildable rectangle fits in the envelope
 * after setbacks, oriented to the frontage; no interior angle under `minAngleDeg` but the rear apex (the corner
 * farthest from the street); area over hull area at least `minHullRatio`; no edge under `minEdge`, no doubled point and
 * no self-intersection.
 */
export function lotFormFaults(l: GateLot, row: readonly Polygon[], params: Partial<ValidityParams> = {}, relief = false, part: GatePart = 'all'): { kind: 'no-envelope' | 'sharp-angle' | 'hull' | 'topology' | 'no-label'; detail: string }[] {
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...params };
  const out: { kind: 'no-envelope' | 'sharp-angle' | 'hull' | 'topology' | 'no-label'; detail: string }[] = [];
  const req = l.requirements?.frontage?.value ?? 0;
  if (part !== 'cheap' && !offset([l.polygon], p.labelRounding - p.labelInset).some((q) => polygonArea(q) > 1e-6)) out.push({ kind: 'no-label', detail: `no point ${p.labelInset} m inside it for a label` });
  const idx = edgeIndex(row);
  const raw = l.polygon.outer;
  const r = hairless(raw, p.jagTolerance);
  const n = r.length;
  // Frontage direction: the longest street edge.
  let u = pt(1, 0), best = 0;
  r.forEach((a, i) => { const b = r[(i + 1) % n]!, len = Math.hypot(b.x - a.x, b.y - a.y); if (len > best + EPS && onRow(a, b, idx)) { best = len; u = pt((b.x - a.x) / len, (b.y - a.y) / len); } });
  // A corner lot's front may be either street line: the rectangle may sit square to the longest street edge either way.
  // In relief mode the building is sized to the frontage asked for, where that is less than the by-law's.
  const fr = relief && l.frontage !== undefined && l.frontage > 0 && req > 0 ? Math.min(req, l.frontage) : req;
  // A detached lot at the by-law's least width is asked for no more than its two side yards leave.
  const yards = l.kind === 'detached' && l.requirements?.side ? 2 * l.requirements.side.value + ROUNDING : 0;
  const bw = fr > 0 ? Math.min(p.buildWidth, p.buildWidthShare * fr, yards ? Math.max(fr - yards, 0) : Infinity) : p.buildWidth;
  if (part !== 'cheap' && l.envelope !== undefined && (!l.envelope || (!rectangleFits(l.envelope, u, bw, p.buildDepth) && !rectangleFits(l.envelope, pt(-u.y, u.x), bw, p.buildDepth)))) out.push({ kind: 'no-envelope', detail: `no ${bw.toFixed(1)} m by ${p.buildDepth} m building rectangle fits inside its setbacks` });
  if (part === 'costly') return out;
  // Angles, on the outline with near-straight corners dropped.
  const lim = (p.straightDeg * Math.PI) / 180;
  const c = [...r];
  for (let changed = true; changed && c.length > 3;) {
    changed = false;
    for (let i = 0; i < c.length && c.length > 3; i++) {
      const a = c[(i - 1 + c.length) % c.length]!, b = c[i]!, d = c[(i + 1) % c.length]!;
      const t = Math.atan2(d.y - b.y, d.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) < lim) { c.splice(i, 1); changed = true; break; }
    }
  }
  const m = c.length;
  // The apex: the corner farthest from the right-of-way, each corner measured once.
  const far = c.map((q) => distToRow(q, row));
  const apex = far.reduce((bi, d, i) => (d > far[bi]! + EPS ? i : bi), 0);
  let sharpest = Math.PI;
  c.forEach((b, i) => {
    if (i === apex) return;
    const a = c[(i - 1 + m) % m]!, d = c[(i + 1) % m]!;
    const v1 = pt(a.x - b.x, a.y - b.y), v2 = pt(d.x - b.x, d.y - b.y);
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1))));
    sharpest = Math.min(sharpest, ang);
  });
  if (sharpest < (p.minAngleDeg * Math.PI) / 180) out.push({ kind: 'sharp-angle', detail: `an interior angle of ${((sharpest * 180) / Math.PI).toFixed(0)} degrees, under ${p.minAngleDeg}` });
  const hr = polygonArea(l.polygon) / (hullArea(raw) || 1);
  if (hr < p.minHullRatio) out.push({ kind: 'hull', detail: `${hr.toFixed(2)} of its convex hull, under ${p.minHullRatio}` });
  // Topology: micro-edges on the straightened outline away from an arc or drawn curve, doubled points, self-intersection.
  // A short edge between two gentle turns (under `jagTurnDeg`) is part of a drawn curve, not a jog.
  const turn = (i: number) => { const a = c[(i - 1 + m) % m]!, b = c[i]!, d = c[(i + 1) % m]!; const t = Math.atan2(d.y - b.y, d.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); };
  const curve = (i: number) => turn(i) < (p.jagTurnDeg * Math.PI) / 180 && turn((i + 1) % m) < (p.jagTurnDeg * Math.PI) / 180;
  const short = c.some((a, i) => { const b = c[(i + 1) % m]!; return Math.hypot(b.x - a.x, b.y - a.y) < p.minEdge && !onRow(a, b, idx) && !curve(i); });
  const doubled = raw.some((a, i) => { const b = raw[(i + 1) % raw.length]!; return Math.hypot(b.x - a.x, b.y - a.y) < 1e-6; });
  let self = false;
  for (let i = 0; i < raw.length && !self; i++) for (let j = i + 2; j < raw.length && !self; j++) {
    if (i === 0 && j === raw.length - 1) continue;
    if (crosses(raw[i]!, raw[(i + 1) % raw.length]!, raw[j]!, raw[(j + 1) % raw.length]!)) self = true;
  }
  if (short || doubled || self) out.push({ kind: 'topology', detail: [short ? `an edge under ${p.minEdge} m` : '', doubled ? 'a doubled point' : '', self ? 'a self-intersection' : ''].filter(Boolean).join(', ') });
  return out;
}

/** Does one lot fail the gate (a frontage, area or shape rule, a jagged lot line or a notch)? */
export function lotFailsGate(l: GateLot, row: readonly Polygon[], params: Partial<ValidityParams> = {}, relief = false, envelope?: () => Polygon | null): boolean {
  // `lotFaults(...).length > 0`, the checks read off the lot's corners first and the first fault enough: the same
  // checks with the same inputs, so the same answer. The envelope, where it is given as `envelope`, is only made for a
  // lot that has passed every other check (it is the dearest thing the gate reads).
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...params };
  if (l.violations.some((v) => (relief ? SHAPE_RULES : GATE_RULES).test(v.ruleId))) return true;
  const { turns, reflex } = lotLineShape(l.polygon.outer, row, p);
  if (turns > p.maxTurns || reflex > 0) return true;
  if (l.corner) { const w = wedgeAngle(l.polygon.outer, row); if (w > p.sideSkewDeg + 1e-9 && w < p.cornerFrontAngleDeg - 1e-9) return true; }
  if (lotShapeFaults(l, row, p, 'cheap').length || lotFormFaults(l, row, p, relief, 'cheap').length) return true;
  if (lotShapeFaults(l, row, p, 'costly').length) return true;
  return lotFormFaults(envelope ? { ...l, envelope: envelope() } : l, row, p, relief, 'costly').length > 0;
}

/** Every fault of one lot on its own (rules, lot lines, width, street contact, corners, envelope, angles, hull, label). */
export function lotFaults(l: GateLot, row: readonly Polygon[], params: Partial<ValidityParams> = {}, relief = false): ValidityFault[] {
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...params };
  const out: ValidityFault[] = [];
  const bad = l.violations.filter((v) => (relief ? SHAPE_RULES : GATE_RULES).test(v.ruleId)).map((v) => v.ruleId);
  if (bad.length) out.push({ kind: 'lot-rule', ref: l.id, detail: [...new Set(bad)].join(', ') });
  const { turns, reflex } = lotLineShape(l.polygon.outer, row, p);
  if (turns > p.maxTurns) out.push({ kind: 'jagged', ref: l.id, detail: `${turns} turns along its side and rear lot lines, over ${p.maxTurns}` });
  if (reflex > 0) out.push({ kind: 'notched', ref: l.id, detail: `${reflex} reflex corner(s) of ${p.reflexTurnDeg} degrees or more away from the street` });
  for (const f of lotShapeFaults(l, row, p)) out.push({ ...f, ref: l.id });
  for (const f of lotFormFaults(l, row, p, relief)) out.push({ ...f, ref: l.id });
  // A corner lot's two streets meet within the skew limit of parallel or at a clear corner, not at an angle between. A
  // through lot may lie between converging streets (maintainer decision 2026-12-22): its house fronts one street and the
  // other is its rear lot line, fenced; its width and angles are held by the shape checks above.
  const w = wedgeAngle(l.polygon.outer, row);
  if (l.corner && w > p.sideSkewDeg + 1e-9 && w < p.cornerFrontAngleDeg - 1e-9) out.push({ kind: 'wedge', ref: l.id, detail: `two of its street frontages are ${w.toFixed(0)} degrees apart: neither parallel (within ${p.sideSkewDeg}) nor meeting at a corner (${p.cornerFrontAngleDeg} or more)` });
  return out;
}

/**
 * A through lot's two street frontages (front and back) are about parallel: the angle (degrees) between the lines of its
 * two longest frontage runs, 0 for a lot with one run. A lot between two converging streets tapers to a point.
 */
export function wedgeAngle(ring: readonly Pt[], row: readonly Polygon[]): number {
  const idx = edgeIndex(row), n = ring.length;
  const on = ring.map((a, i) => onRow(a, ring[(i + 1) % n]!, idx));
  if (on.every(Boolean) || !on.some(Boolean)) return 0;
  const start = on.findIndex((f, i) => f && !on[(i - 1 + n) % n]);
  const runs: { x: number; y: number; l: number }[] = [];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!on[i]) continue;
    if (!on[(i - 1 + n) % n] || !runs.length) runs.push({ x: 0, y: 0, l: 0 });
    const a = ring[i]!, b = ring[(i + 1) % n]!, r = runs[runs.length - 1]!;
    r.x += b.x - a.x; r.y += b.y - a.y; r.l += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (runs.length < 2) return 0;
  const [u, v] = runs.sort((a, b) => b.l - a.l) as [typeof runs[0], typeof runs[0]];
  const c = Math.abs(u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1);
  return (Math.acos(Math.min(1, c)) * 180) / Math.PI;
}

/** Count a shared side lot line once: from the lot with the lower index. */
const x0 = (across: readonly number[], k: number) => across.every((x) => x > k);

const vkey = (q: Pt) => `${q.x.toFixed(4)},${q.y.toFixed(4)}`;

/**
 * Faults between lots (SPEC 7.3 checks C, E, F): a side lot line two lots share more than `sideSkewDeg` off square to
 * the street at its front corner; two lots of one typology sharing a side lot line differing in area by more than
 * `neighbourArea` (corner lots exempt); a lot with more than `rearNeighbours` lots behind it; through lots over `throughShare` percent
 * of the lots. `stats.skews`, when given, receives each shared side lot line's angle off square (degrees), once per line.
 */
export function fabricFaults(lots: readonly GateLot[], row: readonly Polygon[], params: Partial<ValidityParams> = {}, stats?: { skews: number[] }): ValidityFault[] {
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...params };
  const idx = edgeIndex(row);
  const out: ValidityFault[] = [];
  // Every edge by its two ends, to find the lot across it.
  const owners = new Map<string, number[]>();
  const ek = (a: Pt, b: Pt) => [vkey(a), vkey(b)].sort().join('|');
  lots.forEach((l, k) => { const r = l.polygon.outer; r.forEach((a, i) => { const e = ek(a, r[(i + 1) % r.length]!); const o = owners.get(e); if (o) o.push(k); else owners.set(e, [k]); }); });
  let through = 0;
  const throughIds: string[] = [];
  lots.forEach((l, k) => {
    const r = l.polygon.outer, n = r.length;
    const on = r.map((a, i) => onRow(a, r[(i + 1) % n]!, idx));
    // Separate runs of street frontage: two on a lot that is not a corner lot make a through lot.
    let runs = 0;
    for (let i = 0; i < n; i++) if (on[i] && !on[(i - 1 + n) % n]) runs++;
    if (runs >= 2 && !l.corner) { through++; throughIds.push(l.id); }
    const neighbours = new Set<number>(), sideNeighbours = new Set<number>();
    for (let i = 0; i < n; i++) {
      const a = r[i]!, b = r[(i + 1) % n]!;
      if (on[i]) continue;
      const across = (owners.get(ek(a, b)) ?? []).filter((x) => x !== k);
      if (!across.length) continue;
      // A side lot line: one end on the street.
      const prevFront = on[(i - 1 + n) % n], nextFront = on[(i + 1) % n];
      if (prevFront || nextFront) {
        across.forEach((x) => sideNeighbours.add(x));
        // Square to the street at its front corner: against the street edge it leaves. A side lot line with a street at
        // both ends (a through lot) need be square to one of them only.
        const offAt = (atPrev: boolean) => {
          const f0 = atPrev ? r[(i - 1 + n) % n]! : r[(i + 2) % n]!, f1 = atPrev ? a : b;
          const s0 = atPrev ? a : b, s1 = atPrev ? b : a;
          const fx = f1.x - f0.x, fy = f1.y - f0.y, sx = s1.x - s0.x, sy = s1.y - s0.y;
          const cos = Math.abs(fx * sx + fy * sy) / ((Math.hypot(fx, fy) * Math.hypot(sx, sy)) || 1);
          return (Math.asin(Math.min(1, cos)) * 180) / Math.PI;
        };
        const off = Math.min(prevFront ? offAt(true) : Infinity, nextFront ? offAt(false) : Infinity);
        if (x0(across, k)) stats?.skews.push(off);
        if (off > p.sideSkewDeg + 1e-6) out.push({ kind: 'skewed-side', ref: l.id, ...(across.some((x) => tookLand(lots[x]!)) ? { review: true } : {}), detail: `a side lot line ${off.toFixed(0)} degrees off square to the street, over ${p.sideSkewDeg}` });
      } else across.forEach((x) => neighbours.add(x));
    }
    for (const x of sideNeighbours) {
      const o = lots[x]!;
      if (l.corner || o.corner || l.knuckle || o.knuckle || l.pocket || o.pocket || l.wideEnd || o.wideEnd || x < k || (l.typology !== undefined && o.typology !== undefined && l.typology !== o.typology)) continue;
      const ra = polygonArea(l.polygon), rb = polygonArea(o.polygon), ratio = Math.max(ra, rb) / (Math.min(ra, rb) || 1);
      if (ratio > p.neighbourArea + 1e-9) out.push({ kind: 'uneven', ref: l.id, detail: `${ratio.toFixed(2)} times the area of ${o.id} beside it, over ${p.neighbourArea}` });
    }
    const behind = [...neighbours].filter((x) => !sideNeighbours.has(x)).length;
    if (behind > p.rearNeighbours) out.push({ kind: 'rear-neighbours', ref: l.id, detail: `${behind} lots behind it, over ${p.rearNeighbours}` });
  });
  if (lots.length && (100 * through) / lots.length > p.throughShare + 1e-9) out.push({ kind: 'through-lots', ref: throughIds.join(' '), detail: `${through} through lots, ${((100 * through) / lots.length).toFixed(1)}% of the lots, over ${p.throughShare}%` });
  return out;
}

/** Reason on land large enough for two lots that no street reaches: a failure of the street layout, shown red. */
export const UNREACHED = 'Unresolved: land behind the lots that no street reaches, large enough for two lots. Change the street layout there.';
/** A leftover piece too large for Plot to make a park of by itself (SPEC 6.21). */
export const LARGE_LEFTOVER = 'Developable land with no lots, too large for Plot to make a park of by itself. Change the streets, or reserve it as a park, a development block or a future phase.';
/** Developable land left with no lots because no street is near it. It is not land kept open, whatever it lies beside. */
export const UNREACHED_LAND = 'Developable land with no lots: no street reaches it. Add a street, or keep it open on the Site step.';
/** Reasons that say plainly that developable land has no lots: failures of the layout shown as such, not pieces lost from it. */
export const HONEST: readonly string[] = [UNREACHED, LARGE_LEFTOVER, UNREACHED_LAND];

/** Every fault in a layout; an empty list means it passes the gate. */
export function validityFaults(input: { lots: readonly GateLot[]; remnants: readonly GatePiece[]; row: readonly Polygon[]; futureConnections?: readonly Pt[]; params?: Partial<ValidityParams>; relief?: boolean }): ValidityFault[] {
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...input.params };
  const out: ValidityFault[] = [];
  const box = (f: Pt) => polygon([pt(f.x - 1, f.y - 1), pt(f.x + 1, f.y - 1), pt(f.x + 1, f.y + 1), pt(f.x - 1, f.y + 1)]);
  const future = (input.futureConnections ?? []).map(box);
  input.remnants.forEach((r, k) => {
    const ref = `piece-${k + 1}`;
    if (meanWidth(r.polygon) < p.thinWidth) out.push({ kind: 'thin-block', ref, detail: `a hairline strip ${polygonArea(r.polygon).toFixed(2)} m² in area` });
    if (r.use) return;
    if (r.kind !== 'block') {
      // Street land left uncut where a lot would fit is its own fault: the cutter failed there, the land is not orphaned.
      if (frontageLength(r.polygon, input.row) >= p.accessWidth) out.push({ kind: 'unresolved', ref, detail: `${polygonArea(r.polygon).toFixed(0)} m² on a street with no lot cut from it` });
      else if (r.reason === UNREACHED) out.push({ kind: 'unresolved', ref, detail: `${polygonArea(r.polygon).toFixed(0)} m² behind the lots that no street reaches` });
      else if (r.reason && HONEST.includes(r.reason)) out.push({ kind: 'unresolved', ref, detail: `${polygonArea(r.polygon).toFixed(0)} m² of developable land with no lots` });
      else out.push({ kind: 'orphan', ref, detail: 'a remnant with no frontage or public purpose' });
      return;
    }
    const f = frontageLength(r.polygon, input.row);
    if (f < p.accessWidth && !future.some((b) => totalArea(intersection([r.polygon], [b])) > 0)) out.push({ kind: 'orphan', ref, detail: `a block with ${f.toFixed(1)} m of street frontage, under ${p.accessWidth} m` });
    else out.push({ kind: 'back-land', ref, detail: `${polygonArea(r.polygon).toFixed(1)} m² left out of the lots with no public use` });
  });
  for (const l of input.lots) out.push(...lotFaults(l, input.row, p, input.relief));
  out.push(...fabricFaults(input.lots, input.row, p));
  const review = new Set(input.lots.filter(tookLand).map((l) => l.id));
  // A review lot's own shape rules are listed apart from any other rule it breaks, so neither hides the other.
  for (const f of out.filter((x) => x.kind === 'lot-rule' && review.has(x.ref))) {
    const rules = f.detail.split(', '), own = rules.filter((d) => OWN_SHAPE.test(d)), other = rules.filter((d) => !OWN_SHAPE.test(d));
    if (own.length && other.length) { f.detail = other.join(', '); out.push({ ...f, detail: own.join(', ') }); }
  }
  for (const f of out) if (review.has(f.ref) && (DESIGN_FAULTS.includes(f.kind) || (f.kind === 'lot-rule' && f.detail.split(', ').every((d) => OWN_SHAPE.test(d))))) f.review = true;
  return out;
}
