/**
 * What runs beside land kept open (SPEC 6.17): the backs and sides of lots, a street, or a public path. The person
 * chooses edge by edge. With no choice the street style decides, as it does everywhere else, and no edge is said to need
 * a street or a path.
 *
 * - `street`: every style runs its outermost street one row of lots in from the edge of its land. For the streets alone
 *   that land is read one row deeper along the edge, so the street comes out beside it, in the way of the style. A layout
 *   that then touches the kept land is not used, so this can fail, and the caller says so.
 * - `path`: a walkway on the side to be built on, never on the kept land itself.
 *
 * Pure functions.
 */
import { bufferLine, difference, intersection, lineLength, offset, pointInPolygon, polygon, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { distToLine } from './curvilinear.ts';
import { badMeetings } from './streetMeetings.ts';
import { sideMiddle, siteSides } from './siteEdges.ts';

export type LandEdgeUse = 'street' | 'path';
/** A choice for one edge of kept land: the edge nearest the point. */
export interface LandEdgeChoice { at: Pt; use: LandEdgeUse }

/** Drawing settings. None is a planning standard. */
export const LAND_EDGE = {
  /** Shorter edges are not offered on their own (m). */
  least: 30,
  /** Bends under this are smoothed before the edges are read (m), and an edge this near the site edge has nothing beside it (m). */
  smooth: 1, border: 2,
  /** How often an edge is read, and how far out from it (m). */
  step: 2, probe: 1,
  /** A street or path counts as beside the edge up to this far from it (m). */
  beside: 3,
  /** A choice belongs to an edge this near it (m). */
  near: 5,
  /** Overlap with the kept land that is only rounding (m2). */
  touch: 0.5,
  /** How far into the kept land the streets read, as shares of a row of lots: the first that suits is used. */
  deeper: [1, 0.9, 0.8],
} as const;

export interface LandEdge {
  /** Corner to corner, with the kept land on the left. */
  line: Pt[];
  length: number;
  at: Pt;
  /** Which way it looks out from the kept land: degrees clockwise from north. */
  bearing: number;
}

const go = (p: Pt, v: Pt, d: number) => pt(p.x + v.x * d, p.y + v.y * d);
const ringArea = (r: readonly Pt[]) => r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]!; return s + a.x * b.y - b.x * a.y; }, 0) / 2;

/** Points every step along a line, each with the way out from the land on its left. */
function along(line: readonly Pt[]): { at: Pt; out: Pt }[] {
  const n = Math.max(1, Math.round(lineLength(line) / LAND_EDGE.step)), each = lineLength(line) / n, res: { at: Pt; out: Pt }[] = [];
  let k = 0.5, done = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(l > 0)) continue;
    const u = pt((b.x - a.x) / l, (b.y - a.y) / l);
    for (; k * each <= done + l && k < n; k++) res.push({ at: go(a, u, k * each - done), out: pt(u.y, -u.x) });
    done += l;
  }
  return res;
}

/** The edges of kept land with room beside them inside the site, longest first. */
export function landEdges(site: readonly Pt[], land: readonly Polygon[]): LandEdge[] {
  if (site.length < 3 || !land.length) return [];
  const border = [...site, site[0]!], s = LAND_EDGE.smooth, all = [polygon([...site])];
  const whole = offset(offset(intersection(union([...land]), all), s), -s), out: LandEdge[] = [];
  for (const p of whole) for (const side of siteSides(ringArea(p.outer) > 0 ? p.outer : [...p.outer].reverse())) {
    // Only the stretches off the site edge.
    let run: Pt[] = [];
    const close = () => {
      const length = lineLength(run);
      if (length >= LAND_EDGE.least) { const at = sideMiddle(run), o = along(run), m = o[o.length >> 1]!.out; out.push({ line: run, length, at, bearing: ((Math.atan2(m.x, m.y) * 180) / Math.PI + 360) % 360 }); }
      run = [];
    };
    const free = (q: Pt) => distToLine(q, border) > LAND_EDGE.border && pointInPolygon(q, all[0]!);
    side.forEach((q, i) => {
      const before = side[i - 1];
      if (before) {
        // Where the side comes to the site edge partway along.
        const n = Math.max(1, Math.ceil(Math.hypot(q.x - before.x, q.y - before.y) / LAND_EDGE.step));
        for (let k = 1; k < n; k++) { const m = pt(before.x + ((q.x - before.x) * k) / n, before.y + ((q.y - before.y) * k) / n); if (free(m)) { if (!run.length) run.push(m); else if (run.length > 1 && straight(run[run.length - 2]!, run[run.length - 1]!, m)) run[run.length - 1] = m; else run.push(m); } else close(); }
      }
      if (!free(q)) return close();
      if (run.length > 1 && straight(run[run.length - 2]!, run[run.length - 1]!, q)) run[run.length - 1] = q; else run.push(q);
    });
    close();
  }
  return out.sort((a, b) => b.length - a.length || a.at.x - b.at.x || a.at.y - b.at.y);
}
const straight = (a: Pt, b: Pt, c: Pt) => distToLine(b, [a, c]) < 1e-3;

