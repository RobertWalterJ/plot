import type { Scope, Value } from './expr.ts';
import type { LoadedRuleset } from './loader.ts';
import type { Requirement, Rounding } from './types.ts';

export class RuleNotApplicable extends Error {
  constructor(readonly ruleId: string, context: Scope) {
    super(`No case of rule '${ruleId}' applies to ${JSON.stringify(context)}`);
    this.name = 'RuleNotApplicable';
  }
}

/** Per-rule replacement values, e.g. from a zone's ruleset binding or a site-specific by-law. */
export type Overrides = Readonly<Record<string, number>>;

function round(value: number, r: Rounding | undefined): number {
  if (!r) return value;
  // Guard against binary noise such as 0.05 * 60 = 3.0000000000000004.
  const clean = Math.round(value * 1e9) / 1e9;
  const rounded = r.mode === 'up' ? Math.ceil(clean) : r.mode === 'down' ? Math.floor(clean) : Math.round(clean);
  return r.atLeast !== undefined ? Math.max(rounded, r.atLeast) : rounded;
}

function asNumber(v: Value, ruleId: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`Rule '${ruleId}' produced ${JSON.stringify(v)}, not a number`);
  }
  return v;
}

/**
 * What does a rule require in this context, and why?
 *
 * Conditional rules take the first case whose `when` holds. Context keys a
 * rule does not declare are ignored, so callers can pass one context to many
 * rules.
 */
export function resolve(
  loaded: LoadedRuleset,
  ruleId: string,
  context: Scope = {},
  overrides: Overrides = {},
): Requirement {
  const entry = loaded.rules.get(ruleId);
  if (!entry) throw new Error(`Unknown rule '${ruleId}' in ruleset '${loaded.ruleset.id}'`);
  const { rule } = entry;
  const base = {
    ruleId,
    title: rule.title,
    unit: rule.unit,
    comparator: rule.comparator,
    status: rule.status,
  };

  if (Object.hasOwn(overrides, ruleId)) {
    return { ...base, value: overrides[ruleId]!, citation: rule.citation, overridden: true };
  }

  if (rule.value !== undefined) return { ...base, value: round(rule.value, rule.rounding), citation: rule.citation };
  if (entry.expr) {
    return { ...base, value: round(asNumber(entry.expr.run(context), ruleId), rule.rounding), citation: rule.citation };
  }

  const cases = rule.cases!;
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]!;
    if (entry.cases![i]!.when.run(context) !== true) continue;
    const raw = c.value !== undefined ? c.value : asNumber(entry.cases![i]!.expr!.run(context), ruleId);
    return { ...base, value: round(raw, rule.rounding), citation: c.citation ?? rule.citation, caseIndex: i };
  }
  throw new RuleNotApplicable(ruleId, context);
}
