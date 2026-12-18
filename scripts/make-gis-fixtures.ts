/**
 * Regenerates the synthetic georeferenced fixtures in /fixtures:
 *   survey-utm17.dxf, survey-lonlat.geojson, survey-utm17-shp.zip, survey-utm17.gpkg
 * All geometry is invented: an irregular five-sided lot, a small building and
 * a street line at a made-up position in NAD83 / UTM zone 17N.
 * Run with: npx tsx scripts/make-gis-fixtures.ts
 */
import { writeFileSync } from 'node:fs';
import { polygon, pt } from '../src/geometry/index.ts';
import { transformPoint } from '../src/geo/crs.ts';
import { buildGisLayers } from '../src/io/gisLayers.ts';
import { writeGeoPackage } from '../src/io/gpkgWrite.ts';
import { loadSql } from '../src/io/sqlite.ts';
import { writeShapefileBundle } from '../src/io/shpWrite.ts';

const PROP: [number, number][] = [[620000, 4840000], [620060, 4840005], [620065, 4840045], [620030, 4840055], [619998, 4840040]];
const BLDG: [number, number][] = [[620015, 4840015], [620040, 4840015], [620040, 4840030], [620015, 4840030]];
const STREET: [number, number][] = [[619950, 4839990], [620100, 4839992]];
const FRAME: [number, number][] = [[619900, 4839900], [620200, 4839900], [620200, 4840200], [619900, 4840200]];
const here = new URL('../fixtures/', import.meta.url);
const out = (name: string) => new URL(name, here);

function lwpoly(layer: string, pts: [number, number][], closed: boolean): string {
  const rows = pts.map(([x, y]) => `10\n${x}\n20\n${y}`).join('\n');
  return `0\nLWPOLYLINE\n8\n${layer}\n90\n${pts.length}\n70\n${closed ? 1 : 0}\n${rows}`;
}
const dxf = ['0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$INSUNITS\n70\n6\n0\nENDSEC', '0\nSECTION\n2\nENTITIES',
  lwpoly('0', FRAME, true), lwpoly('BLDG', BLDG, true), lwpoly('PROP', PROP, true), lwpoly('ROAD-CL', STREET, false), '0\nENDSEC\n0\nEOF'].join('\n') + '\n';
writeFileSync(out('survey-utm17.dxf'), dxf);

const ll = (p: [number, number]) => { const q = transformPoint('EPSG:26917', 'EPSG:4326', pt(p[0], p[1])); return [q.x, q.y]; };
const ring = (p: [number, number][]) => [...p, p[0]!].map(ll);
writeFileSync(out('survey-lonlat.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { layer: 'PROP', name: 'Synthetic lot' }, geometry: { type: 'Polygon', coordinates: [ring(PROP)] } },
    { type: 'Feature', properties: { layer: 'BLDG', name: 'Synthetic building' }, geometry: { type: 'Polygon', coordinates: [ring(BLDG)] } },
  ],
}, null, 1) + '\n');

const set = buildGisLayers({
  georef: { crs: 'EPSG:26917' },
  site: polygon(PROP.map(([x, y]) => pt(x, y))),
  lots: {
    lots: [], remnants: [],
  },
});
// Add the building as a second layer, in the same system, for the shapefile and GeoPackage fixtures.
const bldg = buildGisLayers({ georef: { crs: 'EPSG:26917' }, site: polygon(BLDG.map(([x, y]) => pt(x, y))) }).layers[0]!;
set.layers.push({ ...bldg, id: 'lot_envelopes', title: 'Building footprint', features: bldg.features.map((f) => ({ ...f, attrs: { lot: 1, area: f.attrs.area ?? 0 } })), fields: [{ name: 'lot', type: 'integer' }, { name: 'area', type: 'real' }] });
const now = new Date('2027-01-01T00:00:00Z');
writeFileSync(out('survey-utm17-shp.zip'), writeShapefileBundle(set, { now }));
writeFileSync(out('survey-utm17.gpkg'), writeGeoPackage(await loadSql(), set, { now }));
console.log('fixtures written');
