import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDoc, migrateDoc, defaultPresetIds } from '../../src/app/docmodel.ts';
import { buildExport, defaultExportSettings, type ExportSource } from '../../src/app/exportPlan.ts';
import { exportSourceFrom } from '../../src/app/exportAction.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { surveyElements } from '../../src/app/surveyCheck.ts';
import { useStore } from '../../src/app/store.ts';
import { useUi } from '../../src/app/uiStore.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { polygon, rect } from '../../src/geometry/index.ts';
import { readGisFile } from '../../src/io/gisImport.ts';
import { buildSitePlanSheet } from '../../src/drafting/sitePlanSheet.ts';
import { checkSurvey, ignoredSheetNotes, readSurveyEntities, reviewSurvey, setChoice, setIgnoreAll, type SurveyReviewState } from '../../src/survey/index.ts';

const bytes = new Uint8Array(readFileSync('fixtures/survey-constraints-synthetic.dxf'));
const text = new TextDecoder().decode(bytes);

async function importFixture(target = 'EPSG:26917') {
  const src = await readGisFile('survey-constraints-synthetic.dxf', bytes);
  const review = reviewSurvey({ entities: readSurveyEntities(text).entities });
  const st = useStore.getState();
  st.gisStart('survey-constraints-synthetic.dxf', src, review);
  useStore.getState().gisSetSourceCrs('EPSG:26917');
  if (target !== 'EPSG:26917') useStore.getState().gisSetTargetCrs(target);
  const cand = useStore.getState().gis!.result!.candidates[0]!;
  useStore.getState().gisUse(cand.feature.id);
}

beforeEach(() => { useStore.getState().reset(); useUi.getState().setSurveyShow(false); });

describe('survey review in the project', () => {
  it('starts empty and opens old saves without one', () => {
    expect(freshDoc().survey).toBeNull();
    expect(migrateDoc({ boundary: [] } as never).survey).toBeNull();
  });

  it('is kept when a DXF survey becomes the site, in the same local metres as the boundary', async () => {
    await importFixture();
    const { doc } = useStore.getState();
    expect(doc.survey).not.toBeNull();
    expect(doc.survey!.constraints).toHaveLength(7);
    expect(doc.survey!.ignoreAll).toBe(false);
    const xs = doc.boundary.map((p) => p.x), ys = doc.boundary.map((p) => p.y);
    const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    const e = doc.survey!.constraints.find((c) => c.kind === 'easement')!.geometry!;
    expect(e.type).toBe('polygon');
    if (e.type !== 'polygon') return;
    // The easement strip is 6 m wide and runs the depth of the lot, wherever the boundary landed locally.
    const ex = e.polygon.outer.map((p) => p.x);
    expect(Math.max(...ex) - Math.min(...ex)).toBeCloseTo(6, 6);
    expect(Math.min(...ex) - box.minX).toBeCloseTo(40, 6);
    expect(Math.min(...e.polygon.outer.map((p) => p.y)) - box.minY).toBeCloseTo(3, 6);
    expect(useUi.getState().surveyShow).toBe(true);
  });

  it('follows the boundary when the project system differs from the file system', async () => {
    await importFixture('EPSG:2952');
    const { doc } = useStore.getState();
    const xs = doc.boundary.map((p) => p.x), ys = doc.boundary.map((p) => p.y);
    const e = doc.survey!.constraints.find((c) => c.kind === 'easement')!.geometry!;
    if (e.type !== 'polygon') throw new Error('expected a polygon');
    // The reprojected easement sits inside the reprojected lot, a few tenths of a metre of rotation aside.
    for (const p of e.polygon.outer) {
      expect(p.x).toBeGreaterThan(Math.min(...xs) - 5); expect(p.x).toBeLessThan(Math.max(...xs) + 5);
      expect(p.y).toBeGreaterThan(Math.min(...ys) - 5); expect(p.y).toBeLessThan(Math.max(...ys) + 5);
    }
  });

  it('changes a status through the store, with undo, and keeps it in the saved project', async () => {
    await importFixture();
    const s = () => useStore.getState();
    const id = s().doc.survey!.constraints.find((c) => c.kind === 'easement')!.id;
    s().setConstraintStatus(id, 'ignore', 'released');
    expect(s().doc.survey!.choices[id]).toEqual({ status: 'ignore', reason: 'released' });
    const saved = JSON.parse(JSON.stringify({ v: 1, doc: s().doc })) as { doc: Parameters<typeof migrateDoc>[0] };
    expect(migrateDoc(saved.doc).survey!.choices[id]).toEqual({ status: 'ignore', reason: 'released' });
    s().undo();
    expect(s().doc.survey!.choices[id]).toBeUndefined();
    s().setSurveyIgnoreAll(true);
    expect(s().doc.survey!.ignoreAll).toBe(true);
    s().undo();
    expect(s().doc.survey!.ignoreAll).toBe(false);
  });

  it('is cleared when a new site is loaded', async () => {
    await importFixture();
    useStore.getState().loadBoundary(rect(0, 0, 50, 50).outer);
    expect(useStore.getState().doc.survey).toBeNull();
  });

  it('keeps a PDF checklist, or the no-text note, with no geometry', () => {
    const s = () => useStore.getState();
    s().setPdfReview('scan.pdf', { status: 'no-text', pages: 1, characters: 0, items: [], message: 'No text found in this PDF.' });
    expect(s().doc.survey).toMatchObject({ source: 'pdf', constraints: [], checklist: [], note: 'No text found in this PDF.' });
    s().setPdfReview('plan.pdf', { status: 'ok', pages: 1, characters: 40, message: '', items: [{ id: 'pdf-1', kind: 'easement', label: 'Easement', text: 'EASEMENT', page: 1, at: { x: 0.5, y: 0.2 }, where: 'upper centre', state: 'open' }] });
    s().setChecklistItem('pdf-1', 'confirmed');
    expect(s().doc.survey!.checklist[0]!.state).toBe('confirmed');
    expect(s().doc.survey!.note).toBeUndefined();
  });
});

