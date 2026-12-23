/**
 * Pure compute for Subdivision mode: roads, then lots and parking per block.
 * Runs inside the worker; kept free of browser APIs so tests can call it.
 */
import { lotMeasures, type Measures } from '../core/scenarios.ts';
import { centroid, closestOnSegment, difference, intersection, offset, polygon, polygonArea, pt, signedArea, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { DEFAULT_OPEN_SPACE_PARAMS, lotSteps, type LotCache, type Lot, type LotLineOverride, type LotResult, type LotStep, type MixBasis, type MixRow, type Typology } from '../generators/lots/index.ts';
import { BEHIND_LOTS, designLotDepth, FUTURE_BLOCK, OPEN_SPACE_CANDIDATE } from '../generators/lots/index.ts';
import { convexHull } from '../generators/lots/cells.ts';
import { blockDepthChecks } from '../generators/lots/blockDepth.ts';
import { DEFAULT_VALIDITY_PARAMS, lotFailsGate, validityFaults, type ValidityFault } from '../generators/lots/validity.ts';
import { checkConservationAccess, checkParkAccess, type ParkParcel } from '../generators/parks/access.ts';
import type { TrafficEstimate } from '../principles/traffic.ts';
import { checkRiroOnly, checkTraffic, type SiteAccess } from './access.ts';
import { constraintInputs } from '../survey/checks.ts';
import type { SurveyReviewState } from '../survey/types.ts';
import type { MassingContext, MassingDesign, MassingResult } from '../generators/massing/index.ts';
import { generateParking, rowStandards } from '../generators/parking/index.ts';
import type { ParkingLayout, ParkingParams } from '../generators/parking/types.ts';
import { generateRoads, type RoadResult } from '../generators/roads/index.ts';
import type { ProgramKind } from '../core/zones.ts';
import type { ComplianceMode, OverrideLayer, Violation } from '../rules/index.ts';
import { DEFAULTS } from './defaults.ts';
import { bindingFor, centrelinesOf, siteGeometry, syncBlocks, type Doc } from './docmodel.ts';
import { toParkingParams } from './params.ts';
import { patternLayout } from '../principles/layout.ts';
import { joinLinks, walkReport, type Crossing, type WalkReport } from '../principles/blockWalks.ts';
import { blockFaces, insertMidblockConnections, type CourtEnd, type WalkwayReason } from '../principles/midblock.ts';
import { insertLanes, laneLimit, NO_LANE, type Lane } from '../principles/lanes.ts';
import { clusterOpenSpace } from '../principles/openspace.ts';
import { directness, intersectionDensity, shareWithin, walkshed } from '../principles/metrics.ts';
import { buildGraph, type NetLine } from '../principles/network.ts';
import type { Mix } from '../principles/tod.ts';
import { BLOCK_SEARCH, type BlockUse } from '../principles/blocks.ts';
import { townhouseBlock, townhouseForm, townhouseParams, type TownhousePlan } from '../principles/townhouseBlock.ts';
import { mainStreetOn, mainStreetParams, shopFronts, type MainStreetInput, type MainStreetPlan } from '../principles/mainStreet.ts';
import { apartmentParams, type ApartmentPlan } from '../principles/apartmentBlock.ts';
import { shopsParams, type ParkingEdit, type ShopsPlan } from '../principles/shopsBlock.ts';
import { plantingViolations, landscapeParams, townRules, type BlockLandscape, type LandscapeUse } from '../principles/blockLandscape.ts';
import { plantPark, type ParkPlanting } from '../principles/parkPlanting.ts';
import { plantedFlats, plantedMain, plantedShops, plantedTown, type PlantingCost } from '../principles/plantedBlocks.ts';
import { BLOCK_LABELS, blockHomes, blockLoad, openFronts, shopSupport, shopsBlockFloor } from './brief.ts';
import { noStreetLand } from './pattern.ts';
import type { LandUse } from '../generators/lots/index.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { housesOf } from '../principles/houses.ts';
import { MAIN_ROW_ID, mainRowType, takesRows, workSpace } from '../principles/mainRows.ts';
import { laneStandard, loadCombined, loadPlanting } from './rulesets.ts';
import { PPU_CATEGORY, yieldFromLayout } from './yieldRun.ts';
import { personsPerUnit, torontoPpuRules } from '../yield/index.ts';

/** What a zone runs with: the ruleset, option choices, override layers and mode. */
export interface Binding {
  presetIds: string[];
  settings: Record<string, string>;
  overrides: OverrideLayer[];
  mode: ComplianceMode;
}

export interface RoadsRequest {
  site: Polygon;
  streets: { id: string; roadClass: string; points: { x: number; y: number }[]; corner?: number; culDeSac?: boolean; futureConnection?: boolean; existingWidth?: number | null }[];
  binding: Binding;
  minBlockArea: number;
  /** Land that is not block land (SPEC 21.13): conveyed widenings and reserves, limit-line areas, through-ways. */
  exclusions?: Polygon[];
  /** Land no street may enter (noStreetLand). */
  keepOut?: Polygon[];
}

/** What the survey review hands the generators (SPEC 21.13), in the plain form the worker takes. */
export interface SurveyGeneratorInputs {
  exclusions: Polygon[];
  buildingKeepClear: Polygon[];
  /** Land parking may not use: the exclusions plus easements kept as open soft landscaping. */
  parkingExclusions: Polygon[];
  /** Existing rights-of-way kept as streets, as centrelines with their surveyed width. */
  fixedStreets: RoadsRequest['streets'];
}

/** The survey review's respected regions for the generators. Empty when there is no review. */
export function surveyGeneratorInputs(survey: SurveyReviewState | null | undefined, roadClass: string): SurveyGeneratorInputs {
  const g = constraintInputs(survey);
  return {
    exclusions: g.holes,
    buildingKeepClear: g.buildingKeepClear,
    parkingExclusions: [...g.holes, ...g.noHardSurface],
    fixedStreets: g.fixedStreets.map((f) => ({ id: f.id, roadClass, points: f.points, existingWidth: f.width })),
  };
}

export function computeRoads(q: RoadsRequest): RoadResult {
  const rules = loadCombined(q.binding.presetIds);
  return generateRoads({
    site: q.site,
    centrelines: q.streets,
    rules,
    resolveOptions: { settings: q.binding.settings, overrides: q.binding.overrides },
    minBlockArea: q.minBlockArea,
    exclusions: q.exclusions,
    keepOut: q.keepOut,
  });
}

export interface BlockJob {
  id: string;
  name: string;
  polygon: Polygon;
  program: ProgramKind | undefined;
  binding: Binding;
  /** Half of a lane block on a main street, which takes main street rows. */
  rows?: boolean;
}

/** Planning principles for one run (SPEC section 9); a null section is off. */
export interface PrinciplesRequest {
  siteArea: number;
  /** Street centrelines, for the pedestrian network. */
  streets: NetLine[];
  midblock: { maxBlockLength: number; walkwayWidth: number } | null;
  /** Rear lanes (SPEC 7.5): the lane's right-of-way and whether every block that can takes one. A block's own choice comes first. */
  lanes?: { width: number; all: boolean; blocks: Record<string, boolean>; /** Main street rows on: the streets they line. */ rows?: { streets: { points: readonly Pt[]; width: number }[]; /** Blocks set by hand. */ blocks: Record<string, boolean>; /** Live-work units asked for. */ liveWork: number } };
  /** The turning circles, which walkways may link onward. */
  courtEnds?: CourtEnd[];
  /** Homes outside the site that count toward local shop demand. */
  nearbyHomes?: number;
  cluster: { share: number } | null;
  /** Open space reserved before streets and lots (SPEC 22.6): lots keep off it and it is labelled a park or landscape block. */
  reserved?: { polygon: Polygon; use: LandUse; /** The brief's block: its label and what the person says it holds. */ planned?: { id: string; label: string; homes?: number; floor?: number; students?: number; parking?: ParkingEdit } }[];
  tod: { coreDistance: number; edgeDistance: number; apartmentDistance?: number; coreMix: Mix; edgeMix: Mix } | null;
  /** Placed by the user; used for TOD and for the walkshed and directness metrics. */
  station: Pt | null;
  massing: { design: MassingDesign; context: MassingContext };
  /** Face length the 'percent compliant' metric is measured against (m). */
  maxBlockLength: number;
  /** The municipality whose planting rules blocks are checked against (rulesets/block-planting). */
  planting?: string | null;
  walkshedRadii: number[];
  parkRadius: number;
}

export interface FabricRequest {
  blocks: BlockJob[];
  row: Polygon[];
  typologies: Typology[];
  mixBasis: MixBasis;
  parkingParams: ParkingParams;
  /** Design choice: deepest lot from a street (m); omit for no limit. */
  maxLotDepth?: number;
  /** Design choices: lot depth to aim for where a typology gives none (m), and the deepest a lot may be for its frontage. */
  lotDepth?: number;
  maxDepthRatio?: number;
  principles?: PrinciplesRequest;
  /** From the survey review (SPEC 21.13): land that is not lot land, and regions buildings keep off. */
  exclusions?: Polygon[];
  buildingKeepClear?: Polygon[];
  parkingExclusions?: Polygon[];
  /** The person's lot line roles (SPEC 4.5). */
  lotLineOverrides?: LotLineOverride[];
  /** Confirmed access points, for the right-in, right-out only check (SPEC 4.4). */
  access?: SiteAccess[];
  /** 'defer' gives a first layout at once, leaving the leftover search to a second run (LotInput.leftovers, SPEC Phase 14). */
  leftovers?: 'resolve' | 'defer';
  /** Measurement only (SPEC Phase 14): each lot block balances its own mix, as if alone, rather than across blocks that share a binding. Off by default. */
  ownMix?: boolean;
}

export type PlacedMassing = MassingResult & { block: number; blockId: string; polygon: Polygon };

export interface BlockGradientOut { blockId: string; polygon: Polygon; t: number; distance: number; apartment: boolean }

export interface PrincipleMetrics {
  walkshed: { radius: number; units: number; share: number }[] | null;
  intersectionDensity: number;
  directness: number | null;
  faces: { total: number; compliant: number; percent: number; maxLength: number };
  openSpaceShare: number;
  parkShare: number | null;
  stallsPerUnit: number | null;
  apartmentUnits: number;
  apartmentBlocks: number;
}

/** A rear lane with the block it runs through. */
export type PlacedLane = Lane & { zone: string };
export type PlacedLot = Lot & { blockId: string };

export interface BlockParking {
  blockId: string;
  name: string;
  layout: ParkingLayout | null;
  violations: Violation[];
  notes: string[];
}

export interface PlacedBrief {
  id: string; use: LandUse; label: string; polygon: Polygon;
  homes: number;
  /** Shop floor (m2). */
  floor: number;
  students: number;
  trips: number;
  /** True where homes or shop floor were worked out from the block's layout or size, not given. */
  estimated: boolean;
  plan?: MainStreetPlan;
  /** The rows of a townhouse block, with its lanes, visitor spaces and shared green. */
  town?: TownhousePlan;
  /** The buildings and parking of a shops block. */
  shops?: ShopsPlan;
  /** The buildings and parking of an apartment block. */
  flats?: ApartmentPlan;
  /** What the walks inside the block join to the street, and what they do not. */
  walk?: WalkReport;
  /** The planting and paved places of a laid-out block, with the check of each, and what the planting cost. */
  land?: BlockLandscape;
  cost?: PlantingCost;
}

export interface FabricResult {
  lots: PlacedLot[];
  remnants: { polygon: Polygon; reason: string; kind?: 'block' | 'remnant'; use?: LandUse; /** The placed block of the brief this is. */ planned?: string }[];
  /** Blocks placed for the brief: what each holds, and the layout of a mixed use block. */
  placed?: PlacedBrief[];
  /** Live-work units in main street rows: the lot, the work space's floor area (m2) and the part of the house it takes. */
  liveWork?: { lot: string; floor: number; polygon: Polygon }[];
  mix: MixRow[];
  maxMixGap: number;
  metrics: { lots: number; units: number; lotBlockArea: number; lotArea: number; unitsPerHa: number; relief: number; action: number };
  /** Faults against the validity gate (SPEC 7.3); empty when the layout passes, as every layout should. */
  validity: ValidityFault[];
  parking: BlockParking[];
  stalls: number;
  violations: Violation[];
  notes: string[];
  massings: PlacedMassing[];
  walkways: { id: string; centreline: Pt[]; polygon: Polygon[]; reason?: WalkwayReason }[];
  /** Rear lanes: public right-of-way behind the lots, and no lot's frontage. */
  lanes: PlacedLane[];
  openSpace: Polygon[];
  /** The planting of each park block. */
  parkPlanting?: ParkPlanting[];
  gradient: BlockGradientOut[] | null;
  principles: PrincipleMetrics | null;
  /** Vehicles a day on each street and at each access point, estimated from the homes (SPEC 4.4). */
  traffic?: TrafficEstimate;
}

/** Mix rows over every lot of the site, whatever group generated it (same definition as the generator). */
export function siteMix(lots: readonly Pick<Lot, 'typology' | 'units' | 'frontage'>[], typologies: readonly Typology[], basis: MixBasis): { mix: MixRow[]; maxMixGap: number } {
  const total = typologies.reduce((s, t) => s + Math.max(0, t.share), 0) || 1;
  const by = new Map<string, { units: number; lots: number; frontage: number }>(typologies.map((t) => [t.id, { units: 0, lots: 0, frontage: 0 }]));
  for (const l of lots) {
    const r = by.get(l.typology);
    if (!r) continue;
    r.units += l.units; r.lots += 1; r.frontage += l.frontage;
  }
  const basisOf = (id: string) => { const r = by.get(id)!; return basis === 'frontage' ? r.frontage : basis === 'lots' ? r.lots : r.units; };
  const basisTotal = typologies.reduce((s, t) => s + basisOf(t.id), 0) || 1;
  const mix: MixRow[] = typologies.map((t) => ({
    typology: t.id,
    target: (Math.max(0, t.share) / total) * 100,
    achieved: (basisOf(t.id) / basisTotal) * 100,
    ...by.get(t.id)!,
  }));
  return { mix, maxMixGap: Math.max(0, ...mix.map((r) => Math.abs(r.achieved - r.target))) };
}

/** Open land lots may back onto, and that takes land left behind them. */
const OPEN_LAND: readonly LandUse[] = ['park', 'landscape', 'conservation'];

const bindingKey = (b: Binding) => JSON.stringify(b);

/** The job whose polygon overlaps `p` most (a cut piece belongs to the block it came from). */
function parentOf(p: Polygon, jobs: readonly BlockJob[]): BlockJob {
  let best = jobs[0]!, bestArea = -1;
  for (const j of jobs) {
    const a = totalArea(intersection([p], [j.polygon]));
    if (a > bestArea) { best = j; bestArea = a; }
  }
  return best;
}

/** Block land cut off by reserved open space that is smaller than this (m2), or narrower than twice the hairline width (m), joins the reserved block: drawing tolerances, not standards. */
/** Reach (m) within which land behind the lots touches an open space block: a lattice tolerance. */
const BEHIND_REACH = 1e-3;
const RESERVED_SPECK = 1;
/** How far a placed block may fall short of the street line (m): a drawing tolerance. */
const PLANNED_HAIR = 0.005;
const RESERVED_HAIRLINE = 0.05;
/** The widest lattice gap bridged when such a piece joins its block (m): a drawing tolerance. */
const RESERVED_BRIDGE = 1e-3;
/** A hole this small where two pieces join is rounding, not land (m2): well under the partition tolerance of a finished plan. */
const SPECK = 1e-5;
const noSpecks = (p: Polygon): Polygon => (p.holes.some((h) => Math.abs(signedArea(h)) < SPECK) ? { outer: p.outer, holes: p.holes.filter((h) => Math.abs(signedArea(h)) >= SPECK) } : p);
/** Two pieces as one, over a lattice gap between them where plain union leaves them apart; the largest piece first. */
function bridged(a: Polygon, b: Polygon, others: readonly Polygon[] = []): Polygon[] {
  const u = union([a], [b]);
  if (u.length < 2) return u.map(noSpecks);
  // Only the land within reach of both is filled, and none that belongs to anything else.
  const both = intersection(offset([a], RESERVED_BRIDGE), offset([b], RESERVED_BRIDGE));
  return union([a, b], others.length ? difference(both, others) : both).map(noSpecks).sort((x, y) => polygonArea(y) - polygonArea(x));
}
/** A strip of street frontage this thin (half its width, m) beside a placed block is the block's, where they share at least the length below (m). Drawing tolerances. */
const FRONT_HAIR = 0.15, FRONT_LEAST = 1;
/** Area a join may leave apart as lattice dust (m2): a drawing tolerance, a tenth of the partition tolerance. */
const RESERVED_LOSS = 1e-7;
/** Fewer lots than this on the land beside a placed block, some of them poor, and the block takes the land. A design setting. */
const FEW_LOTS = 4;
/** The most a placed block grows by taking the leftover land beside it, as a share of its size. A design setting. */
const BLOCK_TAKES = 0.15;
/** How much less of its convex hull a block may fill for taking that land. A design setting. */
const BLOCK_SQUARE = 0.03;
/** The same where it takes the rest of its street block, whose streets give it its shape. A design setting. */
const BLOCK_WHOLE = 0.15;

export function computeFabric(q: FabricRequest, cache?: LotCache): FabricResult {
  const it = fabricSteps(q, cache);
  for (;;) { const s = it.next(); if (s.done) return s.value; }
}

/**
 * computeFabric one lot block at a time (SPEC Phase 14): it yields after each, so the worker can stop between blocks
 * for a newer request, and keeps finished blocks in `cache` for the next run.
 */
export function* fabricSteps(q: FabricRequest, cache?: LotCache): Generator<LotStep, FabricResult, void> {
  const notes: string[] = [];
  const lots: PlacedLot[] = [];
  const remnants: FabricResult['remnants'] = [];
  const violations: Violation[] = [];
  const parking: BlockParking[] = [];
  const massings: PlacedMassing[] = [];
  const gradient: BlockGradientOut[] = [];
  const walkways: FabricResult['walkways'] = [];
  let lanes: PlacedLane[] = [];
  const pr = q.principles;

  const lotBlockArea = q.blocks.filter((b) => b.program === 'lot_fabric').reduce((s, b) => s + polygonArea(b.polygon), 0);
  let lotJobs = q.blocks.filter((b) => b.program === 'lot_fabric');

  // Reserved open space (SPEC 22.6) comes out of the lot blocks first and is labelled as it was reserved.
  let reservedArea = 0;
  if (pr?.reserved?.length && lotJobs.length) {
    const res = pr.reserved.filter((r) => r.polygon.outer.length >= 3);
    const all = union(res.map((r) => r.polygon));
    const from = lotJobs;
    for (const r of res) {
      for (const part of intersection([r.polygon], from.map((j) => j.polygon))) {
        if (polygonArea(part) < 1e-6) continue;
        if (!r.planned) reservedArea += polygonArea(part);
        remnants.push({
          polygon: part, kind: 'block', use: r.use, ...(r.planned ? { planned: r.planned.id } : {}),
          reason: r.planned ? `${r.planned.label} block, placed for the block list.` : r.use === 'park' ? 'Park block reserved before the streets and lots (SPEC 22.6).' : r.use === 'conservation' ? 'Conservation block: land the cluster style keeps as open space or natural heritage (SPEC 6.3).' : 'Landscape block reserved before the streets and lots (SPEC 22.6).',
        });
      }
    }
    // Hairlines and specks of block land the reserved outlines cut off join the reserved block beside them, so the
    // partition stays exact and no piece is left without frontage (SPEC 7.3).
    const reservedBlocks = remnants.filter((r) => r.use && r.kind === 'block' && res.some((x) => x.use === r.use));
    // Opened by the hairline width: the hair a reserved outline leaves along a block edge is cut off for its block too.
    const opened = (p: Polygon) => {
      const core = intersection(offset(offset([p], -RESERVED_HAIRLINE), RESERVED_HAIRLINE), [p]);
      return core.length ? [...core, ...difference([p], core)] : [p];
    };
    lotJobs = from.flatMap((j) => difference([j.polygon], all).flatMap(opened).filter((p) => {
      if (polygonArea(p) >= RESERVED_SPECK && offset([p], -RESERVED_HAIRLINE).length) return true;
      const grown = offset([p], RESERVED_HAIRLINE);
      const home = reservedBlocks.map((r) => ({ r, touch: totalArea(intersection(grown, [r.polygon])) })).sort((a, b) => b.touch - a.touch)[0];
      const u = home && home.touch > 0 ? union([home.r.polygon], [p]) : [];
      if (u.length !== 1) return polygonArea(p) > 0;
      home!.r.polygon = u[0]!;
      return false;
    }).map((poly) => ({ ...j, polygon: poly })));
  }
  // The front of a placed block was cut to the streets before they were drawn exactly, so on a gentle bend it can stop a
  // hand short of the street line. That strip is the block's, not a tail on the lot beside it.
  const placedNow = remnants.filter((r) => r.planned);
  if (placedNow.length) lotJobs = lotJobs.flatMap((j) => {
    const core = offset(offset([j.polygon], -FRONT_HAIR), FRONT_HAIR);
    if (!core.length) return [j];
    const taken: Polygon[] = [];
    // Only right beside the block, and only what has a width: rounding leaves threads along the whole street face.
    for (const s of difference([j.polygon], core)) for (const b of placedNow) for (const near of intersection([s], offset([b.polygon], 2 * FRONT_HAIR))) {
      const strip = intersection(offset(offset([near], -PLANNED_HAIR), PLANNED_HAIR), [near])[0];
      if (!strip || totalArea(intersection(offset([strip], RESERVED_HAIRLINE), [b.polygon])) / RESERVED_HAIRLINE < FRONT_LEAST) continue;
      const u = bridged(b.polygon, strip);
      if (!u.length || totalArea(u.slice(1)) > RESERVED_LOSS || u[0]!.holes.length > b.polygon.holes.length) continue;
      b.polygon = u[0]!;
      taken.push(strip);
    }
    return taken.length ? difference([j.polygon], taken).map((polygon) => ({ ...j, polygon })) : [j];
  });
  // Rear lanes (SPEC 7.5) are laid through whole blocks. Walkways then cross the blocks, and the lanes come out of both.
  if (pr?.lanes && lotJobs.length) {
    const want = lotJobs.filter((j) => pr.lanes!.blocks[j.id] ?? pr.lanes!.all);
    const r = insertLanes({ blocks: want.map((j) => j.polygon), row: q.row, width: pr.lanes.width });
    lanes = r.lanes.map((l) => ({ ...l, zone: want[l.block]!.id }));
    const why = new Map<string, number>();
    for (const x of r.none) why.set(NO_LANE[x.reason], (why.get(NO_LANE[x.reason]) ?? 0) + 1);
    if (r.none.length) notes.push(`${r.none.length} of ${want.length} block${want.length === 1 ? '' : 's'} took no rear lane: ${[...why].map(([k, n]) => (why.size > 1 ? `${k} (${n})` : k)).join('; ')}.`);
  }
  // Walkways across the blocks (SPEC section 9), once the parks they may lead to are cut out.
  let walkLines: NetLine[] = [];
  if (pr?.midblock && lotJobs.length) {
    const from = lotJobs, m = pr.midblock;
    const r = insertMidblockConnections({
      blocks: from.map((j) => j.polygon), maxBlockLength: m.maxBlockLength, walkwayWidth: m.walkwayWidth,
      context: { row: q.row, parks: [...remnants.filter((x) => x.use === 'park').map((x) => x.polygon), ...q.blocks.filter((b) => b.program === 'open_space').map((b) => b.polygon)], streets: pr.streets, courtEnds: pr.courtEnds, entries: (q.access ?? []).filter((x) => x.movement === 'pedestrian').map((x) => x.at) },
    });
    walkways.push(...r.walkways);
    walkLines = r.lines;
    lotJobs = r.blocks.map((poly, i) => ({ ...from[r.from[i]!]!, polygon: poly }));
    if (r.unsplit) notes.push(`${r.unsplit} street face${r.unsplit === 1 ? ' is' : 's are'} longer than the ${m.maxBlockLength} m maximum: a walkway there would be too long or lead nowhere.`);
    if (r.unjoined.length) notes.push(`${r.unjoined.length} pedestrian access point${r.unjoined.length === 1 ? ' has' : 's have'} no walkway: no street or park can be reached in a straight line.`);
  }
  if (lanes.length) {
    const strips = lanes.flatMap((l) => l.band);
    lotJobs = lotJobs.flatMap((j) => difference([j.polygon], strips).filter((p) => polygonArea(p) > 1e-6).map((polygon) => ({ ...j, polygon })));
    const rows = pr?.lanes?.rows;
    if (rows) {
      const by = offset(strips, 1);
      lotJobs = lotJobs.map((j) => ((rows.blocks[j.id] ?? true) && takesRows(j.polygon, rows.streets) && totalArea(intersection([j.polygon], by)) > 0 ? { ...j, rows: true } : j));
    }
    // Where a walkway crosses a lane, the crossing is lane.
    for (const w of walkways) w.polygon = difference(w.polygon, strips);
  }
  let openSpace: Polygon[] = [];
  if (pr?.cluster && lotJobs.length && pr.cluster.share * pr.siteArea > reservedArea) {
    const c = clusterOpenSpace({ blocks: lotJobs.map((j) => j.polygon), siteArea: pr.siteArea, targetShare: pr.cluster.share - reservedArea / pr.siteArea });
    openSpace = c.openSpace;
    const from = lotJobs;
    lotJobs = c.blocks.map((poly) => ({ ...parentOf(poly, from), polygon: poly }));
  }

  /** What the lot generator needs for blocks that share a binding. */
  const lotInput = (jobs: readonly BlockJob[]) => {
    const b = jobs[0]!.binding;
    return {
      blocks: jobs.map((j) => j.polygon), row: q.row, typologies: jobs[0]!.rows ? [mainRowType(q.typologies)] : q.typologies, mixBasis: q.mixBasis, rules: loadCombined(b.presetIds), mode: b.mode,
      resolveOptions: { settings: b.settings, overrides: b.overrides }, maxLotDepth: q.maxLotDepth, lotDepth: q.lotDepth, maxDepthRatio: q.maxDepthRatio,
      exclusions: q.exclusions, buildingKeepClear: q.buildingKeepClear, ...(lanes.length ? { lanes } : {}), lotLineOverrides: q.lotLineOverrides, cache,
      openNeighbours: remnants.filter((r) => r.kind === 'block' && r.use && OPEN_LAND.includes(r.use)).map((r) => r.polygon),
    };
  };
  // Land beside a block placed for the brief joins the block while the block stays one plain shape, up to `most` times
  // its first size. True where it did.
  const asked = new Map(remnants.filter((r) => r.planned).map((r) => [r, polygonArea(r.polygon)]));
  const fullness = (p: Polygon) => polygonArea(p) / polygonArea({ outer: convexHull(p.outer), holes: [] });
  const beside = (land: Polygon) => {
    const grown = offset([land], RESERVED_HAIRLINE);
    return [...asked.keys()].map((x) => ({ x, touch: totalArea(intersection(grown, [x.polygon])) / RESERVED_HAIRLINE })).filter((h) => h.touch >= DEFAULT_VALIDITY_PARAMS.minEdge).sort((a, b) => b.touch - a.touch).map((h) => h.x);
  };
  /** Everything on the plan but these two pieces. */
  const othersOf = (a: Polygon, b: Polygon) => [...q.row, ...lots.map((l) => l.polygon), ...walkways.flatMap((w) => w.polygon), ...remnants.map((r) => r.polygon).filter((p) => p !== a && p !== b)];
  const joinBlock = (land: Polygon, most: number, less = BLOCK_SQUARE): boolean => beside(land).some((x) => {
    const u = bridged(x.polygon, land, othersOf(x.polygon, land)), whole = u[0];
    if (!whole || totalArea(u.slice(1)) > RESERVED_LOSS || whole.holes.length > x.polygon.holes.length) return false;
    if (polygonArea(whole) > asked.get(x)! * most || fullness(whole) < fullness(x.polygon) - less) return false;
    x.polygon = whole;
    return true;
  });
  // The end of a street block left beside a placed block, too small or thin for proper lots, goes to the placed block
  // before the lots are cut: a few lots tried on it say which it is.
  if (asked.size && q.typologies.length) for (const j of [...lotJobs].sort((a, b) => polygonArea(a.polygon) - polygonArea(b.polygon))) {
    if (!beside(j.polygon).some((x) => polygonArea(j.polygon) <= asked.get(x)! * BLOCK_SEARCH.over)) continue;
    const t: LotResult = yield* lotSteps({ ...lotInput([j]), startNumber: 1 });
    const poor = t.remnants.some((r) => !r.use || r.reason === OPEN_SPACE_CANDIDATE) || t.lots.some((l) => l.status === 'action' || l.review);
    if ((!t.lots.length || (poor && t.lots.length < FEW_LOTS)) && joinBlock(j.polygon, 1 + BLOCK_SEARCH.over, BLOCK_WHOLE)) lotJobs = lotJobs.filter((x) => x !== j);
  }

  const network: NetLine[] = pr ? [...pr.streets, ...walkLines] : [];
  const todOn = !!(pr?.tod && pr.station);
  if (pr?.tod && !pr.station) notes.push('Transit-oriented development is on, but no station is placed yet: every block takes the base mix.');

  // Lot blocks that share a binding are solved together, so the mix balances across them.
  const groups = new Map<string, BlockJob[]>();
  const groupKey = (b: BlockJob) => `${b.rows ? 'rows|' : ''}${q.ownMix ? `${b.id}|` : ''}${bindingKey(b.binding)}`;
  for (const b of lotJobs) groups.set(groupKey(b), [...(groups.get(groupKey(b)) ?? []), b]);
  if (groups.size && q.typologies.length === 0) notes.push('Add at least one typology to the mix to generate lots.');
  for (const jobs of q.typologies.length ? groups.values() : []) {
    const b0 = jobs[0]!, b = b0.binding;
    const rules = loadCombined(b.presetIds);
    const resolveOptions = { settings: b.settings, overrides: b.overrides };
    if (!todOn || b0.rows) {
      const res: LotResult = yield* lotSteps({
        ...lotInput(jobs), startNumber: lots.length + 1, leftovers: q.leftovers,
      });
      for (const l of res.lots) lots.push({ ...l, blockId: jobs[l.block - 1]!.id });
      remnants.push(...res.remnants);
      violations.push(...res.violations);
      for (const n of res.notes) if (!notes.includes(n)) notes.push(n);
      continue;
    }
    // Transit-oriented: each block takes its own mix; core blocks take apartment massing.
    const t = pr!.tod!;
    const layout = patternLayout({
      blocks: jobs.map((j) => j.polygon), row: q.row, typologies: q.typologies, mixBasis: q.mixBasis, rules, mode: b.mode,
      resolveOptions, maxLotDepth: q.maxLotDepth, lotDepth: q.lotDepth, maxDepthRatio: q.maxDepthRatio, network,
      exclusions: q.exclusions, buildingKeepClear: q.buildingKeepClear, ...(lanes.length ? { lanes } : {}), lotLineOverrides: q.lotLineOverrides,
      tod: { station: pr!.station!, coreDistance: t.coreDistance, edgeDistance: t.edgeDistance, apartmentDistance: t.apartmentDistance, coreMix: t.coreMix, edgeMix: t.edgeMix },
      massing: pr!.massing,
    });
    // Renumber so ids stay unique across groups.
    const offset = lots.length;
    const ids = new Map<string, string>();
    for (const l of layout.lots) {
      const number = l.number + offset;
      ids.set(`L${l.number}`, `L${number}`);
      lots.push({ ...l, number, id: `L${number}`, blockId: jobs[l.block]!.id, violations: [] });
    }
    for (const m of layout.massings) {
      const id = `A${massings.length + 1}`;
      ids.set(m.id, id);
      massings.push({ ...m, id, blockId: jobs[m.block]!.id, polygon: jobs[m.block]!.polygon });
    }
    // Put each lot's violations back under its new id.
    const fix = (v: Violation): Violation => ({ ...v, geometryRef: ids.get(v.geometryRef) ?? v.geometryRef });
    const byId = new Map(lots.map((l) => [l.id, l]));
    for (const l of layout.lots) byId.get(`L${l.number + offset}`)!.violations = l.violations.map(fix);
    violations.push(...layout.violations.map(fix));
    remnants.push(...layout.remnants);
    layout.gradient?.forEach((g, bi) => gradient.push({ blockId: jobs[bi]!.id, polygon: jobs[bi]!.polygon, t: g.t, distance: g.distance, apartment: g.apartment }));
    for (const n of layout.notes) if (!notes.includes(n)) notes.push(n);
  }
  if (todOn) notes.push('Under transit-oriented development each block has its own mix, so the mix table compares the lots with the base mix only.');

  // Lots that back onto a lane know it, so their garages can open there.
  if (lanes.length) for (const l of lots) {
    const lane = l.lines.find((x) => x.lane)?.lane;
    if (lane) l.lane = lane;
  }

  // Land the lot cutter left behind a straight rear line, along the edge of its block, joins the open space block it
  // touches (a conservation, park or landscape block), so the lots keep straight rear lines and no strip stands alone.
  // Where none touches it, it stays a remnant and the gate reports it.
  for (let i = remnants.length - 1; i >= 0; i--) {
    const r = remnants[i]!;
    if (r.reason !== BEHIND_LOTS) continue;
    const grown = offset([r.polygon], BEHIND_REACH);
    const home = remnants.map((o) => ({ o, touch: o !== r && o.kind === 'block' && o.use && OPEN_LAND.includes(o.use) ? totalArea(intersection(grown, [o.polygon])) : 0 }))
      .filter((x) => x.touch > 0).sort((a, b) => b.touch - a.touch)
      .find(({ o }) => { const u = bridged(o.polygon, r.polygon, othersOf(o.polygon, r.polygon)); if (!u.length || totalArea(u.slice(1)) > RESERVED_LOSS) return false; o.polygon = u[0]!; return true; });
    if (home) remnants.splice(i, 1);
    else remnants[i] = { ...r, kind: 'remnant', reason: 'Land behind the lots with no open space block beside it to join: give it to a lot or a block by hand.' };
  }

  for (const j of q.blocks) {
    if (j.program !== 'surface_parking') continue;
    const rules = loadCombined(j.binding.presetIds);
    try {
      const r = generateParking({ boundary: j.polygon, rules, params: q.parkingParams, mode: j.binding.mode, resolveOptions: { settings: j.binding.settings, overrides: j.binding.overrides }, geometryRef: j.id, exclusions: q.parkingExclusions });
      const best = r.options[0] ?? null;
      parking.push({ blockId: j.id, name: j.name, layout: best, violations: best?.violations ?? [], notes: best ? best.notes : ['No parking layout fits this block with these settings.'] });
      if (best) violations.push(...best.violations);
    } catch (e) {
      parking.push({ blockId: j.id, name: j.name, layout: null, violations: [], notes: [e instanceof Error ? e.message : 'The parking generator failed.'] });
    }
  }

  // A hairline or speck the lot fabric left against reserved open space joins that block, or the lot beside it,
  // across a lattice gap if need be, so no piece is left without frontage (SPEC 7.3). A hairline changes no
  // frontage, depth or shape rule.
  for (const r of [...remnants]) {
    if (r.use || r.reason === FUTURE_BLOCK) continue;
    if (polygonArea(r.polygon) >= RESERVED_SPECK && offset([r.polygon], -RESERVED_HAIRLINE).length) continue;
    const grown = offset([r.polygon], RESERVED_HAIRLINE);
    const homes: { poly: Polygon; lot?: (typeof lots)[number]; set: (p: Polygon) => void; touch: number }[] = [
      ...remnants.filter((x) => x !== r && x.use && x.kind === 'block').map((x) => ({ poly: x.polygon, set: (p: Polygon) => { x.polygon = p; } })),
      ...lots.map((l) => ({ poly: l.polygon, lot: l, set: (p: Polygon) => { l.polygon = p; l.area = polygonArea(p); } })),
    ].map((h) => ({ ...h, touch: totalArea(intersection(grown, [h.poly])) })).filter((h) => h.touch > 0).sort((x, y) => y.touch - x.touch);
    for (const home of homes) {
      let u = union([home.poly], [r.polygon]);
      if (u.length !== 1) {
        const taken = [...lots.map((l) => l.polygon), ...remnants.filter((x) => x !== r).map((x) => x.polygon), ...q.row].filter((p) => p !== home.poly);
        const bridge = difference(intersection(intersection(offset([r.polygon], RESERVED_BRIDGE), offset([home.poly], RESERVED_BRIDGE)), q.blocks.map((b) => b.polygon)), taken);
        u = union([home.poly, r.polygon, ...bridge]);
      }
      // Pieces of lattice size the join leaves apart (touching at a point) are dropped: well inside the partition tolerance.
      u = [...u].sort((x, y) => polygonArea(y) - polygonArea(x));
      if (!u.length || totalArea(u.slice(1)) > RESERVED_LOSS || u[0]!.holes.length > home.poly.holes.length) continue;
      // A lot keeps within the whole validity gate, and about its own size (a speck, not more land).
      if (home.lot && (lotFailsGate({ ...home.lot, polygon: u[0]! }, q.row) || polygonArea(u[0]!) > home.lot.area * (1 + (DEFAULT_VALIDITY_PARAMS.neighbourArea - 1) / 2))) continue;
      home.set(u[0]!);
      remnants.splice(remnants.indexOf(r), 1);
      break;
    }
  }

  // Leftover land beside a conservation block (the cluster style's open space) joins it: no block is held out of the
  // lots without a public use (SPEC 7.3 item 5), and next to conservation land the piece is more of it.
  for (const r of [...remnants]) {
    if (r.use || r.kind !== 'block') continue;
    const grown = offset([r.polygon], RESERVED_HAIRLINE);
    const home = remnants.filter((x) => x.use === 'conservation').map((x) => ({ x, touch: totalArea(intersection(grown, [x.polygon])) })).filter((h) => h.touch > 0).sort((a, b) => b.touch - a.touch)[0];
    if (!home) continue;
    let u = union([home.x.polygon], [r.polygon]);
    if (u.length !== 1) {
      const taken = [...lots.map((l) => l.polygon), ...remnants.filter((x) => x !== r && x !== home.x).map((x) => x.polygon), ...q.row];
      const bridge = difference(intersection(intersection(offset([r.polygon], RESERVED_BRIDGE), offset([home.x.polygon], RESERVED_BRIDGE)), q.blocks.map((b) => b.polygon)), taken);
      u = union([home.x.polygon, r.polygon, ...bridge]);
    }
    u = [...u].sort((x, y) => polygonArea(y) - polygonArea(x));
    if (!u.length || totalArea(u.slice(1)) > RESERVED_LOSS || u[0]!.holes.length > home.x.polygon.holes.length) continue;
    home.x.polygon = u[0]!;
    remnants.splice(remnants.indexOf(r), 1);
  }

  // Land no lot could be cut from beside a block placed for the brief joins that block, along the longest line they
  // share, while the block stays one plain shape and near the size asked for: a strip beside the apartments is more of
  // the apartment block, not land left over (SPEC Phase 17).
  for (const r of [...remnants].filter((x) => !x.planned && (!x.use || x.reason === OPEN_SPACE_CANDIDATE)).sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))) {
    if (joinBlock(r.polygon, 1 + BLOCK_TAKES)) remnants.splice(remnants.indexOf(r), 1);
  }
  /** Where the public walkways across the blocks end at a placed block. */
  const walkEnds = (block: Polygon) => walkways.flatMap((w) => intersection(offset(w.polygon, 0.2), [block]).filter((c) => polygonArea(c) > 0.05).map((c) => centroid(c.outer)));
  // What each placed block holds. A mixed use block is laid out here, and its layout gives what the person left blank.
  const inPlan = (pr?.reserved ?? []).flatMap((r) => {
    const own = r.planned && remnants.filter((x) => x.planned === r.planned!.id).sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))[0];
    if (!r.planned || !own) return [];
    const beside = pr!.streets.flatMap((s) => (s.width ? [{ points: s.points, width: s.width }] : [])), form = townhouseForm(r.use);
    const town = form ? townhouseBlock({ block: own.polygon, form, streets: beside, params: townhouseParams() }) : null;
    // Shops need shop buildings, not live-work units, so a floor the person asks for carries those buildings farther along the street.
    const std = mainStreetParams(), around = own.polygon.outer.reduce((s, a, i, o) => s + Math.hypot(a.x - o[(i + 1) % o.length]!.x, a.y - o[(i + 1) % o.length]!.y), 0);
    let core = std['length.core'];
    const lay = (open?: number, court?: MainStreetInput['court']) => (r.use === 'mixed_use' ? mainStreetOn(own.polygon, beside, (q.access ?? []).map((a) => a.at), { ...std, 'length.core': core }, open, court) : null);
    let full = lay();
    while (full && r.planned.floor && full.shops < r.planned.floor && core < around / 2) { core += std['length.building'] / 2; full = lay(); }
    if (full && r.planned.floor && full.shops < r.planned.floor * 0.98) notes.push(`${r.planned.label}: The block has room for ${Math.round(full.shops)} m² of shops on its street, short of ${Math.round(r.planned.floor)} m².`);
    const law = (q.blocks[0] ?? lotJobs[0])?.binding;
    const parking = law && (r.use === 'commercial' || r.use === 'apartment' || r.use === 'mixed_use') ? rowStandards({ rules: loadCombined(law.presetIds), params: { ...q.parkingParams, use: 'other' }, mode: law.mode, resolveOptions: { settings: law.settings, overrides: law.overrides } }) : null;
    const ground = { parking, edit: r.planned.parking, block: own.polygon, streets: beside, entries: (q.access ?? []).map((a) => a.at) }, d = pr!.massing.design;
    const book = loadPlanting(pr!.planting ?? null), kind: LandscapeUse = r.use === 'commercial' || r.use === 'mixed_use' || r.use === 'apartment' ? r.use : 'townhouse', planting = { params: landscapeParams(), town: book ? townRules(book, kind) : {}, join: <T extends { walkways: Polygon[]; yard: Polygon[]; green?: Polygon[]; crossings?: Crossing[] }>(t: T): T => joinLinks(t, { block: own.polygon, streets: beside, links: walkEnds(own.polygon), width: kind === 'townhouse' ? townhouseParams()['width.path'] : shopsParams()['width.walk'] }) };
    const shopped = r.use === 'commercial' ? plantedShops({ ...ground, floor: r.planned.floor ?? shopsBlockFloor(polygonArea(own.polygon)), params: shopsParams() }, planting) : null, shops = shopped?.plan ?? null;
    const housed = r.use === 'apartment' ? plantedFlats({ ...ground, homes: r.planned.homes ?? blockHomes(r.use, polygonArea(own.polygon)), shops: r.planned.floor ?? 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: d.efficiency, averageUnitArea: d.averageUnitArea, shopShare: mainStreetParams()['share.shop'] }, planting) : null, flats = housed?.plan ?? null;
    const rowed = town && plantedTown({ block: own.polygon, streets: beside }, planting, town), size = shopsParams();
    /** A main street block with its rear parking and planting. */
    const court = (open?: number) => plantedMain({ block: own.polygon, streets: beside, rows: parking, walk: size['width.walk'], loading: { length: size['loading.length'], width: size['loading.width'] }, ...(r.planned!.parking ? { edit: r.planned!.parking } : {}) }, planting, (c) => lay(open, c));
    if (flats && (r.planned.homes || r.planned.floor || r.planned.parking)) notes.push(...flats.notes.map((n) => `${r.planned!.label}: ${n}`));
    for (const n of (shops ?? flats)?.editNotes ?? []) notes.push(`${r.planned.label}: ${n}`);
    // Plot's own estimate gives way to what the block holds; a floor the person gave is theirs, so say where it does not fit.
    if (shops && (r.planned.floor || r.planned.parking)) notes.push(...shops.notes.map((n) => `${r.planned!.label}: ${n}`));
    return [{ use: r.use, planned: r.planned, polygon: own.polygon, town: rowed?.plan ?? null, shops, flats, court, full, beside, townPlanting: planting.town, done: shopped ?? housed ?? (rowed && { ...rowed, cost: null }) }];
  });
  /** The walks of a laid-out block, with public walkways joined on, and what they reach. */
  const walked = <T extends { walkways: Polygon[]; yard: Polygon[]; green?: Polygon[]; crossings?: Crossing[] }>(b: (typeof inPlan)[number], lay: T, width: number, more: Partial<Parameters<typeof walkReport>[0]>): { lay: T; walk: WalkReport } => {
    const at = { block: b.polygon, streets: b.beside, links: walkEnds(b.polygon) }, own = joinLinks(lay, { ...at, width });
    return { lay: own, walk: walkReport({ ...at, walkways: own.walkways, crossings: own.crossings, doors: [], ...more }) };
  };
  const walksOf = (b: (typeof inPlan)[number], plan: MainStreetPlan | null): Pick<PlacedBrief, 'plan' | 'shops' | 'flats' | 'town' | 'walk'> => {
    const at = (d: readonly { at: Pt }[]) => d.map((x) => x.at), path = shopsParams()['width.walk'];
    if (plan) { const r = walked(b, plan, path, { doors: at(plan.doors), bays: plan.bays, accessible: plan.accessible }); return { plan: r.lay, walk: r.walk }; }
    if (b.shops) { const r = walked(b, b.shops, path, { doors: at(b.shops.doors), bays: b.shops.bays, accessible: b.shops.accessible }); return { shops: r.lay, walk: r.walk }; }
    if (b.flats) { const r = walked(b, b.flats, path, { doors: at(b.flats.doors), bays: b.flats.bays, accessible: b.flats.accessible }); return { flats: r.lay, walk: r.walk }; }
    if (b.town) { const r = walked(b, b.town, townhouseParams()['width.path'], { doors: b.town.rows.flatMap((x) => at(x.doors)), shared: b.town.parking }); return { town: { ...r.lay, greenArea: totalArea(r.lay.green) }, walk: r.walk }; }
    return {};
  };
  const homesIn = (p: MainStreetPlan) => {
    const d = pr!.massing.design;
    return Math.floor((p.buildings.filter((b) => b.kind === 'mixed_use').reduce((s, b) => s + b.homes, 0) * d.efficiency) / d.averageUnitArea) + p.liveWork;
  };
  const homesOf = (b: (typeof inPlan)[number], plan: MainStreetPlan | null) => b.planned.homes ?? (plan ? homesIn(plan) : b.town?.homes ?? b.flats?.homes ?? blockHomes(b.use, polygonArea(b.polygon)));
  // Shops are sized to what the homes would support, unless the person gives a floor. The rest of the ground floor is homes.
  const rowLots = lots.filter((l) => l.typology === MAIN_ROW_ID);
  const most = inPlan.some((b) => b.use === 'mixed_use' || b.use === 'commercial') ? shopFloorSupported(q, lots, massings, inPlan.map((b) => ({ use: b.use, homes: homesOf(b, b.full) }))) : 0;
  const floorOf = (b: (typeof inPlan)[number]) => b.planned.floor ?? (b.use === 'commercial' ? b.shops?.floor ?? shopsBlockFloor(polygonArea(b.polygon)) : undefined);
  const shopsElsewhere = inPlan.reduce((s, b) => s + (b.full ? 0 : floorOf(b) ?? 0), 0);
  const mains = inPlan.filter((b) => b.full), open = openFronts(mains.map((b) => ({ fronts: shopFronts(b.full!), ...(b.planned.floor ? { floor: b.planned.floor } : {}) })), most - shopsElsewhere);
  const placed: PlacedBrief[] = inPlan.map((b) => {
    const main = b.full ? b.court(open[mains.indexOf(b)]) : null, plan = main?.plan ?? null, done = main ?? b.done;
    const homes = homesOf(b, plan), floor = floorOf(b) ?? plan?.shops ?? 0, students = b.planned.students ?? 0, walks = walksOf(b, plan);
    for (const n of walks.walk?.gaps ?? []) notes.push(`${b.planned.label}: ${n}`);
    if (done) violations.push(...plantingViolations(done.land, b.townPlanting, { id: b.planned.id, label: b.planned.label }));
    return {
      id: b.planned.id, use: b.use, label: b.planned.label, polygon: b.polygon, homes, floor, students,
      trips: blockLoad({ use: b.use as BlockUse, homes, floor, students }).trips,
      estimated: plan ? b.planned.homes === undefined || b.planned.floor === undefined : b.use === 'commercial' ? b.planned.floor === undefined : b.planned.homes === undefined && homes > 0, ...walks,
      ...(done ? { land: done.land } : {}), ...(done?.cost ? { cost: done.cost } : {}),
    };
  });

  // Live-work units in the main street rows: as many as the person asks for, from the shops already placed outward, else
  // from the way in off the busiest outside road. They are homes with a work space, so they take none of the shop demand.
  const liveWork: NonNullable<FabricResult['liveWork']> = [];
  if (rowLots.length) {
    const wanted = pr!.lanes!.rows!.liveWork, mine = new Set(rowLots.map((l) => l.id)), at = rowLots.map((l) => centroid(l.polygon.outer));
    const homes = wanted ? housesOf(lots).houses.filter((h) => mine.has(h.lot)).flatMap((h) => { const polygon = workSpace(h); return polygon ? [{ lot: h.lot, polygon, floor: polygonArea(polygon), at: centroid(h.footprint.outer) }] : []; }) : [];
    const gap = (p: Pt) => Math.min(...at.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
    const beside = placed.filter((b) => b.floor > 0).map((b) => centroid(b.polygon.outer)), open = (q.access ?? []).filter((a) => a.movement === 'full' || a.movement === 'right-in-right-out'), top = Math.max(...open.map((a) => roadRank(a.externalClass))), ways = open.filter((a) => roadRank(a.externalClass) === top).map((a) => a.at);
    const from = [...(beside.length ? beside : ways)].sort((a, b) => gap(a) - gap(b))[0] ?? at[0]!;
    const far = (p: Pt) => Math.hypot(p.x - from.x, p.y - from.y);
    for (const h of homes.sort((a, b) => far(a.at) - far(b.at)).slice(0, wanted)) liveWork.push({ lot: h.lot, floor: h.floor, polygon: h.polygon });
    if (liveWork.length < wanted) notes.push(`The main street rows have ${liveWork.length} homes that can be live-work, fewer than the ${wanted} asked for.`);
  } else if (pr?.lanes?.rows) notes.push(pr.lanes.rows.streets.length ? 'No main street rows fit: they need a block with a rear lane and its long side on the main street. A grid laid out for lanes has them.' : 'No main street rows: every street here is the same class, so none is the main street.');

  // Every park needs public access (SPEC 22.1): park blocks the lot fabric made, cluster open space and open space blocks.
  const publicWalkways = [...walkways.flatMap((w) => w.polygon), ...remnants.filter((r) => r.use === 'walkway').map((r) => r.polygon)];
  const parks: ParkParcel[] = [
    ...remnants.filter((r) => r.use === 'park').map((r, i) => ({ id: `park-${i + 1}`, polygon: r.polygon, label: `Park block ${i + 1}` })),
    ...openSpace.map((p, i) => ({ id: `open-${i + 1}`, polygon: p, label: `Open space ${i + 1}` })),
    ...q.blocks.filter((b) => b.program === 'open_space').map((b) => ({ id: b.id, polygon: b.polygon, label: b.name })),
  ];
  // Parks are planted once the lots are settled: the first quick layout leaves them plain.
  const roadsBeside = (pr?.streets ?? []).flatMap((s) => (s.width ? [{ points: s.points, width: s.width }] : []));
  const parkPlanting = q.leftovers === 'defer' ? [] : remnants.filter((r) => r.use === 'park').map((r) => plantPark({ park: r.polygon, streets: roadsBeside, keep: walkways.flatMap((w) => w.polygon) }));
  // Conservation blocks need public access too (SPEC 22.1), at the conservation access width.
  const conservation = remnants.filter((r) => r.use === 'conservation').map((r, i) => ({ id: `conservation-${i + 1}`, polygon: r.polygon, label: `Conservation block ${i + 1}` }));
  if (conservation.length) violations.push(...checkConservationAccess({ blocks: conservation, publicRow: q.row, walkways: publicWalkways, accessWidth: DEFAULT_OPEN_SPACE_PARAMS.conservationAccessWidth }));
  if (parks.length) {
    const rules = loadCombined((q.blocks[0] ?? lotJobs[0])?.binding.presetIds ?? []);
    violations.push(...checkParkAccess({ parks, publicRow: q.row, walkways: publicWalkways, accessWidth: DEFAULT_OPEN_SPACE_PARAMS.accessWidth, rules }));
  }

  const { mix, maxMixGap } = siteMix(lots, q.typologies, q.mixBasis);
  // The rows come from the street, not the mix, so they stand beside it.
  if (rowLots.length) mix.push({ typology: MAIN_ROW_ID, target: 0, achieved: 0, units: rowLots.reduce((s, l) => s + l.units, 0), lots: rowLots.length, frontage: rowLots.reduce((s, l) => s + l.frontage, 0), beside: true });
  const apartmentUnits = massings.reduce((s, m) => s + m.units, 0);
  const units = lots.reduce((s, l) => s + l.units, 0) + apartmentUnits;
  const stalls = parking.reduce((s, p) => s + (p.layout?.metrics.stalls ?? 0), 0);
  // Right-in, right-out only access is flagged in subdivision mode, never refused (SPEC 4.4).
  let traffic: TrafficEstimate | undefined;
  if (q.access?.length) {
    const rules = loadCombined((q.blocks[0] ?? lotJobs[0])?.binding.presetIds ?? []);
    violations.push(...checkRiroOnly(q.access, units, rules));
    // Traffic on each street against the volume for its class (SPEC 4.4).
    const homes: { at: Pt; units: number; trips?: number }[] = [...lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units })), ...massings.map((m) => ({ at: centroid(m.polygon.outer), units: m.units }))];
    // Blocks of the brief add their own homes, shops and students.
    for (const b of placed) if (b.trips > 0) homes.push({ at: centroid(b.polygon.outer), units: b.homes, trips: b.trips });
    if (pr) { const t = checkTraffic(q.access, pr.streets.filter((s) => s.kind === 'street'), homes, rules); traffic = t.traffic; violations.push(...t.violations); }
  }
  // Street spacing against whole lot depths (SPEC 7.3): reported, the streets are never moved.
  if (pr && q.typologies.length) {
    const fabricBlocks = q.blocks.filter((b) => b.program === 'lot_fabric').map((b) => ({ id: b.id, polygon: b.polygon }));
    const streets = pr.streets.filter((s) => s.kind === 'street');
    // A block with a lane is two lots and the lane deep: half the lane goes with each row.
    for (const laned of [false, true]) {
      const some = fabricBlocks.filter((b) => lanes.some((l) => l.zone === b.id) === laned), half = laned ? Math.max(...lanes.map((l) => l.width)) / 2 : 0;
      if (some.length) violations.push(...blockDepthChecks({ blocks: some, streets, row: q.row, targetDepth: (laned ? laneLimit('lotDepth.target') : designLotDepth(q.typologies, q.lotDepth, q.maxLotDepth)) + half, ...(q.maxLotDepth !== undefined ? { maxDepth: q.maxLotDepth + half } : {}) }));
    }
  }
  return {
    lots, remnants, ...(parkPlanting.length ? { parkPlanting } : {}), ...(placed.length ? { placed } : {}), ...(liveWork.length ? { liveWork } : {}), mix, maxMixGap,
    metrics: {
      lots: lots.length, units, lotBlockArea, lotArea: lots.reduce((s, l) => s + l.area, 0),
      unitsPerHa: lotBlockArea ? units / (lotBlockArea / 10000) : 0,
      relief: lots.filter((l) => l.status === 'relief').length,
      action: lots.filter((l) => l.status === 'action').length,
    },
    parking, stalls,
    violations, notes,
    // A lot in relief is a deliberate request (SPEC 7.3): the gate then holds it to the shape rules only.
    validity: validityFaults({ lots, remnants, row: q.row, relief: lots.some((l) => l.status === 'relief'), futureConnections: (q.access ?? []).filter((a) => a.movement === 'future-connection').map((a) => a.at) }),
    massings, walkways, lanes, openSpace, ...(traffic ? { traffic } : {}),
    gradient: todOn ? gradient : null,
    principles: pr ? principleMetrics(q, pr, { lots, massings, lotJobs, openSpace, network, stalls, units, apartmentUnits }) : null,
  };
}

