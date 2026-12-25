// Uses delaunator (ISC, Mapbox) and robust-predicates (Unlicense). Credited in NOTICE.
/**
 * Constrained triangulated irregular network (TIN) for existing and proposed
 * ground. Delaunator builds the triangulation, Constrainautor forces
 * breakline and contour edges into it, and robust-predicates decides whether
 * two constraints cross. Pure functions on plain typed arrays.
 */
import Delaunator from 'delaunator';
import { Constrainautor } from './constrainautor.ts';
import { orient2d } from 'robust-predicates';
import type { Pt } from '../geometry/index.ts';
import { cellX, cellY, makeGrid, type Bounds, type Grid } from './grid.ts';
import { IMPORT_HEURISTICS, type Pt3, type TerrainWarning } from './types.ts';

export interface Tin {
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  /** Vertex indices, three per triangle, counter-clockwise. */
  triangles: Uint32Array;
  /** Convex hull vertex indices. */
  hull: Uint32Array;
  bounds: Bounds;
  /** Constraint edges that made it into the triangulation (vertex index pairs). */
  constraints: [number, number][];
  warnings: TerrainWarning[];
}

export interface TinInput {
  points: readonly Pt3[];
  /** Polylines the triangulation must follow. Each vertex is also a TIN point. */
  breaklines?: readonly (readonly Pt3[])[];
  /**
   * Points whose elevation wins over any other at the same position (user pins
   * and breakline vertices). Applied after merging.
   */
  priority?: readonly Pt3[];
}

export interface TinOptions {
  /** Points closer than this are one vertex (m). */
  mergeTolerance?: number;
  /** Drop triangles with an edge longer than this, to trim hull slivers (m). */
  maxEdge?: number;
}

const key = (x: number, y: number, tol: number) => `${Math.round(x / tol)},${Math.round(y / tol)}`;

/** Does segment ab cross segment cd at a point interior to both? */
function properCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orient2d(a.x, a.y, b.x, b.y, c.x, c.y), o2 = orient2d(a.x, a.y, b.x, b.y, d.x, d.y);
  const o3 = orient2d(c.x, c.y, d.x, d.y, a.x, a.y), o4 = orient2d(c.x, c.y, d.x, d.y, b.x, b.y);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

const MAX_WHERE = 5;

