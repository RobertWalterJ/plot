import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { localToLonLat, isGeoreferenced, localToCrs } from '../../src/geo/crs.ts';
import { polygon, polygonArea, pt, rect } from '../../src/geometry/index.ts';
import { attributionFor, chooseBasemap, tileMatrix, visibleTiles } from '../../src/app/basemap.ts';
import { buildCommands, searchCommands } from '../../src/app/commands.ts';
import { freshDoc, migrateDoc, sanitiseGeoref, bindingFor, makeRoot, setAllBlocks, syncBlocks } from '../../src/app/docmodel.ts';
import { drawEdgeLabels } from '../../src/app/draw.ts';
import { gisFile, gisLayerSet } from '../../src/app/exportGis.ts';
import type { ExportSource } from '../../src/app/exportPlan.ts';
import { crsOptions, crsTag, georefFromOrigin, moveGeoref, placeAtLonLat, previewFromImport, referenceFromImport, rotateGeorefAbout, shiftPolygon, surveyOrigin, MAX_REFERENCE_FEATURES } from '../../src/app/georefTools.ts';
import { readableOn } from '../../src/app/theme.ts';
import { scrubValue, pixelStep } from '../../src/app/scrub.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { stepSummaries } from '../../src/app/steps.ts';
import { useStore } from '../../src/app/store.ts';
import { computeFabric, computeRoads, buildPrinciples } from '../../src/app/subdivide.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { defaultBasemap, useUi } from '../../src/app/uiStore.ts';
import { readGisFile, reprojectSource } from '../../src/io/gisImport.ts';
import { loadSql } from '../../src/io/sqlite.ts';

const bytes = (f: string) => new Uint8Array(readFileSync(`fixtures/${f}`));
const PROP = [[620000, 4840000], [620060, 4840005], [620065, 4840045], [620030, 4840055], [619998, 4840040]].map(([x, y]) => pt(x!, y!));
const PROP_AREA = polygonArea(polygon(PROP));

describe('georeference in the project', () => {
  it('defaults to local and migrates old saves', () => {
    expect(freshDoc().georef).toEqual({ crs: 'LOCAL' });
    const d = migrateDoc({ boundary: [] } as never);
    expect(d.georef).toEqual({ crs: 'LOCAL' });
    expect(d.reference).toEqual([]);
  });
  it('keeps a valid placement and drops bad ones', () => {
    const good = { crs: 'EPSG:26917', transform: { origin: { x: 620000, y: 4840000 }, rotation: 0.1, scale: 1 } };
    expect(sanitiseGeoref(good)).toEqual(good);
    expect(sanitiseGeoref({ crs: 'EPSG:26917', transform: { origin: { x: NaN, y: 0 }, rotation: 0, scale: 1 } })).toEqual({ crs: 'EPSG:26917' });
    expect(sanitiseGeoref({ crs: 'EPSG:26917', transform: { origin: { x: 1, y: 1 }, rotation: 0, scale: -2 } })).toEqual({ crs: 'EPSG:26917' });
    expect(sanitiseGeoref({ crs: 'EPSG:4326' })).toEqual({ crs: 'LOCAL' }); // degrees cannot be project coordinates
    expect(sanitiseGeoref({ crs: 'EPSG:999999' })).toEqual({ crs: 'LOCAL' });
    expect(sanitiseGeoref('nope')).toEqual({ crs: 'LOCAL' });
    expect(migrateDoc({ georef: good } as never).georef).toEqual(good);
  });
  it('the picker offers Local first, then projected systems only', () => {
    const o = crsOptions();
    expect(o[0]).toEqual({ id: 'LOCAL', label: 'Local (unreferenced)' });
    expect(o.some((x) => x.id === 'EPSG:26917')).toBe(true);
    expect(o.some((x) => x.id === 'EPSG:4326')).toBe(false);
    expect(crsTag({ crs: 'LOCAL' })).toMatch(/LOCAL/);
    expect(crsTag({ crs: 'EPSG:26917' })).toMatch(/EPSG:26917/);
  });
});

describe('placing and moving a project over the earth', () => {
  const g0 = placeAtLonLat('EPSG:26917', pt(-79.38, 43.65), pt(50, 40));
  it('puts the pivot where it was asked', () => {
    const ll = localToLonLat(g0, pt(50, 40))!;
    expect(ll.x).toBeCloseTo(-79.38, 7);
    expect(ll.y).toBeCloseTo(43.65, 7);
    expect(isGeoreferenced(g0)).toBe(true);
  });
  it('turning about the pivot leaves the pivot where it was on the map', () => {
    const before = localToCrs(g0, pt(50, 40));
    const g1 = rotateGeorefAbout(g0, pt(50, 40), 0.7);
    const after = localToCrs(g1, pt(50, 40));
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    // but another point swings round it
    expect(localToCrs(g1, pt(0, 0)).x).not.toBeCloseTo(localToCrs(g0, pt(0, 0)).x, 1);
    expect(g1.transform!.rotation).toBe(0.7);
  });
  it('moving by a local step moves the site by that step on screen, whatever the rotation', () => {
    const g1 = rotateGeorefAbout(g0, pt(50, 40), 1);
    const g2 = moveGeoref(g1, pt(10, 0));
    const a = localToCrs(g1, pt(0, 0)), b = localToCrs(g2, pt(0, 0));
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(10, 6);
    expect(Math.atan2(b.y - a.y, b.x - a.x)).toBeCloseTo(1, 6);
  });
});