/** The most shop floor the homes on the site and nearby would support (m2), by the methods in docs/METHODS.md. */
function shopFloorSupported(q: FabricRequest, lots: readonly PlacedLot[], massings: readonly PlacedMassing[], blocks: readonly { use: LandUse; homes: number }[]): number {
  const kinds = new Map(q.typologies.map((t) => [t.id, t.kind])), ppu = { kind: 'ruleset' as const, rules: torontoPpuRules() };
  const persons = (kind: string) => personsPerUnit(ppu, PPU_CATEGORY[kind] ?? PPU_CATEGORY.detached!)?.value ?? 0;
  let homes = 0, people = 0;
  kinds.set(MAIN_ROW_ID, 'townhouse');
  const add = (n: number, kind: string) => { homes += n; people += n * persons(kind); };
  for (const l of lots) add(l.units, kinds.get(l.typology) ?? 'detached');
  for (const m of massings) add(m.units, 'apartment');
  for (const b of blocks) add(b.homes, b.use.endsWith('townhouse') ? 'townhouse' : 'apartment');
  // Homes nearby are taken to hold as many people as homes here.
  const near = q.principles?.nearbyHomes ?? 0;
  return shopSupport(homes + near, people * (homes ? (homes + near) / homes : 0)).high;
}

/** The SPEC section 9 metrics, over the network of streets and walkways. */
function principleMetrics(
  q: FabricRequest, pr: PrinciplesRequest,
  r: { lots: PlacedLot[]; massings: PlacedMassing[]; lotJobs: BlockJob[]; openSpace: Polygon[]; network: NetLine[]; stalls: number; units: number; apartmentUnits: number },
): PrincipleMetrics {
  const graph = buildGraph(r.network);
  const points = [
    ...r.lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units })),
    ...r.massings.map((m) => ({ at: centroid(m.polygon.outer), units: m.units })),
  ];
  const lens = r.lotJobs.flatMap((j) => blockFaces(j.polygon).map((f) => f.reduce((s, p, i) => (i ? s + Math.hypot(p.x - f[i - 1]!.x, p.y - f[i - 1]!.y) : 0), 0)));
  const compliant = lens.filter((l) => l <= pr.maxBlockLength + 1e-9).length;
  const parkTargets = [
    ...r.openSpace.map((p) => centroid(p.outer)),
    ...q.blocks.filter((b) => b.program === 'open_space').map((b) => centroid(b.polygon.outer)),
  ];
  const openArea = totalArea(r.openSpace) + q.blocks.filter((b) => b.program === 'open_space').reduce((s, b) => s + polygonArea(b.polygon), 0);
  const d = pr.station && points.length ? directness(graph, pr.station, points.map((p) => p.at)) : NaN;
  return {
    walkshed: pr.station ? walkshed(graph, pr.station, points, pr.walkshedRadii) : null,
    intersectionDensity: intersectionDensity(graph, pr.siteArea),
    directness: Number.isFinite(d) ? d : null,
    faces: { total: lens.length, compliant, percent: lens.length ? (100 * compliant) / lens.length : 100, maxLength: Math.max(0, ...lens) },
    openSpaceShare: pr.siteArea > 0 ? openArea / pr.siteArea : 0,
    parkShare: parkTargets.length && r.lots.length ? shareWithin(graph, r.lots.map((l) => centroid(l.polygon.outer)), parkTargets, pr.parkRadius) : null,
    stallsPerUnit: r.stalls > 0 && r.units > 0 ? r.stalls / r.units : null,
    apartmentUnits: r.apartmentUnits,
    apartmentBlocks: r.massings.length,
  };
}