describe('a topographic survey is reviewed too', () => {
  const g = (code: number, v: string | number) => `${code}\n${v}`;
  const pts = Array.from({ length: 25 }, (_, i) => ['0\nPOINT', g(8, 'SPOT'), g(10, 1000 + (i % 5) * 10), g(20, 2000 + Math.floor(i / 5) * 10), g(30, 100 + i * 0.1)].join('\n'));
  const tob = ['0\nLWPOLYLINE', g(8, 'TOP-OF-BANK'), g(90, 2), g(70, 0), g(10, 1000), g(20, 2025), g(10, 1040), g(20, 2025)].join('\n');
  const dxf = ['0\nSECTION\n2\nENTITIES', ...pts, tob, '0\nENDSEC\n0\nEOF'].join('\n') + '\n';

  it('keeps a limit line from the topo, moved by the shift that places the ground on the site', async () => {
    await useStore.getState().importTopo('topo.dxf', new TextEncoder().encode(dxf));
    const { doc } = useStore.getState();
    expect(doc.ground).not.toBeNull();
    expect(doc.survey?.constraints.map((c) => c.kind)).toEqual(['limit-line']);
    const line = doc.survey!.constraints[0]!.geometry!;
    expect(line.type === 'line' && line.points[0]!.x).toBeCloseTo(1000 + doc.ground!.shift.x, 6);
  });

  it('does not replace a review the project already has', async () => {
    await importFixture();
    await useStore.getState().importTopo('topo.dxf', new TextEncoder().encode(dxf));
    expect(useStore.getState().doc.survey!.constraints).toHaveLength(7);
  });
});

