/**
 * Terrain and grading compute for the Web Worker: plain data in, plain data
 * out, no browser APIs. `computeTerrain` reads the existing ground alone (so
 * the Terrain view works before there is a layout); `computeGrading` runs
 * gradeSite on the layout's lots and streets over that ground.
 */
import { polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { combineRulesets, loadRuleset, startCustomRuleset, type LoadedRuleset } from '../rules/index.ts';
import { housesOf } from '../principles/houses.ts';
import { openMiddle } from '../principles/parkPlanting.ts';
import { plantParams } from '../principles/plantGroups.ts';
import type { FabricResult } from './subdivide.ts';
import type { HardSurface } from '../grading/gradeSite.ts';
import { lidFeatures } from '../stormwater/lid.ts';
import { gradeSite, type GradeSiteResult, type GradingLayout, type GradingLot, type GradingPark, type GradingRoad } from '../grading/index.ts';
import {
  analyseDrainage, buildTin, contourLevels, downstream, gridBounds, makeGrid, sampleGrid, slopeAspect, tinContours, tinToGrid, cellX, cellY,
  type Grid, type TerrainWarning, type Tin,
} from '../terrain/index.ts';
import { bySeverity, groundSurface, hasSurface, type Ground } from './ground.ts';
import type { GradingSettings } from './gradingModel.ts';
import { loadCombined } from './rulesets.ts';

// ---- terrain ------------------------------------------------------------------------------------

export interface TerrainContour { elevation: number; points: Pt[]; closed: boolean; major: boolean }

export interface TerrainResult {
  grid: Grid;
  /** Rise over run per cell (NaN where there is no ground). */
  slope: Float64Array;
  contours: TerrainContour[];
  contourInterval: number;
  /** Flow segments, five numbers each: x1, y1, x2, y2, cells draining through. */
  flow: Float32Array;
  ponds: { x: number; y: number; area: number; depth: number; volume: number }[];
  stats: { minZ: number; maxZ: number; areaM2: number; points: number; breaklines: number; contours: number; planningOnly: boolean };
  warnings: TerrainWarning[];
}

const NICE = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50];
/** Contour interval for about 12 to 25 lines over a relief, from a short list of round values. A display choice. */
export const niceInterval = (relief: number): number => NICE.find((n) => relief / n <= 20) ?? NICE[NICE.length - 1]!;
/** A major contour every this many minor ones. A display choice. */
const MAJOR_EVERY = 5;
/** A pond shows on the plan only when it holds water this deep (m). A display choice, not a standard. */
const POND_SHOW_DEPTH = 0.05;
/** Flow lines are drawn for the busiest cells only. */
const FLOW_MAX_SEGMENTS = 900;
/** A cell shows as flow when it drains at least this many cells, and at least this share of the surface: sheet flow down a plain slope stays out, channels stay in. */
const FLOW_MIN_CELLS = 40;
const FLOW_MIN_SHARE = 0.01;
/** Flow marks are kept one per block of this many cells. */
const FLOW_BLOCK = 3;
const TARGET_CELLS = 70_000;
/** Cells this close to the edge of the surface are left out of the flow layer: water there runs along the data edge. */
const EDGE = 3;

/** A grid cell size that gives about TARGET_CELLS cells, from a short list of round values. */
function cellFor(areaM2: number): number {
  const raw = Math.sqrt(areaM2 / TARGET_CELLS);
  return [0.5, 1, 2, 2.5, 5, 10].find((c) => c >= raw) ?? 10;
}

function tinFromGrid(g: Grid): Tin {
  const step = Math.max(1, Math.ceil(Math.sqrt((g.nx * g.ny) / 20_000)));
  const points = [];
  for (let j = 0; j < g.ny; j += step) for (let i = 0; i < g.nx; i += step) {
    const z = g.z[j * g.nx + i]!;
    if (!Number.isNaN(z)) points.push({ x: cellX(g, i), y: cellY(g, j), z });
  }
  return buildTin({ points });
}

