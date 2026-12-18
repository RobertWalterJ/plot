import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { polygonArea } from '../../src/geometry/index.ts';
import { importDxf } from '../../src/io/dxf.ts';
import { importGeoJson } from '../../src/io/geojson.ts';
import { root } from '../helpers.ts';

const fx = (name: string) => readFileSync(root + 'fixtures/' + name, 'utf8');

describe('importGeoJson', () => {
  it('projects lon/lat to local metres and warns', () => {
    const { polygons, warnings } = importGeoJson(fx('site-lonlat.geojson'));
    expect(polygons).toHaveLength(2);
    expect(warnings.join(' ')).toMatch(/longitude and latitude/);
    // Lot B is 0.0004 deg lon by 0.0003 deg lat at 50 N: about 28.6 m by 33.4 m.
    const b = polygonArea(polygons[1]!);
    expect(b).toBeGreaterThan(900);
    expect(b).toBeLessThan(1000);
    // Projected about the extent centre, so coordinates are small.
    for (const p of polygons[0]!.outer) expect(Math.abs(p.x)).toBeLessThan(500);
  });

  it('keeps metre coordinates and holes', () => {
    const { polygons, warnings } = importGeoJson(fx('site-metres.geojson'));
    expect(polygons).toHaveLength(1);
    expect(polygons[0]!.holes).toHaveLength(1);
    expect(polygonArea(polygons[0]!)).toBeCloseTo(8000 - 400, 6);
    expect(warnings.join(' ')).toMatch(/metres/);
  });

  it('accepts MultiPolygon, Feature and bare Polygon', () => {
    const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    const mp = { type: 'MultiPolygon', coordinates: [[sq], [sq]] };
    expect(importGeoJson(JSON.stringify(mp)).polygons).toHaveLength(2);
    expect(importGeoJson(JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [sq] } })).polygons).toHaveLength(1);
  });

  it('drops the closing vertex and rejects bad input', () => {
    const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    expect(importGeoJson(JSON.stringify({ type: 'Polygon', coordinates: [sq] })).polygons[0]!.outer).toHaveLength(4);
    expect(() => importGeoJson('not json')).toThrow();
    expect(() => importGeoJson('{"type":"Point","coordinates":[1,2]}')).toThrow(/No polygons/);
  });
});

describe('importDxf', () => {
  it('reads closed polylines and ignores open ones', () => {
    const r = importDxf(fx('site.dxf'));
    expect(r.polygons).toHaveLength(2);
    expect(r.layers).toEqual(['SITE', 'BUILDING']);
    expect(polygonArea(r.polygons[1]!)).toBeCloseTo(400, 6);
    expect(polygonArea(r.polygons[0]!)).toBeGreaterThan(5000);
  });

  it('filters by layer', () => {
    const r = importDxf(fx('site.dxf'), ['BUILDING']);
    expect(r.polygons).toHaveLength(1);
    expect(r.polygonLayers).toEqual(['BUILDING']);
  });

  it('reports nothing found', () => {
    const r = importDxf('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n');
    expect(r.polygons).toHaveLength(0);
    expect(r.warnings.join(' ')).toMatch(/No closed/);
  });
});
