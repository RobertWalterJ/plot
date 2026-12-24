import type { Requirement, Violation } from './types.ts';

/** Comparisons allow for floating-point noise, never for real shortfalls. */
export const TOLERANCE = 1e-9;

export type ComplianceMode = 'as-of-right' | 'flex' | 'relief';

export function satisfies(req: Requirement, provided: number): boolean {
  return req.comparator === 'min' ? provided >= req.value - TOLERANCE : provided <= req.value + TOLERANCE;
}

/** Test a provided value. Returns null when it complies. */
export function check(req: Requirement, provided: number, geometryRef: string): Violation | null {
  if (satisfies(req, provided)) return null;
  return {
    ruleId: req.ruleId,
    title: req.title,
    citation: req.citation,
    comparator: req.comparator,
    unit: req.unit,
    required: req.value,
    provided,
    delta: provided - req.value,
    geometryRef,
    ...(req.status === 'open-question' ? { unconfirmed: true as const } : {}),
  };
}

export interface ParameterResult {
  /** The value a generator should use. */
  value: number;
  /** True when a requested value was pulled back to the permitted limit. */
  clamped: boolean;
  /** Set only in relief mode, when the requested value breaks the rule. */
  violation: Violation | null;
}

/**
 * Turn a user's requested value into the value a generator uses, by mode.
 *
 * - as-of-right: always the rule's own value; requests are ignored.
 * - flex: the request, held within the rule (a min rule cannot go below its
 *   minimum, a max rule cannot go above its maximum).
 * - relief: the request as given; if it breaks the rule, the violation is
 *   returned for the relief schedule.
 */
export function resolveParameter(
  req: Requirement,
  requested: number | undefined,
  mode: ComplianceMode,
  geometryRef: string,
): ParameterResult {
  if (mode === 'as-of-right' || requested === undefined) {
    return { value: req.value, clamped: false, violation: null };
  }
  if (mode === 'flex') {
    if (satisfies(req, requested)) return { value: requested, clamped: false, violation: null };
    return { value: req.value, clamped: true, violation: null };
  }
  return { value: requested, clamped: false, violation: check(req, requested, geometryRef) };
}