export function computeTerrain(q: { ground: Ground }): TerrainResult | null {
  const surface = groundSurface(q.ground);
  if (!surface) return null;
  const warnings = surface.warnings;
  if (!hasSurface(surface) || ('triangles' in surface.existing && surface.existing.x.length === 0)) {
    return { grid: makeGrid({ minX: 0, minY: 0, maxX: 1, maxY: 1 }, 1), slope: new Float64Array(1), contours: [], contourInterval: 1, flow: new Float32Array(0), ponds: [], stats: { minZ: 0, maxZ: 0, areaM2: 0, points: 0, breaklines: 0, contours: 0, planningOnly: true }, warnings };
  }
  const ex = surface.existing;
  const isTin = 'triangles' in ex;
  const tin = isTin ? ex : tinFromGrid(ex);
  const b = isTin ? ex.bounds : gridBounds(ex);
  const cell = isTin ? cellFor((b.maxX - b.minX) * (b.maxY - b.minY)) : ex.cell;
  const grid = isTin ? tinToGrid(tin, cell) : ex;
  const { slope } = slopeAspect(grid);
  let minZ = Infinity, maxZ = -Infinity, n = 0;
  for (const v of grid.z) if (!Number.isNaN(v)) { n++; if (v < minZ) minZ = v; if (v > maxZ) maxZ = v; }
  const interval = niceInterval(Math.max(maxZ - minZ, 0.01));
  const levels = contourLevels(tin, interval);
  const contours = tinContours(tin, levels).filter((c) => c.points.length >= 2).map((c) => ({ ...c, major: Math.round(c.elevation / interval) % MAJOR_EVERY === 0 }));

  const drainage = analyseDrainage(grid);
  const acc = drainage.accumulation;
  // Pick the busiest cells so the flow layer stays light on any surface.
  const cells: number[] = [];
  const minCells = Math.max(FLOW_MIN_CELLS, Math.round(FLOW_MIN_SHARE * n));
  for (let c = 0; c < acc.length; c++) {
    if (acc[c]! < minCells || drainage.direction[c]! < 0) continue;
    const i = c % grid.nx, j = (c - i) / grid.nx;
    // Cells on the edge of the surface drain along the edge: an artefact of where the data stops, not a flow path.
    if (i < EDGE || j < EDGE || i >= grid.nx - EDGE || j >= grid.ny - EDGE) continue;
    const t = downstream(grid, drainage.direction, c);
    const ti = t % grid.nx, tj = (t - ti) / grid.nx;
    if (t < 0 || ti < EDGE || tj < EDGE || ti >= grid.nx - EDGE || tj >= grid.ny - EDGE) continue;
    cells.push(c);
  }
  cells.sort((a, b2) => acc[b2]! - acc[a]!);
  // Thin the layer: busiest cells first, one per small block, so parallel sheet flow does not hatch the plan and channels read as paths.
  const taken = new Set<number>();
  const top: number[] = [];
  for (const c of cells) {
    const i = c % grid.nx, j = (c - i) / grid.nx;
    const key = Math.floor(j / FLOW_BLOCK) * 100000 + Math.floor(i / FLOW_BLOCK);
    if (taken.has(key)) continue;
    taken.add(key);
    top.push(c);
    if (top.length >= FLOW_MAX_SEGMENTS) break;
  }
  const flow = new Float32Array(top.length * 5);
  top.forEach((c, k) => {
    const t = downstream(grid, drainage.direction, c);
    const i = c % grid.nx, j = (c - i) / grid.nx;
    const ti = t < 0 ? i : t % grid.nx, tj = t < 0 ? j : (t - ti) / grid.nx;
    flow.set([cellX(grid, i), cellY(grid, j), cellX(grid, ti), cellY(grid, tj), acc[c]!], k * 5);
  });
  const ponds = drainage.depressions.filter((d) => d.maxDepth >= POND_SHOW_DEPTH).slice(0, 40)
    .map((d) => ({ x: d.pit.x, y: d.pit.y, area: d.area, depth: d.maxDepth, volume: d.volume }));
  return {
    grid, slope, contours, contourInterval: interval, flow, ponds,
    stats: { minZ, maxZ, areaM2: n * cell * cell, points: surface.counts.points, breaklines: surface.counts.breaklines, contours: surface.counts.contours, planningOnly: surface.planningOnly },
    warnings,
  };
}

/** Ground elevation at a point from a terrain result's grid (NaN outside it). */
export const groundAt = (t: TerrainResult, p: Pt) => sampleGrid(t.grid, p.x, p.y);

// ---- grading ------------------------------------------------------------------------------------

export interface GradingLayoutInput {
  lots: GradingLot[];
  row: Polygon[];
  roads: GradingRoad[];
  lanes?: GradingLayout['lanes'];
  parks?: GradingPark[];
  /** Hard surface as the layout draws it, for the water balance. */
  hard?: HardSurface;
  site: Polygon;
}

