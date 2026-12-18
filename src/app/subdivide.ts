/**
 * Pure compute for Subdivision mode: roads, then lots and parking per block.
 * Runs inside the worker; kept free of browser APIs so tests can call it.
 */
import { lotMeasures, type Measures } from '../core/scenarios.ts';
import { polygonArea, type Polygon } from '../geometry/index.ts';
import { generateLots, type Lot, type LotResult, type MixBasis, type MixRow, type Typology } from '../generators/lots/index.ts';
import { generateParking } from '../generators/parking/index.ts';
import type { ParkingLayout, ParkingParams } from '../generators/parking/types.ts';
import { generateRoads, type RoadResult } from '../generators/roads/index.ts';
import type { ProgramKind } from '../core/zones.ts';
import type { ComplianceMode, OverrideLayer, Violation } from '../rules/index.ts';
import { DEFAULTS } from './defaults.ts';
import { bindingFor, siteGeometry, syncBlocks, type Doc } from './docmodel.ts';
import { toParkingParams } from './params.ts';
import { loadCombined } from './rulesets.ts';

/** What a zone runs with: the ruleset, option choices, override layers and mode. */
export interface Binding {
  presetIds: string[];
  settings: Record<string, string>;
  overrides: OverrideLayer[];
  mode: ComplianceMode;
}

export interface RoadsRequest {
  site: Polygon;
  streets: { id: string; roadClass: string; points: { x: number; y: number }[] }[];
  binding: Binding;
  minBlockArea: number;
}

export function computeRoads(q: RoadsRequest): RoadResult {
  const rules = loadCombined(q.binding.presetIds);
  return generateRoads({
    site: q.site,
    centrelines: q.streets,
    rules,
    resolveOptions: { settings: q.binding.settings, overrides: q.binding.overrides },
    minBlockArea: q.minBlockArea,
  });
}

export interface BlockJob {
  id: string;
  name: string;
  polygon: Polygon;
  program: ProgramKind | undefined;
  binding: Binding;
}

export interface FabricRequest {
  blocks: BlockJob[];
  row: Polygon[];
  typologies: Typology[];
  mixBasis: MixBasis;
  parkingParams: ParkingParams;
  /** Design choice: deepest lot from a street (m); omit for no limit. */
  maxLotDepth?: number;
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
  remnants: { polygon: Polygon; reason: string }[];
  mix: MixRow[];
  maxMixGap: number;
  metrics: { lots: number; units: number; lotBlockArea: number; lotArea: number; unitsPerHa: number; relief: number };
  parking: BlockParking[];
  stalls: number;
  violations: Violation[];
  notes: string[];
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

export function computeFabric(q: FabricRequest): FabricResult {
  const notes: string[] = [];
  const lots: PlacedLot[] = [];
  const remnants: FabricResult['remnants'] = [];
  const violations: Violation[] = [];
  const parking: BlockParking[] = [];

  // Lot blocks that share a binding are solved together, so the mix balances across them.
  const groups = new Map<string, BlockJob[]>();
  for (const b of q.blocks) if (b.program === 'lot_fabric') groups.set(bindingKey(b.binding), [...(groups.get(bindingKey(b.binding)) ?? []), b]);
  if (groups.size && q.typologies.length === 0) notes.push('Add at least one typology to the mix to generate lots.');
  for (const jobs of q.typologies.length ? groups.values() : []) {
    const b = jobs[0]!.binding;
    const res: LotResult = generateLots({
      blocks: jobs.map((j) => j.polygon),
      row: q.row,
      typologies: q.typologies,
      mixBasis: q.mixBasis,
      rules: loadCombined(b.presetIds),
      mode: b.mode,
      resolveOptions: { settings: b.settings, overrides: b.overrides },
      startNumber: lots.length + 1,
      maxLotDepth: q.maxLotDepth,
    });
    for (const l of res.lots) lots.push({ ...l, blockId: jobs[l.block - 1]!.id });
    remnants.push(...res.remnants);
    violations.push(...res.violations);
    for (const n of res.notes) if (!notes.includes(n)) notes.push(n);
  }

  for (const j of q.blocks) {
    if (j.program !== 'surface_parking') continue;
    const rules = loadCombined(j.binding.presetIds);
    try {
      const r = generateParking({ boundary: j.polygon, rules, params: q.parkingParams, mode: j.binding.mode, resolveOptions: { settings: j.binding.settings, overrides: j.binding.overrides }, geometryRef: j.id });
      const best = r.options[0] ?? null;
      parking.push({ blockId: j.id, name: j.name, layout: best, violations: best?.violations ?? [], notes: best ? best.notes : ['No parking layout fits this block with these settings.'] });
      if (best) violations.push(...best.violations);
    } catch (e) {
      parking.push({ blockId: j.id, name: j.name, layout: null, violations: [], notes: [e instanceof Error ? e.message : 'The parking generator failed.'] });
    }
  }

  const { mix, maxMixGap } = siteMix(lots, q.typologies, q.mixBasis);
  const lotBlockArea = q.blocks.filter((b) => b.program === 'lot_fabric').reduce((s, b) => s + polygonArea(b.polygon), 0);
  const units = lots.reduce((s, l) => s + l.units, 0);
  return {
    lots, remnants, mix, maxMixGap,
    metrics: {
      lots: lots.length, units, lotBlockArea, lotArea: lots.reduce((s, l) => s + l.area, 0),
      unitsPerHa: lotBlockArea ? units / (lotBlockArea / 10000) : 0,
      relief: lots.filter((l) => l.status === 'relief').length,
    },
    parking, stalls: parking.reduce((s, p) => s + (p.layout?.metrics.stalls ?? 0), 0),
    violations, notes,
  };
}

/** Run a whole saved project (roads, then lots and parking) and return its measures for comparison. */
export function computeScenario(doc: Doc): Measures {
  if (doc.boundary.length < 3) return {};
  const roads = computeRoads({
    site: siteGeometry(doc.boundary),
    streets: doc.streets,
    binding: bindingFor(doc, doc.zones.id),
    minBlockArea: DEFAULTS.minBlockArea,
  });
  const zones = syncBlocks(doc.zones, doc.boundary, roads.blocks);
  const d = { ...doc, zones };
  const blocks: BlockJob[] = zones.children.filter((c) => c.kind === 'block').map((n) => ({
    id: n.id, name: n.name, polygon: n.geometry, program: n.program?.kind, binding: bindingFor(d, n.id),
  }));
  const fabric = computeFabric({
    blocks: blocks.filter((b) => b.program === 'lot_fabric' || b.program === 'surface_parking'),
    row: roads.row,
    typologies: doc.lotMix.typologies,
    mixBasis: doc.lotMix.mixBasis,
    parkingParams: toParkingParams(doc.params),
    maxLotDepth: doc.maxLotDepth ?? undefined,
  });
  return {
    ...lotMeasures(fabric),
    'road area (m2)': roads.metrics.roadArea,
    'block area (m2)': roads.metrics.blockArea,
    'parking stalls': fabric.stalls,
  };
}
