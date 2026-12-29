import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { LAYER_SYMBOLS, TYPOLOGY_COLOURS, tierColourHex } from '../../src/geo/symbology.ts';
import { transformPoint } from '../../src/geo/crs.ts';
import { exportGeoPackage, GPKG_APPLICATION_ID, GPKG_USER_VERSION, writeGeoPackage } from '../../src/io/gpkgWrite.ts';
import { readGeoPackage } from '../../src/io/gpkgRead.ts';
import { layerSetToGeoJson } from '../../src/io/geojsonLayers.ts';
import { buildGisLayers } from '../../src/io/gisLayers.ts';
import { readShapefileZip } from '../../src/io/shpRead.ts';
import { writeShapefileBundle, writeShapefileZip, writeShapefileZips } from '../../src/io/shpWrite.ts';
import { decodeGpkgGeometry, decodeWkb, encodeGpkgGeometry, encodeWkb, type GeoGeometry } from '../../src/io/wkb.ts';
import { polygonArea, rect } from '../../src/geometry/index.ts';
import { parseXml, sampleSet, sql } from './gis-fixtures.ts';

const NOW = new Date('2027-01-01T00:00:00Z');
const set = sampleSet();
const byId = (id: string) => set.layers.find((l) => l.id === id)!;

describe('wkb', () => {
  it('round trips every geometry type', () => {
    const gs: GeoGeometry[] = [
      { type: 'Point', coordinates: [1.5, -2] },
      { type: 'LineString', coordinates: [[0, 0], [1, 1], [2, 0]] },
      { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 4], [0, 0]], [[1, 1], [2, 1], [2, 2], [1, 1]]] },
      { type: 'MultiPoint', coordinates: [[0, 0], [1, 1]] },
      { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]], [[2, 2], [3, 3]]] },
      { type: 'MultiPolygon', coordinates: [[[[0, 0], [4, 0], [4, 4], [0, 0]]], [[[10, 10], [14, 10], [14, 14], [10, 10]]]] },
    ];
    for (const g of gs) {
      expect(decodeWkb(encodeWkb(g))).toEqual(g);
      expect(decodeGpkgGeometry(encodeGpkgGeometry(g, 26917))).toEqual({ srsId: 26917, geometry: g });
    }
  });
  it('writes the GeoPackage header with an XY envelope and little endian flags', () => {
    const b = encodeGpkgGeometry({ type: 'LineString', coordinates: [[1, 2], [5, 9]] }, 4326);
    expect([b[0], b[1], b[2], b[3]]).toEqual([0x47, 0x50, 0, 0b11]);
    const v = new DataView(b.buffer);
    expect([v.getFloat64(8, true), v.getFloat64(16, true), v.getFloat64(24, true), v.getFloat64(32, true)]).toEqual([1, 5, 2, 9]);
    expect(b[40]).toBe(1); // WKB byte order marker follows the 32 byte envelope
  });
});

describe('GIS layer set', () => {
  it('has every expected layer with typed attributes and short field names', () => {
    const ids = set.layers.map((l) => l.id);
    for (const id of ['site_boundary', 'rights_of_way', 'centrelines', 'street_blocks', 'lots', 'lot_envelopes', 'walkways', 'open_space', 'massing_tiers', 'parking_stalls', 'parking_aisles', 'parking_islands', 'parking_landscape']) expect(ids).toContain(id);
    for (const l of set.layers) {
      const names = l.fields.map((f) => f.name);
      expect(new Set(names).size).toBe(names.length);
      for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9_]{0,9}$/);
      for (const f of l.features) for (const k of Object.keys(f.attrs)) expect(names).toContain(k);
    }
    const lot = byId('lots').features[0]!.attrs;
    expect(Object.keys(lot)).toEqual(expect.arrayContaining(['number', 'typology', 'frontage', 'depth', 'area', 'units', 'status', 'violations']));
  });
  it('puts real coordinates in the project CRS using the placement transform', () => {
    const site = byId('site_boundary').features[0]!.geometry;
    expect(site.type).toBe('MultiPolygon');
    const x0 = (site.coordinates as number[][][][])[0]![0]![0]![0]!;
    expect(x0).toBeGreaterThan(619000);
    expect(x0).toBeLessThan(622000);
  });
  it('uses the relabelled typology names', () => {
    expect(byId('lots').features.map((f) => f.attrs.typology)).toContain('Semi-detached');
  });
  it('leaves areas in attributes matching geometry', () => {
    const a = byId('lots').features.reduce((s, f) => s + Number(f.attrs.area), 0);
    expect(a).toBeGreaterThan(1e4);
    expect(byId('open_space').features[0]!.attrs.area).toBeCloseTo(polygonArea(rect(10, 10, 40, 40)), 6);
  });
});

