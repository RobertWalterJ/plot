/**
 * Yield for the app: the land budget and yield of the current layout, the
 * Quick yield form turned into a range, Quick zoning turned into a ruleset,
 * and "why this number" cards for yield metrics. Pure; the Yield card renders
 * what these return. Standards come from rulesets through src/yield.
 */
import { HOME_USES, LATER_USES } from './brief.ts';
import { polygonArea, totalArea, type Polygon } from '../geometry/index.ts';
import type { Ruleset } from '../rules/index.ts';
import {
  QUICK_ZONING_STANDARDS, TAKEOUT_LABELS, computeYield, densityTargetRules, describeSource, planningActS42, planningActSubdivision, quickYield, quickZoningFromRuleset,
  quickZoningRuleset, torontoParkland, torontoPpuRules, type Metric, type QuickYieldResult, type QuickZoningForm, type TakeoutInput, type UnitMixRow, type YieldInput, type YieldResult,
} from '../yield/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { Doc } from './docmodel.ts';
import { defaultPresetIds, planTypes } from './docmodel.ts';
import { mergeRulesets, problemsOf } from './customRulesets.ts';
import { fmt } from './gradingReport.ts';
import { loadCombined, presetJson } from './rulesets.ts';
import type { FabricResult } from './subdivide.ts';
import { landHoldings, type Holding } from '../principles/landHoldings.ts';
import { landPlanOf } from './landAccount.ts';
import type { Why } from './why.ts';
import type { YieldSettings } from './yieldModel.ts';

/** Density targets the person can compare with: a rule id, its context and how the area is counted. */
export const DENSITY_TARGETS: readonly { id: string; label: string; ruleId: string; context?: Record<string, string>; basis: 'gross' | 'gross-less-constraints' }[] = [
  { id: 'pps2024', label: 'Provincial Planning Statement 2024, designated growth areas', ruleId: 'density.target.pps2024.designatedGrowthAreas.peopleAndJobsPerGrossHa', basis: 'gross' },
  { id: 'gp-greenfield-50', label: 'Growth Plan, designated greenfield area (regions)', ruleId: 'density.target.growthPlan.designatedGreenfield.peopleAndJobsPerHa', context: { municipalityGroup: 'regions-50' }, basis: 'gross-less-constraints' },
  { id: 'gp-mtsa-subway', label: 'Growth Plan, major transit station area (subway)', ruleId: 'density.target.growthPlan.mtsa.peopleAndJobsPerHa', context: { transit: 'subway' }, basis: 'gross-less-constraints' },
  { id: 'gp-mtsa-lrt', label: 'Growth Plan, major transit station area (LRT or BRT)', ruleId: 'density.target.growthPlan.mtsa.peopleAndJobsPerHa', context: { transit: 'lrt-brt' }, basis: 'gross-less-constraints' },
  { id: 'gp-mtsa-go', label: 'Growth Plan, major transit station area (GO rail)', ruleId: 'density.target.growthPlan.mtsa.peopleAndJobsPerHa', context: { transit: 'go-rail' }, basis: 'gross-less-constraints' },
];

/** Persons-per-unit category for each housing kind. A mapping to the ruleset's own categories, not a number. */
export const PPU_CATEGORY: Record<string, string> = { detached: 'single-semi', 'semi-detached': 'single-semi', townhouse: 'multiple-2plus-bed', apartment: 'apartment-2plus-bed' };

const densityTarget = (id: string): YieldInput['densityTarget'] => {
  const t = DENSITY_TARGETS.find((x) => x.id === id);
  return t ? { rules: densityTargetRules(), ruleId: t.ruleId, context: t.context, basis: t.basis } : undefined;
};

