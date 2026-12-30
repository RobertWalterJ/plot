/**
 * Block cells (SPEC 7.3, Phase 8 lot cutter): a block's street frontage split into chains at its corners, and the
 * block divided among the chains by distance, so every point of the block belongs to the chain nearest it. The line
 * between two cells is the rear line the lots on both sides share: equidistant from the two streets, so a block between
 * two parallel streets is split down its middle along one straight line, and a block corner is split along the bisector
 * of its corner, which the corner lot then spans.
 *
 * The cells come from the Voronoi diagram of points spaced along each chain (Delaunay triangulation, delaunator): the
 * boundary between two chains' cells is made of Voronoi edges, which both cells share exactly. The shared lines are
 * then simplified once for both cells, so a rear line is a single straight segment where the streets are straight and
 * a smooth curve where one of them is an arc, and the cells still partition the block exactly.
 *
 * Land farther from every street than the deepest lot is cut off and returned as leftover land.
 *
 * Method: the skeleton-based parcel subdivision of Vanegas, Kelly, Weber, Halatsch, Aliaga and Mueller, "Procedural
 * Generation of Parcels in Urban Modeling" (Eurographics 2012), written from the paper (see NOTICE). Their strips are
 * faces of the block's straight skeleton grouped by street; here they are Voronoi cells of the frontage, which match
 * the straight skeleton on a convex block and follow the medial axis round a reflex corner. Their "diagonal edge" fix,
 * corner faces merged into the neighbouring strip, is the corner step in cutter.ts.
 *
 * Pure functions, metres. Every number here is a geometric or search setting, named below; planning limits come from
 * the caller.
 */
import Delaunator from 'delaunator';
import {
  bufferLine, ccw, closestOnSegment, difference, intersection, offset, pointInPolygon, polygonArea, pt, signedArea, totalArea, union,
  type Polygon, type Pt,
} from '../../geometry/index.ts';

/** Edges of a block outline shorter than this are dropped before chains are found (m): a drawing tolerance. */
const MICRO_EDGE = 1e-4;
/** Spacing of the Voronoi sample points along a chain (m): a search setting. Rear lines follow the true medial line to well under a millimetre per metre of this. */
const SAMPLE_STEP = 1;
/** How far outside the block the ghost points that close the diagram sit, in block diagonals: a search setting. */
const GHOST_REACH = 3;
/** A point on the block outline is fixed when it lies this close to it (m): a drawing tolerance. */
const ON_OUTLINE = 1e-5;
/** A point of one cell this close to an edge of another (m) lies on it: twice the boolean lattice, a drawing tolerance. */
const T_JUNCTION = 2e-6;
/** Sides of the polygon standing for a circle round a chain's end: a drawing setting. */
const DISC_SIDES = 72;
/** Pieces closer than this (m) adjoin: the boolean lattice and then some. */
const ADJOIN = 1e-3;

export interface ChainSettings {
  /** A run of frontage that turns by at least this (radians) within a tight radius, toward the block, is a corner (a curb return, a pinch at a court bulb). */
  convexTurn: number;
  /** A run that turns away from the block by at least this (radians) within a tight radius is a corner too (a reflex corner of the block). */
  concaveTurn: number;
  /** A bend toward the block tighter than this radius (m) is a corner: side lot lines square to the street would cross within the lot depth. A gentler one (a crescent) stays one chain. */
  convexRadius: number;
  /** A bend away from the block tighter than this radius (m) is a corner; a gentler one (a turning circle) stays one chain, so pie lots run round it. */
  concaveRadius: number;
  /** Corners closer together than this along the frontage (m) are one corner, and none is this close to a free end: no chain is too short to front a lot. */
  minChain: number;
  /** A single vertex turning by at least this (radians) is a corner whatever its edges (an unrounded corner). */
  vertexTurn: number;
  /** The block lies all round land that is not its own (land kept open): its street front is cut in two at least, since one front that closes on itself holds no row of lots. */
  round?: boolean;
  /** Bends are read so that a hair's difference in the outline does not move where a front is parted (SPEC 26.17). */
  steady?: boolean;
}

export interface ChainEnd {
  kind: 'corner' | 'free';
  /** The chain across the corner, -1 for a free end. */
  other: number;
  /** Signed turn of the corner (radians, positive toward the block). */
  turn: number;
  /** Length of this chain within the corner's bend (m): the curb return, which no driveway can use. */
  bend: number;
}

/** A frontage chain: a run of the block outline on the right-of-way, in ring order (the block on its left). */
export interface Chain { pts: Pt[]; start: ChainEnd; end: ChainEnd }

export interface Cell {
  chain: number;
  /** The cell's outline (counter-clockwise), sharing its rear lines exactly with the cells beside it. */
  poly: Polygon;
}

export interface BlockCells { chains: Chain[]; cells: Cell[]; /** Land in the block that no cell covers: deeper than the deepest lot from every street, or behind no frontage at all. */ leftover: Polygon[] }

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const turnAt = (a: Pt, b: Pt, c: Pt) => { const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.atan2(Math.sin(d), Math.cos(d)); };

/** Is the edge a->b of a counter-clockwise block outline on the right-of-way? Probe just outside its midpoint. */
export function edgeFronts(a: Pt, b: Pt, row: readonly Polygon[]): boolean {
  const l = len(a, b);
  if (l < 1e-6) return false;
  const nx = (b.y - a.y) / l, ny = -(b.x - a.x) / l; // right-hand normal: outside a ccw ring
  const m = pt((a.x + b.x) / 2 + nx * 0.05, (a.y + b.y) / 2 + ny * 0.05);
  return row.some((r) => pointInPolygon(m, r));
}

