/**
 * The lot cutter (SPEC 7.3, Phase 8): a block's frontage strips, and each strip cut into lots by straight side lot
 * lines square (or radial) to the street, all running to one shared rear line.
 *
 *  1. The block is divided among its frontage chains (see cells.ts): each point goes to the nearest chain, so two
 *     streets facing each other share one rear line down the middle of the block.
 *  2. A chain too short to front a lot of its own once the corner lots beside it have their depth (a short flanking
 *     street, the stub between a curb return and a court bulb), or whose cell is too shallow for a legal lot, serves no
 *     lots: the cells beside it run on to its street line, so it becomes the flanking side of the corner lots, or the
 *     lots across the block become through lots where the block is one lot deep.
 *  3. Where two chains that both front lots meet at a corner, the corner square (out to where the line between their
 *     cells meets the rear line) goes to the longer chain, so its corner lot runs the full depth with a straight rear
 *     line and the shorter chain's lots start square behind it.
 *  4. Each strip is cut at stations along its street: a side lot line runs from each station along the inward normal
 *     (radial on an arc) to the strip's back. Lot outlines are built from the strip's own outline, so the lots
 *     partition the strip exactly and neighbours share their side lot lines point for point.
 *
 * Pure functions, metres. Settings named below are geometric or search settings; planning limits come from the caller.
 */
import { bounds, closestOnSegment, difference, intersection, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../../geometry/index.ts';
import { cellsOf, cleanOutline, collapseShortEdges, frontageChains, straightenWalls, type CellSettings, type Chain } from './cells.ts';

/** Coordinates are rounded to the boolean lattice (Clipper's six decimals), so pieces cut here join exactly. */
const LATTICE = 1e6;
/** A ray hit this close to a strip vertex is taken as the vertex (m): a drawing tolerance. */
const SNAP = 1e-3;
/** Samples either side of a station when side lot lines follow a smoothed normal: a lattice setting. */
const SMOOTH_SAMPLES = 8;
/** Two cells' copies of one wall corner lie within this (m): the cell lattice. */
const WALL_MATCH = 0.05;
/** The line between two streets has turned to run along one of them where it gains less depth than this share of its length: a search setting. */
const RUNS_ALONG = 0.2;
/** The share of a corner lot's side that the rounding of the street corner may take: a search setting. */
const CORNER_SHARE = 0.25;
/** Spacing of the samples that measure a strip at its setback (m): a search setting. */
const MEASURE_STEP = 0.25;
/** Side lot lines meeting the back closer than this along it (m) leave no lot between them: a drawing tolerance. */
const MIN_BACK = 1e-4;

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const snap = (p: Pt) => pt(Math.round(p.x * LATTICE) / LATTICE, Math.round(p.y * LATTICE) / LATTICE);
const key = (p: Pt) => `${p.x},${p.y}`;

/** Where a strip's ends are: a corner lot's flank on a street (`corner`), a side lot line (`side`), or the end of the frontage (`free`). */
export type EndKind = 'corner' | 'side' | 'free';

/** A frontage strip: the land one run of street serves, to be cut into lots side by side. */
export interface Strip {
  /** The chain it fronts (index into BlockStrips.chains). */
  chain: number;
  /** Outline, counter-clockwise, containing `front` as one run. */
  ring: Pt[];
  /** The street line the lots front, in ring order (the strip on its left). */
  front: Pt[];
  start: EndKind;
  end: EndKind;
  /** Length of the front within a curb return at each end (m): no driveway there. */
  startBend: number;
  endBend: number;
  /**
   * Side lot lines follow the street's normal averaged over this length of front (m) either side of the station, so
   * where the street turns (the neck of a bulb) they swing round over a few lots rather than all at one point. Unset:
   * square to the street where they leave it.
   */
  smooth?: number;
}

export interface BlockStrips { chains: Chain[]; strips: Strip[]; leftover: Polygon[]; /** Chains that front no lots of their own. */ dissolved: number[] }

export interface StripSettings extends CellSettings {
  /** Narrowest lot frontage any typology may have (m): a chain shorter than this, net of corner depths, fronts no lots. */
  minFrontage: number;
  /** Shallowest strip that can hold a legal lot (m): front and rear setbacks plus the least building depth. */
  minDepth: number;
  /** The rounding of a street corner is no bend of its street: one of the two starts of `allocateAll`, where the shape of a lot counts (SPEC 26.20). */
  roundIsNoBend?: boolean;
  /** Farthest along a street (m) a corner square may reach: about the lot depth. */
  cornerReach: number;
  /** Shortest lot line edge off the street (m): shorter edges between strips are collapsed. */
  minEdge: number;
  /** Largest angle (degrees) a side lot line may be off square to the street. */
  sideSkew: number;
  /** How far past a corner (m) a line between two cells too far off square is turned square: over minEdge. */
  pivot: number;
}

/** Point at arc length s along a polyline. */
function stationPoint(pts: readonly Pt[], s: number): Pt { return stationAt(pts, cumulative(pts), s).p; }

/** Arc-length table of a polyline. */
function cumulative(pts: readonly Pt[]): number[] {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1]! + len(pts[i - 1]!, pts[i]!));
  return c;
}

