import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { polygon } from '../../src/geometry/index.ts';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { GRADING_STANDARDS, defaultGrading, ffePin, mergeGrading, pinFfe, pinSpot, spotPin } from '../../src/app/gradingModel.ts';
import { autoRole, groundBounds, groundSurface, groundSurvey, groundWarnings, importGround, layerTable, placeOnSite, sanitiseGround, type Ground } from '../../src/app/ground.ts';
import { computeGrading, computeTerrain, gradingLayoutFrom, niceInterval, type GradingRequest } from '../../src/app/gradeRun.ts';
import type { WorkerRequest, WorkerResponse } from '../../src/app/gen.worker.ts';
import { GRADING_PRELIMINARY, groupByRule, notCheckedLines, stormSummary, whyGrading } from '../../src/app/gradingReport.ts';
import { computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { bindingFor, centrelinesOf, makeRoot, syncBlocks, setAllBlocks } from '../../src/app/docmodel.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { slopeClass, SLOPE_CLASSES } from '../../src/app/drawTerrain.ts';
import { walk } from '../../src/core/zones.ts';

const read = (f: string) => new Uint8Array(readFileSync(`fixtures/${f}`));
let ground: Ground;
let layout: GradingRequest['layout'];

beforeAll(async () => {
  ground = await importGround('topo-synthetic.dxf', read('topo-synthetic.dxf'), SAMPLE_SUBDIVISION_SITE);
  let doc = { ...freshDoc(), mode: 'subdivision' as const, boundary: SAMPLE_SUBDIVISION_SITE, streets: SAMPLE_SUBDIVISION_STREETS.map((s) => ({ ...s })) };
  doc.zones = makeRoot(doc.boundary, 'subdivision');
  const roads = computeRoads({ site: polygon(doc.boundary), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea });
  doc = { ...doc, zones: setAllBlocks(syncBlocks(doc.zones, doc.boundary, roads.blocks), 'lot_fabric') };
  const jobs = [...walk(doc.zones)].filter((w) => w.node.kind === 'block').map(({ node }) => ({ id: node.id, name: node.name, polygon: node.geometry, program: node.program?.kind, binding: bindingFor(doc, node.id) }));
  const fabric = computeFabric({ blocks: jobs, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: doc.lotMix.mixBasis, parkingParams: toParkingParams(doc.params), maxLotDepth: doc.maxLotDepth ?? undefined, lotDepth: DEFAULTS.lotDepth, maxDepthRatio: DEFAULTS.maxDepthRatio });
  layout = gradingLayoutFrom(polygon(doc.boundary), fabric, roads);
});

describe('importing a topo file', () => {
  it('reads the DXF, guesses layer roles, leaves proposed work out and notes the datum the file names', () => {
    expect(ground.format).toBe('dxf');
    expect(ground.survey!.points.length).toBeGreaterThan(400);
    expect(ground.datumInFile).toBe('CGVD28');
    expect(ground.datum).toBe('CGVD28');
    const rows = layerTable(ground);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((r) => r.role === 'spot')).toBe(true);
    expect(rows.every((r) => !/PROP/i.test(r.layer))).toBe(true);
  });

  it('places a far-away survey on the site, and leaves one that already covers it', () => {
    const b = groundBounds({ ...ground, shift: { x: 0, y: 0 } })!;
    expect(b.minX).toBeGreaterThan(1e5);
    const g = groundBounds(ground)!;
    expect(g.minX).toBeLessThan(0 + 1);
    expect(placeOnSite(g, SAMPLE_SUBDIVISION_SITE)).toEqual({ x: 0, y: 0 });
    expect(placeOnSite({ minX: 500, minY: 500, maxX: 900, maxY: 800 }, [])).toEqual({ x: -500, y: -500 });
  });

  it('reads PNEZD CSV, with the breakline code as a layer, and a GeoTIFF DEM as planning-only', async () => {
    const csv = await importGround('topo-synthetic.csv', read('topo-synthetic.csv'));
    expect(csv.format).toBe('csv');
    expect(layerTable(csv).map((r) => r.layer)).toContain('SWALE');
    const dem = await importGround('dem-synthetic.tif', read('dem-synthetic.tif'));
    expect(dem.dem).not.toBeNull();
    const s = groundSurface(dem)!;
    expect(s.planningOnly).toBe(true);
    expect(s.warnings.some((w) => w.code === 'dem-planning-only')).toBe(true);
  });

  it('refuses a file it cannot read with a plain message', async () => {
    await expect(importGround('notes.pdf', new Uint8Array([1, 2]))).rejects.toThrow(/DXF, CSV/);
    await expect(importGround('broken.dxf', new TextEncoder().encode('not a dxf'))).rejects.toThrow();
  });

  it('applies the role table: ignoring every layer leaves no ground and a blocking finding', () => {
    const roles = Object.fromEntries(layerTable(ground).map((r) => [r.layer, 'ignore' as const]));
    const g = { ...ground, roles };
    expect(groundSurvey(g)!.points).toHaveLength(0);
    expect(groundSurface(g)!.warnings.some((w) => w.severity === 'blocking')).toBe(true);
  });

  it('records the datum and an offset exactly as typed, never converting one', () => {
    const g = { ...ground, verticalOffset: 0.5, datum: 'CGVD2013' };
    expect(groundSurvey(g)!.points[0]!.z).toBeCloseTo(ground.survey!.points[0]!.z + 0.5, 9);
    const codes = groundWarnings(g).map((w) => w.code);
    expect(codes).toContain('datum-differs');
    expect(codes).toContain('offset-applied');
    expect(groundWarnings({ ...ground, datum: '' }).map((w) => w.code)).toContain('datum-unrecorded');
  });

  it('survives a JSON round trip (the project save) and rejects a damaged one', () => {
    const back = sanitiseGround(JSON.parse(JSON.stringify(ground)));
    expect(back!.survey!.points).toHaveLength(ground.survey!.points.length);
    expect(sanitiseGround({ format: 'dxf' })).toBeNull();
    expect(sanitiseGround(null)).toBeNull();
    expect(autoRole('TOPO-SPOT', { points: 3, breaklines: 0, contours: 0 })).toBe('spot');
    expect(autoRole('PROP-GRADING', { points: 3, breaklines: 0, contours: 0 })).toBe('ignore');
  });
});

