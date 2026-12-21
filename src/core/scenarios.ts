/**
 * Scenarios (SPEC section 10 and Phase 3): named snapshots of a project's
 * inputs, and a side-by-side delta table of their results. Pure functions;
 * the app decides what a snapshot holds.
 */

export interface Scenario<T> {
  id: string;
  name: string;
  /** ISO time the snapshot was taken. */
  savedAt: string;
  snapshot: T;
}

export function snapshot<T>(name: string, value: T, now: Date = new Date()): Scenario<T> {
  return { id: `s${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, savedAt: now.toISOString(), snapshot: structuredClone(value) };
}

export function duplicate<T>(s: Scenario<T>, name: string, now: Date = new Date()): Scenario<T> {
  return snapshot(name, s.snapshot, now);
}

/** A flat set of named measures for one scenario, e.g. { units: 254, 'units: detached': 102 }. */
export type Measures = Record<string, number>;

export interface DeltaRow {
  measure: string;
  values: number[];
  /** Each scenario minus the first. */
  deltas: number[];
}

/** Compare any number of scenarios' measures against the first one. */
export function compare(measures: readonly Measures[]): DeltaRow[] {
  const keys: string[] = [];
  for (const m of measures) for (const k of Object.keys(m)) if (!keys.includes(k)) keys.push(k);
  return keys.map((k) => {
    const values = measures.map((m) => m[k] ?? 0);
    return { measure: k, values, deltas: values.map((v) => v - values[0]!) };
  });
}

/** Measures of a lot fabric result, ready for compare(). */
export function lotMeasures(r: {
  lots: readonly { typology: string; units: number; frontage: number; status: string }[];
  metrics: { units: number; lots: number; unitsPerHa: number; lotArea: number };
  violations: readonly unknown[];
}): Measures {
  const m: Measures = {
    lots: r.metrics.lots,
    units: r.metrics.units,
    'units per ha': r.metrics.unitsPerHa,
    'lot area (m2)': r.metrics.lotArea,
    'lots needing relief': r.lots.filter((l) => l.status === 'relief').length,
    'lots needing action': r.lots.filter((l) => l.status === 'action').length,
    deviations: r.violations.length,
  };
  for (const l of r.lots) m[`units: ${l.typology}`] = (m[`units: ${l.typology}`] ?? 0) + l.units;
  return m;
}