/** The main streets of a plan: the widest class drawn, where there is a narrower one too. */
export const mainStreetsOf = (roads: Pick<RoadResult, 'roads'>): { points: Pt[]; width: number }[] => {
  const widths = roads.roads.map((r) => r.width), wide = Math.max(...widths);
  return widths.some((w) => w < wide - 1e-6) ? roads.roads.filter((r) => r.width >= wide - 1e-6).map((r) => ({ points: r.centreline, width: r.width })) : [];
};

/** The principles a project's settings ask for, in the plain form the worker takes. */
export function buildPrinciples(doc: Doc, roads: RoadResult): PrinciplesRequest {
  const p = doc.principles;
  const ctx: MassingContext = {};
  if (p.massing.overlayHeight !== null) ctx.overlayHeight = p.massing.overlayHeight;
  if (p.massing.overlayStoreys !== null) ctx.overlayStoreys = p.massing.overlayStoreys;
  if (p.massing.labelDensity !== null) ctx.labelDensity = p.massing.labelDensity;
  if (p.massing.labelUnits !== null) ctx.labelUnits = p.massing.labelUnits;
  // A block's front was cut to the street before the streets were drawn exactly, so it may fall a hair short of the
  // street line. It is grown past that hair, clear of the other blocks; the street block it stands in trims it.
  const rings = (doc.planned ?? []).map((b) => polygon([...b.ring]));
  const blocks = rings.map((r, i) => difference(offset([r], PLANNED_HAIR), rings.filter((_, k) => k !== i)).sort((a, b) => polygonArea(b) - polygonArea(a))[0] ?? r);
  return {
    siteArea: roads.metrics.siteArea,
    ...(doc.nearbyHomes ? { nearbyHomes: doc.nearbyHomes } : {}),
    streets: roads.roads.map((r) => ({ id: r.id, points: r.centreline, kind: 'street' as const, width: r.width })),
    midblock: p.midblock.on ? { maxBlockLength: p.midblock.maxBlockLength, walkwayWidth: p.midblock.walkwayWidth } : null,
    ...(p.lanes.on || Object.values(p.lanes.blocks).some(Boolean) ? { lanes: { width: laneStandard(bindingFor(doc, doc.zones.id).presetIds)?.width ?? p.lanes.width, all: p.lanes.on, blocks: p.lanes.blocks, ...(p.lanes.rows ? { rows: { streets: mainStreetsOf(roads), blocks: p.lanes.rowBlocks, liveWork: p.lanes.liveWork } } : {}) } } : {}),
    courtEnds: roads.bulbs.map((b) => ({ at: b.centre, radius: b.fittedStreetLineRadius })),
    cluster: p.cluster.on ? { share: p.cluster.share } : null,
    reserved: [
      // Blocks come out of the cluster style's open land; a hair of it left beside one is no block.
      ...(doc.openSpace ?? []).flatMap((o) => (o.use === 'conservation' && doc.planned?.length
        ? difference([polygon(o.ring)], blocks).filter((p) => offset([p], -2).length).map((p) => ({ polygon: p, use: o.use }))
        : [{ polygon: polygon(o.ring), use: o.use }])),
      ...(doc.planned ?? []).map((b, n) => {
        const i = doc.brief.find((x) => x.id === b.item);
        return { polygon: blocks[n]!, use: b.use, planned: { id: b.id, label: BLOCK_LABELS[b.use], ...(b.parking ? { parking: b.parking } : {}), ...(i?.homes ? { homes: i.homes } : {}), ...(i?.floor ? { floor: i.floor } : {}), ...(i?.students ? { students: i.students } : {}) } };
      }),
    ],
    tod: p.tod.on ? { coreDistance: p.tod.coreDistance, edgeDistance: p.tod.edgeDistance, apartmentDistance: p.tod.apartmentDistance ?? undefined, coreMix: p.tod.coreMix, edgeMix: p.tod.edgeMix } : null,
    station: p.tod.station,
    massing: { design: { floorToFloor: p.massing.floorToFloor, efficiency: p.massing.efficiency, averageUnitArea: p.massing.averageUnitArea }, context: ctx },
    maxBlockLength: p.midblock.maxBlockLength,
    planting: p.planting,
    walkshedRadii: p.metrics.walkshedRadii,
    parkRadius: p.metrics.parkRadius,
  };
}