/** The block outline, counter-clockwise, without doubled points, micro-edges or straight-through vertices. */
export function cleanOutline(ring: readonly Pt[]): Pt[] {
  let r = ccw([...ring]);
  for (let changed = true; changed && r.length > 3;) {
    changed = false;
    for (let i = 0; i < r.length && r.length > 3; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      if (len(a, b) < MICRO_EDGE) { r.splice((i + 1) % r.length, 1); changed = true; break; }
    }
  }
  r = r.filter((b, i) => {
    const a = r[(i - 1 + r.length) % r.length]!, c = r[(i + 1) % r.length]!;
    const l = len(a, c);
    return !(l > 0 && Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / l < 1e-9 && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) > 0);
  });
  return r;
}

/** A point where the outline turns by less than this (radians) is part way along a straight side: a drawing tolerance. */
const ALONG = 1e-4;
/** Two points of a bend are as near its middle as each other where they differ by less than this part of the way between them: a drawing tolerance. */
const LEVEL = 0.1;

/**
 * Frontage chains of a block: runs of its outline on the right-of-way, split at corners. A corner is a bend toward the
 * block of at least `convexTurn` within `convexRadius`, or away from it of at least `concaveTurn` within `concaveRadius` (a curb return
 * or the pinch where a court's stem opens into its bulb), or a single vertex turning `vertexTurn` or more. A turning
 * circle or a crescent bends gently and stays one chain, so pie lots run round it.
 */
