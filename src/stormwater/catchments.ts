/**
 * Catchments to inlets from the drainage analysis, with an area-weighted
 * runoff coefficient from land use, and Rational Method flows. Cells drain
 * to the outlet cell they flow to; an outlet that is an inlet gives that
 * inlet's catchment, any other outlet is grouped as overland flow leaving
 * the grid.
 */
import { pointInPolygon, type Polygon } from '../geometry/index.ts';
import { cellX, cellY, type Grid } from '../terrain/grid.ts';
import type { RuleBook } from '../grading/rulebook.ts';
import { peakFlow, runoffCoefficient } from './rational.ts';

export interface LandUsePolygon { polygon: Polygon; landUse: string }

/** Land use code per cell: index into `classes`. Cells outside every polygon take `fallback`. */
export function rasterizeLandUse(g: Grid, layers: readonly LandUsePolygon[], fallback: string): { codes: Uint8Array; classes: string[] } {
  const classes = [fallback];
  const codes = new Uint8Array(g.nx * g.ny);
  for (const l of layers) {
    let k = classes.indexOf(l.landUse);
    if (k < 0) { classes.push(l.landUse); k = classes.length - 1; }
    const xs = l.polygon.outer.map((p) => p.x), ys = l.polygon.outer.map((p) => p.y);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - g.x0) / g.cell)), i1 = Math.min(g.nx - 1, Math.ceil((Math.max(...xs) - g.x0) / g.cell));
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - g.y0) / g.cell)), j1 = Math.min(g.ny - 1, Math.ceil((Math.max(...ys) - g.y0) / g.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (pointInPolygon({ x: cellX(g, i), y: cellY(g, j) }, l.polygon)) codes[j * g.nx + i] = k;
    }
  }
  return { codes, classes };
}

export interface InletCatchment {
  id: string;
  /** Cell index of the inlet, or -1 for the overland group. */
  cell: number;
  /** m2 */
  area: number;
  /** Area-weighted runoff coefficient. Null where a land use in it has none. */
  c: number | null;
  /** The land uses in it that have no runoff coefficient. */
  missing: string[];
  /** Peak flow, L/s, for the return period asked. Null where a number it needs was not found. */
  q: number | null;
  /** Share of the catchment by land use. */
  landUse: Record<string, number>;
  estimate: true;
}

export interface CatchmentInput {
  grid: Grid;
  outletOf: Int32Array;
  inlets: readonly { id: string; cell: number }[];
  landUse: { codes: Uint8Array; classes: string[] };
  returnPeriod: number;
  tcMinutes?: number;
  /** Cells to leave out (no data). */
  valid?: Uint8Array;
}

export function inletCatchments(rb: RuleBook, input: CatchmentInput): InletCatchment[] {
  const { grid: g, outletOf, landUse } = input;
  const cellArea = g.cell * g.cell;
  const idOf = new Map<number, string>(input.inlets.map((q) => [q.cell, q.id]));
  const groups = new Map<string, { cell: number; area: number; cArea: number; mix: Map<string, number> }>();
  const coef = landUse.classes.map((k) => runoffCoefficient(rb, k));
  for (let c = 0; c < outletOf.length; c++) {
    const o = outletOf[c]!;
    if (o < 0 || (input.valid && !input.valid[c])) continue;
    const id = idOf.get(o) ?? 'overland';
    let grp = groups.get(id);
    if (!grp) { grp = { cell: idOf.has(o) ? o : -1, area: 0, cArea: 0, mix: new Map() }; groups.set(id, grp); }
    const k = landUse.codes[c]!;
    grp.area += cellArea;
    grp.cArea += (coef[k] ?? NaN) * cellArea;
    grp.mix.set(landUse.classes[k]!, (grp.mix.get(landUse.classes[k]!) ?? 0) + cellArea);
  }
  return [...groups].map(([id, grp]) => {
    const missing = [...grp.mix.keys()].filter((k) => coef[landUse.classes.indexOf(k)] === null), c = missing.length ? null : grp.cArea / grp.area;
    const q = c === null ? null : peakFlow(rb, { c, areaM2: grp.area, returnPeriod: input.returnPeriod, tcMinutes: input.tcMinutes })?.q ?? null;
    return { id, cell: grp.cell, area: grp.area, c, missing, q, landUse: Object.fromEntries([...grp.mix].map(([k, a]) => [k, a / grp.area])), estimate: true as const };
  }).sort((a, b) => b.area - a.area);
}
