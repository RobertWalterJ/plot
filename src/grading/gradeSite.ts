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
import { bounds, closestOnSegment, offset, pointInPolygon, polygonArea, union, type Polygon, type Pt } from '../geometry/index.ts';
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
import { balanceRoads } from './balance.ts';
import { earthwork, earthworkByRegion, type EarthworkResult } from './earthwork.ts';
import { designLots, type DNode } from './lotDesign.ts';
import { houseFootprint, lotFrame, rowSegments, STREET_EDGE_TOLERANCE } from './lotFrame.ts';
import { gradePark, type ParkEdge, type ParkGrading, type ParkSurface } from './parkGrade.ts';
import { RuleBook } from './rulebook.ts';
import { nearestRoadElevation, profileRoad, reconcileJunctions, refreshProfile, roadJunctions, roadViolations } from './roadProfile.ts';
import type {
  GradingLayout, GradingParams, BalanceSummary, GradingViolation, Inlet, LotGrading, NotChecked, Pin, RetainingWall, RoadProfile, SpotElevation, SwaleResult,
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
    /** Hard surface worked out from the layout itself (m2), in place of the envelopes and the area per lot. */
    hard?: HardSurface;
  };
}

/** Hard surface off the streets (m2), as the layout draws it. */
export interface HardSurface {
  /** Houses, porches and detached garages. */
  roofs: number;
  driveways: number;
  /** Buildings, parking and walkways of blocks with a layout of their own. */
  blocks: number;
  /** Blocks that will hold buildings but have no layout yet, so nothing is counted for them. */
  uncounted: string[];
}

