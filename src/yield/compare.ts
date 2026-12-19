/**
 * Scenario comparison: yields side by side, with deltas against the first
 * (the baseline). Pure function.
 */
import type { Metric } from './types.ts';
import type { YieldResult } from './yield.ts';

export interface ComparisonRow {
  key: string;
  label: string;
  unit: Metric['unit'];
  /** One value per scenario, in column order. */
  values: (number | null)[];
  /** Value minus the baseline's, per scenario (the baseline's own is 0). Null where either is missing. */
  deltas: (number | null)[];
  /** Delta as percent of the baseline; null where the baseline is zero or missing. */
  percentDeltas: (number | null)[];
}

export interface Comparison {
  columns: { id: string; label: string; estimate: boolean }[];
  rows: ComparisonRow[];
  violationCounts: number[];
}

/** Keys shown by default, in order. */
export const COMPARE_KEYS = [
  'land.grossHa', 'land.netDevelopableHa', 'land.netResidentialHa', 'units.total', 'gfa.totalM2', 'fsi.netDevelopable', 'coverage.percent',
  'density.grossUph', 'density.netDevelopableUph', 'density.netResidentialUph', 'population.total', 'jobs.total', 'peopleAndJobs.perGrossHa',
  'parking.required', 'parking.provided', 'amenity.requiredM2', 'amenity.providedM2', 'parkland.requiredLandM2', 'parkland.cashEquivalentM2', 'parkland.cashValue', 'dc.estimate',
] as const;

export function compareScenarios(results: readonly YieldResult[], keys: readonly string[] = COMPARE_KEYS): Comparison {
  if (results.length < 2) throw new Error('Comparison needs at least two scenarios');
  const rows: ComparisonRow[] = [];
  for (const key of keys) {
    const metrics = results.map((r) => r.byKey[key]);
    const first = metrics.find((x) => x);
    if (!first) continue;
    const values = metrics.map((x) => x?.value ?? null);
    const base = values[0] ?? null;
    rows.push({
      key, label: first.label.replace(/ \(estimate\)$/, ''), unit: first.unit, values,
      deltas: values.map((v) => (v === null || base === null ? null : v - base)),
      percentDeltas: values.map((v) => (v === null || base === null || base === 0 ? null : ((v - base) / Math.abs(base)) * 100)),
    });
  }
  return { columns: results.map((r) => ({ id: r.id, label: r.label, estimate: r.estimate })), rows, violationCounts: results.map((r) => r.violations.length) };
}
