import { bounds, type Polygon, type Pt } from '../geometry/index.ts';
import type { ParkingLayout } from '../generators/parking/index.ts';
import { coordArea, ringCentroidLocal, type Drawing } from './drawing.ts';
import { resolveLayers, type LayerOverrides } from './layers.ts';
import { Sheet, TEXT_MM, addNorthArrow, addScaleBar, addTable, addTitleBlock, type TitleFields } from './sheet.ts';
import { paragraphs } from './sheetKit.ts';

/** Default plot scale denominator for a site plan. */
export const DEFAULT_SITE_SCALE = 250;
/** Most aisle width dimension strings drawn (a drawing choice, to keep the sheet readable). */
const MAX_AISLE_DIMS = 8;
/** Accessible symbol circle radius as a share of the stall's short side. */
const SYMBOL_RADIUS_SHARE = 0.28;

export interface SitePlanInput {
  boundary: Polygon;
  layout: ParkingLayout;
  title?: TitleFields;
  /** Plot scale denominator, default 250. */
  scale?: number;
  layerMap?: LayerOverrides;
  /** Lines printed under the statistics: survey and title constraints the person chose to ignore (SPEC section 21). */
  surveyNotes?: string[];
}


/** Stalls, accessible stalls with aisles and symbols, islands, landscape, aisles and their dimension strings. */
export function drawParkingLayout(s: Sheet, layout: ParkingLayout, o: { dimTextMm?: number } = {}): void {
  for (const p of layout.landscape) s.polygon('planting', p);
  for (const p of layout.aisles) s.polygon('parkAisles', p);
  for (const p of layout.islands) s.polygon('parkIslands', p);
  for (const p of layout.accessAisles) s.polygon('parkAccessible', p);

  for (const st of layout.stalls) {
    if (st.kind === 'standard') { s.poly('parkStalls', st.ring, true); continue; }
    s.poly('parkAccessible', st.ring, true);
    // Accessible symbol: a circle with the stall type letter, sized from the stall itself.
    const c = ringCentroidLocal(st.ring);
    const e0 = Math.hypot(st.ring[1]!.x - st.ring[0]!.x, st.ring[1]!.y - st.ring[0]!.y);
    const e1 = Math.hypot(st.ring[2]!.x - st.ring[1]!.x, st.ring[2]!.y - st.ring[1]!.y);
    const r = Math.min(e0, e1) * SYMBOL_RADIUS_SHARE;
    s.circle('parkAccessible', c, r);
    s.text('parkAccessible', { x: c.x, y: c.y - r * 0.4 }, st.kind === 'accessible-a' ? 'A' : 'B', r * 0.8, { align: 'center' });
  }

  // Dimension strings: one standard stall (width and length) and the width of each rectangular drive aisle.
  const dimH = s.mm(o.dimTextMm ?? TEXT_MM.tiny);
  const first = layout.stalls.find((x) => x.kind === 'standard');
  if (first) {
    const r = first.ring;
    s.dim('dims', r[0]!, r[1]!, -s.mm(2.5), dimH);
    s.dim('dims', r[1]!, r[2]!, -s.mm(2.5), dimH);
  }
  let aisleDims = 0;
  for (const a of layout.aisles) {
    if (aisleDims >= MAX_AISLE_DIMS) break;
    const r = a.outer;
    if (r.length !== 4 || a.holes.length) continue;
    const len = (i: number) => Math.hypot(r[(i + 1) % 4]!.x - r[i]!.x, r[(i + 1) % 4]!.y - r[i]!.y);
    const i = len(0) <= len(1) ? 0 : 1; // the short edge is the aisle width
    s.dim('dims', r[i]!, r[(i + 1) % 4]!, s.mm(2.5), dimH);
    aisleDims++;
  }

}

export function buildSitePlan(input: SitePlanInput): Drawing {
  const { boundary, layout } = input;
  const scale = input.scale ?? DEFAULT_SITE_SCALE;
  const s = new Sheet(scale, resolveLayers(input.layerMap));
  for (const k of ['siteBoundary', 'parkStalls', 'tables', 'titleBlock', 'north', 'dims'] as const) s.register(k);

  s.polygon('siteBoundary', boundary);
  drawParkingLayout(s, layout);

  const b = bounds(boundary.outer);
  const x0 = b.maxX + s.mm(18);
  const top = b.maxY;
  addNorthArrow(s, { x: x0 + s.mm(10), y: top - s.mm(14) });
  addScaleBar(s, { x: x0 + s.mm(30), y: top - s.mm(12) });

  const m = layout.metrics;
  const f2 = (v: number) => v.toFixed(2);
  const rows: string[][] = [
    ['ITEM', 'REQUIRED', 'PROVIDED', 'UNIT', 'CHECK'],
    ['Site area', '', f2(coordArea(boundary)), 'm\u00b2', ''],
    ['Parking stalls', '', String(m.stalls), '', ''],
    ['Standard stalls', '', String(m.standard), '', ''],
    ['Accessible stalls, Type A', '', String(m.accessibleA), '', ''],
    ['Accessible stalls, Type B', '', String(m.accessibleB), '', ''],
    ['Landscape area', '', f2(m.landscapeArea), 'm\u00b2', ''],
    ['Landscape share of site', '', m.landscapePercent.toFixed(1), '%', ''],
    ['Aisle area per stall', '', f2(m.aislePerStall), 'm\u00b2', ''],
    ...m.table.map((t) => [
      t.label, t.required === undefined ? '' : f2(t.required), f2(t.provided), t.unit, t.ok === undefined ? '' : t.ok ? 'OK' : 'REVIEW',
    ]),
  ];
  const cols = [{ width: 60 }, { width: 20, align: 'right' as const }, { width: 22, align: 'right' as const }, { width: 12 }, { width: 16 }];
  const used = addTable(s, { x: x0, y: top - s.mm(34) }, cols, rows, { headerRows: 1, title: 'SITE STATISTICS' });
  const notes: Pt = { x: x0, y: top - s.mm(34) - used - s.mm(8) };
  const notesH = layout.violations.length === 0 ? 'NO RULE VIOLATIONS REPORTED' : `${layout.violations.length} RULE VIOLATION(S) REPORTED`;
  s.text('tables', notes, notesH, s.mm(TEXT_MM.small));
  let ty = notes.y - s.mm(10);
  if (input.surveyNotes?.length) ty -= paragraphs(s, 'tables', { x: x0, y: notes.y - s.mm(4) }, 130, input.surveyNotes, s.mm(TEXT_MM.small)) + s.mm(8);
  addTitleBlock(s, { x: x0, y: ty }, 130, { drawing: 'SITE PLAN', ...input.title });
  return s.drawing;
}
