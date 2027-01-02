/**
 * Pure compute for Subdivision mode: roads, then lots and parking per block.
 * Runs inside the worker; kept free of browser APIs so tests can call it.
 */
import { exactly } from './decisionMarks.ts';
import { cellPolygon, layOver, stillFit, type HandLots } from '../generators/lots/hand.ts';
import { crossings, type Cell } from '../generators/lots/edit.ts';
import { designsAsked, type KeptDesign } from './acceptedDesigns.ts';
import { programmeAsked, shareIn } from './blockProgramme.ts';
import { finishedPlan } from './heldDesigns.ts';
import { acceptedOn, type AcceptedLot } from './lotEdits.ts';
import type { Measures } from '../core/scenarios.ts';
import { measuresOf } from './measures.ts';
import { bufferLine, lineLength, bounds, despike, centroid, closestOnSegment, difference, intersection, labelPoint, offset, pointInPolygon, polygon, polygonArea, pt, signedArea, totalArea, union, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { isLine } from '../geometry/width.ts';
import { requireSound } from '../geometry/outline.ts';
import { PENDING, DEFAULT_OPEN_SPACE_PARAMS, LotCache, MIX_GAP, type BlockAsk, type Lot, type LotInput, type LotLineOverride, type LotResult, type LotStep, type MixBasis, type MixRow, type Typology } from '../generators/lots/index.ts';
import { measureLots, type LotShape } from '../generators/lots/index.ts';
import { tookLand } from '../generators/lots/validity.ts';
import { BAND_CELL, BEHIND_LOTS, designLotDepth, FUTURE_BLOCK, OPEN_SPACE_CANDIDATE, UNREACHED_LAND } from '../generators/lots/index.ts';
import { convexHull } from '../generators/lots/cells.ts';
import { blockDepthChecks } from '../generators/lots/blockDepth.ts';
import { DEFAULT_VALIDITY_PARAMS, LABEL_ROUNDING, distToRow, lotFailsGate, validityFaults, type ValidityFault } from '../generators/lots/validity.ts';
import { checkConservationAccess, checkParkAccess, type ParkParcel } from '../generators/parks/access.ts';
import type { TrafficEstimate } from '../principles/traffic.ts';
import { checkRiroOnly, checkTraffic, usable, type SiteAccess } from './access.ts';
import { constraintInputs } from '../survey/checks.ts';
import type { SurveyReviewState } from '../survey/types.ts';
import type { MassingContext, MassingDesign, MassingResult } from '../generators/massing/index.ts';
import { generateParking, rowStandards } from '../generators/parking/index.ts';
import type { ParkingLayout, ParkingParams } from '../generators/parking/types.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { generateRoadsIn } from '../generators/roads/inFrame.ts';
import { eachInFrame, inFrame, type SiteFrame } from '../geometry/siteFrame.ts';
import { lotStepsIn, madeIn } from '../generators/lots/inFrame.ts';
import { walk, type ProgramKind, type ZoneNode } from '../core/zones.ts';
import type { ComplianceMode, OverrideLayer, Violation } from '../rules/index.ts';
import { DEFAULTS, fixedDepth, GROWTH, reaches } from './defaults.ts';
import { heldMixes, type AreaMix, bindingFor, blockMixOf, centrelinesOf, siteGeometry, blocksWithProgram, syncBlocks, type Doc } from './docmodel.ts';
import { toParkingParams } from './params.ts';
import { patternLayout } from '../principles/layout.ts';
import { joinLinks, walkReport, type Crossing, type WalkReport } from '../principles/blockWalks.ts';
import { parkPaths } from '../principles/parkPaths.ts';
import { mixShares, type MixBlock, type MixKind } from '../principles/mixShares.ts';
import { blockFaces, insertMidblockConnections, WALKWAY_DEFAULTS, type CourtEnd, type WalkwayReason } from '../principles/midblock.ts';
import { EDGE, outsideLand, sidesFor } from '../principles/siteEdges.ts';
import { NET } from '../principles/laneNetwork.ts';
import { runPast } from '../principles/sharedGrid.ts';
import { insertLanes, laneCuts, laneLimit, NO_LANE, type Lane, STREET_LOT } from '../principles/lanes.ts';
import { clusterOpenSpace } from '../principles/openspace.ts';
import { directness, intersectionDensity, shareWithin, walkshed } from '../principles/metrics.ts';
import { STREET_DEFAULTS } from '../principles/streetSection.ts';
import { HIERARCHY } from '../principles/hierarchy.ts';
import { buildGraph, type NetLine } from '../principles/network.ts';
import { linesFor, type MoveLine } from '../principles/movement.ts';
import type { Mix } from '../principles/tod.ts';
import { centrePlaces, neighbourhoodRule } from '../principles/centres.ts';
import { stepMix, stepMixBeside, walkField } from '../principles/densityStep.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { housesLines } from './siteSides.ts';
import { lotInputs, plansNeighbourhood } from './neighbourhood.ts';
import { pathWidth } from './townParks.ts';
import { resolve, resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { BLOCK_SEARCH, type BlockUse } from '../principles/blocks.ts';
import { blockWings, cutOff } from '../principles/blockWings.ts';
import { askedOf, blockParts, isMixUse, layPart, mixReport, MIX_USES, rowTally, type BlockMix, type BlockPart, type MixReport, type MixUse } from '../principles/blockParts.ts';
import { townhouseBlock, townhouseForm, townhouseParams, type TownhousePlan } from '../principles/townhouseBlock.ts';
import { frontOf, mainStreetOn, type BesideStreet, mainStreetParams, shopFronts, type MainStreetInput, type MainStreetPlan } from '../principles/mainStreet.ts';
import { apartmentBlock, apartmentParams, parkingLevel, type BuildingEdit, type ApartmentPlan } from '../principles/apartmentBlock.ts';
import { shopsParams, type ParkingEdit, type ShopsPlan } from '../principles/shopsBlock.ts';
import { plantingRoom, plantingViolations, landscapeParams, townRules, type BlockLandscape, type LandscapeUse } from '../principles/blockLandscape.ts';
import { plantPark, type ParkPlanting } from '../principles/parkPlanting.ts';
import { garbageRoom, wasteRules, type WasteRules } from '../principles/waste.ts';
import { checkFire, checkSchool, checkTransformer, checkYards, fireCorner, joinServices, serviceRules, type BlockServices, type SchoolLevel, type ServiceValues } from '../principles/siteServices.ts';
import { streetEdges } from './designReview.ts';
import { sharedBoundary } from '../generators/parks/access.ts';
import { checkWaste, joinWaste, loadingNeeds, loadsToDraw, wasteViolations, type BlockWaste, type LoadQuery } from '../principles/wasteChecks.ts';
import { joinLand, joinTown, plantedFlats, plantedMain, plantedShops, plantedTown, type PlantingCost, type PlantingRules, townAmenity } from '../principles/plantedBlocks.ts';
import { BLOCK_LABELS, HOME_USES, SHOP_FLOOR_USES, blockHomes, blockLoad, openFronts, shopSupport, shopsBlockFloor, type PlannedBlock } from './brief.ts';
import { edgePaths, noStreetLand } from './pattern.ts';
import { isKept } from './kept.ts';
import type { LandUse } from '../generators/lots/index.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { garageParams, type GarageParams } from '../principles/undergroundParking.ts';
import { housesOf } from '../principles/houses.ts';
import { inZones } from '../generators/lots/zones.ts';
import { MAIN_ROW_ID, mainRowType, takesRows, workSpace } from '../principles/mainRows.ts';
import { curbOf } from './streetModel.ts';
import { amenityNeed, amenityViolations, edgeOf, type AmenityNeed, type HomeKind } from '../principles/amenity.ts';
import { laneStandard, loadCombined, loadTown, projectTown, townOf } from './rulesets.ts';
import { parkAsked, parklandFor, PPU_CATEGORY } from './yieldRun.ts';
import { computeParkland, personsPerUnit, torontoPpuRules } from '../yield/index.ts';

/** What a zone runs with: the ruleset, option choices, override layers and mode. */
export interface Binding {
  presetIds: string[];
  settings: Record<string, string>;
  overrides: OverrideLayer[];
  mode: ComplianceMode;
}

export interface RoadsRequest {
  /** Street corners are drawn about their own middle (Doc.shapeFirst). */
  shapeFirst?: boolean;
  site: Polygon;
  streets: { id: string; roadClass: string; points: { x: number; y: number }[]; corner?: number; bend?: boolean; culDeSac?: boolean; futureConnection?: boolean; existingWidth?: number | null }[];
  binding: Binding;
  minBlockArea: number;
  /** Land that is not block land (SPEC 21.13): conveyed widenings and reserves, limit-line areas, through-ways. */
  exclusions?: Polygon[];
  /** Land no street may enter (noStreetLand). */
  keepOut?: Polygon[];
  /** Land to keep clear, where a local street that only ends in it stops at its edge. */
  stopAt?: Polygon[];
  /** Regular rows (LotMix.regular): street corners with no municipal rule take the design radius. */
  regular?: boolean;
  /** Street corners are read so that a hair's difference in the land does not lose one (SPEC 26.17). */
  steady?: true;
  /** The site's own frame its streets were laid out in (SPEC 26.15); without one they are drawn as given. */
  frame?: SiteFrame;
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
  requireSound(q.site.outer);
  const rules = loadCombined(q.binding.presetIds);
  // Said before the streets are drawn, with the street named: the rule engine can only say that no rule applies.
  const unknown = rules.rules.has('road.row.width') && q.streets.find((l) => !resolveIfApplicable(rules, 'road.row.width', { roadClass: l.roadClass }, { settings: q.binding.settings, overrides: q.binding.overrides }));
  if (unknown) throw new Error(`The loaded rules have nothing for one of its street types: street ${unknown.id} is of the type "${unknown.roadClass}". Choose another type for it, or load rules that cover it.`);
  return generateRoadsIn({
    site: q.site,
    centrelines: q.streets,
    rules,
    resolveOptions: { settings: q.binding.settings, overrides: q.binding.overrides },
    minBlockArea: q.minBlockArea,
    exclusions: q.exclusions,
    keepOut: q.keepOut,
    ...(q.stopAt?.length ? { stopAt: { land: q.stopAt, classes: [...new Set(q.streets.map((s) => s.roadClass))].filter((c) => roadRank(c) === roadRank('local')) } } : {}),
    ...(q.steady ? { steady: true } : {}), ...(q.shapeFirst ? { evenCorners: true } : {}), ...(q.regular ? { streetLineCorner: resolve(STREET_DEFAULTS, 'design.street.corner.streetline').value } : {}),
  }, q.frame);
}

export interface BlockJob {
  id: string;
  name: string;
  polygon: Polygon;
  program: ProgramKind | undefined;
  binding: Binding;
  /** Half of a lane block on a main street, which takes main street rows. */
  rows?: boolean;
  /** The person's own lot mix for this block, by typology; blank, it takes its share of the site's. */
  mix?: BlockMix;
  /** A piece of a block with a mix of its own (FabricRequest.areaMixes), cut apart from the rest of the block. */
  area?: number;
}

/** Planning principles for one run (SPEC section 9); a null section is off. */
export interface PrinciplesRequest {
  siteArea: number;
  /** The parkland the plan has to have: what the brief asks for (m2), or 0 and the rule the project uses. */
  parkland?: { asked: number; rule: Doc['yield']['parkland'] };
  /** Street centrelines, for the pedestrian network. */
  streets: MoveLine[];
  midblock: { maxBlockLength: number; walkwayWidth: number } | null;
  /** Public paths the person chose beside kept land (SPEC 6.17). */
  edgePaths?: { id: string; line: Pt[]; polygon: Polygon[] }[];
  /** Roads outside the site that homes face (SPEC 6.13). A lot faces one only where a rear lane serves it. */
  outside?: Polygon[];
  /** Rear lanes (SPEC 7.5): the lane's right-of-way and whether every block that can takes one. A block's own choice comes first. */
  lanes?: { width: number; all: boolean; streetsOnly?: boolean; blocks: Record<string, boolean>; /** Main street rows on: the streets they line. */ rows?: { streets: { points: readonly Pt[]; width: number }[]; /** Blocks set by hand. */ blocks: Record<string, boolean>; /** Live-work units asked for. */ liveWork: number } };
  /** The turning circles, which walkways may link onward. */
  courtEnds?: CourtEnd[];
  /** Homes outside the site that count toward local shop demand. */
  nearbyHomes?: number;
  cluster: { share: number } | null;
  /** Open space reserved before streets and lots (SPEC 22.6): lots keep off it and it is labelled a park or landscape block. */
  reserved?: { polygon: Polygon; use: LandUse; /** Natural land the person or a hazard keeps. */ kept?: true; /** The brief's block: its label and what the person says it holds. */ planned?: { id: string; label: string; /** Its outline is fixed, or its area is: it takes in no land beside it. Or its place is, and it takes in no more than rounding by itself. */ held?: 'shape' | 'size' | 'place'; /** The most it may grow to (m2), where the person says so. */ most?: number; homes?: number; /** The number of homes is not decided. */ homesOpen?: true; floor?: number; students?: number; level?: SchoolLevel; parking?: ParkingEdit; building?: BuildingEdit; mix?: BlockMix; wings?: true } }[];
  tod: { coreDistance: number; edgeDistance: number; apartmentDistance?: number; coreMix: Mix; edgeMix: Mix } | null;
  /** The site is planned as a neighbourhood: the housing mix steps down from its centre, in bands by the walk to it (m). `step`: 0 even, 1 fully sorted. */
  neighbourhood?: { walk: number; step: number; parkMin: number; /** Width of the paths in its parks and round its ponds, and the longest walkway between its streets (m). */ path: number; walkway: number } | null;
  /** Sides of the site with existing houses: land within a lot's depth of them takes the largest lots of the mix. */
  houses?: { lines: readonly (readonly Pt[])[]; depth: number } | null;
  /** Placed by the user; used for TOD and for the walkshed and directness metrics. */
  station: Pt | null;
  massing: { design: MassingDesign; context: MassingContext };
  /** Face length the 'percent compliant' metric is measured against (m). */
  maxBlockLength: number;
  /** The municipality whose planting, waste and loading rules blocks are checked against (`towns` in rulesets/index.json). */
  planting?: string | null;
  /** The person's own values for site services. */
  services?: ServiceValues;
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
  /** The land is shared out after this layout, so no block grows past the one tolerance (GROWTH). */
  oneTolerance?: boolean;
  /** The person fixed that depth (LotInput.exactDepth). */
  exactDepth?: boolean;
  /** Rows and rear lanes reach all of the land (LotInput.reach). */
  reach?: boolean;
  /** The shape of a lot counts as much as its size when a block is first divided (LotInput.shapeFirst). */
  shapeFirst?: boolean;
  /** Design choices: lot depth to aim for where a typology gives none (m), and the deepest a lot may be for its frontage. */
  lotDepth?: number;
  maxDepthRatio?: number;
  /** Regular rows (LotInput.regular). */
  regular?: boolean;
  principles?: PrinciplesRequest;
  /** The site's own frame its streets were laid out in (SPEC 26.15); without one the lots are cut as drawn. */
  frame?: SiteFrame;
  /** From the survey review (SPEC 21.13): land that is not lot land, and regions buildings keep off. */
  exclusions?: Polygon[];
  buildingKeepClear?: Polygon[];
  parkingExclusions?: Polygon[];
  /** The person's lot line roles (SPEC 4.5). */
  lotLineOverrides?: LotLineOverride[];
  /** Lots shaped by hand, and the deficiencies the person has accepted (SPEC Phase 13). */
  hand?: HandLots;
  accepted?: AcceptedLot[];
  /** Confirmed access points, for the right-in, right-out only check (SPEC 4.4). */
  access?: SiteAccess[];
  /** Mixes of homes held by one piece of land between streets and blocks (SPEC 26.4). */
  areaMixes?: readonly AreaMix[];
  /** Lots, leftover land, lanes and walkways already settled: they are taken as they are, and only what is worked out from them is worked out (SPEC 26.6). */
  as?: Pick<FabricResult, 'lots' | 'remnants' | 'lanes' | 'walkways' | 'openSpace'> & { /** Lots shaped by hand still lie over it. */ hand?: true };
  /** Layouts of a block the person chose, put back where the land is as it was (heldDesigns.ts). */
  designs?: readonly KeptDesign[];
  /** Those the project lists that still answer what is asked, and whose lots are not to hand: their land is laid out again, and that is said. */
  unheld?: readonly string[];
  /** 'defer' gives a first layout at once, leaving the leftover search to a second run (LotInput.leftovers, SPEC Phase 14). */
  leftovers?: LotInput['leftovers'];
  /** Finish only this share of the blocks: one worker's part of the second run (LotInput.share). */
  share?: LotInput['share'];
  /** Finish blocks side by side; left out, by the size of the site (`finishedSideBySide`). */
  sideBySide?: boolean;
  /** Measurement only (SPEC Phase 14): each lot block balances its own mix, as if alone, rather than across blocks that share a binding. Off by default. */
  ownMix?: boolean;
  /** Each lot block is given its share of the mix before any lot is cut (SPEC 26.17, blockProgramme.ts). `given`: the shares the project keeps, by a place in the block. Left out, blocks are cut in turn against a count of the lots before them. */
  shares?: { given?: readonly BlockShare[] };
}
/** One block's share of the housing mix, by frontage (0 to 1). */
export interface BlockShare { at: Pt; parts: Record<string, number> }

/** A large site's blocks are finished side by side (LotInput.sideBySide), for speed; a smaller one's in turn. */
export const finishedSideBySide = (q: Pick<FabricRequest, 'blocks' | 'row' | 'sideBySide'>): boolean => q.sideBySide ?? totalArea([...q.blocks.map((b) => b.polygon), ...q.row]) > HIERARCHY.largeSite;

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
  /** Homes counted: those that fit, where the block is laid out. */
  homes: number;
  /** How many homes there will be is not decided, so `homes` is none and no building is drawn. */
  homesOpen?: true;
  /** The number the person asked for, where fewer fit. */
  homesAsked?: number;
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
  /** The building mix asked of the block against what is drawn. */
  mix?: MixReport;
  /** What the walks inside the block join to the street, and what they do not. */
  walk?: WalkReport;
  /** The planting and paved places of a laid-out block, with the check of each, and what the planting cost. */
  land?: BlockLandscape;
  cost?: PlantingCost;
  /** Waste collection and loading, checked, and what room for the truck cost. */
  waste?: BlockWaste;
  wasteCost?: PlantingCost;
  /** Fire route, transformer, yards for waste and loading, and a school's site, checked. */
  services?: BlockServices;
}

export interface FabricResult {
  lots: PlacedLot[];
  /** The share of the mix each block was given, where the blocks were cut on their own. */
  shares?: BlockShare[];
  remnants: { polygon: Polygon; reason: string; kind?: 'block' | 'remnant'; use?: LandUse; /** What a leftover piece could become if the person says so. */ could?: 'park' | 'landscape' | 'walkway'; /** The placed block of the brief this is. */ planned?: string; /** Natural land the person or a hazard keeps. */ kept?: true }[];
  /** Blocks placed for the brief: what each holds, and the layout of a mixed use block. */
  placed?: PlacedBrief[];
  /** Live-work units in main street rows: the lot, the work space's floor area (m2) and the part of the house it takes. */
  liveWork?: { lot: string; floor: number; polygon: Polygon }[];
  mix: MixRow[];
  maxMixGap: number;
  /** The chosen layouts this plan shows, as they were chosen. */
  designs?: KeptDesign[];
  /** Chosen layouts whose lots were not to hand, so their land was laid out again. */
  unheld?: string[];
  /** Lot blocks with a mix of their own: asked against drawn, by block. */
  blockMix?: Record<string, MixReport>;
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
  /** Every way on foot, joined where they meet: streets, walkways and paths in parks. */
  network?: NetLine[];
  /** Land no lot could be cut from beside a block whose shape is fixed, with the outline the block would have if it took it in: for the person to accept (SPEC 6.8). */
  takeIn?: { planned: string; label: string; ring: Pt[]; area: number }[];
  /** The paved paths in the parks of a site planned as a neighbourhood. */
  parkPaving?: Polygon[];
  gradient: BlockGradientOut[] | null;
  principles: PrincipleMetrics | null;
  /** Vehicles a day on each street and at each access point, estimated from the homes (SPEC 4.4). */
  traffic?: TrafficEstimate;
  /** Edited lots: those held as fixed land when this plan was laid out, and those whose land is now taken by something else. */
  hand?: { base: Cell[]; lost: Cell[] };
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

/** Times a block asked for a number of homes is cut again (a search limit, not a standard). */
const COUNT_TRIES = 2;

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
/** Smaller than this (m2) is rounding between two outlines. */
const HAIR = 1e-3;
/** The part of a line from where it first enters a piece of land to where it last leaves it. */
function withinLand(line: readonly Pt[], land: Polygon): Pt[] {
  const cum = line.map((_, i) => line.slice(1, i + 1).reduce((n, p, k) => n + Math.hypot(p.x - line[k]!.x, p.y - line[k]!.y), 0)), at = line.slice(1).flatMap((b, i) => { const l = cum[i + 1]! - cum[i]!; return crossings(land.outer, line[i]!, b).filter((c) => c.t >= -1e-6 && c.t <= l + 1e-6).map((c) => ({ p: c.p, s: cum[i]! + c.t })); }).sort((a, b) => a.s - b.s);
  if (at.length < 2) return [...line];
  const from = at[0]!, to = at[at.length - 1]!; return [from.p, ...line.filter((_, i) => cum[i]! > from.s + 1e-6 && cum[i]! < to.s - 1e-6), to.p];
}
/** The least land counted as a block when saying which took no rear lane (m2). A reporting setting. */
const LANE_BLOCK = 1000;
/** How far a placed block may fall short of the street line (m): a drawing tolerance. */
const PLANNED_HAIR = 0.005;
const RESERVED_HAIRLINE = 0.05;
/** Half the width under which land in the corner between a fixed block and a street is a point, not part of a lot (m), and the most such a point holds (m2). Drawing settings. */
const CUSP = 1.5, CUSP_MOST = 30;
/** The widest lattice gap bridged when such a piece joins its block (m): a drawing tolerance. */
const RESERVED_BRIDGE = 1e-3;
/** A sliver up to this wide between a lot and a rear lane is a drawing gap, not land (m). */
const LANE_GAP = 0.25;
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
/** Least distance between paths across a park (m). */
const PARK_CROSSING = resolve(WALKWAY_DEFAULTS, 'design.walkway.park.crossing').value;
/** Fewer lots than this on the land beside a placed block, some of them poor, and the block takes the land. A design setting. */
const FEW_LOTS = 4;
/**
 * What a placed block may grow by taking the leftover land beside it, as a share of its size, in an ordinary layout. Design settings.
 * Where the land is then shared out (`oneTolerance`), none of these holds: every block keeps to GROWTH, and what it leaves goes to the lots (SPEC 27.B2a).
 */
const BLOCK_TAKES = 0.15;
/** The same for open blocks (park, school, civic site, pond, land held for later): a block takes the shape of the land between the streets and lots round it, so only its size is held. */
const OPEN_TAKES = 0.6;
/** The same for a built block taking a piece wide enough to build or plant on: a block need not be a rectangle. How much it grows, and how much less of its convex hull it may fill. */
const BLOCK_ODD = 0.25, BLOCK_LEG = 0.3;
/** Half the narrowest part an open block may have (m), so it never runs out in a strip nobody can use, and the share of the land it takes that may be narrower. Design settings. */
const OPEN_NECK = 5, OPEN_THIN = 0.12;
/** Land behind a row whose depth is held is set apart from this size (m2) and half width (m). Design settings. */
const BEHIND = { least: 250, half: 4 };
const OPEN_BLOCKS: readonly string[] = ['park', 'school', 'civic', 'stormwater', 'future'];
/** How much less of its convex hull a block may fill for taking that land. A design setting. */
const BLOCK_SQUARE = 0.03;
/** The same where it takes the rest of its street block, whose streets give it its shape. A design setting. */
const BLOCK_WHOLE = 0.15;

const UNHELD = 'The lots of a block layout you chose are not in this project, so that land was laid out again and can differ.';
/** A plan that says which chosen layouts could not be put back because their lots are not in the project, and only those. */
export const sayUnheld = ({ unheld: _, notes, ...r }: FabricResult, ids: readonly string[]): FabricResult => ({ ...r, notes: [...notes.filter((n) => n !== UNHELD), ...ids.map(() => UNHELD).slice(0, 1)], ...(ids.length ? { unheld: [...ids] } : {}) });

/** Measuring of lots already drawn, each under the by-law of the block it is in (SPEC 26.9). */
export function lotMeasure(q: FabricRequest, lanes: FabricResult['lanes'], walkways: FabricResult['walkways']) {
  const blocks = q.blocks.filter((b) => b.program === 'lot_fabric'), blockOf = (p: Pt) => { const i = blocks.findIndex((b) => pointInPolygon(p, b.polygon)); return i < 0 ? null : { index: i + 1, id: blocks[i]!.id }; };
  const typologies = [...q.typologies, mainRowType(q.typologies)];
  const measure = (shapes: readonly LotShape[]) => shapes.map((sh): Lot | null => {
    const b = blockOf(labelPoint(sh.polygon)), j = b && blocks[b.index - 1]!.binding; if (!j) return null;
    const rules = loadCombined(j.presetIds);
    return measureLots({ row: q.row, typologies: inZones(rules, typologies), rules, mode: j.mode, resolveOptions: { settings: j.settings, overrides: j.overrides }, maxLotDepth: q.maxLotDepth, ...(q.exactDepth ? { exactDepth: true } : {}), ...(q.reach ? { reach: true } : {}), ...(q.shapeFirst ? { shapeFirst: true } : {}), lotDepth: q.lotDepth, buildingKeepClear: q.buildingKeepClear, ...(lanes.length ? { lanes } : {}), ...(walkways.length ? { walkways } : {}), lotLineOverrides: q.lotLineOverrides }, [sh])[0]!;
  });
  return { typologies, measure, blockOf };
}

export function computeFabric(q: FabricRequest, cache?: LotCache): FabricResult {
  const it = fabricSteps(q, cache);
  for (;;) { const s = it.next(); if (s.done) return s.value; }
}

/**
 * computeFabric one lot block at a time (SPEC Phase 14): it yields after each, so the worker can stop between blocks
 * for a newer request, and keeps finished blocks in `cache` for the next run.
 */
export function* fabricSteps(q: FabricRequest, cache?: LotCache): Generator<LotStep, FabricResult, void> {
  const { unheld, ...ask } = q;
  if (unheld?.length) return sayUnheld(yield* fabricSteps(ask, cache), unheld);
  const { hand, ...plain } = q;
  if (!hand?.cells.length) return (yield* layoutSteps(plain, cache))!;
  // The edited lots lie over the plan they were edited on. Where that plan has changed, they are held as fixed land and
  // the rest is laid out round them.
  return (yield* layoutSteps(q, cache)) ?? (yield* layoutSteps({ ...q, hand: { cells: hand.cells, base: hand.cells.filter((c) => c.typology) } }, cache, true)) ?? (yield* layoutSteps(plain, cache))!;
}

/** The work on shapes a layout is put together with. Done on the sheet's grid, the hairs it leaves on a curve were others each way a site was turned, and the lots followed them (SPEC 26.15). */
const SHAPES = { union, difference, intersection, offset, bufferLine, bridged, laneCuts, clusterOpenSpace, takesRows };

/** One layout of the plan. Null where the edited lots do not lie over it; `refit` keeps those that still have their land. */
function* layoutSteps(q: FabricRequest, cache?: LotCache, refit = false): Generator<LotStep, FabricResult | null, void> {
  const framed = q.frame ? inFrame(q.frame) : null, once = <I, O>(name: string, input: I, make: (i: I) => O): O => { const own = madeIn(framed, make), of = framed ? `${name}/${JSON.stringify(q.frame)}` : name; return cache ? cache.once(of, input, own) : own(input); };
  const { union, difference, intersection, offset, bufferLine, bridged, laneCuts, clusterOpenSpace, takesRows } = framed ? eachInFrame(framed, SHAPES) : SHAPES;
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
          polygon: part, kind: 'block', use: r.use, ...(r.planned ? { planned: r.planned.id } : {}), ...(r.kept ? { kept: true as const } : {}),
          reason: r.planned ? `${r.planned.label} block, placed for the block list.` : r.use === 'park' ? 'Park block reserved before the streets and lots (SPEC 22.6).' : r.kept ? 'Land kept open. No street or lot goes on it (SPEC 6.16).' : r.use === 'conservation' ? 'Conservation block: land the cluster style keeps as open space or natural heritage (SPEC 6.3).' : 'Landscape block reserved before the streets and lots (SPEC 22.6).',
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
    // A block no reserved land reaches keeps its outline to the point: the lots are laid by its street lines, and an
    // outline drawn again loses them on a curve.
    lotJobs = from.flatMap((j) => (totalArea(intersection([j.polygon], all)) < 1e-6 ? [j] : difference([j.polygon], all).flatMap(opened).filter((p) => {
      if (polygonArea(p) >= RESERVED_SPECK && offset([p], -RESERVED_HAIRLINE).length) return true;
      const grown = offset([p], RESERVED_HAIRLINE);
      const home = reservedBlocks.filter((r) => !r.planned || !res.some((x) => x.planned?.held && x.planned.id === r.planned)).map((r) => ({ r, touch: totalArea(intersection(grown, [r.polygon])) })).sort((a, b) => b.touch - a.touch)[0];
      const u = home && home.touch > 0 ? union([home.r.polygon], [p]) : [];
      // Under a square millimetre is no land, here as below: whether such a speck came out as nothing or as next to nothing turned on the last digit.
      if (u.length !== 1) return polygonArea(p) > 1e-6;
      home!.r.polygon = u[0]!;
      return false;
    }).map((poly) => ({ ...j, polygon: poly }))));
  }
  // Paths beside kept land come out of the lots before the lanes are planned, like any walkway, clear of the streets.
  const edgeLines: NetLine[] = [];
  if (pr?.edgePaths?.length && lotJobs.length) for (const x of pr.edgePaths) {
    const strip = difference(intersection(x.polygon, lotJobs.map((j) => j.polygon)), walkways.flatMap((w) => w.polygon));
    if (!strip.length) continue;
    walkways.push({ id: x.id, centreline: x.line, polygon: strip, reason: 'land-edge' });
    lotJobs = lotJobs.flatMap((j) => difference([j.polygon], strip).filter((p) => polygonArea(p) > 1e-6).map((polygon) => ({ ...j, polygon })));
    // It is joined to a street whose right-of-way its end stands at.
    const wide = Math.sqrt(2) * (totalArea(strip) / Math.max(1, lineLength(x.line)));
    const onto = (e: Pt) => pr.streets.flatMap((s) => { const c = s.points.slice(1).map((p, i) => closestOnSegment(e, s.points[i]!, p)).sort((m, n) => m.dist - n.dist)[0]; return c && c.dist <= (s.width ?? 0) / 2 + wide ? [{ at: c.pt, d: c.dist }] : []; }).sort((a, b) => a.d - b.d)[0]?.at;
    const a = onto(x.line[0]!), b = onto(x.line[x.line.length - 1]!);
    edgeLines.push({ id: x.id, points: [...(a ? [a] : []), ...x.line, ...(b ? [b] : [])], kind: 'walkway' });
    if (!a && !b) notes.push('A path beside kept land ends at no street. Extend it with a walkway, or choose a street for that edge.');
  }
  // The front of a placed block was cut to the streets before they were drawn exactly, so on a gentle bend it can stop a
  // hand short of the street line. That strip is the block's, not a tail on the lot beside it.
  const heldNow = new Map((pr?.reserved ?? []).flatMap((r) => (r.planned?.held ? [[r.planned.id, r.planned.held] as const] : []))), grows = (r: { planned?: string }) => !r.planned || (heldNow.get(r.planned) ?? 'place') === 'place';
  const placedNow = remnants.filter((r) => r.planned && grows(r));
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
  // Between the rounded corner of a block fixed in its shape and the street line is a point of land nothing can stand on.
  // On a lot it would be a tail, and the lot would be refused. It is set apart, undecided: landscape is offered, not assumed.
  const exact = remnants.filter((r) => r.planned && heldNow.get(r.planned) === 'shape');
  if (exact.length) lotJobs = lotJobs.flatMap((j) => {
    const core = offset(offset([j.polygon], -CUSP), CUSP);
    if (!core.length) return [j];
    const near = offset(exact.map((r) => r.polygon), RESERVED_HAIRLINE);
    const points = difference([j.polygon], core).filter((p) => polygonArea(p) > RESERVED_SPECK / 10 && polygonArea(p) < CUSP_MOST && totalArea(intersection([p], near)) > 0 && totalArea(intersection(offset([p], RESERVED_HAIRLINE), q.row)) > 0);
    for (const polygon of points) remnants.push({ polygon, could: 'landscape', reason: 'Point of land between a fixed block and the street line, too narrow to stand on.' });
    return points.length ? difference([j.polygon], points).map((polygon) => ({ ...j, polygon })) : [j];
  });
  // A mix held by one piece of land goes with it from here, through any lane or walkway that cuts it again.
  if (q.areaMixes?.length) lotJobs = lotJobs.map((j) => { const i = q.areaMixes!.findIndex((m) => (m.arrange ? totalArea(intersection([j.polygon], m.arrange.cells.map((c) => ({ outer: [...c], holes: [] })))) > polygonArea(j.polygon) / 2 : pointInPolygon(m.at, j.polygon))); return i < 0 ? j : { ...j, mix: q.areaMixes![i]!.mix, area: i + 1 }; });
  const arranged = (j: BlockJob) => (j.area ? q.areaMixes![j.area - 1]!.arrange : undefined);
  // Rear lanes (SPEC 7.5) are laid through whole blocks. Walkways then cross the blocks, and the lanes come out of both.
  if (pr?.lanes && lotJobs.length) {
    const set = (j: BlockJob) => (j.area ? q.areaMixes![j.area - 1]!.lanes : undefined), want = lotJobs.filter((j) => !arranged(j) && (pr.lanes!.blocks[j.id] ?? pr.lanes!.all) && set(j) !== 'none'), whole = want.flatMap((j, i) => (set(j) === 'whole' ? [i] : []));
    const r = once('lanes', { blocks: want.map((j) => j.polygon), ...(whole.length ? { whole } : {}), row: q.row, width: pr.lanes.width, fixed: { land: remnants.filter((x) => x.planned || x.use === 'park').map((x) => ({ polygon: x.polygon, park: x.use === 'park' })), streetDepth: STREET_LOT * designLotDepth(q.typologies, q.lotDepth, q.maxLotDepth) }, ...(pr.outside ? { outside: pr.outside } : {}), ...(pr.lanes.streetsOnly ? { streetsOnly: true } : {}), ...(q.reach ? { reach: true } : {}), ...(q.shapeFirst ? { shapeFirst: true } : {}), ...(q.exactDepth ? { deepest: q.maxLotDepth! } : {}) }, insertLanes);
    lanes = r.lanes.map((l) => ({ ...l, zone: want[l.block]!.id }));
    const why = new Map<string, number>();
    // Scraps of land beside a fixed block are not blocks a lane could serve.
    const none = r.none.filter((x) => polygonArea(want[x.block]!.polygon) >= LANE_BLOCK);
    for (const x of none) why.set(NO_LANE[x.reason], (why.get(NO_LANE[x.reason]) ?? 0) + 1);
    const able = want.filter((j) => polygonArea(j.polygon) >= LANE_BLOCK).length;
    if (none.length) notes.push(`${none.length} of ${able} block${able === 1 ? '' : 's'} took no rear lane: ${[...why].map(([k, n]) => (why.size > 1 ? `${k} (${n})` : k)).join('; ')}.`);
  }
  // Land with an arrangement of its own is known by the pieces it was given, so that a park or a parcel that changes beside it does not lose it. It takes the lanes it is given, line by line, each cut to the block and to the lanes before it.
  lotJobs.forEach((j, i) => { let had: Polygon[] = []; for (const l of arranged(j)?.lanes ?? []) {
    const band = bufferLine(l.line, l.width / 2), poly = difference(intersection([j.polygon], band), had).filter((p) => polygonArea(p) > HAIR); if (!poly.length) continue;
    had = [...had, ...poly]; lanes.push({ id: `LA${i + 1}-${lanes.length + 1}`, centreline: withinLand(l.line, j.polygon), polygon: poly, block: i, width: l.width, band, zone: j.id });
  } });
  // Walkways across the blocks (SPEC section 9), once the parks they may lead to are cut out.
  let walkLines: NetLine[] = [];
  // A site planned as a neighbourhood has paths through its parks, so they are a way through; a plan that is not keeps them plain.
  const paved = pr?.neighbourhood ? remnants.filter((r) => r.use === 'park' && polygonArea(r.polygon) >= pr.neighbourhood!.parkMin) : [];
  // A pond there has one trail round it, a path's width in from the edge of its block.
  const ponds = pr?.neighbourhood ? remnants.filter((r) => r.use === 'stormwater') : [];
  const pathsIn = (rs: FabricResult['remnants'], name: string, walkEnds: readonly Pt[], round?: number) => rs.map((r, i) => once('paths', { id: `${name}-path-${i + 1}`, park: r.polygon, streets: pr!.streets, walkEnds, width: pr!.neighbourhood!.path, crossing: PARK_CROSSING, ...(round ? { round } : {}) }, parkPaths));
  const throughParks = (walkEnds: readonly Pt[]) => pathsIn(paved, 'park', walkEnds), roundPonds = (walkEnds: readonly Pt[]) => pathsIn(ponds, 'pond', walkEnds, pr?.neighbourhood?.path);
  let inParks = throughParks([]), byPonds = roundPonds([]);
  if (pr?.midblock && lotJobs.length) {
    const from = lotJobs, m = pr.midblock;
    const r = once('walkways', {
      blocks: from.map((j) => j.polygon), maxBlockLength: m.maxBlockLength, walkwayWidth: m.walkwayWidth,
      ...(pr.neighbourhood ? { maxRun: pr.neighbourhood.walkway } : {}), context: { row: q.row, parks: [...ponds.map((x) => x.polygon), ...remnants.filter((x) => x.use === 'park').map((x) => x.polygon), ...q.blocks.filter((b) => b.program === 'open_space').map((b) => b.polygon)], streets: [...pr.streets, ...[...inParks, ...byPonds].flatMap((x) => x.lines)], courtEnds: pr.courtEnds, places: pr.neighbourhood ? [...centrePlaces(remnants, pr.neighbourhood.parkMin).filter((c) => c.kind !== 'park').map((c) => [c.at]), ...(inParks.some((x) => x.entrances.length) ? [inParks.flatMap((x) => x.entrances)] : [])] : [], entries: (q.access ?? []).filter((x) => x.movement === 'pedestrian').map((x) => x.at) },
    }, insertMidblockConnections);
    walkways.push(...r.walkways);
    walkLines = r.lines;
    const ends = r.walkways.flatMap((w) => [w.centreline[0]!, w.centreline[w.centreline.length - 1]!]);
    inParks = throughParks(ends); byPonds = roundPonds(ends);
    lotJobs = r.blocks.map((poly, i) => ({ ...from[r.from[i]!]!, polygon: poly }));
    if (r.unsplit) notes.push(`${r.unsplit} street face${r.unsplit === 1 ? ' is' : 's are'} longer than the ${m.maxBlockLength} m maximum: a walkway there would be too long or lead nowhere.`);
    if (r.unjoined.length) notes.push(`${r.unjoined.length} pedestrian access point${r.unjoined.length === 1 ? ' has' : 's have'} no walkway: no street or park can be reached in a straight line.`);
  }
  // The part of the roads outside that homes may face, and the streets of the site without it.
  let outsideRow: Polygon[] = []; const streetRow = q.row;
  /** Whether a front line is on a road outside and not on a street of the site. */
  const facesOut = (x: { a: Pt; b: Pt; role: string }): boolean => { if (x.role !== 'front' || !outsideRow.length) return false; const m = { x: (x.a.x + x.b.x) / 2, y: (x.a.y + x.b.y) / 2 }; return distToRow(m, outsideRow) < distToRow(m, streetRow); };
  /** Whether a lot fronts a road outside with no lane behind it to take its cars: the plan's own rule forbids it. */
  const stranded = (l: Pick<Lot, 'lines'>): boolean => !l.lines.some((x) => x.lane) && l.lines.some(facesOut);
  /** The streets, with the road outside closed along the fronts of some lots and nowhere else. */
  const closedTo = (ls: readonly Pick<Lot, 'lines'>[]) => [...streetRow, ...difference(outsideRow, ls.flatMap((l) => l.lines.filter(facesOut).flatMap((x) => bufferLine([x.a, x.b], 2 * EDGE.outside))))];
  const NO_CAR = 'Fronts only the road outside, with no rear lane behind it for a car.';
  /**
   * The first cut, without lots that front a road outside and have no lane. Each block with one is settled by itself: those lots are given
   * back as undecided land, or the block is taken from a cut with the road closed to them, whichever leaves less undecided. No other block changes.
   */
  const laneOnly = (blocks: readonly Polygon[], first: LotResult, closed: LotResult, from: number): LotResult => {
    const part = (r: LotResult, i: number) => { const own = r.lots.filter((l) => l.block === i + 1), out = own.filter(stranded); return { lots: own.filter((l) => !out.includes(l)), remnants: [...r.remnants.filter((x) => pointInPolygon(labelPoint(x.polygon), blocks[i]!)), ...out.map((l) => ({ polygon: l.polygon, kind: 'remnant' as const, reason: NO_CAR }))], out: out.length }; };
    const open = (x: ReturnType<typeof part>) => x.remnants.reduce((n, r) => n + ('use' in r && r.use ? 0 : polygonArea(r.polygon)), 0);
    const parts = blocks.map((_, i) => { const a = part(first, i); if (!a.out) return a; const b = part(closed, i); return open(b) < open(a) - 1 ? b : a; });
    const placed = new Set(blocks.flatMap((_, i) => part(first, i).remnants)), loose = first.remnants.filter((r) => !placed.has(r));
    const kept = parts.flatMap((x) => x.lots).map((l, i) => ({ ...l, number: from + i, id: `L${from + i}`, violations: l.violations.map((v) => ({ ...v, geometryRef: `L${from + i}` })) }));
    return { ...first, lots: kept, remnants: [...loose, ...parts.flatMap((x) => x.remnants)], violations: kept.flatMap((l) => l.violations) };
  };
  if (lanes.length) {
    const strips = laneCuts(lanes);
    lotJobs = lotJobs.flatMap((j) => difference([j.polygon], strips).filter((p) => polygonArea(p) > 1e-6).map((polygon) => ({ ...j, polygon })));
    const rows = pr?.lanes?.rows;
    if (rows) {
      const by = offset(strips, 1);
      lotJobs = lotJobs.map((j) => ((rows.blocks[j.id] ?? true) && takesRows(j.polygon, rows.streets) && totalArea(intersection([j.polygon], by)) > 0 ? { ...j, rows: true } : j));
    }
    // A lot may face a road outside where a lane runs behind it, and nowhere else: no driveway opens onto that road.
    if (pr?.outside) { outsideRow = intersection(pr.outside, lanes.flatMap((l) => bufferLine(runPast(l.centreline, NET.short + 1), l.width / 2 + laneLimit('lotDepth.max') + EDGE.outside))); q = { ...q, row: [...q.row, ...outsideRow] }; }
    // Where a walkway crosses a lane, the crossing is lane.
    for (const w of walkways) w.polygon = difference(w.polygon, strips);
  }
  // Where a depth is held for the rows of a block, the rear line is set first and the land behind it left undecided (SPEC 26.5): asked to
  // divide all of a long block at once, the lots would take none of it. Narrow or small land behind stays with the row.
  if (q.areaMixes?.some((m) => m.rows)) lotJobs = lotJobs.flatMap((j) => {
    const deep = j.area ? q.areaMixes![j.area - 1]!.rows : undefined; if (!deep) return [j];
    const near = offset(intersection(q.row, offset([j.polygon], 1)), deep), behind = difference([j.polygon], near).filter((p) => polygonArea(p) >= BEHIND.least && offset([p], -BEHIND.half).length);
    if (!behind.length) return [j];
    for (const polygon of behind) remnants.push({ polygon, kind: 'remnant', reason: 'Land behind the rows of lots, too far from a street for one of them.' });
    return difference([j.polygon], behind).map((polygon) => ({ ...j, polygon }));
  });
  // Then its lots are cut in the pieces it is given, and land in none of them is undecided.
  lotJobs = lotJobs.flatMap((j) => {
    const own = arranged(j); if (!own) return [j];
    let rest: Polygon[] = [j.polygon]; const made: Polygon[] = [];
    for (const c of own.cells) { const cell = [{ outer: [...c], holes: [] }], got = intersection(rest, cell).filter((p) => polygonArea(p) > RESERVED_SPECK); if (got.length) { made.push(...got); rest = difference(rest, got); } }
    for (const polygon of rest.filter((p) => polygonArea(p) > HAIR)) remnants.push({ polygon, kind: 'remnant', reason: 'Land the arrangement gives to no row.' });
    return made.map((polygon) => ({ ...j, polygon }));
  });
  let openSpace: Polygon[] = [];
  if (pr?.cluster && lotJobs.length && pr.cluster.share * pr.siteArea > reservedArea) {
    const c = clusterOpenSpace({ blocks: lotJobs.map((j) => j.polygon), siteArea: pr.siteArea, targetShare: pr.cluster.share - reservedArea / pr.siteArea });
    openSpace = c.openSpace;
    const from = lotJobs;
    lotJobs = c.blocks.map((poly) => ({ ...parentOf(poly, from), polygon: poly }));
  }

  /** What the lot generator needs for blocks that share a binding. */
  const lotInput = (jobs: readonly BlockJob[], own?: { typologies: Typology[]; mixBasis: MixBasis } | null) => {
    const b = jobs[0]!.binding, rules = loadCombined(b.presetIds);
    return {
      blocks: jobs.map((j) => j.polygon), row: q.row, typologies: inZones(rules, jobs[0]!.rows ? [mainRowType(q.typologies)] : own?.typologies ?? q.typologies), mixBasis: own?.mixBasis ?? q.mixBasis, rules, mode: b.mode,
      resolveOptions: { settings: b.settings, overrides: b.overrides }, maxLotDepth: q.maxLotDepth, ...(q.exactDepth ? { exactDepth: true } : {}), ...(q.reach ? { reach: true } : {}), ...(q.shapeFirst ? { shapeFirst: true } : {}), lotDepth: q.lotDepth, maxDepthRatio: q.maxDepthRatio, ...(q.regular ? { regular: true } : {}), ...(q.shares ? { steady: true } : {}),
      exclusions: q.exclusions, buildingKeepClear: q.buildingKeepClear, ...(lanes.length ? { lanes } : {}), ...(walkways.length ? { walkways } : {}), lotLineOverrides: q.lotLineOverrides, cache,
      openNeighbours: remnants.filter((r) => r.kind === 'block' && r.use && OPEN_LAND.includes(r.use)).map((r) => r.polygon),
      ...(held.length ? { pinned: held } : {}),
    };
  };
  let held: Polygon[] = [];
  const blockAt = (p: Pt) => { const i = lotJobs.findIndex((j) => pointInPolygon(p, j.polygon)); return i < 0 ? null : { index: i + 1, id: lotJobs[i]!.id }; };
  /** Lots drawn by hand, measured under the by-law and mix of the block each is in. */
  const measured = (shapes: readonly LotShape[]) => {
    const out: (Lot | null)[] = shapes.map(() => null), by = new Map<number, number[]>();
    shapes.forEach((sh, k) => { const i = blockAt(labelPoint(sh.polygon))?.index; if (i) by.set(i, [...(by.get(i) ?? []), k]); });
    for (const [i, ks] of by) measureLots(lotInput([lotJobs[i - 1]!]), ks.map((k) => shapes[k]!)).forEach((l, n) => { out[ks[n]!] = l; });
    return out;
  };
  let handCells = q.hand?.cells ?? [], handLost: Cell[] = [];
  if (q.hand?.base.length) {
    const { fit, lost } = stillFit(q.hand.base, q.exclusions?.length ? lotJobs.flatMap((j) => difference([j.polygon], q.exclusions!)) : lotJobs.map((j) => j.polygon));
    if (!refit && lost.length) return null;
    if (refit) {
      const onStreet = measured(fit.map((c) => ({ polygon: cellPolygon(c), typology: c.typology!, block: 1 })));
      handCells = fit.filter((_, i) => onStreet[i]); handLost = q.hand.cells.filter((c) => c.typology && !handCells.includes(c));
    }
    held = (refit ? handCells : fit).map(cellPolygon);
  }
  // Land beside a block placed for the brief joins the block while the block stays one plain shape, up to `most` times
  // its first size. True where it did.
  const asked = new Map(remnants.filter((r) => r.planned && grows(r)).map((r) => [r, polygonArea(r.polygon)]));
  // The person's own limit comes before how much Plot would let a block grow.
  const limits = new Map((q.principles?.reserved ?? []).flatMap((r) => (r.planned?.most ? [[r.planned.id, r.planned.most] as const] : []))), limit = (x: (typeof remnants)[number], most: number) => { const own = asked.get(x)!, share = heldNow.get(x.planned!) === 'place' ? 1 + BLOCK_SEARCH.area : most; return Math.min(own * share, Math.max(own, limits.get(x.planned!) ?? Infinity)); };
  /** How much a block may grow here. */
  const upTo = (usual: number): number => (q.oneTolerance ? GROWTH : usual);
  /**
   * Whether a park may take a piece: only while the plan's parkland, with it, is within the tolerance of what it has to have (SPEC 27.B1).
   * The homes read are those laid out so far, so the need is never read too high. Rounding is not land taken.
   */
  const parkMay = (x: (typeof remnants)[number], land: Polygon): boolean => {
    const k = q.oneTolerance ? q.principles?.parkland : undefined; if (x.use !== 'park' || !k || polygonArea(land) <= BLOCK_SEARCH.area * (asked.get(x) ?? polygonArea(x.polygon))) return true;
    const need = k.asked || computeParkland({ ...parklandFor({ parkland: k.rule }, totalArea(q.row)), siteAreaM2: q.principles!.siteArea, residentialUnits: lots.reduce((n, l) => n + l.units, 0), residentialGfaM2: 1 }).landM2;
    return !need || totalArea(remnants.filter((r) => r.use === 'park').map((r) => r.polygon)) + polygonArea(land) <= (1 + GROWTH) * need;
  };
  const fullness = (p: Polygon) => polygonArea(p) / polygonArea({ outer: convexHull(p.outer), holes: [] });
  const beside = (land: Polygon) => {
    const grown = offset([land], RESERVED_HAIRLINE);
    return [...asked.keys()].map((x) => ({ x, touch: totalArea(intersection(grown, [x.polygon])) / RESERVED_HAIRLINE })).filter((h) => h.touch >= DEFAULT_VALIDITY_PARAMS.minEdge).sort((a, b) => b.touch - a.touch).map((h) => h.x);
  };
  /** Everything on the plan but these two pieces. */
  const othersOf = (a: Polygon, b: Polygon) => [...q.row, ...lots.map((l) => l.polygon), ...walkways.flatMap((w) => w.polygon), ...remnants.map((r) => r.polygon).filter((p) => p !== a && p !== b)];
  const usable = (p: Polygon, land: Polygon) => { const core = offset([p], -OPEN_NECK); return core.length === 1 && totalArea(intersection(offset(core, OPEN_NECK * 1.05), [land])) >= polygonArea(land) * (1 - OPEN_THIN); };
  const joinBlock = (land: Polygon, most: number, less = BLOCK_SQUARE, whenUsable = false): boolean => beside(land).some((x) => {
    const u = bridged(x.polygon, land, othersOf(x.polygon, land)), whole = u[0];
    if (!whole || totalArea(u.slice(1)) > RESERVED_LOSS || whole.holes.length > x.polygon.holes.length) return false;
    if (!parkMay(x, land)) return false;
    if (x.use && OPEN_BLOCKS.includes(x.use)) { if (polygonArea(whole) > limit(x, q.oneTolerance ? most : Math.max(most, 1 + OPEN_TAKES)) || !usable(whole, land)) return false; }
    else if (polygonArea(whole) > limit(x, most) || fullness(whole) < fullness(x.polygon) - less) return false;
    if (whenUsable && !usable(whole, land)) return false;
    x.polygon = whole;
    return true;
  });
  // The end of a street block left beside a placed block, too small or thin for proper lots, goes to the placed block
  // before the lots are cut: a few lots tried on it say which it is.
  if (asked.size && q.typologies.length && !q.as) for (const j of [...lotJobs].sort((a, b) => polygonArea(a.polygon) - polygonArea(b.polygon))) {
    if (!beside(j.polygon).some((x) => polygonArea(j.polygon) <= asked.get(x)! * upTo(BLOCK_SEARCH.over))) continue;
    const t: LotResult = yield* lotStepsIn({ ...lotInput([j]), startNumber: 1 }, q.frame);
    const poor = t.remnants.some((r) => (!r.use && !r.could) || r.reason === OPEN_SPACE_CANDIDATE) || t.lots.some((l) => l.status === 'action' || tookLand(l));
    if ((!t.lots.length || (poor && t.lots.length < FEW_LOTS)) && joinBlock(j.polygon, 1 + upTo(BLOCK_SEARCH.over), BLOCK_WHOLE)) lotJobs = lotJobs.filter((x) => x !== j);
  }

  const trails = [...inParks, ...byPonds], parkPaving = trails.flatMap((x) => x.paving), network: NetLine[] = pr ? [...linesFor(pr.streets, 'walk').map(({ closures: _, ...l }) => l), ...edgeLines, ...walkLines, ...trails.flatMap((x) => x.lines)] : [];
  const todOn = !!(pr?.tod && pr.station);
  if (pr?.tod && !pr.station) notes.push('Transit-oriented development is on, but no station is placed yet: every block takes the base mix.');

  // Lot blocks that share a binding are solved together, so the mix balances across them.
  // A block with a mix of its own is solved alone, and reads no other block.
  const typeIds = q.typologies.map((t) => t.id), main = [...q.typologies].sort((a, b) => b.share - a.share)[0]?.id ?? '';
  const ownMix = (b: BlockJob): BlockMix | null => (b.mix && !b.rows && typeIds.some((t) => b.mix!.parts[t]) ? b.mix : null);
  /** The site's kinds with a block's own shares. A number of homes becomes a share of the homes the block holds; the rest is the site's main kind. */
  const sharesOf = (m: BlockMix, holds: number) => {
    const ask = askedOf(m, main, typeIds), named = [...ask.values()].reduce<number>((s, v) => s + (v ?? 0), 0);
    return { typologies: q.typologies.map((t) => { const v = ask.get(t.id); return { ...t, share: v === undefined ? 0 : v === null ? Math.max(0, holds - named) : v }; }), mixBasis: (m.basis === 'frontage' ? 'frontage' : 'units') as MixBasis };
  };
  const allocated = new Map<string, BlockAsk>(), alone = (b: BlockJob) => q.ownMix || !!ownMix(b);
  // Around a centre the mix steps down with the walk to it. The bands keep the shares of the whole site between them.
  // Land beside existing houses is a band of its own, the last, and takes the largest lots. A row is read at its street front, a lot's depth in.
  const nb = !todOn && pr?.neighbourhood ? pr.neighbourhood : null, byHouses = !todOn && pr?.houses?.lines.length ? pr.houses : null, stepped = nb || byHouses ? lotJobs.filter((j) => !j.rows && !ownMix(j) && !q.ownMix) : [];
  const middles = nb && stepped.length ? centrePlaces(remnants, nb.parkMin).map((c) => c.at) : [];
  // Each square of land is in the band of the walk from its middle.
  const cellOf = (p: Pt) => ({ i: Math.round(p.x / BAND_CELL), j: Math.round(p.y / BAND_CELL) }), cells = new Map<string, number>();
  const walkFrom = middles.length ? walkField(buildGraph(network), middles) : null;
  const bandAt = (p: Pt): number => bandOf(cellOf(framed ? framed.into(p) : p));
  const bandOf = ({ i, j }: { i: number; j: number }): number => {
    const k = `${i},${j}`, had = cells.get(k);
    if (had !== undefined) return had;
    const cell = { x: i * BAND_CELL, y: j * BAND_CELL }, at = framed ? framed.ground(cell) : cell, d = walkFrom ? walkFrom(at) : Infinity;
    const band = byHouses?.lines.some((l) => distToLine(at, l) <= byHouses.depth + BAND_CELL / 2) ? 3 : !nb || !walkFrom ? 0 : d <= nb.walk / 2 ? 0 : d <= nb.walk ? 1 : 2;
    cells.set(k, band);
    return band;
  };
  const bandsFor = (jobs: readonly BlockJob[], rules: LoadedRuleset): Partial<Pick<LotInput, 'bands'>> => {
    if ((!walkFrom && !byHouses) || !jobs.every((j) => stepped.includes(j)) || jobs.some((j) => allocated.has(j.id))) return {};
    const types = inZones(rules, q.typologies).filter((t) => t.share > 0), fronts = types.map((t) => t.targetFrontage ?? resolveIfApplicable(rules, 'lot.frontage.min', lotInputs(t))?.value ?? 0);
    if (types.length < 2 || fronts.some((f) => !(f > 0))) return {};
    const areas = byHouses ? [0, 0, 0, 0] : [0, 0, 0];
    for (const j of jobs) { const own = framed ? framed.into(j.polygon) : j.polygon, b = bounds(own.outer), lo = cellOf(pt(b.minX, b.minY)), hi = cellOf(pt(b.maxX, b.maxY)); for (let x = lo.i; x <= hi.i; x++) for (let y = lo.j; y <= hi.j; y++) { const p = pt(x * BAND_CELL, y * BAND_CELL); if (pointInPolygon(p, own)) areas[bandOf({ i: x, j: y })]!++; } }
    // The step works in homes: a mix by street front is turned into homes and back. Whole percents, so a street moved a little cuts only the blocks it touches again.
    const byFront = q.mixBasis === 'frontage', homes = types.map((t, k) => ({ id: t.id, share: byFront ? t.share / fronts[k]! : t.share, front: fronts[k]! })), step = nb?.step ?? 0;
    const steps = byHouses ? stepMixBeside(homes, areas.slice(0, 3), areas[3]!, step) : stepMix(homes, areas, step);
    const mixes = steps.map((m) => { const v = types.map((t, k) => m[t.id]! * (byFront ? fronts[k]! : 1)), all = v.reduce((a, b) => a + b, 0); return Object.fromEntries(types.map((t, k) => [t.id, Math.round((100 * v[k]!) / all) / 100])); });
    return { bands: { of: bandAt, mixes } };
  };
    if (q.shares && !todOn && !q.as) {
    const open = lotJobs.filter((j) => !j.rows && !ownMix(j)), byBinding = new Map<string, BlockJob[]>();
    for (const j of open) byBinding.set(bindingKey(j.binding), [...(byBinding.get(bindingKey(j.binding)) ?? []), j]);
    for (const pieces of byBinding.values()) {
      // A block a park or a path divides is several pieces with one id, and one share.
      const jobs = [...new Set(pieces.map((j) => j.id))].map((id) => ({ id, of: pieces.filter((j) => j.id === id) }));
      const rules = loadCombined(pieces[0]!.binding.presetIds), kinds = inZones(rules, q.typologies).filter((t) => t.share > 0).map((t): MixKind => ({ id: t.id, share: t.share, front: t.targetFrontage ?? resolveIfApplicable(rules, 'lot.frontage.min', lotInputs(t))?.value ?? 0, ...(t.kind === 'townhouse' ? { row: t.unitsPerRow?.min ?? 3 } : {}) }));
      if (!kinds.length || kinds.some((k) => !(k.front > 0))) continue;
      const near = q.row.map((p) => offset([p], 0.2)).flat(), places = jobs.map((j): MixBlock => {
        const sides = j.of.flatMap((x) => blockFaces(x.polygon)).flatMap((f) => f.slice(1).map((b, i) => [f[i]!, b] as const)).filter(([a, b]) => near.some((p) => pointInPolygon(pt((a.x + b.x) / 2, (a.y + b.y) / 2), p)));
        const long = sides.map(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y)), most = j.of.reduce((a, b) => (polygonArea(b.polygon) > polygonArea(a.polygon) ? b : a)), at = centroid(most.polygon.outer), band = walkFrom || byHouses ? bandAt(at) : -1;
        const given = shareIn(q.shares!.given, j.of.map((o) => o.polygon));
        return { id: j.id, front: long.reduce((a, b) => a + b, 0), straight: Math.max(0, ...long), ...(band >= 0 ? { centre: [1, 0.5, 0.2, 0][band]! } : {}), ...(given ? { given } : {}) };
      });
      for (const [id, parts] of mixShares(places, kinds, q.mixBasis === 'frontage')) { const at = places.find((p) => p.id === id)!; allocated.set(id, { id, parts, ...(at.given ? { given: true as const } : {}), takes: kinds.filter((k) => !k.row || at.straight >= k.row * k.front).map((k) => k.id) }); }
    }
  }
  const groups = new Map<string, BlockJob[]>();
  const groupKey = (b: BlockJob) => `${b.rows ? 'rows|' : ''}${alone(b) ? `${b.id}|${b.area ? `${b.area}|` : ''}` : ''}${bindingKey(b.binding)}`;
  for (const b of lotJobs) groups.set(groupKey(b), [...(groups.get(groupKey(b)) ?? []), b]);
  if (groups.size && q.typologies.length === 0) notes.push('Add at least one typology to the mix to generate lots.');
  for (const jobs of q.typologies.length && !q.as ? groups.values() : []) {
    const b0 = jobs[0]!, b = b0.binding;
    const rules = loadCombined(b.presetIds);
    const resolveOptions = { settings: b.settings, overrides: b.overrides };
    const own = ownMix(b0);
    if (!todOn || b0.rows || own) {
      const cut = (holds: number, row = q.row) => lotStepsIn({ ...lotInput(jobs, own && sharesOf(own, holds)), row, ...(jobs.every((j) => allocated.has(j.id)) ? { programme: jobs.map((j) => allocated.get(j.id)!) } : {}), ...bandsFor(jobs, rules), startNumber: lots.length + 1, leftovers: q.leftovers, sideBySide: finishedSideBySide(q), ...(q.share ? { share: q.share } : {}) }, q.frame);
      // The homes a block holds are known once it is cut, so a number of homes is cut again with what the first try held.
      const guess = own?.basis === 'count' ? jobs.reduce((s, j) => s + polygonArea(j.polygon), 0) / (q.lotDepth ?? q.maxLotDepth ?? DEFAULTS.lotDepth) / (q.typologies.reduce((s, t) => s + (t.targetFrontage ?? 0), 0) / q.typologies.length || DEFAULTS.lotDepth) : 1;
      let res: LotResult = yield* cut(guess);
      if (own?.basis === 'count') {
        const drawn = (r: LotResult) => r.lots.reduce((s, l) => s + l.units, 0), miss = (r: LotResult) => typeIds.reduce((s, t) => s + (t !== main && own.parts[t] ? Math.abs(r.lots.reduce((n, l) => n + (l.typology === t ? l.units : 0), 0) - own.parts[t]!) : 0), 0);
        for (let k = 0, last = res; k < COUNT_TRIES && miss(res) > 0; k++) { last = yield* cut(drawn(last)); if (miss(last) < miss(res)) res = last; }
      }
      if (res.lots.some(stranded)) res = laneOnly(jobs.map((j) => j.polygon), res, yield* cut(guess, closedTo(res.lots.filter(stranded))), lots.length + 1);
      for (const [id, parts] of Object.entries(res.programme ?? {})) allocated.set(id, { ...allocated.get(id)!, parts });
      for (const l of res.lots) lots.push({ ...l, blockId: jobs[l.block - 1]!.id });
      remnants.push(...res.remnants);
      violations.push(...res.violations.filter((v) => !v.unconfirmed));
      for (const n of res.notes) if (!notes.includes(n)) notes.push(n);
      continue;
    }
    // Transit-oriented: each block takes its own mix; core blocks take apartment massing.
    const t = pr!.tod!;
    const layout = patternLayout({
      blocks: jobs.map((j) => j.polygon), row: q.row, typologies: inZones(rules, q.typologies), mixBasis: q.mixBasis, rules, mode: b.mode,
      resolveOptions, maxLotDepth: q.maxLotDepth, ...(q.exactDepth ? { exactDepth: true } : {}), ...(q.reach ? { reach: true } : {}), ...(q.shapeFirst ? { shapeFirst: true } : {}), lotDepth: q.lotDepth, maxDepthRatio: q.maxDepthRatio, network,
      exclusions: q.exclusions, buildingKeepClear: q.buildingKeepClear, ...(lanes.length ? { lanes } : {}), ...(walkways.length ? { walkways } : {}), lotLineOverrides: q.lotLineOverrides,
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
    violations.push(...layout.violations.filter((v) => !v.unconfirmed).map(fix));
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
    // A park, and land a person or a hazard keeps open, takes a strip behind the lots, so their rear lines stay straight
    // along its edge, and no more: land deep enough for lots of its own is developable land without a street, and is
    // shown as that. The cluster style's own open space is meant to take in what lies behind its homes.
    const strip = !offset([r.polygon], -(q.lotDepth ?? 0) / 2).length;
    const home = remnants.map((o) => ({ o, touch: o !== r && grows(o) && (strip || (o.use === 'conservation' && !o.kept)) && o.kind === 'block' && o.use && OPEN_LAND.includes(o.use) ? totalArea(intersection(grown, [o.polygon])) : 0 }))
      .filter((x) => x.touch > 0).sort((a, b) => b.touch - a.touch)
      .find(({ o }) => { const u = bridged(o.polygon, r.polygon, othersOf(o.polygon, r.polygon)); if (!u.length || totalArea(u.slice(1)) > RESERVED_LOSS) return false; if (q.oneTolerance && o.use !== 'conservation' && (!parkMay(o, r.polygon) || polygonArea(u[0]!) > (1 + GROWTH) * (asked.get(o) ?? polygonArea(o.polygon)))) return false; o.polygon = u[0]!; return true; });
    if (home) remnants.splice(i, 1);
    else remnants[i] = { ...r, kind: 'remnant', reason: strip ? 'Land behind the lots with no open space block beside it to join: give it to a lot or a block by hand.' : UNREACHED_LAND };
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
    if (r.use || r.could || r.reason === FUTURE_BLOCK) continue;
    if (polygonArea(r.polygon) >= RESERVED_SPECK && offset([r.polygon], -RESERVED_HAIRLINE).length) continue;
    const grown = offset([r.polygon], RESERVED_HAIRLINE);
    const homes: { poly: Polygon; lot?: (typeof lots)[number]; set: (p: Polygon) => void; touch: number }[] = [
      ...remnants.filter((x) => x !== r && grows(x) && x.use && x.kind === 'block').map((x) => ({ poly: x.polygon, set: (p: Polygon) => { x.polygon = p; } })),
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
      if (home.lot && (lotFailsGate({ ...home.lot, polygon: u[0]! }, q.row, q.shapeFirst ? { labelRounding: LABEL_ROUNDING } : {}) || polygonArea(u[0]!) > home.lot.area * (1 + (DEFAULT_VALIDITY_PARAMS.neighbourArea - 1) / 2))) continue;
      home.set(u[0]!);
      remnants.splice(remnants.indexOf(r), 1);
      break;
    }
  }

  /** A lot that takes in the hairline between it and a rear lane backs onto the lane. */
  const reachLane = (l: (typeof lots)[number]) => {
    if (l.lane) return;
    const at = lanes.find((s) => totalArea(intersection(offset([l.polygon], RESERVED_HAIRLINE), s.polygon)) > RESERVED_HAIRLINE);
    if (!at) return;
    const near = (p: Pt) => Math.min(...at.polygon.flatMap((g) => g.outer.map((a, i) => closestOnSegment(p, a, g.outer[(i + 1) % g.outer.length]!).dist))) <= LANE_GAP;
    const lines = l.lines.map((x) => (x.role !== 'front' && near(x.a) && near(x.b) ? { ...x, lane: at.id } : x));
    if (lines.some((x) => x.lane)) { l.lines = lines; l.lane = at.id; }
  };
  if (lanes.length) lots.forEach(reachLane);
  // Joining small pieces can take a lot off its lane, so the rule is held once more. A lot the person shaped or chose is theirs.
  if (outsideRow.length && !q.as) for (const l of lots.filter((x) => !x.hand && stranded(x))) { lots.splice(lots.indexOf(l), 1); remnants.push({ polygon: l.polygon, kind: 'remnant', reason: NO_CAR }); }

  // Leftover land beside a conservation block (the cluster style's open space) joins it: no block is held out of the
  // lots without a public use (SPEC 7.3 item 5), and next to conservation land the piece is more of it.
  for (const r of [...remnants]) {
    if (r.use || r.could || r.kind !== 'block') continue;
    const grown = offset([r.polygon], RESERVED_HAIRLINE);
    // Not land a person keeps open: its outline is theirs, and developable land left without lots beside it is still
    // developable land left without lots, not more land kept open.
    const home = remnants.filter((x) => x.use === 'conservation' && !x.kept).map((x) => ({ x, touch: totalArea(intersection(grown, [x.polygon])) })).filter((h) => h.touch > 0).sort((a, b) => b.touch - a.touch)[0];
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
  for (const r of [...remnants].filter((x) => !x.planned && ((!x.use && !x.could) || x.reason === OPEN_SPACE_CANDIDATE)).sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))) {
    if (joinBlock(r.polygon, 1 + upTo(BLOCK_TAKES)) || joinBlock(r.polygon, 1 + upTo(BLOCK_ODD), BLOCK_LEG, true)) remnants.splice(remnants.indexOf(r), 1);
  }
  /** Where the public walkways across the blocks end at a placed block. */
  const walkEnds = (block: Polygon) => walkways.flatMap((w) => intersection(offset(w.polygon, 0.2), [block]).filter((c) => polygonArea(c) > 0.05).map((c) => centroid(c.outer)));
  const services = serviceRules(loadTown(pr?.planting, 'services'), pr?.services);
  /** Lanes as wide as the collector's guide asks, where that is wider. */
  const laneFor = (w: WasteRules | null) => { const p = townhouseParams(); return w ? { ...p, 'width.lane': Math.max(p['width.lane'], w.value['route.width'], services.value['fire.width']) } : p; };
  type HomeCount = { kind: HomeKind; homes: number };
  type AmenityOf = (parts: HomeCount[], elsewhere?: HomeCount[]) => AmenityNeed;
  const countHomes = (t: readonly ReturnType<typeof rowTally>[]): HomeCount[] => MIX_USES.flatMap((kind) => { const homes = t.reduce((s, m) => s + (m.get(kind)?.homes ?? 0), 0); return homes ? [{ kind, homes }] : []; });
  /** A block with a building mix: each part laid out and planted by its own generator, then put back together as one block. Null where nothing fits. */
  const mixedBlock = (block: Polygon, use: MixUse, mix: BlockMix, homes: number | undefined, streets: BesideStreet[], book: ReturnType<typeof loadTown>, waste: WasteRules | null, flatsOn: (piece: Polygon, homes?: number, elsewhere?: HomeCount[]) => Parameters<typeof apartmentBlock>[0], planting: PlantingRules, spare: AmenityOf, underground = false, garage: GarageParams | null = null, wings = false) => {
    const p = laneFor(waste), rulesOf = (u: MixUse) => (book ? townRules(book, u === 'apartment' ? 'apartment' : 'townhouse') : {}), flatRules = { ...planting, town: rulesOf('apartment') }, townPlants = { ...planting, town: rulesOf('condo_townhouse') };
    // A block laid out as wings has parts of one kind, each on its own street (SPEC 26.7).
    const own = wings && use !== 'apartment' ? blockWings({ block, form: townhouseForm(use)!, streets, params: p, underground, garage, ...(waste ? { waste, corner: fireCorner(services, p['width.lane']) } : {}) }) : null;
    const split = wings ? own && { front: own.wings[0]!.front, parts: own.wings.map((w): BlockPart => ({ use, polygon: w.polygon, front: w.front, wing: true })) } : blockParts({ block, use, mix, ...(homes ? { homes } : {}), streets, entries: (q.access ?? []).map((a) => a.at), params: p, underground, ...(waste ? { waste, corner: fireCorner(services, p['width.lane']) } : {}), flats: (piece, n) => { const one = { ...flatsOn(piece, n), room: plantingRoom(flatRules.params, flatRules.town, { every: 0 }) }; return apartmentBlock({ ...one, below: garage && parkingLevel(one, garage).below })?.homes ?? null; } });
    if (!split) return null;
    const drawn = new Map<string, { homes: number; long: number }>(), add = (u: string, v: { homes: number; long: number }) => { const at = drawn.get(u); drawn.set(u, { homes: v.homes + (at?.homes ?? 0), long: v.long + (at?.long ?? 0) }); };
    const towns: TownhousePlan[] = [], lands: { land: BlockLandscape; area: number }[] = [], faults: { land: BlockLandscape; rules: typeof planting.town }[] = [], bare: Polygon[] = [...(own?.bare ?? [])];
    let flats: ApartmentPlan | null = null, cost: PlantingCost | null = null, wasteCost: PlantingCost | null = null;
    const front = (piece: BlockPart) => { const at = (piece.front ?? split.front).points; return frontOf(piece.polygon, at, at[0]!).length; };
    // One transformer for the block: a part after the one that has it keeps no place.
    const onePlace = (r: PlantingRules): PlantingRules => { const { utility, ...rest } = r; return utility && !lands.some((l) => l.land.transformer) ? r : rest; };
    // Every home on the block counts toward its amenity space, so the rows are laid out before the apartments beside them.
    const rowsIn = split.parts.map((part) => (part.use === 'apartment' ? null : layPart(part, split.front, streets, p, waste, fireCorner(services, p['width.lane']), underground, garage))), rowHomes = countHomes(rowsIn.flatMap((t) => (t ? [rowTally(t, p)] : []))), flatHomes: HomeCount[] = split.parts.flatMap((x) => (x.use === 'apartment' ? [{ kind: 'apartment' as const, homes: x.homes ?? blockHomes('apartment', polygonArea(x.polygon)) }] : []));
    const largest = [...split.parts.keys()].filter((i) => rowsIn[i]).sort((a, b) => polygonArea(split.parts[b]!.polygon) - polygonArea(split.parts[a]!.polygon))[0], hall = { area: spare(rowHomes, flatHomes).aim.indoor, walk: shopsParams()['width.walk'] };
    for (const [i, part] of split.parts.entries()) {
      if (part.use === 'apartment') {
        const r = plantedFlats(flatsOn(part.polygon, part.homes, rowHomes), onePlace(flatRules), garage);
        if (!r) { bare.push(part.polygon); continue; }
        flats = r.plan; cost = r.cost; wasteCost = r.wasteCost; lands.push({ land: r.land, area: polygonArea(part.polygon) }); faults.push({ land: r.land, rules: flatRules.town });
        add('apartment', { homes: r.plan.homes, long: front(part) });
        continue;
      }
      const own = rowsIn[i];
      if (!own) { bare.push(part.polygon); continue; }
      const r = plantedTown({ block: part.polygon, streets }, onePlace(townPlants), own, i === largest ? hall : undefined), tally = rowTally(own, p), all = [...tally.values()].reduce((s, v) => s + v.long, 0) || 1;
      const without = waste && layPart(part, split.front, streets, p, null, 0, underground);
      if (without) wasteCost = { spaces: (wasteCost?.spaces ?? 0) + without.visitors - own.visitors, homes: (wasteCost?.homes ?? 0) + without.homes - own.homes, floor: 0 };
      towns.push(r.plan); lands.push({ land: r.land, area: polygonArea(part.polygon) }); faults.push({ land: r.land, rules: townPlants.town });
      // Rows stand several deep, so a part's length of street is shared by its rows.
      for (const [u, v] of tally) add(u, { homes: v.homes, long: split.parts.length > 1 ? (front(part) * v.long) / all : v.long });
    }
    if (!lands.length) return null;
    // A part nothing fits on is open land of the block, never lost from it.
    const joined = joinTown(towns), checked = joined && townAmenity(joined, spare(rowHomes, flats ? [{ kind: 'apartment', homes: (flats as ApartmentPlan).homes }] : []), townOf(pr?.planting)?.name ?? null), town = checked && bare.length ? { ...checked, yard: [...checked.yard, ...bare] } : checked;
    if (flats && !town && bare.length) flats = { ...flats, yard: [...flats.yard, ...bare] };
    return { town, flats, rooms: towns.flatMap((t) => (t.collection ? [{ room: t.collection, doors: t.rows.flatMap((r) => r.doors.map((d) => d.at)), homes: t.homes }] : [])), land: joinLand(lands), cost, wasteCost, faults, report: mixReport(mix, use, MIX_USES, drawn, (u) => BLOCK_LABELS[u as BlockUse], DEFAULTS.mixTolerance, 'buildings') };
  };
  // A block whose shape is fixed takes in nothing, and one whose place is fixed no more than rounding (SPEC 26.11). What it would have taken is suggested.
  const takeIn = remnants.filter((x) => x.planned && ['shape', 'place'].includes(heldNow.get(x.planned) ?? '')).flatMap((x) => {
    let whole = x.polygon;
    const first = polygonArea(whole), spare = remnants.filter((r) => !r.planned && r !== x && ((!r.use && !r.could) || r.reason === OPEN_SPACE_CANDIDATE)).sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon));
    for (const r of spare) {
      if (totalArea(intersection(offset([r.polygon], RESERVED_HAIRLINE), [whole])) / RESERVED_HAIRLINE < DEFAULT_VALIDITY_PARAMS.minEdge) continue;
      const u = bridged(whole, r.polygon, othersOf(whole, r.polygon)), next = u[0];
      if (!next || totalArea(u.slice(1)) > RESERVED_LOSS || next.holes.length || polygonArea(next) > first * (1 + BLOCK_ODD) || fullness(next) < fullness(whole) - BLOCK_LEG) continue;
      whole = next;
    }
    const area = polygonArea(whole) - first;
    return area > RESERVED_SPECK ? [{ planned: x.planned!, label: q.principles?.reserved?.find((r) => r.planned?.id === x.planned)?.planned?.label || (x.use && x.use in BLOCK_LABELS ? BLOCK_LABELS[x.use as BlockUse] : 'Placed block'), ring: despike(whole).outer.map((p) => pt(p.x, p.y)), area }] : [];
  });
  // A strip too small to matter stays on the block's card only.
  const unfit = takeIn.filter((t) => t.area >= CUSP_MOST).sort((a, b) => b.area - a.area);
  if (unfit.length) notes.push(`Needs a decision: the rows of lots do not fit round ${unfit.length === 1 ? 'a fixed block' : 'fixed blocks'}. Left with no lot: ${unfit.map((t) => `${Math.round(t.area).toLocaleString('en-CA')} m\u00b2 beside ${t.label}`).join(', ')}. Their size is yours to change, so the land was left out. Each block's card shows how it could take the land in.`);
  // Joining pieces to a placed block can leave its outline running out along a line and straight back: no land, but no line cuts it cleanly.
  for (const r of remnants) if (r.planned && grows(r)) r.polygon = despike(r.polygon);
  // A lot line and a block line drawn apart by a millimetre of rounding overlap along their length: the line is the lot's.
  // The same for open land Plot made itself. Land the person or a hazard keeps is not changed: an overlap there is named on Check (SPEC 26.14).
  for (const r of remnants) if (r.planned || (r.kind === 'block' && r.use && !r.kept)) {
    const over = lots.filter((l) => totalArea(intersection([l.polygon], [r.polygon])) > 0).map((l) => l.polygon), own = over.length ? difference([r.polygon], over).filter((p) => !isLine(p)) : [];
    if (own.length === 1 && own[0]!.holes.length === r.polygon.holes.length) r.polygon = own[0]!;
  }
  // What coordinate rounding leaves between a block and its lots is a line, not land: it can ring a whole block and still have no area.
  for (let i = remnants.length - 1; i >= 0; i--) if (isLine(remnants[i]!.polygon)) remnants.splice(i, 1);
  if (q.as) {
    lots.splice(0, lots.length, ...structuredClone(q.as.lots).map((l) => ({ ...l, blockId: blockAt(labelPoint(l.polygon))?.id ?? l.blockId })));
    remnants.splice(0, remnants.length, ...structuredClone(q.as.remnants));
    lanes = structuredClone(q.as.lanes); walkways.splice(0, walkways.length, ...structuredClone(q.as.walkways)); openSpace = structuredClone(q.as.openSpace);
    violations.push(...lots.flatMap((l) => l.violations.filter((v) => !v.unconfirmed)));
  }
  if (q.hand && (!q.as || q.as.hand)) {
    const over = layOver({ lots, remnants, cells: handCells, fixed: held, typologies: [...q.typologies, mainRowType(q.typologies)], measure: measured, blockOf: blockAt });
    if (!over) return null;
    const old = new Set(over.changed);
    lots.splice(0, lots.length, ...over.lots);
    remnants.splice(0, remnants.length, ...over.remnants);
    for (let i = violations.length - 1; i >= 0; i--) if (old.has(violations[i]!.geometryRef)) violations.splice(i, 1);
    violations.push(...lots.filter((l) => old.has(l.id)).flatMap((l) => l.violations.filter((v) => !v.unconfirmed)));
    if (lanes.length) for (const l of lots) { const lane = l.lines.find((x) => x.lane)?.lane; if (lane) l.lane = lane; }
    if (handLost.length) notes.push(handLost.length === 1 ? 'The land of one lot shaped by hand is now used by something else, so that edit was dropped.' : `The land of ${handLost.length} lots shaped by hand is now used by something else, so those edits were dropped.`);
  }
  for (const l of lots) { const day = acceptedOn(l, q.accepted ?? []); if (day) l.accepted = day; else delete l.accepted; }
  /** Side by side, by their extents: a coarse test for the lots beside a block. */
  const touching = (a: Polygon, b: Polygon) => { const p = bounds(a.outer), q2 = bounds(b.outer); return p.minX < q2.maxX + 1 && p.maxX > q2.minX - 1 && p.minY < q2.maxY + 1 && p.maxY > q2.minY - 1; };
  // What each placed block holds. A mixed use block is laid out here, and its layout gives what the person left blank.
  const inPlan = (pr?.reserved ?? []).flatMap((r) => {
    const own = r.planned && remnants.filter((x) => x.planned === r.planned!.id).sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))[0];
    if (!r.planned || !own) return [];
    const beside = pr!.streets.flatMap((s) => (s.width ? [{ points: s.points, width: s.width, ...(s.curb ? { curb: s.curb } : {}) }] : [])), form = townhouseForm(r.use);
    // With the number of homes not decided there is nothing to lay out: a building drawn would stand for a number.
    if (r.planned.homesOpen) return [{ use: r.use, planned: r.planned, polygon: own.polygon, town: null, shops: null, flats: null, court: () => null, full: null, beside, faults: null, mix: null, townPlanting: {}, waste: { rules: wasteRules(null), off: true, book: null, needs: () => [] }, rooms: null, amenityRules: null, done: null }];
    // A mix of nothing but the block's own use is the block as it would be anyway.
    const mix = r.planned.mix && isMixUse(r.use) && MIX_USES.some((u) => u !== r.use && r.planned!.mix!.parts[u]) ? r.planned.mix : null;
    const wasteBook = wasteRules(loadTown(pr!.planting, 'waste')), loadBook = loadTown(pr!.planting, 'loading'), waste = r.planned.parking?.truck === 'none' ? null : wasteBook, garage = garageParams(loadTown(pr!.planting, 'apartments'), r.planned.parking?.ramp), level = r.planned.parking?.level;
    const rowsOn = (below: boolean) => (form && !mix ? townhouseBlock({ block: own.polygon, form, underground: below, garage, streets: beside, params: laneFor(waste), ...(waste ? { waste, corner: fireCorner(services, laneFor(waste)['width.lane']) } : {}) }) : null);
    // Homes on walkways park below where the person says so, or where it adds enough homes and there is room for the ramp.
    const surface = level === 'underground' ? null : rowsOn(false), enough = surface ? (surface.homes * (r.planned.parking?.uplift ?? garage.uplift)) / 100 : 0, lower = surface?.moreUnderground && !level && surface.moreUnderground >= enough ? rowsOn(true) : null, dug = lower?.garage && lower.homes - surface!.homes >= enough ? lower : null;
    const underground = level === 'underground' || !!dug?.garage, town = surface ? (dug?.garage ? dug : surface) : rowsOn(true);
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
    const book = loadTown(pr!.planting, 'planting'), kind: LandscapeUse = r.use === 'commercial' || r.use === 'mixed_use' || r.use === 'apartment' ? r.use : 'townhouse', planting = { params: landscapeParams(), utility: services, town: book ? townRules(book, kind) : {}, join: <T extends { walkways: Polygon[]; yard: Polygon[]; green?: Polygon[]; crossings?: Crossing[] }>(t: T): T => joinLinks(t, { block: own.polygon, streets: beside, links: walkEnds(own.polygon), width: kind === 'townhouse' ? townhouseParams()['width.path'] : shopsParams()['width.walk'] }) };
    const size = shopsParams(), dock = { length: size['loading.length'], width: size['loading.width'] }, needs = (use: LoadQuery['use'], floor: number, homes: number) => loadingNeeds(loadBook, { use, floor, homes }), loadsFor = (use: LoadQuery['use'], floor: number, homes: number) => { const l = loadsToDraw(needs(use, floor, homes), dock); return l ? { loads: l } : {}; };
    const shopped = r.use === 'commercial' ? plantedShops({ ...ground, floor: r.planned.floor ?? shopsBlockFloor(polygonArea(own.polygon)), params: size, ...loadsFor('shops', r.planned.floor ?? shopsBlockFloor(polygonArea(own.polygon)), 0), waste: waste && { rules: waste, homes: 0 }, corner: (aisle: number) => fireCorner(services, aisle) }, planting) : null, shops = shopped?.plan ?? null;
    const low = lots.filter((l) => touching(l.polygon, own.polygon)).map((l) => l.polygon);
    const amenityRules = loadTown(pr!.planting, 'amenity'), townName = townOf(pr!.planting)?.name ?? null, amenityTown = { name: townName ?? '', rules: amenityRules }, asked = r.planned.building?.amenity, lot = polygonArea(own.polygon);
    /** What the rows need, with the apartments beside them. */
    const spare: AmenityOf = (parts, elsewhere = []) => amenityNeed({ town: amenityTown, parts, elsewhere, zone: r.planned!.building?.zone ?? null, lot, storeys: 3, ...(asked ? { edit: asked } : {}) });
    const flatsOn = (piece: Polygon, homes = blockHomes('apartment', polygonArea(piece)), elsewhere: HomeCount[] = []) => ({ amenityTown: townName, amenity: { need: (o: { homes: number; zone: string | null; storeys: number }) => amenityNeed({ town: amenityTown, parts: [{ kind: 'apartment', homes: o.homes }], elsewhere, zone: o.zone, lot, storeys: o.storeys, ...(asked ? { edit: asked } : {}) }), edge: (o: { zone: string | null; storeys: number }) => edgeOf({ town: amenityTown, ...o }) }, corner: (aisle: number) => fireCorner(services, aisle), ...ground, ...loadsFor('homes', 0, homes), waste, block: piece, homes, shops: r.planned!.floor ?? 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: d.efficiency, averageUnitArea: d.averageUnitArea, shopShare: mainStreetParams()['share.shop'], town: loadTown(pr!.planting, 'apartments'), low, pickup: { toronto: pr!.planting === 'toronto' }, serviceTown: { id: pr!.planting ?? null, garbage: (n: number) => garbageRoom(loadTown(pr!.planting, 'waste'), n) }, ...(r.planned!.building ? { building: r.planned!.building } : {}) });
    const wings = !mix && !!r.planned.wings && !!form, mixed = (mix || wings) && isMixUse(r.use) ? mixedBlock(own.polygon, r.use, mix ?? { basis: 'homes', parts: { [r.use]: 100 } }, r.planned.homes, beside, book, waste, flatsOn, planting, spare, underground, garage, wings) : null;
    if (mix && !mixed) notes.push(`${r.planned.label}: The mix asked for does not fit this block, so it is left without buildings.`);
    const housed = r.use === 'apartment' && !mix ? plantedFlats(flatsOn(own.polygon, r.planned.homes), planting, garage) : null, flats = mixed ? mixed.flats : housed?.plan ?? null;
    const rowNeed = town && spare(countHomes([rowTally(town, laneFor(waste))])), rowed0 = town && plantedTown({ block: own.polygon, streets: beside }, planting, town, { area: rowNeed!.aim.indoor, walk: shopsParams()['width.walk'] }), rowed = rowed0 && { ...rowed0, plan: townAmenity(rowed0.plan, rowNeed!, townName) }, plain = town && waste ? townhouseBlock({ block: own.polygon, form: form!, underground, streets: beside, params: laneFor(null) }) : null;
    /** A main street block with its rear parking and planting. */
    const court = (open?: number) => plantedMain({ block: own.polygon, streets: beside, rows: parking, walk: size['width.walk'], loads: loadsFor('shops', r.planned!.floor ?? full?.shops ?? 0, 0).loads ?? [dock], ...(r.planned!.parking ? { edit: r.planned!.parking } : {}) }, planting, (c) => lay(open, c));
    if (flats && (r.planned.homes || r.planned.floor || r.planned.parking || r.planned.building)) notes.push(...flats.notes.map((n) => `${r.planned!.label}: ${n}`));
    for (const n of (shops ?? flats)?.editNotes ?? []) notes.push(`${r.planned.label}: ${n}`);
    // Plot's own estimate gives way to what the block holds; a floor the person gave is theirs, so say where it does not fit.
    if (shops && (r.planned.floor || r.planned.parking)) notes.push(...shops.notes.map((n) => `${r.planned!.label}: ${n}`));
    return [{ use: r.use, planned: r.planned, polygon: own.polygon, town: mixed ? mixed.town : rowed?.plan ?? null, shops, flats, court, full, beside, faults: mixed?.faults ?? null, mix: mix ? mixed?.report ?? null : null, townPlanting: planting.town, waste: { rules: wasteBook, off: !waste, book: loadBook, needs }, rooms: mixed?.rooms ?? null, amenityRules, done: mixed ?? shopped ?? housed ?? (rowed && { ...rowed, cost: null, wasteCost: plain && { spaces: plain.visitors - town!.visitors, homes: plain.homes - town!.homes, floor: 0 } }) }];
  });
  /** The walks of a laid-out block, with public walkways joined on, and what they reach. */
  const walked = <T extends { walkways: Polygon[]; yard: Polygon[]; green?: Polygon[]; crossings?: Crossing[] }>(b: (typeof inPlan)[number], lay: T, width: number, more: Partial<Parameters<typeof walkReport>[0]>): { lay: T; walk: WalkReport } => {
    const at = { block: b.polygon, streets: b.beside, links: walkEnds(b.polygon) }, own = joinLinks(lay, { ...at, width });
    return { lay: own, walk: walkReport({ ...at, walkways: own.walkways, crossings: own.crossings, doors: [], ...more }) };
  };
  const walksOf = (b: (typeof inPlan)[number], plan: MainStreetPlan | null): Pick<PlacedBrief, 'plan' | 'shops' | 'flats' | 'town' | 'walk'> => {
    const at = (d: readonly { at: Pt }[]) => d.map((x) => x.at), path = shopsParams()['width.walk'];
    if (plan) { const r = walked(b, plan, path, { doors: at(plan.doors), bays: plan.bays, accessible: plan.accessible }); return { plan: r.lay, walk: r.walk }; }
    if (b.mix && b.town && b.flats) {
      // Each part has its walks; the whole block is judged together, as one block on the street.
      const at2 = { block: b.polygon, streets: b.beside, links: walkEnds(b.polygon) };
      return { town: b.town, flats: b.flats, walk: walkReport({ ...at2, walkways: [...b.town.walkways, ...b.flats.walkways], crossings: [...b.town.crossings, ...b.flats.crossings], doors: [...b.town.rows.flatMap((x) => at(x.doors)), ...at(b.flats.doors)], bays: b.flats.bays, accessible: b.flats.accessible, shared: b.town.parking }) };
    }
    if (b.shops) { const r = walked(b, b.shops, path, { doors: at(b.shops.doors), bays: b.shops.bays, accessible: b.shops.accessible }); return { shops: r.lay, walk: r.walk }; }
    if (b.flats) { const r = walked(b, b.flats, path, { doors: at(b.flats.doors), bays: b.flats.bays, accessible: b.flats.accessible }); return { flats: r.lay, walk: r.walk }; }
    if (b.town) { const r = walked(b, b.town, townhouseParams()['width.path'], { doors: b.town.rows.flatMap((x) => at(x.doors)), shared: b.town.parking }); return { town: { ...r.lay, greenArea: totalArea(r.lay.green) }, walk: r.walk }; }
    return {};
  };
  const homesIn = (p: MainStreetPlan) => {
    const d = pr!.massing.design;
    return Math.floor((p.buildings.filter((b) => b.kind === 'mixed_use').reduce((s, b) => s + b.homes, 0) * d.efficiency) / d.averageUnitArea) + p.liveWork;
  };
  /** Homes of a block: those its layout holds, no more than the person asked for; without a layout, the number asked for or an estimate from its size. */
  const homesOf = (b: (typeof inPlan)[number], plan: MainStreetPlan | null) => {
    if (b.planned.homesOpen) return 0;
    const fit = plan ? homesIn(plan) : b.town || b.flats ? (b.town?.homes ?? 0) + (b.flats?.homes ?? 0) : null;
    return fit === null ? b.planned.homes ?? blockHomes(b.use, polygonArea(b.polygon)) : Math.min(fit, b.planned.homes ?? fit);
  };
  // Shops are sized to what the homes would support, unless the person gives a floor. The rest of the ground floor is homes.
  const rowLots = lots.filter((l) => l.typology === MAIN_ROW_ID);
  const most = inPlan.some((b) => b.use === 'mixed_use' || b.use === 'commercial') ? shopFloorSupported(q, lots, massings, inPlan.map((b) => ({ use: b.use, homes: homesOf(b, b.full) }))) : 0;
  const floorOf = (b: (typeof inPlan)[number]) => b.planned.floor ?? (b.use === 'commercial' ? b.shops?.floor ?? shopsBlockFloor(polygonArea(b.polygon)) : undefined);
  const shopsElsewhere = inPlan.reduce((s, b) => s + (b.full ? 0 : floorOf(b) ?? 0), 0);
  const mains = inPlan.filter((b) => b.full), open = openFronts(mains.map((b) => ({ fronts: shopFronts(b.full!), ...(b.planned.floor ? { floor: b.planned.floor } : {}) })), most - shopsElsewhere);
  // Collection is checked once the land is settled: the truck's route takes longer to find than the block does to draw.
  const settled = !q.share && !((q.leftovers === 'defer' || q.leftovers === 'held') && remnants.some((r) => r.reason === PENDING));
  const collectionOf = (b: (typeof inPlan)[number], walks: Pick<PlacedBrief, 'plan' | 'shops' | 'flats' | 'town'>, floor: number, homes: number): BlockWaste | undefined => {
    const { rules, off, book, needs } = b.waste, town = townOf(pr!.planting)?.name ?? null, box = bounds(b.polygon.outer), FAR = 60;
    if (!settled || off) return undefined;
    const near = [...lots.map((l) => l.polygon), ...inPlan.filter((x) => x !== b && x.use !== 'commercial' && (x.town || x.flats)).map((x) => x.polygon)].filter((h) => { const o = bounds(h.outer); return o.minX < box.maxX + FAR && o.maxX > box.minX - FAR && o.minY < box.maxY + FAR && o.maxY > box.minY - FAR; });
    const at = { rules, town, loadingRules: book, near, streets: pr!.streets.flatMap((s) => (s.kind === 'street' && s.width ? [{ points: s.points, width: s.width }] : [])) }, out: BlockWaste[] = [];
    for (const t of b.rooms ?? (walks.town?.collection ? [{ room: walks.town.collection, doors: walks.town.rows.flatMap((r) => r.doors.map((d) => d.at)), homes: walks.town.homes }] : [])) out.push(checkWaste({ ...at, room: t.room, use: 'townhouse', homes: t.homes, doors: t.doors, loading: [], needs: null }));
    const lot = walks.shops ?? walks.flats ?? walks.plan;
    if (lot?.collection) {
      const use = walks.shops ? 'shops' as const : walks.flats ? 'apartment' as const : 'mixed' as const, docks = [...(lot.loading ? [lot.loading] : []), ...(lot.moreLoading ?? [])];
      out.push(checkWaste({ ...at, room: lot.collection, use, homes: use === 'shops' ? 0 : homes, doors: use === 'apartment' ? lot.doors.map((d) => d.at) : [], pads: walks.plan?.waste ? [centroid(walks.plan.waste.outer)] : [], loading: docks, needs: needs(use === 'apartment' ? 'homes' : 'shops', floor, homes) }));
    }
    return out.length ? joinWaste(out) : undefined;
  };
  /** Fire route, transformer and yards of a laid-out block, or the site of a school. */
  const servicesOf = (b: (typeof inPlan)[number], walks: Pick<PlacedBrief, 'plan' | 'shops' | 'flats' | 'town'>, land: BlockLandscape | undefined, waste: BlockWaste | undefined): BlockServices | undefined => {
    if (!settled) return undefined;
    if (b.use === 'school') {
      const parks = remnants.filter((r) => r.use === 'park').map((r) => r.polygon);
      return { fireRoute: [], fireLines: [], transformer: null, checks: checkSchool({ level: b.planned.level ?? 'elementary', area: polygonArea(b.polygon), frontage: Math.max(0, ...streetEdges(b.polygon, pr!.streets, q.row).lengths), students: b.planned.students ?? 0, besidePark: parks.some((p) => sharedBoundary(b.polygon, [p]) >= DEFAULTS.sharedEdge) }, services) };
    }
    const lot = walks.shops ?? walks.flats ?? walks.plan, town = walks.town, parts: Parameters<typeof joinServices>[0][number][] = [];
    if (!lot && !town) return undefined;
    const bodies = [...(lot?.buildings.map((x) => x.polygon) ?? []), ...(town?.rows.map((r) => r.polygon) ?? [])], at = { streets: b.beside };
    if (lot) parts.push(checkFire({ ...at, bodies, doors: lot.doors, rows: false, ...(walks.flats ? { storeys: walks.flats.storeys } : {}), room: b.waste.off ? null : lot.collection ?? null }, services));
    // Rows in parts of a mixed block each have lanes of their own.
    if (town) for (const t of b.rooms ?? [{ room: town.collection, doors: town.rows.flatMap((r) => r.doors.map((d) => d.at)) }]) parts.push(checkFire({ ...at, bodies, doors: t.doors.map((d) => ({ at: d })), rows: true, room: b.waste.off ? null : t.room ?? null, deadEnd: town.deadEnd }, services));
    const near = lots.map((l) => l.polygon), pads = waste ? waste.room.enclosures.filter((e) => !e.inside).map((e) => e.pad) : [], own = lot?.waste ? [lot.waste] : [];
    parts.push({ fireRoute: [], fireLines: [], checks: [...(land ? [checkTransformer(land.transformer ?? null, services)] : []), ...checkYards({ block: b.polygon, bodies, streets: b.beside, enclosures: pads.length ? pads : own, loading: [...(lot?.loading ? [lot.loading] : []), ...(lot?.moreLoading ?? [])], near, shared: !walks.shops }, services)] });
    const under = [walks.flats?.garage, town?.garage].flatMap((g) => g?.outline ?? []), over = parts.flatMap((p) => p.fireRoute);
    const apart = town ? cutOff(town.lanes, b.beside) : [];
    if (apart.length) parts.push({ fireRoute: [], fireLines: [], checks: [{ item: 'laneWay', label: 'Lanes with no way to a street', basis: 'suggestion', source: 'Plot design default', status: 'below', text: `${apart.length === 1 ? 'One lane has' : `${apart.length} lanes have`} no way to a street inside the block, because land that is not in the block is in between. Other layouts of the block divide it so that each part has its own street.` }] });
    if (under.length && totalArea(intersection(under, over)) > 1) parts.push({ fireRoute: [], fireLines: [], checks: [{ item: 'fireSlab', label: 'Garage roof under the fire route', basis: 'suggestion', source: 'Plot design default', status: 'note', text: 'The fire route crosses the garage: its roof must carry the weight of a fire truck.' }] });
    return joinServices(parts, land?.transformer ?? null);
  };
  const placed: PlacedBrief[] = inPlan.map((b) => {
    const main = b.full ? b.court(open[mains.indexOf(b)]) : null, plan = main?.plan ?? null, done = main ?? b.done;
    // A mixed-use block no layout fits: nothing is known of its homes, so none are counted and that is said.
    const bare = b.use === 'mixed_use' && !plan && !b.town && !b.flats && b.planned.homes === undefined && !b.planned.homesOpen;
    if (bare && settled) notes.push(`${b.planned.label}: no layout is drawn. Plot sets one straight row of buildings to the street, and no straight side here is long enough for one. Its homes are not counted. Give a number, split the block, or leave it open.`);
    const homes = homesOf(b, plan), floor = floorOf(b) ?? plan?.shops ?? 0, students = b.planned.students ?? 0, walks = walksOf(b, plan);
    const waste = collectionOf(b, walks, floor, homes), wasteCost = b.done?.wasteCost;
    if (waste) violations.push(...wasteViolations(waste, { id: b.planned.id, label: b.planned.label }));
    const served = servicesOf(b, walks, done?.land, waste);
    if (served) violations.push(...wasteViolations(served, { id: b.planned.id, label: b.planned.label }));
    if (walks.flats) violations.push(...wasteViolations(walks.flats, { id: b.planned.id, label: b.planned.label }));
    for (const a of [walks.flats?.amenity, walks.town?.amenity]) if (a?.made) violations.push(...amenityViolations(a.need, a.checks, b.amenityRules, { id: b.planned.id, label: b.planned.label }, a.made));
    for (const n of walks.walk?.gaps ?? []) notes.push(`${b.planned.label}: ${n}`);
    if (b.faults) violations.push(...b.faults.flatMap((f) => plantingViolations(f.land, f.rules, { id: b.planned.id, label: b.planned.label })));
    else if (done) violations.push(...plantingViolations(done.land, b.townPlanting, { id: b.planned.id, label: b.planned.label }));
    return {
      id: b.planned.id, use: b.use, label: b.planned.label, polygon: b.polygon, homes, ...(b.planned.homesOpen || (!homes && b.planned.homes === undefined && HOME_USES.includes(b.use as BlockUse)) ? { homesOpen: true as const } : {}), ...((b.planned.homes ?? 0) > homes ? { homesAsked: b.planned.homes! } : {}), floor, students,
      trips: blockLoad({ use: b.use as BlockUse, homes, floor, students }).trips,
      estimated: plan ? b.planned.homes === undefined || b.planned.floor === undefined : b.use === 'commercial' ? b.planned.floor === undefined : b.planned.homes === undefined && homes > 0, ...walks, ...(b.mix ? { mix: b.mix } : {}),
      ...(done ? { land: done.land } : {}), ...(done?.cost ? { cost: done.cost } : {}), ...(waste ? { waste } : {}), ...(waste && wasteCost ? { wasteCost } : {}), ...(served ? { services: served } : {}),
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
  // Parks are planted once the lots are settled: a first quick layout with land still to search leaves them plain.
  // With nothing to search there is no second run, so that first layout plants them.
  const roadsBeside = (pr?.streets ?? []).flatMap((s) => (s.width ? [{ points: s.points, width: s.width }] : []));
  const parkPlanting = !settled ? [] : remnants.filter((r) => r.use === 'park').map((r) => plantPark({ park: r.polygon, streets: roadsBeside, keep: [...walkways.flatMap((w) => w.polygon), ...parkPaving] }));
  // Conservation blocks the cluster style makes need public access too (SPEC 22.1), at the conservation access width.
  // Land the person or a hazard keeps need not be public: kept.ts asks how it is reached (SPEC 6.16).
  const conservation = remnants.filter((r) => r.use === 'conservation').map((r, i) => ({ id: `conservation-${i + 1}`, polygon: r.polygon, label: `Conservation block ${i + 1}`, kept: r.kept })).filter((r) => !r.kept);
  if (conservation.length) violations.push(...checkConservationAccess({ blocks: conservation, publicRow: q.row, walkways: publicWalkways, accessWidth: DEFAULT_OPEN_SPACE_PARAMS.conservationAccessWidth }));
  if (parks.length) {
    const rules = loadCombined((q.blocks[0] ?? lotJobs[0])?.binding.presetIds ?? []);
    violations.push(...checkParkAccess({ parks, publicRow: q.row, walkways: publicWalkways, accessWidth: DEFAULT_OPEN_SPACE_PARAMS.accessWidth, rules }));
  }

  const { mix, maxMixGap } = siteMix(lots, q.typologies, q.mixBasis);
  // The blocks with a mix of their own, against what they were cut into.
  const blockMix: Record<string, MixReport> = {};
  for (const b of q.blocks) {
    const own = b.program === 'lot_fabric' ? ownMix(b) : null, mine = lots.filter((l) => l.blockId === b.id && typeIds.includes(l.typology));
    if (!own) continue;
    const drawn = new Map(typeIds.map((t) => { const ls = mine.filter((l) => l.typology === t); return [t, { homes: ls.reduce((s, l) => s + l.units, 0), long: ls.reduce((s, l) => s + l.frontage, 0) }]; }));
    blockMix[b.id] = mixReport(own, main, typeIds, drawn, (t) => q.typologies.find((x) => x.id === t)?.label ?? t, DEFAULTS.mixTolerance, 'lots');
  }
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
    if (pr) { const t = checkTraffic(q.access, linesFor(pr.streets.filter((s) => s.kind === 'street'), 'car'), homes, rules); traffic = t.traffic; violations.push(...t.violations); }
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
    lots, remnants, ...(allocated.size ? { shares: lotJobs.flatMap((j) => (allocated.has(j.id) ? [{ at: labelPoint(j.polygon), parts: allocated.get(j.id)!.parts }] : [])) } : {}), ...(parkPlanting.length ? { parkPlanting } : {}), ...(network.length ? { network: network.map(({ curb: _, ...l }) => l) } : {}), ...(parkPaving.length ? { parkPaving } : {}), ...(takeIn.length ? { takeIn } : {}), ...(placed.length ? { placed } : {}), ...(liveWork.length ? { liveWork } : {}), mix, maxMixGap, ...(Object.keys(blockMix).length ? { blockMix } : {}),
    metrics: {
      lots: lots.length, units, lotBlockArea, lotArea: lots.reduce((s, l) => s + l.area, 0),
      unitsPerHa: lotBlockArea ? units / (lotBlockArea / 10000) : 0,
      relief: lots.filter((l) => l.status === 'relief').length,
      action: lots.filter((l) => l.status === 'action').length,
    },
    parking, stalls,
    violations, notes,
    // A lot in relief is a deliberate request (SPEC 7.3): the gate then holds it to the shape rules only.
    validity: validityFaults({ lots, remnants, row: q.row, relief: lots.some((l) => l.status === 'relief'), futureConnections: (q.access ?? []).filter((a) => a.movement === 'future-connection').map((a) => a.at) })
      // A shortfall the person accepted is listed as accepted, not as a fault to fix.
      .map((f) => { const day = f.kind === 'lot-rule' ? lots.find((l) => l.id === f.ref)?.accepted : undefined; return day ? { ...f, review: true, accepted: day } : f; }),
    massings, walkways, lanes, openSpace, ...(traffic ? { traffic } : {}),
    ...(q.hand ? { hand: { base: refit ? handCells : q.hand.base, lost: handLost } } : {}),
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

/** Whether the streets on the plan were drawn round a neighbourhood's parks, pond and centre. Turned on over older streets, it changes nothing until they are drawn again. */
/** A fixed block that takes in no land unasked: its outline is fixed, or its area, or its place with a shape that may adapt. */
const heldAs = (b: PlannedBlock): 'shape' | 'size' | 'place' | null => (exactly(b) ? 'shape' : b.keep && b.hold?.includes('size') ? 'size' : b.keep && b.hold?.includes('place') ? 'place' : null);
/** Land the rounding of a street corner stays out of: land no street may enter, and blocks fixed in their exact shape. */
export const noCornerLand = (doc: Doc): Polygon[] => [...noStreetLand(doc), ...(doc.planned ?? []).filter((b) => heldAs(b) === 'shape').map((b) => polygon([...b.ring]))];
const drawnAsNeighbourhood = (doc: Doc): boolean => plansNeighbourhood(doc) && !!doc.planned?.length;
/** The longest block before a walkway crosses it (m): the person's figure, and on a site drawn as a neighbourhood no more than its guideline. */
export const blockLimit = (doc: Doc): number => (drawnAsNeighbourhood(doc) ? Math.min(doc.principles.midblock.maxBlockLength, neighbourhoodRule('block.max').value) : doc.principles.midblock.maxBlockLength);

/** The principles a project's settings ask for, in the plain form the worker takes. */
export function buildPrinciples(doc: Doc, roads: RoadResult): PrinciplesRequest {
  const p = doc.principles;
  const ctx: MassingContext = {};
  if (p.massing.overlayHeight !== null) ctx.overlayHeight = p.massing.overlayHeight;
  if (p.massing.overlayStoreys !== null) ctx.overlayStoreys = p.massing.overlayStoreys;
  if (p.massing.labelDensity !== null) ctx.labelDensity = p.massing.labelDensity;
  if (p.massing.labelUnits !== null) ctx.labelUnits = p.massing.labelUnits;
  const { difference, intersection, offset } = doc.frame ? eachInFrame(inFrame(doc.frame), SHAPES) : SHAPES;
  // A block's front was cut to the street before the streets were drawn exactly, so it may fall a hair short of the
  // street line. It is grown past that hair, clear of the other blocks; the street block it stands in trims it.
  const rings = (doc.planned ?? []).map((b) => polygon([...b.ring]));
  // One shaped with its street block already meets the street, and growing it would move the line it shares with the lots.
  const meets = (b: PlannedBlock, r: Polygon) => heldAs(b) === 'place' && totalArea(difference(intersection(offset([r], PLANNED_HAIR), offset([...roads.row], PLANNED_HAIR)), [r, ...roads.row])) < PLANNED_HAIR;
  const blocks = rings.map((r, i) => (['shape', 'size'].includes(heldAs(doc.planned![i]!) ?? '') || meets(doc.planned![i]!, r) ? r : difference(offset([r], PLANNED_HAIR), rings.filter((_, k) => k !== i)).sort((a, b) => polygonArea(b) - polygonArea(a))[0] ?? r));
  // The class of a street the survey keeps is not known.
  const kept = new Set((doc.survey ? surveyGeneratorInputs(doc.survey, fixedStreetClass(doc)).fixedStreets : []).map((f) => f.id));
  const shut = new Map(doc.streets.map((s) => [s.id, s.closures]));
  return {
    siteArea: roads.metrics.siteArea, ...(doc.brief && doc.yield ? { parkland: { asked: parkAsked(doc.brief), rule: doc.yield.parkland } } : {}),
    ...(doc.nearbyHomes ? { nearbyHomes: doc.nearbyHomes } : {}),
    streets: roads.roads.map((r) => ({ id: r.id, points: r.centreline, kind: 'street' as const, width: r.width, curb: curbOf(doc, r, kept.has(r.id)), ...(shut.get(r.id) ? { closures: shut.get(r.id)! } : {}) })),
    midblock: p.midblock.on ? { maxBlockLength: blockLimit(doc), walkwayWidth: p.midblock.walkwayWidth } : null,
    ...(doc.landEdges?.length ? { edgePaths: edgePaths(doc) } : {}),
    ...(p.lanes.on || Object.values(p.lanes.blocks).some(Boolean) ? { lanes: { width: laneStandard(bindingFor(doc, doc.zones.id).presetIds)?.width ?? p.lanes.width, all: p.lanes.on, ...(p.lanes.streetsOnly ? { streetsOnly: true } : {}), blocks: p.lanes.blocks, ...(p.lanes.rows ? { rows: { streets: mainStreetsOf(roads), blocks: p.lanes.rowBlocks, liveWork: p.lanes.liveWork } } : {}) } } : {}),
    courtEnds: roads.bulbs.map((b) => ({ at: b.centre, radius: b.fittedStreetLineRadius })),
    cluster: p.cluster.on ? { share: p.cluster.share } : null,
    ...(sidesFor(doc.boundary, doc.edges, 'face').length ? { outside: outsideLand(doc.boundary, doc.edges) } : {}),
    reserved: [
      // Blocks come out of the cluster style's open land; a hair of it left beside one is no block.
      ...(doc.openSpace ?? []).flatMap((o) => (o.use === 'conservation' && doc.planned?.length
        ? difference([polygon(o.ring)], blocks).filter((p) => offset([p], -2).length).map((p) => ({ polygon: p, use: o.use, ...(isKept(o) ? { kept: true as const } : {}) }))
        : [{ polygon: polygon(o.ring), use: o.use, ...(isKept(o) ? { kept: true as const } : {}) }])),
      ...(doc.planned ?? []).map((b, n) => {
        const i = doc.brief.find((x) => x.id === b.item);
        return { polygon: blocks[n]!, use: b.use, planned: { id: b.id, label: BLOCK_LABELS[b.use], ...(heldAs(b) ? { held: heldAs(b)! } : {}), ...(i?.most ? { most: i.most } : {}), ...(b.parking ? { parking: b.parking } : {}), ...(b.building ? { building: b.building } : {}), ...(b.mix ? { mix: b.mix } : {}), ...(b.wings ? { wings: true as const } : {}), ...(i?.homesOpen && HOME_USES.includes(b.use) ? { homesOpen: true as const } : i?.homes !== undefined && HOME_USES.includes(b.use) ? { homes: i.homes } : {}), ...(i?.floor && SHOP_FLOOR_USES.includes(b.use) ? { floor: i.floor } : {}), ...(i?.students && b.use === 'school' ? { students: i.students } : {}), ...(i?.level ? { level: i.level } : {}) } };
      }),
    ],
    tod: p.tod.on ? { coreDistance: p.tod.coreDistance, edgeDistance: p.tod.edgeDistance, apartmentDistance: p.tod.apartmentDistance ?? undefined, coreMix: p.tod.coreMix, edgeMix: p.tod.edgeMix } : null,
    neighbourhood: plansNeighbourhood(doc) ? { walk: neighbourhoodRule('walk').value, step: neighbourhoodRule('step').value / 100, parkMin: neighbourhoodRule('park.min').value, path: pathWidth(projectTown(doc)), walkway: resolve(WALKWAY_DEFAULTS, drawnAsNeighbourhood(doc) ? 'design.walkway.link.maxRun' : 'design.walkway.maxRun').value } : null,
    houses: doc.besideHouses.length ? { lines: housesLines(doc), depth: designLotDepth(doc.lotMix.typologies, DEFAULTS.lotDepth, doc.maxLotDepth ?? Infinity) } : null,
    station: p.tod.station,
    massing: { design: { floorToFloor: p.massing.floorToFloor, efficiency: p.massing.efficiency, averageUnitArea: p.massing.averageUnitArea }, context: ctx },
    maxBlockLength: blockLimit(doc),
    planting: p.planting,
    services: p.services,
    walkshedRadii: p.metrics.walkshedRadii,
    parkRadius: p.metrics.parkRadius,
  };
}

/** The road class a kept right-of-way takes: the class of the first drawn street, else the local class. */
export function fixedStreetClass(doc: Pick<Doc, 'streets'>): string {
  return doc.streets[0]?.roadClass ?? 'local';
}


/** The streets and lots of a project, laid out from the start. `redrawn`: its streets are new, so its blocks take their programs as they do on the plan. `leftovers`: 'defer' stops at the first layout. */
export function layoutOf(doc: Doc, redrawn = false, leftovers?: FabricRequest['leftovers']): { roads: RoadResult; fabric: FabricResult } {
  const { roads, request } = layoutRequest(doc, redrawn, leftovers);
  return { roads, fabric: finishedPlan(request) };
}
/** What the streets of a project are drawn from. The one place it is put together (SPEC 26.13): the app, the comparisons, the block redesign and the tests all ask through here. `drawn`: an outline or streets still being dragged, in place of the project's own. */
export function roadsAsked(doc: Doc, drawn: { boundary?: Ring; streets?: Doc['streets'] } = {}): RoadsRequest {
  const sv = surveyGeneratorInputs(doc.survey, fixedStreetClass(doc));
  return {
    site: siteGeometry(drawn.boundary ?? doc.boundary),
    streets: [...centrelinesOf(drawn.streets ?? doc.streets), ...sv.fixedStreets],
    binding: bindingFor(doc, doc.zones.id),
    minBlockArea: DEFAULTS.minBlockArea,
    exclusions: sv.exclusions,
    keepOut: noCornerLand(doc), stopAt: noStreetLand(doc),
    regular: doc.lotMix.regular, ...(doc.blockShares ? { steady: true as const } : {}), ...(doc.shapeFirst ? { shapeFirst: true as const } : {}), ...(doc.frame ? { frame: doc.frame } : {}),
  };
}
/** The blocks of a project, each with the rules and housing mix that apply to it. */
export const blockJobsOf = (doc: Doc): BlockJob[] => [...walk(doc.zones)].filter((w) => w.node.kind === 'block').map(({ node: n }) => ({
  id: n.id, name: n.name, polygon: n.geometry, program: n.program?.kind, binding: bindingFor(doc, n.id), ...(blockMixOf(n) ? { mix: blockMixOf(n)! } : {}),
}));
/** The block programs the lot layout works on. */
export const LAID_OUT: readonly (string | undefined)[] = ['lot_fabric', 'surface_parking', 'open_space'];
/** What the lots of a project are cut from, on streets already drawn. The one place it is put together (SPEC 26.13). The layouts the person chose come from the project; `shown` is for one that has no lots of its own for them (acceptedDesigns.ts). */
export function fabricAsked(doc: Doc, roads: RoadResult, blocks: readonly BlockJob[], shown?: FabricResult['designs']): FabricRequest {
  const { designs, unheld } = designsAsked(doc, shown);
  const sv = surveyGeneratorInputs(doc.survey, fixedStreetClass(doc)), mixes = heldMixes(doc);
  return {
    blocks: blocks.filter((b) => LAID_OUT.includes(b.program)),
    row: roads.row,
    typologies: doc.lotMix.typologies,
    mixBasis: doc.lotMix.mixBasis, ...(doc.blockShares ? { shares: { given: programmeAsked(doc) } } : {}),
    parkingParams: toParkingParams(doc.params),
    maxLotDepth: doc.maxLotDepth ?? undefined,
    ...(doc.oneTolerance ? { oneTolerance: true } : {}), ...(fixedDepth(doc) !== null ? { exactDepth: true } : {}), ...(reaches(doc) ? { reach: true } : {}), ...(doc.shapeFirst ? { shapeFirst: true } : {}),
    lotDepth: DEFAULTS.lotDepth,
    maxDepthRatio: DEFAULTS.maxDepthRatio,
    regular: doc.lotMix.regular, ...(doc.frame ? { frame: doc.frame } : {}),
    principles: buildPrinciples(doc, roads),
    exclusions: sv.exclusions, buildingKeepClear: sv.buildingKeepClear, parkingExclusions: sv.parkingExclusions,
    lotLineOverrides: doc.lotLineRoles, hand: doc.handLots, accepted: doc.acceptedLots,
    ...(designs.length ? { designs } : {}), ...(unheld.length ? { unheld } : {}),
    access: usable(doc.accessPoints), ...(mixes.length ? { areaMixes: mixes } : {}),
  };
}
/** The streets of a project, and what the lots are cut from. */
export function layoutRequest(doc: Doc, redrawn = false, leftovers?: FabricRequest['leftovers']): { roads: RoadResult; request: FabricRequest; zones: ZoneNode } {
  const roads = computeRoads(roadsAsked(doc)), zones = (redrawn ? blocksWithProgram : syncBlocks)(doc.zones, doc.boundary, roads.blocks);
  return { roads, request: { ...fabricAsked(doc, roads, blockJobsOf({ ...doc, zones })), ...(leftovers ? { leftovers } : {}) }, zones };
}

/** Run a whole saved project (roads, then lots and parking) and return its measures for comparison. */
export const computeScenario = (doc: Doc): Measures => scenarioOf(doc).measures;
export function scenarioOf(doc: Doc, redrawn = false): { measures: Measures; /** What the layout said about lanes and walkways it could not place. */ notes: string[] } {
  if (doc.boundary.length < 3) return { measures: {}, notes: [] };
  const { roads, fabric } = layoutOf(doc, redrawn);
  return { measures: measuresOf(doc, roads, fabric), notes: fabric.notes.filter((n) => /took no rear lane|walkway/i.test(n)) };
}
