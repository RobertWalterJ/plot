/**
 * Development yield: shared types. Every reported value is a Metric and carries
 * its source: a ruleset rule with its citation, user input, a measurement from
 * the layout, an assumption, or a derivation from other metrics.
 */
import type { Citation, Requirement, RuleStatus } from '../rules/index.ts';

export type Source =
  | { kind: 'ruleset'; ruleId: string; citation: Citation; status: RuleStatus; overriddenBy?: string }
  | { kind: 'user' }
  | { kind: 'layout'; ref?: string }
  | { kind: 'assumption'; note: string }
  | { kind: 'derived'; from: string[]; note?: string };

export type Unit = 'm2' | 'ha' | 'count' | 'persons' | 'jobs' | 'ratio' | 'percent' | 'uph' | 'perHa' | 'currency' | 'none';

export interface Metric {
  /** Stable dotted key, e.g. "density.netResidentialUph". */
  key: string;
  label: string;
  /** Unrounded. Null where an input needed to compute it is missing; see note. */
  value: number | null;
  unit: Unit;
  source: Source;
  note?: string;
}

/** A number the caller entered or measured. A bare number means user input. */
export type Provided = number | { value: number; from: 'user' | 'layout'; ref?: string };

export const providedValue = (p: Provided | undefined): number | undefined => (p === undefined ? undefined : typeof p === 'number' ? p : p.value);
export const providedSource = (p: Provided): Source => (typeof p === 'number' || p.from === 'user' ? { kind: 'user' } : { kind: 'layout', ref: p.ref });

export const sourceOfRequirement = (r: Requirement): Source => ({
  kind: 'ruleset', ruleId: r.ruleId, citation: r.citation, status: r.status, ...(r.overriddenBy ? { overriddenBy: r.overriddenBy } : {}),
});

export const SQM_PER_HA = 10_000;
export const toHa = (m2: number) => m2 / SQM_PER_HA;