/** The road class a kept right-of-way takes: the class of the first drawn street, else the local class. */
export function fixedStreetClass(doc: Pick<Doc, 'streets'>): string {
  return doc.streets[0]?.roadClass ?? 'local';
}


/** Run a whole saved project (roads, then lots and parking) and return its measures for comparison. */
export function computeScenario(doc: Doc): Measures {
  if (doc.boundary.length < 3) return {};
  const sv = surveyGeneratorInputs(doc.survey, fixedStreetClass(doc));
  const roads = computeRoads({
    site: siteGeometry(doc.boundary),
    streets: [...centrelinesOf(doc.streets), ...sv.fixedStreets],
    binding: bindingFor(doc, doc.zones.id),
    minBlockArea: DEFAULTS.minBlockArea,
    exclusions: sv.exclusions,
    keepOut: noStreetLand(doc),
  });
  const zones = syncBlocks(doc.zones, doc.boundary, roads.blocks);
  const d = { ...doc, zones };
  const blocks: BlockJob[] = zones.children.filter((c) => c.kind === 'block').map((n) => ({
    id: n.id, name: n.name, polygon: n.geometry, program: n.program?.kind, binding: bindingFor(d, n.id),
  }));
  const fabric = computeFabric({
    blocks: blocks.filter((b) => b.program === 'lot_fabric' || b.program === 'surface_parking' || b.program === 'open_space'),
    row: roads.row,
    typologies: doc.lotMix.typologies,
    mixBasis: doc.lotMix.mixBasis,
    parkingParams: toParkingParams(doc.params),
    maxLotDepth: doc.maxLotDepth ?? undefined,
    lotDepth: DEFAULTS.lotDepth,
    maxDepthRatio: DEFAULTS.maxDepthRatio,
    principles: buildPrinciples(doc, roads),
    exclusions: sv.exclusions, buildingKeepClear: sv.buildingKeepClear, parkingExclusions: sv.parkingExclusions, lotLineOverrides: doc.lotLineRoles,
    access: doc.accessPoints,
  });
  const y = yieldFromLayout(doc, roads, fabric);
  const yv = (key: string, label: string): Measures => { const v = y?.byKey[key]?.value; return v === null || v === undefined || !Number.isFinite(v) ? {} : { [label]: v }; };
  return {
    ...lotMeasures(fabric),
    ...yv('land.netDevelopableHa', 'net developable (ha)'),
    ...yv('density.netResidentialUph', 'units per net residential ha'),
    ...yv('population.total', 'population'),
    ...yv('peopleAndJobs.perGrossHa', 'people and jobs per gross ha'),
    ...yv('parkland.requiredLandM2', 'parkland to convey (m2)'),
    'apartment units': fabric.principles?.apartmentUnits ?? 0,
    'road area (m2)': roads.metrics.roadArea,
    'block area (m2)': roads.metrics.blockArea,
    'parking stalls': fabric.stalls,
  };
}