export function buildTin(input: TinInput, opts: TinOptions = {}): Tin {
  const tol = opts.mergeTolerance ?? IMPORT_HEURISTICS.mergeTolerance;
  const warnings: TerrainWarning[] = [];
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  const prio: number[] = [];
  const index = new Map<string, number>();
  let conflicts = 0;
  const conflictWhere: Pt[] = [];
  const add = (p: Pt3, priority: number): number => {
    if (![p.x, p.y, p.z].every(Number.isFinite)) return -1;
    const k = key(p.x, p.y, tol);
    const at = index.get(k);
    if (at === undefined) {
      index.set(k, xs.length);
      xs.push(p.x); ys.push(p.y); zs.push(p.z); prio.push(priority);
      return xs.length - 1;
    }
    if (Math.abs(zs[at]! - p.z) > IMPORT_HEURISTICS.duplicateElevationTolerance) {
      conflicts++;
      if (conflictWhere.length < MAX_WHERE) conflictWhere.push({ x: p.x, y: p.y });
    }
    if (priority > prio[at]!) { zs[at] = p.z; prio[at] = priority; }
    return at;
  };
  for (const p of input.points) add(p, 0);
  const lines: number[][] = [];
  for (const line of input.breaklines ?? []) {
    const ids: number[] = [];
    for (const v of line) { const id = add(v, 1); if (id >= 0 && ids[ids.length - 1] !== id) ids.push(id); }
    if (ids.length >= 2) lines.push(ids);
  }
  for (const p of input.priority ?? []) add(p, 2);
  if (conflicts) {
    warnings.push({ code: 'duplicate-position', severity: 'warn', count: conflicts, where: conflictWhere,
      message: `${conflicts} point(s) share a position with a different elevation. Breakline and pinned elevations won; otherwise the first was kept.` });
  }
  const n = xs.length;
  if (n < 3) throw new Error('A TIN needs at least three points.');
  const coords = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) { coords[2 * i] = xs[i]!; coords[2 * i + 1] = ys[i]!; }
  const del = new Delaunator(coords);
  if (del.triangles.length === 0) throw new Error('A TIN needs at least three points that are not in a straight line.');
  const con = new Constrainautor(del);
  const missing = new Set(con.untriangulatedPoints());

  // Constraint segments, split at any vertex that lies on them, and filtered
  // so no two cross (Constrainautor throws on that).
  const P = (i: number): Pt => ({ x: xs[i]!, y: ys[i]! });
  const cellSize = Math.max(1e-3, Math.sqrt(((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / Math.max(1, n)) * 2);
  const bucket = new Map<string, number[]>();
  const cellKey = (x: number, y: number) => `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)}`;
  for (let i = 0; i < n; i++) { const k = cellKey(xs[i]!, ys[i]!); (bucket.get(k) ?? bucket.set(k, []).get(k)!).push(i); }
  const near = (a: Pt, b: Pt): number[] => {
    const out = new Set<number>();
    const x0 = Math.floor((Math.min(a.x, b.x) - tol) / cellSize), x1 = Math.floor((Math.max(a.x, b.x) + tol) / cellSize);
    const y0 = Math.floor((Math.min(a.y, b.y) - tol) / cellSize), y1 = Math.floor((Math.max(a.y, b.y) + tol) / cellSize);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (const i of bucket.get(`${cx},${cy}`) ?? []) out.add(i);
    return [...out];
  };
  const onSegment = (p: Pt, a: Pt, b: Pt): number | null => {
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    if (len2 === 0) return null;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    if (t <= 1e-9 || t >= 1 - 1e-9) return null;
    const px = a.x + t * dx, py = a.y + t * dy;
    return Math.hypot(p.x - px, p.y - py) <= tol ? t : null;
  };
  const accepted: [number, number][] = [];
  const acceptedBucket = new Map<string, number[]>();
  let skipped = 0;
  const skippedWhere: Pt[] = [];
  const reject = (a: number) => { skipped++; if (skippedWhere.length < MAX_WHERE) skippedWhere.push(P(a)); };
  const pieces: [number, number][] = [];
  for (const ids of lines) {
    for (let s = 0; s + 1 < ids.length; s++) {
      const a = ids[s]!, b = ids[s + 1]!;
      const inside = near(P(a), P(b)).filter((i) => i !== a && i !== b).map((i) => ({ i, t: onSegment(P(i), P(a), P(b)) })).filter((e) => e.t !== null).sort((p, q) => p.t! - q.t!);
      const chain = [a, ...inside.map((e) => e.i), b];
      for (let k = 0; k + 1 < chain.length; k++) pieces.push([chain[k]!, chain[k + 1]!]);
    }
  }
  const seen = new Set<string>();
  for (const [a, b] of pieces) {
    const id = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (missing.has(a) || missing.has(b)) { reject(a); continue; }
    const pa = P(a), pb = P(b);
    let crosses = false;
    const x0 = Math.floor(Math.min(pa.x, pb.x) / cellSize), x1 = Math.floor(Math.max(pa.x, pb.x) / cellSize);
    const y0 = Math.floor(Math.min(pa.y, pb.y) / cellSize), y1 = Math.floor(Math.max(pa.y, pb.y) / cellSize);
    outer: for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      for (const ei of acceptedBucket.get(`${cx},${cy}`) ?? []) {
        const [c, d] = accepted[ei]!;
        if (c === a || c === b || d === a || d === b) continue;
        if (properCross(pa, pb, P(c), P(d))) { crosses = true; break outer; }
      }
    }
    if (crosses) { reject(a); continue; }
    try {
      con.constrainOne(a, b);
    } catch {
      reject(a);
      continue;
    }
    const ei = accepted.length;
    accepted.push([a, b]);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const k = `${cx},${cy}`;
      (acceptedBucket.get(k) ?? acceptedBucket.set(k, []).get(k)!).push(ei);
    }
  }
  if (skipped) {
    warnings.push({ code: 'constraint-skipped', severity: 'warn', count: skipped, where: skippedWhere,
      message: `${skipped} breakline or contour segment(s) crossed another or could not be forced into the TIN, and were left out.` });
  }

  let triangles = del.triangles;
  if (opts.maxEdge !== undefined) {
    const keep: number[] = [];
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t]!, b = triangles[t + 1]!, c = triangles[t + 2]!;
      const m = Math.max(Math.hypot(xs[a]! - xs[b]!, ys[a]! - ys[b]!), Math.hypot(xs[b]! - xs[c]!, ys[b]! - ys[c]!), Math.hypot(xs[c]! - xs[a]!, ys[c]! - ys[a]!));
      if (m <= opts.maxEdge) keep.push(a, b, c);
    }
    triangles = Uint32Array.from(keep);
  }
  return {
    x: Float64Array.from(xs), y: Float64Array.from(ys), z: Float64Array.from(zs),
    triangles: Uint32Array.from(triangles), hull: Uint32Array.from(del.hull),
    bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
    constraints: accepted, warnings,
  };
}

