/**
 * Pure compute for Subdivision mode: roads, then lots and parking per block.
 * Runs inside the worker; kept free of browser APIs so tests can call it.
 */
import { lotMeasures, type Measures } from '../core/scenarios.ts';
import { centroid, difference, intersection, polygon, polygonArea, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { DEFAULT_OPEN_SPACE_PARAMS, generateLots, type Lot, type LotLineOverride, type LotResult, type MixBasis, type MixRow, type Typology } from '../generators/lots/index.ts';
import { checkParkAccess, type ParkParcel } from '../generators/parks/access.ts';
import { constraintInputs } from '../survey/checks.ts';
import type { SurveyReviewState } from '../survey/types.ts';
import type { MassingContext, MassingDesign, MassingResult } from '../generators/massing/index.ts';
import { generateParking } from '../generators/parking/index.ts';
import type { ParkingLayout, ParkingParams } from '../generators/parking/types.ts';
import { generateRoads, type RoadResult } from '../generators/roads/index.ts';
import type { ProgramKind } from '../core/zones.ts';
import type { ComplianceMode, OverrideLayer, Violation } from '../rules/index.ts';
import { DEFAULTS } from './defaults.ts';
import { bindingFor, centrelinesOf, siteGeometry, syncBlocks, type Doc } from './docmodel.ts';
import { toParkingParams } from './params.ts';
import { patternLayout } from '../principles/layout.ts';
import { blockFaces, insertMidblockConnections } from '../principles/midblock.ts';
import { clusterOpenSpace } from '../principles/openspace.ts';
import { directness, intersectionDensity, shareWithin, walkshed } from '../principles/metrics.ts';
import { buildGraph, type NetLine } from '../principles/network.ts';
import type { Mix } from '../principles/tod.ts';
import { loadCombined } from './rulesets.ts';
import { yieldFromLayout } from './yieldRun.ts';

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
  });
}

export interface BlockJob {
  id: string;
  name: string;
  polygon: Polygon;
  program: ProgramKind | undefined;
  binding: Binding;
}

