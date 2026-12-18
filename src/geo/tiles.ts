/**
 * Web map tile maths (XYZ, Web Mercator, EPSG:3857). Pure functions: no
 * network, no drawing. The UI asks which tiles cover the view, fetches them,
 * and draws each as an image through the affine (or four-corner warp) that
 * `tileCorners` and `tileAffine` describe in project coordinates.
 *
 * A project is placed on the earth by a ProjectGeoref (see crs.ts), so every
 * function here takes one and works in the project's own metres.
 */
import { crsToLocal, fromWgs84, localToCrs, toWgs84, transformPoint, type ProjectGeoref } from './crs.ts';
import type { Pt } from '../geometry/index.ts';
import type { Basemap } from './basemaps.ts';

export const TILE_SIZE = 256;
/** Half the Web Mercator world width, metres. */
export const MERCATOR_HALF = 20037508.342789244;
/** Web Mercator is undefined beyond this latitude. */
export const MAX_MERCATOR_LAT = 85.0511287798066;
const EQUATOR_MPP_Z0 = (2 * MERCATOR_HALF) / TILE_SIZE;

export interface TileId { z: number; x: number; y: number }
export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

export const tileKey = (t: TileId) => `${t.z}/${t.x}/${t.y}`;

/** Ground metres per pixel of a 256 px tile at a zoom and latitude. */
export const metresPerPixel = (z: number, latDeg = 0) => (EQUATOR_MPP_Z0 * Math.cos((latDeg * Math.PI) / 180)) / 2 ** z;

/**
 * Smallest zoom whose tiles are at least as sharp as the screen: ground metres
 * per tile pixel no larger than the screen's. `bias` adds levels (1 gives
 * crisper tiles on high-density screens at four times the downloads).
 */
export function zoomForResolution(groundMetresPerPixel: number, latDeg: number, opts: { minZoom?: number; maxZoom?: number; bias?: number } = {}): number {
  const { minZoom = 0, maxZoom = 19, bias = 0 } = opts;
  if (!(groundMetresPerPixel > 0)) return maxZoom;
  const z0 = Math.ceil(Math.log2((EQUATOR_MPP_Z0 * Math.cos((latDeg * Math.PI) / 180)) / groundMetresPerPixel) - 1e-9);
  return Math.max(minZoom, Math.min(maxZoom, z0 + bias));
}

/**
 * Zoom for a project view. `localMetresPerPixel` is the screen scale in
 * project metres; the georef scale turns it into ground metres.
 */
export function zoomForView(georef: ProjectGeoref, localMetresPerPixel: number, at: Pt, opts: { minZoom?: number; maxZoom?: number; bias?: number } = {}): number {
  const ll = toWgs84(georef.crs, localToCrs(georef, at));
  return zoomForResolution(localMetresPerPixel * (georef.transform?.scale ?? 1), ll.y, opts);
}

export function lonLatToMercator(lon: number, lat: number): Pt {
  const la = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  return { x: (lon * MERCATOR_HALF) / 180, y: (Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360)) * MERCATOR_HALF) / Math.PI };
}

/** Tile containing a Web Mercator point (clamped to the world). */
export function mercatorToTile(p: Pt, z: number): TileId {
  const n = 2 ** z;
  const x = Math.floor(((p.x + MERCATOR_HALF) / (2 * MERCATOR_HALF)) * n);
  const y = Math.floor(((MERCATOR_HALF - p.y) / (2 * MERCATOR_HALF)) * n);
  return { z, x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) };
}

export const lonLatToTile = (lon: number, lat: number, z: number) => mercatorToTile(lonLatToMercator(lon, lat), z);

/** Web Mercator bounds of a tile. */
export function tileBoundsMercator(t: TileId): Bounds {
  const size = (2 * MERCATOR_HALF) / 2 ** t.z;
  return {
    minX: -MERCATOR_HALF + t.x * size, maxX: -MERCATOR_HALF + (t.x + 1) * size,
    maxY: MERCATOR_HALF - t.y * size, minY: MERCATOR_HALF - (t.y + 1) * size,
  };
}

const mercToProject = (g: ProjectGeoref, p: Pt): Pt => crsToLocal(g, transformPoint('EPSG:3857', g.crs, p));
const projectToMerc = (g: ProjectGeoref, p: Pt): Pt => transformPoint(g.crs, 'EPSG:3857', localToCrs(g, p));

/** Web Mercator bounds of a set of project points (view corners, or a polygon's points). */
export function viewMercatorBounds(georef: ProjectGeoref, points: readonly Pt[]): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    const m = projectToMerc(georef, p);
    minX = Math.min(minX, m.x); maxX = Math.max(maxX, m.x);
    minY = Math.min(minY, m.y); maxY = Math.max(maxY, m.y);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Tiles that cover a view given as project points (the four corners of the
 * visible rectangle, rotated or not). Returns an empty list and `tooMany`
 * when the count would pass `maxTiles`; lower the zoom and ask again.
 */
