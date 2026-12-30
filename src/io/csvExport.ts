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
    ['description', 'lots_or_blocks', 'units', 'blocks_with_units_not_set', 'area_m2', 'percent_of_site'],
    ...schedule.rows.map((r) => [r.label, r.count, r.units, r.open ?? null, r.area.toFixed(2), r.percent.toFixed(2)]),
    ['Total', schedule.total.count, schedule.total.units, schedule.rows.reduce((n, r) => n + (r.open ?? 0), 0) || null, schedule.total.area.toFixed(2), schedule.total.percent.toFixed(2)],
  ]);
}

/** The zoning table of one apartment block: each rule against what is drawn. No planning opinion. */
export function zoningTableCsv(block: string, zone: string | null, rows: readonly TableRow[]): string {
  return csv([
    ['block', 'zone', 'rule', 'required', 'proposed', 'unit', 'result', 'difference', 'whose_rule', 'source', 'link'],
    ...rows.map((r) => [block, zone ?? '', r.rule, r.required, r.proposed, r.unit, r.result, r.difference, r.whose, r.source, r.link]),
  ]);
}

/** How much of a lot's outline is on the street (m). The frontage a by-law measures at the setback can be far longer where a lot widens behind the street. */
export const streetLine = (l: Pick<Lot, 'lines'>): number => l.lines.reduce((n, x) => n + (x.role === 'front' ? Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) : 0), 0);

/** `past`: the land of each lot past the depth wanted (m2), by lot id, where the plan has been read for it. */
export function lotTableCsv(lots: readonly Lot[], past?: ReadonlyMap<string, number>): string {
  return csv([
    ['lot', 'street_block', 'typology', 'kind', 'zone', 'units', 'frontage_m', 'street_line_m', 'depth_m', 'area_m2', 'corner', 'status', ...(past ? ['past_depth_m2', 'to_review'] : [])],
    ...lots.map((l) => [l.number, l.block, l.typology, l.kind, l.zone, l.units, l.frontage.toFixed(2), streetLine(l).toFixed(2), l.depth.toFixed(2), coordArea(l.polygon).toFixed(2), l.corner, l.status, ...(past ? [(past.get(l.id) ?? 0).toFixed(2), l.review ?? ''] : [])]),
  ]);
}
