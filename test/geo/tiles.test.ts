import { describe, expect, it } from 'vitest';
import { BASEMAPS, enabledBasemaps, getBasemap, validTemplate } from '../../src/geo/basemaps.ts';
import { fromWgs84, type ProjectGeoref } from '../../src/geo/crs.ts';
import {
  affineErrorMetres, basemapTileUrl, lonLatToMercator, lonLatToTile, metresPerPixel, tileAffine, tileBoundsMercator, tileCorners, tilesForView,
  tileUrl, wmsTileUrl, zoomForResolution, zoomForView,
} from '../../src/geo/tiles.ts';

const utm: ProjectGeoref = { crs: 'EPSG:26917' };

describe('tile maths', () => {
  it('matches the well-known tile for Toronto at z10', () => {
    // OSM slippy map convention: lon -79.3841, lat 43.6534.
    expect(lonLatToTile(-79.3841, 43.6534, 10)).toEqual({ z: 10, x: 286, y: 373 });
    expect(lonLatToTile(0, 0, 1)).toEqual({ z: 1, x: 1, y: 1 });
  });

  it('has world bounds at zoom 0 and nested bounds below', () => {
    const w = tileBoundsMercator({ z: 0, x: 0, y: 0 });
    expect(w.minX).toBeCloseTo(-20037508.342789244, 6);
    expect(w.maxY).toBeCloseTo(20037508.342789244, 6);
    const c = tileBoundsMercator({ z: 3, x: 2, y: 5 });
    const m = lonLatToMercator(-79.3841, 43.6534);
    const t = lonLatToTile(-79.3841, 43.6534, 3);
    const b = tileBoundsMercator(t);
    expect(m.x).toBeGreaterThanOrEqual(b.minX);
    expect(m.x).toBeLessThan(b.maxX);
    expect(m.y).toBeGreaterThanOrEqual(b.minY);
    expect(m.y).toBeLessThanOrEqual(b.maxY);
    expect(c.maxX - c.minX).toBeCloseTo(40075016.685578488 / 8, 4);
  });

  it('has the standard resolution table', () => {
    expect(metresPerPixel(0)).toBeCloseTo(156543.03392804097, 6);
    expect(metresPerPixel(16)).toBeCloseTo(2.388657133911758, 9);
    expect(metresPerPixel(16, 43.65)).toBeCloseTo(2.388657133911758 * Math.cos((43.65 * Math.PI) / 180), 9);
  });

  it('chooses a zoom at least as sharp as the screen, within limits', () => {
    const z = zoomForResolution(0.5, 43.65);
    expect(metresPerPixel(z, 43.65)).toBeLessThanOrEqual(0.5);
    expect(metresPerPixel(z - 1, 43.65)).toBeGreaterThan(0.5);
    expect(zoomForResolution(0.001, 43, { maxZoom: 19 })).toBe(19);
    expect(zoomForResolution(1e6, 43, { minZoom: 2 })).toBe(2);
    expect(zoomForResolution(0.5, 43.65, { bias: 1 })).toBe(z + 1);
  });

  it('accounts for the placement scale in zoomForView', () => {
    const g: ProjectGeoref = { crs: 'EPSG:26917', transform: { origin: fromWgs84(26917, { x: -79.38, y: 43.65 }), rotation: 0, scale: 2 } };
    const a = zoomForView(g, 0.3, { x: 0, y: 0 });
    const b = zoomForView({ ...g, transform: { ...g.transform!, scale: 1 } }, 0.3, { x: 0, y: 0 });
    expect(a).toBeLessThanOrEqual(b);
  });

  it('covers a view with tiles that contain all four corners', () => {
    const c = fromWgs84(26917, { x: -79.3841, y: 43.6534 });
    const corners = [{ x: c.x - 300, y: c.y - 200 }, { x: c.x + 300, y: c.y - 200 }, { x: c.x + 300, y: c.y + 200 }, { x: c.x - 300, y: c.y + 200 }];
    const { tiles, tooMany } = tilesForView(utm, corners, 17);
    expect(tooMany).toBe(false);
    expect(tiles.length).toBeGreaterThan(1);
    for (const p of corners) {
      const inside = tiles.some((t) => {
        const q = tileCorners(utm, t);
        const xs = [q.nw.x, q.ne.x, q.se.x, q.sw.x], ys = [q.nw.y, q.ne.y, q.se.y, q.sw.y];
        return p.x >= Math.min(...xs) && p.x <= Math.max(...xs) && p.y >= Math.min(...ys) && p.y <= Math.max(...ys);
      });
      expect(inside).toBe(true);
    }
    expect(tilesForView(utm, corners, 22, 10).tooMany).toBe(true);
  });

  it('gives tile corners in project metres with the right size, and a near exact affine', () => {
    const t = lonLatToTile(-79.3841, 43.6534, 16);
    const q = tileCorners(utm, t);
    const side = Math.hypot(q.ne.x - q.nw.x, q.ne.y - q.nw.y);
    // 256 px at about 2.39 m/px on the ground, times the grid scale (about 0.9997) over the mercator stretch
    expect(side).toBeGreaterThan(400);
    expect(side).toBeLessThan(500);
    const [a, b, c, d, e, f] = tileAffine(utm, t);
    expect(e).toBeCloseTo(q.nw.x, 6);
    expect(f).toBeCloseTo(q.nw.y, 6);
    expect(a * 256 + e).toBeCloseTo(q.ne.x, 6);
    expect(c * 256 + e).toBeCloseTo(q.sw.x, 6);
    expect(b).toBeDefined(); expect(d).toBeLessThan(0);
    expect(affineErrorMetres(utm, t)).toBeLessThan(0.05);
  });

  it('places a rotated, scaled local sketch consistently', () => {
    const o = fromWgs84(26917, { x: -79.3841, y: 43.6534 });
    const g: ProjectGeoref = { crs: 'EPSG:26917', transform: { origin: o, rotation: 0.5, scale: 1 } };
    const t = lonLatToTile(-79.3841, 43.6534, 17);
    const q = tileCorners(g, t);
    const side = Math.hypot(q.ne.x - q.nw.x, q.ne.y - q.nw.y);
    expect(side).toBeGreaterThan(200);
    // the NW to NE edge of a north-up tile points along the rotation angle in local coordinates
    const ang = Math.atan2(q.ne.y - q.nw.y, q.ne.x - q.nw.x);
    expect(ang).toBeCloseTo(-0.5, 1);
  });

  it('builds URLs', () => {
    expect(tileUrl('https://t.example/{z}/{x}/{y}.png', { z: 3, x: 2, y: 5 })).toBe('https://t.example/3/2/5.png');
    expect(tileUrl('https://t.example/{z}/{x}/{-y}.png', { z: 3, x: 2, y: 5 })).toBe('https://t.example/3/2/2.png');
    expect(tileUrl('https://{s}.example/{z}/{x}/{y}', { z: 3, x: 2, y: 5 }, ['a', 'b'])).toBe('https://b.example/3/2/5');
    expect(tileUrl('/{z}/{x}/{y}', { z: 2, x: -1, y: 0 })).toBe('/2/3/0');
    const osm = getBasemap('osm')!;
    expect(basemapTileUrl(osm, { z: 3, x: 2, y: 5 })).toBe('https://tile.openstreetmap.org/3/2/5.png');
    expect(() => basemapTileUrl(getBasemap('custom')!, { z: 1, x: 0, y: 0 })).toThrow(/Paste/);
    expect(basemapTileUrl(getBasemap('custom')!, { z: 1, x: 0, y: 0 }, 'https://a.test/{z}/{x}/{y}.jpg')).toBe('https://a.test/1/0/0.jpg');
    const wms = wmsTileUrl({ url: 'https://w.test/wms', wms: { version: '1.3.0', layers: 'x', format: 'image/png' } }, { z: 0, x: 0, y: 0 });
    expect(wms).toMatch(/CRS=EPSG%3A3857/);
    expect(decodeURIComponent(wms)).toMatch(/BBOX=-20037508\.34\d*,-20037508\.34\d*,20037508\.34\d*,20037508\.34/);
  });
});

