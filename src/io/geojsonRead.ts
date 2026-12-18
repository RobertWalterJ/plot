/**
 * GeoJSON reader that keeps coordinates as written and works out which
 * coordinate system they are in: a legacy `crs` member (pre-RFC 7946, still
 * written by GDAL and QGIS for projected data) if present, otherwise
 * longitude/latitude (RFC 7946) when the numbers fit that range.
 */
import { findCrs } from '../geo/crs.ts';
import type { RawLayer } from './rawLayers.ts';
import type { GeoGeometry, Position } from './wkb.ts';

type Raw = { type?: string; coordinates?: unknown; geometry?: unknown; features?: unknown[]; geometries?: unknown[]; properties?: Record<string, unknown> | null; crs?: { properties?: { name?: unknown } } };

/** "urn:ogc:def:crs:EPSG::26917", "EPSG:26917" or CRS84 to a registry id, or null. */
export function crsFromGeoJsonName(name: string): string | null {
  if (/CRS84/i.test(name)) return 'EPSG:4326';
  const m = /EPSG:{1,2}(?:\d+(?:\.\d+)*:)?(\d+)\s*$/i.exec(name) ?? /EPSG[:]+(\d+)/i.exec(name);
  if (!m) return null;
  return findCrs(`EPSG:${m[1]}`)?.id ?? null;
}

const GEOMS = new Set(['Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon']);

export function readGeoJsonLayers(text: string): { layers: RawLayer[]; warnings: string[] } {
  let data: Raw;
  try { data = JSON.parse(text) as Raw; } catch { throw new Error('This file is not valid JSON.'); }
  const warnings: string[] = [];
  const items: { g: GeoGeometry; props: Record<string, unknown> }[] = [];
  const walk = (n: unknown, props: Record<string, unknown>): void => {
    if (!n || typeof n !== 'object') return;
    const r = n as Raw;
    if (r.type && GEOMS.has(r.type)) items.push({ g: r as unknown as GeoGeometry, props });
    else if (r.type === 'Feature') walk(r.geometry, r.properties ?? {});
    else if (r.type === 'FeatureCollection') for (const f of r.features ?? []) walk(f, {});
    else if (r.type === 'GeometryCollection') for (const g of r.geometries ?? []) walk(g, props);
  };
  walk(data, {});
  if (!items.length) throw new Error('No geometry found in this GeoJSON.');

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const scan = (c: unknown): void => {
    if (typeof (c as number[])[0] === 'number') { const p = c as Position; minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    else for (const x of c as unknown[]) scan(x);
  };
  for (const it of items) scan(it.g.coordinates);

  let crs: RawLayer['crs'] = null;
  const named = data.crs?.properties?.name;
  if (typeof named === 'string') {
    const id = crsFromGeoJsonName(named);
    if (id) crs = { id, via: 'geojson-crs' };
    else warnings.push(`The file names a coordinate system this tool does not know (${named}). Choose one.`);
  } else if (minX >= -180 && maxX <= 180 && minY >= -90 && maxY <= 90) {
    crs = { id: 'EPSG:4326', via: 'geojson-lonlat' };
  }

  const byLayer = new Map<string, RawLayer>();
  for (const it of items) {
    const name = typeof it.props.layer === 'string' ? it.props.layer : 'GeoJSON';
    let l = byLayer.get(name);
    if (!l) { l = { name, features: [], crs }; byLayer.set(name, l); }
    l.features.push({ geometry: it.g, properties: it.props });
  }
  return { layers: [...byLayer.values()], warnings };
}
