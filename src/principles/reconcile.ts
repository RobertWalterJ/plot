/**
 * Streets, blocks and lot rows fitted to one another once all of them are down (SPEC 6.23). Streets, development blocks
 * and kept land are each placed for good reasons of their own, and what is left between two of them may then be too thin
 * for a row of lots, or too deep for lots to reach. This looks at each such piece and at the generated streets that bound
 * it, and tries what a person would: slide a stretch of street, with the edge of a generated block that stands on it; take
 * out a stretch nobody needs; or run a street through land too deep. A change stands only where it leaves less land without
 * a use, takes nothing from the land that has one, and breaks none of the conditions below.
 *
 * Never moved: streets and blocks the person fixed, kept land, ways in, and the site edge.
 * Never made worse: how streets meet, dead ends and corners with no curve, streets over blocks or kept land, block length, and what the caller holds.
 *
 * Pure functions. The values in RECONCILE are search settings, not standards.
 */
import { bounds, bufferLine, closestOnSegment, difference, intersection, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, rotatePt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { badMeetings, type BadMeeting } from './streetMeetings.ts';
import { alongLine, distToLine, SEARCH } from './curvilinear.ts';

export const RECONCILE = {
  /** A piece without a use smaller than this is left to the lots around it (m2). */
  piece: 150,
  /** A change must leave this much less land without a use, and put this much more in rows of lots (m2): paving a leftover is no gain. */
  gain: 150,
  /** Changes made at most, one after the other. */
  rounds: 10,
  /** Streets that end this near another meet it, and one that ends this near the site edge leaves the site (m). */
  join: 1.5,
  /** The shallowest row worth keeping, as a share of the design depth: a little under the shallowest the layouts themselves use. */
  shallow: 0.75,
  /** The furthest a stretch slides, in lot depths: further than that is another layout, not a fitted one. */
  slide: 0.6,
  /** Two streets that only meet each other, end to end, turn no sharper than this (degrees) without a curve. */
  turn: 20,
  /** The shortest stretch of street that is slid (m). */
  stretch: 25,
  /** The shortest straight a street keeps after a slide (m). */
  straight: 8,
  /** Stretches turning less than this (sine) are in line. */
  line: 0.02,
  /** How near to a right-of-way a block's edge stands on it (m). */
  edge: 1,
  /** Rights-of-way may gain this much over a block or kept land, from rounding (m2). */
  over: 0.5,
  /** Distances and areas closer than this are the same (m, m2). */
  same: 1e-6,
} as const;

export interface FitStreet { id: string; points: readonly Pt[]; roadClass: string; corner?: number; width: number; culDeSac?: boolean; /** Never changed. */ fixed?: boolean }
export interface FitBlock { polygon: Polygon; /** Never changed. */ fixed?: boolean; least: number; most: number }

export interface ReconcileInput {
  site: Polygon;
  streets: readonly FitStreet[];
  blocks: readonly FitBlock[];
  /** Land no street or lot takes: kept land, natural features, reserved land. */
  shut: readonly Polygon[];
  /** The depth lots are designed to, and the most one may be (m). */
  lotDepth: number;
  maxLotDepth: number;
  /** Ways in that stay where they are. */
  pinned: readonly Pt[];
  /** Every way in stays where it is, as where streets outside meet it. */
  pinAll?: boolean;
  /** The longest a block of land between streets may be (m). */
  between: number;
  minAngle: number;
  /** The street added through land too deep. */
  local: { roadClass: string; width: number };
  /** Anything else a layout is held to, each on its own. A lower number is better; none of them ever rises. */
  held?: (streets: readonly FitStreet[]) => readonly number[];
}

export interface Change { kind: 'moved' | 'removed' | 'added'; /** The street, as it was numbered. */ id: string; /** How far it moved (m). */ by: number; at: Pt; /** Land that gained a use (m2). */ saves: number }
export interface Reconciled { streets: FitStreet[]; blocks: FitBlock[]; changes: Change[]; /** Land without a use before and after (m2). */ waste: [number, number] }

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const plus = (a: Pt, u: Pt, k: number) => pt(a.x + u.x * k, a.y + u.y * k);
const unit = (v: Pt) => { const n = Math.hypot(v.x, v.y) || 1; return pt(v.x / n, v.y / n); };
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const shapes = new WeakMap<FitStreet, Pt[]>(), rights = new WeakMap<FitStreet, Polygon[]>();
const shapeOf = (s: FitStreet) => { let l = shapes.get(s); if (!l) shapes.set(s, (l = filletPolyline([...s.points], s.corner ?? 0))); return l; };
const rightOf = (s: FitStreet) => { let l = rights.get(s); if (!l) rights.set(s, (l = bufferLine(shapeOf(s), s.width / 2))); return l; };
const looped = (s: FitStreet) => s.points.length > 3 && far(s.points[0]!, s.points[s.points.length - 1]!) < RECONCILE.same;

/** Where the line through `a` along `u` meets a line, nearest to `a`, forward or back. */
function onto(line: readonly Pt[], a: Pt, u: Pt): number | null {
  let best: number | null = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const v = sub(line[i + 1]!, line[i]!), den = cross(u, v);
    if (Math.abs(den) < 1e-9 * Math.hypot(v.x, v.y)) continue;
    const w = sub(line[i]!, a), t = cross(w, v) / den, k = cross(w, u) / den;
    if (k >= -1e-9 && k <= 1 + 1e-9 && (best === null || Math.abs(t) < Math.abs(best))) best = t;
  }
  return best;
}

