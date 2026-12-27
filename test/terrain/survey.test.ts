import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { terrainZ } from '../../scripts/synthetic-terrain.ts';
import {
  analyseDrainage, elevationAt, guessLayerRole, parseElevationText, readDxfSurvey, readGeoTiffDem, readPnezdCsv, surveyToTin, tinToGrid,
} from '../../src/terrain/index.ts';
import { root } from '../helpers.ts';

const file = (n: string) => readFileSync(root + 'fixtures/' + n, 'utf8');
const codes = (s: { warnings: { code: string }[] }) => s.warnings.map((w) => w.code);

/** A tiny DXF with chosen entities, to test one behaviour at a time. */
const dxf = (ents: string[], insunits = 6) => ['0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n' + insunits + '\n0\nENDSEC', '0\nSECTION\n2\nENTITIES', ...ents, '0\nENDSEC\n0\nEOF'].join('\n') + '\n';
const pt = (layer: string, x: number, y: number, z: number) => `0\nPOINT\n8\n${layer}\n10\n${x}\n20\n${y}\n30\n${z}`;
const txt = (layer: string, x: number, y: number, s: string) => `0\nTEXT\n8\n${layer}\n10\n${x}\n20\n${y}\n30\n0\n40\n0.5\n1\n${s}`;
const grid = (z: (x: number, y: number) => number, layer = 'SPOT') => {
  const out: string[] = [];
  for (let x = 0; x <= 40; x += 10) for (let y = 0; y <= 40; y += 10) out.push(pt(layer, 1000 + x, 2000 + y, z(x, y)));
  return out;
};

describe('DXF survey import (synthetic fixture)', () => {
  const s = readDxfSurvey(file('topo-synthetic.dxf'));

  it('reads spot heights from POINT z, labelled markers and block attributes', () => {
    expect(s.metadata.counts.points).toBe(455);
    expect(s.points.filter((p) => p.source === 'point').length).toBeGreaterThan(100);
    expect(s.points.filter((p) => p.source === 'label').length).toBeGreaterThan(100);
    expect(s.points.filter((p) => p.source === 'attribute').length).toBeGreaterThan(100);
    expect(s.points.find((p) => p.source === 'attribute')!.code).toBe('GR');
  });

  it('reads the 3D polyline as a swale breakline with per-vertex z', () => {
    expect(s.breaklines).toHaveLength(1);
    expect(s.breaklines[0]!.kind).toBe('swale');
    for (const v of s.breaklines[0]!.vertices) expect(v.z).toBeCloseTo(terrainZ(v.x, v.y), 2);
  });

  it('leaves out proposed layers, boundaries and notes, and records the datum from the drawing text', () => {
    expect(s.metadata.excludedLayers).toEqual(['PROP-GRADING']);
    expect(s.points.every((p) => p.z < 200)).toBe(true);
    expect(s.metadata.datum).toBe('CGVD28');
    expect(s.metadata.benchmarkText.length).toBeGreaterThan(0);
    expect(codes(s)).toContain('proposed-layers');
    expect(codes(s)).toContain('seal-unknown');
    expect(codes(s)).not.toContain('datum-assumed');
    expect(s.metadata.planningOnly).toBe(false);
    expect(s.metadata.horizontal.kind).toBe('projected');
  });

  it('builds a TIN whose spot heights come back exactly and whose surface follows the ground', () => {
    const { tin, usedContours } = surveyToTin(s);
    expect(usedContours).toBe(false);
    for (const p of s.points.slice(0, 80)) expect(elevationAt(tin, p.x, p.y)).toBeCloseTo(p.z, 6);
    for (const [x, y] of [[300850, 4834620], [301100, 4834720], [300950, 4834880]]) expect(Math.abs(elevationAt(tin, x!, y!) - terrainZ(x!, y!))).toBeLessThan(0.4);
  });

  it('finds the depression and the swale line in the surface', () => {
    const { tin } = surveyToTin(s);
    const g = tinToGrid(tin, 2);
    const d = analyseDrainage(g, { minDepressionDepth: 0.05 });
    expect(d.depressions.length).toBeGreaterThanOrEqual(1);
    expect(Math.hypot(d.depressions[0]!.centroid.x - 300910, d.depressions[0]!.centroid.y - 4834660)).toBeLessThan(15);
    expect(d.depressions[0]!.maxDepth).toBeGreaterThan(0.2);
  });
});