describe('basemap registry', () => {
  it('only enables providers that need no key and no account, and carries no keys', () => {
    expect(enabledBasemaps().map((b) => b.id)).toEqual(['osm', 'custom']);
    for (const b of BASEMAPS) {
      expect(b.url).not.toMatch(/key=|token=|apikey/i);
      if (!b.verified) expect(b.enabled).toBe(false);
    }
  });
  it('states the OSM policy and attribution', () => {
    const osm = getBasemap('osm')!;
    expect(osm.attribution).toBe('\u00a9 OpenStreetMap contributors');
    expect(osm.maxZoom).toBe(19);
    expect(osm.usageNote).toMatch(/policy/);
    expect(osm.usageNote).toMatch(/User-Agent/);
  });
  it('validates a pasted template', () => {
    expect(validTemplate('https://a/{z}/{x}/{y}.png')).toBeNull();
    expect(validTemplate('http://a/{z}/{x}/{y}.png')).toMatch(/https/);
    expect(validTemplate('https://a/{z}/{x}.png')).toMatch(/\{y\}/);
  });
  it('has no em dashes in user-facing text', () => {
    for (const b of BASEMAPS) expect(JSON.stringify([b.name, b.attribution, b.licence, b.usageNote])).not.toContain('\u2014');
  });
});
