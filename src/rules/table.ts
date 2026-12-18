/**
 * Rulesets as tables (SPEC section 14, Phase 6). A zoning-as-code source, a
 * spreadsheet a reviewer keeps, or a script that compiles a by-law can hand
 * Plot a CSV with one row per rule, or one row per case of a conditional
 * rule. rulesetFromTable turns it into a ruleset; loadRuleset then checks it
 * like any other. rulesetToTable writes a ruleset back out the same way.
 *
 * Columns (header row, any order, case ignored):
 *   rule_id, title, unit, comparator, inputs, when, value, expr,
 *   clause, text, url, status, description
 *
 * - Rows sharing a rule_id are the cases of that rule, in order. title, unit,
 *   comparator, inputs, status and description come from its first row.
 * - inputs: "name:type[:unit][=a|b|c]" separated by semicolons, e.g.
 *   "zone:string=RD|RS|RT; lotDepth:number:m".
 * - A row gives a value or an expr. A rule with one row and no `when` is a
 *   plain rule; otherwise every row needs a `when`.
 * - clause, text and url are the row's citation, quoted verbatim from the
 *   by-law. Pure functions.
 */
import type { InputDecl, Rule, RuleCase, RuleStatus, Ruleset, Unit, Comparator, Citation } from './types.ts';
import type { CustomRulesetMeta } from './custom.ts';

export interface TableImport {
  ruleset: Ruleset;
  /** Rows or cells that could not be used, with the line number. Empty when clean. */
  problems: string[];
}

const COLUMNS = ['rule_id', 'title', 'unit', 'comparator', 'inputs', 'when', 'value', 'expr', 'clause', 'text', 'url', 'status', 'description'] as const;
type Column = (typeof COLUMNS)[number];

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(src: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const text = src.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

function parseInputs(src: string, line: number, problems: string[]): InputDecl[] {
  const out: InputDecl[] = [];
  for (const part of src.split(';').map((s) => s.trim()).filter(Boolean)) {
    const [decl, choices] = part.split('=');
    const [name, type, unit] = decl!.split(':').map((s) => s.trim());
    if (!name || !type || !['number', 'string', 'boolean'].includes(type)) { problems.push(`line ${line}: input '${part}' should be name:type[:unit][=a|b]`); continue; }
    const d: InputDecl = { name, type: type as InputDecl['type'] };
    if (unit) d.unit = unit as Unit;
    if (choices) d.enum = choices.split('|').map((s) => s.trim()).map((s) => (type === 'number' ? Number(s) : s)) as InputDecl['enum'];
    out.push(d);
  }
  return out;
}

export function rulesetFromTable(csv: string, meta: CustomRulesetMeta): TableImport {
  const problems: string[] = [];
  const rows = parseCsv(csv);
  const header = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const col = new Map<Column, number>();
  header.forEach((h, i) => { if ((COLUMNS as readonly string[]).includes(h)) col.set(h as Column, i); });
  for (const need of ['rule_id', 'title', 'unit', 'comparator', 'clause', 'text'] as const) if (!col.has(need)) problems.push(`header: missing column '${need}'`);
  const get = (r: string[], c: Column) => (col.has(c) ? (r[col.get(c)!] ?? '').trim() : '');

  const groups = new Map<string, { line: number; row: string[] }[]>();
  rows.forEach((r, i) => {
    const id = get(r, 'rule_id');
    if (!id) { problems.push(`line ${i + 2}: no rule_id`); return; }
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push({ line: i + 2, row: r });
  });

  const rules: Rule[] = [];
  for (const [id, group] of groups) {
    const first = group[0]!.row;
    const line = group[0]!.line;
    const citation = (r: string[]): Citation => {
      const c: Citation = { document: meta.document, clause: get(r, 'clause'), text: get(r, 'text') };
      const url = get(r, 'url');
      if (url) c.url = url;
      return c;
    };
    const status = (get(first, 'status') || 'transcribed') as RuleStatus;
    const rule: Rule = {
      id,
      title: get(first, 'title'),
      unit: get(first, 'unit') as Unit,
      comparator: get(first, 'comparator') as Comparator,
      citation: citation(first),
      status,
    };
    const desc = get(first, 'description');
    if (desc) rule.description = desc;
    const inputs = parseInputs(get(first, 'inputs'), line, problems);
    if (inputs.length) rule.inputs = inputs;

    const valueOf = (r: string[], ln: number): { value?: number; expr?: string } => {
      const v = get(r, 'value'), e = get(r, 'expr');
      if (v && e) problems.push(`line ${ln}: give a value or an expr, not both`);
      if (v) { const n = Number(v); if (!Number.isFinite(n)) problems.push(`line ${ln}: value '${v}' is not a number`); return { value: n }; }
      if (e) return { expr: e };
      problems.push(`line ${ln}: no value or expr`);
      return {};
    };

    if (group.length === 1 && !get(first, 'when')) {
      Object.assign(rule, valueOf(first, line));
    } else {
      const cases: RuleCase[] = [];
      for (const { row, line: ln } of group) {
        const when = get(row, 'when');
        if (!when) problems.push(`line ${ln}: ${id} has several rows, so each needs a 'when'`);
        cases.push({ when: when || 'false', ...valueOf(row, ln), citation: citation(row) });
      }
      rule.cases = cases;
    }
    rules.push(rule);
  }

  const ruleset: Ruleset = {
    id: meta.id,
    name: meta.name,
    jurisdiction: meta.jurisdiction,
    document: meta.document,
    sourceVersion: meta.sourceVersion ?? 'Imported table',
    custom: true,
    review: 'Imported from a table. Check every value and citation against the by-law before relying on it.',
    rules,
  };
  return { ruleset, problems };
}

/** Write a ruleset as a table that rulesetFromTable reads back. Options and rounding are not carried. */
export function rulesetToTable(rs: Ruleset): string {
  const lines = [COLUMNS.join(',')];
  const inputs = (r: Rule) => (r.inputs ?? []).map((i) => `${i.name}:${i.type}${i.unit ? `:${i.unit}` : ''}${i.enum ? `=${i.enum.join('|')}` : ''}`).join('; ');
  for (const r of rs.rules) {
    const base = (c: Citation, when: string, value: number | undefined, expr: string | undefined, first: boolean) => {
      const cells: Record<Column, string> = {
        rule_id: r.id, title: first ? r.title : '', unit: first ? r.unit : '', comparator: first ? r.comparator : '', inputs: first ? inputs(r) : '',
        when, value: value === undefined ? '' : String(value), expr: expr ?? '', clause: c.clause, text: c.text, url: c.url ?? '',
        status: first ? r.status : '', description: first ? r.description ?? '' : '',
      };
      lines.push(COLUMNS.map((k) => csvCell(cells[k])).join(','));
    };
    if (r.cases) r.cases.forEach((c, i) => base(c.citation ?? r.citation, c.when, c.value, c.expr, i === 0));
    else base(r.citation, '', r.value, r.expr, true);
  }
  return lines.join('\n') + '\n';
}
