/**
 * Constraint types and treatments (SPEC 21.12). Three fields, never merged:
 * the check status (state.ts), the treatment and type set here by the person,
 * and the evidence Plot computes. Type defaults come from the ruleset
 * rulesets/survey-constraint/type-defaults.json, whose limits are all open
 * questions until a maintainer attaches a source. Pure: no UI imports.
 */
import typeDefaults from '../../rulesets/survey-constraint/type-defaults.json' with { type: 'json' };
import { effectiveSettings, loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import type { Citation } from '../rules/types.ts';
import type { ConstraintKind, ConstraintType, Evidence, SurveyConstraint, Treatment } from './types.ts';

export type { ConstraintType, Treatment, TreatmentChoice } from './types.ts';
export const CONSTRAINT_TYPES: readonly ConstraintType[] = ['servicing', 'utility', 'access', 'other'];
export const TYPE_LABEL: Record<ConstraintType, string> = { servicing: 'Servicing', utility: 'Hydro or utility', access: 'Access', other: 'Other' };

export const TREATMENT_LABEL: Record<Treatment, string> = {
  'keep-road': 'Keep as road or driveway',
  'keep-through-way': 'Keep as paved through-way',
  release: 'Release or relocate by agreement',
  ignore: 'Ignore',
  'keep-soft': 'Keep as open soft landscaping',
  'count-landscaped': 'Count in landscaped area',
  convey: 'Convey',
  'keep-outside': 'Keep outside',
};

/** The treatments offered per kind (SPEC 21.12 table). Encroachments and possible unregistered items take none: the check status decides. */
export function treatmentsFor(kind: ConstraintKind): Treatment[] {
  switch (kind) {
    case 'right-of-way': return ['keep-road', 'keep-through-way', 'release', 'ignore'];
    case 'easement': return ['keep-soft', 'count-landscaped', 'ignore'];
    case 'reserve': case 'road-widening': return ['convey'];
    case 'limit-line': return ['keep-outside'];
    default: return [];
  }
}

/** Whether a kind takes a type the person confirms (easements only; a right-of-way is access by definition). */
export const hasType = (kind: ConstraintKind): boolean => kind === 'easement';

/** Words that suggest a type. A suggestion only: the person confirms it. */
const SERVICING = /\b(STORM|SANITARY|WATER\s?MAIN|SERVIC|SEWER|DRAINAGE|OVERLAND|MUNICIPAL)/;
const UTILITY = /\b(HYDRO|UTILIT|TELECOM|GAS|PIPELINE|TRANSMISSION|BELL|CABLE)/;
const ACCESS = /\b(ACCESS|PEDESTRIAN|WALKWAY|TRAIL|RIGHT\s+OF\s+WAY|R\.O\.W|INGRESS|EGRESS|MUTUAL\s+DRIVE|DRIVEWAY)/;

/** The type Plot proposes from the purpose words and label (SPEC 21.12): servicing, hydro or utility, access, or other. */
export function suggestType(c: SurveyConstraint): ConstraintType | null {
  if (c.kind === 'right-of-way') return 'access';
  if (!hasType(c.kind)) return null;
  const words = [...(c.statedPurpose ?? []), ...c.source.texts].join(' ').toUpperCase();
  if (c.subKind === 'utility-corridor' || UTILITY.test(words)) return 'utility';
  if (SERVICING.test(words)) return 'servicing';
  if (ACCESS.test(words)) return 'access';
  return 'other';
}

let loaded: LoadedRuleset | null = null;
/** The survey-constraint ruleset (kind survey-constraint). */
export function typeDefaultsRuleset(): LoadedRuleset {
  loaded ??= loadRuleset(typeDefaults);
  return loaded;
}

const OPTION: Record<string, string> = {
  'right-of-way': 'treatment_rightOfWay',
  servicing: 'treatment_easementServicing', utility: 'treatment_easementUtility', access: 'treatment_easementAccess', other: 'treatment_easementOther',
};

/** The default treatment for a kind and type, from the ruleset where it has one. Null when the kind takes no treatment. */
export function defaultTreatment(kind: ConstraintKind, type: ConstraintType | null, rules: LoadedRuleset = typeDefaultsRuleset()): Treatment | null {
  const offered = treatmentsFor(kind);
  if (!offered.length) return null;
  const optionId = kind === 'right-of-way' ? OPTION['right-of-way'] : kind === 'easement' ? OPTION[type ?? 'other'] : undefined;
  if (optionId && rules.options.has(optionId)) {
    const v = effectiveSettings(rules)[optionId] as Treatment;
    if (offered.includes(v)) return v;
  }
  return offered[0]!;
}

export interface TypeLimit { ruleId: string; title: string; citation: Citation; status: string; value: number }

const LIMIT_PREFIX: Record<ConstraintType, string> = { servicing: 'survey.limit.servicing.', utility: 'survey.limit.utility.', access: 'survey.limit.access.', other: 'survey.limit.other.' };

/** The default limits for a type, from the ruleset. Each carries its status; an open question shows as "no standard loaded". */
export function limitsFor(kind: ConstraintKind, type: ConstraintType | null, rules: LoadedRuleset = typeDefaultsRuleset()): TypeLimit[] {
  const t: ConstraintType | null = kind === 'right-of-way' ? 'access' : kind === 'easement' ? type ?? 'other' : null;
  if (!t) return [];
  return [...rules.rules.values()].filter((r) => r.rule.id.startsWith(LIMIT_PREFIX[t])).map((r) => ({
    ruleId: r.rule.id, title: r.rule.title, citation: r.rule.citation, status: r.rule.status, value: r.rule.value ?? 0,
  }));
}

/** The building limit of a type, for a building over an easement (SPEC 21.13). */
export function buildingLimit(kind: ConstraintKind, type: ConstraintType | null): TypeLimit | null {
  return limitsFor(kind, type).find((l) => l.ruleId.endsWith('.noBuilding')) ?? null;
}

/**
 * Which documents mention the constraint (SPEC 21.12). Without a pasted register (Phase 8) every drawing item is
 * "drawing only", unless two of its labels give lifecycle words that disagree, which is a conflict.
 */
export function evidenceOf(c: SurveyConstraint): Evidence {
  const words = c.lifecycleWords ?? [];
  const kinds = new Set(words.map((w) => (/RELEASED/.test(w) ? 'to-release' : /RELOCATED/.test(w) ? 'to-relocate' : /PROPOSED|FUTURE/.test(w) ? 'proposed' : /REMOVED|ABANDONED|DISCHARGED|DELETED/.test(w) ? 'removed' : 'existing')));
  if (kinds.size > 1) return 'conflict';
  return 'drawing only';
}

/** What Plot shows for an evidence state. Never "title confirmed". */
export const EVIDENCE_TEXT: Record<Evidence, string> = {
  'title and drawing': 'same instrument number appears on the drawing and in the register supplied',
  'drawing only': 'on the drawing only; no register supplied',
  'title only': 'in the register supplied, on no drawing',
  conflict: 'the documents disagree: which is current?',
};
