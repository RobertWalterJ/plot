/**
 * Custom rulesets (SPEC section 14, Phase 6): the user's own municipalities,
 * kept in the browser under a plot: key. Each entry holds the last valid
 * ruleset (the one generators use) and, while an edit does not validate, a
 * draft. An invalid ruleset is never made active; the draft is kept so the
 * user can fix it. Pure functions apart from load and persist.
 */
import { loadRuleset, RulesetError, startCustomRuleset, type CustomRulesetMeta, type Ruleset } from '../rules/index.ts';
import { DEFAULTS } from './defaults.ts';

/** The three kinds a project picks one of, and the supporting standards that yield and grading read (one preset each for now). */
export type CoreKind = 'zoning' | 'accessibility' | 'engineering';
export const SUPPORT_KINDS = ['parkland-act', 'parkland-municipal', 'persons-per-unit', 'density-targets', 'grading', 'stormwater', 'water-balance', 'excess-soil'] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number];
export type RulesetKind = CoreKind | SupportKind;
export const RULESET_KINDS: readonly RulesetKind[] = ['zoning', 'accessibility', 'engineering', ...SUPPORT_KINDS];

export interface CustomEntry {
  id: string;
  kind: RulesetKind;
  /** The valid ruleset in use. */
  ruleset: Ruleset;
  /** Edits that do not validate yet; shown in the editor, never used by generators. */
  draft?: Ruleset;
  /** Changes whenever `ruleset` does, so workers know to reload it. */
  rev: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadCustoms(storage: Store | undefined = globalThis.localStorage): CustomEntry[] {
  try {
    const raw = storage?.getItem(DEFAULTS.rulesetsKey);
    if (!raw) return [];
    const d = JSON.parse(raw) as { rulesets?: CustomEntry[] };
    return Array.isArray(d.rulesets) ? d.rulesets.filter((e) => e && typeof e.id === 'string' && e.ruleset && Array.isArray(e.ruleset.rules) && RULESET_KINDS.includes(e.kind)) : [];
  } catch {
    return [];
  }
}

export function persistCustoms(list: readonly CustomEntry[], storage: Store | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(DEFAULTS.rulesetsKey, JSON.stringify({ v: 1, rulesets: list }));
  } catch {
    /* storage full or blocked: best effort */
  }
}

/** Every problem that stops this from loading as a ruleset (empty when it is valid). */
export function problemsOf(r: unknown): string[] {
  try {
    loadRuleset(r);
    return [];
  } catch (e) {
    if (e instanceof RulesetError) return e.problems.length ? e.problems : [e.message];
    return [e instanceof Error ? e.message : String(e)];
  }
}

/** Several rulesets (the files of one preset) as one, rules and options in order. */
export function mergeRulesets(parts: readonly Ruleset[]): Ruleset {
  const first = structuredClone(parts[0]!);
  for (const p of parts.slice(1)) {
    first.rules.push(...structuredClone(p.rules));
    if (p.options?.length) first.options = [...(first.options ?? []), ...structuredClone(p.options)];
  }
  return first;
}

const nextRev = (list: readonly CustomEntry[], prev = 0) => Math.max(Date.now(), prev + 1, ...list.map((e) => e.rev + 1));

export interface NewRulesetMeta extends CustomRulesetMeta { sourceUrl?: string }

/**
 * Add a custom ruleset, started from `from` (a preset or the template) or
 * from nothing. Rejects an empty or duplicate id (taken ids include presets).
 */
export function addCustom(
  list: readonly CustomEntry[], takenIds: readonly string[], meta: NewRulesetMeta, kind: RulesetKind, from?: Ruleset,
): { list: CustomEntry[]; entry?: CustomEntry; problems: string[] } {
  const id = meta.id.trim();
  const problems: string[] = [];
  if (!id) problems.push('The id is empty.');
  if (takenIds.includes(id) || list.some((e) => e.id === id)) problems.push(`The id '${id}' is already used by another ruleset.`);
  if (problems.length) return { list: [...list], problems };
  const ruleset = startCustomRuleset({ ...meta, id }, from);
  if (meta.sourceUrl?.trim()) ruleset.sourceUrl = meta.sourceUrl.trim();
  const bad = problemsOf(ruleset);
  if (bad.length) return { list: [...list], problems: bad };
  const entry: CustomEntry = { id, kind, ruleset, rev: nextRev(list) };
  return { list: [...list, entry], entry, problems: [] };
}

/** Add an already-built ruleset (an import), if it is valid and its id is free. */
export function addImported(list: readonly CustomEntry[], takenIds: readonly string[], rs: Ruleset, kind: RulesetKind): { list: CustomEntry[]; entry?: CustomEntry; problems: string[] } {
  let id = rs.id;
  for (let n = 2; takenIds.includes(id) || list.some((e) => e.id === id); n++) id = `${rs.id}-${n}`;
  const ruleset: Ruleset = { ...structuredClone(rs), id, custom: true };
  const problems = problemsOf(ruleset);
  if (problems.length) return { list: [...list], problems };
  const entry: CustomEntry = { id, kind, ruleset, rev: nextRev(list) };
  return { list: [...list, entry], entry, problems: [] };
}

/**
 * Apply an edit to the draft (or the active ruleset). If the result is valid
 * it becomes the active ruleset and the draft is dropped; if not, it is kept
 * as the draft and the active ruleset is untouched.
 */
export function editCustom(list: readonly CustomEntry[], id: string, fn: (r: Ruleset) => Ruleset): { list: CustomEntry[]; problems: string[] } {
  let problems: string[] = [];
  const out = list.map((e) => {
    if (e.id !== id) return e;
    const edited = fn(structuredClone(e.draft ?? e.ruleset));
    edited.id = e.id; // the id is fixed once created
    problems = problemsOf(edited);
    if (problems.length) return { ...e, draft: edited };
    const { draft: _unused, ...rest } = e;
    void _unused;
    return { ...rest, ruleset: edited, rev: nextRev(list, e.rev) };
  });
  return { list: out, problems };
}

export const removeCustom = (list: readonly CustomEntry[], id: string): CustomEntry[] => list.filter((e) => e.id !== id);

/** Drop an unsaved draft and go back to the active ruleset. */
export const discardDraft = (list: readonly CustomEntry[], id: string): CustomEntry[] =>
  list.map((e) => { if (e.id !== id) return e; const { draft: _d, ...rest } = e; void _d; return rest; });
