/**
 * Design defaults for lot layout and the validity gate, read from rulesets/plot-design-defaults/lot-layout.json
 * (SPEC 7.3; OPEN_QUESTIONS Y18). Not by-law standards: every value sits in that file with its citation, so no limit
 * is written in code. Pure module.
 */
import data from '../../../rulesets/plot-design-defaults/lot-layout.json' with { type: 'json' };
import { loadRuleset, resolve, type LoadedRuleset } from '../../rules/index.ts';

export const DESIGN_DEFAULTS: LoadedRuleset = loadRuleset(data);

/** Value of a design default by rule id. */
export function designDefault(id: string): number {
  return resolve(DESIGN_DEFAULTS, id).value;
}

/** Citation of a design default, for violations that report it. */
export function designCitation(id: string) {
  const entry = DESIGN_DEFAULTS.rules.get(id);
  if (!entry) throw new Error(`Unknown design default '${id}'`);
  return entry.rule.citation;
}