// ---- point location -----------------------------------------------------------------------------

interface Locator { cell: number; minX: number; minY: number; nx: number; ny: number; cells: Uint32Array[]; }
const locators = new WeakMap<Tin, Locator>();

function locator(t: Tin): Locator {
  let loc = locators.get(t);
  if (loc) return loc;
  const tris = t.triangles.length / 3;
  const w = t.bounds.maxX - t.bounds.minX, h = t.bounds.maxY - t.bounds.minY;
  const cell = Math.max(1e-6, Math.sqrt((w * h) / Math.max(1, tris)) * 2) || 1;
  const nx = Math.max(1, Math.ceil(w / cell)), ny = Math.max(1, Math.ceil(h / cell));
  const lists: number[][] = Array.from({ length: nx * ny }, () => []);
  for (let k = 0; k < tris; k++) {
    const a = t.triangles[3 * k]!, b = t.triangles[3 * k + 1]!, c = t.triangles[3 * k + 2]!;
    const x0 = Math.min(t.x[a]!, t.x[b]!, t.x[c]!), x1 = Math.max(t.x[a]!, t.x[b]!, t.x[c]!);
    const y0 = Math.min(t.y[a]!, t.y[b]!, t.y[c]!), y1 = Math.max(t.y[a]!, t.y[b]!, t.y[c]!);
    const i0 = Math.max(0, Math.floor((x0 - t.bounds.minX) / cell)), i1 = Math.min(nx - 1, Math.floor((x1 - t.bounds.minX) / cell));
    const j0 = Math.max(0, Math.floor((y0 - t.bounds.minY) / cell)), j1 = Math.min(ny - 1, Math.floor((y1 - t.bounds.minY) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lists[j * nx + i]!.push(k);
  }
  loc = { cell, minX: t.bounds.minX, minY: t.bounds.minY, nx, ny, cells: lists.map((l) => Uint32Array.from(l)) };
  locators.set(t, loc);
  return loc;
}

/** Elevation of the TIN at a point; NaN outside the triangulation. A TIN vertex returns its own elevation exactly. */
export function elevationAt(t: Tin, x: number, y: number): number {
  const loc = locator(t);
  const i = Math.floor((x - loc.minX) / loc.cell), j = Math.floor((y - loc.minY) / loc.cell);
  if (i < 0 || j < 0 || i >= loc.nx || j >= loc.ny) {
    // A point on the max edge falls in the last cell.
    if (!(i === loc.nx && x <= t.bounds.maxX + 1e-9) && !(j === loc.ny && y <= t.bounds.maxY + 1e-9)) return NaN;
  }
  const cells = loc.cells[Math.min(loc.ny - 1, Math.max(0, j)) * loc.nx + Math.min(loc.nx - 1, Math.max(0, i))]!;
  const eps = 1e-9;
  for (const k of cells) {
    const a = t.triangles[3 * k]!, b = t.triangles[3 * k + 1]!, c = t.triangles[3 * k + 2]!;
    const ax = t.x[a]!, ay = t.y[a]!, bx = t.x[b]!, by = t.y[b]!, cx = t.x[c]!, cy = t.y[c]!;
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (det === 0) continue;
    const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
    const l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -eps || l2 < -eps || l3 < -eps) continue;
    if (Math.abs(l1 - 1) < 1e-12) return t.z[a]!;
    if (Math.abs(l2 - 1) < 1e-12) return t.z[b]!;
    if (Math.abs(l3 - 1) < 1e-12) return t.z[c]!;
    return l1 * t.z[a]! + l2 * t.z[b]! + l3 * t.z[c]!;
  }
  return NaN;
}

/** Sample a TIN onto a grid by filling the cells under each triangle. Cells outside the TIN stay NaN. */
export function sampleTinToGrid(t: Tin, grid: Grid): Grid {
  const out = fillCells(t, grid);
  SAMPLED.set(out, { tin: t, z: Float64Array.from(out.z) });
  return out;
}
function fillCells(t: Tin, grid: Grid): Grid {
  const out: Grid = { ...grid, z: new Float64Array(grid.nx * grid.ny).fill(NaN) };
  const { nx, ny, cell } = out;
  for (let k = 0; k < t.triangles.length; k += 3) {
    const a = t.triangles[k]!, b = t.triangles[k + 1]!, c = t.triangles[k + 2]!;
    const ax = t.x[a]!, ay = t.y[a]!, bx = t.x[b]!, by = t.y[b]!, cx = t.x[c]!, cy = t.y[c]!;
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (det === 0) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - out.x0) / cell - 1e-9)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - out.x0) / cell + 1e-9));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - out.y0) / cell - 1e-9)), j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - out.y0) / cell + 1e-9));
    for (let j = j0; j <= j1; j++) {
      const y = cellY(out, j);
      for (let i = i0; i <= i1; i++) {
        const x = cellX(out, i);
        const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
        const l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
        out.z[j * nx + i] = l1 * t.z[a]! + l2 * t.z[b]! + l3 * t.z[c]!;
      }
    }
  }
  return out;
}