export function frontageChains(outline: readonly Pt[], row: readonly Polygon[], s: ChainSettings): Chain[] {
  const r = outline, n = r.length;
  if (n < 3) return [];
  const front = r.map((a, i) => edgeFronts(a, r[(i + 1) % n]!, row));
  if (!front.some(Boolean)) return [];
  // Runs of frontage as vertex lists.
  const runs: { pts: Pt[]; closed: boolean }[] = [];
  if (front.every(Boolean)) runs.push({ pts: [...r], closed: true });
  else {
    const start = front.findIndex((f, i) => f && !front[(i - 1 + n) % n]);
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n;
      if (!front[i] || (front[(i - 1 + n) % n] && k > 0)) continue;
      const pts = [r[i]!];
      for (let j = i; front[j % n] && pts.length <= n; j++) pts.push(r[(j + 1) % n]!);
      runs.push({ pts, closed: false });
    }
  }
  const chains: Chain[] = [];
  for (const run of runs) {
    const p = run.pts, m = p.length;
    // Signed turn at each interior vertex (all of them on a closed run) and its local radius.
    const all = run.closed ? p.map((_, i) => i) : p.map((_, i) => i).slice(1, -1);
    // A point part way along a straight side is no part of a bend, and does not end one.
    const idx = !s.steady ? all : all.filter((i) => Math.abs(turnAt(p[(i - 1 + m) % m]!, p[i]!, p[(i + 1) % m]!)) > ALONG);
    const near = (i: number, by: 1 | -1) => { for (let k = 1; k < m; k++) { const j = (i + by * k + m * k) % m; if ((!run.closed && (j === 0 || j === m - 1)) || idx.includes(j)) return p[j]!; } return p[(i + by + m) % m]!; };
    const prev = (i: number) => near(i, -1), next = (i: number) => near(i, 1);
    const th = new Map<number, number>(), tight = new Map<number, boolean>();
    for (const i of idx) {
      const t = turnAt(prev(i), p[i]!, next(i));
      th.set(i, t);
      const rho = (len(prev(i), p[i]!) + len(p[i]!, next(i))) / 2 / Math.max(Math.abs(t), 1e-12);
      tight.set(i, Math.abs(t) >= s.vertexTurn || (Math.abs(t) > 1e-3 && rho < (t > 0 ? s.convexRadius : s.concaveRadius)));
    }
    // Group consecutive tight vertices turning the same way into bends.
    const cumP = [0];
    for (let k = 1; k < m; k++) cumP.push(cumP[k - 1]! + len(p[k - 1]!, p[k]!));
    const splits: { at: number; turn: number; lo: number; hi: number }[] = [];
    let group: number[] = [];
    const close = () => {
      if (!group.length) return;
      const total = group.reduce((a, i) => a + th.get(i)!, 0);
      if (total >= s.convexTurn || total <= -s.concaveTurn) {
        // Split at the vertex nearest the middle of the bend by arc length.
        const cum: number[] = [0];
        for (let k = 1; k < group.length; k++) cum.push(cum[k - 1]! + len(p[group[k - 1]!]!, p[group[k]!]!));
        const mid = cum[cum.length - 1]! / 2;
        let best = 0;
        cum.forEach((c, k) => { if (Math.abs(c - mid) < Math.abs(cum[best]! - mid)) best = k; });
        // A corner drawn with an even number of points has two as near the middle as each other. The first is taken, not whichever
        // is nearer by a hair, so that land moved by less than anyone can measure keeps its rows (SPEC 26.17).
        if (s.steady && best && Math.abs(cum[best - 1]! - mid) - Math.abs(cum[best]! - mid) < LEVEL * (cum[best]! - cum[best - 1]!)) best--;
        splits.push({ at: group[best]!, turn: total, lo: group[0]!, hi: group[group.length - 1]! });
      }
      group = [];
    };
    // Two tight vertices are one bend only where the edge between them is no longer than an arc within the radius would
    // make it: two right-angle corners at the ends of a block's short side are two corners, not one turning circle.
    const oneBend = (i: number, j: number) => {
      // A vertex that turns the corner on its own is a corner of its own.
      if (Math.abs(th.get(i)!) >= s.vertexTurn || Math.abs(th.get(j)!) >= s.vertexTurn) return false;
      const t = (Math.abs(th.get(i)!) + Math.abs(th.get(j)!)) / 2;
      return len(p[i]!, p[j]!) <= (th.get(j)! > 0 ? s.convexRadius : s.concaveRadius) * t + 1e-9;
    };
    for (const i of idx) {
      const t = th.get(i)!;
      const g = group[group.length - 1];
      if (tight.get(i) && (g === undefined || (Math.sign(th.get(g)!) === Math.sign(t) && oneBend(g, i)))) group.push(i);
      else { close(); if (tight.get(i)) group.push(i); }
    }
    close();
    // Corners closer than `minChain` merge into one (at the sharper), and a corner that close to a free end is dropped.
    {
      const cum = [0];
      for (let k = 1; k < m; k++) cum.push(cum[k - 1]! + len(p[k - 1]!, p[k]!));
      const total = run.closed ? cum[m - 1]! + len(p[m - 1]!, p[0]!) : cum[m - 1]!;
      for (let changed = true; changed;) {
        changed = false;
        for (let k = 0; k + 1 < splits.length; k++) {
          const a = splits[k]!, b = splits[k + 1]!;
          if (cum[b.at]! - cum[a.at]! < s.minChain) {
            splits.splice(k, 2, { at: Math.abs(a.turn) >= Math.abs(b.turn) ? a.at : b.at, turn: a.turn + b.turn, lo: a.lo, hi: b.hi });
            changed = true; break;
          }
        }
        if (!changed && run.closed && splits.length > 1 && total - cum[splits[splits.length - 1]!.at]! + cum[splits[0]!.at]! < s.minChain) {
          const a = splits.pop()!, b = splits.shift()!;
          splits.push({ at: Math.abs(a.turn) >= Math.abs(b.turn) ? a.at : b.at, turn: a.turn + b.turn, lo: a.lo, hi: b.hi });
          splits.sort((x, y) => x.at - y.at);
          changed = true;
        }
      }
      if (!run.closed) for (let k = splits.length - 1; k >= 0; k--) if (cum[splits[k]!.at]! < s.minChain || total - cum[splits[k]!.at]! < s.minChain) splits.splice(k, 1);
      for (let k = splits.length - 1; k >= 0; k--) if (splits[k]!.turn < s.convexTurn && splits[k]!.turn > -s.concaveTurn) splits.splice(k, 1);
    }
    // How finely a wide corner is drawn decides whether it is read as one, so a front all round may have one split or none.
    if (run.closed && s.round && splits.length < 2) {
      const whole = cumP[m - 1]! + len(p[m - 1]!, p[0]!), first = splits[0]?.at ?? 0, half = (cumP[first]! + whole / 2) % whole;
      let at = first === 0 ? 1 : 0;
      cumP.forEach((c, i) => { if (i !== first && Math.abs(c - half) < Math.abs(cumP[at]! - half)) at = i; });
      if (!splits.length) splits.push({ at: first, turn: s.convexTurn, lo: first, hi: first });
      splits.push({ at, turn: s.convexTurn, lo: at, hi: at });
    }
    const base = chains.length;
    // Arc length of the bend on each side of a split (wrapping on a closed run).
    const total0 = run.closed ? cumP[m - 1]! + len(p[m - 1]!, p[0]!) : cumP[m - 1]!;
    const gap = (from: number, to: number) => { const d = cumP[to]! - cumP[from]!; return d < 0 ? d + total0 : d; };
    const before = (x: { at: number; lo: number }) => gap(x.lo, x.at), after = (x: { at: number; hi: number }) => gap(x.at, x.hi);
    if (run.closed) {
      if (!splits.length) {
        // A block ringed by street with no corner: split at its sharpest vertex, a free end both ways.
        let at = 0;
        for (const i of idx) if (Math.abs(th.get(i)!) > Math.abs(th.get(at) ?? 0)) at = i;
        const pts = [...p.slice(at), ...p.slice(0, at + 1)];
        chains.push({ pts, start: { kind: 'free', other: -1, turn: 0, bend: 0 }, end: { kind: 'free', other: -1, turn: 0, bend: 0 } });
        continue;
      }
      splits.sort((a, b) => a.at - b.at);
      for (let k = 0; k < splits.length; k++) {
        const a = splits[k]!, b = splits[(k + 1) % splits.length]!;
        const pts: Pt[] = [];
        for (let i = a.at; ; i = (i + 1) % m) { pts.push(p[i]!); if (i === b.at && pts.length > 1) break; }
        chains.push({
          pts,
          start: { kind: 'corner', other: base + ((k - 1 + splits.length) % splits.length), turn: a.turn, bend: after(a) },
          end: { kind: 'corner', other: base + ((k + 1) % splits.length), turn: b.turn, bend: before(b) },
        });
      }
    } else {
      const cuts = [0, ...splits.map((x) => x.at), m - 1];
      for (let k = 0; k + 1 < cuts.length; k++) {
        chains.push({
          pts: p.slice(cuts[k]!, cuts[k + 1]! + 1),
          start: k === 0 ? { kind: 'free', other: -1, turn: 0, bend: 0 } : { kind: 'corner', other: base + k - 1, turn: splits[k - 1]!.turn, bend: after(splits[k - 1]!) },
          end: k + 1 === cuts.length - 1 ? { kind: 'free', other: -1, turn: 0, bend: 0 } : { kind: 'corner', other: base + k + 1, turn: splits[k]!.turn, bend: before(splits[k]!) },
        });
      }
    }
  }
  return chains;
}

