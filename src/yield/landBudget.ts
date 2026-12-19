/**
 * Land budget: from gross site area down to net developable and net residential
 * area. Takeouts come from the layout (measured) or from the user (area or a
 * percent of gross). Every line carries area and percent of gross, and the
 * lines always add up to the gross area.
 */
import { providedSource, type Metric, type Provided, type Source } from './types.ts';
import { providedValue, toHa } from './types.ts';

export type TakeoutKind =
  | 'natural-heritage-hazard' | 'buffer' | 'row' | 'stormwater' | 'park' | 'school' | 'walkway' | 'reserve' | 'other';

export const TAKEOUT_LABELS: Readonly<Record<TakeoutKind, string>> = {
  'natural-heritage-hazard': 'Natural heritage and hazard lands',
  buffer: 'Buffers',
  row: 'Roads (rights-of-way)',
  stormwater: 'Stormwater management blocks',
  park: 'Parks and open space',
  school: 'School blocks',
  walkway: 'Walkways and trails',
  reserve: 'Reserves',
  other: 'Other',
};

export interface TakeoutInput {
  kind: TakeoutKind;
  label?: string;
  /** Area in m2 (user or measured), or a percent of the gross area. Area wins if both are given. */
  area?: Provided;
  percentOfGross?: number;
  geometryRef?: string;
}

export interface BlockInput {
  label: string;
  area: Provided;
}

export interface LandBudgetInput {
  /** Gross site area, m2. */
  gross: Provided;
  takeouts: readonly TakeoutInput[];
  /** Developable blocks that are not residential (commercial, institutional, employment), taken off net developable. */
  nonResidentialBlocks?: readonly BlockInput[];
  /** Measured residential area (lots and residential blocks), m2. If omitted, net residential is what remains. */
  residentialArea?: Provided;
}

export interface LandBudgetLine {
  key: string;
  label: string;
  group: 'takeout' | 'non-residential' | 'residential' | 'unallocated';
  kind?: TakeoutKind;
  areaM2: number;
  percentOfGross: number;
  source: Source;
  geometryRef?: string;
}

export interface LandBudget {
  grossM2: number;
  grossSource: Source;
  lines: LandBudgetLine[];
  takeoutM2: number;
  netDevelopableM2: number;
  nonResidentialM2: number;
  netResidentialM2: number;
  /** Area in no category: only when a measured residential area leaves a gap. */
  unallocatedM2: number;
  /** Takeouts beyond the gross area (data error), m2. Zero when the budget is sound. */
  overAllocatedM2: number;
  warnings: string[];
  areaOfKind: (kind: TakeoutKind) => number;
}