/** Point, segment index and inward (left) normal at arc length s along a polyline; at a vertex the normal bisects. */
export function stationAt(pts: readonly Pt[], cum: readonly number[], s: number): { p: Pt; n: Pt; seg: number; vertex: number } {
  const L = cum[cum.length - 1]!;
  s = Math.max(0, Math.min(L, s));
  let i = 0;
  while (i + 2 < pts.length && cum[i + 1]! < s) i++;
  const a = pts[i]!, b = pts[i + 1]!, l = cum[i + 1]! - cum[i]! || 1, t = (s - cum[i]!) / l;
  const left = (u: Pt, v: Pt) => { const d = len(u, v) || 1; return pt(-(v.y - u.y) / d, (v.x - u.x) / d); };
  let n = left(a, b), vertex = -1;
  const near = 1e-9;
  if (t >= 1 - near / l && i + 2 < pts.length) { vertex = i + 1; const m = left(pts[i + 1]!, pts[i + 2]!); n = pt(n.x + m.x, n.y + m.y); }
  else if (t <= near / l && i > 0) { vertex = i; const m = left(pts[i - 1]!, a); n = pt(n.x + m.x, n.y + m.y); }
  else if (t >= 1 - near / l) vertex = i + 1;
  else if (t <= near / l) vertex = i;
  const nl = Math.hypot(n.x, n.y) || 1;
  return { p: pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), n: pt(n.x / nl, n.y / nl), seg: i, vertex };
}

/**
 * The front measured at the setback (m): arc length along the street maps to length along the line `setback` inside it,
 * shorter round a convex bend and longer round a turning circle. Monotone; `toS` inverts it.
 */
export function setbackMeasure(front: readonly Pt[], setback: number): { length: number; toU: (s: number) => number; toS: (u: number) => number } {
  const cum = cumulative(front), L = cum[cum.length - 1]!;
  const ss: number[] = [];
  const count = Math.max(1, Math.ceil(L / MEASURE_STEP));
  for (let k = 0; k <= count; k++) ss.push((L * k) / count);
  for (const c of cum) ss.push(c);
  ss.sort((a, b) => a - b);
  const us = [0];
  let prev = stationAt(front, cum, ss[0]!);
  let po = pt(prev.p.x + prev.n.x * setback, prev.p.y + prev.n.y * setback);
  for (let k = 1; k < ss.length; k++) {
    const st = stationAt(front, cum, ss[k]!);
    const o = pt(st.p.x + st.n.x * setback, st.p.y + st.n.y * setback);
    const ds = ss[k]! - ss[k - 1]!;
    // Progress along the street direction, never negative (an offset that folds back on a tight bend adds nothing).
    const tx = st.p.x - prev.p.x, ty = st.p.y - prev.p.y, tl = Math.hypot(tx, ty);
    const du = tl > 1e-12 ? Math.max(0, ((o.x - po.x) * tx + (o.y - po.y) * ty) / tl) : (ds > 0 ? 0 : 0);
    us.push(us[k - 1]! + du);
    prev = st; po = o;
  }
  const U = us[us.length - 1]!;
  const interp = (xs: number[], ys: number[], x: number) => {
    if (x <= xs[0]!) return ys[0]!;
    if (x >= xs[xs.length - 1]!) return ys[ys.length - 1]!;
    let lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid]! <= x) lo = mid; else hi = mid; }
    const d = xs[hi]! - xs[lo]!;
    return d > 0 ? ys[lo]! + ((ys[hi]! - ys[lo]!) * (x - xs[lo]!)) / d : ys[lo]!;
  };
  return { length: U, toU: (s) => interp(ss, us, s), toS: (u) => interp(us, ss, u) };
}

