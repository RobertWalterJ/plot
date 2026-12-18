/**
 * GeoJSON export of a GIS layer set, one FeatureCollection per layer.
 *
 *  - `lonlat`: RFC 7946. WGS 84 longitude, latitude; no `crs` member. This is
 *    what web maps, geojson.io and most tools expect.
 *  - `project`: coordinates in the project CRS (metres). RFC 7946 removed the
 *    `crs` member, so naming the system this way is NON-STANDARD; it is the
 *    convention GDAL and QGIS still read and write. Tools that follow the RFC
 *    to the letter will treat these numbers as degrees.
 *
 * Coordinates are written at full precision (RFC 7946 suggests, but does not
 * require, trimming).
 */
import { toWgs84 } from '../geo/crs.ts';
import { mapLayerSet, type GisLayer, type GisLayerSet } from './gisLayers.ts';
import type { Position } from './wkb.ts';

export interface GisFeatureCollection {
  type: 'FeatureCollection';
  name: string;
  crs?: { type: 'name'; properties: { name: string } };
  features: { type: 'Feature'; properties: Record<string, string | number | boolean | null>; geometry: { type: string; coordinates: unknown } }[];
}

export type GeoJsonMode = 'lonlat' | 'project';

const collection = (l: GisLayer, crsName?: string): GisFeatureCollection => ({
  type: 'FeatureCollection',
  name: l.id,
  ...(crsName ? { crs: { type: 'name' as const, properties: { name: crsName } } } : {}),
  features: l.features.map((f) => ({ type: 'Feature' as const, properties: f.attrs, geometry: f.geometry })),
});

/** layer id to FeatureCollection. */
export function layerSetToGeoJson(set: GisLayerSet, mode: GeoJsonMode): Record<string, GisFeatureCollection> {
  let s = set;
  let crsName: string | undefined;
  if (mode === 'lonlat') {
    if (set.crsDef.kind === 'local') throw new Error('A local (unreferenced) project has no longitude and latitude. Choose a coordinate system first.');
    if (set.crsDef.id !== 'EPSG:4326') s = mapLayerSet(set, (p): Position => { const q = toWgs84(set.crs, { x: p[0], y: p[1] }); return [q.x, q.y]; });
  } else if (set.crsDef.epsg) crsName = `urn:ogc:def:crs:EPSG::${set.crsDef.epsg}`;
  return Object.fromEntries(s.layers.filter((l) => l.features.length).map((l) => [l.id, collection(l, crsName)]));
}
