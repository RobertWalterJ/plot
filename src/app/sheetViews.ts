/**
 * The formal sheets of the Draft step: draft plan, registered plan and site
 * plan, built from the current result with the builders in src/drafting.
 * Building is synchronous and takes well under a second on the sample sites,
 * so the result is memoized by the identity of its inputs (the canvas and the
 * Export panel ask for the same sheet) rather than moved to a worker.
 */
import { legendDrawing, planOnly } from '../drafting/plainSheet.ts';
import { STYLE_BLOCK, STYLE_DRAFT, STYLE_REGISTERED, STYLE_SITE } from '../drafting/styles.ts';
import type { Drawing } from '../drafting/drawing.ts';
import { buildBlockPlanSheet, blockUse } from '../drafting/blockPlanSheet.ts';
import { phaseNotes } from '../principles/blockPlan.ts';
import { blockPlanOf } from './blockPlanOf.ts';
import { placeholderStreetName } from '../drafting/subdivisionPlan.ts';
import { buildDraftPlanSheet } from '../drafting/draftPlanSheet.ts';
import { buildRegisteredPlanSheet } from '../drafting/registeredPlanSheet.ts';
import { buildSitePlanSheet, type StatRow } from '../drafting/sitePlanSheet.ts';
import { blockSitePlan, siteBlocks } from './blockSitePlan.ts';
import { drawingToGeoJson } from '../io/geojsonExport.ts';
import { writeDxf } from '../io/dxfWrite.ts';
import { writePdfExact } from '../io/pdfWrite.ts';
import { lotResultOf, titleFields, type ExportFile, type ExportSettings, type ExportSource } from './exportPlan.ts';
import type { SheetOptions } from './sheetOptions.ts';
import type { ViewId } from './views.ts';

/** A table beside the plan: what the full sheet prints as a schedule. */
export interface PlanFacts { id: string; title: string; head?: string[]; rows: string[][] }
export interface FormalSheet {
  /** What is exported. */
  drawing: Drawing;
  /** What the canvas shows: the plan alone, or the full sheet. */
  screen: Drawing;
  /** The legend, as a small drawing. */
  key: Drawing;
  facts: PlanFacts[];
  viewId: ViewId; summary: string; error?: undefined;
}
export interface FormalSheetError { error: string }

const FILE_BASE: Partial<Record<ViewId, string>> = { 'block-plan': 'plot-block-plan-sheet', 'draft-plan': 'plot-draft-plan-sheet', 'registered-plan': 'plot-registered-plan-sheet', 'site-plan': 'plot-site-plan-sheet' };

const mm = (n: number) => String(Math.round(n));
const at = (o: SheetOptions, i: { sheet?: string; sheetMm: { w: number; h: number }; scale: number }) =>
  `${o.fullSheet && i.sheet ? `${i.sheet}, ` : ''}${mm(i.sheetMm.w)} by ${mm(i.sheetMm.h)} mm at 1:${i.scale}`;
const m2 = (n: number) => `${Math.round(n)} m\u00b2`;

/** An area to the whole square metre, as in the block table; anything else as given. */
const figure = (r: StatRow) => (r.unit === 'm2' && Number.isFinite(Number(r.provided)) ? m2(Number(r.provided)) : `${r.provided}${r.unit ? ` ${r.unit}` : ''}`);

/** Site statistics as label and figure. */
const siteFacts = (rows: readonly StatRow[]): PlanFacts[] => {
  const shown = rows.filter((r) => r.provided);
  return shown.length ? [{ id: 'stats', title: 'Site statistics', rows: shown.map((r) => [r.item, figure(r)]) }] : [];
};

