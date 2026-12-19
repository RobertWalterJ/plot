import { check, effectiveSettings, resolveIfApplicable, type LoadedRuleset, type Requirement, type ResolveOptions } from '../rules/index.ts';
import type { Scope } from '../rules/index.ts';
import type { GradingViolation, NotChecked, Severity } from './types.ts';

/**
 * Looks rules up by id and tolerates a ruleset that lacks some of them: a
 * missing rule is recorded as "not checked", never guessed.
 */
export class RuleBook {
  readonly notChecked = new Map<string, NotChecked>();
  constructor(readonly loaded: LoadedRuleset, readonly opts: ResolveOptions = {}) {}

  has(id: string): boolean { return this.loaded.rules.has(id); }

  /** The requirement, or null when the rule is absent or does not apply to this context. */
  req(id: string, ctx: Scope = {}): Requirement | null {
    if (!this.has(id)) {
      if (!this.notChecked.has(id)) this.notChecked.set(id, { ruleId: id, reason: 'The loaded rulesets have no such rule.' });
      return null;
    }
    return resolveIfApplicable(this.loaded, id, ctx, this.opts);
  }

  value(id: string, ctx: Scope = {}): number | null { return this.req(id, ctx)?.value ?? null; }

  /** Test a provided value against a rule. Null when it passes or the rule is missing. */
  test(id: string, provided: number, geometryRef: string, severity: Severity = 'violation', ctx: Scope = {}): GradingViolation | null {
    const r = this.req(id, ctx);
    if (!r) return null;
    const v = check(r, provided, geometryRef);
    return v ? { ...v, severity } : null;
  }

  settings(): Record<string, string> { return effectiveSettings(this.loaded, this.opts.settings); }

  skip(id: string, reason: string): void { if (!this.notChecked.has(id)) this.notChecked.set(id, { ruleId: id, reason }); }
}
