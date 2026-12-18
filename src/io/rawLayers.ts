import type { GeoGeometry } from './wkb.ts';

/** A layer as read from a file, before any reprojection. Coordinates are in the file's own system. */
export interface RawLayer {
  name: string;
  features: { geometry: GeoGeometry; properties: Record<string, unknown>; /** DXF only: the polyline was marked closed or repeats its first point. */ closed?: boolean }[];
  /** CRS found in the file, or null if the file does not say. */
  crs: { id: string; via: 'prj' | 'gpkg' | 'geojson-crs' | 'geojson-lonlat' } | null;
}
