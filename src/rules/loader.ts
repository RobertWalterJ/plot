import Ajv from 'ajv';
import schema from '../../schema/ruleset.schema.json' with { type: 'json' };
import { compile, type Compiled } from './expr.ts';
import type { Rule, Ruleset } from './types.ts';

export class RulesetError extends Error {
  constructor(message: string, readonly problems: string[] = []) {
    super(problems.length ? `${message}:\n  - ${problems.join('\n  - ')}` : message);
    this.name = 'RulesetError';
  }
}

/** A rule with its expressions parsed once, at load time. */
export interface LoadedRule {
  rule: Rule;
  expr?: Compiled;
  cases?: { when: Compiled; expr?: Compiled }[];
}

export interface LoadedRuleset {
  ruleset: Ruleset;
  rules: ReadonlyMap<string, LoadedRule>;
}

const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
const validateSchema = ajv.compile<Ruleset>(schema);

/**
 * Validate a ruleset against the schema, then check what a schema cannot:
 * unique ids, parseable expressions, and expressions that read only declared
 * inputs. Fails loudly with every problem found, never with a partial ruleset.
 */
export function loadRuleset(data: unknown): LoadedRuleset {
  if (!validateSchema(data)) {
    const problems = (validateSchema.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`);
    throw new RulesetError('Ruleset does not match the schema', problems);
  }
  const ruleset = data;
  const problems: string[] = [];
  const rules = new Map<string, LoadedRule>();

  for (const rule of ruleset.rules) {
    if (rules.has(rule.id)) { problems.push(`${rule.id}: duplicate rule id`); continue; }
    const declared = new Set((rule.inputs ?? []).map((i) => i.name));
    const prep = (src: string, where: string): Compiled | undefined => {
      try {
        const c = compile(src);
        for (const name of c.inputs) {
          if (!declared.has(name)) problems.push(`${rule.id} ${where}: '${name}' is not a declared input`);
        }
        return c;
      } catch (err) {
        problems.push(`${rule.id} ${where}: ${(err as Error).message}`);
        return undefined;
      }
    };
    const loaded: LoadedRule = { rule };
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
  return { ruleset, rules };
}
