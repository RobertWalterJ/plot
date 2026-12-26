/**
 * What the existing ground says about a site before anything is laid out (SPEC Phase 16): how much of it is in each
 * slope class, the steep parts, which way it falls, where its water leaves, and about how much earth evening it out
 * would move. Pure: a grid and a site in, plain data out.
 */
import { offset, polygon, pointInPolygon, polygonArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { cellX, cellY, slopeAspect, type Grid } from './grid.ts';
import { analyseDrainage, downstream } from './hydrology.ts';

export interface SiteReadOptions {
  /** Slopes that divide the classes, rising (rise over run). The last one is where land is steep. */
  breaks: readonly number[];
  /** Steep patches smaller than this are left out (m2). */
  minSteepArea: number;
  /** Side of the pieces the ground is evened out over for the earthwork estimate (m): about the depth of a street block. */
  evenOver: number;
  /** Steepest finished grade for that estimate (rise over run). */
  maxGrade: number;
}

/** A place water leaves the site: the land that drains there across the surface, and its level. */
export interface LowPoint { at: Pt; elevation: number; drains: number }

export interface SiteRead {
  /** Area of the site with ground levels, and the share of the site it is. */
  area: number;
  covered: number;
  /** Area in each slope class (m2): one more entry than there are breaks. */
  classes: number[];
  /** Mean slope (rise over run). */
  meanSlope: number;
  /** Which way the site as a whole falls: degrees clockwise from north, and how steeply. Null where it is level. */
  fall: { bearing: number; slope: number } | null;
  steep: Polygon[];
  low: { elevation: number; at: Pt };
  high: { elevation: number; at: Pt };
  /** Where water leaves, the most land first. */
  outlets: LowPoint[];
  /** Earth moved to even out the ground, each way (m3): an estimate for comparing sites, before any layout. */
  earth: { cut: number; fill: number };
}

/** Search settings. None is a planning standard. */
const READ = {
  /** Water leaving within this many cells of a bigger flow is the same outlet. */
  sameOutlet: 12,
  /** Least share of the site an outlet drains to be listed, and the most listed. */
  outletShare: 0.05, outlets: 5,
  /** Steep patches this many cells apart are read as one. */
  close: 1,
  /** Flatter than this over the whole site is level (rise over run). */
  level: 1e-4,
} as const;

/** Best-fit plane through points: z = a + b x + c y about their centre. */
function plane(xs: readonly number[], ys: readonly number[], zs: readonly number[]): { mx: number; my: number; mz: number; b: number; c: number } {
  const n = xs.length, mean = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / n;
  const mx = mean(xs), my = mean(ys), mz = mean(zs);
  let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
  for (let i = 0; i < n; i++) {
    const x = xs[i]! - mx, y = ys[i]! - my, z = zs[i]! - mz;
    xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z;
  }
  const det = xx * yy - xy * xy;
  return det > 1e-9 * Math.max(1, xx * yy) ? { mx, my, mz, b: (xz * yy - yz * xy) / det, c: (yz * xx - xz * xy) / det } : { mx, my, mz, b: 0, c: 0 };
}

/** Cells of a mask as polygons, a row at a time. */
export function maskPolygons(g: Grid, on: (c: number) => boolean): Polygon[] {
  const h = g.cell / 2, strips: Polygon[] = [];
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    if (!on(j * g.nx + i)) continue;
    let k = i;
    while (k + 1 < g.nx && on(j * g.nx + k + 1)) k++;
    const x0 = cellX(g, i) - h, x1 = cellX(g, k) + h, y0 = cellY(g, j) - h, y1 = cellY(g, j) + h;
    strips.push(polygon([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]));
    i = k;
  }
  return strips.length ? union(strips) : [];
}

