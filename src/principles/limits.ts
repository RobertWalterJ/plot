/**
 * How a plan is held against a figure: whose figure it is, where it was read, and how the result reads (SPEC Phase 17).
 * A figure from one project or one manufacturer is an example, never a rule. Pure functions.
 */
import { resolve, type LoadedRuleset } from '../rules/index.ts';

/** How a result reads: fine, a warning, a stop, or not tested because a figure is missing. */
export type Level = 'fine' | 'warn' | 'stop' | 'ask';
export type LimitBasis = 'code' | 'by-law' | 'guideline' | 'example' | 'suggestion';
export interface PlanCheck { item: string; label: string; level: Level; basis: LimitBasis; text: string; source: string; url?: string; ruleId: string }
export interface LimitRow { value: number; basis: LimitBasis; source: string; url?: string; ruleId: string; confirm: string }

/** A figure with whose it is and where it was read. */
export function ruleRow(rules: LoadedRuleset, id: string): LimitRow {
  const r = resolve(rules, id), c = r.citation, own = c.document === 'Plot design default', notes = rules.rules.get(r.ruleId)?.rule.notes ?? '';
  const basis: LimitBasis = own ? 'suggestion' : notes.startsWith('Example') ? 'example' : /Building Code/.test(c.document) ? 'code' : /By-law/.test(c.document) ? 'by-law' : 'guideline';
  return { value: r.value, ruleId: r.ruleId, basis, source: own ? c.document : `${c.document}, ${c.clause}`, confirm: notes.startsWith('Confirm') ? ` ${notes}` : '', ...(c.url ? { url: c.url } : {}) };
}
export const planCheck = (item: string, label: string, level: Level, l: LimitRow, text: string): PlanCheck => ({ item, label, level, basis: l.basis, text: text + (level === 'ask' ? '' : l.confirm), source: l.source, ruleId: l.ruleId, ...(l.url ? { url: l.url } : {}) });

const RANK: Level[] = ['stop', 'warn', 'ask', 'fine'];
/** One list from the same checks made on several things: for each, the result most in need of a look. */
export const worstChecks = (lists: readonly (readonly PlanCheck[])[]): PlanCheck[] =>
  [...new Set(lists.flatMap((l) => l.map((c) => c.item)))].map((i) => lists.flatMap((l) => l.filter((c) => c.item === i)).sort((a, b) => RANK.indexOf(a.level) - RANK.indexOf(b.level))[0]!);