describe('importing a survey', () => {
  it('shifts real coordinates to a small local origin and keeps the area', async () => {
    const src = await readGisFile('survey-utm17.dxf', bytes('survey-utm17.dxf'));
    expect(reprojectSource(src).needsCrs).toBe(true);
    const r = reprojectSource(src, { sourceCrs: 'EPSG:26917', targetCrs: 'EPSG:26917' });
    const prev = previewFromImport(r.layers, r.candidates);
    expect(prev.candidates[0]!.layer).toBe('PROP');
    expect(prev.candidates[0]!.area).toBeCloseTo(PROP_AREA, 6);
    expect(Math.abs(prev.origin.x) > 1e5 && prev.origin.x % 10 === 0).toBe(true);
    const local = prev.candidates[0]!.polygon.outer;
    expect(Math.max(...local.map((p) => Math.abs(p.x)))).toBeLessThan(100); // small numbers
    expect(polygonArea(polygon(local))).toBeCloseTo(PROP_AREA, 6);
    // other layers become reference, the boundary is not repeated there
    const ref = referenceFromImport(r.layers, prev.origin, r.candidates[0]!.feature.id);
    expect(ref.layers.map((l) => l.name).sort()).toEqual(['0', 'BLDG', 'ROAD-CL']);
    expect(ref.layers.find((l) => l.name === 'ROAD-CL')!.lines).toHaveLength(1);
  });
  it('caps the reference layer', () => {
    const feats = Array.from({ length: MAX_REFERENCE_FEATURES + 50 }, (_, i) => ({ id: `a#${i}`, layer: 'a', kind: 'point' as const, point: pt(i, i), attributes: {} }));
    const r = referenceFromImport([{ name: 'a', role: 'other', features: feats }], pt(0, 0));
    expect(r.kept).toBe(MAX_REFERENCE_FEATURES);
    expect(r.dropped).toBe(50);
  });
  it('goes through the store: ask for the system, pick PROP, area matches, undo restores', async () => {
    const s = useStore.getState();
    s.reset();
    const src = await readGisFile('survey-utm17.dxf', bytes('survey-utm17.dxf'));
    s.gisStart('survey-utm17.dxf', src);
    expect(useStore.getState().gis!.result!.needsCrs).toBe(true);
    useStore.getState().gisSetSourceCrs('EPSG:26917');
    const flow = useStore.getState().gis!;
    expect(flow.targetCrs).toBe('EPSG:26917');
    expect(flow.preview!.candidates[0]!.layer).toBe('PROP');
    useStore.getState().gisHover(flow.preview!.candidates[0]!.id);
    expect(useStore.getState().gis!.hover).toBe(flow.preview!.candidates[0]!.id);
    useStore.getState().gisUse(flow.preview!.candidates[0]!.id);
    const d = useStore.getState().doc;
    expect(useStore.getState().gis).toBeNull();
    expect(polygonArea(polygon(d.boundary))).toBeCloseTo(PROP_AREA, 6);
    expect(d.georef.crs).toBe('EPSG:26917');
    expect(d.georef.transform!.origin.x).toBeGreaterThan(6e5);
    // real coordinates come back through the georef
    const back = d.boundary.map((p) => localToCrs(d.georef, p));
    for (const p of PROP) expect(back.some((q) => Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6)).toBe(true);
    expect(d.reference.length).toBeGreaterThan(0);
    useStore.getState().undo();
    expect(useStore.getState().doc.georef.crs).toBe('LOCAL');
    expect(useStore.getState().doc.boundary).toEqual([]);
  });
  it('a file in longitude and latitude needs no question', async () => {
    const src = await readGisFile('survey-lonlat.geojson', bytes('survey-lonlat.geojson'));
    const r = reprojectSource(src);
    expect(r.needsCrs).toBe(false);
    expect(r.targetCrs).toBe('EPSG:26917');
    expect(r.candidates[0]!.area).toBeCloseTo(PROP_AREA, 0);
  });
});