describe('DXF survey rules', () => {
  it('pairs a label with the nearest marker and reports unlinked labels and markers', () => {
    const ents = [
      pt('SPOT-PTS', 1000, 2000, 0), txt('SPOT-TEXT', 1000.5, 2000.5, '85.20'),
      pt('SPOT-PTS', 1010, 2000, 0), // no label near it
      txt('SPOT-TEXT', 1100, 2100, '86.10'), // no marker near it
      txt('SPOT-TEXT', 1020, 2020, '12'), // an integer is not an elevation
      ...grid(() => 85),
    ];
    const s = readDxfSurvey(dxf(ents));
    expect(s.points.find((p) => p.source === 'label')!.z).toBe(85.2);
    expect(codes(s)).toContain('unlinked-label');
    expect(codes(s)).toContain('point-without-z');
    expect(s.warnings.find((w) => w.code === 'unlinked-label')!.count).toBe(1);
  });

  it('reads MTEXT labels with formatting codes', () => {
    expect(parseElevationText('{\\fArial|b0;85.20}')).toEqual({ z: 85.2, code: undefined });
    expect(parseElevationText('TC 85.20')).toEqual({ z: 85.2, code: 'TC' });
    expect(parseElevationText('12')).toBeNull();
    expect(parseElevationText('LOT 14')).toBeNull();
  });

  it('flags an assumed 100.00 benchmark, mixed datums and an implausible median as blocking', () => {
    const assumed = readDxfSurvey(dxf([...grid((x) => 100 + x / 400), txt('NOTES', 0, 0, 'ASSUMED DATUM BM 100.00')]));
    expect(codes(assumed)).toEqual(expect.arrayContaining(['assumed-benchmark', 'datum-assumed']));
    expect(assumed.warnings.filter((w) => w.severity === 'blocking').length).toBeGreaterThanOrEqual(2);
    const mixed = readDxfSurvey(dxf([...grid(() => 150), txt('NOTES', 0, 0, 'ELEVATIONS CGVD28'), txt('NOTES', 0, 5, 'CGVD2013 LIDAR')]));
    expect(codes(mixed)).toContain('datum-mixed');
    const low = readDxfSurvey(dxf(grid(() => 5)));
    expect(codes(low)).toContain('implausible-elevation');
    expect(codes(low)).toContain('no-datum');
  });

  it('never converts a datum by itself, only by the offset it is given', () => {
    const base = readDxfSurvey(dxf([...grid(() => 150), txt('NOTES', 0, 0, 'CGVD28')]));
    const shifted = readDxfSurvey(dxf([...grid(() => 150), txt('NOTES', 0, 0, 'CGVD28')]), { verticalOffset: -0.4 });
    expect(base.points[0]!.z).toBe(150);
    expect(shifted.points[0]!.z).toBeCloseTo(149.6, 9);
    expect(shifted.metadata.verticalOffsetApplied).toBe(-0.4);
    const mismatch = readDxfSurvey(dxf([...grid(() => 150), txt('NOTES', 0, 0, 'CGVD28')]), { projectDatum: 'CGVD2013' });
    expect(mismatch.warnings.find((w) => w.code === 'datum-mismatch')!.severity).toBe('blocking');
  });

  it('records seal, surveyor and date as metadata only and flags a stale survey', () => {
    const s = readDxfSurvey(dxf([...grid(() => 150), txt('NOTES', 0, 0, 'CGVD28')]), { sealed: false, surveyor: 'Example surveyor', surveyDate: '2025-01-10', today: '2026-12-19' });
    expect(s.metadata.sealed).toBe(false);
    expect(s.metadata.surveyor).toBe('Example surveyor');
    expect(codes(s)).toEqual(expect.arrayContaining(['not-sealed', 'survey-stale']));
  });

  it('reads feet from the header and converts to metres', () => {
    const s = readDxfSurvey(dxf(grid(() => 500), 2));
    expect(s.points[0]!.z).toBeCloseTo(152.4, 6);
    expect(s.metadata.unitsFactor).toBeCloseTo(0.3048, 9);
  });

  it('drops sentinel elevations, and reports spikes and stray points', () => {
    const ents = [...grid((x, y) => 150 + 0.01 * x + 0.005 * y), pt('SPOT', 1015, 2015, 175), pt('SPOT', 1005, 2005, -9999), pt('SPOT', 9000, 9000, 150)];
    const many: string[] = [];
    for (let i = 0; i < 12; i++) many.push(pt('SPOT', 1000 + i * 3, 2000 + 41 + i, 150 + 0.01 * i));
    const s = readDxfSurvey(dxf([...ents, ...many]));
    expect(codes(s)).toEqual(expect.arrayContaining(['sentinel-elevations', 'spikes', 'stray-points']));
  });

  it('falls back to contours alone only when there are no spot heights, and labels the surface planning-only', () => {
    const contour = (z: number, y: number) => `0\nLWPOLYLINE\n8\nCONT-MINOR\n90\n3\n70\n0\n38\n${z}\n10\n1000\n20\n${y}\n10\n1020\n20\n${y + 1}\n10\n1040\n20\n${y}`;
    const s = readDxfSurvey(dxf([contour(150, 2000), contour(151, 2010), contour(152, 2020), txt('NOTES', 0, 0, 'CGVD28')]));
    expect(s.contours).toHaveLength(3);
    expect(s.metadata.provenance).toBe('contours-only');
    expect(s.metadata.planningOnly).toBe(true);
    expect(codes(s)).toContain('contours-only');
    const r = surveyToTin(s);
    expect(r.usedContours).toBe(true);
    expect(r.planningOnly).toBe(true);
    const withSpots = readDxfSurvey(dxf([contour(150, 2000), contour(151, 2010), ...grid(() => 150.5)]));
    expect(surveyToTin(withSpots).usedContours).toBe(false);
    expect(surveyToTin(withSpots, { useContours: 'always' }).usedContours).toBe(true);
  });

  it('classifies layers by keyword and lets the caller override', () => {
    expect(guessLayerRole('PROP-GRADING')).toBe('proposed');
    expect(guessLayerRole('PROP')).toBe('boundary');
    expect(guessLayerRole('C-TOPO-MAJR')).toBe('points');
    expect(guessLayerRole('CONTOUR-MINOR')).toBe('contour');
    expect(guessLayerRole('BRKLN-CURB')).toBe('breakline');
    const s = readDxfSurvey(dxf(grid(() => 150, 'MYLAYER')), { layerRoles: { MYLAYER: 'proposed' } });
    expect(s.points).toHaveLength(0);
  });

  it('rejects text that is not DXF', () => {
    expect(() => readDxfSurvey('not a dxf')).toThrow(/DXF/);
  });
});