export interface GradingRequest {
  ground: Ground;
  layout: GradingLayoutInput;
  settings: GradingSettings;
}

export interface GradingRun {
  /** Null when a blocking finding stopped the run. */
  result: GradeSiteResult | null;
  /** Survey, datum and coverage findings, worst first. */
  warnings: TerrainWarning[];
  /** Preset ids of the standards that were loaded. */
  standardIds: string[];
  lotCount: number;
}

const noRules = (): LoadedRuleset => loadRuleset(startCustomRuleset({ id: 'none/no-standards', name: 'No standards loaded', jurisdiction: 'None', document: 'None' }));

/** The grading standards chosen for a run, combined (an empty set when none is chosen). */
export function gradingRules(ids: readonly string[]): LoadedRuleset {
  const list = ids.filter(Boolean);
  return list.length ? loadCombined(list) : combineRulesets(noRules());
}

export function computeGrading(q: GradingRequest): GradingRun {
  const surface = groundSurface(q.ground);
  const warnings: TerrainWarning[] = surface ? [...surface.warnings] : [{ code: 'no-ground', severity: 'blocking', message: 'There is no existing ground.' }];
  const base = { standardIds: [...q.settings.standardIds], lotCount: q.layout.lots.length };
  if (!surface || !hasSurface(surface) || ('triangles' in surface.existing && surface.existing.x.length === 0)) return { result: null, warnings: warnings.sort(bySeverity), ...base };
  if (q.layout.lots.length === 0) {
    warnings.push({ code: 'no-lots', severity: 'info', message: 'There are no lots to grade yet.' });
    return { result: null, warnings: warnings.sort(bySeverity), ...base };
  }
  // The ground must cover the lots, or every elevation would be missing.
  const ex = surface.existing;
  const eb = 'triangles' in ex ? ex.bounds : gridBounds(ex);
  let inside = 0, total = 0;
  for (const l of q.layout.lots) { total++; const c = l.polygon.outer[0]; if (c && c.x >= eb.minX && c.x <= eb.maxX && c.y >= eb.minY && c.y <= eb.maxY) inside++; }
  if (inside < total * 0.5) {
    warnings.push({ code: 'surface-off-site', severity: 'blocking', message: 'The ground surface does not cover the lots. Check the horizontal shift under Site, More, or import a survey that covers the site.' });
    return { result: null, warnings: warnings.sort(bySeverity), ...base };
  }
  if (warnings.some((w) => w.severity === 'blocking')) return { result: null, warnings: warnings.sort(bySeverity), ...base };
  const layout: GradingLayout & { site: Polygon } = { lots: q.layout.lots, row: q.layout.row, roads: q.layout.roads, ...(q.layout.lanes ? { lanes: q.layout.lanes } : {}), ...(q.layout.parks?.length ? { parks: q.layout.parks } : {}), site: q.layout.site };
  const s = q.settings;
  let result: GradeSiteResult;
  try {
    result = gradeSite({
    existing: surface.existing, planningOnly: surface.planningOnly, layout, rules: gradingRules(s.standardIds), pins: s.pins, waterBalance: { ...(s.lid.length ? { lid: lidFeatures(s.lid) } : {}), ...(q.layout.hard ? { hard: q.layout.hard } : {}) },
    params: {
      gridCell: s.gridCell, ffeAboveGround: s.ffeAboveGround, fillPerCut: s.fillPerCut,
      ...(s.basementFloorToFirstFloor !== null ? { basementFloorToFirstFloor: s.basementFloorToFirstFloor } : {}),
    },
    });
  } catch (e) {
    // Lot grading cannot be placed without the lot grading criteria: say so rather than guess a slope.
    warnings.push({ code: 'grading-failed', severity: 'blocking', message: e instanceof Error ? e.message : 'The grading run failed.' });
    return { result: null, warnings: warnings.sort(bySeverity), ...base };
  }
  warnings.push(...result.warnings.filter((w) => !warnings.some((x) => x.code === w.code && x.message === w.message)));
  return { result, warnings: warnings.sort(bySeverity), ...base };
}

/** Uses with no buildings or paving to speak of. */
const SOFT: readonly string[] = ['park', 'landscape', 'conservation', 'stormwater'];