export const sanitiseLandEdges = (raw: unknown): LandEdgeChoice[] => (Array.isArray(raw) ? raw : []).flatMap((e: Partial<LandEdgeChoice> | null) => (e?.at && Number.isFinite(e.at.x) && Number.isFinite(e.at.y) && (e.use === 'street' || e.use === 'path') ? [{ at: pt(e.at.x, e.at.y), use: e.use }] : []));

const edgeOf = (edges: readonly LandEdge[], c: LandEdgeChoice) => edges.map((e, i) => ({ i, d: distToLine(c.at, e.line) })).filter((x) => x.d <= LAND_EDGE.near).sort((a, b) => a.d - b.d)[0]?.i ?? -1;
/** The choice made for each edge, null where the style decides. The latest choice for an edge counts. */
export function landEdgeUses(edges: readonly LandEdge[], choices: readonly LandEdgeChoice[] = []): (LandEdgeUse | null)[] {
  const out: (LandEdgeUse | null)[] = edges.map(() => null);
  for (const c of choices) { const i = edgeOf(edges, c); if (i >= 0) out[i] = c.use; }
  return out;
}
/** The choices with one edge changed. One whose edge is gone, because the land changed, goes with it. */
export const chooseLandEdge = (edges: readonly LandEdge[], choices: readonly LandEdgeChoice[], edge: number, use: LandEdgeUse | null): LandEdgeChoice[] =>
  landEdgeUses(edges, choices).flatMap((had, i) => { const now = i === edge ? use : had; return now ? [{ at: edges[i]!.at, use: now }] : []; });

/** A public path beside an edge: its middle line, and its land on the side to be built on. */
export function pathBeside(site: readonly Pt[], land: readonly Polygon[], edge: LandEdge, width: number): { line: Pt[]; polygon: Polygon[] } {
  const strip = intersection(difference(bufferLine(edge.line, width), [...land]), [polygon([...site])]).sort((a, b) => totalArea([b]) - totalArea([a])).slice(0, 1), o = along(edge.line);
  const line = o.filter((q, i) => i === 0 || i === o.length - 1 || Math.abs(q.out.x - o[i - 1]!.out.x) + Math.abs(q.out.y - o[i - 1]!.out.y) > 1e-6).map((q) => go(q.at, q.out, width / 2)).filter((q) => strip.some((p) => pointInPolygon(q, p)));
  return { line: line.length > 1 ? line : [], polygon: strip };
}

export interface LaidStreet { points: Pt[]; roadClass: string; corner?: number; culDeSac?: boolean; bend?: boolean; /** Its own width, where it has one (m). */ width?: number }
const shapeOf = (s: LaidStreet) => filletPolyline([...s.points], s.corner ?? 0);

/** What stands beside an edge, as shares of its length. Rear and side yards are lots that touch it; the rest is other land, such as a park or a block. */
export interface EdgeMix { street: number; path: number; lots: number; other: number }
export function edgeMix(edge: LandEdge, row: readonly Polygon[], paths: readonly Polygon[], lots: readonly Polygon[]): EdgeMix {
  const near = (ps: readonly Polygon[]) => { const strip = bufferLine(edge.line, LAND_EDGE.beside); return ps.length ? intersection([...ps], strip) : []; }, r = near(row), w = near(paths), l = near(lots), at = along(edge.line), n = { street: 0, path: 0, lots: 0, other: 0 };
  const within = (ps: readonly Polygon[], q: { at: Pt; out: Pt }) => [LAND_EDGE.probe, LAND_EDGE.beside - 0.1].some((d) => { const m = go(q.at, q.out, d); return ps.some((p) => pointInPolygon(m, p)); });
  for (const q of at) n[within(w, q) ? 'path' : within(r, q) ? 'street' : within(l, q) ? 'lots' : 'other'] += 1 / at.length;
  return n;
}

