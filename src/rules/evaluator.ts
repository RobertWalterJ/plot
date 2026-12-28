import type { Scope, Value } from './expr.ts';
import { effectiveSettings, type LoadedRuleset } from './loader.ts';
import type { Requirement, Rounding } from './types.ts';

export class RuleNotApplicable extends Error {
  constructor(readonly ruleId: string, context: Scope) {
    super(`No case of rule '${ruleId}' applies to ${JSON.stringify(context)}`);
    this.name = 'RuleNotApplicable';
  }
}

/** Per-rule replacement values. */
export type Overrides = Readonly<Record<string, number>>;

/**
 * A named set of overrides. Layers apply in order, so later layers win:
 * e.g. [project, zone, single space]. The name is reported on the
 * requirement so outputs can say where a value came from.
 */
export interface OverrideLayer {
  name: string;
  values: Overrides;
}

export interface ResolveOptions {
  /** User choices for the ruleset's options; unset options use their defaults. */
  settings?: Readonly<Record<string, string>>;
  /** Override layers, broadest first. */
  overrides?: readonly OverrideLayer[];
}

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
 * Conditional rules take the first case whose `when` holds. Rules can read
 * the context and the ruleset's options (defaults unless the user changed
 * them). Context keys a rule does not use are ignored, so one context can
 * serve many rules. The last override layer that sets the rule wins.
 */
export function resolve(loaded: LoadedRuleset, ruleId: string, context: Scope = {}, opts: ResolveOptions = {}): Requirement {
  const found = requirementOf(loaded, ruleId, context, opts);
  if (!found) throw new RuleNotApplicable(ruleId, context);
  return found;
}

/** The requirement, or null where no case of the rule applies. An error is not made for that: lots ask it thousands of times. */
function requirementOf(loaded: LoadedRuleset, ruleId: string, context: Scope, opts: ResolveOptions): Requirement | null {
  const entry = loaded.rules.get(ruleId);
  if (!entry) throw new Error(`Unknown rule '${ruleId}'`);
  const { rule } = entry;
  const base = { ruleId, title: rule.title, unit: rule.unit, comparator: rule.comparator, status: rule.status };

  const layers = opts.overrides ?? [];
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!;
    if (Object.hasOwn(layer.values, ruleId)) {
      return { ...base, value: layer.values[ruleId]!, citation: rule.citation, overriddenBy: layer.name };
    }
  }

  const scope: Scope = { ...effectiveSettings(loaded, opts.settings), ...context };
  if (rule.value !== undefined) return { ...base, value: round(rule.value, rule.rounding), citation: rule.citation };
  if (entry.expr) {
    return { ...base, value: round(asNumber(entry.expr.run(scope), ruleId), rule.rounding), citation: rule.citation };
  }

  const cases = rule.cases!;
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]!;
    if (entry.cases![i]!.when.run(scope) !== true) continue;
    const raw = c.value !== undefined ? c.value : asNumber(entry.cases![i]!.expr!.run(scope), ruleId);
    return { ...base, value: round(raw, rule.rounding), citation: c.citation ?? rule.citation, ...(c.status ? { status: c.status } : {}), caseIndex: i };
  }
  return null;
}

/**
 * Like resolve, but returns null where no case applies: for limits that only
 * bind in some situations (e.g. a maximum length that does not apply to
 * parallel spaces). Null means "no limit", not "zero".
 */
export function resolveIfApplicable(loaded: LoadedRuleset, ruleId: string, context: Scope = {}, opts: ResolveOptions = {}): Requirement | null {
  return requirementOf(loaded, ruleId, context, opts);
}