interface Piece { polygon: Polygon; area: number }
interface State { streets: FitStreet[]; blocks: FitBlock[]; pieces: Piece[]; waste: number; /** Land in rows of lots at about the design depth (m2). */ rows: number; bad: number; /** Where streets meet badly, and which. */ meet: BadMeeting[]; loose: number; over: number; long: number; held: readonly number[]; cells: Polygon[] }

/**
 * The land no row of lots can use: what is thinner than the shallowest row between streets, blocks, kept land and the site
 * edge, and what lies further from every street than a lot may be deep.
 */
export function landWithoutUse(q: Pick<ReconcileInput, 'site' | 'shut' | 'lotDepth' | 'maxLotDepth'>, streets: readonly FitStreet[], blocks: readonly FitBlock[]): { cells: Polygon[]; pieces: Piece[]; rows: number } {
  const row = union(streets.flatMap(rightOf)), cells = difference([q.site], [...row, ...q.shut]), free = difference(cells, blocks.map((b) => b.polygon));
  const half = (q.lotDepth * RECONCILE.shallow) / 2;
  const thin = free.flatMap((p) => difference([p], offset(offset([p], -half), half + 0.01)));
  const deep = difference(free, offset(row, q.maxLotDepth));
  const pieces = union([...thin, ...deep]).map((p) => ({ polygon: p, area: polygonArea(p) })).filter((p) => p.area >= RECONCILE.piece);
  // Land in rows at about the depth lots are designed to. Deeper land may be used, but it holds no more homes.
  const rows = totalArea(intersection(difference(free, thin), offset(row, Math.min(q.maxLotDepth, q.lotDepth * (1 + SEARCH.squeeze)))));
  return { cells, pieces, rows };
}

/** The longer side of a cell, along its own longest edge. */
function lengthOf(p: Polygon): number {
  let a = 0, most = 0;
  p.outer.forEach((v, i) => { const w = p.outer[(i + 1) % p.outer.length]!, n = far(v, w); if (n > most) { most = n; a = Math.atan2(w.y - v.y, w.x - v.x); } });
  const b = bounds(p.outer.map((v) => rotatePt(v, -a)));
  return Math.max(b.maxX - b.minX, b.maxY - b.minY);
}

