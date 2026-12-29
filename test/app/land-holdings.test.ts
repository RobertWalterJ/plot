/**
 * One account of the land (SPEC 6.21, 26.14): the check, the statistics, both schedules, the yield and the files give the same
 * land the same place. Plans go through the app's own steps, from the project to the file. Every site here is invented.
 */
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt, rect, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { walk, type ProgramKind } from '../../src/core/zones.ts';
import { applyPattern } from '../../src/app/pattern.ts';
import { blocksWithProgram, freshDoc, makeRoot, type Doc } from '../../src/app/docmodel.ts';
import { buildExport, blockUnitsOf, defaultExportSettings, lotResultOf } from '../../src/app/exportPlan.ts';
import { exportSourceFrom } from '../../src/app/exportAction.ts';
import { gisLayerSet } from '../../src/app/exportGis.ts';
import { faultsOnPlan, landAccount, landPlanOf, otherBlocks } from '../../src/app/landAccount.ts';
import { UNRESOLVED, measuresOf } from '../../src/app/measures.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { blockJobsOf, computeFabric, computeRoads, fabricAsked, layoutOf, roadsAsked } from '../../src/app/subdivide.ts';
import { yieldFromLayout } from '../../src/app/yieldRun.ts';
import { draftLandUse } from '../../src/drafting/draftPlanSheet.ts';
import { landUseSchedule, type LandUseSchedule } from '../../src/drafting/subdivisionPlan.ts';
import { landHoldings, type LandClass } from '../../src/principles/landHoldings.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { newSurveyState } from '../../src/survey/state.ts';
import type { SurveyConstraint } from '../../src/survey/types.ts';

const strip = (id: string, kind: string, p: Polygon) => ({ id, kind, label: kind, confidence: 'high', defaultStatus: 'respect', source: { layer: kind, texts: [kind], text: kind }, geometry: { type: 'polygon', polygon: p } }) as unknown as SurveyConstraint;
const S = (id: string, a: [number, number], b: [number, number]) => ({ id, points: [pt(...a), pt(...b)], roadClass: 'local' });
/** Six blocks between streets, one for each program and one with none, and a strip the survey takes out. */
const mixed = (): { doc: Doc; roads: ReturnType<typeof computeRoads>; fabric: ReturnType<typeof computeFabric> } => {
  const site = rect(0, 0, 420, 240).outer, d0 = { ...freshDoc(), mode: 'subdivision', boundary: site, zones: makeRoot(site, 'subdivision'), streets: [S('a', [0, 120], [420, 120]), S('b', [140, 0], [140, 240]), S('c', [280, 0], [280, 240])], survey: newSurveyState('invented.dxf', 'dxf', [strip('w', 'road-widening', rect(0, 0, 420, 3))]) } as unknown as Doc;
  const roads = computeRoads(roadsAsked(d0)), zones = blocksWithProgram(d0.zones, site, roads.blocks), programs: (ProgramKind | undefined)[] = ['surface_parking', 'open_space', 'swm_facility', 'manual', undefined]; let n = 0;
  const blocks = [...walk(zones)].filter((w) => w.node.kind === 'block').map((w) => w.node); expect(blocks).toHaveLength(6);
  for (const b of blocks.slice(1)) { const kind = programs[n++]; if (kind) b.program = { kind }; else delete b.program; }
  const doc = { ...d0, zones }; return { doc, roads, fabric: computeFabric(fabricAsked(doc, roads, blockJobsOf(doc))) };
};
const near = (a: number, b: number, what = '') => expect(Math.abs(a - b), `${what}: ${a} and ${b}`).toBeLessThan(0.05);
const rowsOf = (s: LandUseSchedule, ...keys: string[]) => s.rows.filter((r) => keys.some((k) => r.key === k || r.key.startsWith(`${k}:`))).reduce((n, r) => n + r.area, 0);
/** What each schedule line says, against the statistics. */
const agree = (s: LandUseSchedule, a: ReturnType<typeof landAccount>) => {
  near(rowsOf(s, 'lots'), a.lots, 'lots'); near(rowsOf(s, 'apartments'), a.apartments, 'apartments'); near(rowsOf(s, 'streets'), a.streets, 'streets'); near(rowsOf(s, 'lanes', 'walkways'), a.ways, 'ways'); near(rowsOf(s, 'survey'), a.survey, 'survey');
  near(rowsOf(s, 'remnants', 'slivers', 'no-use'), a.unresolved + a.pending + a.offcuts, 'undecided'); near(rowsOf(s, 'open', 'conservation', 'block', 'program'), a.open + a.kept + a.blocks + a.later, 'blocks');
};