function make(viewId: ViewId, src: ExportSource, s: ExportSettings, o: SheetOptions): FormalSheet {
  const t = titleFields(s.title), plain = !o.fullSheet;
  if (src.mode === 'subdivision') {
    const lots = lotResultOf(src.fabric);
    if (viewId === 'block-plan') {
      const ph = src.phasing, plan = blockPlanOf(src.site, src.roads, src.fabric, ph?.phases ?? [], ph?.future ?? [], ph?.circle ?? (() => null));
      const notes = [...phaseNotes(plan, (id) => placeholderStreetName(src.roads.roads.findIndex((r) => r.id === id)).replace('STREET', 'Street')), ...(ph?.unsettled ?? [])];
      const r = buildBlockPlanSheet({ plain, site: src.site, plan, roads: src.roads, lots: src.fabric.lots, notes, colourByUse: o.colourByUse, surveyNotes: src.surveyNotes, title: { project: t.project, drawnBy: t.drawnBy, date: t.date, sheet: t.sheet } });
      return {
        drawing: r.drawing, screen: planOnly(r.drawing), key: legendDrawing(r.info.key, STYLE_BLOCK), viewId, summary: at(o, r.info),
        facts: [
          { id: 'phases', title: 'Phases', head: r.info.phaseRows[0], rows: r.info.phaseRows.slice(1) },
          ...(notes.length ? [{ id: 'phase-notes', title: 'Notes', rows: notes.map((n) => [n]) }] : []),
          { id: 'blocks', title: 'Blocks', head: ['Block', 'Use', 'Area', 'Homes'], rows: plan.blocks.map((b) => [b.pieces ? `${b.pieces} slivers` : String(b.number), blockUse(b), m2(b.area), b.homes === null ? 'Not set' : b.homes ? `${b.homes}${b.range ? ` (${b.range[0]} to ${b.range[1]})` : ''}` : '']) },
        ],
      };
    }
    if (viewId === 'draft-plan') {
      const r = buildDraftPlanSheet({
        plain, site: src.site, roads: src.roads, lots, walkways: src.fabric.walkways, lanes: src.fabric.lanes, openSpace: src.fabric.openSpace,
        blockUnits: Object.fromEntries((src.fabric.placed ?? []).map((b) => [b.id, b.homes])),
        title: { project: t.project, drawnBy: t.drawnBy, date: t.date, sheet: t.sheet }, typologyLabels: src.typologyLabels, lotTable: o.lotTable, surveyNotes: src.surveyNotes,
      });
      return {
        drawing: r.drawing, screen: planOnly(r.drawing), key: legendDrawing(r.info.key, STYLE_DRAFT), viewId, summary: at(o, r.info),
        facts: r.info.blocks.length ? [{ id: 'blocks', title: 'Blocks', head: ['Block', 'Use', 'Area'], rows: r.info.blocks.map((b) => [String(b.number), b.purpose.charAt(0) + b.purpose.slice(1).toLowerCase(), m2(b.area)]) }] : [],
      };
    }
    if (viewId === 'registered-plan') {
      const r = buildRegisteredPlanSheet({
        plain, site: src.site, roads: src.roads, lots, walkways: src.fabric.walkways, lanes: src.fabric.lanes, openSpace: src.fabric.openSpace,
        lroDivision: o.lroDivision || undefined, purposeLabels: o.purposeLabels, areaLabels: o.purposeLabels ? 'inline' : 'none', title: { date: t.date }, surveyNotes: src.surveyNotes,
      });
      return {
        drawing: r.drawing, screen: planOnly(r.drawing), key: legendDrawing(r.info.key, STYLE_REGISTERED), viewId, summary: `${at(o, r.info)}${r.info.withinLimits ? '' : ', outside the size limits'}`,
        facts: r.info.curves.length ? [{ id: 'curves', title: 'Curves', head: ['Curve', 'Radius', 'Arc', 'Chord', 'Chord bearing'], rows: r.info.curves.map((c) => [c.id, c.radius.toFixed(2), c.arc.toFixed(2), c.chord.toFixed(2), c.chordBearing]) }] : [],
      };
    }
    if (viewId === 'site-plan') {
      const blocks = siteBlocks(src.fabric), block = blocks.find((b) => b.id === o.siteBlock) ?? blocks[0];
      if (!block) throw new Error('A site plan needs a block with buildings on it. Add a townhouse or mixed use block in Layout, under Blocks.');
      const r = buildSitePlanSheet({
        plain, ...blockSitePlan(block, src.roads.roads), statsPreset: o.statsPreset, notePack: o.hamiltonNotes ? 'hamilton' : undefined, surveyNotes: src.surveyNotes,
        title: { project: t.project, drawnBy: t.drawnBy, date: t.date, sheet: t.sheet },
      });
      return { drawing: r.drawing, screen: planOnly(r.drawing), key: legendDrawing(r.info.key, STYLE_SITE), facts: siteFacts(r.info.statistics), viewId, summary: `${block.label}: ${at(o, r.info)}` };
    }
  } else if (viewId === 'site-plan') {
    const r = buildSitePlanSheet({
      plain, boundary: src.boundary, parking: src.layout, statsPreset: o.statsPreset, notePack: o.hamiltonNotes ? 'hamilton' : undefined, surveyNotes: src.surveyNotes,
      title: { project: t.project, drawnBy: t.drawnBy, date: t.date, sheet: t.sheet },
    });
    return { drawing: r.drawing, screen: planOnly(r.drawing), key: legendDrawing(r.info.key, STYLE_SITE), facts: siteFacts(r.info.statistics), viewId, summary: at(o, r.info) };
  }
  throw new Error('This view does not apply to the current mode.');
}

let last: { key: unknown[]; value: FormalSheet | FormalSheetError } | undefined;

/** The sheet for a view, or null when the view has none. Memoized on the identity of the source parts, settings and options. */
export function formalSheet(viewId: ViewId, src: ExportSource | null, s: ExportSettings, o: SheetOptions): FormalSheet | FormalSheetError | null {
  if (viewId === 'mockup' || !src) return null;
  // The site polygon and label map are rebuilt on every call, so key on the results derived from them.
  const parts = src.mode === 'subdivision' ? [src.roads, src.fabric, JSON.stringify(src.typologyLabels), src.phasing?.key ?? ''] : [src.layout];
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
    case 'pdf': return { name: `${base}.pdf`, mime: 'application/pdf', data: writePdfExact(sheet.drawing, { black: !!sheet.drawing.plan }) };
    case 'geojson': return { name: `${base}.geojson`, mime: 'application/geo+json', data: JSON.stringify(drawingToGeoJson(sheet.drawing)) };
  }
}