describe('the map under the plan', () => {
  const view = { ox: 400, oy: 300, scale: 2 };
  const utm = georefFromOrigin('EPSG:26917', pt(620000, 4840000));
  it('offers OpenStreetMap and custom tiles, and reasons for a bad template', () => {
    const s = defaultBasemap();
    expect(s.on).toBe(false);
    expect(chooseBasemap(s).choice?.def.id).toBe('osm');
    expect(attributionFor(s)).toContain('OpenStreetMap');
    expect(chooseBasemap({ ...s, provider: 'custom', customUrl: 'http://x/{z}/{x}/{y}.png' }).problem).toMatch(/https/);
    const ok = chooseBasemap({ ...s, provider: 'custom', customUrl: 'https://t.example/{z}/{x}/{y}.png', customAttribution: 'Example' });
    expect(ok.choice?.template).toBe('https://t.example/{z}/{x}/{y}.png');
    expect(attributionFor({ ...s, provider: 'custom', customAttribution: 'Example' })).toBe('Example');
  });
  it('asks for no tiles for a local project, and a sensible few for a placed one', () => {
    const choice = chooseBasemap(defaultBasemap()).choice!;
    expect(visibleTiles({ crs: 'LOCAL' }, view, 800, 600, choice)).toEqual([]);
    const tiles = visibleTiles(utm, view, 800, 600, choice);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(36);
    expect(tiles.every((t) => t.url.startsWith('https://tile.openstreetmap.org/'))).toBe(true);
  });
  it('places a tile so its north-west corner lands where the map says', () => {
    const choice = chooseBasemap(defaultBasemap()).choice!;
    const t = visibleTiles(utm, view, 800, 600, choice)[0]!;
    const m = tileMatrix(t.affine, view);
    // tile pixel (0,0) in local metres is (e, f); on screen it is origin + scale * local, y flipped
    expect(m[4]).toBeCloseTo(view.ox + view.scale * t.affine[4], 9);
    expect(m[5]).toBeCloseTo(view.oy - view.scale * t.affine[5], 9);
  });
});

describe('GIS export from the app', () => {
  const doc = freshDoc();
  doc.boundary = SAMPLE_SUBDIVISION_SITE;
  doc.streets = SAMPLE_SUBDIVISION_STREETS;
  const roads = computeRoads({ site: polygon(doc.boundary), streets: doc.streets, binding: bindingFor(doc, doc.zones.id), minBlockArea: 100 });
  doc.zones = setAllBlocks(syncBlocks(makeRoot(doc.boundary, 'subdivision'), doc.boundary, roads.blocks), 'lot_fabric');
  const blocks = doc.zones.children.map((n) => ({ id: n.id, name: n.name, polygon: n.geometry, program: n.program?.kind, binding: bindingFor(doc, n.id) }));
  const fabric = computeFabric({ blocks, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: 'units', parkingParams: toParkingParams(doc.params), maxLotDepth: 45, principles: buildPrinciples(doc, roads) });
  const src: ExportSource = { mode: 'subdivision', site: polygon(doc.boundary), roads, fabric, typologyLabels: {} };
  const placed = { ...doc, georef: georefFromOrigin('EPSG:26917', pt(620000, 4840000)) };

  it('writes a GeoPackage that opens, with a table per layer and the lot count', async () => {
    const f = await gisFile('gpkg', placed, src);
    expect(f.name).toBe('plot-gis.gpkg');
    const SQL = await loadSql();
    const db = new SQL.Database(f.data as Uint8Array);
    const rows = db.exec("SELECT table_name FROM gpkg_contents")[0]!.values.map((r) => String(r[0]));
    expect(rows).toContain('lots');
    expect(rows).toContain('site_boundary');
    expect(Number(db.exec('SELECT COUNT(*) FROM lots')[0]!.values[0]![0])).toBe(fabric.lots.length);
    db.close();
  });
  it('writes Shapefiles in a zip with .prj and .qml', async () => {
    const f = await gisFile('shp', placed, src);
    const names = Object.keys(unzipSync(f.data as Uint8Array));
    expect(names).toContain('lots.shp');
    expect(names).toContain('lots.prj');
    expect(names).toContain('lots.qml');
  });
  it('writes GeoJSON in longitude and latitude, and refuses for a local project', async () => {
    const f = await gisFile('geojson-lonlat', placed, src);
    const j = JSON.parse(f.data as string);
    const lot = j.features.find((x: { properties: { layer: string } }) => x.properties.layer === 'lots');
    const [lon, lat] = lot.geometry.coordinates[0][0][0];
    expect(lon).toBeLessThan(-70);
    expect(lat).toBeGreaterThan(40);
    await expect(gisFile('geojson-lonlat', doc, src)).rejects.toThrow(/no coordinate system/);
    expect(gisLayerSet(doc, src).crs).toBe('LOCAL');
  });
});