export function buildLandBudget(input: LandBudgetInput): LandBudget {
  const gross = providedValue(input.gross)!;
  if (!(gross > 0)) throw new Error('Gross site area must be above zero');
  const warnings: string[] = [];
  const pct = (a: number) => (a / gross) * 100;
  const lines: LandBudgetLine[] = [];
  let takeout = 0;
  input.takeouts.forEach((t, i) => {
    let area: number;
    let source: Source;
    if (t.area !== undefined) {
      area = providedValue(t.area)!;
      source = providedSource(t.area);
      if (t.percentOfGross !== undefined) warnings.push(`${t.label ?? TAKEOUT_LABELS[t.kind]}: both an area and a percent were given; the area is used.`);
    } else if (t.percentOfGross !== undefined) {
      area = (t.percentOfGross / 100) * gross;
      source = { kind: 'user' };
    } else { area = 0; source = { kind: 'user' }; }
    if (!(area >= 0)) throw new Error(`Takeout ${t.label ?? t.kind} has a negative area`);
    takeout += area;
    lines.push({ key: `takeout.${i}.${t.kind}`, label: t.label ?? TAKEOUT_LABELS[t.kind], group: 'takeout', kind: t.kind, areaM2: area, percentOfGross: pct(area), source, geometryRef: t.geometryRef });
  });
  const overAllocated = Math.max(0, takeout - gross);
  if (overAllocated > 1e-6) warnings.push(`Takeouts add up to ${takeout.toFixed(1)} m2, more than the gross area of ${gross.toFixed(1)} m2. Check for overlapping takeouts.`);
  const netDevelopable = Math.max(0, gross - takeout);

  let nonRes = 0;
  (input.nonResidentialBlocks ?? []).forEach((b, i) => {
    const a = providedValue(b.area)!;
    nonRes += a;
    lines.push({ key: `nonResidential.${i}`, label: b.label, group: 'non-residential', areaM2: a, percentOfGross: pct(a), source: providedSource(b.area) });
  });
  if (nonRes > netDevelopable + 1e-6) warnings.push('Non-residential blocks are larger than the net developable area.');
  const afterNonRes = Math.max(0, netDevelopable - nonRes);

  let netRes = afterNonRes;
  let unallocated = 0;
  let resSource: Source = { kind: 'derived', from: ['land.grossM2', 'land.takeoutM2', 'land.nonResidentialM2'], note: 'What remains after takeouts and non-residential blocks.' };
  if (input.residentialArea !== undefined) {
    netRes = Math.min(providedValue(input.residentialArea)!, afterNonRes);
    unallocated = afterNonRes - netRes;
    resSource = providedSource(input.residentialArea);
    if (providedValue(input.residentialArea)! > afterNonRes + 1e-6) warnings.push('Measured residential area is larger than what remains of the gross area; it was limited to the remainder.');
  }
  lines.push({ key: 'residential', label: 'Net residential area', group: 'residential', areaM2: netRes, percentOfGross: pct(netRes), source: resSource });
  if (unallocated > 1e-9) lines.push({ key: 'unallocated', label: 'Not in any category', group: 'unallocated', areaM2: unallocated, percentOfGross: pct(unallocated), source: { kind: 'derived', from: ['land.netResidentialM2'] } });

  return {
    grossM2: gross, grossSource: providedSource(input.gross), lines, takeoutM2: takeout, netDevelopableM2: netDevelopable, nonResidentialM2: nonRes, netResidentialM2: netRes,
    unallocatedM2: unallocated, overAllocatedM2: overAllocated, warnings,
    areaOfKind: (k) => lines.filter((l) => l.kind === k).reduce((s, l) => s + l.areaM2, 0),
  };
}

/** Land budget as metrics for tables and export. */
export function landBudgetMetrics(b: LandBudget): Metric[] {
  const d = (from: string[]): Source => ({ kind: 'derived', from });
  const out: Metric[] = [
    { key: 'land.grossM2', label: 'Gross site area', value: b.grossM2, unit: 'm2', source: b.grossSource },
    { key: 'land.grossHa', label: 'Gross site area', value: toHa(b.grossM2), unit: 'ha', source: d(['land.grossM2']) },
    { key: 'land.takeoutM2', label: 'Total takeouts', value: b.takeoutM2, unit: 'm2', source: d(['land.grossM2']) },
    { key: 'land.netDevelopableM2', label: 'Net developable area', value: b.netDevelopableM2, unit: 'm2', source: d(['land.grossM2', 'land.takeoutM2']) },
    { key: 'land.netDevelopableHa', label: 'Net developable area', value: toHa(b.netDevelopableM2), unit: 'ha', source: d(['land.netDevelopableM2']) },
    { key: 'land.netResidentialM2', label: 'Net residential area', value: b.netResidentialM2, unit: 'm2', source: d(['land.netDevelopableM2']) },
    { key: 'land.netResidentialHa', label: 'Net residential area', value: toHa(b.netResidentialM2), unit: 'ha', source: d(['land.netResidentialM2']) },
  ];
  for (const l of b.lines) out.push({ key: `land.line.${l.key}`, label: l.label, value: l.areaM2, unit: 'm2', source: l.source });
  return out;
}