describe('the project model', () => {
  it('opens an older save with no ground, default grading and yield settings', () => {
    const d = migrateDoc({ boundary: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] } as never);
    expect(d.ground).toBeNull();
    expect(d.grading).toEqual(defaultGrading());
    expect(d.yield.quick.mix.length).toBeGreaterThan(0);
    expect(d.yield.parkland.policy).toBe('toronto');
  });

  it('keeps a saved ground and drops a damaged one', () => {
    const ok = migrateDoc({ ground: JSON.parse(JSON.stringify(ground)) } as never);
    expect(ok.ground!.fileName).toBe('topo-synthetic.dxf');
    expect(migrateDoc({ ground: { format: 'dxf', survey: 5 } } as never).ground).toBeNull();
  });

  it('pins are set, replaced and cleared by lot or by place, and bad pins are dropped on load', () => {
    let pins = pinFfe([], 'L1', 134.2);
    pins = pinFfe(pins, 'L1', 134.3);
    expect(pins).toHaveLength(1);
    expect(ffePin(pins, 'L1')!.z).toBe(134.3);
    pins = pinSpot(pins, 10, 20, 131);
    pins = pinSpot(pins, 10.01, 20, 131.5);
    expect(pins.filter((p) => p.kind === 'spot')).toHaveLength(1);
    expect(spotPin(pins, 10, 20)!.z).toBe(131.5);
    expect(pinSpot(pins, 10, 20, null).some((p) => p.kind === 'spot')).toBe(false);
    expect(mergeGrading({ pins: [{ kind: 'ffe', lotId: 'a', z: 'x' }, { kind: 'ffe', lotId: 'b', z: 1 }] as never }).pins).toHaveLength(1);
    expect(GRADING_STANDARDS.filter((s) => !s.optional).length).toBe(4);
    expect(defaultGrading().standardIds).not.toContain('waterloo-engineering/road-grades');
  });
});

