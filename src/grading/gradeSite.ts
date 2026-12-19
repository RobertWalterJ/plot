/**
 * gradeSite: the whole preliminary grading pipeline as one pure function, so
 * it can run in a Web Worker. Inputs are plain data; outputs are plain data
 * and typed arrays (transferable).
 *
 * Stages: existing surface -> road profiles -> lot grading (rule-based) ->
 * proposed TIN -> grid analysis (drainage, depressions, catchments) -> checks
 * -> earthwork -> stormwater and water balance estimates.
 *
 * A P.Eng. must design and seal the final grading plan; an Ontario Land
 * Surveyor prepares the topographic survey. Nothing here is a design.
 */
import { offset, pointInPolygon, polygonArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { combineRulesets, type LoadedRuleset, type ResolveOptions } from '../rules/index.ts';
import { inletCatchments, rasterizeLandUse, type InletCatchment, type LandUsePolygon } from '../stormwater/catchments.ts';
import { runoffCoefficient } from '../stormwater/rational.ts';
import { modifiedRationalStorage, type StorageEstimate, type StorageInput } from '../stormwater/storage.ts';
import { waterBalanceEstimate, type LidFeature, type WaterBalanceEstimate } from '../stormwater/waterBalance.ts';
import { cellAt, cellX, cellY, likeGrid, makeGrid, sampleGrid, type Grid } from '../terrain/grid.ts';
import { analyseDrainage, type DrainageAnalysis } from '../terrain/hydrology.ts';
import { buildTin, elevationAt, sampleTinToGrid, type Tin } from '../terrain/tin.ts';
import type { Pt3, TerrainWarning } from '../terrain/types.ts';
import { runChecks } from './checks.ts';
import { earthwork, type EarthworkResult } from './earthwork.ts';
import { designLots, type DNode } from './lotDesign.ts';
import { houseFootprint, lotFrame, rowSegments } from './lotFrame.ts';
import { RuleBook } from './rulebook.ts';
import { nearestRoadElevation, profileRoad } from './roadProfile.ts';
import type {
  GradingLayout, GradingParams, GradingViolation, Inlet, LotGrading, NotChecked, Pin, RetainingWall, RoadProfile, SpotElevation, SwaleResult,
} from './types.ts';

export interface GradeSiteInput {
  /** Existing ground: a TIN (from a survey) or a grid (from a DEM). */
  existing: Tin | Grid;
  /** Set when the surface comes from a DEM or contours only. A grid is always treated as planning-only. */
  planningOnly?: boolean;
  layout: GradingLayout & { site?: Polygon };
  /** Grading, stormwater, water balance and excess soil rulesets, loaded and combined. */
  rules: LoadedRuleset | readonly LoadedRuleset[];
  resolveOptions?: ResolveOptions;
  params?: GradingParams;
  pins?: readonly Pin[];
  stormwater?: {
    /** Return periods to compute inlet flows for. Default: the ruleset's pre and post release storms. */
    returnPeriods?: readonly number[];
    tcMinutes?: number;
    /** Pre-development runoff coefficient. Default: the ruleset's "park" coefficient. */
    preDevelopmentC?: number;
    preDevelopmentImperviousPercent?: number;
    sewerCapacity?: number;
    /** Land use class for ground outside lots and right-of-way. Default 'park'. */
    fallbackLandUse?: string;
  };
  waterBalance?: {
    lid?: readonly LidFeature[];
    perviousRetentionDepth?: number;
    /** Share of the right-of-way area treated as impervious. Default 1. */
    roadImperviousShare?: number;
    /** Driveway area per lot with a house (m2). Default 0 (not included). */
    drivewayAreaPerLot?: number;
  };
}

export interface GradeSiteResult {
  /** Always set: this is preliminary and needs a P.Eng. */
  disclaimer: string;
  existing: { grid: Grid; drainage: DrainageAnalysis; planningOnly: boolean };
  roads: RoadProfile[];
  lots: LotGrading[];
  swales: SwaleResult[];
  spotElevations: SpotElevation[];
  inlets: (Inlet & { source: string })[];
  proposed: { tin: Tin; grid: Grid; drainage: DrainageAnalysis; burned: Grid };
  retainingWalls: RetainingWall[];
  violations: GradingViolation[];
  notChecked: NotChecked[];
  earthwork: EarthworkResult;
  stormwater: {
    catchments: Record<string, InletCatchment[]>;
    storage: StorageEstimate | null;
    postC: number;
    gradedArea: number;
    estimate: true;
  };
  waterBalance: WaterBalanceEstimate;
  warnings: TerrainWarning[];
  notes: string[];
}

export const GRADING_DISCLAIMER =
  'Preliminary grading for planning only. A P.Eng. must design and seal the final grading plan, and an Ontario Land Surveyor prepares the topographic survey. Volumes, flows and retention figures are estimates.';

const isTin = (e: Tin | Grid): e is Tin => 'triangles' in e;

export function gradeSite(input: GradeSiteInput): GradeSiteResult {
  const params = input.params ?? {};
  const pins = input.pins ?? [];
  const loaded = Array.isArray(input.rules) ? combineRulesets(...(input.rules as LoadedRuleset[])) : (input.rules as LoadedRuleset);
  const rb = new RuleBook(loaded, input.resolveOptions);
  const notes: string[] = [];
  const warnings: TerrainWarning[] = [];
  const { layout } = input;
  const cell = params.gridCell ?? 2;

  // ---- existing ground ----------------------------------------------------------------------
  const ground = isTin(input.existing)
    ? (x: number, y: number) => elevationAt(input.existing as Tin, x, y)
    : (x: number, y: number) => sampleGrid(input.existing as Grid, x, y);
  const eb = isTin(input.existing) ? input.existing.bounds : (() => { const g = input.existing as Grid; return { minX: g.x0 - g.cell / 2, minY: g.y0 - g.cell / 2, maxX: g.x0 + (g.nx - 0.5) * g.cell, maxY: g.y0 + (g.ny - 0.5) * g.cell }; })();
  const template = makeGrid(eb, cell);
  const existingGrid: Grid = isTin(input.existing)
    ? sampleTinToGrid(input.existing, template)
    : (() => { const g = likeGrid(template); for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) g.z[j * g.nx + i] = ground(cellX(g, i), cellY(g, j)); return g; })();
  const planningOnly = input.planningOnly ?? !isTin(input.existing);
  if (planningOnly) {
    warnings.push({ code: 'planning-only', severity: 'warn', message: 'The existing ground is from a DEM or contours only. The results are planning-level and are not for grading design or export without a topographic survey.' });
  }
  const existingDrainage = analyseDrainage(existingGrid, { minDepressionDepth: params.minDepressionDepth });

  // ---- roads -----------------------------------------------------------------------------------
  const interval = params.stationInterval ?? rb.value('grading.spot.roadCentreline.interval.max') ?? 10;
  const violations: GradingViolation[] = [];
  const profiles: RoadProfile[] = [];
  const rollPins = pins.filter((p): p is Extract<Pin, { kind: 'roadStation' }> => p.kind === 'roadStation');
  for (const road of layout.roads) {
    const r = profileRoad(road, ground, rb, { stationInterval: interval, smoothHalfWindow: params.smoothHalfWindow ?? 2, pins: rollPins });
    profiles.push(r.profile);
    violations.push(...r.violations);
  }
  const boulevard = (rb.value('grading.boulevard.slope.min') ?? 0) / 100;
  if (rb.value('grading.boulevard.slope.min') === null) notes.push('No boulevard slope rule: the street line is set at the road centreline level.');
  const halfPave = (roadId: string): number => {
    const road = layout.roads.find((r) => r.id === roadId);
    const w = road ? rb.value('road.pavement.width', { roadClass: road.roadClass }) : null;
    return w !== null ? w / 2 : params.pavementHalfWidth ?? 0;
  };
  if (!rb.has('road.pavement.width') && params.pavementHalfWidth === undefined) notes.push('Pavement width is not in the loaded rulesets: the boulevard rise is measured from the road centreline.');
  const streetZ = (x: number, y: number): number => {
    const r = nearestRoadElevation(profiles, layout.roads, x, y);
    if (!r) return ground(x, y);
    return r.z + boulevard * Math.max(0, r.dist - halfPave(r.roadId));
  };
  const centrelineZ = (x: number, y: number) => { const r = nearestRoadElevation(profiles, layout.roads, x, y); return r ? { z: r.z, roadId: r.roadId } : null; };

  // ---- lot design ------------------------------------------------------------------------------
  const segs = rowSegments(layout.row);
  const frames = layout.lots.map((lot) => lotFrame(lot, segs, houseFootprint(lot, params.houses?.[lot.id])));
  for (const f of frames) if (!f.hasFrontage) notes.push(`Lot ${f.lot.id} has no frontage on a right-of-way: its longest edge was used as the front.`);
  const design = designLots(frames, { rb, params, pins, ground, streetZ, centrelineZ });
  notes.push(...design.notes);

  // ---- proposed TIN ----------------------------------------------------------------------------
  const nodePt = (n: DNode): Pt3 => ({ x: n.x, y: n.y, z: n.z });
  const points: Pt3[] = [...design.registry.nodes.values()].map(nodePt);
  const breaklines: Pt3[][] = design.lines.map((l) => {
    const v = l.nodes.map((k) => nodePt(design.registry.nodes.get(k)!));
    return l.closed ? [...v, v[0]!] : v;
  });
  for (const prof of profiles) {
    const v = prof.stations.map((s) => ({ x: s.x, y: s.y, z: s.z }));
    points.push(...v);
    breaklines.push(v);
  }
  const lotPolys = layout.lots.map((l) => l.polygon);
  const designArea: Polygon[] = union([...lotPolys, ...layout.row]);
  const buffer = params.tieInBuffer ?? 5;
  const keepOut = buffer > 0 ? offset(designArea, buffer) : designArea;
  const outside = (p: Pt) => !keepOut.some((poly) => pointInPolygon(p, poly));
  if (isTin(input.existing)) {
    const ex = input.existing;
    for (let i = 0; i < ex.x.length; i++) if (outside({ x: ex.x[i]!, y: ex.y[i]! })) points.push({ x: ex.x[i]!, y: ex.y[i]!, z: ex.z[i]! });
  }
  const spacing = params.tieInSpacing ?? 10;
  for (let x = eb.minX; x <= eb.maxX + 1e-9; x += spacing) for (let y = eb.minY; y <= eb.maxY + 1e-9; y += spacing) {
    const p = { x, y };
    if (!outside(p)) continue;
    const zz = ground(x, y);
    if (!Number.isNaN(zz)) points.push({ x, y, z: zz });
  }
  const tin = buildTin({ points, breaklines });
  warnings.push(...tin.warnings);

  // ---- grids ----------------------------------------------------------------------------------
  const surfaceGrid = sampleTinToGrid(tin, template);
  const burned: Grid = { ...surfaceGrid, z: Float64Array.from(surfaceGrid.z) };
  const burn = (line: { x: number; y: number; z: number }[]) => {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i]!, b = line[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(len / (cell / 2)));
      for (let k = 0; k <= n; k++) {
        const t = k / n, ci = cellAt(burned, a.x + t * (b.x - a.x), a.y + t * (b.y - a.y));
        if (ci >= 0 && !Number.isNaN(burned.z[ci]!)) burned.z[ci] = Math.min(burned.z[ci]!, a.z + t * (b.z - a.z));
      }
    }
  };
  for (const sw of design.swales) burn(sw.inv.map((k) => design.registry.nodes.get(k)!));
  for (const prof of profiles) burn(prof.stations.map((s) => ({ x: s.x, y: s.y, z: s.z })));

  // ---- inlets -----------------------------------------------------------------------------------
  const inlets: (Inlet & { source: string })[] = [];
  if (params.autoInlets !== false) {
    for (const k of design.rearCorners) { const n = design.registry.nodes.get(k)!; inlets.push({ id: `RYCB-${inlets.length + 1}`, x: n.x, y: n.y, z: n.z, source: 'rear yard catch basin at a rear swale low point' }); }
    for (const prof of profiles) for (const p of prof.lowPoints) inlets.push({ id: `CB-${prof.roadId}-${inlets.length + 1}`, x: p.x, y: p.y, source: 'road low point' });
  }
  for (const q of params.inlets ?? []) inlets.push({ ...q, source: 'user' });
  const inletCells: { id: string; cell: number }[] = [];
  for (const q of inlets) {
    const ci = cellAt(burned, q.x, q.y);
    if (ci < 0 || Number.isNaN(burned.z[ci]!)) continue;
    if (q.z !== undefined) burned.z[ci] = Math.min(burned.z[ci]!, q.z);
    inletCells.push({ id: q.id, cell: ci });
  }
  const proposedDrainage = analyseDrainage(burned, { outlets: inletCells.map((q) => q.cell), minDepressionDepth: params.minDepressionDepth });

  // ---- land use and graded area -------------------------------------------------------------
  const fallbackUse = input.stormwater?.fallbackLandUse ?? 'park';
  const useOf = (k: string | undefined) => (k === 'semi-detached' ? 'semiDetached' : k === 'townhouse' ? 'townhouse' : 'singleFamily');
  const layers: LandUsePolygon[] = [
    ...layout.row.map((p) => ({ polygon: p, landUse: 'densePaved' })),
    ...layout.lots.map((l) => ({ polygon: l.polygon, landUse: useOf(l.kind) })),
  ];
  const landUse = rasterizeLandUse(burned, layers, fallbackUse);
  const graded = new Uint8Array(landUse.codes.length);
  for (let c = 0; c < graded.length; c++) graded[c] = landUse.codes[c] !== 0 ? 1 : 0;

  // ---- checks ---------------------------------------------------------------------------------
  const checks = runChecks({
    rb, tin, design, grid: burned, accumulation: proposedDrainage.accumulation, depressions: proposedDrainage.depressions, graded, existing: ground,
    site: layout.site ? { outer: layout.site.outer } : undefined,
  });
  violations.push(...checks.violations);

  // ---- earthwork --------------------------------------------------------------------------------
  const work = earthwork(existingGrid, surfaceGrid, graded, params.fillPerCut ?? 1, rb.value('excessSoil.registryNotice.volume.max'));

  // ---- stormwater ------------------------------------------------------------------------------
  const preT = rb.value('stormwater.release.preReturnPeriod'), postT = rb.value('stormwater.release.postReturnPeriod');
  const rps = input.stormwater?.returnPeriods ?? [preT, postT].filter((v): v is number => v !== null);
  const catchments: Record<string, InletCatchment[]> = {};
  for (const rp of rps) {
    catchments[String(rp)] = inletCatchments(rb, {
      grid: burned, outletOf: proposedDrainage.outletOf, inlets: inletCells, landUse, returnPeriod: rp, tcMinutes: input.stormwater?.tcMinutes,
      valid: graded,
    });
  }
  let gradedArea = 0, cArea = 0;
  const coef = landUse.classes.map((k) => runoffCoefficient(rb, k));
  for (let c = 0; c < graded.length; c++) if (graded[c]) { gradedArea += cell * cell; cArea += (coef[landUse.codes[c]!] ?? 0) * cell * cell; }
  const postC = gradedArea > 0 ? cArea / gradedArea : 0;
  const preC = input.stormwater?.preDevelopmentC ?? runoffCoefficient(rb, fallbackUse);
  let storage: StorageEstimate | null = null;
  if (preC !== null && gradedArea > 0) {
    const si: StorageInput = {
      areaM2: gradedArea, postC, preC, preImperviousPercent: input.stormwater?.preDevelopmentImperviousPercent,
      postTcMinutes: input.stormwater?.tcMinutes, preTcMinutes: input.stormwater?.tcMinutes, sewerCapacity: input.stormwater?.sewerCapacity,
    };
    storage = modifiedRationalStorage(rb, si);
    if (input.stormwater?.preDevelopmentC === undefined) notes.push(`Pre-development runoff coefficient taken as the ruleset's "${fallbackUse}" value (${preC}). Give preDevelopmentC if the site was different.`);
  }

  // ---- water balance ---------------------------------------------------------------------------
  const wb = input.waterBalance ?? {};
  const rowArea = layout.row.reduce((s, p) => s + polygonArea(p), 0);
  const roofArea = frames.reduce((s, f) => s + (f.house ? polygonArea({ outer: f.house, holes: [] }) : 0), 0);
  const drives = (wb.drivewayAreaPerLot ?? 0) * frames.filter((f) => f.house).length;
  const impervious = roofArea + drives + rowArea * (wb.roadImperviousShare ?? 1);
  const siteArea = layout.site ? polygonArea(layout.site) : gradedArea;
  const water = waterBalanceEstimate(rb, { siteArea, imperviousArea: impervious, lid: wb.lid, perviousRetentionDepth: wb.perviousRetentionDepth });
  water.notes.push(`Impervious area counts house footprints (the building envelope unless houses are given), ${wb.drivewayAreaPerLot ? 'driveways as given' : 'no driveways'}, and ${Math.round((wb.roadImperviousShare ?? 1) * 100)}% of the right-of-way.`);

  // ---- spot elevations ---------------------------------------------------------------------------
  const spots: SpotElevation[] = [];
  const zt = (p: Pt) => elevationAt(tin, p.x, p.y);
  for (const lot of design.lots) {
    lot.frame.ring.forEach((p, i) => { const zz = zt(p); if (!Number.isNaN(zz)) spots.push({ x: p.x, y: p.y, z: zz, kind: 'lot corner', ref: `${lot.frame.lot.id}:${i}` }); });
    for (const k of lot.houseNodes) { const n = design.registry.nodes.get(k)!; spots.push({ x: n.x, y: n.y, z: n.z, kind: 'house corner', ref: lot.frame.lot.id }); }
  }
  for (const n of design.registry.nodes.values()) if (n.role === 'ridge') spots.push({ x: n.x, y: n.y, z: n.z, kind: 'swale high point', ref: n.key });
  for (const prof of profiles) for (const s of prof.stations) spots.push({ x: s.x, y: s.y, z: s.z, kind: 'road centreline', ref: prof.roadId });

  const lotsOut = design.lots.map((l) => l.grading);
  return {
    disclaimer: GRADING_DISCLAIMER,
    existing: { grid: existingGrid, drainage: existingDrainage, planningOnly },
    roads: profiles, lots: lotsOut, swales: checks.swales, spotElevations: spots, inlets,
    proposed: { tin, grid: surfaceGrid, drainage: proposedDrainage, burned },
    retainingWalls: checks.retainingWalls, violations, notChecked: [...rb.notChecked.values()], earthwork: work,
    stormwater: { catchments, storage, postC, gradedArea, estimate: true },
    waterBalance: water, warnings, notes,
  };
}
