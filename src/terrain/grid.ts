/**
 * Regular elevation grid. Node (i, j) is the centre of a square cell:
 * x = x0 + i * cell, y = y0 + j * cell, with j increasing northward. Cells
 * with no data hold NaN. Plain typed arrays, so a worker can transfer them.
 */
export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

export interface Grid {
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  z: Float64Array;
}

export const gridBounds = (g: Grid): Bounds => ({
  minX: g.x0 - g.cell / 2, minY: g.y0 - g.cell / 2, maxX: g.x0 + (g.nx - 0.5) * g.cell, maxY: g.y0 + (g.ny - 0.5) * g.cell,
});

export function makeGrid(b: Bounds, cell: number, fill = NaN): Grid {
  if (!(cell > 0)) throw new Error('Grid cell size must be positive.');
  const nx = Math.max(1, Math.ceil((b.maxX - b.minX) / cell - 1e-9));
  const ny = Math.max(1, Math.ceil((b.maxY - b.minY) / cell - 1e-9));
  return { x0: b.minX + cell / 2, y0: b.minY + cell / 2, cell, nx, ny, z: new Float64Array(nx * ny).fill(fill) };
}

/** An empty grid with the same cells as another. */
export const likeGrid = (g: Grid, fill = NaN): Grid => ({ ...g, z: new Float64Array(g.z.length).fill(fill) });

export const cellX = (g: Grid, i: number) => g.x0 + i * g.cell;
export const cellY = (g: Grid, j: number) => g.y0 + j * g.cell;
export const cellIndex = (g: Grid, i: number, j: number) => j * g.nx + i;

/** The cell containing a point, or -1 outside the grid. */
export function cellAt(g: Grid, x: number, y: number): number {
  const i = Math.floor((x - g.x0) / g.cell + 0.5);
  const j = Math.floor((y - g.y0) / g.cell + 0.5);
  return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i;
}

/** Bilinear elevation; NaN outside the grid or next to a no-data cell. */
export function sampleGrid(g: Grid, x: number, y: number): number {
  const fi = (x - g.x0) / g.cell, fj = (y - g.y0) / g.cell;
  if (fi < -0.5 || fj < -0.5 || fi > g.nx - 0.5 || fj > g.ny - 0.5) return NaN;
  const ci = Math.min(Math.max(fi, 0), g.nx - 1), cj = Math.min(Math.max(fj, 0), g.ny - 1);
  const i0 = Math.min(Math.floor(ci), Math.max(0, g.nx - 2)), j0 = Math.min(Math.floor(cj), Math.max(0, g.ny - 2));
  const i1 = Math.min(i0 + 1, g.nx - 1), j1 = Math.min(j0 + 1, g.ny - 1);
  const tx = ci - i0, ty = cj - j0;
  const a = g.z[j0 * g.nx + i0]!, b = g.z[j0 * g.nx + i1]!, c = g.z[j1 * g.nx + i0]!, d = g.z[j1 * g.nx + i1]!;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

export interface SlopeAspect {
  /** Rise over run (0.02 is 2 percent). NaN where there is no data. */
  slope: Float64Array;
  /** Direction water runs downhill, degrees clockwise from north, 0 to 360. NaN on flat cells. */
  aspect: Float64Array;
}

/** Horn's 3 x 3 method. Missing neighbours are replaced by the centre value, so edges still get a slope. */
export function slopeAspect(g: Grid): SlopeAspect {
  const { nx, ny, z, cell } = g;
  const slope = new Float64Array(z.length).fill(NaN);
  const aspect = new Float64Array(z.length).fill(NaN);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = z[j * nx + i]!;
      if (Number.isNaN(c)) continue;
      const at = (di: number, dj: number) => {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) return c;
        const v = z[jj * nx + ii]!;
        return Number.isNaN(v) ? c : v;
      };
      const a = at(-1, 1), b = at(0, 1), cc = at(1, 1), d = at(-1, 0), f = at(1, 0), gg = at(-1, -1), h = at(0, -1), ii2 = at(1, -1);
      const dzdx = ((cc + 2 * f + ii2) - (a + 2 * d + gg)) / (8 * cell);
      const dzdy = ((a + 2 * b + cc) - (gg + 2 * h + ii2)) / (8 * cell);
      const s = Math.hypot(dzdx, dzdy);
      slope[j * nx + i] = s;
      if (s > 1e-12) {
        // Downhill direction is (-dzdx, -dzdy); bearing from north, clockwise.
        let deg = (Math.atan2(-dzdx, -dzdy) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        aspect[j * nx + i] = deg;
      }
    }
  }
  return { slope, aspect };
}

export interface GridStats { min: number; max: number; mean: number; count: number }
export function gridStats(g: Grid): GridStats {
  let min = Infinity, max = -Infinity, sum = 0, count = 0;
  for (const v of g.z) {
    if (Number.isNaN(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v; count++;
  }
  return { min: count ? min : NaN, max: count ? max : NaN, mean: count ? sum / count : NaN, count };
}