function stateOf(q: ReconcileInput, streets: FitStreet[], blocks: FitBlock[]): State {
  const { cells, pieces, rows } = landWithoutUse(q, streets, blocks), waste = pieces.reduce((s, p) => s + p.area, 0), row = streets.flatMap(rightOf);
  const meet = badMeetings(streets.map((s) => ({ id: s.id, points: s.points, shape: shapeOf(s), width: s.width })), q.minAngle);
  let loose = 0;
  for (const s of streets) if (!s.fixed) [s.points[0]!, s.points[s.points.length - 1]!].forEach((e, i) => { if (!(i && s.culDeSac) && !looped(s) && !atEdge(q, e) && (!streets.some((o) => o !== s && distToLine(e, shapeOf(o)) < RECONCILE.join) || kinked(streets, s, i))) loose++; });
  return {
    streets, blocks, pieces, waste, rows, cells, loose,
    bad: meet.length, meet,
    over: totalArea(intersection(union(row), [...q.shut, ...blocks.map((b) => b.polygon)])),
    long: cells.filter((c) => !touchesEdge(q, c)).reduce((s, c) => s + Math.max(0, lengthOf(c) - q.between), 0),
    held: q.held?.(streets) ?? [],
  };
}
/** Does an end of a street meet only the end of one other, at a corner with no curve? */
function kinked(streets: readonly FitStreet[], s: FitStreet, last: number): boolean {
  const P = s.points, e = P[last ? P.length - 1 : 0]!, meet = streets.filter((o) => o !== s && distToLine(e, shapeOf(o)) < RECONCILE.join);
  if (meet.length !== 1) return false;
  const Q = meet[0]!.points, k = [0, Q.length - 1].find((i) => far(Q[i]!, e) < RECONCILE.join);
  if (k === undefined) return false;
  const u = unit(sub(e, P[last ? P.length - 2 : 1]!)), v = unit(sub(Q[k ? k - 1 : 1]!, e));
  return Math.abs(Math.atan2(cross(u, v), dot(u, v))) > (RECONCILE.turn * Math.PI) / 180;
}
const atEdge = (q: ReconcileInput, e: Pt) => distToLine(e, [...q.site.outer, q.site.outer[0]!]) < RECONCILE.join;
const touchesEdge = (q: ReconcileInput, c: Polygon) => c.outer.some((v) => distToLine(v, [...q.site.outer, q.site.outer[0]!]) < RECONCILE.join);

/** Is the second layout allowed, given the first? These are conditions, not costs. */
const allowed = (was: State, now: State) => now.bad <= was.bad && now.loose <= was.loose && now.over <= was.over + RECONCILE.over && now.long <= was.long + RECONCILE.same && now.held.every((x, i) => x <= was.held[i]! + RECONCILE.same);

/** The straight run a stretch belongs to: the stretches in line with it, on the same street or on one that carries on from its end. */
function runOf(at: State, si: number, k: number): { i: number; k: number }[] {
  const out = [{ i: si, k }], s0 = at.streets[si]!, u = unit(sub(s0.points[k + 1]!, s0.points[k]!));
  const inLine = (a: Pt, b: Pt) => Math.abs(cross(u, unit(sub(b, a)))) < RECONCILE.line;
  for (let x = 0; x < out.length; x++) {
    const { i, k: j } = out[x]!, s = at.streets[i]!, n = s.points.length;
    const add = (i: number, k: number) => { const t = at.streets[i]!; if (!out.some((y) => y.i === i && y.k === k) && inLine(t.points[k]!, t.points[k + 1]!)) out.push({ i, k }); };
    if (j > 0) add(i, j - 1); else if (looped(s)) add(i, n - 2);
    if (j + 2 < n) add(i, j + 1); else if (looped(s)) add(i, 0);
    if (!looped(s)) for (const e of [...(j === 0 ? [s.points[0]!] : []), ...(j === n - 2 ? [s.points[n - 1]!] : [])]) at.streets.forEach((o, y) => { if (o === s || looped(o)) return; if (far(o.points[0]!, e) < RECONCILE.join) add(y, 0); if (far(o.points[o.points.length - 1]!, e) < RECONCILE.join) add(y, o.points.length - 2); });
  }
  return out;
}

