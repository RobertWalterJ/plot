/**
 * Regenerates the synthetic topographic fixtures in /fixtures:
 *   topo-synthetic.dxf   a 12 ha site: spot heights encoded four ways (POINT z,
 *                        POINT plus TEXT label, INSERT with ATTRIB, 3D POLYLINE
 *                        breakline), a swale, a depression, a proposed-layer decoy
 *   topo-synthetic.csv   the same ground as PNEZD points with feature codes
 *   dem-synthetic.tif    a small Float32 GeoTIFF DEM window of the same ground
 * All values come from scripts/synthetic-terrain.ts. Nothing is real.
 * Run with: npx tsx scripts/make-topo-fixtures.ts
 */
import { writeFileSync } from 'node:fs';
import { writeArrayBuffer } from 'geotiff';
import { PIT, SITE, swaleX, terrainZ } from './synthetic-terrain.ts';

const here = new URL('../fixtures/', import.meta.url);
const out = (name: string) => new URL(name, here);
const f2 = (v: number) => v.toFixed(2);

const g = (code: number, value: string | number) => `${code}\n${value}`;
const sections: string[] = [];
const ents: string[] = [];
const point = (layer: string, x: number, y: number, z: number) => ents.push(['0\nPOINT', g(8, layer), g(10, x), g(20, y), g(30, z)].join('\n'));
const text = (layer: string, x: number, y: number, s: string) => ents.push(['0\nTEXT', g(8, layer), g(10, x), g(20, y), g(30, 0), g(40, 0.5), g(1, s)].join('\n'));
const insert = (layer: string, x: number, y: number, elev: number, desc: string) => ents.push([
  '0\nINSERT', g(8, layer), g(2, 'SPOT'), g(10, x), g(20, y), g(30, 0), g(66, 1),
  '0\nATTRIB', g(8, layer), g(10, x), g(20, y), g(30, 0), g(40, 0.5), g(1, f2(elev)), g(2, 'ELEV'), g(70, 0),
  '0\nATTRIB', g(8, layer), g(10, x), g(20, y), g(30, 0), g(40, 0.5), g(1, desc), g(2, 'DESC'), g(70, 0),
  '0\nSEQEND', g(8, layer),
].join('\n'));
const polyline3d = (layer: string, pts: [number, number, number][]) => ents.push([
  '0\nPOLYLINE', g(8, layer), g(66, 1), g(70, 8),
  ...pts.map(([x, y, z]) => ['0\nVERTEX', g(8, layer), g(10, x), g(20, y), g(30, z), g(70, 32)].join('\n')),
  '0\nSEQEND', g(8, layer),
].join('\n'));
const lwpoly = (layer: string, pts: [number, number][], closed: boolean) => ents.push(['0\nLWPOLYLINE', g(8, layer), g(90, pts.length), g(70, closed ? 1 : 0), ...pts.map(([x, y]) => `${g(10, x)}\n${g(20, y)}`)].join('\n'));

const csv: string[] = [];
let no = 1000;
const rows = (x: number, y: number, code: string) => csv.push(`${no++},${y},${x},${f2(terrainZ(x, y))},${code}`);

// Spot heights on a 20 m grid, encoded in rotation, plus denser points around the depression.
const spots: [number, number][] = [];
for (let y = SITE.y0; y <= SITE.y0 + SITE.height; y += 20) for (let x = SITE.x0; x <= SITE.x0 + SITE.width; x += 20) spots.push([x, y]);
for (let dy = -30; dy <= 30; dy += 6) for (let dx = -30; dx <= 30; dx += 6) {
  const x = PIT.x + dx, y = PIT.y + dy;
  if (!spots.some(([sx, sy]) => sx === x && sy === y)) spots.push([x, y]);
}
spots.forEach(([x, y], i) => {
  const z = terrainZ(x, y);
  const mode = i % 3;
  if (mode === 0) point('SPOT-ELEV', x, y, Number(f2(z)));
  else if (mode === 1) { point('SPOT-PTS', x, y, 0); text('SPOT-TEXT', x + 0.8, y + 0.8, f2(z)); }
  else insert('SPOT-BLK', x, y, z, 'GR');
  rows(x, y, 'GR');
});
// Swale breakline: a 3D polyline down the axis, every 10 m, and its points in the CSV with a coded run.
const swale: [number, number, number][] = [];
for (let y = SITE.y0; y <= SITE.y0 + SITE.height; y += 10) { const x = swaleX(y); swale.push([x, y, Number(f2(terrainZ(x, y)))]); }
polyline3d('BRKLN-SWALE', swale);
swale.forEach(([x, y]) => rows(x, y, 'SWALE'));
// Site notes and boundary.
text('NOTES', SITE.x0 + 5, SITE.y0 - 8, 'ALL ELEVATIONS ARE GEODETIC, CGVD28');
text('NOTES', SITE.x0 + 5, SITE.y0 - 14, 'BENCH MARK: SYNTHETIC TEST VALUE');
lwpoly('BOUNDARY', [[SITE.x0, SITE.y0], [SITE.x0 + SITE.width, SITE.y0], [SITE.x0 + SITE.width, SITE.y0 + SITE.height], [SITE.x0, SITE.y0 + SITE.height]], true);
// A decoy on a proposed layer, to test that design layers are left out.
point('PROP-GRADING', SITE.x0 + 50, SITE.y0 + 50, 999.5);

sections.push(['0\nSECTION\n2\nHEADER', '9\n$ACADVER\n1\nAC1015', '9\n$INSUNITS\n70\n6', '0\nENDSEC'].join('\n'));
sections.push(['0\nSECTION\n2\nENTITIES', ...ents, '0\nENDSEC'].join('\n'));
writeFileSync(out('topo-synthetic.dxf'), sections.join('\n') + '\n0\nEOF\n');
writeFileSync(out('topo-synthetic.csv'), csv.join('\n') + '\n');

// DEM: 5 m cells over the south-west quarter, Float32, NAD83(CSRS) / MTM zone 10 (EPSG:2952).
const cell = 5, w = 40, h = 30;
const demTop = SITE.y0 + h * cell;
const values = new Float32Array(w * h);
for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) values[r * w + c] = terrainZ(SITE.x0 + (c + 0.5) * cell, demTop - (r + 0.5) * cell);
const tif = await writeArrayBuffer(values, {
  width: w, height: h, BitsPerSample: [32], SampleFormat: [3], SamplesPerPixel: 1, PhotometricInterpretation: 1,
  ModelPixelScale: [cell, cell, 0], ModelTiepoint: [0, 0, 0, SITE.x0, demTop, 0],
  GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1, ProjectedCSTypeGeoKey: 2952,
});
writeFileSync(out('dem-synthetic.tif'), new Uint8Array(tif as ArrayBuffer));
console.log(`topo-synthetic.dxf: ${spots.length} spot heights, ${swale.length} swale vertices`);
