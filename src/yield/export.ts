/**
 * Export: a plain object for the UI to render and CSV for download. Values stay
 * unrounded in the object; CSV rounds at write time only, to `digits`.
 */
import type { Violation } from '../rules/index.ts';
import type { Comparison } from './compare.ts';
import type { LandBudget } from './landBudget.ts';
import type { Metric, Source } from './types.ts';
import type { YieldResult } from './yield.ts';

export function describeSource(s: Source): string {
  switch (s.kind) {
    case 'ruleset': return `${s.citation.document}, ${s.citation.clause} (rule ${s.ruleId}, ${s.status})${s.overriddenBy ? `, overridden by ${s.overriddenBy}` : ''}`;
    case 'user': return 'User input';
    case 'layout': return s.ref ? `Measured from layout (${s.ref})` : 'Measured from layout';
    case 'assumption': return `Assumption: ${s.note}`;
    case 'derived': return `Derived from ${s.from.join(', ')}${s.note ? `. ${s.note}` : ''}`;
  }
}

const finite = (v: number | null): number | null => (v !== null && Number.isFinite(v) ? v : null);

export interface YieldReport {
  id: string;
  label: string;
  estimate: boolean;
  metrics: { key: string; label: string; value: number | null; unit: string; source: string; sourceKind: Source['kind']; ruleId?: string; clause?: string; citationText?: string; note?: string }[];
  land: { grossM2: number; lines: { key: string; label: string; areaM2: number; percentOfGross: number; source: string }[] };
  violations: Violation[];
  notes: string[];
}

export function yieldReport(r: YieldResult): YieldReport {
  return {
    id: r.id, label: r.label, estimate: r.estimate,
    metrics: r.metrics.map((m) => ({
      key: m.key, label: m.label, value: finite(m.value), unit: m.unit, source: describeSource(m.source), sourceKind: m.source.kind,
      ...(m.source.kind === 'ruleset' ? { ruleId: m.source.ruleId, clause: m.source.citation.clause, citationText: m.source.citation.text } : {}),
      ...(m.note ? { note: m.note } : {}),
    })),
    land: { grossM2: r.land.grossM2, lines: r.land.lines.map((l) => ({ key: l.key, label: l.label, areaM2: l.areaM2, percentOfGross: l.percentOfGross, source: describeSource(l.source) })) },
    violations: r.violations.map((v) => ({ ...v, required: v.required, provided: v.provided })),
    notes: [...r.notes],
  };
}

const cell = (v: string | number | null): string => {
  const s = v === null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: (string | number | null)[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
const fmt = (v: number | null, digits: number): string | null => (v === null || !Number.isFinite(v) ? null : String(Number(v.toFixed(digits))));

export function yieldCsv(r: YieldResult, digits = 2): string {
  const rows: (string | number | null)[][] = [['key', 'label', 'value', 'unit', 'source', 'note']];
  for (const m of r.metrics as Metric[]) rows.push([m.key, m.label, fmt(m.value, digits), m.unit, describeSource(m.source), m.note ?? '']);
  if (r.partial) rows.push(['partial', 'Partial totals', null, '', '', r.partial]);
  for (const v of r.violations) rows.push([`violation.${v.ruleId}`, v.title, fmt(v.delta, digits), v.unit, `${v.citation.document}, ${v.citation.clause}`, `required ${fmt(v.required, digits)}, provided ${fmt(v.provided, digits)}`]);
  return csv(rows);
}

export function landBudgetCsv(b: LandBudget, digits = 2): string {
  const rows: (string | number | null)[][] = [['line', 'area_m2', 'percent_of_gross', 'source']];
  for (const l of b.lines) rows.push([l.label, fmt(l.areaM2, digits), fmt(l.percentOfGross, digits), describeSource(l.source)]);
  rows.push(['Gross site area', fmt(b.grossM2, digits), '100', describeSource(b.grossSource)]);
  return csv(rows);
}

export function comparisonCsv(c: Comparison, digits = 2): string {
  const head = ['key', 'label', 'unit', ...c.columns.map((x) => x.label), ...c.columns.slice(1).map((x) => `delta: ${x.label}`), ...c.columns.slice(1).map((x) => `delta %: ${x.label}`)];
  const rows: (string | number | null)[][] = [head];
  for (const r of c.rows) rows.push([r.key, r.label, r.unit, ...r.values.map((v) => fmt(v, digits)), ...r.deltas.slice(1).map((v) => fmt(v, digits)), ...r.percentDeltas.slice(1).map((v) => fmt(v, digits))]);
  rows.push(['violations', 'Violations', 'count', ...c.violationCounts, ...c.violationCounts.slice(1).map((n) => n - c.violationCounts[0]!), ...c.violationCounts.slice(1).map(() => null)]);
  return csv(rows);
}
