import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { groundBounds, groundDemGrid, groundSurvey, groundWarnings, importGround, sanitiseGround } from '../../src/app/ground.ts';
import { crsToLocal, localToCrs, transformPoint, type ProjectGeoref } from '../../src/geo/crs.ts';
import { sampleGrid } from '../../src/terrain/grid.ts';

/** Invented sites over the synthetic files, off the middle of each, so centring them would be wrong. */
const read = (f: string) => new Uint8Array(readFileSync(`fixtures/${f}`));
const box = (w: number, h: number) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
const at = (x: number, y: number, rotation = 0, crs = 'EPSG:2952'): ProjectGeoref => ({ crs, transform: { origin: { x, y }, rotation, scale: 1 } });
const DEM = { x: 300860, y: 4834640 };

describe('ground placed by its map coordinates', () => {
  it('reads a DEM where the map puts it, on a site not at its middle', async () => {
    const whole = groundDemGrid(await importGround('dem-synthetic.tif', read('dem-synthetic.tif')))!;
    const g = await importGround('dem-synthetic.tif', read('dem-synthetic.tif'), box(100, 80), at(DEM.x, DEM.y)), grid = groundDemGrid(g)!;
    expect(g.placed).toBe('coordinates');
    // The whole file starts at its own corner (300800, 4834600), which sits at the origin when there is no site.
    for (const p of [{ x: 10, y: 10 }, { x: 50, y: 40 }, { x: 90, y: 70 }]) expect(sampleGrid(grid, p.x, p.y)).toBeCloseTo(sampleGrid(whole, p.x + 60, p.y + 40), 1);
    expect(groundWarnings(g).map((w) => w.code)).toContain('survey-placed');
  });

  it('does so for a turned project, and one in another coordinate system', async () => {
    const plain = groundDemGrid(await importGround('dem-synthetic.tif', read('dem-synthetic.tif'), box(100, 80), at(DEM.x, DEM.y)))!;
    const o = transformPoint('EPSG:2952', 'EPSG:2958', DEM);
    for (const geo of [at(DEM.x, DEM.y, 0.3), at(o.x, o.y, 0, 'EPSG:2958')]) {
      const g = await importGround('dem-synthetic.tif', read('dem-synthetic.tif'), box(60, 50), geo), grid = groundDemGrid(g)!;
      expect(g.placed).toBe('coordinates');
      for (const p of [{ x: 20, y: 20 }, { x: 40, y: 30 }]) {
        const m = transformPoint(geo.crs, 'EPSG:2952', localToCrs(geo, p));
        expect(sampleGrid(grid, p.x, p.y)).toBeCloseTo(sampleGrid(plain, m.x - DEM.x, m.y - DEM.y), 1);
      }
    }
  });

  it('puts every survey point at its coordinates, turned project or not', async () => {
    const raw = await importGround('topo-synthetic.csv', read('topo-synthetic.csv')), b = groundBounds({ ...raw, shift: { x: 0, y: 0 } })!;
    const w = (b.maxX - b.minX) * 0.5, h = (b.maxY - b.minY) * 0.5;
    for (const turn of [0, 0.1]) {
      const geo = at(b.minX + w * 0.3, b.minY + h * 0.2, turn), g = await importGround('topo-synthetic.csv', read('topo-synthetic.csv'), box(w, h), geo);
      expect(g.placed).toBe('coordinates');
      const moved = groundSurvey(g)!.points, file = g.survey!.points;
      expect(moved.length).toBe(file.length);
      moved.slice(0, 20).forEach((p, i) => { const q = crsToLocal(geo, file[i]!); expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(0.002); });
      const kept = sanitiseGround(JSON.parse(JSON.stringify(g)))!;
      expect([kept.placed, kept.turn]).toEqual([g.placed, g.turn]);
    }
  });

  it('says so when it can only centre the file', async () => {
    for (const geo of [undefined, at(500000, 4900000)]) for (const f of ['dem-synthetic.tif', 'topo-synthetic.csv']) {
      const g = await importGround(f, read(f), box(100, 80), geo);
      expect(g.placed).toBe('centred');
      expect(groundWarnings(g).find((w) => w.code === 'survey-centred')?.severity).toBe('warn');
    }
  });
});
