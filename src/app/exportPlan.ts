/**
 * Export options and the drafting calls behind the Export panel (SPEC
 * section 11). Pure functions: given the current result and the sheet
 * choices, build the drawing at the scale it will print at, and say whether
 * it fits the sheet.
 */
import type { Polygon, Pt } from '../geometry/index.ts';
import type { PhaseArea } from '../principles/blockPlan.ts';
import { coordArea, type Drawing, type Extents, isEmptyExtents } from '../drafting/drawing.ts';
import { buildSitePlan } from '../drafting/sitePlan.ts';
import { subdivisionPlan, type LandUseSchedule } from '../drafting/subdivisionPlan.ts';
import type { TitleFields } from '../drafting/sheet.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import type { LotResult } from '../generators/lots/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { OtherBlock } from '../principles/landHoldings.ts';
import { drawingToGeoJson } from '../io/geojsonExport.ts';
import { lotTableCsv, scheduleCsv } from '../io/csvExport.ts';
import { writeDxf } from '../io/dxfWrite.ts';
import { chooseScale, planPdf, sheetSize, SHEET_MARGIN_MM, STANDARD_SCALES, type Orientation, type SheetSize } from '../io/pdfWrite.ts';
import { DEFAULTS } from './defaults.ts';
import { HOME_USES, LATER_USES } from './brief.ts';
import type { FabricResult } from './subdivide.ts';

export const SHEETS: SheetSize[] = ['A1', 'A2', 'A3', 'A4', 'ARCH-D'];
/** Plan scales offered: 1:250 to 1:5000. */
export const EXPORT_SCALES: readonly number[] = STANDARD_SCALES.filter((s) => s >= 250);

export interface ExportSettings {
  sheet: SheetSize;
  orientation: Orientation;
  /** Scale denominator, or null to let the sheet choose. */
  scale: number | null;
  /** Title block fields. Blank means the sheet's generic placeholder. Nothing is prefilled. */
  title: { project: string; drawnBy: string; date: string; sheet: string };
}

export const defaultExportSettings = (): ExportSettings => ({
  sheet: 'A1', orientation: 'landscape', scale: null, title: { project: '', drawnBy: '', date: '', sheet: '' },
});

/** Merge saved settings over the defaults, dropping anything that is not valid. */
export function mergeExportSettings(raw: unknown): ExportSettings {
  const d = defaultExportSettings();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<ExportSettings>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    sheet: SHEETS.includes(r.sheet as SheetSize) ? (r.sheet as SheetSize) : d.sheet,
    orientation: r.orientation === 'portrait' ? 'portrait' : 'landscape',
    scale: typeof r.scale === 'number' && EXPORT_SCALES.includes(r.scale) ? r.scale : null,
    title: { project: str(r.title?.project), drawnBy: str(r.title?.drawnBy), date: str(r.title?.date), sheet: str(r.title?.sheet) },
  };
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadExportSettings(storage: Store | undefined = globalThis.localStorage): ExportSettings {
  try {
    const raw = storage?.getItem(DEFAULTS.exportKey);
    const parsed = raw ? (JSON.parse(raw) as { settings?: unknown }) : undefined;
    return mergeExportSettings(parsed?.settings);
  } catch {
    return defaultExportSettings();
  }
}

export function persistExportSettings(s: ExportSettings, storage: Store | undefined = globalThis.localStorage): void {
  try { storage?.setItem(DEFAULTS.exportKey, JSON.stringify({ v: 1, settings: s })); } catch { /* best effort */ }
}

/** Title block fields the user filled in; blank ones are left out so the sheet shows its placeholder. */
export function titleFields(t: ExportSettings['title']): TitleFields {
  const out: TitleFields = {};
  if (t.project.trim()) out.project = t.project.trim();
  if (t.drawnBy.trim()) out.drawnBy = t.drawnBy.trim();
  if (t.date.trim()) out.date = t.date.trim();
  if (t.sheet.trim()) out.sheet = t.sheet.trim();
  return out;
}

export interface FitInfo { fits: boolean; widthMm: number; heightMm: number; availW: number; availH: number }

