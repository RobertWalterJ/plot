/** Geometry of a limit-tick bullet bar: where the value fills to, where the tick sits, and which part is hatched. */
export interface BarGeom {
  /** Fill from 0 to this, percent of the bar. */
  fillPct: number;
  /** The limit tick, percent of the bar. */
  tickPct: number;
  /** Hatched span (the part over a maximum, or the shortfall under a minimum), or null when within the limit. */
  hatch: { from: number; to: number } | null;
  violates: boolean;
  comparator: 'min' | 'max';
}

/**
 * Lay out a value against its limit. The bar runs to a quarter beyond the
 * larger of the two, so both are always on it. For a maximum, the part of the
 * value beyond the tick is hatched; for a minimum, the gap between the value
 * and the tick is hatched. Nothing depends on colour.
 */
export function barGeometry(value: number, limit: number, comparator: 'min' | 'max'): BarGeom {
  const top = Math.max(Math.abs(value), Math.abs(limit)) * 1.25 || 1;
  const pct = (n: number) => Math.max(0, Math.min(100, (n / top) * 100));
  const fillPct = pct(value), tickPct = pct(limit);
  const violates = comparator === 'max' ? value > limit + 1e-9 : value < limit - 1e-9;
  const hatch = !violates ? null : comparator === 'max' ? { from: tickPct, to: fillPct } : { from: fillPct, to: tickPct };
  return { fillPct, tickPct, hatch, violates, comparator };
}

/**
 * The comparator of a requirement row that does not say which it is: a row
 * that passes at or above its limit is a minimum, one that passes below it is
 * a maximum; a failing row is the opposite of what the value does.
 */
export function inferComparator(value: number, limit: number, ok: boolean | undefined): 'min' | 'max' {
  if (ok === false) return value < limit ? 'min' : 'max';
  return value >= limit ? 'min' : 'max';
}
