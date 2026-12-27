/**
 * Development yield for one scenario: units, floor area, density, population
 * and jobs, parking, amenity, parkland and an optional development charge
 * estimate, with a source on every number and a violation (the shape the
 * relief schedule uses) wherever a ruleset limit is broken. Pure function.
 *
 * Ruleset limits are read through rule ids (YieldRuleIds). The defaults match
 * the Toronto apartment ruleset and the Quick zoning form. A missing rule is
 * skipped and noted, never replaced by a number from code.
 */
import { check, resolveIfApplicable, type LoadedRuleset, type Requirement, type ResolveOptions, type Scope, type Violation } from '../rules/index.ts';
import { buildLandBudget, landBudgetMetrics, type LandBudget, type LandBudgetInput } from './landBudget.ts';
import { computeParkland, type ParklandInput, type ParklandResult } from './parkland.ts';
import { DENSITY_RULE } from './quickZoning.ts';
import { personsPerUnit, type PersonsPerUnitSource } from './ppu.ts';
import { providedSource, providedValue, sourceOfRequirement, toHa, type Metric, type Provided, type Source } from './types.ts';

export interface YieldRuleIds {
  fsiMax: string;
  coverageMax: string;
  /** Homes per hectare: by gross site area, by net developable area, and where the source does not say which. */
  densityMaxGrossUph: string;
  densityMaxNetUph: string;
  densityMaxUph: string;
  parkingPerUnit: string;
  visitorParkingPerUnit: string;
  amenityMin: string;
}

export const DEFAULT_YIELD_RULE_IDS: YieldRuleIds = {
  fsiMax: 'apartment.fsi.max',
  coverageMax: 'apartment.lot.coverage.max',
  densityMaxGrossUph: DENSITY_RULE.gross,
  densityMaxNetUph: DENSITY_RULE.net,
  densityMaxUph: DENSITY_RULE.unstated,
  parkingPerUnit: 'parking.required.perUnit.min',
  visitorParkingPerUnit: 'parking.visitor.perUnit.min',
  amenityMin: 'apartment.amenity.min',
};

export interface UnitMixRow {
  id: string;
  label: string;
  count: number;
  from?: 'user' | 'layout' | 'assumption';
  /** Category used for persons per unit, parking and development charges (e.g. "apartment-2plus-bed"). Defaults to the id. */
  category?: string;
  /** Average gross floor area per unit, m2, when the layout gives no total. User input. */
  gfaPerUnitM2?: number;
}

export interface JobsInput {
  total?: Provided;
  /** Jobs from floor area: gross floor area divided by a floor area per job the user enters. */
  byUse?: readonly { label: string; gfaM2: number; gfaPerJob: number }[];
}

export interface DensityTarget {
  rules: LoadedRuleset;
  ruleId: string;
  context?: Scope;
  /** gross: all site area. gross-less-constraints: gross less natural heritage and hazard lands (as Growth Plan 2.2.7.3 measures it). */
  basis?: 'gross' | 'gross-less-constraints';
}

export interface DevelopmentChargeTable {
  label: string;
  /** Where the user got the rates. Plot ships no rates. */
  citation?: string;
  /** Currency per unit, by unit category. */
  perUnit: Readonly<Record<string, number>>;
  perM2NonResidential?: number;
}

export interface YieldInput {
  id?: string;
  label?: string;
  land: LandBudget | LandBudgetInput;
  units: readonly UnitMixRow[];
  /** Measured or entered. */
  residentialGfaM2?: Provided;
  nonResidentialGfaM2?: Provided;
  buildingFootprintM2?: Provided;
  parkingProvided?: Provided;
  amenityProvidedM2?: Provided;
  jobs?: JobsInput;
  ppu?: PersonsPerUnitSource;
  /** Zoning and parking limits. */
  rules?: LoadedRuleset;
  ruleIds?: Partial<YieldRuleIds>;
  ruleContext?: Scope;
  resolveOptions?: ResolveOptions;
  densityTarget?: DensityTarget;
  /** Blocks whose homes are not decided: no total counts them, and the result says which it is short of. */
  undecided?: readonly { label: string; areaM2: number }[];
  /** Parkland: leave out the site and unit fields; they come from the land budget and the mix. */
  parkland?: Omit<ParklandInput, 'siteAreaM2' | 'residentialUnits' | 'residentialGfaM2' | 'nonResidentialGfaM2'>;
  dc?: DevelopmentChargeTable;
  /** Label every number as an estimate (quick yield). */
  estimate?: boolean;
}