/** The streets with one straight run slid sideways, and everything that stands on it brought along. Null where it cannot be. */
function slid(q: ReconcileInput, at: State, run: readonly { i: number; k: number }[], by: number): { streets: FitStreet[]; blocks: FitBlock[] } | null {
  if (run.some((x) => at.streets[x.i]!.fixed)) return null;
  const s = at.streets[run[0]!.i]!, a = s.points[run[0]!.k]!, b = s.points[run[0]!.k + 1]!, u = unit(sub(b, a)), side = pt(-u.y, u.x), A = plus(a, side, by);
  const pts = at.streets.map((o) => [...o.points]), moving = (i: number, k: number) => run.some((x) => x.i === i && x.k === k), done = at.streets.map((o) => o.points.map(() => false));
  const put = (i: number, k: number, p: Pt) => { pts[i]![k] = p; done[i]![k] = true; if (looped(at.streets[i]!)) { const n = pts[i]!.length; if (k === 0) { pts[i]![n - 1] = p; done[i]![n - 1] = true; } if (k === n - 1) { pts[i]![0] = p; done[i]![0] = true; } } };
  // A corner slides along the street's own next stretch.
  const corner = (o: Pt, v: Pt): Pt | null => { const w = sub(v, o), den = cross(u, w); return Math.abs(den) < 0.05 * Math.hypot(w.x, w.y) ? null : plus(A, u, cross(sub(o, A), w) / den); };
  for (const x of run) for (const e of [x.k, x.k + 1]) {
    if (done[x.i]![e]) continue;
    const o = at.streets[x.i]!, n = o.points.length, loop = looped(o), v = o.points[e]!, on = plus(v, side, by);
    const other = e === x.k ? (x.k > 0 ? x.k - 1 : loop ? n - 2 : -1) : x.k + 2 < n ? x.k + 1 : loop ? 0 : -1;
    if (other >= 0) {
      if (moving(x.i, other)) { put(x.i, e, on); continue; }
      const back = o.points[e === x.k ? other : other + 1]!, p = corner(back, v);
      if (!p || dot(sub(p, back), sub(v, back)) <= 0) return null;
      put(x.i, e, p);
      continue;
    }
    if (e && o.culDeSac) { put(x.i, e, on); continue; }
    // The end of a street: carried on by the next stretch of the run, turning a corner with one other, on the site edge, or on a street it meets.
    const tips = at.streets.flatMap((t, i) => (t === o || looped(t) ? [] : [0, t.points.length - 1].filter((k) => far(t.points[k]!, v) < RECONCILE.join).map((k) => ({ i, k }))));
    const carried = tips.filter((t) => moving(t.i, t.k ? t.k - 1 : 0)), rest = tips.filter((t) => !carried.includes(t));
    const hosts = at.streets.filter((t, i) => i !== x.i && !tips.some((y) => y.i === i) && distToLine(v, shapeOf(t)) < RECONCILE.join);
    if (carried.length) { if (hosts.length) return null; put(x.i, e, on); continue; }
    if (rest.length > 1 || hosts.length > 1 || (rest.length && hosts.length)) return null;
    if (rest.length) {
      const t = rest[0]!, h = at.streets[t.i]!, back = h.points[t.k ? t.k - 1 : 1]!, p = h.fixed || h.culDeSac ? null : corner(back, v);
      if (!p || dot(sub(p, back), sub(v, back)) <= 0) return null;
      put(x.i, e, p); put(t.i, t.k, p);
      continue;
    }
    if (!hosts.length && (!atEdge(q, v) || q.pinAll || q.pinned.some((p) => far(p, v) < o.width))) return null;
    const t = onto(hosts.length ? shapeOf(hosts[0]!) : [...q.site.outer, q.site.outer[0]!], on, u);
    if (t === null || Math.abs(t) > 2 * Math.abs(by) + RECONCILE.join) return null;
    put(x.i, e, plus(on, u, t));
  }
  const old = run.map((x) => { const l = at.streets[x.i]!.points; return [l[x.k]!, l[x.k + 1]!]; }), touched = new Set(run.map((x) => x.i));
  for (const x of run) { const l = pts[x.i]!, w = at.streets[x.i]!.points; if (dot(unit(sub(w[x.k + 1]!, w[x.k]!)), sub(l[x.k + 1]!, l[x.k]!)) < RECONCILE.straight) return null; }
  const streets: FitStreet[] = at.streets.map((o, i) => (done[i]!.some(Boolean) ? { ...o, points: pts[i]! } : o)), lines = [...touched].map((i) => shapeOf(streets[i]!)), was = [...touched].map((i) => shapeOf(at.streets[i]!));
  for (let i = 0; i < streets.length; i++) {
    const o = at.streets[i]!;
    if (touched.has(i) || looped(o)) continue;
    for (const e of [0, o.points.length - 1]) {
      const v = o.points[e]!, back = o.points[e ? e - 1 : 1]!;
      if (done[i]![e] || (e && o.culDeSac)) continue;
      const w = was.findIndex((l) => distToLine(v, l) < RECONCILE.join);
      if (w < 0 || lines.some((l) => distToLine(v, l) < RECONCILE.same)) continue;
      if (o.fixed) { if (lines.every((l) => distToLine(v, l) >= RECONCILE.join)) return null; continue; }
      const d = unit(sub(v, back)), t = lines.map((l) => onto(l, v, d)).filter((x): x is number => x !== null).sort((x, y) => Math.abs(x) - Math.abs(y))[0];
      if (t === undefined || Math.abs(t) > 3 * Math.abs(by) || far(v, back) + t < RECONCILE.straight) return null;
      const now = [...streets[i]!.points];
      now[e] = plus(v, d, t);
      streets[i] = { ...streets[i]!, points: now };
    }
  }
  if (streets.some((o, i) => o !== at.streets[i] && curves(o) > curves(at.streets[i]!) + RECONCILE.same)) return null;
  // A generated block that stands on the stretch keeps standing on it, within the size it may be.
  const blocks: FitBlock[] = [];
  for (const x of at.blocks) {
    const on = (p: Pt) => { const w = sub(p, a), t = dot(w, u); return old.some(([a, b], i) => Math.abs(Math.abs(dot(w, side)) - at.streets[run[i]!.i]!.width / 2) < RECONCILE.edge && t > Math.min(...[a!, b!].map((c) => dot(sub(c, s.points[run[0]!.k]!), u))) - RECONCILE.edge && t < Math.max(...[a!, b!].map((c) => dot(sub(c, s.points[run[0]!.k]!), u))) + RECONCILE.edge); };
    if (x.fixed || x.polygon.outer.filter(on).length < 2) { blocks.push(x); continue; }
    const p = polygon(x.polygon.outer.map((v) => (on(v) ? plus(v, side, by) : v)), x.polygon.holes), area = polygonArea(p);
    if (area < x.least || area > x.most) blocks.push(x); else blocks.push({ ...x, polygon: p });
  }
  return { streets, blocks };
}