/** The parkland the person's brief asks for (m2), or 0 where it gives no size. */
export const parkAsked = (brief: Doc['brief']): number => brief.filter((b) => b.use === 'park' && (b.least ?? b.area)).reduce((n, b) => n + (b.least ?? b.area)! * b.count, 0);
export const parklandFor = (s: Pick<YieldSettings, 'parkland'>, roadM2: number): NonNullable<YieldInput['parkland']> => ({
  path: s.parkland.path,
  statute: s.parkland.path === 'subdivision' ? planningActSubdivision() : planningActS42(),
  ...(s.parkland.policy === 'toronto' ? { municipal: torontoParkland() } : {}),
  alternativeRateApplies: s.parkland.alternativeRate,
  ...(s.parkland.landValuePerHa !== null ? { landValuePerHa: s.parkland.landValuePerHa } : {}),
  roadConveyanceM2: roadM2,
});

const sumArea = (ps: readonly Polygon[]) => ps.reduce((s, p) => s + polygonArea(p), 0);

/** Blocks whose number of homes is not decided, with their land. */
export const undecidedHomes = (fabric: Pick<FabricResult, 'placed'>): { label: string; areaM2: number }[] => (fabric.placed ?? []).filter((b) => b.homesOpen || LATER_USES.includes(b.use)).map((b) => ({ label: b.label, areaM2: polygonArea(b.polygon) }));

/**
 * The land set aside for homes: lots, apartment blocks, and every planned block whose use holds homes. What a block is for
 * decides this, never whether a building was drawn on it. `open` is the part whose homes are not known: it is in no density.
 */
export function residentialLand(fabric: Pick<FabricResult, 'lots' | 'massings' | 'placed'>): { lots: number; blocks: number; open: number } {
  const apartments = new Map(fabric.massings.map((m) => [m.blockId, m.polygon])), of = (fabric.placed ?? []).filter(holdsHomes);
  return { lots: fabric.lots.reduce((a, l) => a + l.area, 0), blocks: sumArea([...apartments.values(), ...of.filter((b) => !b.homesOpen).map((b) => b.polygon)]), open: sumArea(of.filter((b) => b.homesOpen).map((b) => b.polygon)) };
}
const holdsHomes = (b: { use: string; homes: number }): boolean => (HOME_USES as readonly string[]).includes(b.use) || b.homes > 0;

/** Where a block's homes come from: a number the person gave, the buildings drawn on it, an estimate from its size, or not known. */
export type HomesFrom = 'given' | 'drawn' | 'estimate' | 'not set';
export interface HomesLine { id: string; label: string; areaM2: number; homes: number | null; from: HomesFrom | 'lots' }
/** Every piece of land that holds homes, with its homes and where the number comes from. Its parts add up to `homesOf`. */
export function homesLedger(fabric: Pick<FabricResult, 'lots' | 'massings' | 'placed'>): HomesLine[] {
  const lots = fabric.lots.length ? [{ id: 'lots', label: 'Lots', areaM2: fabric.lots.reduce((a, l) => a + l.area, 0), homes: fabric.lots.reduce((n, l) => n + l.units, 0), from: 'lots' as const }] : [];
  const flats = [...new Set(fabric.massings.map((m) => m.blockId))].map((id): HomesLine => { const of = fabric.massings.filter((m) => m.blockId === id); return { id, label: 'Apartments', areaM2: polygonArea(of[0]!.polygon), homes: of.reduce((n, m) => n + m.units, 0), from: 'drawn' }; });
  return [...lots, ...flats, ...(fabric.placed ?? []).filter(holdsHomes).map((b): HomesLine => ({ id: b.id, label: b.label, areaM2: polygonArea(b.polygon), homes: b.homesOpen ? null : b.homes, from: b.homesOpen ? 'not set' : b.plan || b.town || b.flats ? 'drawn' : b.estimated ? 'estimate' : 'given' }))];
}