/** Points along a polyline at `step`, starting and ending half a step in from its ends (so two chains meeting at a corner sample it evenly). */
function samples(pts: readonly Pt[], step: number): Pt[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + len(pts[i - 1]!, pts[i]!));
  const L = cum[cum.length - 1]!;
  if (L <= 0) return [];
  const count = Math.max(1, Math.round(L / step));
  const h = L / count, out: Pt[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const s = (k + 0.5) * h;
    while (j + 2 < cum.length && cum[j + 1]! < s) j++;
    const a = pts[j]!, b = pts[j + 1]!, t = (s - cum[j]!) / (cum[j + 1]! - cum[j]! || 1);
    out.push(pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
  }
  // Vertices of the chain itself (an unrounded corner, the ends of an arc's chords) are sampled too.
  for (let i = 1; i + 1 < pts.length; i++) out.push(pts[i]!);
  return out;
}

/** Convex hull (counter-clockwise, monotone chain). */
export function convexHull(points: readonly Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], hi: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop(); hi.push(q); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/**
 * Each chain's cell: the part of the block nearer that chain than any other, cut off at `maxDepth` from the chain.
 * Exact partition: the cells and the leftover land together are the block.
 */
export function blockCells(block: Polygon, row: readonly Polygon[], s: CellSettings): BlockCells {
  const outline = cleanOutline(block.outer);
  const chains = frontageChains(outline, row, s);
  return { chains, ...cellsOf({ outer: outline, holes: block.holes }, chains, chains.map((_, i) => i), row, s) };
}

export type CellSettings = ChainSettings & { maxDepth: number; rearTolerance: number; straightTolerance: number };

/**
 * The cells of the `active` chains only (indices into `chains`): a chain left out serves no lots, and the cells beside
 * it run on to its street line (a short flanking street becomes the side of two corner lots). `whole` is the block with
 * its outline cleaned (see cleanOutline).
 */
