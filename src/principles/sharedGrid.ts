/**
 * One grid for a whole neighbourhood (SPEC 6.12). A street the person keeps through the middle of a neighbourhood is its
 * main street: the streets that cross it run on from one side to the other, and the land on both sides is laid out
 * together, not as sites of their own.
 *
 * Where the cross streets go is worked out from the rows of lots between them. Columns are taken through the land beside
 * the main street, and the places that leave the least land without lots, for the least street, are found exactly (a
 * shortest path along the main street, both sides at once). Blocks the person fixed are gone round as they are drawn: a
 * street that would cut one stops at the main street instead, and the rows beside the block are part of what is counted.
 *
 * The result is a record of the neighbourhood's structure (`NeighbourhoodFrame`) with its streets. Given back the next
 * time, the crossings it holds stay where they are unless something is in the way. Pure functions. Sizes come from the
 * caller; the values in SHARED are search settings and drawing tolerances.
 */
import { bufferLine, closestOnSegment, difference, intersection, labelPoint, lineLength, offset, pointInPolygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { distToLine, SEARCH } from './curvilinear.ts';
import { simplify } from './hierarchy.ts';

export const SHARED = {
  /** Spacing of the columns through the land beside the main street, and of the places tried for a cross street (m). */
  column: 8,
  step: 4,
  /** How finely the places are settled afterwards (m). */
  fine: 0.1,
  /** A main street that turns more than this has no one direction to lay a grid on (radians). */
  bend: Math.PI / 9,
  /** Site edges and streets within this of square to each other can set the cross streets' direction (radians). */
  square: Math.PI / 6,
  /** Directions tried for the cross streets. */
  ways: 4,
  /** Two streets this near each other's direction run the same way (radians). */
  alike: Math.PI / 18,
  /** A street end this near another street meets it (m). */
  join: 2,
  /** Overlap with a fixed block that is only rounding (m2), and how far a street flush with one is drawn in before it is read (m). */
  touch: 0.05, flush: 0.0005,
  /** What one metre of depth no lot can use counts for, set against a metre of row that is only deeper or shallower than asked. */
  waste: 1, off: 0.15,
  /** A row with a street at front and back, as a share of its depth. */
  through: 0.4,
  /** A junction closer to another than the spacing (metres of depth over the whole side). */
  close: 40,
  /** A crossing moved from where the record has it. */
  moved: 6,
  /** Side streets that follow the main street are added where the blocks beside it are this much longer than the block length asked for. */
  longer: 1.35,
  /** Streets shorter than this many street widths are left out. */
  stub: 2,
} as const;

/** A crossing of the main street: where, and on which sides a street leaves it (left and right along the main street). */
export interface FrameCrossing { at: Pt; sides: 'both' | 'left' | 'right' }

/** What one neighbourhood decides for every engine below it: its main street, the direction of the streets across it, and where they cross. */
export interface NeighbourhoodFrame {
  /** The street the person kept that it is built on. */
  spine: string;
  /** Bearing of the cross streets (radians). */
  across: number;
  crossings: FrameCrossing[];
}

const isPt = (p: Pt | undefined): p is Pt => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
/** Records from a saved project. */
export function sanitiseFrames(raw: unknown): NeighbourhoodFrame[] {
  return (Array.isArray(raw) ? raw : []).flatMap((f: NeighbourhoodFrame | null) => (f && typeof f.spine === 'string' && Number.isFinite(f.across) && Array.isArray(f.crossings)
    ? [{ spine: f.spine, across: f.across, crossings: f.crossings.filter((c) => isPt(c?.at) && ['both', 'left', 'right'].includes(c.sides)).map((c) => ({ at: { x: c.at.x, y: c.at.y }, sides: c.sides })) }] : []));
}

/** `outside`: a road outside the site that homes face. Streets stop at the site edge there. */
export interface SharedLine { id: string; shape: readonly Pt[]; width: number; outside?: boolean }

export interface SharedGridInput {
  /** The neighbourhood's land, between the streets round it and the site edge, main street included. */
  land: Polygon;
  /** The whole site, and land no street enters. */
  site: Polygon;
  noBuild: readonly Polygon[];
  /** Fixed blocks: streets go round them. */
  blocks: readonly Polygon[];
  spine: SharedLine;
  /** Other kept streets inside the neighbourhood, and the kept streets round it. */
  inside: readonly SharedLine[];
  round: readonly SharedLine[];
  /** Junctions already on the streets round it: how near another may be, and where each is. */
  junctions: readonly { at: Pt; line: string; from: Pt }[];
  junctionSpacing: number;
  /** Ways in on the site edge. */
  doors: readonly Pt[];
  /** Sides of the site with a street right along them. */
  along?: readonly (readonly Pt[])[];
  local: { roadClass: string; width: number; minRadius: number };
  /** Outside radius of the street line at a right-angle bend (m). */
  bendRadius: number;
  /** Depth of a row of lots at the site edge, and of the rows between streets with the lane between them (0: none). */
  edgeDepth: number;
  row: { target: number; least: number; most: number; lane: number };
  blockLength: number;
  /** The sharpest angle streets may meet at (radians). */
  minAngle: number;
  /** The record from last time. */
  held?: NeighbourhoodFrame;
  /** The one direction to try for the cross streets, where it is settled already. */
  way?: number;
  /** Streets set from a block rather than from the rows: how far off its low and its high side one runs, clear of the street itself (m; null: wherever suits). A row with its lane beside the block, or none. */
  from?: readonly { block: Polygon; low: number | null; high: number | null; /** The same for streets that follow the main street, on the side of the block toward it and the side away from it. They run past the block only, from cross street to cross street. */ near?: number | null; far?: number | null }[];
  /** Only this part is laid out again: the streets there now on the other side of the main street stay, and meet it here. */
  only?: { area: Polygon; others: readonly SharedLine[] };
}

export interface SharedGrid { centrelines: Centreline[]; frame: NeighbourhoodFrame; /** Depth without lots, over all columns (m2): a figure to compare ways by. */ waste: number }

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const go = (p: Pt, v: Pt, d: number) => pt(p.x + v.x * d, p.y + v.y * d);
/** The angle between two lines, whichever way each runs (0 to a right angle). */
const between = (a: number, b: number) => { const v = Math.abs(((a - b) % Math.PI + Math.PI) % Math.PI); return Math.min(v, Math.PI - v); };
const bearingOf = (l: readonly Pt[]) => { const v = sub(l[l.length - 1]!, l[0]!); return Math.atan2(v.y, v.x); };

/** Parts of a long straight line inside a polygon, as distances along it from `o`. */
function spans(p: Polygon, o: Pt, u: Pt): [number, number][] {
  const at: number[] = [];
  for (const r of [p.outer, ...p.holes]) for (let i = 0; i < r.length; i++) {
    const a = r[i]!, b = r[(i + 1) % r.length]!, e = sub(b, a), w = sub(a, o), da = u.x * w.y - u.y * w.x, db = da + u.x * e.y - u.y * e.x;
    if ((da > 0) === (db > 0)) continue;
    at.push(dot(go(a, e, da / (da - db)), u) - dot(o, u));
  }
  at.sort((x, y) => x - y);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < at.length; i += 2) if (at[i + 1]! - at[i]! > 1e-6) out.push([at[i]!, at[i + 1]!]);
  return out;
}