export interface GradeSiteResult {
  /** Always set: this is preliminary and needs a P.Eng. */
  disclaimer: string;
  existing: { grid: Grid; drainage: DrainageAnalysis; planningOnly: boolean };
  roads: RoadProfile[];
  lots: LotGrading[];
  swales: SwaleResult[];
  /** Each park graded, in the order given. A park too small for a surface of its own is left out. */
  parks: ParkGrading[];
  spotElevations: SpotElevation[];
  inlets: (Inlet & { source: string })[];
  proposed: { tin: Tin; grid: Grid; drainage: DrainageAnalysis; burned: Grid };
  retainingWalls: RetainingWall[];
  /** How street levels were moved to balance cut and fill. Null when balancing was off. */
  balance: BalanceSummary | null;
  violations: GradingViolation[];
  notChecked: NotChecked[];
  earthwork: EarthworkResult;
  stormwater: {
    catchments: Record<string, InletCatchment[]>;
    storage: StorageEstimate | null;
    /** Null where a land use has no runoff coefficient: named in `missing`. */
    postC: number | null;
    missing: string[];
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
  const rollPins = pins.filter((p): p is Extract<Pin, { kind: 'roadStation' }> => p.kind === 'roadStation');
  const junctions = roadJunctions(layout.roads);
  const profiled = layout.roads.map((road) => profileRoad(road, ground, rb, { stationInterval: interval, smoothHalfWindow: params.smoothHalfWindow ?? 2, pins: rollPins, junctions: junctions.get(road.id) }));
  const blend = params.junctionBlend ?? 3 * interval;
  /** The road profiles for a vertical shift of each road: levels moved, junctions given one level, grades held. */
  const profilesFor = (shifts: readonly number[]): RoadProfile[] => {
    const levels = new Map<string, number[]>();
    profiled.forEach((r, i) => levels.set(r.profile.roadId, r.profile.stations.map((q, k) => (r.locked[k] ? q.z : q.z + shifts[i]!))));
    const fixed = reconcileJunctions(profiled, levels, blend);
    return profiled.map((r, i) => {
      const z = fixed.get(r.profile.roadId)!;
      const prof: RoadProfile = { ...r.profile, stations: r.profile.stations.map((q, k) => ({ ...q, z: z[k]! })), shift: shifts[i]! };
      refreshProfile(prof);
      return prof;
    });
  };
  let profiles = profilesFor(profiled.map(() => 0));
  const lanes = layout.lanes ?? [];
  const boulevard = (rb.value('grading.boulevard.slope.min') ?? 0) / 100;
  if (rb.value('grading.boulevard.slope.min') === null) notes.push('No boulevard slope rule: the street line is set at the road centreline level. That is not a minimum of zero: ask the municipality.');
  const halfPave = (roadId: string): number => {
    const road = layout.roads.find((r) => r.id === roadId);
    const w = road ? rb.value('road.pavement.width', { roadClass: road.roadClass }) : null;
    return w !== null ? w / 2 : params.pavementHalfWidth ?? 0;
  };
  if (!rb.has('road.pavement.width') && params.pavementHalfWidth === undefined) notes.push('Pavement width is not in the loaded rulesets: the boulevard rise is measured from the road centreline.');

  /** The street line's level at a point, from a set of street profiles. */
  const streetLevel = (profs: RoadProfile[]) => (x: number, y: number): number => {
    const r = nearestRoadElevation(profs, layout.roads, x, y);
    if (!r) return ground(x, y);
    return r.z + boulevard * Math.max(0, r.dist - halfPave(r.roadId));
  };
  /** The other lane each end of a lane stands on, where it ends at one and not at a street. */
  const meets = lanes.map((l) => [l.centreline[0]!, l.centreline[l.centreline.length - 1]!].map((q) => lanes.findIndex((m) => m !== l && m.polygon.some((g) => g.outer.some((a, i) => closestOnSegment(q, a, g.outer[(i + 1) % g.outer.length]!).dist <= STREET_EDGE_TOLERANCE))
    && !layout.row.some((g) => [g.outer, ...g.holes].some((r) => r.some((a, i) => closestOnSegment(q, a, r[(i + 1) % r.length]!).dist <= STREET_EDGE_TOLERANCE))))));
  /** Rear lanes run between the street lines they meet and follow the ground in between, so they move with the streets. One that ends at another lane takes its level there, so that lane is graded first. */
  const laneProfiles = (profs: RoadProfile[]): RoadProfile[] => {
    const street = streetLevel(profs), done: (RoadProfile | undefined)[] = lanes.map(() => undefined);
    const grade = (i: number, open: readonly number[]): RoadProfile => {
      const l = lanes[i]!, level = (q: Pt, on: number): number => (on < 0 || open.includes(on) ? street(q.x, q.y) : nearestRoadElevation([done[on] ??= grade(on, [...open, i])], [lanes[on]!], q.x, q.y)?.z ?? street(q.x, q.y));
      const a = l.centreline[0]!, b = l.centreline[l.centreline.length - 1]!;
      const p = profileRoad(l, ground, rb, { stationInterval: interval, smoothHalfWindow: params.smoothHalfWindow ?? 2, pins: rollPins, ends: [level(a, meets[i]![0]!), level(b, meets[i]![1]!)] }).profile;
      // An end that is low runs out to the street: only a sag along the lane needs a catch basin.
      p.lowPoints = p.lowPoints.filter((q) => [a, b].every((e) => Math.hypot(q.x - e.x, q.y - e.y) > 1e-6));
      return p;
    };
    return lanes.map((_, i) => done[i] ??= grade(i, [i]));
  };
  const laneHalf = new Map(lanes.map((l) => [l.id, rb.value('road.pavement.width', { roadClass: l.roadClass })]));

  // ---- lot frames and land use (they do not depend on the road levels) ------------------------------
  const segs = rowSegments(layout.row), laneLand = lanes.flatMap((l) => l.polygon), laneSegs = rowSegments(laneLand);
  const frames = layout.lots.map((lot) => lotFrame(lot, segs, houseFootprint(lot, params.houses?.[lot.id]), laneSegs));
  for (const f of frames) if (!f.hasFrontage) notes.push(`Lot ${f.lot.id} has no frontage on a right-of-way: its longest edge was used as the front.`);
  const fallbackUse = input.stormwater?.fallbackLandUse ?? 'park';
  const useOf = (k: string | undefined) => (k === 'semi-detached' ? 'semiDetached' : k === 'townhouse' ? 'townhouse' : 'singleFamily');
  const layers: LandUsePolygon[] = [
    ...[...layout.row, ...laneLand].map((p) => ({ polygon: p, landUse: 'densePaved' })),
    ...layout.lots.map((l) => ({ polygon: l.polygon, landUse: useOf(l.kind) })),
  ];
  const parks = layout.parks ?? [];
  const landUse = rasterizeLandUse(existingGrid, [...parks.map((k) => ({ polygon: k.polygon, landUse: 'park' })), ...layers], fallbackUse);
  const built0 = rasterizeLandUse(existingGrid, layers.map((l) => ({ ...l, landUse: 'built' })), 'none').codes;
  const parkOf = rasterizeLandUse(existingGrid, parks.map((k, i) => ({ polygon: k.polygon, landUse: String(i) })), 'none').codes;
  /** Lots, streets and lanes: what the street levels are balanced over. `graded` adds the parks, which balance themselves. */
  const developed = Uint8Array.from(built0, (v) => (v ? 1 : 0));
  const graded = Uint8Array.from(built0, (v, c) => (v || parkOf[c] ? 1 : 0));

  // ---- design and proposed TIN for a set of road profiles ---------------------------------------------
  const lotPolys = layout.lots.map((l) => l.polygon);
  const designArea: Polygon[] = union([...lotPolys, ...layout.row, ...laneLand]);
  const buffer = params.tieInBuffer ?? 5;
  const keepOut = buffer > 0 ? offset(designArea, buffer) : designArea;
  const outside = (p: Pt) => !keepOut.some((poly) => pointInPolygon(p, poly));
  const tieIn: Pt3[] = [];
  if (isTin(input.existing)) {
    const ex = input.existing;
    for (let i = 0; i < ex.x.length; i++) if (outside({ x: ex.x[i]!, y: ex.y[i]! })) tieIn.push({ x: ex.x[i]!, y: ex.y[i]!, z: ex.z[i]! });
  }
  const spacing = params.tieInSpacing ?? 10;
  for (let x = eb.minX; x <= eb.maxX + 1e-9; x += spacing) for (let y = eb.minY; y <= eb.maxY + 1e-9; y += spacing) {
    const p = { x, y };
    if (!outside(p)) continue;
    const zz = ground(x, y);
    if (!Number.isNaN(zz)) tieIn.push({ x, y, z: zz });
  }
  const nodePt = (n: DNode): Pt3 => ({ x: n.x, y: n.y, z: n.z });
  const build = (profs: RoadProfile[], withParks = false) => {
    const streetZ = streetLevel(profs), lp = laneProfiles(profs);
    // A lane is paved from edge to edge unless the road standard gives it a narrower pavement.
    const laneZ = (x: number, y: number): number => {
      const r = nearestRoadElevation(lp, lanes, x, y);
      if (!r) return streetZ(x, y);
      const half = laneHalf.get(r.roadId);
      return r.z + (half ? boulevard * Math.max(0, r.dist - half / 2) : 0);
    };
    const centrelineZ = (x: number, y: number) => { const r = nearestRoadElevation(profs, layout.roads, x, y); return r ? { z: r.z, roadId: r.roadId } : null; };
    const design = designLots(frames, { rb, params, pins, ground, streetZ, centrelineZ, ...(lanes.length ? { laneZ } : {}) });
    const points: Pt3[] = [...design.registry.nodes.values()].map(nodePt);
    const breaklines: Pt3[][] = design.lines.map((l) => {
      const v = l.nodes.map((k) => nodePt(design.registry.nodes.get(k)!));
      return l.closed ? [...v, v[0]!] : v;
    });
    for (const prof of [...profs, ...lp]) {
      const v = prof.stations.map((q) => ({ x: q.x, y: q.y, z: q.z }));
      points.push(...v);
      breaklines.push(v);
    }
    // The streets are set with the parks as they are now; their own ground takes its place once a park is graded.
    const inPlace = points.length;
    points.push(...tieIn);
    let tin = buildTin({ points, breaklines });
    const made: { index: number; surface: ParkSurface }[] = [];
    if (withParks && parks.length) {
      const first = tin, spotPins = pins.filter((p): p is Extract<Pin, { kind: 'spot' }> => p.kind === 'spot');
      const beside = (ps: readonly Polygon[], q: Pt) => ps.some((p) => [p.outer, ...p.holes].some((r) => r.some((a, i) => closestOnSegment(q, a, r[(i + 1) % r.length]!).dist <= STREET_EDGE_TOLERANCE)));
      const near = (ps: readonly Polygon[], k: Polygon) => { const b = bounds(k.outer); return ps.filter((p) => { const o = bounds(p.outer); return o.minX < b.maxX + 1 && o.maxX > b.minX - 1 && o.minY < b.maxY + 1 && o.maxY > b.minY - 1; }); };
      parks.forEach((park, index) => {
        const byStreet = near(layout.row, park.polygon), byLane = near(laneLand, park.polygon), byLot = near(lotPolys, park.polygon);
        const edge = (q: Pt): ParkEdge => (beside(byStreet, q) ? { z: streetZ(q.x, q.y), kind: 'street' } : beside(byLane, q) ? { z: laneZ(q.x, q.y), kind: 'street' }
          : beside(byLot, q) ? { z: elevationAt(first, q.x, q.y), kind: 'lot' } : { z: ground(q.x, q.y), kind: 'ground' });
        const surface = gradePark({ park, edge, ground, pins: spotPins, fillPerCut: params.fillPerCut ?? 1, spacing: cell });
        if (surface) { made.push({ index, surface }); points.push(...surface.points); breaklines.push(...surface.breaklines); }
      });
      if (made.length) {
        const kept = new Set(made.map((m) => m.index)), covered = offset(parks.filter((_, i) => kept.has(i)).map((k) => k.polygon), buffer);
        points.splice(inPlace, tieIn.length, ...tieIn.filter((q) => !covered.some((p) => pointInPolygon(q, p))));
        tin = buildTin({ points, breaklines });
      }
    }
    return { design, tin, made, surface: sampleTinToGrid(tin, template) };
  };

  // ---- balance cut and fill by moving each street up or down as a whole ---------------------------------
  const nearestRoad = (x: number, y: number): number => {
    let best = -1, bd = Infinity;
    layout.roads.forEach((road, i) => {
      for (let k = 0; k + 1 < road.centreline.length; k++) {
        const c = closestOnSegment({ x, y }, road.centreline[k]!, road.centreline[k + 1]!);
        if (c.dist < bd) { bd = c.dist; best = i; }
      }
    });
    return best;
  };
  const region = new Int16Array(graded.length).fill(-1);
  for (let c = 0; c < graded.length; c++) if (developed[c]) region[c] = nearestRoad(cellX(existingGrid, c % existingGrid.nx), cellY(existingGrid, Math.floor(c / existingGrid.nx)));
  const fpc = params.fillPerCut ?? 1;
  let balance: BalanceSummary | null = null;
  if (params.balanceEarthwork !== false && profiled.length > 0 && layout.lots.length > 0) {
    const bal = balanceRoads({
      roadIds: layout.roads.map((r) => r.id), fixed: new Set(profiled.filter((r) => r.pinned).map((r) => r.profile.roadId)),
      trial: (sh) => earthworkByRegion(existingGrid, build(profilesFor(sh)).surface, developed, region, layout.roads.length),
      fillPerCut: fpc, maxShift: params.maxRoadShift ?? 1.5, tolerance: params.balanceTolerance ?? 0.03, maxIterations: params.balanceIterations ?? 8,
    });
    profiles = profilesFor(bal.shifts);
    balance = {
      before: { cut: bal.before.cut, fill: bal.before.fill }, after: { cut: bal.after.cut, fill: bal.after.fill },
      shifts: layout.roads.map((r, i) => ({ roadId: r.id, shift: bal.shifts[i]! })), iterations: bal.iterations, converged: bal.converged, limited: bal.limited,
    };
    const named = (id: string) => `Street ${layout.roads.findIndex((r) => r.id === id) + 1}`;
    const moved = layout.roads.map((r, i) => ({ r, s: bal.shifts[i]! })).filter((q) => Math.abs(q.s) >= 0.005);
    if (moved.length) notes.push(`Street levels were moved to balance cut and fill: ${moved.map((q) => `${named(q.r.id)} ${q.s < 0 ? 'down' : 'up'} ${Math.abs(q.s).toFixed(2)} m`).join(', ')}. Grades are unchanged.`);
    if (bal.limited.length) notes.push(`${bal.limited.map(named).join(', ')} reached the shift limit and cut and fill there are not balanced.`);
  }
  profiles.forEach((prof, i) => { if (prof.stations.some((q) => Number.isFinite(q.existing))) violations.push(...roadViolations(prof, rb, layout.roads[i]!)); });
  const built = build(profiles, true);
  if (lanes.length) {
    const lp = laneProfiles(profiles);
    lp.forEach((p, i) => { if (p.stations.some((q) => Number.isFinite(q.existing))) violations.push(...roadViolations(p, rb, lanes[i]!)); });
    profiles = [...profiles, ...lp];
  }
  const { design, tin } = built;
  notes.push(...design.notes);
  warnings.push(...tin.warnings);

  // ---- grids ----------------------------------------------------------------------------------
  const surfaceGrid = built.surface;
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
  if (params.autoInlets !== false) for (const { index, surface } of built.made) for (const q of surface.basins) inlets.push({ id: `CB-${parks[index]!.id}-${inlets.length + 1}`, x: q.x, y: q.y, z: q.z, source: 'park catch basin' });
  for (const q of params.inlets ?? []) inlets.push({ ...q, source: 'user' });
  const inletCells: { id: string; cell: number }[] = [];
  for (const q of inlets) {
    const ci = cellAt(burned, q.x, q.y);
    if (ci < 0 || Number.isNaN(burned.z[ci]!)) continue;
    if (q.z !== undefined) burned.z[ci] = Math.min(burned.z[ci]!, q.z);
    inletCells.push({ id: q.id, cell: ci });
  }
  const proposedDrainage = analyseDrainage(burned, { outlets: inletCells.map((q) => q.cell), minDepressionDepth: params.minDepressionDepth });

  // ---- checks ---------------------------------------------------------------------------------
  const checks = runChecks({
    rb, tin, design, grid: burned, accumulation: proposedDrainage.accumulation, depressions: proposedDrainage.depressions, graded: developed, existing: ground,
    site: layout.site ? { outer: layout.site.outer } : undefined,
  });
  violations.push(...checks.violations);

  // ---- earthwork --------------------------------------------------------------------------------
  const work = earthwork(existingGrid, surfaceGrid, graded, params.fillPerCut ?? 1, rb.value('excessSoil.registryNotice.volume.max'));

  const inPark = Int16Array.from(parkOf, (k, c) => (k && !developed[c] ? k - 1 : -1)), perPark = parks.length ? earthworkByRegion(existingGrid, surfaceGrid, graded, inPark, parks.length) : [];
  const parkOut: ParkGrading[] = built.made.map(({ index, surface }) => ({ ...surface.report, cut: perPark[index]!.cut, fill: perPark[index]!.fill }));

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
  const bare = new Set<string>();
  const coef = landUse.classes.map((k) => runoffCoefficient(rb, k));
  for (let c = 0; c < graded.length; c++) if (graded[c]) { const k = landUse.codes[c]!, v = coef[k]!; gradedArea += cell * cell; if (v === null) bare.add(landUse.classes[k]!); else cArea += v * cell * cell; }
  const missing = [...bare], postC = missing.length ? null : gradedArea > 0 ? cArea / gradedArea : 0;
  const preC = input.stormwater?.preDevelopmentC ?? runoffCoefficient(rb, fallbackUse);
  let storage: StorageEstimate | null = null;
  if (preC !== null && postC !== null && gradedArea > 0) {
    const si: StorageInput = {
      areaM2: gradedArea, postC, preC, preImperviousPercent: input.stormwater?.preDevelopmentImperviousPercent,
      postTcMinutes: input.stormwater?.tcMinutes, preTcMinutes: input.stormwater?.tcMinutes, sewerCapacity: input.stormwater?.sewerCapacity,
    };
    storage = modifiedRationalStorage(rb, si);
    if (input.stormwater?.preDevelopmentC === undefined) notes.push(`Pre-development runoff coefficient taken as the ruleset's "${fallbackUse}" value (${preC}). Give preDevelopmentC if the site was different.`);
  }

  // ---- water balance ---------------------------------------------------------------------------
  const wb = input.waterBalance ?? {};
  const rowArea = [...layout.row, ...laneLand].reduce((s, p) => s + polygonArea(p), 0);
  const roofArea = frames.reduce((s, f) => s + (f.house ? polygonArea({ outer: f.house, holes: [] }) : 0), 0);
  const drives = (wb.drivewayAreaPerLot ?? 0) * frames.filter((f) => f.house).length;
  const offStreet = wb.hard ? wb.hard.roofs + wb.hard.driveways + wb.hard.blocks : roofArea + drives;
  const impervious = offStreet + rowArea * (wb.roadImperviousShare ?? 1);
  const siteArea = layout.site ? polygonArea(layout.site) : gradedArea;
  const water = waterBalanceEstimate(rb, { siteArea, imperviousArea: impervious, lid: wb.lid, perviousRetentionDepth: wb.perviousRetentionDepth });
  if (wb.hard) {
    water.notes.push(`Impervious area counts the houses, garages and driveways drawn, the buildings and parking of blocks laid out, and ${Math.round((wb.roadImperviousShare ?? 1) * 100)}% of the right-of-way.`);
    if (wb.hard.uncounted.length) water.notes.push(`Not counted, because it has no layout yet: ${wb.hard.uncounted.join(', ')}. The volume to retain will be larger.`);
  } else water.notes.push(`Impervious area counts house footprints (the building envelope unless houses are given), ${wb.drivewayAreaPerLot ? 'driveways as given' : 'no driveways'}, and ${Math.round((wb.roadImperviousShare ?? 1) * 100)}% of the right-of-way.`);

  // ---- spot elevations ---------------------------------------------------------------------------
  const spots: SpotElevation[] = [];
  const zt = (p: Pt) => elevationAt(tin, p.x, p.y);
  for (const lot of design.lots) {
    lot.frame.ring.forEach((p, i) => { const zz = zt(p); if (!Number.isNaN(zz)) spots.push({ x: p.x, y: p.y, z: zz, kind: 'lot corner', ref: `${lot.frame.lot.id}:${i}` }); });
    for (const k of lot.houseNodes) { const n = design.registry.nodes.get(k)!; spots.push({ x: n.x, y: n.y, z: n.z, kind: 'house corner', ref: lot.frame.lot.id }); }
  }
  for (const n of design.registry.nodes.values()) if (n.role === 'ridge') spots.push({ x: n.x, y: n.y, z: n.z, kind: 'swale high point', ref: n.key });
  for (const prof of profiles) for (const s of prof.stations) spots.push({ x: s.x, y: s.y, z: s.z, kind: 'road centreline', ref: prof.roadId });

  for (const { surface } of built.made) {
    for (const q of surface.report.spots) spots.push({ x: q.x, y: q.y, z: q.z, kind: q.kind, ref: surface.report.id });
    for (const q of surface.basins) spots.push({ x: q.x, y: q.y, z: q.z, kind: 'catch basin', ref: surface.report.id });
  }

  const lotsOut = design.lots.map((l) => l.grading);
  return {
    disclaimer: GRADING_DISCLAIMER,
    existing: { grid: existingGrid, drainage: existingDrainage, planningOnly },
    roads: profiles, lots: lotsOut, parks: parkOut, swales: checks.swales, spotElevations: spots, inlets,
    proposed: { tin, grid: surfaceGrid, drainage: proposedDrainage, burned },
    retainingWalls: checks.retainingWalls, balance, violations, notChecked: [...rb.notChecked.values()], earthwork: work,
    stormwater: { catchments, storage, postC, missing, gradedArea, estimate: true },
    waterBalance: water, warnings, notes,
  };
}