export interface BesideInput {
  site: readonly Pt[];
  /** Land no street may enter. */
  shut: readonly Polygon[];
  /** Blocks that stay where they are: a street added beside an edge does not cross them. */
  blocks?: readonly Polygon[];
  /** Streets that stay as they are: the new one can meet them, and never moves them. */
  fixed: readonly LaidStreet[];
  local: { roadClass: string; width: number };
  widthOf: (roadClass: string) => number;
  lotDepth: number;
  /** Outside radius of a turning circle, and of the street line at a right-angle bend (m). */
  bulb: number; bend: number;
  junctionSpacing: number;
  minAngle: number;
}
const LAID = {
  /** Farthest a street beside an edge runs on to meet the next one, in rows of lots. */
  reach: 3,
  /** How far off the edge the street stands, where a bend would otherwise cut across the land (m): the least that is clear. */
  off: [0, 1, 2],
  /** Share of the edges asked for that has to have the street before a layout counts, and a difference that matters (shares). */
  enough: 0.5, more: 0.1,
} as const;

/** How far along a ray it first meets a line, and null where it does not. */
function meets(from: Pt, dir: Pt, line: readonly Pt[]): number | null {
  let best: number | null = null;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, ex = line[i]!.x - a.x, ey = line[i]!.y - a.y, den = dir.x * ey - dir.y * ex;
    if (Math.abs(den) < 1e-9) continue;
    const wx = a.x - from.x, wy = a.y - from.y, t = (wx * ey - wy * ex) / den, k = (wx * dir.y - wy * dir.x) / den;
    if (t > 1e-6 && k >= -1e-9 && k <= 1 + 1e-9 && (best === null || t < best)) best = t;
  }
  return best;
}

/**
 * The same streets with one more beside an edge, joined to them at both ends, or null where that cannot be done without a
 * bad meeting or a street on land it must stay off. Streets that stop short at the edge run on to meet it.
 */
export function streetBeside(edge: LandEdge, laid: readonly LaidStreet[], q: BesideInput): LaidStreet[] | null {
  const w = q.local.width, all = [polygon([...q.site])], bad = (ls: readonly LaidStreet[]) => badMeetings([...q.fixed, ...ls].map((l, i) => ({ id: String(i), points: l.points, shape: shapeOf(l), width: l.width ?? q.widthOf(l.roadClass) })), q.minAngle).length, was = bad(laid);
  const clear = (l: LaidStreet) => { const row = bufferLine(shapeOf(l), (l.width ?? q.widthOf(l.roadClass)) / 2); return totalArea(intersection(row, [...q.shut, ...(q.blocks ?? [])])) <= LAND_EDGE.touch && totalArea(difference(row, all)) <= LAND_EDGE.touch; };
  for (const off of LAID.off) {
    const o = along(edge.line), pts = o.filter((x, i) => i === 0 || i === o.length - 1 || Math.abs(x.out.x - o[i - 1]!.out.x) + Math.abs(x.out.y - o[i - 1]!.out.y) > 1e-6).map((x) => go(x.at, x.out, w / 2 + off));
    if (pts.length < 2) return null;
    const outs = [o[0]!.out, o[o.length - 1]!.out], u0 = way(pts[1]!, pts[0]!), u1 = way(pts[pts.length - 2]!, pts[pts.length - 1]!);
    // Streets that stop at the land, or cross the new street on their way to it, end on it.
    const line = [go(pts[0]!, u0, LAND_EDGE.step), ...pts.slice(1, -1), go(pts[pts.length - 1]!, u1, LAND_EDGE.step)];
    const rest = laid.map((s): LaidStreet => {
      let r = s;
      for (const last of [true, false]) {
        const p = last ? [...r.points] : [...r.points].reverse(), e = p[p.length - 1]!, d = way(p[p.length - 2]!, e);
        if ([...q.fixed, ...laid].some((x) => x !== s && distToLine(e, shapeOf(x)) < 1) || distToLine(e, [...q.site, q.site[0]!]) < 1) continue;
        const ahead = meets(e, d, line), back = meets(e, pt(-d.x, -d.y), line), room = q.lotDepth + (s.culDeSac ? q.bulb : 0);
        const by = ahead !== null && ahead <= room ? ahead : back !== null && back <= w + q.bulb && back < Math.hypot(e.x - p[p.length - 2]!.x, e.y - p[p.length - 2]!.y) ? -back : null;
        if (by === null) continue;
        p[p.length - 1] = go(e, d, by);
        const { culDeSac: _, ...plain } = r;
        r = { ...plain, points: last ? p : p.reverse() };
      }
      return r;
    });
    const shapes = [...q.fixed, ...rest].map(shapeOf), most = LAID.reach * q.lotDepth;
    /** Ways to join one end of the line: at a street that already meets it near there, straight on, or by a turn away from the land. */
    const joins = (at: Pt, u: Pt, out: Pt): { cut: number; to: Pt[]; long: number }[] => {
      const found: { cut: number; to: Pt[]; long: number }[] = [], inner = pt(-u.x, -u.y);
      for (const s of shapes) {
        const t = meets(go(at, u, 1), inner, s);
        if (t !== null && t - 1 <= q.lotDepth) found.push({ cut: Math.max(0, t - 1), to: [go(at, inner, t - 1)], long: 0 });
        const f = meets(at, u, s);
        if (f !== null && f <= most) found.push({ cut: 0, to: [go(at, u, f)], long: f });
        for (const cut of [0, w / 2, q.lotDepth + w / 2]) { const from = go(at, inner, cut), f2 = meets(from, out, s); if (f2 !== null && f2 <= most) found.push({ cut, to: [from, go(from, out, f2)], long: f2 + cut }); }
      }
      return found.sort((a, b) => a.long - b.long).slice(0, 8);
    };
    const length = lineLength(pts), a = joins(pts[0]!, u0, outs[0]!), b = joins(pts[pts.length - 1]!, u1, outs[1]!);
    const pairs = a.flatMap((x) => b.map((y) => ({ x, y, long: x.long + y.long }))).filter(({ x, y }) => x.cut + y.cut < length / 2 && Math.hypot(x.to[x.to.length - 1]!.x - y.to[y.to.length - 1]!.x, x.to[x.to.length - 1]!.y - y.to[y.to.length - 1]!.y) >= q.junctionSpacing).sort((m, n) => m.long - n.long).slice(0, 12);
    for (const { x, y } of pairs) {
      const mid = pts.slice(1, -1), points = [...[...x.to].reverse(), ...(x.to.length === 1 && x.cut === 0 && x.long > 0 ? [pts[0]!] : []), ...mid, ...(y.to.length === 1 && y.cut === 0 && y.long > 0 ? [pts[pts.length - 1]!] : []), ...y.to].filter((p, i, l) => i === 0 || Math.hypot(p.x - l[i - 1]!.x, p.y - l[i - 1]!.y) > 0.01);
      const add: LaidStreet = { points, roadClass: q.local.roadClass, ...(q.bend > w / 2 ? { corner: q.bend - w / 2, ...(x.to.length > 1 || y.to.length > 1 ? { bend: true } : {}) } : {}) }, now = [...rest, add];
      if (clear(add) && rest.every((s, i) => s === laid[i] || clear(s)) && bad(now) <= was) return now;
    }
  }
  return null;
}
const way = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return pt((b.x - a.x) / l, (b.y - a.y) / l); };

