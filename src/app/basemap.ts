/**
 * The basemap under the drawing: which tiles are visible, where each one goes
 * on the canvas, and a small image cache. Nothing is requested unless the
 * basemap is on, the project is placed on the earth and a tile is in view.
 * Never prefetches: OpenStreetMap's tile policy forbids it.
 */
import { BASEMAPS, getBasemap, validTemplate, type Basemap } from '../geo/basemaps.ts';
import { isGeoreferenced, type ProjectGeoref } from '../geo/crs.ts';
import { basemapTileUrl, tileAffine, tilesForView, zoomForView, type TileId } from '../geo/tiles.ts';
import type { Pt } from '../geometry/index.ts';
import type { BasemapSettings } from './uiStore.ts';

export interface BasemapChoice { def: Basemap; template?: string }

/** The chosen provider, or a plain reason it cannot be used yet. */
export function chooseBasemap(s: BasemapSettings): { choice: BasemapChoice | null; problem: string | null } {
  if (s.provider === 'custom') {
    const def = getBasemap('custom') ?? BASEMAPS.find((b) => b.userTemplate)!;
    const problem = validTemplate(s.customUrl);
    return problem ? { choice: null, problem } : { choice: { def, template: s.customUrl.trim() }, problem: null };
  }
  const def = getBasemap('osm')!;
  return { choice: { def }, problem: null };
}

/** The attribution to show whenever the basemap is on. */
export function attributionFor(s: BasemapSettings): string {
  if (s.provider === 'custom') return s.customAttribution.trim() || 'Custom tiles: add the provider\u2019s attribution';
  return getBasemap('osm')!.attribution;
}

export interface PlacedTile { id: TileId; url: string; /** Tile pixels (256 square, y down) to local metres. */ affine: [number, number, number, number, number, number] }

/**
 * Tiles covering the view. `view` is the canvas transform (screen = origin + scale * local, y up in local).
 * Drops to a lower zoom if the view would need more than `maxTiles`.
 */
export function visibleTiles(georef: ProjectGeoref, view: { ox: number; oy: number; scale: number }, w: number, h: number, choice: BasemapChoice, maxTiles = 36): PlacedTile[] {
  if (!isGeoreferenced(georef) || w <= 0 || h <= 0) return [];
  const toLocal = (sx: number, sy: number): Pt => ({ x: (sx - view.ox) / view.scale, y: (view.oy - sy) / view.scale });
  const corners = [toLocal(0, 0), toLocal(w, 0), toLocal(w, h), toLocal(0, h)];
  const centre = toLocal(w / 2, h / 2);
  let z = zoomForView(georef, 1 / view.scale, centre, { minZoom: choice.def.minZoom, maxZoom: choice.def.maxZoom });
  for (let tries = 0; tries < 6; tries++) {
    const r = tilesForView(georef, corners, z, maxTiles);
    if (!r.tooMany) return r.tiles.map((id) => ({ id, url: basemapTileUrl(choice.def, id, choice.template), affine: tileAffine(georef, id) }));
    if (--z < choice.def.minZoom) break;
  }
  return [];
}

/** Canvas transform that draws a 256 px tile image into the view: [m11, m12, m21, m22, dx, dy]. */
export function tileMatrix(affine: PlacedTile['affine'], view: { ox: number; oy: number; scale: number }): [number, number, number, number, number, number] {
  const [a, b, c, d, e, f] = affine;
  return [view.scale * a, -view.scale * b, view.scale * c, -view.scale * d, view.ox + view.scale * e, view.oy - view.scale * f];
}

// ---- image cache ----------------------------------------------------------------------------------

type Entry = { img: HTMLImageElement; state: 'loading' | 'ready' | 'failed' };
const cache = new Map<string, Entry>();
const MAX_CACHED = 400;
let listener: (() => void) | null = null;
/** Number of tile requests made (for tests and the status line). */
export let tileRequests = 0;

/** Call `cb` whenever a tile finishes loading, so the canvas can redraw. */
export const onTileLoaded = (cb: (() => void) | null) => { listener = cb; };

function entryFor(url: string): Entry {
  const hit = cache.get(url);
  if (hit) return hit;
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value as string);
  const img = new Image();
  const e: Entry = { img, state: 'loading' };
  img.referrerPolicy = 'strict-origin-when-cross-origin';
  img.onload = () => { e.state = 'ready'; listener?.(); };
  img.onerror = () => { e.state = 'failed'; };
  tileRequests++;
  img.src = url;
  cache.set(url, e);
  return e;
}

/** Draw the tiles that are ready, and start loading the rest. */
export function drawBasemap(g: CanvasRenderingContext2D, tiles: readonly PlacedTile[], view: { ox: number; oy: number; scale: number }, opacity: number): void {
  g.save();
  g.globalAlpha = opacity;
  g.imageSmoothingEnabled = true;
  for (const t of tiles) {
    const e = entryFor(t.url);
    if (e.state !== 'ready') continue;
    const m = tileMatrix(t.affine, view);
    // On top of the canvas's own scale, which is over 1 on a high-resolution screen.
    g.save();
    g.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    g.drawImage(e.img, 0, 0);
    g.restore();
  }
  g.restore();
}
