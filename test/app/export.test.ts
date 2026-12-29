import { describe, expect, it } from 'vitest';
import { polygon } from '../../src/geometry/index.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { bindingFor, defaultPresetIds, freshDoc, makeRoot, setAllBlocks, syncBlocks } from '../../src/app/docmodel.ts';
import {
  EXPORT_SCALES, buildExport, defaultExportSettings, exportFile, fitInfo, loadExportSettings, mergeExportSettings, persistExportSettings, pickScale,
  titleFields, type ExportSource,
} from '../../src/app/exportPlan.ts';
import { SAMPLE_SITE, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { buildPrinciples, computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import { createDrawing } from '../../src/drafting/drawing.ts';
import { chooseScale } from '../../src/io/pdfWrite.ts';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe('export settings', () => {
  it('offers 1:250 to 1:5000 and prefills no title block field', () => {
    expect(EXPORT_SCALES[0]).toBe(250);
    expect(EXPORT_SCALES.at(-1)).toBe(5000);
    expect(EXPORT_SCALES).not.toContain(200);
    const d = defaultExportSettings();
    expect(Object.values(d.title).every((v) => v === '')).toBe(true);
    expect(titleFields(d.title)).toEqual({});
  });
  it('passes through only the title fields that were filled in', () => {
    expect(titleFields({ project: ' Plan A ', drawnBy: '', date: '2027-01-02', sheet: '' })).toEqual({ project: 'Plan A', date: '2027-01-02' });
  });
  it('drops invalid saved values', () => {
    const s = mergeExportSettings({ sheet: 'A0', orientation: 'sideways', scale: 123, title: { project: 5 } });
    expect(s).toEqual(defaultExportSettings());
    expect(mergeExportSettings({ sheet: 'A3', orientation: 'portrait', scale: 500 })).toMatchObject({ sheet: 'A3', orientation: 'portrait', scale: 500 });
    expect(mergeExportSettings(null)).toEqual(defaultExportSettings());
  });
  it('saves under a plot: key and survives bad storage', () => {
    const st = mem();
    persistExportSettings({ ...defaultExportSettings(), sheet: 'A2', scale: 1000 }, st);
    expect([...st.m.keys()]).toEqual(['plot:export']);
    expect(loadExportSettings(st)).toMatchObject({ sheet: 'A2', scale: 1000 });
    st.setItem('plot:export', '{nope');
    expect(loadExportSettings(st)).toEqual(defaultExportSettings());
  });
});

describe('fit and scale choice', () => {
  const ext = (w: number, h: number) => ({ min: { x: 0, y: 0 }, max: { x: w, y: h } });
  it('measures the paper size against the room inside the margins', () => {
    const f = fitInfo(ext(500, 300), 1000, 'A3', 'landscape'); // 500 x 300 mm on 400 x 277 available
    expect(f.widthMm).toBeCloseTo(500, 9);
    expect(f.fits).toBe(false);
    expect(fitInfo(ext(500, 300), 2000, 'A3', 'landscape').fits).toBe(true);
    expect(fitInfo(ext(100, 300), 1000, 'A4', 'portrait').fits).toBe(false);
  });
  it('picks the largest scale at which a drawing built at that scale fits', () => {
    // A drawing whose model size is a site plus a side panel that is 100 mm of paper wide.
    const build = (scale: number) => {
      const d = createDrawing(scale);
      d.extents = { min: { x: 0, y: 0 }, max: { x: 300 + (100 * scale) / 1000, y: 200 } };
      return d;
    };
    const r = pickScale(build, 'A1', 'landscape');
    expect(r.fits).toBe(true);
    const at = build(r.scale);
    expect(chooseScale(at.extents, 'A1', 'landscape').scale).toBeLessThanOrEqual(r.scale);
    // The next larger scale in the list does not fit.
    const i = EXPORT_SCALES.indexOf(r.scale);
    if (i > 0) { const c = chooseScale(build(EXPORT_SCALES[i - 1]!).extents, 'A1', 'landscape'); expect(c.fits && c.scale <= EXPORT_SCALES[i - 1]!).toBe(false); }
  });
  it('reports a drawing that fits at no scale', () => {
    const huge = () => { const d = createDrawing(1); d.extents = ext(1e6, 1e6); return d; };
    expect(pickScale(huge, 'A4', 'landscape')).toEqual({ scale: 5000, fits: false });
  });
});

describe('building the exports on the 10 ha sample', () => {
  const doc = freshDoc();
  doc.boundary = SAMPLE_SUBDIVISION_SITE;
  doc.streets = SAMPLE_SUBDIVISION_STREETS;
  const roads = computeRoads({ site: polygon(doc.boundary), streets: doc.streets, binding: bindingFor(doc, doc.zones.id), minBlockArea: 100 });
  doc.zones = setAllBlocks(syncBlocks(makeRoot(doc.boundary, 'subdivision'), doc.boundary, roads.blocks), 'lot_fabric');
  const blocks = doc.zones.children.map((n) => ({ id: n.id, name: n.name, polygon: n.geometry, program: n.program?.kind, binding: bindingFor(doc, n.id) }));
  const fabric = computeFabric({
    blocks, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: 'units', maxLotDepth: 45,
    parkingParams: toParkingParams(doc.params), principles: buildPrinciples(doc, roads),
  });
  const src: ExportSource = { mode: 'subdivision', site: polygon(doc.boundary), roads, fabric, typologyLabels: { detached: 'Detached' } };

  it('chooses a scale that fits and builds the drawing at that scale', () => {
    const p = buildExport(src, defaultExportSettings());
    expect(p.auto).toBe(true);
    expect(p.fit.fits).toBe(true);
    expect(p.drawing.scale).toBe(p.scale);
    expect(EXPORT_SCALES).toContain(p.scale);
    expect(p.lotCount).toBe(fabric.lots.length);
  });
  it('a smaller sheet needs a smaller scale; a forced large scale is flagged', () => {
    const a1 = buildExport(src, defaultExportSettings());
    const a3 = buildExport(src, { ...defaultExportSettings(), sheet: 'A3' });
    expect(a3.scale).toBeGreaterThanOrEqual(a1.scale);
    const forced = buildExport(src, { ...defaultExportSettings(), sheet: 'A4', scale: 250 });
    expect(forced.auto).toBe(false);
    expect(forced.scale).toBe(250);
    expect(forced.fit.fits).toBe(false);
  });
  it('draws every lot on the lot layer, with the title block fields the user gave', () => {
    const s = { ...defaultExportSettings(), title: { project: 'Test project', drawnBy: '', date: '', sheet: '' } };
    const p = buildExport(src, s);
    const lotLayer = p.drawing.layers.find((l) => l.name === 'C-LOTS')!;
    expect(lotLayer).toBeDefined();
    expect(p.drawing.entities.filter((e) => e.layer === 'C-LOTS' && e.kind === 'polyline' && e.closed)).toHaveLength(fabric.lots.length);
    expect(p.drawing.entities.some((e) => e.kind === 'text' && e.text === 'Test project')).toBe(true);
    expect(p.drawing.entities.some((e) => e.kind === 'text' && e.text === 'PROJECT TITLE')).toBe(false);
  });
  it('names and fills each file', () => {
    const s = defaultExportSettings();
    const p = buildExport(src, s);
    const dxf = exportFile('dxf', src, s, p);
    expect(dxf.name).toBe('plot-draft-plan.dxf');
    expect(String(dxf.data)).toContain('C-LOTS');
    const pdf = exportFile('pdf', src, s, p);
    expect(pdf.name).toBe('plot-draft-plan.pdf');
    expect(new TextDecoder().decode((pdf.data as Uint8Array).slice(0, 8))).toBe('%PDF-1.4');
    const gj = exportFile('geojson', src, s, p);
    expect(JSON.parse(gj.data as string).type).toBe('FeatureCollection');
    expect(exportFile('csv-schedule', src, s, p).data as string).toMatch(/^description,lots_or_blocks,units,blocks_with_units_not_set,area_m2,percent_of_site/);
    expect((exportFile('csv-lots', src, s, p).data as string).split('\r\n').length).toBe(fabric.lots.length + 2);
    expect(() => exportFile('csv-stats', src, s, p)).toThrow();
  });
});

describe('parking exports', () => {
  const doc = freshDoc();
  const site = polygon(SAMPLE_SITE);
  const result = generateParking({ boundary: site, rules: loadCombined(defaultPresetIds(doc).slice(0, 2)), params: toParkingParams(doc.params), mode: 'as-of-right', geometryRef: 'site' });
  const src: ExportSource = { mode: 'parking', boundary: site, layout: result.options[0]! };
  it('draws the site plan and writes the statistics', () => {
    const s = defaultExportSettings();
    const p = buildExport(src, s);
    expect(p.fit.fits).toBe(true);
    expect(p.schedule).toBeUndefined();
    expect(exportFile('dxf', src, s, p).name).toBe('plot-site-plan.dxf');
    expect(exportFile('pdf', src, s, p).name).toBe('plot-site-plan.pdf');
    const csv = exportFile('csv-stats', src, s, p);
    expect(csv.name).toBe('plot-parking-statistics.csv');
    expect(csv.data as string).toMatch(/^item,required,provided,unit,check\r\nSite area,/);
    expect(() => exportFile('csv-lots', src, s, p)).toThrow();
  });
});
