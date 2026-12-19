import type { Violation } from './types.ts';

/**
 * Where a deviation stops being within the user's limits. These are the
 * user's judgement, not by-law values, so they come in as parameters. Plot
 * never calls a deviation minor: that is a planning judgement, not a number.
 * A violation is within the limits if it is within EITHER limit that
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

export type ReliefCategory = 'within-limits' | 'beyond-limits';

export interface ReliefEntry extends Violation {
  category: ReliefCategory;
  /** |delta| as a percentage of the required value (null when required is 0). */
  deltaPercent: number | null;
}

export interface ReliefSchedule {
  withinLimits: ReliefEntry[];
  beyondLimits: ReliefEntry[];
  /** One line per rule: how many places break it, and the worst delta. */
  summary: { ruleId: string; title: string; clause: string; count: number; worstDelta: number }[];
}

function categorise(v: Violation, t: ReliefThresholds): { category: ReliefCategory; deltaPercent: number | null } {
  const abs = Math.abs(v.delta);
  const deltaPercent = v.required === 0 ? null : (abs / Math.abs(v.required)) * 100;
  const withinPercent = t.percent !== undefined && deltaPercent !== null && deltaPercent <= t.percent + 1e-9;
  const withinAbsolute = t.absolute !== undefined && abs <= t.absolute + 1e-9;
  return { category: withinPercent || withinAbsolute ? 'within-limits' : 'beyond-limits', deltaPercent };
}

export function buildReliefSchedule(violations: readonly Violation[], thresholds: ReliefThresholdSet): ReliefSchedule {
  const withinLimits: ReliefEntry[] = [];
  const beyondLimits: ReliefEntry[] = [];
  const byRule = new Map<string, ReliefSchedule['summary'][number]>();

  for (const v of violations) {
    const t = thresholds.byRule?.[v.ruleId] ?? thresholds.default;
    const entry: ReliefEntry = { ...v, ...categorise(v, t) };
    (entry.category === 'within-limits' ? withinLimits : beyondLimits).push(entry);

    const s = byRule.get(v.ruleId);
    if (!s) byRule.set(v.ruleId, { ruleId: v.ruleId, title: v.title, clause: v.citation.clause, count: 1, worstDelta: v.delta });
    else {
      s.count++;
      if (Math.abs(v.delta) > Math.abs(s.worstDelta)) s.worstDelta = v.delta;
    }
  }
  return { withinLimits, beyondLimits, summary: [...byRule.values()] };
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The relief schedule as CSV, one row per deviation. */
export function reliefScheduleCsv(schedule: ReliefSchedule): string {
  const head = ['category', 'geometry', 'rule', 'clause', 'requirement', 'unit', 'required', 'provided', 'delta', 'delta_percent'];
  const rows = [...schedule.withinLimits, ...schedule.beyondLimits].map((e) => [
    e.category, e.geometryRef, e.ruleId, e.citation.clause, e.title, e.unit, e.required, e.provided, e.delta,
    e.deltaPercent === null ? '' : e.deltaPercent.toFixed(2),
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