/** How far a street's corners fall short of the room their curves need (m). */
function curves(s: FitStreet): number {
  if (!s.corner) return 0;
  const need = s.points.map((p, i) => { const a = s.points[i - 1], b = s.points[i + 1]; if (!a || !b) return 0; const u = unit(sub(p, a)), v = unit(sub(b, p)); return s.corner! * Math.tan(Math.abs(Math.atan2(cross(u, v), dot(u, v))) / 2); });
  return s.points.slice(1).reduce((t, p, i) => t + Math.max(0, need[i]! + need[i + 1]! - far(p, s.points[i]!)), 0);
}

/** The streets without the stretch of one between two of its junctions, or null where that parts the network or a way in. */
function without(q: ReconcileInput, at: State, si: number, near: Pt): FitStreet[] | null {
  const s = at.streets[si]!;
  if (looped(s) || s.culDeSac) return null;
  const line = shapeOf(s), here = station(line, near), [lo, hi] = stretchAt(at.streets, si, here);
  if (!(hi > lo) || (lo < RECONCILE.join && atEdge(q, s.points[0]!)) || (hi > lineLength(line) - RECONCILE.join && atEdge(q, s.points[s.points.length - 1]!))) return null;
  const all = pieceOut(at.streets, si, near);
  return !all || parts(all) > parts(at.streets) ? null : all;
}

