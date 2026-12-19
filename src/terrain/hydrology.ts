/**
 * Surface drainage on a grid: depression filling, D8 flow directions, flow
 * accumulation, flow paths, depression reports and catchments.
 *
 * Depression filling is the Priority-Flood algorithm with the epsilon
 * variant, written from the description in Barnes, Lehman and Mulla (2014),
 * "Priority-flood: An optimal depression-filling and watershed-labeling
 * algorithm for digital elevation models", Computers & Geosciences 62,
 * 117-127. No code from the authors' reference implementations is used.
 *
 * Boundary cells and no-data neighbours are outlets, as are any extra outlet
 * cells the caller supplies (inlets are sinks, not depressions).
 */
import { cellX, cellY, type Grid } from './grid.ts';
import type { Pt } from '../geometry/index.ts';

/** Neighbour offsets, east first then clockwise: E, SE, S, SW, W, NW, N, NE. */
export const D8_DI = [1, 1, 0, -1, -1, -1, 0, 1] as const;
export const D8_DJ = [0, -1, -1, -1, 0, 1, 1, 1] as const;
const D8_DIST = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2] as const;

/** Binary min-heap of (key, cell) pairs. */
class MinHeap {
  private keys: Float64Array;
  private ids: Int32Array;
  size = 0;
  constructor(capacity: number) { this.keys = new Float64Array(capacity); this.ids = new Int32Array(capacity); }
  push(key: number, id: number): void {
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= key) break;
      this.keys[i] = this.keys[p]!; this.ids[i] = this.ids[p]!;
      i = p;
    }
    this.keys[i] = key; this.ids[i] = id;
  }
  pop(): { key: number; id: number } {
    const key = this.keys[0]!, id = this.ids[0]!;
    const last = --this.size;
    if (last > 0) {
      const k = this.keys[last]!, v = this.ids[last]!;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= last) break;
        if (c + 1 < last && this.keys[c + 1]! < this.keys[c]!) c++;
        if (this.keys[c]! >= k) break;
        this.keys[i] = this.keys[c]!; this.ids[i] = this.ids[c]!;
        i = c;
      }
      this.keys[i] = k; this.ids[i] = v;
    }
    return { key, id };
  }
}

/** The next representable elevation above z, for Priority-Flood's epsilon rule. */
const nextUp = (z: number) => z + Math.max(1, Math.abs(z)) * 2 ** -50;

export interface FilledSurface {
  /** Elevations with every depression filled; strictly descending toward an outlet. */
  filled: Float64Array;
  /** Cells in the order the flood reached them (outlets first). Reverse order is upstream-first for accumulation. */
  order: Int32Array;
  /** 1 for cells that are outlets (boundary, next to no-data, or supplied). */
  outlet: Uint8Array;
}

/**
 * Priority-Flood with epsilon. `outlets` are extra cell indices treated as
 * drains (catch basins). O(n log n).
 */
export function priorityFlood(g: Grid, outlets: Iterable<number> = []): FilledSurface {
  const { nx, ny } = g;
  const n = nx * ny;
  const filled = Float64Array.from(g.z);
  const closed = new Uint8Array(n);
  const outlet = new Uint8Array(n);
  const order = new Int32Array(n);
  let count = 0;
  const heap = new MinHeap(n);
  const seed = (c: number) => {
    if (closed[c] || Number.isNaN(filled[c]!)) return;
    closed[c] = 1; outlet[c] = 1;
    heap.push(filled[c]!, c);
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (Number.isNaN(filled[c]!)) continue;
      if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) { seed(c); continue; }
      for (let d = 0; d < 8; d++) {
        if (Number.isNaN(filled[(j + D8_DJ[d]!) * nx + i + D8_DI[d]!]!)) { seed(c); break; }
      }
    }
  }
  for (const c of outlets) if (c >= 0 && c < n) seed(c);
  while (heap.size > 0) {
    const { id: c } = heap.pop();
    order[count++] = c;
    const ci = c % nx, cj = (c - ci) / nx;
    const zc = filled[c]!;
    for (let d = 0; d < 8; d++) {
      const ni = ci + D8_DI[d]!, nj = cj + D8_DJ[d]!;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const nc = nj * nx + ni;
      if (closed[nc] || Number.isNaN(filled[nc]!)) continue;
      closed[nc] = 1;
      if (filled[nc]! <= zc) filled[nc] = nextUp(zc);
      heap.push(filled[nc]!, nc);
    }
  }
  return { filled, order: order.subarray(0, count), outlet };
}

/**
 * D8 flow direction on a filled surface: the steepest of eight neighbours
 * (drop over distance). Outlets and no-data cells get -1. Because Priority-
 * Flood leaves every non-outlet cell with a strictly lower neighbour, every
 * path ends at an outlet.
 */
export function d8Directions(g: Grid, s: FilledSurface): Int8Array {
  const { nx, ny } = g;
  const dir = new Int8Array(nx * ny).fill(-1);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (s.outlet[c] || Number.isNaN(s.filled[c]!)) continue;
      let best = -1, bestSlope = 0;
      for (let d = 0; d < 8; d++) {
        const ni = i + D8_DI[d]!, nj = j + D8_DJ[d]!;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        const zn = s.filled[nj * nx + ni]!;
        if (Number.isNaN(zn)) continue;
        const slope = (s.filled[c]! - zn) / D8_DIST[d]!;
        if (slope > bestSlope) { bestSlope = slope; best = d; }
      }
      dir[c] = best;
    }
  }
  return dir;
}