/** The paper size a drawing takes at a scale, against the room inside the sheet margins. */
export function fitInfo(ext: Extents, scale: number, sheet: SheetSize, orientation: Orientation): FitInfo {
  const size = sheetSize(sheet, orientation);
  const availW = size.w - 2 * SHEET_MARGIN_MM, availH = size.h - 2 * SHEET_MARGIN_MM;
  const widthMm = isEmptyExtents(ext) ? 0 : ((ext.max.x - ext.min.x) * 1000) / scale;
  const heightMm = isEmptyExtents(ext) ? 0 : ((ext.max.y - ext.min.y) * 1000) / scale;
  return { fits: widthMm <= availW + 1e-9 && heightMm <= availH + 1e-9, widthMm, heightMm, availW, availH };
}

/**
 * The largest scale in the list at which the drawing, built at that scale
 * (so its text and side panel are paper sized), fits the sheet. The drawing
 * grows with the scale denominator, so fit is searched by bisection.
 */
export function pickScale(
  build: (scale: number) => Drawing, sheet: SheetSize, orientation: Orientation, candidates: readonly number[] = EXPORT_SCALES,
): { scale: number; fits: boolean } {
  const fitsAt = (sc: number) => {
    const c = chooseScale(build(sc).extents, sheet, orientation);
    return c.fits && c.scale <= sc;
  };
  let lo = 0, hi = candidates.length - 1;
  if (!fitsAt(candidates[hi]!)) return { scale: candidates[hi]!, fits: false };
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fitsAt(candidates[mid]!)) hi = mid; else lo = mid + 1;
  }
  return { scale: candidates[lo]!, fits: true };
}

/** What the block plan needs besides the layout. */
export interface Phasing { phases: readonly PhaseArea[]; future: readonly Pt[]; circle: (roadClass: string) => number | null; /** What the sheet says is preferred or still to be settled. */ unsettled?: readonly string[]; key: string }

export type ExportSource =
  | { mode: 'subdivision'; site: Polygon; roads: RoadResult; fabric: FabricResult; /** The project's blocks with no lots cut from them. */ others?: readonly OtherBlock[]; /** The land of each lot past the depth wanted (m2), by lot id (planEvaluation.ts). */ past?: ReadonlyMap<string, number>; typologyLabels: Record<string, string>; /** What each street is called (planNames.ts). */ streetNames?: ReadonlyMap<string, string>; surveyNotes?: string[]; phasing?: Phasing }
  | { mode: 'parking'; boundary: Polygon; layout: ParkingLayout; surveyNotes?: string[] };

export interface ExportPlan {
  drawing: Drawing;
  scale: number;
  auto: boolean;
  fit: FitInfo;
  schedule?: LandUseSchedule;
  lotCount: number;
}

/** Homes in each planned block meant for homes; null where the number is not known, which is never none. A park or a pond has no entry. */
export const blockUnitsOf = (f: Pick<FabricResult, 'placed'>): Record<string, number | null> => Object.fromEntries((f.placed ?? []).flatMap((b): [string, number | null][] => (b.homesOpen || LATER_USES.includes(b.use) ? [[b.id, null]] : (HOME_USES as readonly string[]).includes(b.use) || b.homes ? [[b.id, b.homes]] : [])));

export const lotResultOf = (f: FabricResult): LotResult => ({
  lots: f.lots, remnants: f.remnants, mix: f.mix, maxMixGap: f.maxMixGap,
  metrics: { lots: f.metrics.lots, units: f.metrics.units, blockArea: f.metrics.lotBlockArea, lotArea: f.metrics.lotArea, unitsPerHa: f.metrics.unitsPerHa },
  violations: f.violations, notes: f.notes,
});

