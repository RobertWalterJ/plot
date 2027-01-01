/**
 * Rear lanes in a street block with a fixed block in it (SPEC section 7.5). A lane down the middle would run into the
 * fixed block, so the lanes here run beside it, or a lot's depth behind a street, from a street to a street or into one
 * another. The set that gives the most land in lots backing onto a lane, for the least land left with no lot, is kept.
 *
 * A lane beside a fixed block has lots on one side and the block on the other. That is the one place a lane may: along the
 * edge of the site it would be a road with homes on one side only. Pure functions. Lot depths, skew and length come from the
 * lane defaults; the values in NET are search settings.
 */
import { shareDepth } from './lotSize.ts';
import { bounds, bufferLine, closestOnSegment, difference, intersection, offset, pointInPolygon, polygonArea, pt, totalArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';

export const NET = {
  /** Shortest edge a lane is laid along, and the land read at this spacing (m). */
  edge: 15, cell: 4, step: 2,
  /** Land in a lot with its garage at the street, against 1 for a lot on a lane, and the shortest stretch of street such lots are counted on (m): less makes one or two odd lots. */
  street: 0.6, run: 35,
  /** The same where street layouts are compared. */
  either: 0.9,
  /** What a square metre no lot can use counts against a street layout. Not against a set of lanes: a lane would then be laid just to cover such land. */
  unused: 0.5,
  /** The same where lanes are tried again for land the first try left: near a rule, so it outweighs depth past the wanted one. */
  trapped: 3,
  /** Land left by the first try before there is a second (m2), and the least of it the second has to use. */
  left: 200,
  /** A lane must give at least this much more (m2 of lot land), so no lane is laid for next to nothing. */
  gain: 60,
  /** What a square metre of lane costs, against a square metre of lot land: a lane that no home needs is left out. */
  lane: 0.4,
  /** What reaching a park is worth, once for each park (m2 of lot land), and how much of the lane runs beside it (m). */
  park: 200, beside: 20,
  /** Most lanes in one block (a corner counts as two), and how many part-made sets are followed. */
  lanes: 4, beam: 5,
  /** Two lanes side by side are at least this far apart (m): nearer, one of them serves nothing. */
  apart: 30,
  /** A piece smaller than this (m2) is left out when asking whether a lane leaves land no lot can use. */
  scrap: 50,
  /** Past a corner between two roads outside, a lane carries on behind the last homes and stops this far short of the road (m). */
  short: 3,
  /** Two lines this alike are one (radians, m). */
  alike: 0.02, near: 0.5,
  /** How near an edge lies to a street or lane to be on it (m). */
  touch: 0.05,
} as const;

export interface LaneNetInput {
  /** The land of the block left for lots. */
  block: Polygon;
  row: readonly Polygon[];
  /** Roads outside the site that homes face: a lot there needs a lane behind it, and no lane opens onto the road. */
  outside?: readonly Polygon[];
  width: number;
  /** Blocks in it or beside it that lanes may run along. */
  fixed: readonly { polygon: Polygon; park: boolean }[];
  /** Depths of a lot on a lane, and the least depth of one with its garage at the street. */
  depth: { least: number; target: number; most: number; street: number };
  /** Shortest lane, and the furthest from square it may meet a street (degrees). */
  length: number; skew: number;
  /** Lanes open onto streets only and never onto another lane. A lane may still turn a corner. */
  streetsOnly?: boolean;
  /** Read the land on both sides of a lane: what no row can use counts against it, and depth past the wanted one earns nothing (SPEC 26.5). Without it a lane is scored by the lots it serves alone. */
  whole?: boolean;
  /** Lanes that leave land between them and a fixed block are tried again where rows run as deep as it takes to reach them (SPEC 27.A2): off where a person fixed a greatest depth. */
  reach?: boolean;
  /** In that second try (`reachAll`). */
  deep?: boolean;
  /** The most lanes. */
  lanes?: number;
}
export interface NetLane { centreline: [Pt, Pt]; strip: Polygon; band: Polygon[] }

type Edge = [Pt, Pt];
interface State { pieces: Polygon[]; lanes: NetLane[]; score: number }

const len = (v: Pt) => Math.hypot(v.x, v.y);
const edgesOf = (ps: readonly Polygon[]): Edge[] => ps.flatMap((p) => [p.outer, ...p.holes].flatMap((r: Ring) => r.map((a, i): Edge => [a, r[(i + 1) % r.length]!])));
const on = (p: Pt, es: readonly Edge[]) => es.some(([a, b]) => closestOnSegment(p, a, b).dist < NET.touch);

/** The first edge a ray meets, and how far off. */
function hits(es: readonly Edge[], p: Pt, d: Pt): { t: number; e: Edge } | null {
  let best: { t: number; e: Edge } | null = null;
  for (const e of es) {
    const v = pt(e[1].x - e[0].x, e[1].y - e[0].y), w = pt(e[0].x - p.x, e[0].y - p.y), den = d.x * v.y - d.y * v.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = (w.x * v.y - w.y * v.x) / den, s = (w.x * d.y - w.y * d.x) / den;
    if (t > 1e-6 && s >= -1e-9 && s <= 1 + 1e-9 && (!best || t < best.t)) best = { t, e };
  }
  return best;
}

/** Lines lanes could follow: beside each fixed block, and a lot's depth behind each street. */
function linesOf(input: LaneNetInput, street: readonly Edge[]): { p: Pt; d: Pt }[] {
  const out: { p: Pt; d: Pt }[] = [], w = input.width, own = edgesOf([input.block]);
  const add = ([a, b]: Edge, by: number) => {
    const l = len(pt(b.x - a.x, b.y - a.y));
    if (l < NET.edge) return;
    const d = pt((b.x - a.x) / l, (b.y - a.y) / l), p = pt((a.x + b.x) / 2 - d.y * by, (a.y + b.y) / 2 + d.x * by);
    if (!out.some((o) => Math.abs(o.d.x * d.y - o.d.y * d.x) < NET.alike && Math.abs((p.x - o.p.x) * o.d.y - (p.y - o.p.y) * o.d.x) < NET.near)) out.push({ p, d });
  };
  // A ring runs counter-clockwise, so its own land is on the left and the land beside it on the right.
  for (const f of input.fixed) for (const e of edgesOf([{ outer: f.polygon.outer, holes: [] }])) add(e, -w / 2);
  const all = [...street, ...edgesOf(input.outside ?? [])];
  for (const e of edgesOf([input.block])) if (on(pt((e[0].x + e[1].x) / 2, (e[0].y + e[1].y) / 2), all)) {
    for (const depth of [input.depth.target, input.depth.least, input.depth.most]) add(e, depth + w / 2);
    // Rows on both sides of a lane as deep as each other, each the same share past the depth it wants.
    if (input.deep) { const l = len(pt(e[1].x - e[0].x, e[1].y - e[0].y)), n = pt(-(e[1].y - e[0].y) / l, (e[1].x - e[0].x) / l), hit = l < NET.edge ? null : hits(own, pt((e[0].x + e[1].x) / 2 + n.x * 1e-3, (e[0].y + e[1].y) / 2 + n.y * 1e-3), n), row = { least: input.depth.least, preferred: input.depth.target }, s = hit && shareDepth(hit.t - w, [row, row]); if (s) add(e, s.depths[0]! + w / 2); }
  }
  return out;
}

/** The lanes one line gives in a piece of land: each stretch that opens on a street or a lane at both ends, across its whole width. */
function lanesOn(piece: Polygon, { p, d }: { p: Pt; d: Pt }, open: readonly Edge[], input: LaneNetInput): { a: Pt; b: Pt }[] {
  const own = edgesOf([piece]), half = input.width / 2 - NET.touch / 2, n = pt(-d.y, d.x), square = Math.cos((input.skew * Math.PI) / 180), box = bounds(piece.outer), far = 2 * len(pt(box.maxX - box.minX, box.maxY - box.minY)) + len(pt(p.x - box.minX, p.y - box.minY));
  const cuts = (by: number): [number, number][] => {
    const at: number[] = [], o = pt(p.x + n.x * by - d.x * far, p.y + n.y * by - d.y * far);
    for (const [a, b] of own) {
      const da = d.x * (a.y - o.y) - d.y * (a.x - o.x), db = d.x * (b.y - o.y) - d.y * (b.x - o.x);
      if ((da > 0) !== (db > 0)) { const s = da / (da - db); at.push((a.x + (b.x - a.x) * s - o.x) * d.x + (a.y + (b.y - a.y) * s - o.y) * d.y - far); }
    }
    at.sort((x, y) => x - y);
    return at.flatMap((x, i): [number, number][] => (i % 2 === 0 && at[i + 1] !== undefined && at[i + 1]! - x > 1e-6 ? [[x, at[i + 1]!]] : []));
  };
  const mid = cuts(0), sides = [cuts(half), cuts(-half)], out: { a: Pt; b: Pt }[] = [], slack = input.width * Math.tan((input.skew * Math.PI) / 180);
  for (const [s, e] of mid) {
    if (e - s < input.length) continue;
    const both = sides.map((l) => l.find(([x, y]) => Math.abs(x - s) <= slack && Math.abs(y - e) <= slack));
    if (both.some((x) => !x)) continue;
    const at = (t: number, by: number) => pt(p.x + d.x * t + n.x * by, p.y + d.y * t + n.y * by);
    if (![at(s, 0), at(e, 0), at(both[0]![0], half), at(both[0]![1], half), at(both[1]![0], -half), at(both[1]![1], -half)].every((q) => on(q, open))) continue;
    const skewed = [s, e].some((t) => own.some(([a, b]) => { const v = pt(b.x - a.x, b.y - a.y), l = len(v); return l > 1 && closestOnSegment(at(t, 0), a, b).dist < 1e-3 && Math.abs(d.x * v.y - d.y * v.x) / l < square; }));
    if (!skewed) out.push({ a: at(s, 0), b: at(e, 0) });
  }
  return out;
}

/** Lot land in one piece (m2): each reading runs in from the street to what is behind, and land counts once, at its best use. */
function served(piece: Polygon, lane: readonly Edge[], street: readonly Edge[], input: LaneNetInput, atStreet: number = NET.street, upTo = input.depth.most): { value: number; land: number; past: number } {
  const { least, target, street: own } = input.depth, most = input.deep ? Infinity : input.depth.most, away = edgesOf(input.outside ?? []);
  let sum = 0, land = 0, past = 0;
  const es = edgesOf([piece]), got = new Map<string, { v: number; at: Pt }>();
  for (const [a, b] of es) {
    const l = len(pt(b.x - a.x, b.y - a.y)), mid = pt((a.x + b.x) / 2, (a.y + b.y) / 2), out = on(mid, away);
    if (l < NET.cell || !(out || on(mid, street))) continue;
    const d = pt((b.x - a.x) / l, (b.y - a.y) / l), n = pt(-d.y, d.x);
    const read: { p: Pt; room: number; value: number }[] = [];
    for (let t = NET.step / 2; t < l; t += NET.step) {
      const p = pt(a.x + d.x * t, a.y + d.y * t), hit = hits(es, pt(p.x + n.x * 1e-3, p.y + n.y * 1e-3), n);
      if (!hit) continue;
      const end = pt(p.x + n.x * hit.t, p.y + n.y * hit.t), back = on(end, lane) ? 'lane' : on(end, street) ? 'street' : 'other';
      const room = back === 'street' && hit.t >= 2 * own ? hit.t / 2 : hit.t, value = back === 'lane' && room >= least && room <= most + NET.touch ? 1 : room >= own && !out ? atStreet : 0;
      read.push({ p, room, value });
    }
    const few = read.filter((r) => r.value === atStreet).length * NET.step < NET.run;
    for (const { p, room, value } of read) if (value === 1 || (value && !few)) { if (room > target) past += (NET.step * (room - target) ** 2) / target; for (let s = NET.step / 2; s < (input.deep ? room : Math.min(room, upTo)); s += NET.step) {
      const i = Math.floor((p.x + n.x * s) / NET.cell), j = Math.floor((p.y + n.y * s) / NET.cell), k = `${i},${j}`;
      // Land past the wanted depth is used, and earns nothing.
      const v = s < upTo ? value : 1e-6;
      if (v > (got.get(k)?.v ?? 0)) got.set(k, { v, at: pt((i + 0.5) * NET.cell, (j + 0.5) * NET.cell) });
    } }
  }
  // A cell counts for the piece its middle is in, so its edges do not count for more than they are.
  for (const c of got.values()) if (pointInPolygon(c.at, piece)) { sum += c.v * NET.cell ** 2; land += NET.cell ** 2; }
  return { value: sum, land, past };
}

/** Lot land in the pieces, less what the lanes cost, with a little more where a lane reaches a park. */
function worth(pieces: readonly Polygon[], lanes: readonly NetLane[], street: readonly Edge[], input: LaneNetInput, atStreet?: number, upTo?: number): number {
  const lane = edgesOf(lanes.map((l) => l.strip));
  let sum = pieces.reduce((x, p) => x + served(p, lane, street, input, atStreet, upTo).value, 0);
  sum -= NET.lane * lanes.reduce((x, l) => x + polygonArea(l.strip), 0);
  for (const f of input.fixed) if (f.park && lanes.some((l) => beside(l, f.polygon, input.width) >= NET.beside)) sum += NET.park;
  return sum;
}

/** Length of a lane that runs along a block (m). */
export function beside(l: Pick<NetLane, 'centreline'>, block: Polygon, width: number): number {
  const [a, b] = l.centreline, long = len(pt(b.x - a.x, b.y - a.y)), es = edgesOf([block]), n = Math.max(1, Math.round(long / NET.step));
  let c = 0;
  for (let i = 0; i < n; i++) { const q = pt(a.x + ((b.x - a.x) * (i + 0.5)) / n, a.y + ((b.y - a.y) * (i + 0.5)) / n); if (es.some(([x, y]) => closestOnSegment(q, x, y).dist < width / 2 + 1)) c++; }
  return (c * long) / n;
}

/** The lanes of a street block round what is fixed in it, or none where they would not be worth their land. */
export function laneNetwork(input: LaneNetInput): NetLane[] {
  const s = search(input); if (!input.reach) return s.lanes;
  const row = near(input), deep = { ...input, deep: true }, left = (x: State) => unusedIn(x.pieces, x.lanes, row, deep); if (left(s) < NET.left) return s.lanes;
  const again = search({ ...deep, lanes: Math.max(1, s.lanes.length) }); return left(again) < left(s) - NET.left ? again.lanes : s.lanes;
}
/** Land no row reaches (m2). */
const unusedIn = (pieces: readonly Polygon[], lanes: readonly NetLane[], street: readonly Edge[], input: LaneNetInput): number => { const lane = edgesOf(lanes.map((l) => l.strip)); return pieces.reduce((x, p) => x + Math.max(0, polygonArea(p) - served(p, lane, street, input).land), 0); };
/** What a set of lanes is worth where no land may be left: lots up to the depth they want, less what the depth past it costs (lotSize.ts) and, far more, what land no row reaches does. */
function reachWorth(pieces: readonly Polygon[], lanes: readonly NetLane[], street: readonly Edge[], input: LaneNetInput): number {
  const lane = edgesOf(lanes.map((l) => l.strip)); return worth(pieces, lanes, street, input, NET.street, input.depth.target) - pieces.reduce((x, p) => x + served(p, lane, street, input).past, 0) - NET.trapped * unusedIn(pieces, lanes, street, input);
}
/**
 * What a street block is worth with its best lanes (m2 of lot land, less what no lot can use). For comparing street
 * layouts, where a home counts nearly the same with its garage at the street, and land past the depth a lot wants adds no home.
 */
export function laneValue(input: LaneNetInput): number {
  const s = search(input);
  return wholeWorth(s.pieces, s.lanes, near(input), input);
}
function wholeWorth(pieces: readonly Polygon[], lanes: readonly NetLane[], street: readonly Edge[], input: LaneNetInput): number {
  const lane = edgesOf(lanes.map((l) => l.strip));
  const unused = pieces.reduce((x, p) => x + Math.max(0, polygonArea(p) - served(p, lane, street, input).land), 0);
  return worth(pieces, lanes, street, input, NET.either, input.depth.target) - NET.unused * unused;
}

/** Two lanes that meet at a corner inside a piece, each open at its other end. */
function cornersIn(s: State, lines: readonly { p: Pt; d: Pt }[], open: readonly Edge[], input: LaneNetInput): Omit<State, 'score'>[] {
  const w = input.width, out: Omit<State, 'score'>[] = [], square = Math.cos((input.skew * Math.PI) / 180);
  if (s.lanes.length + 2 > (input.lanes ?? NET.lanes)) return out;
  const away = edgesOf(input.outside ?? []);
  s.pieces.forEach((piece, i) => {
    const own = edgesOf([piece]);
    lines.forEach((one, m) => { for (const two of lines.slice(m + 1)) {
      const den = one.d.x * two.d.y - one.d.y * two.d.x;
      if (Math.abs(den) < square) continue;
      const v = pt(two.p.x - one.p.x, two.p.y - one.p.y), t = (v.x * two.d.y - v.y * two.d.x) / den, x = pt(one.p.x + one.d.x * t, one.p.y + one.d.y * t);
      if (!pointInPolygon(x, piece)) continue;
      // From the corner out to a street or a lane, square enough to it and open over the whole width.
      const arms = (d: Pt) => [d, pt(-d.x, -d.y)].flatMap((u) => {
        const h = hits(own, x, u);
        if (!h || h.t < input.length) return [];
        const e = pt(h.e[1].x - h.e[0].x, h.e[1].y - h.e[0].y), l = len(e), c = Math.abs(u.x * e.y - u.y * e.x) / l, at = pt(x.x + u.x * h.t, x.y + u.y * h.t), along = pt((e.x / l) * (w / 2 / c), (e.y / l) * (w / 2 / c));
        return c >= square && [at, pt(at.x + along.x, at.y + along.y), pt(at.x - along.x, at.y - along.y)].every((q) => on(q, open)) ? [{ u, at }] : [];
      });
      for (const [l, o] of [[one, two], [two, one]] as const) for (const a of arms(l.d)) for (const b of arms(o.d)) for (const runsOn of [false, true]) {
        // The first lane fills the corner, or carries on past it behind the last homes; the second starts at its side.
        const sin = Math.abs(a.u.x * b.u.y - a.u.y * b.u.x), past = (w / 2) * ((1 + Math.abs(a.u.x * b.u.x + a.u.y * b.u.y)) / sin), wall = runsOn ? hits(own, x, pt(-a.u.x, -a.u.y)) : null, beyond = wall ? wall.t - NET.short : past;
        if (runsOn && !(wall && on(pt(x.x - a.u.x * wall.t, x.y - a.u.y * wall.t), away))) continue;
        if (runsOn && (beyond < past + NET.cell || beyond > input.depth.most + w)) continue;
        const end = pt(x.x - a.u.x * beyond, x.y - a.u.y * beyond), start = pt(x.x + b.u.x * (w / 2 / sin), x.y + b.u.y * (w / 2 / sin));
        const first = bufferLine([end, pt(a.at.x + a.u.x * w, a.at.y + a.u.y * w)], w / 2), second = bufferLine([x, pt(b.at.x + b.u.x * w, b.at.y + b.u.y * w)], w / 2);
        const strip = intersection([piece], first), other = difference(intersection([piece], second), first).filter((p) => polygonArea(p) > NET.touch);
        if (strip.length !== 1 || other.length !== 1 || strip[0]!.holes.length || other[0]!.holes.length) continue;
        const cut = difference([piece], [...first, ...second]).filter((p) => polygonArea(p) > 1e-6);
        if (cut.length !== 2) continue;
        const lanes: NetLane[] = [...s.lanes, { centreline: [end, a.at], strip: strip[0]!, band: first }, { centreline: [start, b.at], strip: other[0]!, band: second }];
        out.push({ pieces: [...s.pieces.slice(0, i), ...cut, ...s.pieces.slice(i + 1)], lanes });
      }
    } });
  });
  return out;
}

/** The street edges round a block. Street land drawn as a hair along a road outside is not a street there. */
function near(input: LaneNetInput): Edge[] {
  const box = bounds(input.block.outer), away = edgesOf(input.outside ?? []);
  return edgesOf(input.row).filter(([a, b]) => Math.min(a.x, b.x) < box.maxX + 1 && Math.max(a.x, b.x) > box.minX - 1 && Math.min(a.y, b.y) < box.maxY + 1 && Math.max(a.y, b.y) > box.minY - 1 && !(away.length && on(pt((a.x + b.x) / 2, (a.y + b.y) / 2), away)));
}

function search(input: LaneNetInput): State {
  const row = near(input), read = (pieces: readonly Polygon[], lanes: readonly NetLane[]) => (input.deep ? reachWorth(pieces, lanes, row, input) : input.whole ? wholeWorth(pieces, lanes, row, input) : worth(pieces, lanes, row, input));
  const lines = linesOf(input, row), first: State = { pieces: [input.block], lanes: [], score: read([input.block], []) };
  let best = first, beam = [first];
  for (let n = 0; n < (input.lanes ?? NET.lanes) && beam.length; n++) {
    const next: State[] = [];
    for (const s of beam) {
      const open = input.streetsOnly ? row : [...row, ...edgesOf(s.lanes.map((l) => l.strip))];
      // A lane that turns a corner, as two lanes: behind homes that face two roads outside, neither end can run on.
      if (input.outside?.length) for (const turn of cornersIn(s, lines, open, input)) next.push({ ...turn, score: read(turn.pieces, turn.lanes) });
      for (const line of lines) s.pieces.forEach((piece, i) => {
        for (const { a, b } of lanesOn(piece, line, open, input)) {
          if (s.lanes.some(({ centreline: [p, q] }) => { const l = len(pt(q.x - p.x, q.y - p.y)), across = Math.abs(((q.x - p.x) * line.d.y - (q.y - p.y) * line.d.x) / l); return across < 0.2 && closestOnSegment(pt((a.x + b.x) / 2, (a.y + b.y) / 2), p, q).dist < NET.apart; })) continue;
          const w = input.width, band = bufferLine([pt(a.x - line.d.x * w, a.y - line.d.y * w), pt(b.x + line.d.x * w, b.y + line.d.y * w)], w / 2), strip = intersection([piece], band);
          if (strip.length !== 1 || strip[0]!.holes.length) continue;
          const cut = difference([piece], band).filter((p) => polygonArea(p) > 1e-6), pieces = [...s.pieces.slice(0, i), ...cut, ...s.pieces.slice(i + 1)], lanes = [...s.lanes, { centreline: [a, b] as [Pt, Pt], strip: strip[0]!, band }];
          // A lane has lots on both sides, or lots on one and a fixed block on the other: never a strip nothing can use.
          const edges = edgesOf(lanes.map((l) => l.strip));
          if (cut.some((p) => polygonArea(p) > NET.scrap && !input.fixed.some((f) => totalArea(intersection(offset([f.polygon], 2 * NET.touch), [p])) > NET.touch) && served(p, edges, row, input).land === 0)) continue;
          next.push({ pieces, lanes, score: read(pieces, lanes) });
        }
      });
    }
    // The same lanes in another order are one set.
    const seen = new Set<string>();
    beam = next.sort((x, y) => y.score - x.score).filter((s) => { const k = s.score.toFixed(2); return seen.has(k) ? false : (seen.add(k), true); }).slice(0, NET.beam);
    const top = beam[0];
    if (top && top.score > best.score + NET.gain * (top.lanes.length - best.lanes.length)) best = top;
  }
  return best;
}
