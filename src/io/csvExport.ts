import type { Lot } from '../generators/lots/index.ts';
import type { TableRow } from '../principles/zoningTest.ts';
import { coordArea } from '../drafting/drawing.ts';
import type { LandUseSchedule } from '../drafting/subdivisionPlan.ts';

/** CSV with a header row. Numbers are rounded here, at export time, and nowhere earlier. */
const cell = (v: string | number | boolean | null): string => {
  const s = v === null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

export function scheduleCsv(schedule: LandUseSchedule): string {
  return csv([
    ['description', 'lots_or_blocks', 'units', 'area_m2', 'percent_of_site'],
    ...schedule.rows.map((r) => [r.label, r.count, r.units, r.area.toFixed(2), r.percent.toFixed(2)]),
    ['Total', schedule.total.count, schedule.total.units, schedule.total.area.toFixed(2), schedule.total.percent.toFixed(2)],
  ]);
}

/** The zoning table of one apartment block: each rule against what is drawn. No planning opinion. */
export function zoningTableCsv(block: string, zone: string | null, rows: readonly TableRow[]): string {
  return csv([
    ['block', 'zone', 'rule', 'required', 'proposed', 'unit', 'result', 'difference', 'whose_rule', 'source', 'link'],
    ...rows.map((r) => [block, zone ?? '', r.rule, r.required, r.proposed, r.unit, r.result, r.difference, r.whose, r.source, r.link]),
  ]);
}

export function lotTableCsv(lots: readonly Lot[]): string {
  return csv([
    ['lot', 'block', 'typology', 'kind', 'zone', 'units', 'frontage_m', 'depth_m', 'area_m2', 'corner', 'status'],
    ...lots.map((l) => [l.number, l.block, l.typology, l.kind, l.zone, l.units, l.frontage.toFixed(2), l.depth.toFixed(2), coordArea(l.polygon).toFixed(2), l.corner, l.status]),
  ]);
}