/** First hit of the ray p + t n (t > 0) on segment a-b: t and the segment parameter, or null. */
function rayHit(p: Pt, n: Pt, a: Pt, b: Pt): { t: number; u: number } | null {
  const ex = b.x - a.x, ey = b.y - a.y;
  const den = n.x * ey - n.y * ex;
  if (Math.abs(den) < 1e-15) return null;
  const wx = a.x - p.x, wy = a.y - p.y;
  const t = (wx * ey - wy * ex) / den, u = (wx * n.y - wy * n.x) / den;
  return t > 1e-9 && u >= -1e-12 && u <= 1 + 1e-12 ? { t, u: Math.max(0, Math.min(1, u)) } : null;
}

/** The strip's outline split into its front (as given) and its back: the rest of the ring, from the front's end round to its start. */
function backOf(strip: Strip): Pt[] | null {
  const r = strip.ring, n = r.length;
  if (strip.front.length < 2) return null;
  const i0 = r.findIndex((q) => key(q) === key(strip.front[0]!));
  if (i0 < 0) return null;
  // The front runs forward from i0 through the ring.
  for (let k = 0; k < strip.front.length; k++) if (key(r[(i0 + k) % n]!) !== key(strip.front[k]!)) return null;
  const i1 = (i0 + strip.front.length - 1) % n;
  const back: Pt[] = [];
  for (let k = 0; ; k++) { const q = r[(i1 + k) % n]!; back.push(q); if ((i1 + k) % n === i0 && k > 0) break; if (k > n) return null; }
  return back;
}

/** Where a side lot line leaves the street at a station along a strip's front, and the way it runs (`n`). */
export function sideAt(strip: Strip, cum: readonly number[], s: number): ReturnType<typeof stationAt> {
  const F = strip.front, st = stationAt(F, cum, s);
  if (!strip.smooth) return st;
  let nx = 0, ny = 0;
  for (let k = -SMOOTH_SAMPLES; k <= SMOOTH_SAMPLES; k++) { const m = stationAt(F, cum, s + (strip.smooth * k) / SMOOTH_SAMPLES).n; nx += m.x; ny += m.y; }
  const nl = Math.hypot(nx, ny);
  if (nl > 1e-9) st.n = pt(nx / nl, ny / nl);
  return st;
}

/**
 * Cut a strip at stations along its front (arc lengths, increasing, strictly inside): a side lot line from each station
 * along the inward normal to the first point it meets on the strip's back. The pieces, in order along the front, with
 * each side lot line (station, back point); null where a side lot line would cross the front or another side lot line.
 * A back hit within `snapBack` (m) of a back vertex ends on that vertex.
 */
