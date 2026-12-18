import type { Drawing, Entity } from '../drafting/drawing.ts';

/**
 * Every entity of a drawing as a GeoJSON feature with a `layer` property.
 * Closed polylines become Polygons (one feature each, so a hole is its own
 * feature), open polylines and lines become LineStrings, text becomes a
 * Point carrying the label, circles a Point carrying the radius.
 * Coordinates stay in the drawing's projected metres; the CRS is named in
 * the collection's `crs` member when `crsName` is given.
 */

export interface GeoFeature {
  type: 'Feature';
  properties: Record<string, string | number>;
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'LineString'; coordinates: number[][] }
    | { type: 'Point'; coordinates: number[] };
}

export interface GeoCollection {
  type: 'FeatureCollection';
  crs?: { type: 'name'; properties: { name: string } };
  features: GeoFeature[];
}

const xy = (p: { x: number; y: number }) => [p.x, p.y];

function feature(e: Entity): GeoFeature | null {
  switch (e.kind) {
    case 'polyline': {
      const coords = e.points.map(xy);
      if (e.closed && coords.length >= 3) return { type: 'Feature', properties: { layer: e.layer }, geometry: { type: 'Polygon', coordinates: [[...coords, coords[0]!]] } };
      return coords.length >= 2 ? { type: 'Feature', properties: { layer: e.layer }, geometry: { type: 'LineString', coordinates: coords } } : null;
    }
    case 'line':
      return { type: 'Feature', properties: { layer: e.layer }, geometry: { type: 'LineString', coordinates: [xy(e.a), xy(e.b)] } };
    case 'text':
      return { type: 'Feature', properties: { layer: e.layer, label: e.text, height: e.height, rotation: e.rotation }, geometry: { type: 'Point', coordinates: xy(e.at) } };
    case 'circle':
      return { type: 'Feature', properties: { layer: e.layer, radius: e.radius }, geometry: { type: 'Point', coordinates: xy(e.centre) } };
  }
}

export function drawingToGeoJson(drawing: Drawing, opts: { crsName?: string } = {}): GeoCollection {
  const features: GeoFeature[] = [];
  for (const e of drawing.entities) {
    const f = feature(e);
    if (f) features.push(f);
  }
  const out: GeoCollection = { type: 'FeatureCollection', features };
  if (opts.crsName) out.crs = { type: 'name', properties: { name: opts.crsName } };
  return out;
}