/** The surface each sampled grid was read from, and its levels then: a level changed since no longer answers to it. */
const SAMPLED = new WeakMap<Grid, { tin: Tin; z: Float64Array; made?: CellMeans }>();

/** Points read along each side of a cell, to tell cut from fill within it. A setting of the method, not a standard. */
export const WITHIN = 4;
/** For each cell, the share of it the surface covers (0 to 1) and the mean level over that share, measured on the triangles; and the levels on a grid WITHIN times finer. */
export interface CellMeans { share: Float64Array; mean: Float64Array; within: Float64Array }

/** Cell means of a grid sampled from a TIN, or null for any other grid. A cell whose level was changed after sampling reads as NaN. */
export function cellMeans(g: Grid): CellMeans | null {
  const from = SAMPLED.get(g);
  if (!from) return null;
  const all = (from.made ??= measureCells(from.tin, g));
  const mean = all.mean.map((v, c) => (Object.is(g.z[c], from.z[c]) ? v : NaN));
  return { ...all, mean };
}

function measureCells(t: Tin, g: Grid): CellMeans {
  const { nx, ny, cell } = g, area = new Float64Array(nx * ny), sum = new Float64Array(nx * ny), whole = cell * cell;
  // The part of a ring on one side of a line across x (axis 0) or y (axis 1). Rings are flat lists of x, y.
  const keep = (ring: number[], axis: 0 | 1, at: number, below: boolean): number[] => {
    const out: number[] = [], n = ring.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, a = ring[i + axis]! - at, b = ring[j + axis]! - at, ina = below ? a <= 0 : a >= 0, inb = below ? b <= 0 : b >= 0;
      if (ina) out.push(ring[i]!, ring[i + 1]!);
      if (ina !== inb) { const s = a / (a - b); out.push(ring[i]! + s * (ring[j]! - ring[i]!), ring[i + 1]! + s * (ring[j + 1]! - ring[i + 1]!)); }
    }
    return out;
  };
  const left = g.x0 - cell / 2, low = g.y0 - cell / 2;
  for (let k = 0; k < t.triangles.length; k += 3) {
    const a = t.triangles[k]!, b = t.triangles[k + 1]!, c = t.triangles[k + 2]!;
    // Measured from the first corner, so large coordinates cost no accuracy.
    const ox = t.x[a]!, oy = t.y[a]!, bx = t.x[b]! - ox, by = t.y[b]! - oy, cx = t.x[c]! - ox, cy = t.y[c]! - oy, det = bx * cy - cx * by;
    if (det === 0) continue;
    const zb = t.z[b]! - t.z[a]!, zc = t.z[c]! - t.z[a]!, sx = (zb * cy - zc * by) / det, sy = (zc * bx - zb * cx) / det, L = left - ox, B = low - oy;
    const j0 = Math.max(0, Math.floor((Math.min(0, by, cy) - B) / cell)), j1 = Math.min(ny - 1, Math.floor((Math.max(0, by, cy) - B) / cell));
    for (let j = j0; j <= j1; j++) {
      const row = keep(keep([0, 0, bx, by, cx, cy], 1, B + j * cell, false), 1, B + (j + 1) * cell, true);
      if (row.length < 6) continue;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < row.length; i += 2) { lo = Math.min(lo, row[i]!); hi = Math.max(hi, row[i]!); }
      const i0 = Math.max(0, Math.floor((lo - L) / cell)), i1 = Math.min(nx - 1, Math.floor((hi - L) / cell));
      for (let i = i0; i <= i1; i++) {
        const p = i0 === i1 ? row : keep(keep(row, 0, L + i * cell, false), 0, L + (i + 1) * cell, true);
        let A = 0, mx = 0, my = 0;
        for (let q = 2; q + 3 < p.length; q += 2) {
          const x1 = p[q]! - p[0]!, y1 = p[q + 1]! - p[1]!, x2 = p[q + 2]! - p[0]!, y2 = p[q + 3]! - p[1]!, w = Math.abs(x1 * y2 - x2 * y1) / 2;
          A += w; mx += (w * (p[0]! + p[q]! + p[q + 2]!)) / 3; my += (w * (p[1]! + p[q + 1]! + p[q + 3]!)) / 3;
        }
        if (!(A > 0)) continue;
        area[j * nx + i]! += A; sum[j * nx + i]! += A * t.z[a]! + sx * mx + sy * my;
      }
    }
  }
  const mean = sum.map((s, c) => (area[c]! > whole * 1e-9 ? s / area[c]! : NaN));
  const part = cell / WITHIN, within = fillCells(t, { x0: left + part / 2, y0: low + part / 2, cell: part, nx: nx * WITHIN, ny: ny * WITHIN, z: area }).z;
  return { within, share: area.map((v) => (v > whole * (1 - 1e-9) ? 1 : v > whole * 1e-9 ? v / whole : 0)), mean };
}