export function cellsOf(whole: Polygon, chains: readonly Chain[], active: readonly number[], row: readonly Polygon[], s: CellSettings): { cells: Cell[]; leftover: Polygon[] } {
  const outline = whole.outer;
  if (!active.length) return { cells: [], leftover: [whole] };
  // Voronoi sites: points along each chain, and ghost points round the block so every real cell is closed.
  const pts: Pt[] = [], owner: number[] = [];
  for (const i of active) for (const q of samples(chains[i]!.pts, SAMPLE_STEP)) { pts.push(q); owner.push(i); }
  const xs = outline.map((q) => q.x), ys = outline.map((q) => q.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const diag = Math.hypot(x1 - x0, y1 - y0) || 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const ghosts = 24;
  for (let k = 0; k < ghosts; k++) {
    const a = (2 * Math.PI * k) / ghosts;
    pts.push(pt(cx + Math.cos(a) * GHOST_REACH * diag, cy + Math.sin(a) * GHOST_REACH * diag));
    owner.push(-1);
  }
  // Duplicate sites (a chain vertex that is also a sample point) are dropped.
  const seen = new Set<string>();
  const P: Pt[] = [], O: number[] = [];
  pts.forEach((q, i) => { const k = `${q.x},${q.y}`; if (!seen.has(k)) { seen.add(k); P.push(q); O.push(owner[i]!); } });
  const d = Delaunator.from(P, (q) => q.x, (q) => q.y);
  const tri = d.triangles, half = d.halfedges;
  const cc: Pt[] = [];
  for (let t = 0; t < tri.length / 3; t++) {
    const a = P[tri[3 * t]!]!, b = P[tri[3 * t + 1]!]!, c = P[tri[3 * t + 2]!]!;
    const dx = b.x - a.x, dy = b.y - a.y, ex = c.x - a.x, ey = c.y - a.y;
    const bl = dx * dx + dy * dy, cl = ex * ex + ey * ey, dd = 2 * (dx * ey - dy * ex);
    cc.push(dd === 0 ? pt((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3) : pt(a.x + (ey * bl - dy * cl) / dd, a.y + (dx * cl - ex * bl) / dd));
  }
  const next = (e: number) => (e % 3 === 2 ? e - 2 : e + 1);
  // Each site's Voronoi cell (the circumcentres round it), unioned per chain: every chain's region is exact and the
  // regions share their boundaries vertex for vertex.
  const inedge = new Int32Array(P.length).fill(-1);
  for (let e = 0; e < tri.length; e++) { const p = tri[next(e)]!; if (inedge[p] === -1 || half[e] === -1) inedge[p] = e; }
  const siteCells = new Map<number, Polygon[]>();
  for (let p = 0; p < P.length; p++) {
    const own = O[p]!;
    if (own < 0 || inedge[p]! < 0) continue;
    const ring: Pt[] = [];
    const e0 = inedge[p]!;
    let e = e0, open = false;
    for (let guard = 0; guard < tri.length; guard++) {
      ring.push(cc[Math.floor(e / 3)]!);
      const h = half[next(e)]!;
      if (h === -1) { open = true; break; }
      e = h;
      if (e === e0) break;
    }
    if (open || ring.length < 3) continue;
    // A Voronoi cell is convex: its hull is the cell, whatever rounding does to nearly flat triangles' circumcentres.
    const r = convexHull(ring);
    if (r.length < 3) continue;
    const list = siteCells.get(own);
    if (list) list.push({ outer: r, holes: [] }); else siteCells.set(own, [{ outer: r, holes: [] }]);
  }
  // Within `maxDepth` of the chain, round its ends too: past the end of a chain whose neighbour serves no lots.
  const disc = (c: Pt) => ({ outer: Array.from({ length: DISC_SIDES }, (_, k) => pt(c.x + s.maxDepth * Math.cos((2 * Math.PI * k) / DISC_SIDES), c.y + s.maxDepth * Math.sin((2 * Math.PI * k) / DISC_SIDES))), holes: [] });
  const reach = (i: number) => { const c = chains[i]!.pts; return union(bufferLine(c, s.maxDepth), [disc(c[0]!), disc(c[c.length - 1]!)]); };
  let cells: Cell[] = [];
  active.forEach((i) => {
    const region = union(siteCells.get(i) ?? []);
    for (const q of intersection(intersection(region, [whole]), reach(i))) if (polygonArea(q) > 1e-6) cells.push({ chain: i, poly: q });
  });
  // A chain whose cell came out in pieces keeps the piece on its frontage. A piece cut off from it (the nearest street
  // was across a narrow street, out of reach by land) joins the cell it shares the most boundary with; else it is leftover.
  const keep: Cell[] = [], cut: Polygon[] = [];
  for (const i of active) {
    const mine = cells.filter((c) => c.chain === i);
    if (!mine.length) continue;
    const onFront = (c: Cell) => frontLength(c.poly.outer, row);
    mine.sort((a, b) => onFront(b) - onFront(a) || polygonArea(b.poly) - polygonArea(a.poly));
    keep.push(mine[0]!);
    cut.push(...mine.slice(1).map((c) => c.poly));
  }
  for (const piece of cut.sort((a, b) => polygonArea(b) - polygonArea(a))) {
    const grown = offset([piece], ADJOIN);
    const homes = keep.map((c, k) => ({ k, touch: totalArea(intersection(grown, [c.poly])) })).filter((h) => h.touch > ADJOIN * ADJOIN).sort((a, b) => b.touch - a.touch || a.k - b.k);
    for (const h of homes) {
      const u = union([keep[h.k]!.poly], [piece]);
      if (u.length !== 1 || u[0]!.holes.length > keep[h.k]!.poly.holes.length) continue;
      keep[h.k] = { ...keep[h.k]!, poly: u[0]! };
      break;
    }
  }
  cells = keep;
  // Simplify the rear lines cells share, once for both sides; the leftover land is what the cells leave.
  const rings = simplifyPartition(cells.map((c) => c.poly.outer), outline, s.rearTolerance, s.straightTolerance);
  const simple = cells.map((c, k) => ({ ...c, poly: { outer: rings[k]!, holes: c.poly.holes } }));
  // Kept only where the cells still do not overlap (a line a cell shares with leftover land is not simplified).
  let overlap = 0;
  for (let a = 0; a < simple.length; a++) for (let b = a + 1; b < simple.length; b++) overlap += totalArea(intersection([simple[a]!.poly], [simple[b]!.poly]));
  // and still cover what they covered (a line simplified differently on its two sides would open a gap).
  const covered = (cs: Cell[]) => totalArea(cs.map((c) => c.poly));
  if (overlap < 1e-6 && Math.abs(covered(simple) - covered(cells)) < 1e-6) cells = simple;
  const leftover = difference([whole], cells.map((c) => c.poly)).filter((q) => polygonArea(q) > 1e-9);
  return { cells, leftover };
}

/** Length of a ring's edges that lie on the right-of-way (m). */
export function frontLength(ring: readonly Pt[], row: readonly Polygon[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i]!, b = ring[(i + 1) % ring.length]!; if (edgeFronts(a, b, row)) s += len(a, b); }
  return s;
}

/** Douglas-Peucker on an open polyline: the indices kept. */
function dp(points: readonly Pt[], tol: number): number[] {
  if (points.length < 3) return points.map((_, i) => i);
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let far = -1, fd = tol;
    for (let k = i + 1; k < j; k++) { const dd = closestOnSegment(points[k]!, points[i]!, points[j]!).dist; if (dd > fd) { fd = dd; far = k; } }
    if (far >= 0) { keep[far] = true; stack.push([i, far], [far, j]); }
  }
  return points.map((_, i) => i).filter((i) => keep[i]);
}

/** A rear line right across a block bends less than this at any one point (degrees): a sharper bend is a notch in the back of a lot. */
const GENTLE_BEND = 9;
/** How far (m) such a line may leave the middle of the block: the rows then differ in depth by at most twice this. */
const MOST_STRAY = 3;
/** How far (m) it may leave the middle where one straight line is asked for and saves a lot. */
const STRAIGHT_STRAY = 4;
/** A bend is worth having where it saves moving at least this much land (m2) from one row to the other. */
const BEND_WORTH = 50;
/** The middle line is read to within this (m) in that search: a drawing tolerance. */
const REAR_SHAPE = 0.1;
/** A sharp bend is taken only where there is no way round it: its weight in the same search, above any land moved. */
const SHARP_WEIGHT = 1e6;

/**
 * The rear line two rows share from one side of a block to the other, as the indices of `points` (the true middle line)
 * kept: close to the middle, so the rows are about as deep as each other, with few bends and none sharp enough to notch
 * a lot. A shortest path over the points, where a step costs the land it moves and a turn costs a bend.
 */
