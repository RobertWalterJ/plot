import type { Ruleset } from './types.ts';

export interface CustomRulesetMeta {
  id: string;
  name: string;
  jurisdiction: string;
  document: string;
  sourceVersion?: string;
}

/**
 * Start a user-entered ruleset for a jurisdiction that has no preset.
 *
 * Copying a preset keeps its rule ids, inputs and structure, so generators work
 * unchanged; the user then replaces values and citations with their own by-law's.
 * Every copied rule drops back to 'transcribed', because a copied value is not
 * a verified value for the new jurisdiction.
 */
export function startCustomRuleset(meta: CustomRulesetMeta, from?: Ruleset): Ruleset {
  const copy: Ruleset = from ? structuredClone(from) : { id: '', name: '', jurisdiction: '', document: '', sourceVersion: '', rules: [] };
  copy.id = meta.id;
  copy.name = meta.name;
  copy.jurisdiction = meta.jurisdiction;
  copy.document = meta.document;
  copy.sourceVersion = meta.sourceVersion ?? 'User entered';
  copy.custom = true;
  delete copy.sourceUrl;
  copy.review = from
    ? `Started from '${from.id}'. Values and citations still show the original until edited.`
    : 'User entered.';
  for (const rule of copy.rules) rule.status = 'transcribed';
  return copy;
}
