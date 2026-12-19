/**
 * The formal sheets of the Draft step: draft plan, registered plan and site
 * plan, built from the current result with the builders in src/drafting.
 * Building is synchronous and takes well under a second on the sample sites,
 * so the result is memoized by the identity of its inputs (the canvas and the
 * Export panel ask for the same sheet) rather than moved to a worker.
 */
import type { Drawing } from '../drafting/drawing.ts';
import { buildDraftPlanSheet } from '../drafting/draftPlanSheet.ts';
import { buildRegisteredPlanSheet } from '../drafting/registeredPlanSheet.ts';
import { buildSitePlanSheet } from '../drafting/sitePlanSheet.ts';
import { drawingToGeoJson } from '../io/geojsonExport.ts';
import { writeDxf } from '../io/dxfWrite.ts';
import { writePdfExact } from '../io/pdfWrite.ts';
import { lotResultOf, titleFields, type ExportFile, type ExportSettings, type ExportSource } from './exportPlan.ts';
import type { SheetOptions } from './sheetOptions.ts';
import type { ViewId } from './views.ts';

export interface FormalSheet { drawing: Drawing; viewId: ViewId; summary: string; error?: undefined }
export interface FormalSheetError { error: string }

const FILE_BASE: Partial<Record<ViewId, string>> = { 'draft-plan': 'plot-draft-plan-sheet', 'registered-plan': 'plot-registered-plan-sheet', 'site-plan': 'plot-site-plan-sheet' };

const mm = (n: number) => String(Math.round(n));

function make(viewId: ViewId, src: ExportSource, s: ExportSettings, o: SheetOptions): FormalSheet {
  const t = titleFields(s.title);
  if (src.mode === 'subdivision') {
    const lots = lotResultOf(src.fabric);
    if (viewId === 'draft-plan') {
      const r = buildDraftPlanSheet({
        site: src.site, roads: src.roads, lots, walkways: src.fabric.walkways, openSpace: src.fabric.openSpace,
        title: { project: t.project, drawnBy: t.drawnBy, date: t.date, sheet: t.sheet }, typologyLabels: src.typologyLabels, lotTable: o.lotTable, surveyNotes: src.surveyNotes,
      });
      return { drawing: r.drawing, viewId, summary: `${r.info.sheet}, ${mm(r.info.sheetMm.w)} by ${mm(r.info.sheetMm.h)} mm at 1:${r.info.scale}` };
    }
    if (viewId === 'registered-plan') {
      const r = buildRegisteredPlanSheet({
        site: src.site, roads: src.roads, lots, walkways: src.fabric.walkways, openSpace: src.fabric.openSpace,
        lroDivision: o.lroDivision || undefined, purposeLabels: o.purposeLabels, title: { date: t.date }, surveyNotes: src.surveyNotes,
      });
      return { drawing: r.drawing, viewId, summary: `${mm(r.info.sheetMm.w)} by ${mm(r.info.sheetMm.h)} mm at 1:${r.info.scale}${r.info.withinLimits ? '' : ', outside the size limits'}` };
    }
  } else if (viewId === 'site-plan') {
    const r = buildSitePlanSheet({
      boundary: src.boundary, parking: src.layout, statsPreset: o.statsPreset, notePack: o.hamiltonNotes ? 'hamilton' : undefined, surveyNotes: src.surveyNotes,
      title: { project: t.project, drawnBy: t.drawnBy, date: t.date, sheet: t.sheet },
    });
    return { drawing: r.drawing, viewId, summary: `${r.info.sheet}, ${mm(r.info.sheetMm.w)} by ${mm(r.info.sheetMm.h)} mm at 1:${r.info.scale}` };
  }
  throw new Error('This view does not apply to the current mode.');
}

let last: { key: unknown[]; value: FormalSheet | FormalSheetError } | undefined;

/** The sheet for a view, or null when the view has none. Memoized on the identity of the source parts, settings and options. */
export function formalSheet(viewId: ViewId, src: ExportSource | null, s: ExportSettings, o: SheetOptions): FormalSheet | FormalSheetError | null {
  if (viewId === 'mockup' || !src) return null;
  // The site polygon and label map are rebuilt on every call, so key on the results derived from them.
  const parts = src.mode === 'subdivision' ? [src.roads, src.fabric, JSON.stringify(src.typologyLabels)] : [src.layout];
  const key = [viewId, s, o, JSON.stringify(src.surveyNotes ?? []), ...parts];
  if (last && last.key.length === key.length && last.key.every((k, i) => k === key[i])) return last.value;
  let value: FormalSheet | FormalSheetError;
  try { value = make(viewId, src, s, o); } catch (e) { value = { error: e instanceof Error ? e.message : String(e) }; }
  last = { key, value };
  return value;
}

/** The DXF, PDF or GeoJSON of a formal sheet. The PDF is the sheet at its own page size, exact. */
export function sheetFile(kind: 'dxf' | 'pdf' | 'geojson', sheet: FormalSheet): ExportFile {
  const base = FILE_BASE[sheet.viewId] ?? 'plot-sheet';
  switch (kind) {
    case 'dxf': return { name: `${base}.dxf`, mime: 'application/dxf', data: writeDxf(sheet.drawing) };
    case 'pdf': return { name: `${base}.pdf`, mime: 'application/pdf', data: writePdfExact(sheet.drawing) };
    case 'geojson': return { name: `${base}.geojson`, mime: 'application/geo+json', data: JSON.stringify(drawingToGeoJson(sheet.drawing)) };
  }
}
