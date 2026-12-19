// Uses ajv (MIT). Credited in NOTICE.
import Ajv from 'ajv';
import schema from '../../schema/ruleset.schema.json' with { type: 'json' };
import { compile, type Compiled } from './expr.ts';
import type { Rule, RuleOption, Ruleset } from './types.ts';

export class RulesetError extends Error {
  constructor(message: string, readonly problems: string[] = []) {
    super(problems.length ? `${message}:\n  - ${problems.join('\n  - ')}` : message);
    this.name = 'RulesetError';
  }
}

/** A rule with its expressions parsed once, at load time. */
export interface LoadedRule {
  rule: Rule;
  /** Id of the ruleset the rule came from. */
  source: string;
  expr?: Compiled;
  cases?: { when: Compiled; expr?: Compiled }[];
}

export interface LoadedRuleset {
  /** The rulesets this was built from, in order (one, unless combined). */
  rulesets: readonly Ruleset[];
  rules: ReadonlyMap<string, LoadedRule>;
  options: ReadonlyMap<string, RuleOption>;
}

const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
const validateSchema = ajv.compile<Ruleset>(schema);

/**
 * Validate a ruleset against the schema, then check what a schema cannot:
 * unique ids, option defaults that are real choices, parseable expressions,
 * and expressions that read only declared inputs or the ruleset's options.
 * Fails loudly with every problem found, never with a partial ruleset.
 */
export function loadRuleset(data: unknown): LoadedRuleset {
  if (!validateSchema(data)) {
    const problems = (validateSchema.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`);
    throw new RulesetError('Ruleset does not match the schema', problems);
  }
  const ruleset = data;
  const problems: string[] = [];

  const options = new Map<string, RuleOption>();
  for (const opt of ruleset.options ?? []) {
    if (options.has(opt.id)) problems.push(`option ${opt.id}: duplicate option id`);
    if (!opt.choices.some((c) => c.value === opt.default)) problems.push(`option ${opt.id}: default '${opt.default}' is not one of its choices`);
    options.set(opt.id, opt);
  }

  const rules = new Map<string, LoadedRule>();
  for (const rule of ruleset.rules) {
    if (rules.has(rule.id)) { problems.push(`${rule.id}: duplicate rule id`); continue; }
    const declared = new Set((rule.inputs ?? []).map((i) => i.name));
    for (const name of declared) {
      if (options.has(name)) problems.push(`${rule.id}: input '${name}' has the same name as a ruleset option`);
    }
    const prep = (src: string, where: string): Compiled | undefined => {
      try {
        const c = compile(src);
        for (const name of c.inputs) {
          if (!declared.has(name) && !options.has(name)) problems.push(`${rule.id} ${where}: '${name}' is not a declared input or option`);
        }
        return c;
      } catch (err) {
        problems.push(`${rule.id} ${where}: ${(err as Error).message}`);
        return undefined;
      }
    };
    const loaded: LoadedRule = { rule, source: ruleset.id };
    if (rule.expr) loaded.expr = prep(rule.expr, 'expr');
    if (rule.cases) {
      loaded.cases = rule.cases.map((c, i) => ({
        when: prep(c.when, `case ${i} when`)!,
        expr: c.expr ? prep(c.expr, `case ${i} expr`) : undefined,
      }));
    }
    rules.set(rule.id, loaded);
  }

  if (problems.length) throw new RulesetError(`Ruleset '${ruleset.id}' has problems`, problems);
  return { rulesets: [ruleset], rules, options };
}

/**
 * Use several rulesets together, e.g. a municipal zoning by-law plus a
 * provincial accessibility standard. Rule and option ids must not clash:
 * a clash means two sources claim the same standard, which the user must
 * resolve (with an override) rather than have one silently win.
 */
export function combineRulesets(...parts: LoadedRuleset[]): LoadedRuleset {
  const rules = new Map<string, LoadedRule>();
  const options = new Map<string, RuleOption>();
  const problems: string[] = [];
  for (const part of parts) {
    for (const [id, r] of part.rules) {
      const prior = rules.get(id);
      if (prior) problems.push(`rule ${id} is in both ${prior.source} and ${r.source}`);
      else rules.set(id, r);
    }
    for (const [id, o] of part.options) {
      if (options.has(id)) problems.push(`option ${id} is declared twice`);
      else options.set(id, o);
    }
  }
  if (problems.length) throw new RulesetError('Rulesets cannot be combined', problems);
  return { rulesets: parts.flatMap((p) => p.rulesets), rules, options };
}

/** The option values in force: each option's default, replaced by any user setting. */
export function effectiveSettings(loaded: LoadedRuleset, settings: Readonly<Record<string, string>> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, opt] of loaded.options) {
    const chosen = settings[id];
    if (chosen !== undefined && !opt.choices.some((c) => c.value === chosen)) {
      throw new RulesetError(`Setting ${id}='${chosen}' is not one of: ${opt.choices.map((c) => c.value).join(', ')}`);
    }
    out[id] = chosen ?? opt.default;
  }
  return out;
}