function rearLine(line: readonly Pt[]): number[] {
  // Points that add nothing to its shape are dropped first: the search takes the cube of their number.
  const shape = dp(line, REAR_SHAPE), points = shape.map((i) => line[i]!), n = points.length, gentle = (GENTLE_BEND * Math.PI) / 180;
  /** Land between the middle line and the straight step i to j (m2), or null where it strays too far. */
  const moved = (i: number, j: number): number | null => {
    let area = 0, was = 0;
    for (let k = i + 1; k <= j; k++) {
      const d = k === j ? 0 : closestOnSegment(points[k]!, points[i]!, points[j]!).dist;
      if (d > MOST_STRAY) return null;
      area += ((was + d) / 2) * len(points[k - 1]!, points[k]!);
      was = d;
    }
    return area;
  };
  // cost[j][i]: the cheapest line to point j whose last step came from i.
  const cost = points.map(() => new Map<number, { cost: number; from: number }>());
  for (let j = 1; j < n; j++) for (let i = 0; i < j; i++) {
    const land = moved(i, j);
    if (land === null) continue;
    if (i === 0) { cost[j]!.set(0, { cost: land, from: -1 }); continue; }
    let best = Infinity, from = -1;
    for (const [h, c] of cost[i]!) {
      const total = c.cost + land + BEND_WORTH + (Math.abs(turnAt(points[h]!, points[i]!, points[j]!)) >= gentle ? SHARP_WEIGHT : 0);
      if (total < best) { best = total; from = h; }
    }
    if (from >= 0) cost[j]!.set(i, { cost: best, from });
  }
  let j = n - 1, i = -1, least = Infinity;
  for (const [h, c] of cost[j]!) if (c.cost < least) { least = c.cost; i = h; }
  const kept = [j];
  while (i >= 0) { kept.push(i); const next = cost[j]!.get(i)!.from; j = i; i = next; }
  return kept.reverse().map((k) => shape[k]!);
}

/** Points of one ring that lie on an edge of another (a T-junction) are added to that edge, so shared lines match point for point. */
export function matchJunctions(rings: readonly Pt[][]): Pt[][] {
  const key = (p: Pt) => `${p.x},${p.y}`;
  const all = rings.map((r) => [...r]);
  const box = (r: Pt[]) => { const xs = r.map((q) => q.x), ys = r.map((q) => q.y); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const; };
  const boxes = all.map(box);
  for (let a = 0; a < all.length; a++) for (let b = 0; b < all.length; b++) {
    if (a === b) continue;
    const A = boxes[a]!, B = boxes[b]!;
    if (A[2] < B[0] - 1e-6 || B[2] < A[0] - 1e-6 || A[3] < B[1] - 1e-6 || B[3] < A[1] - 1e-6) continue;
    const ra = all[a]!, keysA = new Set(ra.map(key));
    for (const v of all[b]!) {
      if (keysA.has(key(v)) || v.x < A[0] - 1e-6 || v.x > A[2] + 1e-6 || v.y < A[1] - 1e-6 || v.y > A[3] + 1e-6) continue;
      for (let i = 0; i < ra.length; i++) {
        const p = ra[i]!, q = ra[(i + 1) % ra.length]!;
        const c = closestOnSegment(v, p, q);
        if (c.dist < T_JUNCTION && c.t > 0 && c.t < 1) { ra.splice(i + 1, 0, v); keysA.add(key(v)); break; }
      }
    }
  }
  return all;
}

/** Whether a ring crosses itself (edges that are not neighbours meet). */
function selfCrossing(r: readonly Pt[]): boolean {
  const n = r.length;
  const cross = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = r[i]!, b = r[(i + 1) % n]!, c = r[j]!, d = r[(j + 1) % n]!;
    const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  }
  return false;
}

/**
 * Collapse the short edges inside a partition: an edge under `minEdge` (m) that is not on the region's outline is
 * shrunk to one of its ends (the one on the outline, else the one more rings share), in every ring that has it, so the
 * rings still partition the region. Points on the outline never move. A collapse that would fold a ring, or make two
 * rings overlap, is not made. Rings come back in the same order (a ring that collapses to nothing comes back empty).
 */
/**
 * Make every wall two rings of a partition share (a shared line with an end on the outline) one straight segment, and
 * simplify the other shared lines to within `tol` (straight where within `straight`); all or nothing, kept only where
 * the rings still partition what they covered. With a finite `wall`, a line farther than that (m) from straight keeps its bends.
 * With `across`, a line right across the region (both ends on the outline) follows its middle instead (`rearLine`),
 * or for 'straight' is one straight line where that stays near enough the middle, or for 'chord' wherever it runs.
 */
export function straightenWalls(rings: readonly Pt[][], outline: readonly Pt[], tol: number, straight: number, wall = Infinity, across: 'middle' | 'straight' | 'chord' | null = null): Pt[][] {
  const before = rings.map((r) => [...r]);
  const after = simplifyPartition(before, outline, tol, straight, wall, across);
  return partitionHolds(before, after) ? after : before;
}

/** Whether `after` is still a partition of what `before` covered: no ring folds or flips, no two overlap, same area. */
export function partitionHolds(before: readonly Pt[][], after: readonly Pt[][], areaTol = 1e-6): boolean {
  const area = (r: readonly Pt[]) => r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]!; return s + a.x * b.y - b.x * a.y; }, 0) / 2;
  for (let i = 0; i < after.length; i++) {
    const r = after[i]!;
    if (!r.length) { if (Math.abs(area(before[i]!)) > 1e-6) return false; continue; }
    if (r.length < 3 || Math.sign(area(r)) !== Math.sign(area(before[i]!)) || selfCrossing(r)) return false;
  }
  const polys = (rs: readonly Pt[][]) => rs.filter((r) => r.length >= 3).map((r) => ({ outer: [...r], holes: [] }));
  const sum = polys(after).reduce((s, q) => s + polygonArea(q), 0);
  return Math.abs(totalArea(union(polys(after))) - sum) < 1e-6 && Math.abs(totalArea(union(polys(before))) - sum) < areaTol;
}

/**
 * `(after) => partitionHolds(before, after, areaTol)` for many `after` against one `before`. The same answer by the
 * same arithmetic: only what depends on `before` alone is kept from one call to the next, and a ring's self-crossing
 * test is reused where the ring has the very same points as the one tested last in its place.
 */