export function cutStrip(strip: Strip, stations: readonly number[], snapBack = SNAP): { pieces: Pt[][]; sides: [Pt, Pt][] } | null {
  const F = strip.front, cum = cumulative(F), L = cum[cum.length - 1]!;
  const B = backOf(strip);
  if (!B) return null;
  const bc = cumulative(B), BL = bc[bc.length - 1]!;
  const sides: { s: number; P: Pt; Q: Pt; t: number; seg: number; fseg: number; fvertex: number }[] = [];
  for (const s of stations) {
    if (s <= 1e-6 || s >= L - 1e-6) return null;
    const st = sideAt(strip, cum, s);
    // Nearest hit on the back.
    let best: { t: number; at: number; seg: number; q: Pt } | null = null;
    for (let i = 0; i + 1 < B.length; i++) {
      const h = rayHit(st.p, st.n, B[i]!, B[i + 1]!);
      if (h && (!best || h.t < best.t)) best = { t: h.t, at: bc[i]! + h.u * (bc[i + 1]! - bc[i]!), seg: i, q: pt(st.p.x + st.n.x * h.t, st.p.y + st.n.y * h.t) };
    }
    if (!best) return null;
    // The side lot line may not meet the front itself first (a street that curls back round the strip).
    for (let i = 0; i + 1 < F.length; i++) {
      if (i === st.seg || (st.vertex >= 0 && (i === st.vertex || i === st.vertex - 1))) continue;
      const h = rayHit(st.p, st.n, F[i]!, F[i + 1]!);
      if (h && h.t < best.t - 1e-9) return null;
    }
    // A hit within `snapBack` of a back vertex is the vertex, so a side lot line meeting a corner of the rear line ends
    // on it rather than leaving a short edge beside it.
    let Q = best.q, seg = best.seg, at = best.at;
    const j = [best.seg, best.seg + 1].sort((x, y) => len(best.q, B[x]!) - len(best.q, B[y]!))[0]!;
    if (len(best.q, B[j]!) < snapBack) { Q = B[j]!; at = bc[j]!; seg = j; }
    sides.push({ s, P: snap(st.p), Q: snap(Q), t: at, seg, fseg: st.seg, fvertex: st.vertex });
  }
  // The back runs from the front's end round to its start, so side lot lines along the front meet it in decreasing order.
  for (let k = 0; k + 1 < sides.length; k++) if (sides[k + 1]!.t > sides[k]!.t - MIN_BACK) return null;
  if (sides.length && (sides[0]!.t > BL - MIN_BACK || sides[sides.length - 1]!.t < MIN_BACK)) return null;
  // Pieces: front from station k to k+1, side lot line out, the back between the two hits, side lot line in.
  const fAt = (k: number) => (k < 0 ? { s: 0, P: F[0]! } : k >= sides.length ? { s: L, P: F[F.length - 1]! } : sides[k]!);
  const bAt = (k: number) => (k < 0 ? { t: BL, Q: B[B.length - 1]! } : k >= sides.length ? { t: 0, Q: B[0]! } : sides[k]!);
  const pieces: Pt[][] = [];
  for (let k = -1; k < sides.length; k++) {
    const a = fAt(k), b = fAt(k + 1), qa = bAt(k), qb = bAt(k + 1);
    const ring: Pt[] = [a.P];
    for (let i = 0; i < F.length; i++) if (cum[i]! > a.s + 1e-9 && cum[i]! < b.s - 1e-9) ring.push(F[i]!);
    ring.push(b.P);
    if (key(qb.Q) !== key(b.P)) ring.push(qb.Q);
    for (let i = 0; i < B.length; i++) if (bc[i]! > qb.t + 1e-9 && bc[i]! < qa.t - 1e-9) ring.push(B[i]!);
    if (key(qa.Q) !== key(a.P) && key(qa.Q) !== key(ring[ring.length - 1]!)) ring.push(qa.Q);
    const clean = ring.filter((q, i) => key(q) !== key(ring[(i + 1) % ring.length]!));
    if (clean.length < 3) return null;
    pieces.push(clean);
  }
  return { pieces, sides: sides.map((x) => [x.P, x.Q]) };
}

/** The longest run of a ring's vertices along a chain (each edge on it, end to end): the strip's front as the ring has it. */
function frontRun(ring: readonly Pt[], chain: readonly Pt[]): Pt[] {
  const n = ring.length;
  const near = (q: Pt) => chain.some((a, i) => i + 1 < chain.length && closestOnSegment(q, a, chain[i + 1]!).dist < SNAP);
  const on = ring.map((a, i) => { const b = ring[(i + 1) % n]!; return near(a) && near(b) && near(pt((a.x + b.x) / 2, (a.y + b.y) / 2)); });
  let best: Pt[] = [], bestLen = -1;
  for (let i = 0; i < n; i++) {
    if (!on[i] || (on[(i - 1 + n) % n] && !on.every(Boolean))) continue;
    const run = [ring[i]!];
    for (let k = i; on[k % n] && run.length <= n; k++) run.push(ring[(k + 1) % n]!);
    if (on.every(Boolean)) run.pop();
    const l = cumulative(run).at(-1)!;
    if (l > bestLen) { best = run; bestLen = l; }
    if (on.every(Boolean)) break;
  }
  return best;
}

