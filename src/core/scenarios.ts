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
  /** Null where a scenario has no value for it: not known, which is not the same as none. */
  values: (number | null)[];
  /** Each scenario minus the first; null where either is not known. */
  deltas: (number | null)[];
}

/** A count by type names only the types there are, so a type left out has none of it. */
const COUNT_BY_TYPE = 'units: ';
/** The measure that counts blocks whose homes nobody has decided, and those it leaves partial. */
export const UNDECIDED = 'blocks with homes not decided';
const FROM_HOMES = new Set(['units', 'homes in total', 'units per ha', 'units per net residential ha', 'population', 'people and jobs per gross ha', 'parkland to convey (m2)', 'parking stalls', 'apartment units']);
export const partialMeasure = (measure: string, m: Measures): boolean => (m[UNDECIDED] ?? 0) > 0 && (FROM_HOMES.has(measure) || measure.startsWith(COUNT_BY_TYPE));

/** Compare any number of scenarios' measures against the first one. */
export function compare(measures: readonly Measures[]): DeltaRow[] {
  const keys: string[] = [];
  for (const m of measures) for (const k of Object.keys(m)) if (!keys.includes(k)) keys.push(k);
  return keys.map((k) => {
    const values = measures.map((m) => m[k] ?? (k.startsWith(COUNT_BY_TYPE) ? 0 : null)), base = values[0]!;
    return { measure: k, values, deltas: values.map((v) => (v === null || base === null ? null : v - base)) };
  });
}

/** What the person wants of a measure. */
export interface Objective { measure: string; better: 'more' | 'less' }
export interface Standing {
  /** Scenarios that are at least as good on every objective and better on at least one (Pareto dominance). */
  beatenBy: number[];
  /** Objectives this scenario has no whole value for, so it is compared with none. */
  unknown: string[];
}

/** Two values this near, as a share of the larger, are the same: what rounding leaves, not a difference in the plan. */
const EVEN = 1e-9;

/**
 * Which scenarios another beats outright on the measures the person has picked. It ranks nothing: a scenario not beaten
 * is one of several reasonable choices, and picking between them is the person's. A scenario with an objective not known
 * neither beats nor is beaten, and scenarios are compared only within a group (the same site and rules).
 */
export function standings(measures: readonly Measures[], objectives: readonly Objective[], group: readonly string[]): Standing[] {
  const unknown = measures.map((m) => objectives.filter((o) => (m[o.measure] === undefined && !o.measure.startsWith(COUNT_BY_TYPE)) || partialMeasure(o.measure, m)).map((o) => o.measure));
  const gain = (o: Objective, a: Measures, b: Measures) => { const x = a[o.measure] ?? 0, y = b[o.measure] ?? 0, d = Math.abs(x - y) <= EVEN * Math.max(Math.abs(x), Math.abs(y)) ? 0 : x - y; return o.better === 'more' ? d : -d; };
  return measures.map((m, i) => ({
    unknown: unknown[i]!,
    beatenBy: !objectives.length || unknown[i]!.length ? [] : measures.flatMap((other, j) => {
      if (j === i || group[j] !== group[i] || unknown[j]!.length) return [];
      const g = objectives.map((o) => gain(o, other, m));
      return g.every((x) => x >= 0) && g.some((x) => x > 0) ? [j] : [];
    }),
  }));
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
