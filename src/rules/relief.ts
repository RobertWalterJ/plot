import type { Violation } from './types.ts';

/**
 * Where a deviation stops being a minor variance candidate. These are the
 * user's judgement, not by-law values, so they come in as parameters.
 * A violation is a minor variance candidate if it is within EITHER limit that
 * is set: an absolute delta (in the rule's unit) or a percentage of the
 * required value.
 */
export interface ReliefThresholds {
  percent?: number;
  absolute?: number;
}

export interface ReliefThresholdSet {
  default: ReliefThresholds;
  /** Per-rule thresholds, keyed by rule id. */
  byRule?: Readonly<Record<string, ReliefThresholds>>;
}

export type ReliefCategory = 'minor-variance' | 'rezoning';

export interface ReliefEntry extends Violation {
  category: ReliefCategory;
  /** |delta| as a percentage of the required value (null when required is 0). */
  deltaPercent: number | null;
}

export interface ReliefSchedule {
  minorVariance: ReliefEntry[];
  rezoning: ReliefEntry[];
  /** One line per rule: how many places break it, and the worst delta. */
  summary: { ruleId: string; title: string; clause: string; count: number; worstDelta: number }[];
}

function categorise(v: Violation, t: ReliefThresholds): { category: ReliefCategory; deltaPercent: number | null } {
  const abs = Math.abs(v.delta);
  const deltaPercent = v.required === 0 ? null : (abs / Math.abs(v.required)) * 100;
  const withinPercent = t.percent !== undefined && deltaPercent !== null && deltaPercent <= t.percent + 1e-9;
  const withinAbsolute = t.absolute !== undefined && abs <= t.absolute + 1e-9;
  return { category: withinPercent || withinAbsolute ? 'minor-variance' : 'rezoning', deltaPercent };
}

export function buildReliefSchedule(violations: readonly Violation[], thresholds: ReliefThresholdSet): ReliefSchedule {
  const minorVariance: ReliefEntry[] = [];
  const rezoning: ReliefEntry[] = [];
  const byRule = new Map<string, ReliefSchedule['summary'][number]>();

  for (const v of violations) {
    const t = thresholds.byRule?.[v.ruleId] ?? thresholds.default;
    const entry: ReliefEntry = { ...v, ...categorise(v, t) };
    (entry.category === 'minor-variance' ? minorVariance : rezoning).push(entry);

    const s = byRule.get(v.ruleId);
    if (!s) byRule.set(v.ruleId, { ruleId: v.ruleId, title: v.title, clause: v.citation.clause, count: 1, worstDelta: v.delta });
    else {
      s.count++;
      if (Math.abs(v.delta) > Math.abs(s.worstDelta)) s.worstDelta = v.delta;
    }
  }
  return { minorVariance, rezoning, summary: [...byRule.values()] };
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The relief schedule as CSV, one row per deviation. */
export function reliefScheduleCsv(schedule: ReliefSchedule): string {
  const head = ['category', 'geometry', 'rule', 'clause', 'requirement', 'unit', 'required', 'provided', 'delta', 'delta_percent'];
  const rows = [...schedule.minorVariance, ...schedule.rezoning].map((e) => [
    e.category, e.geometryRef, e.ruleId, e.citation.clause, e.title, e.unit, e.required, e.provided, e.delta,
    e.deltaPercent === null ? '' : e.deltaPercent.toFixed(2),
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