/** A grid covering the TIN's bounds, sampled from it. */
export function tinToGrid(t: Tin, cell: number, bounds: Bounds = t.bounds): Grid {
  return sampleTinToGrid(t, makeGrid(bounds, cell));
}

// ---- contours -----------------------------------------------------------------------------------

export interface ContourLine { elevation: number; points: Pt[]; closed: boolean }

/**
 * Contour lines from the TIN at the given levels. A vertex exactly on a level
 * counts as above it, which keeps every line closed or ending at the hull.
 */
export function tinContours(t: Tin, levels: readonly number[]): ContourLine[] {
  const out: ContourLine[] = [];
  const nv = t.x.length;
  for (const L of levels) {
    const segs: { e1: number; e2: number; p1: Pt; p2: Pt }[] = [];
    const crossing = (u: number, v: number): { id: number; p: Pt } | null => {
      const above = (i: number) => t.z[i]! >= L;
      if (above(u) === above(v)) return null;
      const f = (L - t.z[u]!) / (t.z[v]! - t.z[u]!);
      return { id: Math.min(u, v) * nv + Math.max(u, v), p: { x: t.x[u]! + f * (t.x[v]! - t.x[u]!), y: t.y[u]! + f * (t.y[v]! - t.y[u]!) } };
    };
    for (let k = 0; k < t.triangles.length; k += 3) {
      const a = t.triangles[k]!, b = t.triangles[k + 1]!, c = t.triangles[k + 2]!;
      const xs = [crossing(a, b), crossing(b, c), crossing(c, a)].filter((v): v is { id: number; p: Pt } => v !== null);
      if (xs.length === 2) segs.push({ e1: xs[0]!.id, e2: xs[1]!.id, p1: xs[0]!.p, p2: xs[1]!.p });
    }
    const byEdge = new Map<number, number[]>();
    segs.forEach((s, i) => { for (const e of [s.e1, s.e2]) (byEdge.get(e) ?? byEdge.set(e, []).get(e)!).push(i); });
    const used = new Uint8Array(segs.length);
    const walk = (start: number): ContourLine => {
      used[start] = 1;
      const s0 = segs[start]!;
      const pts: Pt[] = [s0.p1, s0.p2];
      let tail = s0.e2, head = s0.e1;
      const extend = (end: number, push: (p: Pt) => void): number => {
        for (;;) {
          const next = (byEdge.get(end) ?? []).find((i) => !used[i]);
          if (next === undefined) return end;
          used[next] = 1;
          const s = segs[next]!;
          if (s.e1 === end) { push(s.p2); end = s.e2; } else { push(s.p1); end = s.e1; }
        }
      };
      tail = extend(tail, (p) => pts.push(p));
      const front: Pt[] = [];
      head = extend(head, (p) => front.push(p));
      const all = [...front.reverse(), ...pts];
      const closed = (byEdge.get(head) ?? []).length >= 2 && head === tail || (all.length > 2 && Math.hypot(all[0]!.x - all[all.length - 1]!.x, all[0]!.y - all[all.length - 1]!.y) < 1e-9);
      if (closed && all.length > 2 && Math.hypot(all[0]!.x - all[all.length - 1]!.x, all[0]!.y - all[all.length - 1]!.y) < 1e-9) all.pop();
      return { elevation: L, points: all, closed };
    };
    // Open chains first (an end edge with a single segment), then the remaining rings.
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      const s = segs[i]!;
      if ((byEdge.get(s.e1)?.length ?? 0) === 1 || (byEdge.get(s.e2)?.length ?? 0) === 1) out.push(walk(i));
    }
    for (let i = 0; i < segs.length; i++) if (!used[i]) out.push(walk(i));
  }
  return out;
}