/** Where the stretch of a street round a point starts and ends, between its junctions (m along it). */
function stretchAt(streets: readonly FitStreet[], si: number, here: number): [number, number] {
  const line = shapeOf(streets[si]!), stops = [0, lineLength(line)];
  streets.forEach((o, i) => { if (i !== si) stops.push(...nodes(line, shapeOf(o))); });
  return [Math.max(0, ...stops.filter((x) => x <= here + RECONCILE.same)), Math.min(lineLength(line), ...stops.filter((x) => x > here + RECONCILE.same))];
}

/** The streets with that stretch taken out. */
function pieceOut(streets: readonly FitStreet[], si: number, near: Pt): FitStreet[] | null {
  const s = streets[si]!, line = shapeOf(s), total = lineLength(line), [lo, hi] = stretchAt(streets, si, station(line, near));
  if (!(hi > lo)) return null;
  // The rest of the street keeps its own corners, up to where the stretch began.
  const left: FitStreet[] = [], corners = s.points.map((p) => ({ p, d: station(line, p) }));
  if (lo > RECONCILE.straight) left.push({ ...s, points: [...corners.filter((c) => c.d < lo - RECONCILE.join).map((c) => c.p), alongLine(line, lo).at] });
  if (hi < total - RECONCILE.straight) left.push({ ...s, id: left.length ? `${s.id}b` : s.id, points: [alongLine(line, hi).at, ...corners.filter((c) => c.d > hi + RECONCILE.join).map((c) => c.p)] });
  return [...streets.slice(0, si), ...left, ...streets.slice(si + 1)];
}

/**
 * The streets without any stretch of a generated one that runs over a block the person fixed. Such a street is never part
 * of a layout, so the stretch goes even where nothing takes its place, and the caller says so.
 */
export function clearOfBlocks(streets: readonly FitStreet[], fixed: readonly Polygon[]): { streets: FitStreet[]; cut: Pt[] } {
  let all = [...streets];
  const cut: Pt[] = [];
  const over = (s: FitStreet) => intersection(rightOf(s), [...fixed]).filter((p) => polygonArea(p) > RECONCILE.over);
  for (let n = 0; n < streets.length * 4; n++) {
    const si = all.findIndex((s) => !s.fixed && over(s).length);
    if (si < 0) break;
    const at = middleOf(over(all[si]!)[0]!), left = pieceOut(all, si, at);
    cut.push(at);
    all = left ?? all.filter((_, i) => i !== si);
  }
  return { streets: all, cut };
}

/** How far along a line the nearest point to `p` is (m). */
function station(line: readonly Pt[], p: Pt): number {
  let run = 0, best = Infinity, at = 0;
  for (let i = 0; i + 1 < line.length; i++) { const c = closestOnSegment(p, line[i]!, line[i + 1]!); if (c.dist < best) { best = c.dist; at = run + far(line[i]!, c.pt); } run += far(line[i]!, line[i + 1]!); }
  return at;
}