/**
 * Lay streets with some edges of the kept land to have a street beside them. `lay` gets the land streets are to stay off.
 * Two ways are tried: the land read deeper, so the style's own outer street comes out beside it, and one more street run
 * along the edge. Of the layouts that reach enough of those edges, the one with the most street beside them is used, and
 * between equals the one with the most land for lots (`worth`). `beside` is the share of the edges it reached.
 */
export function layBeside<T extends { centrelines: LaidStreet[] }>(edges: readonly LandEdge[], q: BesideInput, lay: (land: Polygon[]) => T, worth: (streets: readonly LaidStreet[]) => number): { got: T; beside: number } {
  const land = [...q.shut], total = edges.reduce((s, e) => s + e.length, 0), rowOf = (ls: readonly LaidStreet[]) => ls.flatMap((l) => bufferLine(shapeOf(l), (l.width ?? q.widthOf(l.roadClass)) / 2)), stay = rowOf(q.fixed);
  const reach = (row: Polygon[]) => edges.reduce((s, e) => s + e.length * edgeMix(e, [...stay, ...row], [], []).street, 0) / total, over = (row: Polygon[]) => totalArea(intersection(row, land));
  const plain = lay(land);
  if (!(total > 0) || !(plain.centrelines.length || q.fixed.length)) return { got: plain, beside: 0 };
  const own = rowOf(plain.centrelines), start = { got: plain, beside: reach(own), worth: worth(plain.centrelines) }, most = over(own) + LAND_EDGE.touch;
  let best = start;
  const consider = (got: T) => {
    let lines = got.centrelines;
    for (const e of edges) if (edgeMix(e, [...stay, ...rowOf(lines)], [], []).street < 1 - LAID.more) lines = streetBeside(e, lines, q) ?? lines;
    for (const x of lines === got.centrelines ? [got] : [got, { ...got, centrelines: lines }]) {
      const row = rowOf(x.centrelines), beside = reach(row);
      if (beside < LAID.enough || beside <= start.beside + 1e-6 || over(row) > most) continue;
      const v = worth(x.centrelines), gain = beside - best.beside;
      if (best === start || gain > LAID.more || (gain > -LAID.more && v > best.worth)) best = { got: x, beside, worth: v };
    }
  };
  if (start.beside < 1 - LAID.more) {
    consider(plain);
    for (const share of LAND_EDGE.deeper) consider(lay(difference(land, edges.flatMap((e) => bufferLine(e.line, q.lotDepth * share)))));
  }
  return { got: best.got, beside: best.beside };
}
