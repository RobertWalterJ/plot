/**
 * Persons per unit by unit category. Values come from a ruleset (for example
 * the Toronto development charge study) or from a table the user enters.
 */
import { resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { sourceOfRequirement, type Source } from './types.ts';

export type PersonsPerUnitSource =
  | { kind: 'ruleset'; rules: LoadedRuleset; ruleId?: string }
  | { kind: 'table'; table: Readonly<Record<string, number>> };

export const DEFAULT_PPU_RULE = 'ppu.persons';

export function personsPerUnit(src: PersonsPerUnitSource, category: string): { value: number; source: Source } | null {
  if (src.kind === 'table') {
    const v = src.table[category];
    return v === undefined ? null : { value: v, source: { kind: 'user' } };
  }
  const req = resolveIfApplicable(src.rules, src.ruleId ?? DEFAULT_PPU_RULE, { category });
  return req ? { value: req.value, source: sourceOfRequirement(req) } : null;
}