/** Projection of a point onto a polyline: arc length of the closest point. */
function project(pts: readonly Pt[], q: Pt): number {
  const cum = cumulative(pts);
  let best = Infinity, at = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const c = closestOnSegment(q, pts[i]!, pts[i + 1]!);
    if (c.dist < best) { best = c.dist; at = cum[i]! + c.t * (cum[i + 1]! - cum[i]!); }
  }
  return at;
}

/**
 * The far end of the line two cells share from a corner point `c`: the point of `ring`, also a point of `other`, farthest
 * from c. Where that is `beyond`, the next corner along the street (the two streets meet at both ends of the block, and
 * the line between them runs from one corner to the other), it is where the line has turned to run along the street instead.
 */
function wallEnd(ring: readonly Pt[], other: readonly Pt[], c: Pt, beyond: Pt): Pt {
  // The cells' lattice may leave a shared corner a few millimetres apart in the two rings, and a crumb beside it.
  const shared = (q: Pt) => other.some((o) => len(o, q) <= WALL_MATCH);
  if (!ring.some((q) => len(q, c) <= WALL_MATCH && shared(q))) return c;
  let last = c, far = WALL_MATCH;
  for (const q of ring) if (shared(q) && len(q, c) > far) { far = len(q, c); last = q; }
  if (len(last, beyond) > WALL_MATCH || last === c) return last;
  const wall = ring.filter(shared).map((q) => ({ q, d: closestOnSegment(q, c, beyond).dist })).sort((x, y) => len(x.q, c) - len(y.q, c));
  return wall.find((w, k) => w.d > WALL_MATCH && wall.slice(k + 1).every((v) => v.d - w.d <= RUNS_ALONG * len(v.q, w.q)))?.q ?? last;
}

/** Length of a cell's ring along a chain, area over it: the cell's mean depth (m). */
const meanDepth = (poly: Polygon, chain: Chain) => polygonArea(poly) / Math.max(1e-9, cumulative(chain.pts).at(-1)!);

/**
 * The mean depth of a cell behind the middle of its street's longest straight, past the corners (m), or 0 where that is
 * shorter than a row is deep. A street that curls round the ends of a block has little land behind its bends, and the
 * street across the block loses its corners to it, so either one's mean depth over its whole length reads too shallow
 * for the row its straight has room for.
 */
function middleDepth(poly: Polygon, chain: Chain, corner: number): number {
  let k = 0;
  for (let i = 1; i + 1 < chain.pts.length; i++) if (len(chain.pts[i]!, chain.pts[i + 1]!) > len(chain.pts[k]!, chain.pts[k + 1]!)) k = i;
  const a = chain.pts[k]!, b = chain.pts[k + 1]!, L = len(a, b), width = L - 2 * corner;
  if (width < corner) return 0;
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, box = bounds(poly.outer), far = box.maxX - box.minX + box.maxY - box.minY;
  // The block lies to the left of its street line.
  const at = (s: number, d: number): Pt => ({ x: a.x + u.x * s - u.y * d, y: a.y + u.y * s + u.x * d });
  return totalArea(intersection([poly], [{ outer: [at(corner, 0), at(L - corner, 0), at(L - corner, far), at(corner, far)], holes: [] }])) / width;
}

/**
 * A block's frontage strips (steps 1 to 3 above). The strips and the leftover land partition the block exactly
 * (to the boolean lattice).
 */
/** Another way to share a block among its streets, tried where the usual one leaves bad land (SPEC 7.3). */
export interface Division {
  /** The shorter street takes each corner, not the longer. */
  shortKeeps?: boolean;
  /** This chain fronts no lots of its own: it is the side street of the lots beside it. */
  without?: number;
  /** A rear line from one side of the block to the other keeps the bends of the true middle line where a straight one would stray far from it. */
  bentRear?: boolean;
  /** A rear line from one side of the block to the other is one straight line: where that stays within a few metres of the middle, or ('chord') wherever it runs. */
  straightRear?: 'straight' | 'chord';
}