export interface HomesFigures { units: number; onLots: number; apartments: number; inBlocks: number; netHa: number; /** Land for homes whose number is not known (ha), in no net density. */ openHa: number; net: number; gross: number | null }
/**
 * The plan's homes and both densities, the same wherever they are shown (SPEC 24.1, 26.2). Net is over the lots and the
 * blocks for homes whose number is known; gross is over the whole site. Streets, parks, ponds and land with no lot are in gross only.
 */
export function homesOf(fabric: Pick<FabricResult, 'lots' | 'massings' | 'placed'>, siteM2: number | null): HomesFigures {
  const onLots = fabric.lots.reduce((s, l) => s + l.units, 0), apartments = fabric.massings.reduce((s, m) => s + m.units, 0), inBlocks = (fabric.placed ?? []).reduce((s, b) => s + b.homes, 0);
  const units = onLots + apartments + inBlocks, land = residentialLand(fabric), netHa = (land.lots + land.blocks) / 10000;
  return { units, onLots, apartments, inBlocks, netHa, openHa: land.open / 10000, net: netHa > 0 ? units / netHa : 0, gross: siteM2 ? units / (siteM2 / 10000) : null };
}

/** The yield of the layout as it stands: land budget from the generated blocks, units from the lots and apartments. Null with no lots or apartments. */
export function yieldFromLayout(doc: Doc, roads: Pick<RoadResult, 'row' | 'remnants' | 'excluded'>, fabric: FabricResult): YieldResult | null {
  // Blocks placed for the block list add their homes, shops and land.
  const placed = fabric.placed ?? [], homeBlocks = placed.filter((b) => holdsHomes(b) && b.homes > 0), shopFloor = placed.reduce((s, b) => s + b.floor, 0);
  const other = placed.filter((b) => (!holdsHomes(b) || b.homesOpen) && b.use !== 'park' && b.use !== 'stormwater');
  if (doc.boundary.length < 3 || fabric.metrics.units + homeBlocks.length === 0) return null;
  const s = doc.yield;
  const gross = polygonArea({ outer: doc.boundary, holes: [] });
  // The land of the budget is the land of the schedule and the statistics (landHoldings.ts), sorted here by what the budget takes out.
  const held = landHoldings(landPlanOf(doc, roads, fabric)), area = (of: (h: Holding) => boolean) => held.reduce((n, h) => n + (of(h) ? polygonArea(h.polygon) : 0), 0);
  const takeouts: TakeoutInput[] = [], take = (kind: TakeoutInput['kind'], value: number, ref: string, label?: string) => { if (value > 0) takeouts.push({ kind, ...(label ? { label } : {}), area: { value, from: 'layout', ref } }); };
  const rowArea = area((h) => h.class === 'streets' || h.class === 'lanes');
  take('row', rowArea, fabric.lanes.length ? 'rights-of-way and lanes' : 'rights-of-way');
  take('walkway', area((h) => h.class === 'walkways'), 'mid-block walkways');
  // Park blocks the street layout reserved or the lot fabric laid out count as park land (parkland audit); landscape
  // strips, walkways and conservation blocks do not.
  take('park', area((h) => h.use === 'park' || h.use === 'open_space' || h.from === 'openSpace'), 'open space and park blocks');
  take('stormwater', area((h) => h.use === 'stormwater' || h.use === 'swm_facility'), 'stormwater blocks');
  // Conveyed land, limit areas and through-ways are in no block, so no home can stand on them.
  take('other', area((h) => h.class === 'survey'), 'survey', 'Land left out by the survey');
  for (const t of s.takeouts) takeouts.push({ kind: t.kind, percentOfGross: t.percent });

  const parkingArea = area((h) => h.use === 'surface_parking');
  const land = residentialLand(fabric), residential = land.lots + land.blocks;

  const typ = new Map(planTypes(doc).map((t) => [t.id, t]));
  const rows: UnitMixRow[] = [];
  for (const m of fabric.mix) {
    if (m.units <= 0) continue;
    const t = typ.get(m.typology);
    const kind = t?.kind ?? 'detached';
    rows.push({ id: m.typology, label: t?.label ?? m.typology, count: m.units, from: 'layout', category: PPU_CATEGORY[kind] ?? PPU_CATEGORY.detached, gfaPerUnitM2: s.gfaPerUnit[kind] ?? s.gfaPerUnit.detached });
  }
  const aptUnits = fabric.massings.reduce((a, m) => a + m.units, 0);
  if (aptUnits > 0) rows.push({ id: 'apartment', label: 'Apartments', count: aptUnits, from: 'layout', category: PPU_CATEGORY.apartment, gfaPerUnitM2: fabric.massings.reduce((a, m) => a + m.gfa, 0) / aptUnits });
  for (const b of homeBlocks) {
    const upper = b.plan && b.estimated ? b.plan.buildings.reduce((s, x) => s + x.homes, 0) : null;
    rows.push({ id: `block:${b.id}`, label: `${b.label} block`, count: b.homes, from: 'layout', category: PPU_CATEGORY[b.use.endsWith('townhouse') ? 'townhouse' : 'apartment'], gfaPerUnitM2: upper !== null ? upper / b.homes : s.gfaPerUnit[b.use.endsWith('townhouse') ? 'townhouse' : 'apartment'] ?? s.gfaPerUnit.detached });
  }
  const rules = (() => { try { return loadCombined(defaultPresetIds(doc)); } catch { return undefined; } })();
  const m = doc.principles.massing;
  return computeYield({
    id: 'layout', label: 'Current layout',
    land: { gross: { value: gross, from: 'layout', ref: 'site boundary' }, takeouts, nonResidentialBlocks: [...(parkingArea > 0 ? [{ label: 'Parking blocks', area: { value: parkingArea, from: 'layout' as const, ref: 'parking blocks' } }] : []), ...other.map((b) => ({ label: `${b.label} block${b.homesOpen ? ', homes not set' : ''}`, area: { value: polygonArea(b.polygon), from: 'layout' as const, ref: 'block list' } }))], residentialArea: { value: residential, from: 'layout', ref: 'lots and apartment blocks' } },
    units: rows,
    ...(shopFloor > 0 ? { nonResidentialGfaM2: { value: shopFloor, from: 'layout' as const, ref: 'shop floor in the block list' } } : {}),
    ppu: { kind: 'ruleset', rules: torontoPpuRules() },
    rules,
    ruleContext: { labelDensity: m.labelDensity ?? 0, labelUnits: m.labelUnits ?? 0, overlayHeight: m.overlayHeight ?? 0, overlayStoreys: m.overlayStoreys ?? 0 },
    ...(s.jobs !== null ? { jobs: { total: s.jobs } } : {}),
    ...(fabric.parking.length ? { parkingProvided: { value: fabric.stalls, from: 'layout' as const, ref: 'parking blocks' } } : {}),
    densityTarget: densityTarget(s.densityTarget), undecided: undecidedHomes(fabric),
    parkland: parklandFor(s, rowArea),
  });
}