describe('PNEZD CSV import', () => {
  it('reads the fixture with feature codes: a coded run becomes a breakline', () => {
    const s = readPnezdCsv(file('topo-synthetic.csv'), { unitsFactor: 1 });
    expect(s.points).toHaveLength(486);
    expect(s.breaklines).toHaveLength(1);
    expect(s.breaklines[0]!.kind).toBe('swale');
    expect(s.breaklines[0]!.vertices).toHaveLength(31);
  });

  it('keeps structures out of the terrain and joins Toronto-style numbered lines using a legend', () => {
    const csv = [
      'P,N,E,Z,D',
      '1,100,200,85.0,GR', '2,100,210,85.1,GR', '3,110,200,85.2,GR', '4,110,210,85.3,GR',
      '5,105,205,84.0,CB', '6,101,201,85.0,242.2.1', '7,109,201,85.1,242.2', '8,109,209,85.2,242.2',
    ].join('\n');
    const s = readPnezdCsv(csv, { unitsFactor: 1, legend: { '242': 'breakline' } });
    expect(s.structures).toHaveLength(1);
    expect(s.structures[0]!.rim).toBe(84);
    expect(s.points.some((p) => p.z === 84)).toBe(false);
    expect(s.breaklines).toHaveLength(1);
    expect(s.breaklines[0]!.vertices).toHaveLength(3);
  });

  it('supports other column orders and reports bad rows', () => {
    const s = readPnezdCsv('1,200,100,85.0\n2,210,100,85.1\nx,y,z,w\n3,200,110,85.2\n4,210,110,85.3', { columns: 'PENZD', unitsFactor: 1 });
    expect(s.points[0]).toMatchObject({ x: 200, y: 100, z: 85 });
    expect(codes(s)).toContain('bad-rows');
  });
});