describe('scrubbing numbers', () => {
  it('uses the step, or about one percent of the value', () => {
    expect(pixelStep(100, 5)).toBe(5);
    expect(pixelStep(200, null)).toBe(2);
    expect(pixelStep(2, null)).toBe(0.1);
  });
  it('drags, fine-tunes, snaps and clamps', () => {
    expect(scrubValue(10, 5, { step: 1 })).toBe(15);
    expect(scrubValue(10, 5, { step: 1, fine: true })).toBe(15); // a whole-number field moves a whole step either way
    expect(scrubValue(10, 5, { step: 0.5, fine: true })).toBe(10.25);
    expect(scrubValue(10, 3, { step: 0.5, min: 0, max: 10.5 })).toBe(10.5);
    expect(scrubValue(10, -100, { step: 1, min: 0 })).toBe(0);
    expect(scrubValue(12.3, 4, { step: 1, snap: true }) % 1).toBe(0);
    expect(Number.isInteger(scrubValue(45, 7, { step: null, snap: true }))).toBe(true);
  });
});

describe('labels, text colour and step summaries', () => {
  it('chooses dark or light text by the fill, not the theme', () => {
    expect(readableOn('#f2e27a')).toBe('#141414'); // light yellow: dark text
    expect(readableOn('#8e2f2a')).toBe('#ffffff'); // red-brown: light text
    expect(readableOn('#000000')).toBe('#ffffff');
    expect(readableOn('#ffffff')).toBe('#141414');
  });
  it('sets edge labels outside the boundary and clear of street centrelines', () => {
    const texts: { text: string; x: number; y: number }[] = [];
    const g = new Proxy({}, { get: (_t, k: string) => (k === 'measureText' ? () => ({ width: 40 }) : k === 'fillText' ? (text: string, x: number, y: number) => { texts.push({ text, x, y }); } : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
    const ring = [pt(0, 0), pt(400, 0), pt(400, 250), pt(0, 250)];
    const v = { ox: 100, oy: 400, scale: 1.5 };
    // A street meets the middle of the bottom and top edges.
    drawEdgeLabels(g, ring, v, [[pt(200, 0), pt(200, 250)]]);
    const bottom = texts.find((t) => t.text === '400.0 m' && t.y > 400)!;
    expect(bottom).toBeDefined();
    expect(bottom.y).toBeGreaterThan(400); // below the bottom edge, outside the site
    expect(Math.abs(bottom.x - (100 + 200 * 1.5))).toBeGreaterThanOrEqual(30); // not at the street
    const sides = texts.filter((t) => t.text === '250.0 m').map((t) => t.x).sort((a, b) => a - b);
    expect(sides[0]).toBeLessThan(100); // outside the left edge
    expect(sides.at(-1)).toBeGreaterThan(700); // and the right edge
  });
  it('summarises each step in a line', () => {
    const d = freshDoc();
    expect(stepSummaries(d, undefined, null, 'mockup')[0]).toBe('No site yet');
    d.boundary = SAMPLE_SUBDIVISION_SITE;
    d.mode = 'subdivision';
    d.streets = SAMPLE_SUBDIVISION_STREETS;
    const s = stepSummaries(d, { metrics: { lots: 254, relief: 3 } } as never, null, 'mockup');
    expect(s[0]).toBe('10.0 ha, 4 edges');
    expect(s[1]).toMatch(/Toronto/);
    expect(s[2]).toBe('Subdivision, 4 streets');
    expect(s[3]).toBe('254 lots, 3 relief');
    expect(s[4]).toBe('No ground yet');
    expect(s[5]).toBe('Mock-up');
    d.georef = georefFromOrigin('EPSG:26917', pt(0, 0));
    expect(stepSummaries(d, undefined, null, 'mockup')[0]).toMatch(/UTM zone 17N|17N/);
  });
});

describe('clean view, isolate and palette entries', () => {
  it('toggles in the interface state', () => {
    useUi.getState().setClean(true);
    expect(useUi.getState().clean).toBe(true);
    useUi.getState().setClean(false);
    useUi.getState().setIsolate(true);
    expect(useUi.getState().isolate).toBe(true);
    useUi.getState().setIsolate(false);
  });
  it('lists the GIS and view actions', () => {
    const c = buildCommands();
    for (const w of ['coordinate system', 'place on map', 'map source: openstreetmap', 'clean view', 'isolate', 'geopackage', 'survey']) expect(searchCommands(c, w).length, w).toBeGreaterThan(0);
    expect(searchCommands(c, 'geopackage')[0]!.label).toBe('Export GeoPackage');
    searchCommands(c, 'map show hide')[0]!.run();
    expect(useUi.getState().basemap.on).toBe(true);
    useUi.getState().setBasemap({ on: false });
  });
});

void rect;