/** The paved places the planting of a block added. */
const placesOf = (b: { land?: { racks: Polygon[]; patio: Polygon | null; transformer?: { pad: Polygon } | null } }) => (b.land ? [...b.land.racks, ...(b.land.transformer ? [b.land.transformer.pad] : []), ...(b.land.patio ? [b.land.patio] : [])] : []);

/** Hard surface off the streets: the houses, garages and driveways drawn, and the blocks laid out. A lot no house plan fits keeps its envelope. */
export function hardSurface(fabric: Pick<FabricResult, 'lots' | 'placed'>): HardSurface {
  const area = (ps: readonly Polygon[]) => ps.reduce((s, p) => s + polygonArea(p), 0), { houses } = housesOf(fabric.lots), housed = new Set(houses.map((h) => h.lot));
  const out: HardSurface = {
    roofs: houses.reduce((s, h) => s + area([h.footprint, h.porch, ...(h.access === 'lane' ? [h.garage] : [])]), 0) + fabric.lots.reduce((s, l) => s + (housed.has(l.id) || !l.envelope ? 0 : polygonArea(l.envelope)), 0),
    driveways: houses.reduce((s, h) => s + (h.driveway ? polygonArea(h.driveway) : 0), 0), blocks: 0, uncounted: [],
  };
  for (const b of fabric.placed ?? []) {
    if (b.plan) out.blocks += area([...b.plan.buildings.map((x) => x.polygon), ...b.plan.parking, ...b.plan.walkways, ...placesOf(b)]);
    else if (b.shops ?? b.flats) { const x = (b.shops ?? b.flats)!; out.blocks += area([...x.buildings.map((y) => y.polygon), ...x.parking, ...x.walkways, ...placesOf(b)]); }
    if (b.town) out.blocks += area([...b.town.rows.map((r) => r.polygon), ...(b.town.hall ? [b.town.hall.polygon] : []), ...b.town.parking, ...b.town.walkways]);
    if (!b.plan && !b.shops && !b.flats && !b.town && !SOFT.includes(b.use)) out.uncounted.push(b.label);
  }
  return out;
}

/** The parks of a layout, with the berms planted on them. One the person placed keeps its label. */
export function parksOf(fabric: Pick<FabricResult, 'remnants' | 'parkPlanting' | 'placed'>): GradingPark[] {
  const bermStep = plantParams()['berm.contour'], left = fabric.remnants.filter((r) => r.use === 'park'), named = left.map((r) => (r.planned && fabric.placed?.find((b) => b.id === r.planned)?.label) || '');
  return left.map((r, i) => ({
    id: named[i] ? (named.indexOf(named[i]!) === i ? named[i]! : `${named[i]} ${i + 1}`) : `Open space ${named.slice(0, i + 1).filter((n) => !n).length}`, polygon: r.polygon, open: openMiddle(r.polygon), berms: fabric.parkPlanting?.[i]?.berms.map(({ base, contours, height, crest }) => ({ base, contours, height, crest })) ?? [], bermStep,
  }));
}

/** The pieces of a layout that grading reads, from the generators' results. */
export function gradingLayoutFrom(
  site: Polygon,
  fabric: { lots: readonly { id: string; polygon: Polygon; envelope: Polygon | null; kind: GradingLot['kind']; frontage: number }[]; lanes?: readonly { id: string; centreline: Pt[]; polygon: readonly Polygon[]; width: number }[] },
  roads: { row: readonly Polygon[]; roads: readonly { id: string; roadClass: string; centreline: Pt[]; width: number }[] },
  /** Class the road standards know rear lanes by. */
  laneClass = 'laneway',
  hard?: HardSurface,
  parks: GradingPark[] = [],
): GradingLayoutInput {
  return {
    site,
    lots: fabric.lots.map((l) => ({ id: l.id, polygon: l.polygon, envelope: l.envelope, kind: l.kind, frontage: l.frontage })),
    row: [...roads.row],
    ...(hard ? { hard } : {}),
    ...(parks.length ? { parks } : {}),
    roads: roads.roads.map((r) => ({ id: r.id, roadClass: r.roadClass, centreline: r.centreline, width: r.width })),
    ...(fabric.lanes?.length ? { lanes: fabric.lanes.map((l) => ({ id: l.id, roadClass: laneClass, centreline: l.centreline, width: l.width, polygon: l.polygon })) } : {}),
  };
}

/** Area of the lots, for a quick sanity line. */
export const lotsArea = (lots: readonly { polygon: Polygon }[]) => lots.reduce((s, l) => s + polygonArea(l.polygon), 0);