/** The Quick yield form as a range. Throws with a plain message when the form is not usable. */
export function quickYieldFromForm(doc: Pick<Doc, 'boundary' | 'yield'>): QuickYieldResult {
  const s = doc.yield, q = s.quick;
  const site = doc.boundary.length >= 3 ? polygonArea({ outer: doc.boundary, holes: [] }) : 0;
  const parcel = q.areaM2 ?? site;
  if (!(parcel > 0)) throw new Error('Enter a parcel area, or draw the site.');
  if (!q.mix.some((t) => t.share > 0)) throw new Error('Give at least one unit type a share above zero.');
  const mix = q.mix.filter((t) => t.share > 0).map((t) => ({ id: t.id, label: t.label, category: t.category, share: t.share, ...(q.method === 'lots' ? { lotAreaM2: t.lotArea } : {}) }));
  return quickYield({
    id: 'quick', label: 'Quick yield', parcelAreaM2: parcel,
    takeouts: [{ kind: 'other', label: 'Takeouts (roads, parks, stormwater)', percent: q.takeoutPercent }],
    mix,
    method: q.method === 'density' ? { kind: 'density', netUph: q.density } : q.method === 'fsi' ? { kind: 'fsi', fsi: q.fsi, efficiency: q.efficiency, avgUnitM2: q.unitArea } : { kind: 'lots' },
    ...(s.jobs !== null ? { jobs: { min: s.jobs, likely: s.jobs, max: s.jobs } } : {}),
    base: { ppu: { kind: 'ruleset', rules: torontoPpuRules() }, densityTarget: densityTarget(s.densityTarget), parkland: parklandFor(s, 0) },
  });
}

