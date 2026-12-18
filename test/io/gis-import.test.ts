import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { candidateCrsForBounds, transformPoint } from '../../src/geo/crs.ts';
import { polygonArea } from '../../src/geometry/index.ts';
import { readDxfLayers, importDxf } from '../../src/io/dxf.ts';
import { crsFromGeoJsonName } from '../../src/io/geojsonRead.ts';
import { importGeoJson } from '../../src/io/geojson.ts';
import { importGisFile, layerRole, readGisFile, reprojectSource } from '../../src/io/gisImport.ts';
import { fixtureBytes, fixtureText, sql } from './gis-fixtures.ts';

// The synthetic lot: five sides in NAD83 / UTM 17N, area from the shoelace formula.
const PROP: [number, number][] = [[620000, 4840000], [620060, 4840005], [620065, 4840045], [620030, 4840055], [619998, 4840040]];
const shoelace = (p: [number, number][]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
const AREA = shoelace(PROP);

describe('DXF in real world coordinates', () => {
  const text = fixtureText('survey-utm17.dxf');
  it('keeps coordinates (no shift to origin) and groups by layer', () => {
    const { layers, warnings } = readDxfLayers(text);
    expect(layers.map((l) => l.name).sort()).toEqual(['0', 'BLDG', 'PROP', 'ROAD-CL']);
    const prop = layers.find((l) => l.name === 'PROP')!.features[0]!;
    expect(prop.geometry.type).toBe('Polygon');
    expect((prop.geometry as { coordinates: number[][][] }).coordinates[0]![0]).toEqual([620000, 4840000]);
    expect(layers.find((l) => l.name === 'ROAD-CL')!.features[0]!.geometry.type).toBe('LineString');
    expect(layers.every((l) => l.crs === null)).toBe(true);
    expect(warnings.join(' ')).not.toMatch(/assumed/); // $INSUNITS 6 is stated
  });
  it('keeps the old importer working', () => {
    expect(importDxf(text).polygons.length).toBeGreaterThan(0);
  });
  it('needs a CRS, offers likely ones, and ranks the PROP layer first', async () => {
    const src = await readGisFile('survey.dxf', new TextEncoder().encode(text));
    const res = reprojectSource(src);
    expect(res.needsCrs).toBe(true);
    expect(res.crsCandidates[0]!.id).toBe('EPSG:26917');
    const ok = reprojectSource(src, { sourceCrs: 'EPSG:26917', targetCrs: 'EPSG:26917' });
    expect(ok.needsCrs).toBe(false);
    expect(ok.candidates[0]!.feature.layer).toBe('PROP');
    expect(ok.candidates[0]!.area).toBeCloseTo(AREA, 6);
    // The big sheet frame on layer 0 is larger but ranks below the PROP layer.
    const frame = ok.candidates.find((c) => c.feature.layer === '0')!;
    expect(frame.area).toBeGreaterThan(ok.candidates[0]!.area);
    expect(frame.score).toBeLessThan(ok.candidates[0]!.score);
    expect(ok.layers.find((l) => l.name === 'BLDG')!.role).toBe('building');
    expect(ok.layers.find((l) => l.name === 'ROAD-CL')!.features[0]!.kind).toBe('line');
    expect(ok.candidates[0]!.reasons.join(' ')).toMatch(/boundary/);
    // coordinates untouched
    expect(ok.candidates[0]!.polygon.outer.some((p) => p.x === 620060 && p.y === 4840005)).toBe(true);
  });
  it('reprojects UTM to MTM 10 to the transform of each vertex', async () => {
    const src = await readGisFile('survey.dxf', new TextEncoder().encode(text));
    const mtm = reprojectSource(src, { sourceCrs: 'EPSG:26917', targetCrs: 'EPSG:32190' });
    const want = transformPoint('EPSG:26917', 'EPSG:32190', { x: 620060, y: 4840005 });
    const got = mtm.candidates[0]!.polygon.outer.find((p) => Math.abs(p.x - want.x) < 1e-6 && Math.abs(p.y - want.y) < 1e-6);
    expect(got).toBeDefined();
    // Both grids have a scale factor near 1 here, so the area barely changes.
    expect(mtm.candidates[0]!.area).toBeGreaterThan(AREA * 0.999);
    expect(mtm.candidates[0]!.area).toBeLessThan(AREA * 1.001);
  });
  it('reads feet from $INSUNITS and ranks name patterns', () => {
    const feet = text.replace('$INSUNITS\n70\n6', '$INSUNITS\n70\n2');
    const { layers, warnings } = readDxfLayers(feet);
    const x = (layers.find((l) => l.name === 'PROP')!.features[0]!.geometry as { coordinates: number[][][] }).coordinates[0]![0]![0]!;
    expect(x).toBeCloseTo(620000 * 0.3048, 6);
    expect(warnings.join(' ')).toMatch(/feet/);
    expect(layerRole('PROP')).toBe('boundary');
    expect(layerRole('C-PROP-BNDY')).toBe('boundary');
    expect(layerRole('Property Line')).toBe('boundary');
    expect(layerRole('PL')).toBe('boundary');
    expect(layerRole('BLDG-FOOTPRINT')).toBe('building');
    expect(layerRole('EASEMENT')).toBe('easement');
    expect(layerRole('0')).toBe('other');
  });
  it('treats a polyline whose ends meet as closed', () => {
    const open = text.replace('0\nLWPOLYLINE\n8\nPROP\n90\n5\n70\n1', '0\nLWPOLYLINE\n8\nPROP\n90\n5\n70\n0')
      .replace('10\n619998\n20\n4840040', '10\n619998\n20\n4840040\n10\n620000\n20\n4840000').replace('90\n5\n70\n0', '90\n6\n70\n0');
    const l = readDxfLayers(open).layers.find((x) => x.name === 'PROP')!;
    expect(l.features[0]!.geometry.type).toBe('Polygon');
  });
});

describe('GeoJSON in lon/lat', () => {
  it('detects lon/lat, converts to the project CRS and keeps real coordinates', async () => {
    const res = await importGisFile('survey-lonlat.geojson', fixtureBytes('survey-lonlat.geojson'), { targetCrs: 'EPSG:26917' });
    expect(res.sourceCrs).toBe('EPSG:4326');
    expect(res.candidates[0]!.feature.layer).toBe('PROP');
    expect(res.candidates[0]!.area).toBeCloseTo(AREA, 1);
    const p = res.candidates[0]!.polygon.outer;
    expect(Math.min(...p.map((q) => q.x))).toBeCloseTo(619998, 2);
    expect(res.warnings.join(' ')).toMatch(/Converted/);
  });
  it('defaults the target to the usual UTM zone and refuses a geographic target', async () => {
    const res = await importGisFile('s.geojson', fixtureBytes('survey-lonlat.geojson'));
    expect(res.targetCrs).toBe('EPSG:26917');
    await expect(importGisFile('s.geojson', fixtureBytes('survey-lonlat.geojson'), { targetCrs: 'EPSG:4326' })).rejects.toThrow(/projected/i);
  });
  it('reads a legacy crs member and plain projected coordinates', async () => {
    const geo = JSON.stringify({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::26917' } }, features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[620000, 4840000], [620050, 4840000], [620050, 4840040], [620000, 4840040], [620000, 4840000]]] } }] });
    const r = await importGisFile('x.geojson', new TextEncoder().encode(geo), { targetCrs: 'EPSG:32190' });
    expect(r.sourceCrs).toBe('EPSG:26917');
    expect(r.candidates[0]!.area).toBeGreaterThan(1990);
    expect(r.candidates[0]!.area).toBeLessThan(2010);
    expect(crsFromGeoJsonName('EPSG:2952')).toBe('EPSG:2952');
    expect(crsFromGeoJsonName('urn:ogc:def:crs:OGC:1.3:CRS84')).toBe('EPSG:4326');
    expect(crsFromGeoJsonName('urn:ogc:def:crs:EPSG:6.6:4326')).toBe('EPSG:4326');
    const bare = JSON.stringify({ type: 'Polygon', coordinates: [[[620000, 4840000], [620050, 4840000], [620050, 4840040], [620000, 4840000]]] });
    expect((await readGisFile('b.geojson', new TextEncoder().encode(bare))).detectedCrs).toBeNull();
  });
  it('keeps the legacy local-metres importer unchanged', () => {
    expect(importGeoJson(fixtureText('survey-lonlat.geojson')).polygons).toHaveLength(2);
  });
});

describe('zipped Shapefile', () => {
  it('reads the .prj, attributes and polygons', async () => {
    const res = await importGisFile('survey.zip', fixtureBytes('survey-utm17-shp.zip'), { targetCrs: 'EPSG:26917' });
    expect(res.sourceCrs).toBe('EPSG:26917');
    expect(res.sourceCrsVia).toBe('file');
    expect(res.layers.map((l) => l.name).sort()).toEqual(['lot_envelopes', 'site_boundary']);
    expect(res.candidates[0]!.feature.layer).toBe('site_boundary');
    expect(res.candidates[0]!.area).toBeCloseTo(AREA, 6);
    expect(res.candidates[0]!.feature.attributes.name).toBe('Site');
    expect(res.candidates[0]!.feature.attributes.area).toBeCloseTo(AREA, 5);
  });
  it('reprojects to MTM 10', async () => {
    const res = await importGisFile('survey.zip', fixtureBytes('survey-utm17-shp.zip'), { targetCrs: 'EPSG:2952' });
    const want = transformPoint('EPSG:26917', 'EPSG:2952', { x: 620000, y: 4840000 });
    expect(res.candidates[0]!.polygon.outer.some((p) => Math.abs(p.x - want.x) < 1e-6 && Math.abs(p.y - want.y) < 1e-6)).toBe(true);
    expect(Math.abs(polygonArea(res.candidates[0]!.polygon) - AREA)).toBeLessThan(AREA * 1e-3);
  });
  it('asks for a CRS when there is no .prj, and takes the user choice', async () => {
    const files = new Map<string, Uint8Array>();
    const { unzipSync } = await import('fflate');
    for (const [k, v] of Object.entries(unzipSync(fixtureBytes('survey-utm17-shp.zip')))) if (!k.endsWith('.prj') && !k.endsWith('.qml')) files.set(k, v);
    const bytes = zipSync(Object.fromEntries(files));
    const need = await importGisFile('x.zip', bytes);
    expect(need.needsCrs).toBe(true);
    expect(need.crsCandidates[0]!.id).toBe('EPSG:26917');
    const ok = await importGisFile('x.zip', bytes, { sourceCrs: 'EPSG:26917' });
    expect(ok.sourceCrsVia).toBe('user');
    expect(ok.candidates[0]!.area).toBeCloseTo(AREA, 6);
  });
  it('rejects a zip with no shapefile', async () => {
    await expect(importGisFile('a.zip', zipSync({ 'a.txt': new Uint8Array([1]) }))).rejects.toThrow(/No \.shp/);
  });
});

describe('GeoPackage', () => {
  it('reads features, attributes and the CRS from gpkg_spatial_ref_sys', async () => {
    const res = await importGisFile('survey.gpkg', fixtureBytes('survey-utm17.gpkg'), { sql: await sql(), targetCrs: 'EPSG:26917' });
    expect(res.sourceCrs).toBe('EPSG:26917');
    expect(res.layers.map((l) => l.name).sort()).toEqual(['lot_envelopes', 'site_boundary']);
    expect(res.candidates[0]!.feature.layer).toBe('site_boundary');
    expect(res.candidates[0]!.area).toBeCloseTo(AREA, 6);
    expect(res.candidates[0]!.feature.attributes.name).toBe('Site');
    expect(res.candidates[0]!.feature.attributes.fid).toBe(1);
  });
  it('rejects a SQLite file that is not a GeoPackage', async () => {
    const SQL = await sql();
    const db = new SQL.Database();
    db.run('CREATE TABLE t (a)');
    await expect(importGisFile('x.gpkg', db.export(), { sql: SQL })).rejects.toThrow(/not a GeoPackage/);
  });
});

describe('CRS guesses and format detection', () => {
  it('finds UTM 17N and MTM 10 for Toronto-area plain coordinates', () => {
    const utm = candidateCrsForBounds({ minX: 619900, minY: 4839900, maxX: 620200, maxY: 4840200 });
    expect(utm[0]!.id).toBe('EPSG:26917');
    expect(utm.map((c) => c.id)).toContain('EPSG:2958');
    const mtm = candidateCrsForBounds({ minX: 313900, minY: 4834700, maxX: 314200, maxY: 4835000 });
    expect(mtm[0]!.id).toBe('EPSG:32190');
    expect(candidateCrsForBounds({ minX: 0, minY: 0, maxX: 10, maxY: 10 })).toEqual([]);
  });
  it('rejects an unknown file type', async () => {
    await expect(readGisFile('x.txt', new TextEncoder().encode('hello'))).rejects.toThrow(/Unrecognised/);
  });
});