export function partitionCheck(before: readonly Pt[][], areaTol = 1e-6): (after: readonly Pt[][]) => boolean {
  const area = (r: readonly Pt[]) => r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]!; return s + a.x * b.y - b.x * a.y; }, 0) / 2;
  const polys = (rs: readonly Pt[][]) => rs.filter((r) => r.length >= 3).map((r) => ({ outer: [...r], holes: [] }));
  const was = before.map(area);
  let whole: number | undefined;
  const last: (readonly Pt[] | undefined)[] = [], crossed: boolean[] = [];
  const alike = (a: readonly Pt[], b: readonly Pt[] | undefined) => a === b || (!!b && a.length === b.length) && a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y);
  return (after) => {
    for (let i = 0; i < after.length; i++) {
      const r = after[i]!;
      if (!r.length) { if (Math.abs(was[i]!) > 1e-6) return false; continue; }
      if (r.length < 3 || Math.sign(area(r)) !== Math.sign(was[i]!)) return false;
      if (!alike(r, last[i])) { last[i] = r; crossed[i] = selfCrossing(r); }
      if (crossed[i]) return false;
    }
    const sum = polys(after).reduce((s, q) => s + polygonArea(q), 0);
    if (!(Math.abs(totalArea(union(polys(after))) - sum) < 1e-6)) return false;
    whole ??= totalArea(union(polys(before)));
    return Math.abs(whole - sum) < areaTol;
  };
}

export function collapseShortEdges(rings: readonly Pt[][], outline: readonly Pt[], minEdge: number, opts: { near?: boolean; areaTol?: number; slide?: boolean } = {}): Pt[][] {
  const key = (p: Pt) => `${p.x},${p.y}`;
  const all = matchJunctions(rings);
  const onOutline = new Map<string, boolean>();
  const outlined = (v: Pt) => { const k = key(v); let f = onOutline.get(k); if (f === undefined) { f = outline.some((a, i) => closestOnSegment(v, a, outline[(i + 1) % outline.length]!).dist < ON_OUTLINE); onOutline.set(k, f); } return f; };
  // A point of the outline itself (a corner of it), and the outline segments a point lies on.
  const cornerOf = (v: Pt) => outline.find((o) => len(o, v) < ON_OUTLINE);
  const segsOf = (v: Pt) => outline.map((a, i) => (closestOnSegment(v, a, outline[(i + 1) % outline.length]!).dist < ON_OUTLINE ? i : -1)).filter((i) => i >= 0);
  // Two outline points may still close up where one is an outline corner and the other lies on a segment from that
  // corner: the line between two rings then meets the outline at the corner, and the outline keeps its shape.
  const slides = (a: Pt, b: Pt) => !!opts.slide && !!cornerOf(a) !== !!cornerOf(b) && segsOf(a).some((i) => segsOf(b).includes(i));
  const owners = new Map<string, number>();
  for (const r of all) for (const k of new Set(r.map(key))) owners.set(k, (owners.get(k) ?? 0) + 1);
  const edges: { a: Pt; b: Pt; l: number }[] = [];
  const seen = new Set<string>();
  for (const r of all) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length]!, l = len(a, b);
    if (l >= minEdge || (outlined(a) && outlined(b) && !slides(a, b))) return;
    const id = [key(a), key(b)].sort().join('|');
    if (!seen.has(id)) { seen.add(id); edges.push({ a, b, l }); }
  });
  // Optionally also two points closer than `minEdge` that no edge joins: the tip of a hairline spike or wedge between
  // two rings (a side line that starts a hair off a corner another ring has).
  if (opts.near) {
    const pts = [...new Map(all.flat().map((p) => [key(p), p])).values()];
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i]!, b = pts[j]!, l = len(a, b);
      if (l >= minEdge || (outlined(a) && outlined(b) && !slides(a, b))) continue;
      const id = [key(a), key(b)].sort().join('|');
      if (!seen.has(id)) { seen.add(id); edges.push({ a, b, l }); }
    }
  }
  if (!edges.length) return all;
  edges.sort((x, y) => x.l - y.l || (key(x.a) < key(y.a) ? -1 : 1));
  const applyRing = (to: Map<string, Pt>, r: Pt[]) => {
    const m = r.map((v) => to.get(key(v)) ?? v);
    let out = m.filter((v, i) => key(v) !== key(m[(i + 1) % m.length]!));
    // An out-and-back spike left by the move (a point whose two neighbours are one point) holds no area: dropped.
    for (let i = 0; out.length > 3 && i < out.length;) {
      const n = out.length;
      if (key(out[(i - 1 + n) % n]!) === key(out[(i + 1) % n]!)) { const drop = new Set([i, (i + 1) % n]); out = out.filter((_, j) => !drop.has(j)); i = 0; } else i++;
    }
    return out.length >= 3 ? out : [];
  };
  // A ring none of whose points move comes out the same every time: worked out once, and only the rings that hold a
  // moved point are worked out again.
  const none = new Map<string, Pt>();
  let still: Pt[][] | undefined;
  const ringsAt = new Map<string, number[]>();
  all.forEach((r, i) => { for (const k of new Set(r.map(key))) { const at = ringsAt.get(k); if (at) at.push(i); else ringsAt.set(k, [i]); } });
  const apply = (to: Map<string, Pt>, rs: Pt[][]) => {
    still ??= rs.map((r) => applyRing(none, r));
    const moved = new Set<number>();
    for (const k of to.keys()) for (const i of ringsAt.get(k) ?? []) moved.add(i);
    return rs.map((r, i) => (moved.has(i) ? applyRing(to, r) : still![i]!));
  };
  // `partitionHolds(all, after)`, with what does not change between tries worked out once: the areas of the rings
  // before and of their union, and whether a ring crosses itself where it is point for point the ring last looked at.
  const valid = partitionCheck(all, opts.areaTol);
  const to = new Map<string, Pt>();
  const rep = (v: Pt): Pt => { let p = v; for (let g = 0; g < 64; g++) { const n = to.get(key(p)); if (!n || key(n) === key(p)) break; p = n; } return p; };
  const plan = (step: Map<string, Pt>, e: { a: Pt; b: Pt }) => {
    const a = rep(e.a), b = rep(e.b);
    if (key(a) === key(b) || len(a, b) >= minEdge) return false;
    const oa = outlined(a), ob = outlined(b);
    if (oa && ob) {
      if (!slides(a, b)) return false;
      const [from, into] = cornerOf(a) ? [b, a] : [a, b];
      step.set(key(from), into);
      return true;
    }
    const keepA = oa || (!ob && ((owners.get(key(a)) ?? 0) > (owners.get(key(b)) ?? 0) || ((owners.get(key(a)) ?? 0) === (owners.get(key(b)) ?? 0) && key(a) < key(b))));
    const [from, into] = keepA ? [b, a] : [a, b];
    step.set(key(from), into);
    return true;
  };
  // All at once, then one at a time if that fails.
  const flat = () => { const m = new Map<string, Pt>(); for (const k of to.keys()) m.set(k, rep(to.get(k)!)); return m; };
  for (const e of edges) plan(to, e);
  let out = apply(flat(), all);
  if (valid(out)) return out;
  to.clear();
  out = all;
  for (const e of edges) {
    const saved = new Map(to);
    if (!plan(to, e)) continue;
    const next = apply(flat(), all);
    if (valid(next)) out = next;
    else { to.clear(); for (const [k, v] of saved) to.set(k, v); }
  }
  return out;
}