/** Evenly spaced contour levels across the TIN's elevation range. */
export function contourLevels(t: Tin, interval: number, base = 0): number[] {
  let lo = Infinity, hi = -Infinity;
  for (const v of t.z) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const out: number[] = [];
  for (let k = Math.ceil((lo - base) / interval); base + k * interval <= hi; k++) out.push(Math.round((base + k * interval) * 1e9) / 1e9);
  return out;
}

/** Triangles whose longest edge exceeds a distance: gaps in coverage, or slivers on the hull. */
export function longTriangles(t: Tin, distance: number): { count: number; where: Pt[] } {
  let count = 0;
  const where: Pt[] = [];
  for (let k = 0; k < t.triangles.length; k += 3) {
    const a = t.triangles[k]!, b = t.triangles[k + 1]!, c = t.triangles[k + 2]!;
    const m = Math.max(Math.hypot(t.x[a]! - t.x[b]!, t.y[a]! - t.y[b]!), Math.hypot(t.x[b]! - t.x[c]!, t.y[b]! - t.y[c]!), Math.hypot(t.x[c]! - t.x[a]!, t.y[c]! - t.y[a]!));
    if (m > distance) {
      count++;
      if (where.length < MAX_WHERE) where.push({ x: (t.x[a]! + t.x[b]! + t.x[c]!) / 3, y: (t.y[a]! + t.y[b]! + t.y[c]!) / 3 });
    }
  }
  return { count, where };
}