describe('terrain and grading compute (what the worker runs)', () => {
  it('terrain: contours, flow, slope and stats, none of it on the edge of the data', () => {
    const t = computeTerrain({ ground })!;
    expect(t.contours.length).toBeGreaterThan(5);
    expect(t.contours.some((c) => c.major)).toBe(true);
    expect(t.stats.minZ).toBeLessThan(t.stats.maxZ);
    expect(t.flow.length % 5).toBe(0);
    expect(t.ponds.length).toBeGreaterThan(0);
    expect(niceInterval(5.3)).toBe(0.5);
    expect(slopeClass(0)).toBe(0);
    expect(slopeClass(SLOPE_CLASSES[3]! + 0.01)).toBe(4);
  });

  it('grading: runs on the sample layout and gives checks, earthwork and stormwater with the disclaimer', () => {
    const run = computeGrading({ ground, layout, settings: defaultGrading() });
    expect(run.result).not.toBeNull();
    const r = run.result!;
    expect(r.disclaimer).toMatch(/P\.Eng\./);
    expect(r.lots.length).toBe(layout.lots.length);
    expect(r.earthwork.cut + r.earthwork.fill).toBeGreaterThan(0);
    const groups = groupByRule(r.violations);
    expect(groups.length).toBeGreaterThan(0);
    for (const g of groups) { expect(g.citation.length).toBeGreaterThan(0); expect(g.violations.length + g.advisories.length).toBeGreaterThan(0); }
    const storm = stormSummary(r);
    expect(storm.flows.length).toBeGreaterThan(0);
    expect([storm.notFound, storm.flows.every((f) => f.total! > 0)]).toEqual([null, true]);
    // One catchment with no coefficient: no total is given in its place, and the land use is named.
    const catchments = Object.fromEntries(Object.entries(r.stormwater.catchments).map(([k, list]) => [k, list.map((c, i) => (i ? c : { ...c, c: null, q: null, missing: ['gravelYard'] }))]));
    const gap = stormSummary({ ...r, stormwater: { ...r.stormwater, catchments } });
    expect([gap.flows.every((f) => f.total === null && f.largest === null), gap.notFound]).toEqual([true, expect.stringMatching(/not found for: gravel yard/)]);
    expect(whyGrading('cut', r, null)!.formula.join(' ')).toMatch(/cell/);
    expect(whyGrading('group', r, null, groups[0])!.citation).toBeTruthy();
    expect(GRADING_PRELIMINARY).toBe('Preliminary. A licensed engineer designs and seals the final grading plan.');
  });

  it('a pinned first floor is held, and a missing standard is listed as not checked, never guessed', () => {
    const first = computeGrading({ ground, layout, settings: defaultGrading() }).result!;
    const lot = first.lots.find((l) => l.ffe !== null)!;
    const pinned = computeGrading({ ground, layout, settings: { ...defaultGrading(), pins: pinFfe([], lot.lotId, lot.ffe! + 0.4) } }).result!;
    expect(pinned.lots.find((l) => l.lotId === lot.lotId)!.ffe).toBeCloseTo(lot.ffe! + 0.4, 6);
    const lotOnly = computeGrading({ ground, layout, settings: { ...defaultGrading(), standardIds: [GRADING_STANDARDS[0]!.id] } }).result!;
    expect(notCheckedLines(lotOnly.notChecked).length).toBeGreaterThan(0);
    expect(lotOnly.stormwater.storage).toBeNull();
    const none = computeGrading({ ground, layout, settings: { ...defaultGrading(), standardIds: [] } });
    expect(none.result).toBeNull();
    expect(none.warnings[0]!.severity).toBe('blocking');
    expect(none.warnings[0]!.message).toMatch(/swale/);
  });

  it('a blocking finding stops the run and says why', () => {
    const roles = Object.fromEntries(layerTable(ground).map((r) => [r.layer, 'ignore' as const]));
    const run = computeGrading({ ground: { ...ground, roles }, layout, settings: defaultGrading() });
    expect(run.result).toBeNull();
    expect(run.warnings[0]!.severity).toBe('blocking');
    const off = computeGrading({ ground: { ...ground, shift: { x: 50000, y: 50000 } }, layout, settings: defaultGrading() });
    expect(off.result).toBeNull();
    expect(off.warnings.some((w) => w.code === 'surface-off-site')).toBe(true);
  });

  it('worker messages have the documented shape and results survive structured cloning', () => {
    const req: WorkerRequest = { kind: 'grading', id: 7, ground, layout, settings: defaultGrading() };
    const treq: WorkerRequest = { kind: 'terrain', id: 8, ground };
    expect(Object.keys(req).sort()).toEqual(['id', 'kind', 'ground', 'layout', 'settings'].sort());
    expect(treq.kind).toBe('terrain');
    const res: WorkerResponse = { id: 7, ok: true, kind: 'grading', result: computeGrading(req), wallMs: 1 };
    const cloned = structuredClone(res);
    expect(cloned.ok && cloned.kind === 'grading' && cloned.result.result?.proposed.grid.z).toBeInstanceOf(Float64Array);
    const tres: WorkerResponse = { id: 8, ok: true, kind: 'terrain', result: computeTerrain(treq as never), wallMs: 1 };
    expect(structuredClone(tres).ok).toBe(true);
  });
});

describe('GIS layers carry the ground', () => {
  it('adds contours and swales as line layers with their elevations', async () => {
    const { buildGisLayers } = await import('../../src/io/gisLayers.ts');
    const { exportGeoPackage } = await import('../../src/io/gpkgWrite.ts');
    const t = computeTerrain({ ground })!;
    const r = computeGrading({ ground, layout, settings: defaultGrading() }).result!;
    const set = buildGisLayers({ georef: { crs: 'LOCAL' }, terrain: { contours: t.contours, swales: r.swales } });
    const ids = set.layers.map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining(['contours', 'swales']));
    const c = set.layers.find((l) => l.id === 'contours')!;
    expect(c.geometryType).toBe('LineString');
    expect(c.features[0]!.attrs.elevation).toBeTypeOf('number');
    expect((await exportGeoPackage(set)).byteLength).toBeGreaterThan(1000);
  });
});