/**
 * Simplify the lines a set of rings that partition a region share: each line between two fixed points (on the region's
 * outline, or where three rings meet) is simplified once, to within `tol`, and made one straight segment if it lies
 * within `straight` of its chord; every ring that has the line drops the same points, so the partition stays exact.
 * Points on the outline (the street lines and the site boundary) are never moved or dropped.
 */
export function simplifyPartition(rings: Pt[][], outline: readonly Pt[], tol: number, straight: number, wall = straight, across: 'middle' | 'straight' | 'chord' | null = null): Pt[][] {
  const key = (p: Pt) => `${p.x},${p.y}`;
  const all = matchJunctions(rings);
  const count = new Map<string, Set<number>>();
  all.forEach((r, i) => r.forEach((v) => { const k = key(v); const s = count.get(k); if (s) s.add(i); else count.set(k, new Set([i])); }));
  const onOutline = (v: Pt) => outline.some((a, i) => closestOnSegment(v, a, outline[(i + 1) % outline.length]!).dist < ON_OUTLINE);
  const fixedCache = new Map<string, boolean>();
  const fixed = (v: Pt) => {
    const k = key(v);
    let f = fixedCache.get(k);
    if (f === undefined) { f = (count.get(k)?.size ?? 0) !== 2 || onOutline(v); fixedCache.set(k, f); }
    return f;
  };
  // Each line two rings share: a run of consecutive vertices of ring a, all shared with ring b, that ring b has
  // consecutive too (in reverse). Simplified once; both rings drop the same points, so the partition stays exact.
  const drop = new Set<string>();
  for (let a = 0; a < all.length; a++) {
    const ra = all[a]!, n = ra.length;
    for (let b = a + 1; b < all.length; b++) {
      const rb = all[b]!, m = rb.length;
      const inB = new Map(rb.map((v, i) => [key(v), i]));
      const shared = ra.map((v) => inB.has(key(v)));
      if (shared.filter(Boolean).length < 3) continue;
      // Runs of shared vertices in ring a, split at fixed points.
      const start = shared.findIndex((x, i) => !x || fixed(ra[i]!));
      if (start < 0) continue;
      let run: number[] = [];
      const flush = () => {
        if (run.length >= 3) {
          // Consecutive in ring b, in reverse order.
          const js = run.map((i) => inB.get(key(ra[i]!))!);
          const ok = js.every((j, k) => k === 0 || j === (js[k - 1]! - 1 + m) % m);
          if (ok) {
            const path = run.map((i) => ra[i]!);
            const canon = key(path[0]!) < key(path[path.length - 1]!) ? path : [...path].reverse();
            const p0 = canon[0]!, p1 = canon[canon.length - 1]!;
            const dev = Math.max(...canon.map((v) => closestOnSegment(v, p0, p1).dist));
            const rear = !!across && across !== 'chord' && onOutline(p0) && onOutline(p1);
            const lim = rear ? (across === 'straight' ? STRAIGHT_STRAY : straight) : onOutline(p0) || onOutline(p1) ? wall : straight;
            const kept = new Set(dev <= lim ? [0, canon.length - 1] : rear ? rearLine(canon) : dp(canon, tol));
            canon.forEach((v, k) => { if (!kept.has(k)) drop.add(key(v)); });
          }
        }
        run = [];
      };
      for (let k = 0; k <= n; k++) {
        const i = (start + k) % n;
        if (!shared[i]) { flush(); continue; }
        if (fixed(ra[i]!)) { run.push(i); flush(); if (k < n) run.push(i); continue; }
        run.push(i);
      }
      flush();
    }
  }
  return all.map((r) => r.filter((v) => !drop.has(key(v))));
}
