import { check, type ComplianceMode } from './compliance.ts';
import type { Requirement, Violation } from './types.ts';

/**
 * How many accessible spaces to make Type A (the wider, van-accessible type).
 *
 * - minimum: the fewest Type A the standard allows. The usual developer choice.
 * - all: every accessible space is Type A.
 * - count: a specific number of Type A spaces, e.g. for a use that wants to
 *   offer or market better access.
 */
export type TypeAPolicy = { kind: 'minimum' } | { kind: 'all' } | { kind: 'count'; count: number };

export interface AccessibleAllocation {
  /** Accessible spaces provided (at least the requirement, unless relief). */
  total: number;
  typeA: number;
  typeB: number;
  /** True when a requested Type A count was raised to the minimum or cut to the total. */
  adjusted: boolean;
  /** Shortfalls logged in relief mode. */
  violations: Violation[];
}

export interface AllocateInput {
  /** Requirement for the total number of accessible spaces. */
  required: Requirement;
  /** Requirement for the minimum number of Type A spaces among them. */
  typeAMinimum: Requirement;
  policy: TypeAPolicy;
  mode: ComplianceMode;
  geometryRef: string;
  /** Accessible spaces the user wants to provide, if more (or, in relief mode, fewer) than required. */
  totalRequested?: number;
}

/**
 * Split accessible spaces into Type A and Type B. Outside relief mode the
 * total never drops below the requirement and Type A never below its minimum;
 * in relief mode the user's numbers stand and each shortfall is logged.
 */
export function allocateAccessible(input: AllocateInput): AccessibleAllocation {
  const { required, typeAMinimum, policy, mode, geometryRef } = input;
  const violations: Violation[] = [];
  let adjusted = false;

  let total = input.totalRequested ?? required.value;
  if (total < required.value && mode !== 'relief') { total = required.value; adjusted = true; }
  const totalShort = check(required, total, geometryRef);
  if (totalShort) violations.push(totalShort);

  const wanted = policy.kind === 'minimum' ? typeAMinimum.value : policy.kind === 'all' ? total : policy.count;
  let typeA = Math.min(wanted, total);
  if (typeA !== wanted) adjusted = true;
  if (typeA < typeAMinimum.value && mode !== 'relief') { typeA = Math.min(typeAMinimum.value, total); adjusted = true; }
  const typeAShort = check(typeAMinimum, typeA, geometryRef);
  if (typeAShort) violations.push(typeAShort);

  return { total, typeA, typeB: total - typeA, adjusted, violations: mode === 'relief' ? violations : [] };
}