/** Cells already found, for the blocks beside each right-of-way: every way of dividing a block starts from the same ones. Nothing changes them once made. */
const CELLS_KEPT = 200;
const cellsMemo = new WeakMap<object, Map<string, ReturnType<typeof cellsOf>>>();
function keptCells(row: readonly Polygon[], key: string, find: () => ReturnType<typeof cellsOf>): ReturnType<typeof cellsOf> {
  const kept = cellsMemo.get(row) ?? new Map<string, ReturnType<typeof cellsOf>>();
  cellsMemo.set(row, kept);
  const had = kept.get(key), got = had ?? find();
  // Used last, dropped last.
  kept.delete(key);
  kept.set(key, got);
  if (kept.size > CELLS_KEPT) kept.delete(kept.keys().next().value!);
  return got;
}

/** Block divisions kept per set of streets: a search setting, not a planning standard. */
const STRIPS_KEPT = 400;
const stripsMemo = new WeakMap<readonly Polygon[], Map<string, BlockStrips>>();
/** Everything `blockStrips` reads besides the streets, written out exactly (a number that is not finite keeps its name). */
export const stripsKey = (block: Polygon, s: StripSettings, how: Division): string =>
  JSON.stringify([block.outer, block.holes, s, how], (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v === undefined ? '~' : v));
/**
 * A block's strips (SPEC Phase 14): the same block, settings and way of dividing against the same streets give the same
 * strips, so they are worked out once and handed out as a fresh copy each time, as a fresh call would make them.
 */
export function blockStrips(block: Polygon, row: readonly Polygon[], s: StripSettings, how: Division = {}): BlockStrips {
  const kept = stripsMemo.get(row) ?? new Map<string, BlockStrips>();
  stripsMemo.set(row, kept);
  const key = stripsKey(block, s, how);
  let got = kept.get(key);
  if (got) kept.delete(key); else got = blockStripsFresh(block, row, s, how);
  kept.set(key, got);
  if (kept.size > STRIPS_KEPT) kept.delete(kept.keys().next().value!);
  return structuredClone(got);
}