/** Read a site's ground. Null where the grid has no levels inside the site. */
export function readSite(g: Grid, site: Polygon, o: SiteReadOptions): SiteRead | null {
  const cellArea = g.cell * g.cell, inside = new Uint8Array(g.z.length), cells: number[] = [];
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const c = j * g.nx + i;
    if (!Number.isNaN(g.z[c]!) && pointInPolygon({ x: cellX(g, i), y: cellY(g, j) }, site)) { inside[c] = 1; cells.push(c); }
  }
  if (!cells.length) return null;
  const at = (c: number): Pt => ({ x: cellX(g, c % g.nx), y: cellY(g, Math.floor(c / g.nx)) });

  const { slope } = slopeAspect(g), classes = new Array<number>(o.breaks.length + 1).fill(0);
  const classOf = (s: number) => { let k = 0; while (k < o.breaks.length && s >= o.breaks[k]!) k++; return k; };
  let sum = 0, lo = cells[0]!, hi = cells[0]!;
  for (const c of cells) {
    classes[classOf(slope[c]!)]! += cellArea; sum += slope[c]!;
    if (g.z[c]! < g.z[lo]!) lo = c;
    if (g.z[c]! > g.z[hi]!) hi = c;
  }
  const steepAt = o.breaks[o.breaks.length - 1] ?? Infinity, r = READ.close * g.cell;
  const patches = maskPolygons(g, (c) => inside[c] === 1 && slope[c]! >= steepAt);
  const steep = patches.length ? offset(offset(patches, r), -r).filter((p) => polygonArea(p) >= o.minSteepArea) : [];

  const pts = cells.map(at), whole = plane(pts.map((p) => p.x), pts.map((p) => p.y), cells.map((c) => g.z[c]!));
  const tilt = Math.hypot(whole.b, whole.c);
  const fall = tilt > READ.level ? { bearing: ((Math.atan2(-whole.b, -whole.c) * 180) / Math.PI + 360) % 360, slope: tilt } : null;

  // Where each cell's water leaves the site: the last cell inside it on the way down.
  const { direction } = analyseDrainage(g), exit = new Int32Array(g.z.length).fill(-1), out = new Map<number, number>();
  for (const start of cells) {
    const path: number[] = [];
    let c = start;
    while (exit[c]! < 0) {
      path.push(c);
      const n = downstream(g, direction, c);
      if (n < 0 || !inside[n]) { exit[c] = c; break; }
      c = n;
    }
    for (const p of path) exit[p] = exit[c]!;
    out.set(exit[start]!, (out.get(exit[start]!) ?? 0) + cellArea);
  }
  const area = cells.length * cellArea, outlets: LowPoint[] = [], near = READ.sameOutlet * g.cell;
  for (const [c, drains] of [...out].sort((a, b) => b[1] - a[1] || g.z[a[0]]! - g.z[b[0]]!)) {
    const p = at(c), same = outlets.find((q) => Math.hypot(q.at.x - p.x, q.at.y - p.y) <= near);
    if (same) same.drains += drains; else outlets.push({ at: p, elevation: g.z[c]!, drains });
  }

  // Each piece of the site evened out to the plane that fits it best, no steeper than the finished grade: cut and fill match.
  const tiles = new Map<string, number[]>();
  for (const c of cells) {
    const p = at(c), k = `${Math.floor(p.x / o.evenOver)},${Math.floor(p.y / o.evenOver)}`;
    (tiles.get(k) ?? tiles.set(k, []).get(k)!).push(c);
  }
  const earth = { cut: 0, fill: 0 };
  for (const t of tiles.values()) {
    const q = t.map(at), f = plane(q.map((p) => p.x), q.map((p) => p.y), t.map((c) => g.z[c]!)), s = Math.hypot(f.b, f.c), k = s > o.maxGrade ? o.maxGrade / s : 1;
    t.forEach((c, i) => {
      const d = f.mz + k * (f.b * (q[i]!.x - f.mx) + f.c * (q[i]!.y - f.my)) - g.z[c]!;
      if (d > 0) earth.fill += d * cellArea; else earth.cut -= d * cellArea;
    });
  }
  return {
    area, covered: Math.min(1, area / polygonArea(site)), classes, meanSlope: sum / cells.length, fall, steep,
    low: { elevation: g.z[lo]!, at: at(lo) }, high: { elevation: g.z[hi]!, at: at(hi) },
    outlets: outlets.filter((q) => q.drains >= READ.outletShare * area).sort((a, b) => b.drains - a.drains).slice(0, READ.outlets), earth,
  };
}