// ---- display ------------------------------------------------------------------------------------

export function fmtMetric(m: Pick<Metric, 'value' | 'unit'>): string {
  const v = m.value;
  if (v === null || !Number.isFinite(v)) return 'n/a';
  switch (m.unit) {
    case 'm2': return `${fmt.n0(v)} m\u00b2`;
    case 'ha': return `${fmt.n2(v)} ha`;
    case 'count': return fmt.n0(v);
    case 'persons': return fmt.n0(v);
    case 'jobs': return fmt.n0(v);
    case 'ratio': return fmt.n2(v);
    case 'percent': return `${fmt.n1(v)}%`;
    case 'uph': return `${fmt.n1(v)} u/ha`;
    case 'perHa': return `${fmt.n1(v)} per ha`;
    case 'currency': return `$${fmt.n0(v)}`;
    default: return fmt.n2(v);
  }
}

export interface MetricGroup { id: string; title: string; metrics: Metric[] }

/** Yield metrics grouped by topic, in reading order. Per-line land rows and per-type rows stay out of the groups. */
export function groupMetrics(r: YieldResult): MetricGroup[] {
  const take = (keys: string[]) => keys.map((k) => r.byKey[k]).filter((m): m is Metric => !!m);
  const startsWith = (p: string) => r.metrics.filter((m) => m.key.startsWith(p) && !m.key.startsWith('land.line.'));
  const groups: MetricGroup[] = [
    { id: 'density', title: 'Density', metrics: take(['units.total', 'density.grossUph', 'density.netDevelopableUph', 'density.netResidentialUph', 'fsi.netDevelopable', 'gfa.totalM2', 'coverage.percent']) },
    { id: 'people', title: 'People and jobs', metrics: take(['population.total', 'jobs.total', 'peopleAndJobs.total', 'peopleAndJobs.perGrossHa', 'peopleAndJobs.perHaLessConstraints', 'target.peopleAndJobsPerHa', 'target.deltaPerHa']) },
    { id: 'parkland', title: 'Parkland', metrics: startsWith('parkland.').filter((m) => m.value !== null) },
    { id: 'parking', title: 'Parking and amenity', metrics: take(['parking.required', 'parking.provided', 'amenity.requiredM2', 'amenity.providedM2']) },
    { id: 'limits', title: 'Limits from the by-law', metrics: startsWith('limit.') },
    { id: 'dc', title: 'Development charges', metrics: take(['dc.estimate']) },
  ];
  return groups.filter((g) => g.metrics.length > 0);
}

const labelOf = (r: YieldResult, key: string) => r.byKey[key]?.label ?? key;