describe('the land of a plan with every kind of block', () => {
  const p = mixed(), a = landAccount(landPlanOf(p.doc, p.roads, p.fabric)), site = polygonArea(polygon(p.doc.boundary)), src = exportSourceFrom(p.doc, p.roads, p.fabric, null)!;
  it('is all there once, by the check and by the statistics', () => {
    expect(faultsOnPlan(p.doc, p.roads, p.fabric).faults).toEqual([]);
    const { suggested: _, ...classes } = a; near(Object.values(classes).reduce((n, v) => n + v, 0), site, 'all classes');
    expect(a.survey).toBeGreaterThan(1000); expect(a.unresolved).toBeGreaterThan(5000); expect(a.blocks).toBeGreaterThan(10000);
  });
  it('is on the schedule of the export under its own name, with nothing called unallocated', () => {
    const s = buildExport(src, defaultExportSettings()).schedule!; agree(s, a); near(s.total.area, site, 'total');
    expect(s.rows.map((r) => r.key)).toEqual(expect.arrayContaining(['program:surface_parking', 'program:open_space', 'program:swm_facility', 'program:manual', 'no-use', 'survey'])); expect(s.rows.some((r) => r.key === 'unallocated' || r.key === 'twice')).toBe(false);
  });
  it('is on the draft plan sheet the same', () => {
    const f = p.fabric, s = draftLandUse({ site: polygon(p.doc.boundary), roads: p.roads, lots: lotResultOf(f), walkways: f.walkways, lanes: f.lanes, openSpace: f.openSpace, massings: f.massings, others: otherBlocks(p.doc), blockUnits: blockUnitsOf(f) });
    agree(s, a); expect(s.rows.some((r) => r.key === 'unallocated' || r.key === 'twice')).toBe(false);
  });
  it('is what the yield takes out of the site, and what a comparison calls unresolved', () => {
    const land = yieldFromLayout(p.doc, p.roads, p.fabric)!.land, of = (k: Parameters<typeof land.areaOfKind>[0]) => land.areaOfKind(k), other = otherBlocks(p.doc), by = (program: string) => totalArea(other.filter((b) => b.program === program).map((b) => b.polygon));
    near(of('row'), a.streets, 'streets'); near(of('other'), a.survey, 'survey'); near(of('park'), by('open_space'), 'open space'); near(of('stormwater'), by('swm_facility'), 'stormwater'); near(land.nonResidentialM2, by('surface_parking'), 'parking');
    near(measuresOf(p.doc, p.roads, p.fabric)[UNRESOLVED]!, a.unresolved, 'unresolved');
  });
  it('is in the GIS file, block for block', () => {
    const sum = (id: string) => (gisLayerSet(p.doc, src).layers.find((l) => l.id === id)?.features ?? []).reduce((n, f) => n + Number(f.attrs.area), 0);
    near(sum('lots') + sum('rights_of_way') + sum('remnants') + sum('lanes') + sum('walkways') + sum('open_space'), site, 'all layers');
  });
});

describe('apartment blocks', () => {
  it('are land of their own on a plan laid out by the app, in the check, the statistics and the schedule', () => {
    const d0 = { ...freshDoc(), mode: 'subdivision', boundary: SAMPLE_SUBDIVISION_SITE, streets: SAMPLE_SUBDIVISION_STREETS, zones: makeRoot(SAMPLE_SUBDIVISION_SITE, 'subdivision') } as Doc, t = applyPattern(d0, findPattern('tod')!), d1 = { ...d0, ...t, principles: { ...t.principles, tod: { ...t.principles.tod, station: pt(0, 0) } } } as Doc, doc = { ...d1, zones: blocksWithProgram(d1.zones, d1.boundary, computeRoads(roadsAsked(d1)).blocks) };
    const { roads, fabric } = layoutOf(doc), a = landAccount(landPlanOf(doc, roads, fabric)), s = buildExport(exportSourceFrom(doc, roads, fabric, null)!, defaultExportSettings()).schedule!;
    expect(fabric.massings.length).toBeGreaterThan(0); expect(a.apartments).toBeGreaterThan(1000); agree(s, a);
    expect(s.rows.some((r) => r.key === 'unallocated')).toBe(false); expect(s.rows.find((r) => r.key === 'apartments')!.units).toBe(fabric.massings.reduce((n, m) => n + m.units, 0));
    expect(faultsOnPlan(doc, roads, fabric).faults).toEqual([]);
  }, 60_000);
  it('are counted once, however many buildings stand on one', () => {
    const block = rect(0, 0, 60, 50), hs = landHoldings({ lots: [], remnants: [], massings: [{ blockId: 'b', polygon: block }, { blockId: 'b', polygon: block }, {}] }); expect(hs.map((h) => [h.class, polygonArea(h.polygon)])).toEqual([['apartments', 3000]]);
  });
});

describe('the schedule', () => {
  const site = rect(0, 0, 100, 10), lots = (p: Polygon) => ({ lots: [{ id: 'L1', number: 1, polygon: p, area: polygonArea(p), kind: 'detached', typology: 't', units: 1 }], remnants: [] }), roads = (excluded: Polygon[]) => ({ row: [], remnants: [], excluded }), input = (p: Polygon, ex: Polygon[]) => ({ site, roads: roads(ex), lots: lots(p) }) as never;
  const both = (p: Polygon, ex: Polygon[]) => [landUseSchedule(input(p, ex)), draftLandUse(input(p, ex))].map((s) => Object.fromEntries(s.rows.map((r) => [r.key.replace(/^lots:.*/, 'lots'), Math.round(r.area)])));
  it('names land the survey takes out as that', () => { for (const s of both(rect(0, 0, 80, 10), [rect(80, 0, 100, 10)])) expect(s).toEqual({ lots: 800, streets: 0, survey: 200 }); });
  it('shows a gap and an overlap of one size on two lines, on every sheet', () => { for (const s of both(rect(0, 0, 80, 10), [rect(70, 0, 90, 10)])) expect(s).toEqual({ lots: 800, streets: 0, survey: 200, unallocated: 100, twice: -100 }); });
});

describe('the classes', () => {
  it('put each piece in one, by what is known of it', () => {
    const p = rect(0, 0, 10, 10), r = (x: object) => ({ polygon: p, reason: '', ...x }), of = (x: object): LandClass => landHoldings({ lots: [], remnants: [r(x)] })[0]!.class;
    expect([{}, { use: 'park' }, { use: 'park', planned: 'a' }, { use: 'park', kept: true }, { use: 'school', planned: 'a' }, { use: 'future', planned: 'a' }, { use: 'conservation' }, { could: 'park' }].map(of)).toEqual(['unresolved', 'open', 'open', 'kept', 'blocks', 'later', 'open', 'unresolved']);
  });
});