describe('GeoTIFF DEM window', () => {
  const buf = () => { const b = readFileSync(root + 'fixtures/dem-synthetic.tif'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

  it('reads the whole raster, flags it planning-only and finds its coordinate system', async () => {
    const r = await readGeoTiffDem(buf());
    expect(r.grid.nx).toBe(40);
    expect(r.grid.ny).toBe(30);
    expect(r.epsg).toBe(2952);
    expect(r.planningOnly).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain('dem-planning-only');
    expect(r.grid.z[0]).toBeCloseTo(terrainZ(r.grid.x0, r.grid.y0), 3);
    const last = r.grid.nx * r.grid.ny - 1;
    expect(r.grid.z[last]).toBeCloseTo(terrainZ(r.grid.x0 + (r.grid.nx - 1) * r.grid.cell, r.grid.y0 + (r.grid.ny - 1) * r.grid.cell), 3);
  });

  it('reads a window and resamples to a coarser cell', async () => {
    const r = await readGeoTiffDem(buf(), { bounds: { minX: 300850, maxX: 300900, minY: 4834650, maxY: 4834700 }, cell: 10 });
    expect(r.grid.cell).toBe(10);
    expect(r.grid.nx).toBe(5);
    expect(r.grid.z.every((v) => !Number.isNaN(v))).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain('dem-resampled');
  });

  it('refuses a window that misses the raster', async () => {
    await expect(readGeoTiffDem(buf(), { bounds: { minX: 0, maxX: 10, minY: 0, maxY: 10 } })).rejects.toThrow(/overlap/);
  });
});

describe('the columns a point file names', () => {
  const at = (text: string) => { const p = readPnezdCsv(text).points[0]!; return [p.x, p.y, p.z, p.code]; };
  it('reads them in the order of the header', () => {
    expect(at('P,X,Y,Z\n1,10,20,3')).toEqual([10, 20, 3, undefined]);
    expect(at('Point,Easting (m),Northing (m),Elevation,Description\n1,10,20,3,EP one')).toEqual([10, 20, 3, 'EP one']);
    expect(at('Z,Y,X\n3,20,10')).toEqual([10, 20, 3, undefined]);
  });
  it('keeps northing before easting with no header, or one it cannot read', () => {
    expect(at('1,20,10,3')).toEqual([10, 20, 3, undefined]);
    expect(at('Survey of the site,,,\n1,20,10,3')).toEqual([10, 20, 3, undefined]);
    expect(readPnezdCsv('P,X,Y,Z\n1,20,10,3', { columns: 'PNEZD' }).points[0]).toMatchObject({ x: 10, y: 20 });
  });
});