/** Where another street meets a line, as distances along it (m). */
function nodes(line: readonly Pt[], o: readonly Pt[]): number[] {
  const out = [o[0]!, o[o.length - 1]!].filter((e) => distToLine(e, line) < RECONCILE.join).map((e) => station(line, e));
  for (const e of [line[0]!, line[line.length - 1]!]) if (distToLine(e, o) < RECONCILE.join) out.push(station(line, e));
  for (let i = 0; i + 1 < line.length; i++) for (let j = 0; j + 1 < o.length; j++) {
    const v = sub(line[i + 1]!, line[i]!), w = sub(o[j + 1]!, o[j]!), den = cross(v, w);
    if (Math.abs(den) < 1e-9) continue;
    const d = sub(o[j]!, line[i]!), t = cross(d, w) / den, k = cross(d, v) / den;
    if (t >= 0 && t <= 1 && k >= 0 && k <= 1) out.push(station(line, plus(line[i]!, v, t)));
  }
  return out;
}

/** In how many separate parts the streets are. */
function parts(streets: readonly FitStreet[]): number {
  const of = streets.map((_, i) => i), root = (i: number): number => (of[i] === i ? i : (of[i] = root(of[i]!)));
  streets.forEach((a, i) => { for (let j = i + 1; j < streets.length; j++) if (root(i) !== root(j) && nodes(shapeOf(a), shapeOf(streets[j]!)).length) of[root(i)] = root(j); });
  return streets.filter((_, i) => root(i) === i).length;
}

/** Streets straight through a cell by way of a point, from the street on one side to the street on the other. */
function through(q: ReconcileInput, at: State, cell: Polygon, mid: Pt): FitStreet[] {
  const edges = cell.outer.map((v, i) => ({ v, w: cell.outer[(i + 1) % cell.outer.length]! })).sort((x, y) => far(y.v, y.w) - far(x.v, x.w));
  const turns: number[] = [];
  for (const e of edges.slice(0, 4)) for (const t of [0, Math.PI / 2]) { const a = (Math.atan2(e.w.y - e.v.y, e.w.x - e.v.x) + t + 2 * Math.PI) % Math.PI; if (!turns.some((x) => Math.min(Math.abs(x - a), Math.PI - Math.abs(x - a)) < 0.05)) turns.push(a); }
  const lines = at.streets.map(shapeOf), out: FitStreet[] = [];
  for (const a of turns) {
    const u = pt(Math.cos(a), Math.sin(a)), ends = [1, -1].map((way) => { let best = Infinity; for (const l of lines) { for (let i = 0; i + 1 < l.length; i++) { const v = sub(l[i + 1]!, l[i]!), d = pt(u.x * way, u.y * way), den = cross(d, v); if (Math.abs(den) < 1e-9) continue; const w = sub(l[i]!, mid), t = cross(w, v) / den, k = cross(w, d) / den; if (t > 0 && k >= 0 && k <= 1 && t < best) best = t; } } return best * way; });
    if (!ends.every(Number.isFinite)) continue;
    out.push({ id: `+${out.length}`, points: [plus(mid, u, ends[1]!), plus(mid, u, ends[0]!)], roadClass: q.local.roadClass, width: q.local.width });
  }
  return out;
}

