import { streetNames } from '../principles/planNames.ts';
import { defaultPresetIds, planTypes } from './docmodel.ts';
import { assumptionNotes, assumptionsOf } from './assumptions.ts';
import { keptNote, keptReport } from './kept.ts';
import { loadCombined } from './rulesets.ts';
import { undecidedHomes } from './yieldRun.ts';
import { phasingOf } from './blockPlanOf.ts';
import { polygon } from '../geometry/index.ts';
import { outlineProblem } from '../geometry/outline.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { Doc } from './docmodel.ts';
import { downloadBytes } from './download.ts';
import { gisFile, type GisKind } from './exportGis.ts';
import { buildExport, exportFile, type ExportKind, type ExportSource } from './exportPlan.ts';
import { otherBlocks } from './landAccount.ts';
import { evaluatePlan, openMatters } from './planEvaluation.ts';
import { formalSheet, sheetFile } from './sheetViews.ts';
import { useStore, type GenState, type SubState } from './store.ts';
import { ignoredSheetNotes } from '../survey/checks.ts';
import { useUi } from './uiStore.ts';
import { RIRO_ONLY_SHEET_NOTE, riroOnly, SINGLE_ACCESS_SHEET_NOTE, singleAccess } from './access.ts';
import type { FabricResult } from './subdivide.ts';

/** What can be exported from the current result, or null while there is nothing to draft. */
export function exportSourceFrom(doc: Doc, roads: RoadResult | undefined, fabric: FabricResult | undefined, layout: ParkingLayout | null): ExportSource | null {
  if (doc.boundary.length < 3 || outlineProblem(doc.boundary)) return null;
  // Sheet notes: survey items ignored in this layout, the single-access flag and, for a subdivision, the right-in, right-out only flag (SPEC 4.4).
  const notes = [...ignoredSheetNotes(doc.survey), ...(singleAccess(doc.accessPoints) ? [SINGLE_ACCESS_SHEET_NOTE] : []),
    ...(doc.mode === 'subdivision' && riroOnly(doc.accessPoints) ? [RIRO_ONLY_SHEET_NOTE] : [])];
  const surveyNotes = notes.length ? { surveyNotes: notes } : {};
  if (doc.mode === 'subdivision') {
    if (!roads || !fabric) return null;
    const rules = (() => { try { return loadCombined(defaultPresetIds(doc)); } catch { return null; } })();
    const taken = rules ? assumptionNotes(assumptionsOf(doc, rules), { roads, doc, rules, undecided: undecidedHomes(fabric) }) : [];
    // The sheet and the lot table say what the statistics say (SPEC 26.16).
    const read = evaluatePlan(doc, roads, fabric), past = new Map(read.deep.lots.map((l) => [l.id, l.past]));
    taken.push(...keptNote(keptReport(doc, null)), ...openMatters(read));
    return {
      mode: 'subdivision', site: polygon(doc.boundary), roads, fabric, others: otherBlocks(doc), past,
      typologyLabels: Object.fromEntries(planTypes(doc).map((t) => [t.id, t.label ?? t.id])), streetNames: streetNames(doc.streets), ...surveyNotes, phasing: phasingOf(doc, taken),
    };
  }
  return layout ? { mode: 'parking', boundary: polygon(doc.boundary), layout, ...surveyNotes } : null;
}

/** Whether the last redraw stopped on an error, so what is on screen is not the current layout. */
export const layoutFailed = (s: { doc: Doc; gen: GenState; sub: SubState }): boolean => (s.doc.mode === 'subdivision' ? s.sub.status === 'error' || s.sub.fabricStatus === 'error' : s.gen.status === 'error');

/** Whether the layout on screen is older than the last change. */
export const layoutDue = (s: { doc: Doc; gen: GenState; sub: SubState }): boolean => !layoutFailed(s) && (s.doc.mode === 'subdivision' ? !!s.sub.fabricStale || s.sub.status === 'running' : s.gen.status === 'running');

/** Resolves once the layout on screen is the one for the last change. */
export const layoutCurrent = () => new Promise<void>((done) => {
  if (!layoutDue(useStore.getState())) { done(); return; }
  const stop = useStore.subscribe((s) => { if (!layoutDue(s)) { stop(); done(); } });
});

/** Build and download one export (used by the command palette), after any redraw under way. Returns a short message. */
export async function exportNow(kind: ExportKind | GisKind): Promise<string> {
  if (layoutDue(useStore.getState())) useUi.getState().showToast('Your file will be saved when the layout is ready.');
  await layoutCurrent();
  const s = useStore.getState();
  const layout = s.gen.result?.options[s.optionIndex] ?? null;
  const src = exportSourceFrom(s.doc, s.sub.roads, s.sub.fabric, layout);
  const wrong = s.doc.boundary.length ? outlineProblem(s.doc.boundary) : null;
  if (wrong) return `${wrong.text} There is no plan to export until it does not.`;
  if (layoutFailed(s)) return 'The layout could not be drawn, so there is no current plan to export.';
  if (!src) return 'Nothing to export yet. Load a site and wait for a layout.';
  if (kind === 'gpkg' || kind === 'shp' || kind === 'geojson-lonlat') {
    try {
      const f = await gisFile(kind, s.doc, src);
      downloadBytes(f.name, f.data, f.mime);
      return `Saved ${f.name}`;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }
  const subdivisionOnly = kind === 'csv-schedule' || kind === 'csv-lots';
  if ((subdivisionOnly && src.mode !== 'subdivision') || (kind === 'csv-stats' && src.mode !== 'parking')) return 'That file is not available in this mode.';
  if (kind === 'dxf' || kind === 'pdf' || kind === 'geojson') {
    const ui = useUi.getState();
    const sheet = ui.view === 'mockup' ? null : formalSheet(ui.view, src, s.exportSettings, ui.sheetOptions);
    if (sheet && sheet.error === undefined) {
      const f = sheetFile(kind, sheet);
      downloadBytes(f.name, f.data, f.mime);
      return `Saved ${f.name}`;
    }
  }
  const plan = buildExport(src, s.exportSettings);
  const f = exportFile(kind, src, s.exportSettings, plan);
  downloadBytes(f.name, f.data, f.mime);
  return `Saved ${f.name}`;
}