/** `blockStrips` worked out afresh, nothing remembered (the tests hold the two to the same answer). */
export function blockStripsFresh(block: Polygon, row: readonly Polygon[], s: StripSettings, how: Division = {}): BlockStrips {
  const outline = cleanOutline(block.outer).map(snap);
  const whole: Polygon = { outer: outline, holes: block.holes };
  // Reflex corners do not split a chain: lots fan round them as they do round a turning circle.
  const chains = frontageChains(outline, row, { ...s, concaveTurn: Infinity, ...(block.holes.length ? { round: true } : {}) });
  let active = chains.map((_, i) => i).filter((i) => i !== how.without || chains.length < 2);
  const lengthOf = chains.map((c) => cumulative(c.pts).at(-1)!);
  const same = JSON.stringify([outline, block.holes, s]);
  const cellsFor = (list: readonly number[]) => keptCells(row, `${same}|${list.join()}`, () => cellsOf(whole, chains, list, row, s));
  let cells = cellsFor(active);
  const dissolved: number[] = [];
  for (let guard = 0; guard < chains.length && active.length > 1; guard++) {
    const cellOf = new Map(cells.cells.map((c) => [c.chain, c]));
    const depthOf = (i: number) => { const c = cellOf.get(i); return c ? meanDepth(c.poly, chains[i]!) : 0; };
    const weak = active.filter((i) => lengthOf[i]! < s.minFrontage || depthOf(i) < s.minDepth);
    // Every street that reads too shallow has room for a row behind its straight: they all keep their lots.
    if (weak.every((i) => lengthOf[i]! >= s.minFrontage && cellOf.has(i) && middleDepth(cellOf.get(i)!.poly, chains[i]!, s.minDepth) >= s.minDepth)) break;
    // The shallowest goes first; the cells are found again without it.
    const out = weak.sort((a, b) => depthOf(a) - depthOf(b) || lengthOf[a]! - lengthOf[b]!)[0]!;
    // Never the last chain of a block: a block with one street keeps it.
    active = active.filter((i) => i !== out);
    dissolved.push(out);
    cells = cellsFor(active);
  }
  const ends = (i: number, atEnd: boolean): EndKind => {
    const e = atEnd ? chains[i]!.end : chains[i]!.start;
    if (e.kind !== 'corner' || e.other === i) return 'free';
    if (!active.includes(e.other)) return 'corner';
    return e.turn > 0 ? 'corner' : 'free';
  };
  const strips: Strip[] = cells.cells.map((c) => ({
    chain: c.chain, ring: c.poly.outer.map(snap), front: frontRun(c.poly.outer.map(snap), chains[c.chain]!.pts),
    start: ends(c.chain, false), end: ends(c.chain, true), startBend: chains[c.chain]!.start.bend, endBend: chains[c.chain]!.end.bend,
  }));
  // A cell that does not reach its own street (a lattice crumb) fronts nothing: its land is leftover.
  for (let k = strips.length - 1; k >= 0; k--) if (strips[k]!.front.length < 2) strips.splice(k, 1);
  // Where the same two streets meet at both corners of the block, the line between them starts and ends on the street, and
  // drawn straight it would lie along the street and take the whole row behind it.
  const round = chains.some((c, i) => active.includes(i) && c.start.kind === 'corner' && c.end.kind === 'corner' && c.start.other === c.end.other && c.start.other !== i && active.includes(c.start.other));
  // Corner squares between two chains that both front lots go to the longer chain (step 3).
  const byChain = new Map(strips.map((x) => [x.chain, x]));
  // Each corner is read from the cells as they were found, whichever corner of the block is settled first.
  const found = new Map(strips.map((x) => [x, { ring: x.ring, front: x.front }]));
  for (const i of active) {
    const c = chains[i]!;
    const j = c.end.other;
    if (c.end.kind !== 'corner' || c.end.turn <= 0 || j === i || !active.includes(j)) continue;
    const si = byChain.get(i), sj = byChain.get(j);
    if (!si || !sj) continue;
    const corner = snap(c.pts[c.pts.length - 1]!);
    // The giving strip's piece from the corner out to `station` joins the keeping strip; its end becomes a side lot line.
    const join = (keep: Strip, give: Strip, keepAtEnd: boolean, station: number): boolean => {
      const gl = cumulative(give.front).at(-1)!;
      if (station <= 1e-3 || station >= gl - 1e-3) return false;
      const cut = cutStrip(give, [station]);
      if (!cut) return false;
      const [first, second] = cut.pieces as [Pt[], Pt[]];
      const piece = keepAtEnd ? first : second, rest = keepAtEnd ? second : first;
      const joined = union([{ outer: keep.ring, holes: [] }], [{ outer: piece, holes: [] }]);
      if (joined.length !== 1 || joined[0]!.holes.length) return false;
      const ring = joined[0]!.outer.map(snap);
      if (!backOf({ ...keep, ring })) return false;
      keep.ring = ring;
      const P = cut.sides[0]![0];
      give.ring = rest;
      give.front = keepAtEnd ? [P, ...give.front.filter((q) => project(give.front, q) > station + 1e-9)] : [...give.front.filter((q) => project(give.front, q) < station - 1e-9), P];
      if (keepAtEnd) { keep.end = 'corner'; give.start = 'side'; give.startBend = 0; } else { keep.start = 'corner'; give.end = 'side'; give.endBend = 0; }
      return true;
    };
    // The longer chain keeps the corner; the other gives up its piece out to the foot of the wall's far end.
    const iKeeps = (lengthOf[i]! >= lengthOf[j]!) !== !!how.shortKeeps;
    const keep = iKeeps ? si : sj, give = iKeeps ? sj : si;
    const T = wallEnd(found.get(give)!.ring, found.get(keep)!.ring, corner, found.get(give)!.front.at(iKeeps ? -1 : 0)!);
    if (key(T) === key(corner)) { keep[iKeeps ? 'end' : 'start'] = 'corner'; give[iKeeps ? 'start' : 'end'] = 'side'; continue; }
    const gl = cumulative(give.front).at(-1)!;
    const station = project(give.front, T); // arc length along the giving strip's front
    const footLen = iKeeps ? station : gl - station;
    // Only a clean street corner: the giving street straight out to the foot, which lies within the corner reach. The
    // rounding of the corner itself is no bend of the street: read as one, it leaves every evenly rounded corner cut
    // from point to point, and two pointed lots on it (SPEC 26.20).
    const twice = round && chains[i]!.start.other === j, from = twice || s.roundIsNoBend ? footLen * CORNER_SHARE : 0;
    const near = give.front.filter((q) => { const a = project(give.front, q); return iKeeps ? a >= from && a <= station + 1e-9 : a <= gl - from && a >= station - 1e-9; });
    const ends = iKeeps ? [stationPoint(give.front, from), stationPoint(give.front, station)] : [stationPoint(give.front, station), stationPoint(give.front, gl - from)];
    const bent = near.some((q) => closestOnSegment(q, ends[0]!, ends[1]!).dist > s.straightTolerance);
    if (!bent && footLen <= s.cornerReach && join(keep, give, iKeeps, station)) continue;
    // Else the line between the two cells stays, if it is near enough square to both streets. A line further off
    // square is turned square to one street just past the corner, and the lot on the other street takes the wedge
    // (as the first lot round a turning circle does).
    const off = (st: Strip, atStart: boolean) => {
      const f = st.front, a = atStart ? f[0]! : f[f.length - 1]!, b = atStart ? f[1]! : f[f.length - 2]!;
      const fx = b.x - a.x, fy = b.y - a.y, wx = T.x - corner.x, wy = T.y - corner.y;
      return (Math.asin(Math.min(1, Math.abs(fx * wx + fy * wy) / ((Math.hypot(fx, fy) * Math.hypot(wx, wy)) || 1))) * 180) / Math.PI;
    };
    if (Math.max(off(si, false), off(sj, true)) > s.sideSkew) {
      const pivot = (k: Strip, g: Strip, kAtEnd: boolean) => { const l = cumulative(g.front).at(-1)!; return join(k, g, kAtEnd, kAtEnd ? s.pivot : l - s.pivot); };
      if (pivot(keep, give, iKeeps) || pivot(give, keep, !iKeeps)) continue;
    }
    keep[iKeeps ? 'end' : 'start'] = 'corner'; give[iKeeps ? 'start' : 'end'] = 'corner';
  }
  // Short edges between strips (cell lattice steps, near-duplicate points) are collapsed, the same in every strip.
  // The lines between strips are made straight where the strips still partition the block (one rear line, straight side walls).
  const tidy = collapseShortEdges(straightenWalls(strips.map((x) => x.ring), outline, how.bentRear ? s.straightTolerance : s.rearTolerance, s.straightTolerance, how.bentRear || round ? s.straightTolerance : Infinity, how.bentRear || round ? null : how.straightRear ?? 'middle'), outline, s.minEdge);
  const fronts = strips.map((x, k) => {
    const ring = tidy[k]!, i0 = ring.findIndex((q) => key(q) === key(x.front[0]!)), last = key(x.front[x.front.length - 1]!);
    if (i0 < 0) return null;
    const front: Pt[] = [];
    for (let j = 0; j < ring.length; j++) { const q = ring[(i0 + j) % ring.length]!; front.push(q); if (key(q) === last) break; }
    return key(front[front.length - 1]!) === last && front.length >= 2 ? front : null;
  });
  // Only as a whole: a strip whose street line did not survive keeps the partition as it was.
  if (fronts.every(Boolean)) strips.forEach((x, k) => { x.ring = tidy[k]!; x.front = fronts[k]!; });
  // Leftover: the block less the strips, on the lattice.
  const leftover = difference([whole], strips.map((x) => ({ outer: x.ring, holes: [] }))).filter((q) => polygonArea(q) > 1e-9);
  // Holes in the block (rare) are not lot land: a strip over one keeps its outline here and the caller takes them out.
  return { chains, strips, leftover, dissolved };
}