export interface YieldResult {
  id: string;
  label: string;
  estimate: boolean;
  land: LandBudget;
  metrics: Metric[];
  /** Metric by key. */
  byKey: Readonly<Record<string, Metric>>;
  parkland: ParklandResult | null;
  violations: Violation[];
  notes: string[];
  /** What the totals leave out because it is not decided, in words. Absent where they are complete. */
  partial?: string;
}

const CEIL_TOL = 1e-9;

/** What totals leave out while the homes of some blocks are not decided. */
export function partialText(b: readonly { label: string; areaM2: number }[]): string {
  if (!b.length) return '';
  const ha = b.reduce((s, x) => s + x.areaM2, 0) / 10_000;
  return `Partial totals: the number of homes is not decided for ${b.map((x) => x.label).join(', ')} (${ha.toFixed(2)} ha). Homes, people, density, parking, parkland and traffic are for the rest of the plan and will be higher once it is.`;
}

export function computeYield(input: YieldInput): YieldResult {
  const id = input.id ?? 'yield';
  const land = 'lines' in input.land ? input.land : buildLandBudget(input.land);
  const ids: YieldRuleIds = { ...DEFAULT_YIELD_RULE_IDS, ...input.ruleIds };
  const partial = partialText(input.undecided ?? []), notes: string[] = [...(partial ? [partial] : []), ...land.warnings];
  const violations: Violation[] = [];
  const metrics: Metric[] = [...landBudgetMetrics(land)];
  const est = input.estimate ? ' (estimate)' : '';
  const m = (key: string, label: string, value: number | null, unit: Metric['unit'], source: Source, note?: string) => {
    metrics.push({ key, label: label + est, value, unit, source, ...(note ? { note } : {}) });
  };
  const derived = (...from: string[]): Source => ({ kind: 'derived', from });

  // Units.
  const totalUnits = input.units.reduce((s, r) => s + r.count, 0);
  for (const r of input.units) m(`units.${r.id}`, `Units: ${r.label}`, r.count, 'count', r.from === 'layout' ? { kind: 'layout' } : r.from === 'assumption' ? { kind: 'assumption', note: 'Computed from the quick-yield assumptions.' } : { kind: 'user' });
  m('units.total', 'Total units', totalUnits, 'count', input.units.every((r) => r.from === 'layout') && input.units.length ? { kind: 'layout' } : derived(...input.units.map((r) => `units.${r.id}`)));

  // Floor area.
  const rowGfa = input.units.map((r) => (r.gfaPerUnitM2 === undefined ? null : r.gfaPerUnitM2 * r.count));
  let resGfa: number | null = null;
  let resGfaSrc: Source = derived('units.total');
  if (input.residentialGfaM2 !== undefined) { resGfa = providedValue(input.residentialGfaM2)!; resGfaSrc = providedSource(input.residentialGfaM2); }
  else if (input.units.length && rowGfa.every((x) => x !== null)) { resGfa = rowGfa.reduce<number>((s, x) => s + (x ?? 0), 0); resGfaSrc = { kind: 'assumption', note: 'Unit count times the average floor area per unit entered for each type.' }; }
  else if (input.units.length) notes.push('Floor area needs a layout total or an average floor area for every unit type.');
  const nonResGfa = providedValue(input.nonResidentialGfaM2) ?? 0;
  for (const r of input.units) if (r.gfaPerUnitM2 !== undefined) m(`gfa.${r.id}`, `Floor area: ${r.label}`, r.gfaPerUnitM2 * r.count, 'm2', { kind: 'assumption', note: 'Unit count times average floor area per unit.' });
  m('gfa.residentialM2', 'Residential gross floor area', resGfa, 'm2', resGfaSrc);
  m('gfa.nonResidentialM2', 'Non-residential gross floor area', nonResGfa, 'm2', input.nonResidentialGfaM2 === undefined ? { kind: 'user' } : providedSource(input.nonResidentialGfaM2));
  const totalGfa = resGfa === null ? null : resGfa + nonResGfa;
  m('gfa.totalM2', 'Total gross floor area', totalGfa, 'm2', derived('gfa.residentialM2', 'gfa.nonResidentialM2'));

  const netDev = land.netDevelopableM2, gross = land.grossM2, netRes = land.netResidentialM2;
  m('fsi.netDevelopable', 'Floor space index on net developable area', totalGfa === null || netDev <= 0 ? null : totalGfa / netDev, 'ratio', derived('gfa.totalM2', 'land.netDevelopableM2'));
  m('fsi.gross', 'Floor space index on gross site area', totalGfa === null ? null : totalGfa / gross, 'ratio', derived('gfa.totalM2', 'land.grossM2'));
  const footprint = providedValue(input.buildingFootprintM2);
  m('coverage.percent', 'Lot coverage on net developable area', footprint === undefined || netDev <= 0 ? null : (footprint / netDev) * 100, 'percent',
    input.buildingFootprintM2 === undefined ? derived('land.netDevelopableM2') : providedSource(input.buildingFootprintM2));

  // Density.
  m('density.grossUph', 'Density, units per gross hectare', totalUnits / toHa(gross), 'uph', derived('units.total', 'land.grossM2'));
  m('density.netDevelopableUph', 'Density, units per net developable hectare', netDev > 0 ? totalUnits / toHa(netDev) : null, 'uph', derived('units.total', 'land.netDevelopableM2'));
  m('density.netResidentialUph', 'Density, units per net residential hectare', netRes > 0 ? totalUnits / toHa(netRes) : null, 'uph', derived('units.total', 'land.netResidentialM2'));

  // Population.
  let population: number | null = null;
  if (input.ppu && input.units.length) {
    let sum = 0, ok = true;
    for (const r of input.units) {
      const cat = r.category ?? r.id;
      const p = personsPerUnit(input.ppu, cat);
      if (!p) { ok = false; notes.push(`No persons per unit for '${cat}', so population is not computed.`); continue; }
      sum += p.value * r.count;
      m(`population.${r.id}`, `Population: ${r.label}`, p.value * r.count, 'persons', p.source, `${r.count} units x ${p.value} persons per unit`);
    }
    population = ok ? sum : null;
  } else if (!input.ppu) notes.push('No persons-per-unit source was given, so population is not computed.');
  m('population.total', 'Population', population, 'persons', input.ppu?.kind === 'ruleset' ? derived('population.*') : { kind: 'user' });

  // Jobs.
  let jobs: number | null = null;
  let jobsSrc: Source = { kind: 'user' };
  if (input.jobs?.total !== undefined) { jobs = providedValue(input.jobs.total)!; jobsSrc = providedSource(input.jobs.total); }
  else if (input.jobs?.byUse?.length) { jobs = input.jobs.byUse.reduce((s, u) => s + u.gfaM2 / u.gfaPerJob, 0); jobsSrc = { kind: 'assumption', note: 'Floor area divided by the floor area per job the user entered.' }; }
  m('jobs.total', 'Jobs', jobs, 'jobs', jobsSrc);
  const pj = population === null ? null : population + (jobs ?? 0);
  m('peopleAndJobs.total', 'People and jobs', pj, 'persons', derived('population.total', 'jobs.total'));
  m('peopleAndJobs.perGrossHa', 'People and jobs per gross hectare', pj === null ? null : pj / toHa(gross), 'perHa', derived('peopleAndJobs.total', 'land.grossM2'));
  const constraintM2 = land.areaOfKind('natural-heritage-hazard');
  const lessConstraints = gross - constraintM2;
  m('peopleAndJobs.perHaLessConstraints', 'People and jobs per hectare, gross less natural heritage and hazard lands', pj === null || lessConstraints <= 0 ? null : pj / toHa(lessConstraints), 'perHa', derived('peopleAndJobs.total', 'land.grossM2'));

  // Rules.
  const ctx: Scope = { units: totalUnits, ...input.ruleContext };
  const rule = (ruleId: string, extra: Scope = {}): Requirement | null => {
    if (!input.rules || !input.rules.rules.has(ruleId)) return null;
    try { return resolveIfApplicable(input.rules, ruleId, { ...ctx, ...extra }, input.resolveOptions); }
    catch (e) { notes.push(`Rule ${ruleId} was not evaluated: ${(e as Error).message}`); return null; }
  };
  const test = (req: Requirement | null, provided: number | null | undefined) => {
    if (!req || provided === null || provided === undefined) return;
    const v = check(req, provided, id);
    if (v) violations.push(v);
  };
  const limit = (key: string, label: string, req: Requirement | null, unit: Metric['unit']) => { if (req) m(key, label, req.value, unit, sourceOfRequirement(req)); };

  const fsiReq = rule(ids.fsiMax);
  limit('limit.fsiMax', 'Maximum floor space index', fsiReq, 'ratio');
  test(fsiReq, metrics.find((x) => x.key === 'fsi.netDevelopable')!.value);
  const covReq = rule(ids.coverageMax);
  limit('limit.coverageMaxPercent', 'Maximum lot coverage', covReq, 'percent');
  test(covReq, metrics.find((x) => x.key === 'coverage.percent')!.value);
  // Each limit is tested on the land it divides by. One that does not say is broken only where both measures are over it.
  const grossUph = metrics.find((x) => x.key === 'density.grossUph')!.value, netUph = metrics.find((x) => x.key === 'density.netDevelopableUph')!.value;
  const grossReq = rule(ids.densityMaxGrossUph), netReq = rule(ids.densityMaxNetUph), denReq = rule(ids.densityMaxUph);
  limit('limit.densityMaxGrossUph', 'Maximum density, units per gross hectare', grossReq, 'uph');
  test(grossReq, grossUph);
  limit('limit.densityMaxNetUph', 'Maximum density, units per net hectare', netReq, 'uph');
  test(netReq, netUph);
  limit('limit.densityMaxUph', 'Maximum density, units per hectare (gross or net not stated)', denReq, 'uph');
  test(denReq, grossUph);
  if (denReq && netUph !== null && netUph > denReq.value && !(grossUph! > denReq.value)) {
    notes.push(`The density limit of ${denReq.value} units per hectare does not say gross or net. This plan has ${grossUph!.toFixed(1)} per gross hectare, which meets it, and ${netUph.toFixed(1)} per net hectare, which does not. Set which one the by-law means under Quick zoning.`);
  }

  // Parking.
  if (input.rules && input.rules.rules.has(ids.parkingPerUnit)) {
    let need = 0, ok = true;
    for (const r of input.units) {
      const q = rule(ids.parkingPerUnit, { unitType: r.category ?? r.id, category: r.category ?? r.id });
      if (!q) { ok = false; notes.push(`No parking rate applies to '${r.category ?? r.id}'.`); continue; }
      need += q.value * r.count;
    }
    const vis = rule(ids.visitorParkingPerUnit);
    if (vis) need += vis.value * totalUnits;
    const sample = rule(ids.parkingPerUnit, { unitType: input.units[0]?.category ?? input.units[0]?.id ?? '', category: input.units[0]?.category ?? input.units[0]?.id ?? '' });
    const required = ok ? Math.ceil(need - CEIL_TOL) : null;
    m('parking.required', 'Parking spaces required', required, 'count', sample ? sourceOfRequirement(sample) : { kind: 'user' }, 'Rounded up to whole spaces.');
    if (input.parkingProvided !== undefined) {
      const pv = providedValue(input.parkingProvided)!;
      m('parking.provided', 'Parking spaces provided', pv, 'count', providedSource(input.parkingProvided));
      if (required !== null && sample) { const v = check({ ...sample, value: required }, pv, id); if (v) violations.push(v); }
    }
  } else if (input.parkingProvided !== undefined) {
    m('parking.provided', 'Parking spaces provided', providedValue(input.parkingProvided)!, 'count', providedSource(input.parkingProvided));
    notes.push('The ruleset has no parking rate (Toronto Table 200.5.10.1 is not transcribed yet), so required parking is not computed.');
  }

  // Amenity area.
  const amenReq = rule(ids.amenityMin);
  if (amenReq) {
    m('amenity.requiredM2', 'Amenity space required', amenReq.value, 'm2', sourceOfRequirement(amenReq));
    if (input.amenityProvidedM2 !== undefined) {
      const av = providedValue(input.amenityProvidedM2)!;
      m('amenity.providedM2', 'Amenity space provided', av, 'm2', providedSource(input.amenityProvidedM2));
      test(amenReq, av);
    }
  }

  // Density target (people and jobs per hectare).
  let parkland: ParklandResult | null = null;
  if (input.densityTarget) {
    const t = input.densityTarget;
    const req = resolveIfApplicable(t.rules, t.ruleId, t.context ?? {}, input.resolveOptions);
    if (req) {
      const basis = t.basis ?? 'gross-less-constraints';
      const provided = metrics.find((x) => x.key === (basis === 'gross' ? 'peopleAndJobs.perGrossHa' : 'peopleAndJobs.perHaLessConstraints'))!.value;
      m('target.peopleAndJobsPerHa', 'Density target, people and jobs per hectare', req.value, 'perHa', sourceOfRequirement(req), 'Targets are set over a whole planning area, not one site. Treat this as a comparison.');
      if (provided !== null) {
        m('target.deltaPerHa', 'People and jobs per hectare above (+) or below (-) the target', provided - req.value, 'perHa', derived('target.peopleAndJobsPerHa'));
        // Homes still to come can only add, so falling short proves nothing until they are decided.
        if (partial && provided < req.value) notes.push('The density target is not tested: homes are not decided for part of the plan.'); else test(req, provided);
      }
    }
  }

  // Parkland.
  if (input.parkland) {
    parkland = computeParkland({
      ...input.parkland,
      siteAreaM2: gross,
      residentialUnits: totalUnits,
      residentialGfaM2: resGfa ?? undefined,
      nonResidentialGfaM2: nonResGfa || undefined,
    });
    metrics.push(...parkland.metrics);
    notes.push(...parkland.notes);
    const parks = land.areaOfKind('park');
    m('parkland.providedM2', 'Park land in the land budget', parks, 'm2', { kind: 'derived', from: ['land.line.takeout.*.park'] });
    if (parkland.governingRequirement && parkland.landM2 > 0 && !parkland.exempt) {
      const v = check({ ...parkland.governingRequirement, ruleId: `parkland.required (${parkland.governingRequirement.ruleId})`, unit: 'm2', comparator: 'min', value: parkland.landM2 }, parks, id);
      if (v) violations.push(v);
    }
  }

  // Development charges (user rates only).
  if (input.dc) {
    let sum = 0;
    const missing: string[] = [];
    for (const r of input.units) {
      const rate = input.dc.perUnit[r.category ?? r.id];
      if (rate === undefined) { missing.push(r.category ?? r.id); continue; }
      sum += rate * r.count;
    }
    if (input.dc.perM2NonResidential !== undefined) sum += input.dc.perM2NonResidential * nonResGfa;
    m('dc.estimate', 'Development charges estimate', missing.length ? null : sum, 'currency',
      { kind: 'user' }, `Rates entered by the user (${input.dc.label}${input.dc.citation ? `; ${input.dc.citation}` : ''}). Indexing, exemptions, credits and phasing are not modelled.`);
    if (missing.length) notes.push(`No development charge rate for: ${missing.join(', ')}.`);
  }

  const byKey: Record<string, Metric> = {};
  for (const x of metrics) byKey[x.key] = x;
  return { id, label: input.label ?? id, estimate: !!input.estimate, land, metrics, byKey, parkland, violations, notes, ...(partial ? { partial } : {}) };
}