describe('check wiring', () => {
  it('collects lots, apartment envelopes, parking and street rights-of-way as elements', () => {
    const site = polygon(rect(0, 0, 60, 40).outer);
    const doc = freshDoc();
    const out = generateParking({ boundary: site, rules: loadCombined(defaultPresetIds(doc).slice(0, 2)), params: toParkingParams(doc.params), mode: 'as-of-right', geometryRef: 'site' });
    const els = surveyElements(undefined, undefined, out.options[0]);
    expect(els.length).toBeGreaterThan(0);
    expect(els.every((e) => e.kind === 'parking')).toBe(true);
  });

  it('finds parking stalls over a respected easement', () => {
    const site = polygon(rect(0, 0, 60, 40).outer);
    const doc = freshDoc();
    const out = generateParking({ boundary: site, rules: loadCombined(defaultPresetIds(doc).slice(0, 2)), params: toParkingParams(doc.params), mode: 'as-of-right', geometryRef: 'site' });
    const review = reviewSurvey({ entities: [
      { type: 'polyline', layer: 'EASEMENT', points: [{ x: 20, y: -5 }, { x: 28, y: -5 }, { x: 28, y: 45 }, { x: 20, y: 45 }], closed: true },
      { type: 'text', layer: 'T', text: 'EASEMENT INST. NO. TEST-0002', position: { x: 24, y: 20 } },
    ] });
    const state = { fileName: 'x.dxf', source: 'dxf' as const, constraints: review.constraints, choices: {}, ignoreAll: false, checklist: [] };
    const c = checkSurvey(state, surveyElements(undefined, undefined, out.options[0]));
    expect(c.violations.length).toBeGreaterThan(0);
    expect(c.violations.every((v) => v.citation.clause.includes('TEST-0002'))).toBe(true);
    expect(checkSurvey(setIgnoreAll(state, true), surveyElements(undefined, undefined, out.options[0])).violations).toEqual([]);
  });
});

describe('sheets list the ignored constraints', () => {
  const site = polygon(rect(0, 0, 60, 40).outer);
  const doc0 = freshDoc();
  const out = generateParking({ boundary: site, rules: loadCombined(defaultPresetIds(doc0).slice(0, 2)), params: toParkingParams(doc0.params), mode: 'as-of-right', geometryRef: 'site' });
  const layout = out.options[0]!;
  const review = reviewSurvey({ entities: readSurveyEntities(text).entities });
  const base: SurveyReviewState = { fileName: 'f.dxf', source: 'dxf', constraints: review.constraints, choices: {}, ignoreAll: false, checklist: [] };
  const ignored = setChoice(base, 'sc-1', 'ignore', 'released');
  const docWith = (survey: SurveyReviewState | null) => ({ ...doc0, boundary: site.outer, survey });

  it('adds nothing to the export source when nothing is ignored', () => {
    expect(exportSourceFrom(docWith(base) as never, undefined, undefined, layout)).not.toHaveProperty('surveyNotes');
    expect(exportSourceFrom(docWith(null) as never, undefined, undefined, layout)).not.toHaveProperty('surveyNotes');
  });

  it('prints them on the site plan drawing and the site plan sheet', () => {
    const src = exportSourceFrom(docWith(ignored) as never, undefined, undefined, layout) as ExportSource;
    expect(src.surveyNotes).toEqual(ignoredSheetNotes(ignored));
    const plan = buildExport(src, defaultExportSettings());
    const texts = plan.drawing.entities.filter((e) => e.kind === 'text').map((e) => (e as { text: string }).text);
    expect(texts).toContain('1 SURVEY AND TITLE CONSTRAINT WAS IGNORED IN THIS LAYOUT:');
    expect(texts.some((t) => t.includes('REASON: RELEASED'))).toBe(true);
    const plain = buildExport({ ...src, surveyNotes: undefined }, defaultExportSettings());
    expect(plain.drawing.entities.filter((e) => e.kind === 'text').map((e) => (e as { text: string }).text).join(' ')).not.toContain('IGNORED IN THIS LAYOUT');
    const sheet = buildSitePlanSheet({ boundary: site, parking: layout, surveyNotes: src.surveyNotes });
    expect(sheet.drawing.entities.some((e) => e.kind === 'text' && (e as { text: string }).text.includes('IGNORED IN THIS LAYOUT'))).toBe(true);
  });
});