/** Planning principles for one run (SPEC section 9); a null section is off. */
export interface PrinciplesRequest {
  siteArea: number;
  /** Street centrelines, for the pedestrian network. */
  streets: NetLine[];
  midblock: { maxBlockLength: number; walkwayWidth: number } | null;
  cluster: { share: number } | null;
  /** Open space reserved before streets and lots (SPEC 22.6): lots keep off it and it is labelled a park or landscape block. */
  reserved?: { polygon: Polygon; use: 'park' | 'landscape' }[];
  tod: { coreDistance: number; edgeDistance: number; apartmentDistance?: number; coreMix: Mix; edgeMix: Mix } | null;
  /** Placed by the user; used for TOD and for the walkshed and directness metrics. */
  station: Pt | null;
  massing: { design: MassingDesign; context: MassingContext };
  /** Face length the 'percent compliant' metric is measured against (m). */
  maxBlockLength: number;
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

export type PlacedLot = Lot & { blockId: string };

export interface BlockParking {
  blockId: string;
  name: string;
  layout: ParkingLayout | null;
  violations: Violation[];
  notes: string[];
}

export interface FabricResult {
  lots: PlacedLot[];
  remnants: { polygon: Polygon; reason: string; kind?: 'block' | 'remnant'; use?: 'park' | 'walkway' | 'landscape' }[];
  mix: MixRow[];
  maxMixGap: number;
  metrics: { lots: number; units: number; lotBlockArea: number; lotArea: number; unitsPerHa: number; relief: number };
  parking: BlockParking[];
  stalls: number;
  violations: Violation[];
  notes: string[];
  massings: PlacedMassing[];
  walkways: { id: string; centreline: Pt[]; polygon: Polygon[] }[];
  openSpace: Polygon[];
  gradient: BlockGradientOut[] | null;
  principles: PrincipleMetrics | null;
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

export function computeFabric(q: FabricRequest): FabricResult {
  const notes: string[] = [];
  const lots: PlacedLot[] = [];
  const remnants: FabricResult['remnants'] = [];
  const violations: Violation[] = [];
  const parking: BlockParking[] = [];
  const massings: PlacedMassing[] = [];
  const gradient: BlockGradientOut[] = [];
  const walkways: FabricResult['walkways'] = [];
  const pr = q.principles;

  const lotBlockArea = q.blocks.filter((b) => b.program === 'lot_fabric').reduce((s, b) => s + polygonArea(b.polygon), 0);
  let lotJobs = q.blocks.filter((b) => b.program === 'lot_fabric');

  // Principles that reshape the blocks: mid-block connections, then cluster open space.
  if (pr?.midblock && lotJobs.length) {
    const m = pr.midblock;
    lotJobs = lotJobs.flatMap((j) => {
      const r = insertMidblockConnections({ blocks: [j.polygon], maxBlockLength: m.maxBlockLength, walkwayWidth: m.walkwayWidth });
      for (const w of r.walkways) walkways.push({ id: `W${walkways.length + 1}`, centreline: w.centreline, polygon: w.polygon });
      return r.blocks.map((poly) => ({ ...j, polygon: poly }));
    });
  }
  // Reserved open space (SPEC 22.6) comes out of the lot blocks first and is labelled as it was reserved.
  let reservedArea = 0;
  if (pr?.reserved?.length && lotJobs.length) {
    const res = pr.reserved.filter((r) => r.polygon.outer.length >= 3);
    const all = union(res.map((r) => r.polygon));
    const from = lotJobs;
    for (const r of res) {
      for (const part of intersection([r.polygon], from.map((j) => j.polygon))) {
        if (polygonArea(part) < 1e-6) continue;
        reservedArea += polygonArea(part);
        remnants.push({
          polygon: part, kind: 'block', use: r.use,
          reason: r.use === 'park' ? 'Park block reserved before the streets and lots (SPEC 22.6).' : 'Landscape block: common open space reserved by the cluster style.',
        });
      }
    }
    lotJobs = from.flatMap((j) => difference([j.polygon], all).filter((p) => polygonArea(p) > 1e-6).map((poly) => ({ ...j, polygon: poly })));
  }
  let openSpace: Polygon[] = [];
  if (pr?.cluster && lotJobs.length && pr.cluster.share * pr.siteArea > reservedArea) {
    const c = clusterOpenSpace({ blocks: lotJobs.map((j) => j.polygon), siteArea: pr.siteArea, targetShare: pr.cluster.share - reservedArea / pr.siteArea });
    openSpace = c.openSpace;
    const from = lotJobs;
    lotJobs = c.blocks.map((poly) => ({ ...parentOf(poly, from), polygon: poly }));
  }

  const network: NetLine[] = pr ? [...pr.streets, ...walkways.map((w) => ({ id: w.id, points: w.centreline, kind: 'walkway' as const }))] : [];
  const todOn = !!(pr?.tod && pr.station);
  if (pr?.tod && !pr.station) notes.push('Transit-oriented development is on, but no station is placed yet: every block takes the base mix.');

  // Lot blocks that share a binding are solved together, so the mix balances across them.
  const groups = new Map<string, BlockJob[]>();
  for (const b of lotJobs) groups.set(bindingKey(b.binding), [...(groups.get(bindingKey(b.binding)) ?? []), b]);
  if (groups.size && q.typologies.length === 0) notes.push('Add at least one typology to the mix to generate lots.');
  for (const jobs of q.typologies.length ? groups.values() : []) {
    const b = jobs[0]!.binding;
    const rules = loadCombined(b.presetIds);
    const resolveOptions = { settings: b.settings, overrides: b.overrides };
    if (!todOn) {
      const res: LotResult = generateLots({
        blocks: jobs.map((j) => j.polygon), row: q.row, typologies: q.typologies, mixBasis: q.mixBasis, rules, mode: b.mode,
        resolveOptions, startNumber: lots.length + 1, maxLotDepth: q.maxLotDepth, lotDepth: q.lotDepth, maxDepthRatio: q.maxDepthRatio,
        exclusions: q.exclusions, buildingKeepClear: q.buildingKeepClear, lotLineOverrides: q.lotLineOverrides,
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
      exclusions: q.exclusions, buildingKeepClear: q.buildingKeepClear, lotLineOverrides: q.lotLineOverrides,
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

  // Every park needs public access (SPEC 22.1): park blocks the lot fabric made, cluster open space and open space blocks.
  const publicWalkways = [...walkways.flatMap((w) => w.polygon), ...remnants.filter((r) => r.use === 'walkway').map((r) => r.polygon)];
  const parks: ParkParcel[] = [
    ...remnants.filter((r) => r.use === 'park').map((r, i) => ({ id: `park-${i + 1}`, polygon: r.polygon, label: `Park block ${i + 1}` })),
    ...openSpace.map((p, i) => ({ id: `open-${i + 1}`, polygon: p, label: `Open space ${i + 1}` })),
    ...q.blocks.filter((b) => b.program === 'open_space').map((b) => ({ id: b.id, polygon: b.polygon, label: b.name })),
  ];
  if (parks.length) {
    const rules = loadCombined((q.blocks[0] ?? lotJobs[0])?.binding.presetIds ?? []);
    violations.push(...checkParkAccess({ parks, publicRow: q.row, walkways: publicWalkways, accessWidth: DEFAULT_OPEN_SPACE_PARAMS.accessWidth, rules }));
  }

  const { mix, maxMixGap } = siteMix(lots, q.typologies, q.mixBasis);
  const apartmentUnits = massings.reduce((s, m) => s + m.units, 0);
  const units = lots.reduce((s, l) => s + l.units, 0) + apartmentUnits;
  const stalls = parking.reduce((s, p) => s + (p.layout?.metrics.stalls ?? 0), 0);
  return {
    lots, remnants, mix, maxMixGap,
    metrics: {
      lots: lots.length, units, lotBlockArea, lotArea: lots.reduce((s, l) => s + l.area, 0),
      unitsPerHa: lotBlockArea ? units / (lotBlockArea / 10000) : 0,
      relief: lots.filter((l) => l.status === 'relief').length,
    },
    parking, stalls,
    violations, notes,
    massings, walkways, openSpace,
    gradient: todOn ? gradient : null,
    principles: pr ? principleMetrics(q, pr, { lots, massings, lotJobs, openSpace, network, stalls, units, apartmentUnits }) : null,
  };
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

/** The principles a project's settings ask for, in the plain form the worker takes. */
export function buildPrinciples(doc: Doc, roads: RoadResult): PrinciplesRequest {
  const p = doc.principles;
  const ctx: MassingContext = {};
  if (p.massing.overlayHeight !== null) ctx.overlayHeight = p.massing.overlayHeight;
  if (p.massing.overlayStoreys !== null) ctx.overlayStoreys = p.massing.overlayStoreys;
  if (p.massing.labelDensity !== null) ctx.labelDensity = p.massing.labelDensity;
  if (p.massing.labelUnits !== null) ctx.labelUnits = p.massing.labelUnits;
  return {
    siteArea: roads.metrics.siteArea,
    streets: roads.roads.map((r) => ({ id: r.id, points: r.centreline, kind: 'street' as const })),
    midblock: p.midblock.on ? { maxBlockLength: p.midblock.maxBlockLength, walkwayWidth: p.midblock.walkwayWidth } : null,
    cluster: p.cluster.on ? { share: p.cluster.share } : null,
    reserved: (doc.openSpace ?? []).map((o) => ({ polygon: polygon(o.ring), use: o.use })),
    tod: p.tod.on ? { coreDistance: p.tod.coreDistance, edgeDistance: p.tod.edgeDistance, apartmentDistance: p.tod.apartmentDistance ?? undefined, coreMix: p.tod.coreMix, edgeMix: p.tod.edgeMix } : null,
    station: p.tod.station,
    massing: { design: { floorToFloor: p.massing.floorToFloor, efficiency: p.massing.efficiency, averageUnitArea: p.massing.averageUnitArea }, context: ctx },
    maxBlockLength: p.midblock.maxBlockLength,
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