/** A Why card for one yield metric: the result, the inputs that made it, and where each came from. */
export function whyMetric(m: Metric, r: YieldResult): Why {
  const src = m.source;
  const inputs = src.kind === 'derived' ? src.from.map((k) => (k.endsWith('*') ? k : `${labelOf(r, k)} = ${r.byKey[k] ? fmtMetric(r.byKey[k]!) : 'n/a'}`)) : [];
  const formula: string[] = [];
  if (src.kind === 'derived') formula.push(`${m.label} is worked out from:`, ...inputs, ...(src.note ? [src.note] : []));
  else if (src.kind === 'assumption') formula.push(src.note);
  else if (src.kind === 'user') formula.push('Entered by you.');
  else if (src.kind === 'layout') formula.push(src.ref ? `Measured from the layout (${src.ref}).` : 'Measured from the layout.');
  else formula.push(`Value of rule ${src.ruleId}.`);
  if (m.note) formula.push(m.note);
  const base: Why = { title: m.label, result: `${fmtMetric(m)}. ${describeSource(src)}`, formula };
  if (src.kind !== 'ruleset') return { ...base, ...(r.estimate ? { citation: 'An estimate, not a layout.' } : {}) };
  return { ...base, excerpt: src.citation.text, citation: `${src.citation.document}, ${src.citation.clause}`, status: src.status, ruleset: `rule ${src.ruleId}${src.overriddenBy ? `, overridden by ${src.overriddenBy}` : ''}` };
}

// ---- CSV ----------------------------------------------------------------------------------------

const cell = (v: string | number | null): string => { const s = v === null ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** The Quick yield range as CSV: each headline figure at the low, likely and high case, labelled an estimate. */
export function quickYieldCsv(r: QuickYieldResult, digits = 2): string {
  const f = (v: number | null) => (v === null || !Number.isFinite(v) ? '' : String(Number(v.toFixed(digits))));
  const rows = [['key', 'label', 'low', 'likely', 'high', 'note'], ...Object.entries(r.range).map(([k, v]) => [k, r.cases.likely.byKey[k]?.label ?? k, f(v.low), f(v.likely), f(v.high), 'estimate']), ...r.assumptions.map((a) => ['assumption', a, '', '', '', ''])];
  return rows.map((x) => x.map(cell).join(',')).join('\r\n') + '\r\n';
}

export { TAKEOUT_LABELS };

// ---- Quick zoning -------------------------------------------------------------------------------

/** The form filled from the active by-law, so the person edits what is in force instead of starting blank. */
export function quickZoningDefaults(doc: Pick<Doc, 'zoningId'>): QuickZoningForm {
  try { return quickZoningFromRuleset(loadCombined([doc.zoningId]), 'My zoning'); } catch { return { name: 'My zoning' }; }
}

export interface QuickZoningBuild { ruleset: Ruleset | null; problems: string[] }

/**
 * The active by-law with the standards the form fills in replaced by the
 * person's values, each a user-entered rule with a "User input" citation. A
 * blank field keeps the by-law's own rule (type 0 for no minimum). Everything
 * else in the base by-law (parking dimensions, other lot rules) stays, so the
 * generators keep working.
 */
export function buildQuickZoning(doc: Pick<Doc, 'zoningId'>, form: QuickZoningForm, id = 'custom/quick-zoning'): QuickZoningBuild {
  if (!form.name.trim()) return { ruleset: null, problems: ['Give the zoning a name.'] };
  let quick: Ruleset;
  try { quick = quickZoningRuleset({ ...form, name: form.name.trim() }, id); } catch (e) { return { ruleset: null, problems: [e instanceof Error ? e.message : 'The values could not be read.'] }; }
  const base = mergeRulesets(presetJson(doc.zoningId) as Ruleset[]);
  const replaced = new Set(QUICK_ZONING_STANDARDS.filter((s) => form[s.field] !== undefined).flatMap((s) => s.ruleIds));
  const merged: Ruleset = {
    ...base, id, name: form.name.trim(), jurisdiction: quick.jurisdiction, document: quick.document, sourceVersion: 'User entered', custom: true,
    review: `Started from '${base.id}'. The standards in the Quick zoning form are the user's own; everything else is still the original, as transcribed.`,
    rules: [...base.rules.filter((r) => !replaced.has(r.id)), ...quick.rules],
  };
  delete merged.sourceUrl;
  const problems = problemsOf(merged);
  return { ruleset: problems.length ? null : merged, problems };
}