/** Where a straight line crosses a polyline, as distances along it from `o`. */
function crossesAt(line: readonly Pt[], o: Pt, u: Pt): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, e = sub(line[i + 1]!, a), w = sub(a, o), da = u.x * w.y - u.y * w.x, db = da + u.x * e.y - u.y * e.x;
    if ((da > 0) !== (db > 0)) out.push(dot(go(a, e, da / (da - db)), u) - dot(o, u));
  }
  return out;
}

/** The parts of a ring that pass a test, as open lines (a whole ring comes back closed). */
function partsOf(ring: readonly Pt[], ok: (a: Pt, b: Pt) => boolean): Pt[][] {
  const n = ring.length, good = ring.map((a, i) => ok(a, ring[(i + 1) % n]!));
  if (good.every(Boolean)) return [[...ring, ring[0]!]];
  const out: Pt[][] = [], start = good.findIndex((g, i) => g && !good[(i + n - 1) % n]);
  if (start < 0) return [];
  let cur: Pt[] | null = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (good[i]) { cur ??= [ring[i]!]; cur.push(ring[(i + 1) % n]!); } else if (cur) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

/** One stretch of a column with streets possible in it: where it runs, and where the fixed blocks in it stand. */
interface Column { lo: number; hi: number; /** The street line stands this far in from each end. */ in0: number; in1: number; blocks: [number, number][] }

/** Metres of depth lost between two streets, two blocks, or one of each, `g` metres apart. */
function lost(g: number, kind: 'streets' | 'side' | 'blocks', r: SharedGridInput['row']): number {
  const { off, through, waste } = SHARED, slip = (x: number, want: number) => off * ((x - want) ** 2 / want) * 4;
  if (g <= SHARED.touch) return 0;
  if (kind === 'blocks') return waste * g;
  if (kind === 'side') {
    // One row between a street and a block, with a lane behind it where lanes are on; without the lane its garages are at the street.
    const own = g < r.least ? waste * g : g <= r.most ? slip(g, r.target) + (r.lane ? r.lane / 2 : 0) : waste * (g - r.most) + slip(r.most, r.target);
    return r.lane && g >= r.least + r.lane ? Math.min(own, g <= r.most + r.lane ? slip(g - r.lane, r.target) : waste * (g - r.most - r.lane) + slip(r.most, r.target)) : own;
  }
  const one = g < r.least ? waste * g : g <= r.most ? through * g : waste * (g - r.most) + through * r.most;
  if (g < 2 * r.least + r.lane) return one;
  const each = (Math.min(g, 2 * r.most + r.lane) - r.lane) / 2;
  return Math.min(one, 2 * slip(each, r.target) + waste * Math.max(0, g - 2 * r.most - r.lane));
}

/** What one side of the main street loses between streets at `p` and `q` (null: the end of the land), over all its columns. */
function sideCost(cols: readonly Column[], p: number | null, q: number | null, w: number, r: SharedGridInput['row']): number {
  let sum = 0;
  for (const c of cols) {
    const from = p === null || p <= c.lo ? c.lo + c.in0 : p + w / 2, to = q === null || q >= c.hi ? c.hi - c.in1 : q - w / 2;
    if ((q !== null && q <= c.lo) || (p !== null && p >= c.hi) || to <= from) continue;
    let at = from, kind: 'street' | 'block' = 'street';
    for (const [a, b] of c.blocks) {
      if (b <= from || a >= to) continue;
      sum += lost(a - at, kind === 'street' ? 'side' : 'blocks', r);
      at = Math.max(at, b); kind = 'block';
    }
    sum += lost(to - at, kind === 'street' ? 'streets' : 'side', r);
  }
  return sum;
}

type Stop = { t: number; sides: FrameCrossing['sides'] };
/** A place a cross street could go, and what stops it there on each side. */
interface Place { t: number; ok: [boolean, boolean]; fee: [number, number]; given: [boolean, boolean]; fixed: boolean }

/** The cross streets that lose least, for both sides of the main street at once: the cheapest path along it. */
function cheapest(places: readonly Place[], sides: readonly [readonly Column[], readonly Column[]], w: number, row: SharedGridInput['row'], spacing: number): { stops: Stop[]; cost: number } {
  const n = places.length, memo = [new Float64Array((n + 1) * (n + 1)).fill(NaN), new Float64Array((n + 1) * (n + 1)).fill(NaN)];
  const T = (i: number) => (i < 0 || i >= n ? null : places[i]!.t);
  // Index 0 stands for the start of the land; n + 1 is never stored.
  const gap = (s: 0 | 1, from: number, to: number) => {
    const k = (from + 1) * (n + 1) + to;
    let v = memo[s]![k]!;
    if (Number.isNaN(v)) memo[s]![k] = v = sideCost(sides[s], T(from), T(to), w, row);
    return v;
  };
  // Street land counts as land without lots.
  const lay = [0, 1].map((s) => places.map((p) => sides[s]!.filter((c) => p.t > c.lo && p.t < c.hi).length * w + p.fee[s]!));
  const skips = (s: 0 | 1, from: number, to: number) => { for (let k = from + 1; k < to; k++) if (places[k]!.given[s]) return true; return false; };
  interface Node { cost: number; prev: number; at: number; both: number }
  const key = (l: number, r: number) => (l + 1) * (n + 1) + r + 1;
  const best = new Map<number, Node>([[key(-1, -1), { cost: 0, prev: -1, at: -1, both: 0 }]]), waiting: Set<number>[] = Array.from({ length: n + 1 }, () => new Set<number>());
  waiting[0]!.add(key(-1, -1));
  let end: { cost: number; from: number } = { cost: Infinity, from: -1 };
  for (let m = -1; m < n; m++) for (const from of waiting[m + 1]!) {
    const node = best.get(from)!, l = Math.floor(from / (n + 1)) - 1, r = (from % (n + 1)) - 1;
    if (!skips(0, l, n) && !skips(1, r, n)) { const c = node.cost + gap(0, l, n) + gap(1, r, n); if (c < end.cost - 1e-9) end = { cost: c, from }; }
    for (let k = m + 1; k < n; k++) {
      const p = places[k]!, left = p.ok[0] && !skips(0, l, k), right = p.ok[1] && !skips(1, r, k);
      const put = (L: boolean, R: boolean) => {
        // Streets on opposite sides line up, or keep the junction spacing.
        const last = Math.max(l, r);
        if (last >= 0 && p.t - places[last]!.t < spacing && !((p.given[0] || p.given[1]) && (places[last]!.given[0] || places[last]!.given[1]))) return;
        const to = key(L ? k : l, R ? k : r), cost = node.cost + (L ? gap(0, l, k) + lay[0]![k]! : 0) + (R ? gap(1, r, k) + lay[1]![k]! : 0), was = best.get(to);
        if (was && was.cost <= cost + 1e-9) return;
        best.set(to, { cost, prev: from, at: k, both: L && R ? 3 : L ? 1 : 2 });
        waiting[k + 1]!.add(to);
      };
      if (left && right) put(true, true);
      if (left && !p.given[1]) put(true, false);
      if (right && !p.given[0]) put(false, true);
    }
  }
  const stops: Stop[] = [];
  for (let at = end.from; at >= 0;) { const x = best.get(at)!; if (x.at < 0) break; stops.unshift({ t: places[x.at]!.t, sides: x.both === 3 ? 'both' : x.both === 1 ? 'left' : 'right' }); at = x.prev; }
  return { stops, cost: end.cost };
}

/** The directions the cross streets could run: along the streets and edges that lie nearly across the main street, the longest first, and square to it. */
function acrossWays(input: SharedGridInput, along: number): number[] {
  const { land, inside, minAngle } = input, found: { a: number; l: number }[] = [];
  const add = (a: number, l: number) => {
    if (between(a, along) < Math.max(Math.PI / 2 - SHARED.square, minAngle)) return;
    const near = found.find((f) => between(f.a, a) < SHARED.alike / 10);
    if (near) near.l += l; else found.push({ a, l });
  };
  land.outer.forEach((a, i) => { const b = land.outer[(i + 1) % land.outer.length]!; add(Math.atan2(b.y - a.y, b.x - a.x), len(sub(b, a))); });
  for (const s of inside) if (lineLength(s.shape) > 0) add(bearingOf(s.shape), 10 * lineLength(s.shape));
  found.sort((p, q) => q.l - p.l || p.a - q.a);
  const out = found.slice(0, SHARED.ways - 1).map((f) => f.a);
  return [...out, along + Math.PI / 2];
}

/**
 * The streets of one neighbourhood on one grid, one result for each direction the cross streets could take, or none where
 * its main street bends too much or its kept streets run other ways.
 */
export function sharedGrids(input: SharedGridInput): SharedGrid[] {
  const s = input.spine.shape, along = bearingOf(s);
  const turns = s.slice(1).map((q, i) => between(Math.atan2(q.y - s[i]!.y, q.x - s[i]!.x), along));
  if (!turns.length || Math.max(...turns) > SHARED.bend) return [];
  const lay = (ways: readonly number[]) => ways.flatMap((a) => { const r = laidAcross(input, along, a); return r ? [r] : []; });
  if (input.way !== undefined) return lay([input.way]);
  // On record, the direction stays; others are tried only where nothing can be laid to it.
  const held = input.held && input.held.spine === input.spine.id && between(input.held.across, along) >= input.minAngle ? lay([input.held.across]) : [];
  return held.length ? held : lay(acrossWays(input, along));
}

function laidAcross(input: SharedGridInput, along: number, across: number): SharedGrid | null {
  const { land, spine, blocks, local, row, edgeDepth: d } = input, w = local.width, k = d + w / 2, roads = input.round.filter((l) => !l.outside);
  // Depths are measured square to the cross streets; columns follow the main street.
  let c = pt(Math.cos(across), Math.sin(across));
  const u = pt(Math.cos(along), Math.sin(along));
  if (c.x * u.y - c.y * u.x < 0) c = pt(-c.x, -c.y);
  const n = pt(-c.y, c.x), rate = dot(u, n), o = spine.shape[0]!, T = (p: Pt) => dot(sub(p, o), n);
  // The street along the site edge, one row in. Beside a street round the neighbourhood the grid runs on to that street.
  // The band runs past its ends, so the street along the edge stays straight up to it.
  const band = input.round.flatMap((l) => bufferLine(runPast(l.shape, 2 * k + l.width), l.width / 2 + k + 1));
  // Along a side with a street right beside it, the land is read a row deeper than it is, so the street comes out at the edge.
  const beyond = (input.along ?? []).flatMap((l) => bufferLine(l, d));
  const open = difference(union([...difference([input.site], input.noBuild), ...band, ...beyond]), input.noBuild);
  let core = intersection(offset(open, -k), [land]);
  const cut = blocks.filter((b) => { const wide = offset([b], w / 2); return totalArea(intersection(wide, core)) > 0 && totalArea(difference(wide, core)) > SHARED.touch; });
  // A fixed block near the site edge has the street round its inner side.
  const nearEdge = cut.filter((b) => totalArea(difference(offset([b], w / 2), union([...offset(open, -k), ...band]))) > SHARED.touch);
  if (nearEdge.length) core = difference(core, offset(nearEdge, w / 2));
  const E = [...core].sort((p, q) => polygonArea(q) - polygonArea(p))[0];
  if (!E || polygonArea(E) < (2 * row.least + w) ** 2) return null;
  const past = input.round.map((l) => ({ shape: runPast(l.shape, 2 * k + l.width), width: l.width })), roundRow = (q: Pt) => past.some((l) => distToLine(q, l.shape) < l.width / 2 + SHARED.join / 2);
  // It is left out where a kept street already runs beside it, with no room for lots between.
  const beside = (a: Pt, b: Pt) => [...input.round, ...input.inside, spine].some((l) => { const mid = pt((a.x + b.x) / 2, (a.y + b.y) / 2); return distToLine(mid, l.shape) < l.width / 2 + w && (distToLine(a, l.shape) < l.width / 2 + w || distToLine(b, l.shape) < l.width / 2 + w) && l.shape.some((_, i) => i > 0 && between(Math.atan2(l.shape[i]!.y - l.shape[i - 1]!.y, l.shape[i]!.x - l.shape[i - 1]!.x), Math.atan2(b.y - a.y, b.x - a.x)) < SHARED.square); });
  const edges = [E.outer, ...E.holes].flatMap((r) => partsOf(r, (a, b) => !roundRow(pt((a.x + b.x) / 2, (a.y + b.y) / 2)) && !beside(a, b))).map((l) => simplify(l, 0.3)).filter((l) => lineLength(l) > SHARED.stub * w);

  // Columns, a fixed way apart, on each side of the main street.
  const cols: [Column[], Column[]] = [[], []];
  for (const side of [0, 1] as const) for (let x = spine.width / 2 + SHARED.column / 2, miss = 0; miss < 4; x += SHARED.column) {
    const from = go(o, c, side ? x : -x), parts = spans(E, from, u);
    if (!parts.length) { miss++; continue; }
    miss = 0;
    const stand = blocks.flatMap((b) => spans(b, from, u)).map(([a, b]) => [a * rate, b * rate] as [number, number]).sort((a, b) => a[0] - b[0]);
    for (const [a, b] of parts) {
      const lo = a * rate, hi = b * rate, end = (q: number) => (roundRow(go(from, u, q)) ? 0 : w / 2);
      if (hi - lo < 1) continue;
      cols[side].push({ lo, hi, in0: end(a), in1: end(b), blocks: stand.filter(([p, q]) => q > lo && p < hi) });
    }
  }
  if (!cols[0].length && !cols[1].length) return null;
  const all = [...cols[0], ...cols[1]], lo = Math.min(...all.map((x) => x.lo)), hi = Math.max(...all.map((x) => x.hi));

  // Kept streets that cross the main street's land are cross streets that are already there.
  const there: { t: number; side: 0 | 1 }[] = [];
  for (const l of input.inside) {
    if (between(bearingOf(l.shape), across) > SHARED.alike) return null;
    const mid = l.shape[l.shape.length >> 1]!, m = l.shape.length > 2 ? mid : pt((l.shape[0]!.x + mid.x) / 2, (l.shape[0]!.y + mid.y) / 2), off = (q: Pt) => dot(sub(q, o), c) - dot(sub(q, o), n) * (dot(u, c) / rate);
    // One that runs right across the main street is there on both sides of it.
    const ends = [s0(l.shape), s1(l.shape)].map(off), over = Math.min(...ends) < -spine.width && Math.max(...ends) > spine.width;
    for (const side of over ? [0, 1] as const : [off(m) > 0 ? 1 as const : 0 as const]) there.push({ t: T(m), side });
  }
  // Laying one side again: the other keeps the streets it has, and takes no more.
  const shut: [boolean, boolean] = [false, false];
  if (input.only) {
    const mid = alongAt(spine.shape), x = (q: Pt) => dot(sub(q, mid), c) - dot(sub(q, mid), n) * (dot(u, c) / rate);
    const own = x(labelPoint(input.only.area)) > 0 ? 1 : 0;
    shut[1 - own] = true;
    for (const l of input.only.others) for (const [e, back] of [[s0(l.shape), l.shape[1]!], [s1(l.shape), l.shape[l.shape.length - 2]!]] as const) if (distToLine(e, spine.shape) < 0.1 && (x(back) > 0 ? 1 : 0) !== own && T(e) > lo && T(e) < hi) there.push({ t: T(e), side: (1 - own) as 0 | 1 });
  }
  const ends = [s0(spine.shape), s1(spine.shape)].filter((e) => !input.round.some((l) => distToLine(e, l.shape) < l.width / 2 + SHARED.join) && pointInPolygon(e, E)).map(T);

  /** The two ends of a cross street at `t`: where it leaves the main street, and where it stops on each side. */
  const reach = (t: number, side: 0 | 1): [Pt, Pt] | null => {
    const at = go(o, n, t), on = crossesAt([go(spine.shape[0]!, u, -1e4), ...spine.shape, go(spine.shape[spine.shape.length - 1]!, u, 1e4)], at, c)[0];
    if (on === undefined) return null;
    const part = spans(E, at, c).find(([a, b]) => a <= on + spine.width && b >= on - spine.width);
    if (!part) return null;
    const stop = side ? part[1] : part[0], q = go(at, c, stop), way = side ? c : pt(-c.x, -c.y);
    if ((side ? stop - on : on - stop) < spine.width / 2 + w) return null;
    // On to the middle of the street round the neighbourhood.
    const far = roads.flatMap((l) => (distToLine(q, l.shape) < l.width / 2 + 0.2 ? crossesAt(l.shape, q, way).filter((v) => v > -1e-6 && v < l.width * 2) : []));
    return [go(at, c, on), far.length ? go(q, way, Math.min(...far)) : q];
  };
  const place = (t: number, fixed: boolean): Place => {
    const given: Place['given'] = [false, false], ok: Place['ok'] = [true, true], fee: Place['fee'] = [0, 0];
    for (const side of [0, 1] as const) {
      const legs = shut[side] ? null : reach(t, side);
      if (!legs) { ok[side] = false; continue; }
      const lane = bufferLine([legs[0], legs[1]], w / 2 - SHARED.flush);
      if (blocks.some((b) => totalArea(intersection(lane, [b])) > SHARED.touch)) { ok[side] = false; continue; }
      const line = input.round.find((l) => distToLine(legs[1], l.shape) < 0.05);
      const near = line ? input.junctions.filter((j) => j.line === line.id && len(sub(j.at, legs[1])) < input.junctionSpacing) : [];
      // Lined up with a street that comes from the other side, it is one junction.
      const mine = sub(legs[1], legs[0]);
      if (near.some((j) => !(len(sub(j.at, legs[1])) < SHARED.join && dot(sub(j.at, j.from), mine) < 0))) fee[side] = SHARED.close * cols[side].length;
    }
    return { t, ok, fee, given, fixed };
  };
  const set = (input.from ?? []).flatMap((f) => { const ts = f.block.outer.map(T), a = Math.min(...ts), b = Math.max(...ts); return [...(f.low === null ? [] : [a - w / 2 - SHARED.flush - f.low]), ...(f.high === null ? [] : [b + w / 2 + SHARED.flush + f.high])].map((t) => ({ t, a, b })); });
  if (set.some((x) => x.t <= lo || x.t >= hi)) return null;
  const exact = [
    ...set.map((x) => x.t), ...input.junctions.map((j) => T(j.at)), ...input.doors.map(T), ...ends, ...there.map((x) => x.t),
    ...(input.held?.spine === spine.id ? input.held.crossings.map((x) => T(x.at)) : []),
  ].filter((t) => t > lo && t < hi);
  const near = (t: number, l: readonly number[]) => l.some((v) => Math.abs(v - t) < 0.5);
  // Hard against each fixed block too, so a row beside one is not made shallow by where a step happens to fall.
  const flush = blocks.flatMap((b) => { const ts = b.outer.map(T); return [Math.min(...ts) - w / 2 - SHARED.flush, Math.max(...ts) + w / 2 + SHARED.flush]; }).filter((t) => t > lo && t < hi && !near(t, exact));
  const at = [...new Set([...exact, ...flush, ...Array.from({ length: Math.floor((hi - lo) / SHARED.step) }, (_, i) => lo + (i + 1) * SHARED.step).filter((t) => !near(t, exact) && !near(t, flush))])].sort((a, b) => a - b);
  const held = input.held?.spine === spine.id ? input.held.crossings.map((x) => T(x.at)) : [], size = [cols[0].length, cols[1].length];
  let places = at.map((t) => place(t, near(t, exact)));
  if (held.length) places = places.map((p) => (near(p.t, held) ? p : { ...p, fee: [p.fee[0] + SHARED.moved * size[0]!, p.fee[1] + SHARED.moved * size[1]!] }));
  for (const x of there) { const p = places.find((q) => Math.abs(q.t - x.t) < 0.5); if (!p) return null; p.given[x.side] = true; p.ok[x.side] = true; p.fee[x.side] = 0; }
  // A main street that stops on open land stops on a cross street.
  for (const e of ends) { const p = places.find((q) => Math.abs(q.t - e) < 0.5); if (p && p.ok[0] && p.ok[1]) p.given = [true, true]; }
  // A street set from a block runs on the side the block is on, or it is not this way at all.
  for (const x of set) {
    const p = places.find((q) => Math.abs(q.t - x.t) < 0.5), on = ([0, 1] as const).filter((side) => cols[side].some((c) => c.blocks.some(([q, r]) => q < x.b - 1 && r > x.a + 1)));
    if (!p || !on.length || on.some((side) => !p.ok[side])) return null;
    for (const side of on) p.given[side] = true;
  }
  // A crossing on record stays on each side where nothing is in its way.
  const kept = places.map((p) => { const h = near(p.t, held) ? input.held!.crossings.find((x) => Math.abs(T(x.at) - p.t) < 0.5) : undefined; return h ? { ...p, given: [p.given[0] || (p.ok[0] && h.sides !== 'right'), p.given[1] || (p.ok[1] && h.sides !== 'left')] as Place['given'] } : p; });
  let first = cheapest(kept, cols, w, row, input.junctionSpacing);
  if (held.length && !Number.isFinite(first.cost)) first = cheapest(places, cols, w, row, input.junctionSpacing);
  if (!Number.isFinite(first.cost)) return null;

  // Settle each place finely between its neighbours, those that line up with something left as they are.
  let stops = first.stops;
  const total = (x: readonly Stop[]) => [0, 1].reduce((sum, side) => {
    const own = [null, ...x.filter((q) => q.sides === 'both' || q.sides === (side ? 'right' : 'left')).map((q) => q.t), null];
    return sum + own.slice(1).reduce<number>((v, q, i) => v + sideCost(cols[side as 0 | 1], own[i]!, q, w, row), 0);
  }, 0);
  for (let step = SHARED.step / 2; step >= SHARED.fine; step /= 2) for (let again = true, round = 0; again && round < 20; round++) {
    again = false;
    for (let i = 0; i < stops.length; i++) {
      if (near(stops[i]!.t, exact)) continue;
      for (const by of [step, -step]) {
        const t = stops[i]!.t + by, p = place(t, false), q = stops[i]!.sides;
        if ((q !== 'right' && (!p.ok[0] || p.fee[0])) || (q !== 'left' && (!p.ok[1] || p.fee[1]))) continue;
        const next = stops.map((x, j) => (j === i ? { ...x, t } : x));
        if (next.some((x, j) => j > 0 && x.t - next[j - 1]!.t < input.junctionSpacing)) continue;
        if (total(next) < total(stops) - 1e-6) { stops = next; again = true; }
      }
    }
  }

  const out: Centreline[] = [], crossings: FrameCrossing[] = [], stub = (p: Pt, q: Pt) => len(sub(p, q)) < SHARED.stub * w;
  const is = (t: number, side: 0 | 1) => there.some((x) => x.side === side && Math.abs(x.t - t) < 0.5);
  for (const x of stops) {
    const left = x.sides !== 'right' ? reach(x.t, 0) : null, right = x.sides !== 'left' ? reach(x.t, 1) : null, on = (left ?? right)?.[0];
    if (!on) continue;
    crossings.push({ at: on, sides: x.sides });
    const l = left && !is(x.t, 0) && !stub(...left) ? left[1] : null, r = right && !is(x.t, 1) && !stub(...right) ? right[1] : null;
    // One street on each side, so either side can be drawn again without the other.
    if (l) out.push({ id: 'G', points: [l, on], roadClass: local.roadClass });
    if (r) out.push({ id: 'G', points: [on, r], roadClass: local.roadClass });
  }
  if (!out.length && !edges.length) return null;

  // The street along the site edge, joined to the streets round the neighbourhood at its ends.
  const elbow = Math.max(0, input.bendRadius - w / 2);
  for (const l of edges.flatMap((e) => splitBy(e, spine.shape))) {
    const pts = [...l], join = (e: Pt, from: Pt): Pt => {
      const v = sub(e, from), way = pt(v.x / len(v), v.y / len(v)), far = roads.flatMap((r) => (distToLine(e, r.shape) < r.width / 2 + w ? crossesAt(r.shape, e, way).filter((q) => q > -1e-6 && q < 2 * r.width) : []));
      return far.length ? go(e, way, Math.min(...far)) : e;
    };
    const closed = len(sub(pts[0]!, pts[pts.length - 1]!)) < 1e-6;
    if (!closed) { pts[0] = join(pts[0]!, pts[1]!); pts[pts.length - 1] = join(pts[pts.length - 1]!, pts[pts.length - 2]!); }
    // An end left short of a kept street is carried on to it.
    if (!closed) for (const first of [true, false]) {
      const e = first ? pts[0]! : pts[pts.length - 1]!, near = [...roads, ...input.inside, spine].map((x) => ({ x, at: nearestTo(x.shape, e) })).sort((p, q) => len(sub(p.at, e)) - len(sub(q.at, e)))[0];
      if (near && len(sub(near.at, e)) > 0.05 && len(sub(near.at, e)) <= near.x.width / 2 + 2 * w) { if (first) pts.unshift(near.at); else pts.push(near.at); }
    }
    const sharp = pts.slice(1, -1).some((q, i) => between(Math.atan2(q.y - pts[i]!.y, q.x - pts[i]!.x), Math.atan2(pts[i + 2]!.y - q.y, pts[i + 2]!.x - q.x)) > Math.PI / 4);
    out.push({ id: 'P', points: pts, roadClass: local.roadClass, ...(pts.length > 2 ? { corner: sharp ? elbow : local.minRadius, ...(sharp ? { bend: true } : {}) } : {}) });
  }

  if (input.only) for (let i = out.length - 1; i >= 0; i--) if (!pointInPolygon(alongAt(out[i]!.points), input.only.area)) out.splice(i, 1);

  // Streets that follow the main street, where the blocks beside it would be too long.
  const mine = out.filter((x) => x.id === 'G').map((x) => x.points);
  const skew = c.x * u.y - c.y * u.x, off = (q: Pt) => { const v = sub(q, o); return (v.x * u.y - v.y * u.x) / skew; };
  const besideIt = (input.from ?? []).flatMap((f) => {
    if ((f.near ?? null) === null && (f.far ?? null) === null) return [];
    const xs = f.block.outer.map(off), ts = f.block.outer.map(T), side = Math.min(...xs) >= 0 ? 1 as const : Math.max(...xs) <= 0 ? 0 as const : null;
    if (side === null) return [{ side: 0 as const, x: NaN, a: 0, b: 0 }];
    const d0 = Math.min(...xs.map(Math.abs)), d1 = Math.max(...xs.map(Math.abs)), clear = (w / 2 + SHARED.flush) / Math.abs(skew), at = { side, a: Math.min(...ts), b: Math.max(...ts) };
    return [...((f.near ?? null) === null ? [] : [{ ...at, x: d0 - clear - f.near! / Math.abs(skew) }]), ...((f.far ?? null) === null ? [] : [{ ...at, x: d1 + clear + f.far! / Math.abs(skew) }])];
  });
  // Too near the main street to be a street of its own, or a block that lies across it: not this way.
  if (besideIt.some((q) => shut[q.side] || !(q.x > spine.width / 2 + w))) return null;
  for (const q of besideIt) {
    const from = go(o, c, q.side ? q.x : -q.x), before = out.length;
    for (const [a, b] of spans(E, from, u)) {
      const marks = [a, ...mine.flatMap((l) => crossesAt(l, from, u)).filter((v) => v > a + 1 && v < b - 1).sort((v, z) => v - z), b];
      for (let j = 0; j + 1 < marks.length; j++) {
        if (marks[j]! * rate > q.b - 1 || marks[j + 1]! * rate < q.a + 1) continue;
        const p = go(from, u, marks[j]!), z = go(from, u, marks[j + 1]!);
        if (blocks.some((g) => totalArea(intersection(bufferLine([p, z], w / 2 - SHARED.flush), [g])) > SHARED.touch)) return null;
        out.push({ id: 'L', points: [p, z], roadClass: local.roadClass });
      }
    }
    if (out.length === before) return null;
  }
  for (const side of [0, 1] as const) {
    if (shut[side] || besideIt.some((q) => q.side === side)) continue;
    const wide = widest(E, o, u, c, side, [lo, hi], rate) - spine.width / 2;
    if (wide < SHARED.longer * input.blockLength) continue;
    const count = Math.max(2, Math.round(wide / input.blockLength));
    for (let i = 1; i < count; i++) {
      const x = spine.width / 2 + (i * wide) / count, from = go(o, c, side ? x : -x);
      for (const [a, b] of spans(E, from, u)) {
        // In pieces from one cross street to the next, without those a fixed block is in the way of.
        const marks = [a, ...mine.flatMap((l) => crossesAt(l, from, u)).filter((q) => q > a + 1 && q < b - 1).sort((p, q) => p - q), b];
        for (let j = 0; j + 1 < marks.length; j++) {
          const p = go(from, u, marks[j]!), q = go(from, u, marks[j + 1]!);
          if (blocks.some((z) => totalArea(intersection(bufferLine([p, q], w / 2 - SHARED.flush), [z])) > SHARED.touch)) continue;
          const last = out[out.length - 1];
          if (last?.id === 'L' && len(sub(last.points[1]!, p)) < 1e-6) last.points[1] = q; else out.push({ id: 'L', points: [p, q], roadClass: local.roadClass });
        }
      }
    }
  }
  // Pieces that stop on the row of a street round the neighbourhood run on to its middle.
  for (const x of out) if (x.id === 'L') for (const e of [0, 1]) {
    const q = x.points[e]!, v = sub(q, x.points[1 - e]!), way = pt(v.x / len(v), v.y / len(v));
    const far = roads.flatMap((r) => (distToLine(q, r.shape) < r.width / 2 + 0.2 ? crossesAt(r.shape, q, way).filter((z) => z > -1e-6 && z < 2 * r.width) : []));
    if (far.length) x.points[e] = go(q, way, Math.min(...far));
  }
  // Each way in on the site edge comes straight in to the nearest street.
  for (const door of input.doors) {
    const shapes = [spine.shape, ...out.map((x) => x.points)];
    if (shapes.some((l) => distToLine(door, l) < SHARED.join)) continue;
    const foot = shapes.map((l) => nearestTo(l, door)).sort((p, q) => len(sub(p, door)) - len(sub(q, door)))[0];
    if (foot && len(sub(foot, door)) <= 2 * k) out.push({ id: 'A', points: [door, foot], roadClass: local.roadClass });
  }
  return { centrelines: out, frame: { spine: spine.id, across, crossings }, waste: first.cost * SHARED.column };
}

/** A line carried straight on at both ends. */
export function runPast(l: readonly Pt[], by: number): Pt[] {
  const out = [...l], on = (e: Pt, from: Pt) => { const v = sub(e, from); return go(e, v, by / len(v)); };
  out[0] = on(l[0]!, l[1]!); out[out.length - 1] = on(l[l.length - 1]!, l[l.length - 2]!);
  return out;
}

/** The middle of a line, by length. */
function alongAt(l: readonly Pt[]): Pt {
  let left = lineLength(l) / 2;
  for (let i = 0; i + 1 < l.length; i++) { const v = sub(l[i + 1]!, l[i]!), d = len(v); if (d >= left && d > 0) return go(l[i]!, v, left / d); left -= d; }
  return l[l.length - 1]!;
}

/** A line cut wherever another crosses it. */
function splitBy(l: readonly Pt[], by: readonly Pt[]): Pt[][] {
  const out: Pt[][] = [[l[0]!]];
  for (let i = 0; i + 1 < l.length; i++) {
    const v = sub(l[i + 1]!, l[i]!), d = len(v);
    if (d < 1e-9) continue;
    const way = pt(v.x / d, v.y / d);
    for (const q of crossesAt(by, l[i]!, way).filter((x) => x > 0.01 && x < d - 0.01).sort((a, b) => a - b)) { const at = go(l[i]!, way, q); out[out.length - 1]!.push(at); out.push([at]); }
    out[out.length - 1]!.push(l[i + 1]!);
  }
  return out;
}

/** How far a fixed block is tried along the main street (m), in what steps, and the least land it must save to be worth asking about (m2). Search settings. */
const SLIDE = { most: 36, step: 6, saves: 1000 };
export interface Slide { ring: Polygon; /** Metres along the main street, and the land without lots it saves (m2, roughly). */ by: number; saves: number; /** Where it now has a rear lane beside it and would have none there. */ losesLane?: true }
/**
 * What would help most: one fixed block moved a little along the main street, so that streets on both sides of it line up
 * and rows fit whole. It is only worked out here. The person decides, and the block stays where it is until then.
 */
export function slideThatHelps(input: SharedGridInput, now: SharedGrid, mayMove: readonly boolean[], room: readonly Polygon[]): { index: number; slide: Slide; grid: SharedGrid } | null {
  const s = input.spine.shape, along = bearingOf(s), u = pt(Math.cos(along), Math.sin(along)), way = now.frame.across;
  const moved = (b: Polygon, by: number): Polygon => ({ outer: b.outer.map((q) => go(q, u, by)), holes: b.holes.map((h) => h.map((q) => go(q, u, by))) });
  const at = (i: number, by: number): number => {
    const b = moved(input.blocks[i]!, by), others = input.blocks.filter((_, j) => j !== i);
    if (totalArea(difference([b], [...room])) > totalArea(difference([input.blocks[i]!], [...room])) + 1 || totalArea(intersection([b], others)) > 1) return Infinity;
    return sharedGrids({ ...input, blocks: input.blocks.map((x, j) => (j === i ? b : x)), way })[0]?.waste ?? Infinity;
  };
  const { held: _h, only: _o, ...free } = input;
  const base = sharedGrids({ ...free, way })[0]?.waste;
  if (base === undefined) return null;
  let best: { index: number; by: number; waste: number } | null = null;
  input.blocks.forEach((_, i) => {
    if (!mayMove[i]) return;
    let own = { by: 0, waste: base };
    for (let d = SLIDE.step; d <= SLIDE.most; d += SLIDE.step) for (const by of [d, -d]) { const waste = at(i, by); if (waste < own.waste - 1) own = { by, waste }; }
    if (!own.by) return;
    for (const f of [3, 2, 1]) for (const by of [own.by + f, own.by - f]) { const waste = at(i, by); if (waste < own.waste - 1) own = { by, waste }; }
    if (base - own.waste >= SLIDE.saves && (!best || own.waste < best.waste)) best = { index: i, ...own };
  });
  const b = best as { index: number; by: number; waste: number } | null, grid = b && sharedGrids({ ...free, blocks: input.blocks.map((x, j) => (j === b.index ? moved(x, b.by) : x)), way })[0];
  return b && grid ? { grid, index: b.index, slide: { ring: moved(input.blocks[b.index]!, b.by), by: b.by, saves: base - b.waste } } : null;
}

const s0 = (l: readonly Pt[]) => l[0]!, s1 = (l: readonly Pt[]) => l[l.length - 1]!;

/** How far the land reaches from the main street on one side, at its middle value along it. */
function widest(E: Polygon, o: Pt, u: Pt, c: Pt, side: 0 | 1, [lo, hi]: [number, number], rate: number): number {
  const far: number[] = [];
  for (let t = lo + SHARED.column; t < hi; t += SHARED.column) {
    const at = go(o, u, t / rate), part = spans(E, at, c).find(([a, b]) => a <= SHARED.column && b >= -SHARED.column);
    if (part) far.push(side ? part[1] : -part[0]);
  }
  far.sort((a, b) => a - b);
  return far[far.length >> 1] ?? 0;
}

function nearestTo(line: readonly Pt[], p: Pt): Pt {
  let best = line[0]!, d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) { const x = closestOnSegment(p, line[i]!, line[i + 1]!); if (x.dist < d) { d = x.dist; best = x.pt; } }
  return best;
}

/** Depths of the rows between the streets of a grid, from what the caller lays lots at. */
export const rowDepths = (d: number, most: number, lanes?: { width: number; lotDepth: number; least: number; most: number }): SharedGridInput['row'] =>
  (lanes ? { target: lanes.lotDepth, least: lanes.least, most: lanes.most, lane: lanes.width } : { target: d, least: d * (1 - SEARCH.squeeze), most: Math.max(d * (1 + SEARCH.squeeze), most), lane: 0 });