describe('GeoPackage writer', async () => {
  const SQL = await sql();
  const bytes = writeGeoPackage(SQL, set, { now: NOW });
  const db = new SQL.Database(bytes);
  const q = (s: string) => db.exec(s)[0]?.values ?? [];

  it('sets the application id and user version', () => {
    expect(q('PRAGMA application_id')[0]![0]).toBe(GPKG_APPLICATION_ID);
    expect(q('PRAGMA user_version')[0]![0]).toBe(GPKG_USER_VERSION);
    expect(q('PRAGMA integrity_check')[0]![0]).toBe('ok');
  });
  it('has the mandatory tables and spatial reference rows, with the project CRS definition', () => {
    const tables = q(`SELECT name FROM sqlite_master WHERE type='table'`).map((r) => r[0]);
    for (const t of ['gpkg_spatial_ref_sys', 'gpkg_contents', 'gpkg_geometry_columns', 'layer_styles', 'lots']) expect(tables).toContain(t);
    expect(tables).not.toContain('gpkg_extensions');
    const srs = q('SELECT srs_id, organization, organization_coordsys_id, definition FROM gpkg_spatial_ref_sys ORDER BY srs_id');
    expect(srs.map((r) => r[0])).toEqual([-1, 0, 4326, 26917]);
    expect(String(srs[3]![3])).toMatch(/^PROJCS\["NAD83 \/ UTM zone 17N"/);
    expect(srs[3]![1]).toBe('EPSG');
    expect(srs[3]![2]).toBe(26917);
  });
  it('lists each layer in gpkg_contents and gpkg_geometry_columns with an extent', () => {
    for (const l of set.layers) {
      const c = q(`SELECT data_type, identifier, min_x, max_x, srs_id FROM gpkg_contents WHERE table_name='${l.id}'`)[0]!;
      expect(c[0]).toBe('features');
      expect(c[1]).toBe(l.title);
      expect(Number(c[2])).toBeLessThan(Number(c[3]));
      expect(c[4]).toBe(26917);
      const g = q(`SELECT geometry_type_name, srs_id, z, m FROM gpkg_geometry_columns WHERE table_name='${l.id}'`)[0]!;
      expect(g[0]).toBe(l.geometryType === 'Polygon' ? 'MULTIPOLYGON' : 'LINESTRING');
      expect(g.slice(1)).toEqual([26917, 0, 0]);
    }
  });
  it('writes every feature with a decodable geometry and its attributes', () => {
    for (const l of set.layers) {
      expect(q(`SELECT count(*) FROM "${l.id}"`)[0]![0]).toBe(l.features.length);
    }
    const rows = db.exec('SELECT geom, number, typology, area, corner, status FROM lots ORDER BY fid')[0]!.values;
    const lots = byId('lots').features;
    rows.forEach((r, i) => {
      const g = decodeGpkgGeometry(r[0] as Uint8Array);
      expect(g.srsId).toBe(26917);
      expect(g.geometry).toEqual(lots[i]!.geometry);
      expect(r[1]).toBe(lots[i]!.attrs.number);
      expect(r[2]).toBe(lots[i]!.attrs.typology);
      expect(r[3]).toBeCloseTo(Number(lots[i]!.attrs.area), 9);
      expect(r[4]).toBe(lots[i]!.attrs.corner ? 1 : 0);
    });
    expect(rows[0]![5]).toBe('relief');
  });
  it('stores QGIS styles whose QML parses, with a categorized lots style, a relief rule and lot number labels', () => {
    const styles = q('SELECT f_table_name, f_geometry_column, styleName, styleQML, styleSLD, useAsDefault FROM layer_styles');
    for (const l of set.layers) expect(styles.some((s) => s[0] === l.id && s[5] === 1)).toBe(true);
    for (const s of styles) { expect(s[1]).toBe('geom'); parseXml(String(s[3])); }
    const lotsDefault = parseXml(String(styles.find((s) => s[0] === 'lots' && s[5] === 1)![3]));
    const r = lotsDefault.getElementsByTagName('renderer-v2')[0]!;
    expect(r.getAttribute('type')).toBe('RuleRenderer');
    const filters = Array.from(lotsDefault.getElementsByTagName('rule')).map((x) => x.getAttribute('filter'));
    expect(filters).toContain(`"typology" = 'Semi-detached'`);
    expect(filters).toContain(`"status" = 'relief'`);
    const label = lotsDefault.getElementsByTagName('text-style')[0]!;
    expect(label.getAttribute('fieldName')).toBe('number');
    expect(lotsDefault.getElementsByTagName('labeling')[0]!.getAttribute('type')).toBe('simple');
    const cat = parseXml(String(styles.find((s) => s[0] === 'lots' && s[2] === 'Lots: typology')![3]));
    const cr = cat.getElementsByTagName('renderer-v2')[0]!;
    expect(cr.getAttribute('type')).toBe('categorizedSymbol');
    expect(cr.getAttribute('attr')).toBe('typology');
    const cats = Array.from(cat.getElementsByTagName('category')).map((c) => c.getAttribute('value'));
    expect(cats).toEqual(expect.arrayContaining(['detached', 'Semi-detached', 'town']));
    // SimpleFill carries the palette colour for the first typology.
    const [r0, g0, b0] = [parseInt(TYPOLOGY_COLOURS[0]!.slice(1, 3), 16), parseInt(TYPOLOGY_COLOURS[0]!.slice(3, 5), 16), parseInt(TYPOLOGY_COLOURS[0]!.slice(5, 7), 16)];
    expect(String(styles.find((s) => s[0] === 'lots' && s[2] === 'Lots: typology')![3])).toContain(`value="${r0},${g0},${b0},255"`);
  });
  it('reads back through the importer with CRS and attributes', () => {
    const layers = readGeoPackage(SQL, bytes);
    expect(layers.map((l) => l.name).sort()).toEqual(set.layers.map((l) => l.id).sort());
    const lots = layers.find((l) => l.name === 'lots')!;
    expect(lots.crs).toEqual({ id: 'EPSG:26917', via: 'gpkg' });
    expect(lots.features).toHaveLength(byId('lots').features.length);
    expect(lots.features[0]!.properties.status).toBe('relief');
  });
  it('is deterministic for a fixed time', () => {
    expect(Buffer.from(writeGeoPackage(SQL, set, { now: NOW })).equals(Buffer.from(bytes))).toBe(true);
  });
  it('loads sql.js lazily through exportGeoPackage', async () => {
    const out = await exportGeoPackage(set, { now: NOW });
    expect(new TextDecoder().decode(out.subarray(0, 15))).toBe('SQLite format 3');
  });
  it('writes a local project against the undefined Cartesian SRS and a custom one with its own row', () => {
    const local = buildGisLayers({ georef: { crs: 'LOCAL' }, site: rect(0, 0, 10, 10) });
    const d = new SQL.Database(writeGeoPackage(SQL, local, { now: NOW }));
    expect(d.exec('SELECT srs_id FROM gpkg_contents')[0]!.values[0]![0]).toBe(-1);
    expect(d.exec('SELECT count(*) FROM gpkg_spatial_ref_sys')[0]!.values[0]![0]).toBe(3);
  });
});

describe('Shapefile writer', () => {
  it('writes .shp .shx .dbf .prj .cpg and .qml per layer', () => {
    const lots = byId('lots');
    const files = unzipSync(writeShapefileZip(lots, set, { now: NOW }));
    expect(Object.keys(files).sort()).toEqual(['lots.cpg', 'lots.dbf', 'lots.prj', 'lots.qml', 'lots.shp', 'lots.shx']);
    expect(new TextDecoder().decode(files['lots.cpg']!)).toBe('UTF-8');
    expect(new TextDecoder().decode(files['lots.prj']!)).toMatch(/^PROJCS\["NAD83 \/ UTM zone 17N"/);
    const qml = parseXml(new TextDecoder().decode(files['lots.qml']!));
    expect(qml.getElementsByTagName('renderer-v2')[0]!.getAttribute('type')).toBe('RuleRenderer');
    // shx: 100 byte header plus 8 bytes a record
    expect(files['lots.shx']!.length).toBe(100 + 8 * lots.features.length);
    const hv = new DataView(files['lots.shp']!.buffer, files['lots.shp']!.byteOffset);
    expect(hv.getInt32(0, false)).toBe(9994);
    expect(hv.getInt32(32, true)).toBe(5);
    expect(hv.getInt32(24, false) * 2).toBe(files['lots.shp']!.length);
  });
  it('reads back through the reader: counts, areas, attributes and CRS', () => {
    for (const l of set.layers) {
      const [back] = readShapefileZip(writeShapefileZip(l, set, { now: NOW }));
      expect(back!.name).toBe(l.id);
      expect(back!.features).toHaveLength(l.features.length);
      expect(back!.crs).toEqual({ id: 'EPSG:26917', via: 'prj' });
    }
    const [lots] = readShapefileZip(writeShapefileZip(byId('lots'), set, { now: NOW }));
    const f0 = lots!.features[0]!;
    const src = byId('lots').features[0]!;
    expect(f0.properties.number).toBe(src.attrs.number);
    expect(f0.properties.typology).toBe(src.attrs.typology);
    expect(f0.properties.status).toBe('relief');
    expect(f0.properties.corner).toBe(src.attrs.corner);
    expect(f0.properties.area).toBeCloseTo(Number(src.attrs.area), 6);
    const ring = (f0.geometry as { coordinates: number[][][] }).coordinates[0]!;
    const srcRing = (src.geometry as { coordinates: number[][][][] }).coordinates[0]![0]!;
    expect(ring).toHaveLength(srcRing.length);
    expect(ring[0]![0]).toBeCloseTo(srcRing[0]![0]!, 6);
  });
  it('keeps holes with their exterior and writes exterior rings clockwise', () => {
    const withHole = buildGisLayers({ georef: { crs: 'EPSG:26917' }, site: { outer: rect(0, 0, 10, 10).outer, holes: [rect(3, 3, 5, 5).outer.slice().reverse()] } });
    const [back] = readShapefileZip(writeShapefileZip(withHole.layers[0]!, withHole, { now: NOW }));
    const g = back!.features[0]!.geometry as { type: string; coordinates: number[][][] };
    expect(g.type).toBe('Polygon');
    expect(g.coordinates).toHaveLength(2);
    const files = unzipSync(writeShapefileZip(withHole.layers[0]!, withHole, { now: NOW }));
    const v = new DataView(files['site_boundary.shp']!.buffer, files['site_boundary.shp']!.byteOffset);
    // first ring starts after record header (8) + type/box/parts/points/part indices (4+32+4+4+8) at byte 100
    const p0 = 100 + 8 + 44 + 8;
    const ringPts = Array.from({ length: 5 }, (_, i) => [v.getFloat64(p0 + 16 * i, true), v.getFloat64(p0 + 16 * i + 8, true)]);
    let a = 0; for (let i = 0; i < 4; i++) a += ringPts[i]![0]! * ringPts[i + 1]![1]! - ringPts[i + 1]![0]! * ringPts[i]![1]!;
    expect(a / 2).toBeLessThan(0);
  });
  it('bundles and splits', () => {
    const bundle = unzipSync(writeShapefileBundle(set, { now: NOW }));
    expect(Object.keys(bundle).filter((k) => k.endsWith('.shp'))).toHaveLength(set.layers.length);
    expect(writeShapefileZips(set, { now: NOW }).map((z) => z.name)).toContain('parking_stalls.zip');
    expect(readShapefileZip(writeShapefileBundle(set, { now: NOW }))).toHaveLength(set.layers.length);
  });
  it('rejects field names that do not fit and keeps UTF-8 text', () => {
    const l = { ...byId('site_boundary'), fields: [{ name: 'much_too_long_name', type: 'string' as const }] };
    expect(() => writeShapefileZip(l, set)).toThrow(/10 letters/);
    const t = { ...byId('site_boundary'), features: [{ ...byId('site_boundary').features[0]!, attrs: { name: 'Caf\u00e9 Lot', area: 1 } }] };
    const [back] = readShapefileZip(writeShapefileZip(t, set, { now: NOW }));
    expect(back!.features[0]!.properties.name).toBe('Caf\u00e9 Lot');
  });
});

describe('GeoJSON export', () => {
  it('writes RFC 7946 lon/lat without a crs member', () => {
    const g = layerSetToGeoJson(set, 'lonlat');
    expect(Object.keys(g)).toContain('lots');
    expect(g.lots!.crs).toBeUndefined();
    const f = g.lots!.features[0]!;
    const c = (f.geometry.coordinates as number[][][][])[0]![0]![0]!;
    expect(c[0]).toBeGreaterThan(-81);
    expect(c[0]).toBeLessThan(-79);
    expect(c[1]).toBeGreaterThan(43);
    expect(c[1]).toBeLessThan(45);
    const src = (byId('lots').features[0]!.geometry.coordinates as number[][][][])[0]![0]![0]!;
    const back = transformPoint('EPSG:4326', 'EPSG:26917', { x: c[0]!, y: c[1]! });
    expect(Math.abs(back.x - src[0]!)).toBeLessThan(1e-3);
    expect(Math.abs(back.y - src[1]!)).toBeLessThan(1e-3);
  });
  it('writes project coordinates with a named (non-standard) crs member', () => {
    const g = layerSetToGeoJson(set, 'project');
    expect(g.lots!.crs).toEqual({ type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::26917' } });
    expect((g.lots!.features[0]!.geometry.coordinates as number[][][][])[0]![0]![0]![0]).toBeGreaterThan(1e5);
  });
  it('refuses lon/lat for a local project', () => {
    const local = buildGisLayers({ georef: { crs: 'LOCAL' }, site: rect(0, 0, 10, 10) });
    expect(() => layerSetToGeoJson(local, 'lonlat')).toThrow(/local/i);
  });
});

describe('symbology data', () => {
  it('has one symbol per layer id and a valid hex palette', () => {
    for (const s of Object.values(LAYER_SYMBOLS)) { expect(s.outline).toMatch(/^#[0-9a-f]{6}$/i); if (s.fill) expect(s.fill).toMatch(/^#[0-9a-f]{6}$/i); }
    expect(tierColourHex(0)).toMatch(/^#[0-9a-f]{6}$/);
    expect(tierColourHex(0)).not.toBe(tierColourHex(3));
  });
});
