/** Pure edits to a ruleset's rules, for the ruleset editor. Each returns a new object. */
import type { Citation, InputDecl, Rule, RuleCase, Ruleset } from '../rules/index.ts';

export const UNITS = ['m', 'm2', 'count', 'ratio', 'percent', 'degrees', 'none'] as const;
export const STATUSES = ['transcribed', 'verified', 'under-appeal', 'open-question'] as const;

export const placeholderCitation = (document: string): Citation => ({
  document: document || 'Zoning by-law title',
  clause: 'Section and clause number',
  text: 'Paste the verbatim text of the provision here.',
});

export const blankRule = (rs: Pick<Ruleset, 'document' | 'rules'>): Rule => {
  let n = rs.rules.length + 1;
  while (rs.rules.some((r) => r.id === `rule.new${n}`)) n++;
  return { id: `rule.new${n}`, title: 'New rule', unit: 'm', comparator: 'min', citation: placeholderCitation(rs.document), status: 'transcribed', value: 0 };
};

export type RuleMode = 'value' | 'expr' | 'cases';
export const modeOf = (r: Rule): RuleMode => (r.cases ? 'cases' : r.expr !== undefined ? 'expr' : 'value');

/** Change how a rule gets its value, keeping what can be kept. */
export function setMode(r: Rule, mode: RuleMode): Rule {
  const { value: _v, expr: _e, cases: _c, ...rest } = r;
  void _v; void _e; void _c;
  if (mode === 'value') return { ...rest, value: r.value ?? 0 };
  if (mode === 'expr') return { ...rest, expr: r.expr ?? String(r.value ?? 0) };
  return { ...rest, cases: r.cases ?? [{ when: 'true', ...(r.expr !== undefined ? { expr: r.expr } : { value: r.value ?? 0 }) }] };
}

export const addCase = (r: Rule): Rule => ({ ...r, cases: [...(r.cases ?? []), { when: 'true', value: 0 }] });

export const removeCase = (r: Rule, i: number): Rule => ({ ...r, cases: (r.cases ?? []).filter((_, k) => k !== i) });

/** Move a case up (-1) or down (+1); order matters because the first case that holds wins. */
export function moveCase(r: Rule, i: number, dir: -1 | 1): Rule {
  const cases = [...(r.cases ?? [])];
  const j = i + dir;
  if (j < 0 || j >= cases.length) return r;
  [cases[i], cases[j]] = [cases[j]!, cases[i]!];
  return { ...r, cases };
}

/** Edit one case. `kind` switches between a plain value and an expression. */
export function patchCase(r: Rule, i: number, patch: Partial<RuleCase> & { kind?: 'value' | 'expr'; ownCitation?: boolean }, ruleCitation = r.citation): Rule {
  const cases = (r.cases ?? []).map((c, k) => {
    if (k !== i) return c;
    const { kind, ownCitation, ...rest } = patch;
    let next: RuleCase = { ...c };
    if (kind === 'value') { delete next.expr; next.value = c.value ?? 0; }
    if (kind === 'expr') { delete next.value; next.expr = c.expr ?? String(c.value ?? 0); }
    next = { ...next, ...rest };
    if (ownCitation === true && !next.citation) next = { ...next, citation: { ...ruleCitation } };
    if (ownCitation === false) { next = { ...next }; delete next.citation; }
    return next;
  });
  return { ...r, cases };
}

export const addInput = (r: Rule): Rule => ({ ...r, inputs: [...(r.inputs ?? []), { name: `input${(r.inputs?.length ?? 0) + 1}`, type: 'number' }] });

export function patchInput(r: Rule, i: number, patch: Partial<InputDecl>): Rule {
  const inputs = (r.inputs ?? []).map((d, k) => {
    if (k !== i) return d;
    const next: InputDecl = { ...d, ...patch };
    if (next.unit === undefined || (next.unit as string) === '') delete next.unit;
    if (next.enum === undefined || next.enum.length === 0) delete next.enum;
    if (!next.description) delete next.description;
    return next;
  });
  return { ...r, inputs: inputs.length ? inputs : undefined };
}

export function removeInput(r: Rule, i: number): Rule {
  const inputs = (r.inputs ?? []).filter((_, k) => k !== i);
  const { inputs: _i, ...rest } = r;
  void _i;
  return inputs.length ? { ...rest, inputs } : rest;
}

/** "RD, RS | RT" as a list; numbers for number inputs. Empty text means no list. */
export function parseEnum(text: string, type: InputDecl['type']): (string | number)[] | undefined {
  const parts = text.split(/[,|]/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return undefined;
  return type === 'number' ? parts.map((p) => Number(p)) : parts;
}

export const enumText = (d: InputDecl) => (d.enum ?? []).join(', ');

/** Replace one rule by index. */
export const patchRule = (rs: Ruleset, i: number, fn: (r: Rule) => Rule): Ruleset => ({ ...rs, rules: rs.rules.map((r, k) => (k === i ? fn(r) : r)) });
export const removeRuleAt = (rs: Ruleset, i: number): Ruleset => ({ ...rs, rules: rs.rules.filter((_, k) => k !== i) });
export const addRule = (rs: Ruleset): Ruleset => ({ ...rs, rules: [...rs.rules, blankRule(rs)] });

/** A citation field edit; url and amendedBy are dropped when blank. */
export function patchCitation(c: Citation, patch: Partial<Pick<Citation, 'document' | 'clause' | 'text' | 'url'>>): Citation {
  const next = { ...c, ...patch };
  if (!next.url) delete next.url;
  return next;
}