/** Build the drawing at the scale it will print at. Subdivision mode includes walkways, open space and apartment massing when present. */
export function buildExport(src: ExportSource, s: ExportSettings): ExportPlan {
  const title = titleFields(s.title);
  const make = (scale: number): { drawing: Drawing; schedule?: LandUseSchedule } => {
    if (src.mode === 'parking') return { drawing: buildSitePlan({ boundary: src.boundary, layout: src.layout, title, scale, surveyNotes: src.surveyNotes }) };
    const p = subdivisionPlan({
      site: src.site, roads: src.roads, lots: lotResultOf(src.fabric), walkways: src.fabric.walkways, lanes: src.fabric.lanes, openSpace: src.fabric.openSpace,
      massings: src.fabric.massings, others: src.others, title, scale, typologyLabels: src.typologyLabels, surveyNotes: src.surveyNotes, streetNames: src.streetNames, blockUnits: blockUnitsOf(src.fabric),
    });
    return { drawing: p.drawing, schedule: p.schedule };
  };
  const auto = s.scale === null;
  const picked = auto ? pickScale((sc) => make(sc).drawing, s.sheet, s.orientation) : { scale: s.scale!, fits: true };
  const built = make(picked.scale);
  return {
    drawing: built.drawing, scale: picked.scale, auto, fit: fitInfo(built.drawing.extents, picked.scale, s.sheet, s.orientation),
    schedule: built.schedule, lotCount: src.mode === 'subdivision' ? src.fabric.lots.length : 0,
  };
}

const cell = (v: string | number): string => {
  const t = String(v);
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** Parking statistics as CSV, with a header row. Rounding happens here, at export time. */
export function parkingStatsCsv(boundary: Polygon, layout: ParkingLayout): string {
  const m = layout.metrics;
  const f2 = (v: number) => v.toFixed(2);
  const rows: (string | number)[][] = [
    ['item', 'required', 'provided', 'unit', 'check'],
    ['Site area', '', f2(coordArea(boundary)), 'm2', ''],
    ['Parking stalls', '', m.stalls, '', ''],
    ['Standard stalls', '', m.standard, '', ''],
    ['Accessible stalls, Type A', '', m.accessibleA, '', ''],
    ['Accessible stalls, Type B', '', m.accessibleB, '', ''],
    ['Landscape area', '', f2(m.landscapeArea), 'm2', ''],
    ['Landscape share of site', '', m.landscapePercent.toFixed(1), '%', ''],
    ['Aisle area per stall', '', f2(m.aislePerStall), 'm2', ''],
    ...m.table.map((t) => [t.label, t.required === undefined ? '' : f2(t.required), f2(t.provided), t.unit, t.ok === undefined ? '' : t.ok ? 'OK' : 'REVIEW']),
  ];
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export type ExportKind = 'dxf' | 'pdf' | 'geojson' | 'csv-schedule' | 'csv-lots' | 'csv-stats';

export interface ExportFile { name: string; mime: string; data: string | Uint8Array }

/** The file for one export button. */
export function exportFile(kind: ExportKind, src: ExportSource, s: ExportSettings, plan: ExportPlan): ExportFile {
  const base = src.mode === 'subdivision' ? 'plot-draft-plan' : 'plot-site-plan';
  switch (kind) {
    case 'dxf': return { name: `${base}.dxf`, mime: 'application/dxf', data: writeDxf(plan.drawing) };
    case 'pdf': return { name: `${base}.pdf`, mime: 'application/pdf', data: planPdf(plan.drawing, { sheet: s.sheet, orientation: s.orientation, scale: plan.scale }).bytes };
    case 'geojson': return { name: `${base}.geojson`, mime: 'application/geo+json', data: JSON.stringify(drawingToGeoJson(plan.drawing)) };
    case 'csv-schedule':
      if (!plan.schedule) throw new Error('No land use schedule in this mode.');
      return { name: 'plot-land-use-schedule.csv', mime: 'text/csv', data: scheduleCsv(plan.schedule) };
    case 'csv-lots':
      if (src.mode !== 'subdivision') throw new Error('No lot table in this mode.');
      return { name: 'plot-lot-table.csv', mime: 'text/csv', data: lotTableCsv(src.fabric.lots, src.past) };
    case 'csv-stats':
      if (src.mode !== 'parking') throw new Error('No parking statistics in this mode.');
      return { name: 'plot-parking-statistics.csv', mime: 'text/csv', data: parkingStatsCsv(src.boundary, src.layout) };
  }
}