export function tilesForView(georef: ProjectGeoref, corners: readonly Pt[], z: number, maxTiles = 200): { tiles: TileId[]; tooMany: boolean } {
  const b = viewMercatorBounds(georef, corners);
  const a = mercatorToTile({ x: b.minX, y: b.maxY }, z);
  const c = mercatorToTile({ x: b.maxX, y: b.minY }, z);
  const count = (c.x - a.x + 1) * (c.y - a.y + 1);
  if (count > maxTiles) return { tiles: [], tooMany: true };
  const tiles: TileId[] = [];
  for (let y = a.y; y <= c.y; y++) for (let x = a.x; x <= c.x; x++) tiles.push({ z, x, y });
  return { tiles, tooMany: false };
}

export interface TileCorners { nw: Pt; ne: Pt; se: Pt; sw: Pt }

/** The four corners of a tile in project coordinates, for an image warp. */
export function tileCorners(georef: ProjectGeoref, t: TileId): TileCorners {
  const b = tileBoundsMercator(t);
  return {
    nw: mercToProject(georef, { x: b.minX, y: b.maxY }), ne: mercToProject(georef, { x: b.maxX, y: b.maxY }),
    se: mercToProject(georef, { x: b.maxX, y: b.minY }), sw: mercToProject(georef, { x: b.minX, y: b.minY }),
  };
}

/** [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f, as in a canvas transform. */
export type Affine = [number, number, number, number, number, number];

/**
 * Affine taking tile pixels (0..256, y down) to project coordinates, fitted to
 * the north-west, north-east and south-west corners. Exact when the project
 * grid is a similarity of Web Mercator, as it is for a placed sketch; for a
 * large UTM or MTM view `affineErrorMetres` says how far the south-east corner
 * lands from where it should, so the UI can warp by corners instead.
 */
export function tileAffine(georef: ProjectGeoref, t: TileId): Affine {
  const c = tileCorners(georef, t);
  const a = (c.ne.x - c.nw.x) / TILE_SIZE, b = (c.ne.y - c.nw.y) / TILE_SIZE;
  const cc = (c.sw.x - c.nw.x) / TILE_SIZE, d = (c.sw.y - c.nw.y) / TILE_SIZE;
  return [a, b, cc, d, c.nw.x, c.nw.y];
}

export function affineErrorMetres(georef: ProjectGeoref, t: TileId): number {
  const [a, b, c, d, e, f] = tileAffine(georef, t);
  const se = tileCorners(georef, t).se;
  return Math.hypot(a * TILE_SIZE + c * TILE_SIZE + e - se.x, b * TILE_SIZE + d * TILE_SIZE + f - se.y);
}

/** Replace {z} {x} {y} {s} in an XYZ URL template. {-y} gives TMS rows. */
export function tileUrl(template: string, t: TileId, subdomains: readonly string[] = []): string {
  const n = 2 ** t.z;
  const x = ((t.x % n) + n) % n;
  const s = subdomains.length ? subdomains[(x + t.y) % subdomains.length]! : '';
  return template
    .replaceAll('{z}', String(t.z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(t.y))
    .replaceAll('{-y}', String(n - 1 - t.y)).replaceAll('{s}', s);
}

/** WMS 1.3.0 GetMap URL for a tile in EPSG:3857 (square pixels, bbox in x,y order for 3857). */
export function wmsTileUrl(b: Pick<Basemap, 'url' | 'wms'>, t: TileId): string {
  if (!b.wms) throw new Error('Not a WMS basemap.');
  const bb = tileBoundsMercator(t);
  const q = new URLSearchParams({
    SERVICE: 'WMS', VERSION: b.wms.version, REQUEST: 'GetMap', LAYERS: b.wms.layers, STYLES: '', FORMAT: b.wms.format,
    TRANSPARENT: 'FALSE', WIDTH: String(TILE_SIZE), HEIGHT: String(TILE_SIZE),
    [b.wms.version === '1.1.1' ? 'SRS' : 'CRS']: 'EPSG:3857', BBOX: [bb.minX, bb.minY, bb.maxX, bb.maxY].join(','),
  });
  return `${b.url}${b.url.includes('?') ? '&' : '?'}${q.toString()}`;
}

/** URL for a tile of a basemap, XYZ or WMS. */
export function basemapTileUrl(b: Basemap, t: TileId, customTemplate?: string): string {
  if (b.wms) return wmsTileUrl(b, t);
  const tpl = b.userTemplate ? customTemplate : b.url;
  if (!tpl) throw new Error('Paste a tile URL template first.');
  return tileUrl(tpl, t, b.subdomains);
}

/** Longitude and latitude of a project point, for scale bars and attribution position. */
export const projectToLonLat = (g: ProjectGeoref, p: Pt): Pt => toWgs84(g.crs, localToCrs(g, p));
export const lonLatToProject = (g: ProjectGeoref, ll: Pt): Pt => crsToLocal(g, fromWgs84(g.crs, ll));