export const downstream = (g: Grid, dir: Int8Array, c: number): number => {
  const d = dir[c]!;
  if (d < 0) return -1;
  const i = c % g.nx, j = (c - i) / g.nx;
  return (j + D8_DJ[d]!) * g.nx + i + D8_DI[d]!;
};

/**
 * Flow accumulation: the number of cells (or the sum of `weight`) draining
 * through each cell, itself included. Processes cells upstream-first using
 * the flood order, so it is linear in the number of cells.
 */
export function flowAccumulation(g: Grid, dir: Int8Array, order: Int32Array, weight?: Float64Array): Float64Array {
  const acc = new Float64Array(g.nx * g.ny);
  for (let k = 0; k < order.length; k++) { const c = order[k]!; acc[c] = weight ? weight[c]! : 1; }
  for (let k = order.length - 1; k >= 0; k--) {
    const c = order[k]!;
    const t = downstream(g, dir, c);
    if (t >= 0) acc[t] = acc[t]! + acc[c]!;
  }
  return acc;
}

/** The cell each cell finally drains to (an outlet), or -1 for no-data cells. */
export function drainsTo(g: Grid, dir: Int8Array, order: Int32Array): Int32Array {
  const out = new Int32Array(g.nx * g.ny).fill(-1);
  for (let k = 0; k < order.length; k++) {
    const c = order[k]!;
    const t = downstream(g, dir, c);
    out[c] = t < 0 ? c : out[t]!;
  }
  return out;
}

/** Downhill path from a point to an outlet, as cell-centre points. */
export function flowPath(g: Grid, dir: Int8Array, from: Pt, maxSteps = 100000): Pt[] {
  const i0 = Math.round((from.x - g.x0) / g.cell), j0 = Math.round((from.y - g.y0) / g.cell);
  if (i0 < 0 || j0 < 0 || i0 >= g.nx || j0 >= g.ny) return [];
  let c = j0 * g.nx + i0;
  const path: Pt[] = [];
  for (let step = 0; step < maxSteps && c >= 0; step++) {
    const i = c % g.nx, j = (c - i) / g.nx;
    path.push({ x: cellX(g, i), y: cellY(g, j) });
    c = downstream(g, dir, c);
  }
  return path;
}

export interface Depression {
  id: number;
  /** Cell indices of the depression. */
  cells: Int32Array;
  area: number;
  /** Deepest point below the spill level (m). */
  maxDepth: number;
  /** Volume held below the spill level (m3). */
  volume: number;
  /** Elevation at which water spills out. */
  spillElevation: number;
  /** Lowest ground in the depression. */
  pit: Pt & { z: number };
  centroid: Pt;
}

/**
 * Depressions: connected groups of cells that filling raised by more than
 * `minDepth`. Water in them cannot reach an outlet. The depth threshold is a
 * modelling tolerance that keeps interpolation noise out of the report.
 */
export function findDepressions(g: Grid, s: FilledSurface, minDepth: number): Depression[] {
  const { nx, ny } = g;
  const seen = new Uint8Array(nx * ny);
  const out: Depression[] = [];
  const isDep = (c: number) => !Number.isNaN(g.z[c]!) && s.filled[c]! - g.z[c]! > minDepth;
  for (let c0 = 0; c0 < nx * ny; c0++) {
    if (seen[c0] || !isDep(c0)) continue;
    const stack = [c0];
    seen[c0] = 1;
    const cells: number[] = [];
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const i = c % nx, j = (c - i) / nx;
      for (let d = 0; d < 8; d++) {
        const ni = i + D8_DI[d]!, nj = j + D8_DJ[d]!;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        const nc = nj * nx + ni;
        if (!seen[nc] && isDep(nc)) { seen[nc] = 1; stack.push(nc); }
      }
    }
    let spill = -Infinity, maxDepth = 0, volume = 0, pit = cells[0]!, sx = 0, sy = 0;
    for (const c of cells) {
      const depth = s.filled[c]! - g.z[c]!;
      if (s.filled[c]! > spill) spill = s.filled[c]!;
      if (depth > maxDepth) maxDepth = depth;
      volume += depth * g.cell * g.cell;
      if (g.z[c]! < g.z[pit]!) pit = c;
      sx += cellX(g, c % nx); sy += cellY(g, Math.floor(c / nx));
    }
    const pi = pit % nx, pj = (pit - pi) / nx;
    out.push({
      id: out.length, cells: Int32Array.from(cells), area: cells.length * g.cell * g.cell, maxDepth, volume, spillElevation: spill,
      pit: { x: cellX(g, pi), y: cellY(g, pj), z: g.z[pit]! }, centroid: { x: sx / cells.length, y: sy / cells.length },
    });
  }
  return out.sort((a, b) => b.volume - a.volume).map((d, id) => ({ ...d, id }));
}

export interface DrainageAnalysis {
  surface: FilledSurface;
  direction: Int8Array;
  /** Cells draining through each cell (itself included). */
  accumulation: Float64Array;
  /** Outlet cell each cell drains to. */
  outletOf: Int32Array;
  depressions: Depression[];
}

export interface DrainageOptions {
  /** Extra outlet cells (inlets). */
  outlets?: Iterable<number>;
  /** Depression depths at or below this are ignored (m). */
  minDepressionDepth?: number;
}

export function analyseDrainage(g: Grid, opts: DrainageOptions = {}): DrainageAnalysis {
  const surface = priorityFlood(g, opts.outlets);
  const direction = d8Directions(g, surface);
  return {
    surface, direction,
    accumulation: flowAccumulation(g, direction, surface.order),
    outletOf: drainsTo(g, direction, surface.order),
    depressions: findDepressions(g, surface, opts.minDepressionDepth ?? 0.005),
  };
}
