/**
 * "Quick zoning": the dozen standards most yield tests need, entered as a
 * plain form, turned into a valid ruleset. Every rule cites "User input" and
 * stays status 'transcribed' (never 'verified'). Rule ids match the Toronto
 * rulesets, so the lot and massing generators and the yield module read the
 * result unchanged. Pure functions; the form object is also what the UI saves.
 */
import { resolveIfApplicable, type LoadedRuleset, type Rule, type Ruleset, type Unit, type Comparator } from '../rules/index.ts';

export interface QuickZoningForm {
  /** Names the ruleset; shown wherever the values are cited. */
  name: string;
  jurisdiction?: string;
  /** The by-law or document the user took the values from, for the citation. */
  source?: string;
  minLotAreaM2?: number;
  minLotFrontageM?: number;
  frontSetbackM?: number;
  rearSetbackM?: number;
  sideSetbackM?: number;
  maxHeightM?: number;
  maxStoreys?: number;
  maxCoveragePercent?: number;
  maxFsi?: number;
  maxUnitsPerHa?: number;
  /** What the by-law divides by. Left out where it does not say: the limit is then never applied as if it were one or the other. */
  unitsPerHaBasis?: 'gross' | 'net';
  /** Resident parking spaces per unit. */
  parkingPerUnit?: number;
  visitorParkingPerUnit?: number;
  /** Amenity space per unit, m2. */
  amenityPerUnitM2?: number;
}

type Num = Exclude<{ [K in keyof QuickZoningForm]: QuickZoningForm[K] extends number | undefined ? K : never }[keyof QuickZoningForm], undefined>;

interface Standard { field: Num; label: string; unit: Unit; comparator: Comparator; ruleIds: string[]; title: string; expr?: (v: number) => string; inputs?: Rule['inputs'] }

/** The rule for a homes per hectare limit, by what it divides by. Net and gross are different measures, so each has its own. */
export const DENSITY_RULE = { unstated: 'density.units.perHa.max', gross: 'density.units.perGrossHa.max', net: 'density.units.perNetHa.max' } as const;

export const QUICK_ZONING_STANDARDS: readonly Standard[] = [
  { field: 'minLotAreaM2', label: 'Minimum lot area (m2)', unit: 'm2', comparator: 'min', ruleIds: ['lot.area.min', 'apartment.lot.area.min'], title: 'Minimum lot area' },
  { field: 'minLotFrontageM', label: 'Minimum lot frontage (m)', unit: 'm', comparator: 'min', ruleIds: ['lot.frontage.min', 'apartment.lot.frontage.min'], title: 'Minimum lot frontage' },
  { field: 'frontSetbackM', label: 'Minimum front yard setback (m)', unit: 'm', comparator: 'min', ruleIds: ['lot.setback.front.min', 'apartment.setback.front.min'], title: 'Minimum front yard setback' },
  { field: 'rearSetbackM', label: 'Minimum rear yard setback (m)', unit: 'm', comparator: 'min', ruleIds: ['lot.setback.rear.min', 'apartment.setback.rear.min'], title: 'Minimum rear yard setback' },
  { field: 'sideSetbackM', label: 'Minimum side yard setback (m)', unit: 'm', comparator: 'min', ruleIds: ['lot.setback.side.min', 'apartment.setback.side.min'], title: 'Minimum side yard setback' },
  { field: 'maxHeightM', label: 'Maximum height (m)', unit: 'm', comparator: 'max', ruleIds: ['apartment.height.max'], title: 'Maximum building height' },
  { field: 'maxStoreys', label: 'Maximum storeys', unit: 'count', comparator: 'max', ruleIds: ['apartment.storeys.max'], title: 'Maximum storeys' },
  { field: 'maxCoveragePercent', label: 'Maximum lot coverage (%)', unit: 'percent', comparator: 'max', ruleIds: ['lot.coverage.max', 'apartment.lot.coverage.max'], title: 'Maximum lot coverage' },
  { field: 'maxFsi', label: 'Maximum floor space index', unit: 'ratio', comparator: 'max', ruleIds: ['apartment.fsi.max'], title: 'Maximum floor space index' },
  { field: 'maxUnitsPerHa', label: 'Maximum units per hectare', unit: 'count', comparator: 'max', ruleIds: Object.values(DENSITY_RULE), title: 'Maximum density, units per hectare' },
  { field: 'parkingPerUnit', label: 'Resident parking, spaces per unit', unit: 'count', comparator: 'min', ruleIds: ['parking.required.perUnit.min'], title: 'Resident parking spaces per unit' },
  { field: 'visitorParkingPerUnit', label: 'Visitor parking, spaces per unit', unit: 'count', comparator: 'min', ruleIds: ['parking.visitor.perUnit.min'], title: 'Visitor parking spaces per unit' },
  { field: 'amenityPerUnitM2', label: 'Amenity space per unit (m2)', unit: 'm2', comparator: 'min', ruleIds: ['apartment.amenity.min'], title: 'Amenity space', expr: (v) => `units * ${v}`, inputs: [{ name: 'units', type: 'number', unit: 'count', description: 'Dwelling units on the lot.' }] },
];

const DEFAULT_SOURCE = 'User input (Quick zoning form)';

export function quickZoningRuleset(form: QuickZoningForm, id = 'custom/quick-zoning'): Ruleset {
  const document = form.source?.trim() || DEFAULT_SOURCE;
  const rules: Rule[] = [];
  for (const s of QUICK_ZONING_STANDARDS) {
    const v = form[s.field];
    if (v === undefined) continue;
    if (!Number.isFinite(v) || v < 0) throw new Error(`${s.label} must be a number, zero or more`);
    const density = s.field === 'maxUnitsPerHa', basis = form.unitsPerHaBasis;
    for (const rid of density ? [DENSITY_RULE[basis ?? 'unstated']] : s.ruleIds) {
      rules.push({
        id: rid, title: density && basis ? `Maximum density, units per ${basis} hectare` : s.title, unit: s.unit, comparator: s.comparator, status: 'transcribed',
        citation: { document, clause: 'User input', text: `${s.label}: ${v}. Entered by the user in the Quick zoning form; not checked against a by-law.` },
        ...(s.expr ? { expr: s.expr(v), inputs: s.inputs } : { value: v }),
      });
    }
  }
  return {
    id, name: form.name, jurisdiction: form.jurisdiction?.trim() || 'User entered', document, sourceVersion: 'User entered', custom: true,
    review: 'Entered in the Quick zoning form. Every value is the user\'s; none is checked against a by-law.', rules,
  };
}

/** Read a Quick zoning form back out of a loaded ruleset (the first rule id of each standard). */
export function quickZoningFromRuleset(rules: LoadedRuleset, name = ''): QuickZoningForm {
  const form: QuickZoningForm = { name };
  const doc = rules.rulesets[0]?.document;
  if (doc && doc !== DEFAULT_SOURCE) form.source = doc;
  for (const s of QUICK_ZONING_STANDARDS) {
    const rid = s.ruleIds.find((id) => rules.rules.has(id));
    if (!rid) continue;
    const r = resolveIfApplicable(rules, rid, s.expr ? { units: 1 } : {});
    if (r) form[s.field] = r.value;
    if (rid === DENSITY_RULE.gross) form.unitsPerHaBasis = 'gross';
    if (rid === DENSITY_RULE.net) form.unitsPerHaBasis = 'net';
  }
  return form;
}