/** Streets and generated blocks fitted to one another, one change at a time, the one that saves the most land first. */
export function reconcile(q: ReconcileInput): Reconciled {
  let now = stateOf(q, [...q.streets], [...q.blocks]);
  const first = now.waste, changes: Change[] = [];
  for (let round = 0; round < RECONCILE.rounds && (now.pieces.length || now.bad); round++) {
    const found: { s: State; c: Change }[] = [];
    // A new street frees more land than it takes: deeper lots can use up what is only a little too deep.
    const consider = (streets: FitStreet[], blocks: FitBlock[], c: Omit<Change, 'saves'>, least: number = RECONCILE.gain) => {
      const s = stateOf(q, streets, blocks), saves = now.waste - s.waste, mends = s.bad < now.bad && saves >= -RECONCILE.same && s.rows >= now.rows - RECONCILE.same;
      if ((!mends && (saves < least || s.rows < now.rows + RECONCILE.gain)) || !allowed(now, s)) return;
      found.push({ s, c: { ...c, saves } });
    };
    // Streets that meet badly: the stretches either side of the place are slid a little or taken out, where that takes no land from the rows.
    for (const m of now.meet) for (const id of m.ids) {
      const si = now.streets.findIndex((s) => s.id === id), s = now.streets[si];
      if (!s || s.fixed) continue;
      const line = shapeOf(s), here = station(line, m.at);
      for (const d of [0, -s.width, s.width]) { const to = alongLine(line, Math.min(lineLength(line), Math.max(0, here + d))).at, less = without(q, now, si, to); if (less) consider(less, now.blocks, { kind: 'removed', id, by: 0, at: to }); }
      s.points.slice(1).forEach((b, k) => {
        const a = s.points[k]!;
        if (closestOnSegment(m.at, a, b).dist > s.width * 2 || far(a, b) < RECONCILE.straight) return;
        const run = runOf(now, si, k);
        for (const part of [0.25, 0.5, 0.75, 1]) for (const way of [1, -1]) { const by = Math.round(part * s.width * 10) / 10, x = slid(q, now, run, way * by); if (x) consider(x.streets, x.blocks, { kind: 'moved', id, by, at: m.at }); }
      });
    }
    for (const p of now.pieces) {
      const near = offset([p.polygon], RECONCILE.edge);
      const c = middleOf(p.polygon), cell = now.cells.find((x) => totalArea(intersection([x], [p.polygon])) > p.area / 2);
      const wide = (2 * p.area) / Math.max(1, lineLength([...p.polygon.outer, p.polygon.outer[0]!]));
      const seen = new Set<string>();
      now.streets.forEach((s, si) => {
        if (s.fixed || !totalArea(intersection(rightOf(s), offset(near, RECONCILE.edge)))) return;
        s.points.slice(1).forEach((b, k) => {
          const a = s.points[k]!;
          if (far(a, b) < RECONCILE.stretch || !totalArea(intersection(bufferLine([a, b], s.width / 2), near))) return;
          const run = runOf(now, si, k), key = run.map((x) => `${x.i}/${x.k}`).sort().join();
          if (seen.has(key)) return;
          seen.add(key);
          const full = [q.lotDepth, q.lotDepth * RECONCILE.shallow + 0.1];
          for (const by of new Set([...full.map((d) => d - wide), wide, ...full, q.lotDepth / 2, q.lotDepth / 4].filter((d) => d > 0.5 && d <= RECONCILE.slide * q.lotDepth).map((d) => Math.round(d * 10) / 10))) for (const way of [1, -1]) {
            const x = slid(q, now, run, way * by);
            if (x) consider(x.streets, x.blocks, { kind: 'moved', id: s.id, by, at: pt((a.x + b.x) / 2, (a.y + b.y) / 2) });
          }
        });
        const line = shapeOf(s), to = alongLine(line, station(line, c)).at, less = without(q, now, si, to);
        if (less) consider(less, now.blocks, { kind: 'removed', id: s.id, by: 0, at: to });
      });
      if (cell && pointInPolygon(c, cell)) for (const s of through(q, now, cell, c)) consider([...now.streets, { ...s, id: `R${changes.length}` }], now.blocks, { kind: 'added', id: `R${changes.length}`, by: 0, at: c }, totalArea(rightOf(s)));
    }
    found.sort((a, b) => a.s.bad - b.s.bad || (Math.abs(b.s.rows - a.s.rows) > RECONCILE.same ? b.s.rows - a.s.rows : 0));
    const got = found[0];
    if (!got) break;
    now = got.s;
    changes.push(got.c);
  }
  return { streets: now.streets, blocks: now.blocks, changes, waste: [first, now.waste] };
}

/** A point well inside a piece: its middle, or the nearest of its own points to it where that lies outside. */
function middleOf(p: Polygon): Pt {
  const b = bounds(p.outer), m = pt((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  if (pointInPolygon(m, p)) return m;
  let best = p.outer[0]!, d = Infinity;
  p.outer.forEach((v, i) => { const w = closestOnSegment(m, v, p.outer[(i + 1) % p.outer.length]!); if (w.dist < d) { d = w.dist; best = w.pt; } });
  return best;
}
