// Uses geotiff (geotiff.js, MIT, EOX IT Services GmbH). Credited in NOTICE.
/**
 * Read a window of a GeoTIFF digital elevation model (geotiff.js, MIT) into
 * a Grid. A DEM from lidar or open data is planning-level: the result is
 * flagged planningOnly and is not for grading design.
 */
import { fromArrayBuffer } from 'geotiff';
import { makeGrid, type Bounds, type Grid, sampleGrid } from './grid.ts';
import type { TerrainWarning } from './types.ts';

export interface DemWindow {
  /** Window in the DEM's own coordinate system. Omit to read the whole raster. */
  bounds?: Bounds;
  /** Resample to this cell size (m). Default: the DEM's own cell, or the smaller of its two if they differ. */
  cell?: number;
}

export interface DemResult {
  grid: Grid;
  /** EPSG code from the GeoTIFF keys, when it states one. */
  epsg: number | null;
  planningOnly: true;
  provenance: 'dem';
  warnings: TerrainWarning[];
}

export async function readGeoTiffDem(data: ArrayBuffer, window: DemWindow = {}): Promise<DemResult> {
  const tiff = await fromArrayBuffer(data);
  const image = await tiff.getImage();
  const warnings: TerrainWarning[] = [];
  const [minX, minY, maxX, maxY] = image.getBoundingBox() as [number, number, number, number];
  const w = image.getWidth(), h = image.getHeight();
  const resX = (maxX - minX) / w, resY = (maxY - minY) / h;
  const keys = (image.getGeoKeys() ?? {}) as Record<string, number | undefined>;
  const epsg = keys['ProjectedCSTypeGeoKey'] ?? null;
  if (keys['GeographicTypeGeoKey'] !== undefined && epsg === null) {
    warnings.push({ code: 'dem-geographic', severity: 'blocking', message: 'The DEM is in degrees (a geographic system). Reproject it to a projected system in metres before use.' });
  }
  if (epsg === null && keys['GeographicTypeGeoKey'] === undefined) {
    warnings.push({ code: 'dem-crs-unknown', severity: 'warn', message: 'The DEM does not state its coordinate system.' });
  }
  // Pixel window from map bounds (row 0 is the north edge).
  const b = window.bounds;
  const x0 = b ? Math.max(0, Math.floor((b.minX - minX) / resX)) : 0;
  const x1 = b ? Math.min(w, Math.ceil((b.maxX - minX) / resX)) : w;
  const y0 = b ? Math.max(0, Math.floor((maxY - b.maxY) / resY)) : 0;
  const y1 = b ? Math.min(h, Math.ceil((maxY - b.minY) / resY)) : h;
  if (x1 <= x0 || y1 <= y0) throw new Error('The requested window does not overlap the DEM.');
  const rasters = await image.readRasters({ window: [x0, y0, x1, y1], samples: [0], interleave: false });
  const band = (Array.isArray(rasters) ? rasters[0] : rasters) as ArrayLike<number>;
  const nodata = image.getGDALNoData();
  const nx = x1 - x0, ny = y1 - y0;
  // Source grid, south-up so that y increases with the row index.
  const src: Grid = { x0: minX + (x0 + 0.5) * resX, y0: maxY - (y1 - 0.5) * resY, cell: resX, nx, ny, z: new Float64Array(nx * ny) };
  let missing = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const v = band[(ny - 1 - j) * nx + i]!;
      const bad = !Number.isFinite(v) || (nodata !== null && v === nodata) || v < -1e30;
      if (bad) missing++;
      src.z[j * nx + i] = bad ? NaN : v;
    }
  }
  if (missing) warnings.push({ code: 'dem-nodata', severity: 'info', count: missing, message: `${missing} DEM cell(s) have no data.` });
  const wantCell = window.cell ?? Math.min(resX, resY);
  let grid = src;
  if (Math.abs(resX - resY) / resX > 1e-3 || Math.abs(wantCell - resX) / resX > 1e-3) {
    const target = makeGrid({ minX: minX + x0 * resX, maxX: minX + x1 * resX, minY: maxY - y1 * resY, maxY: maxY - y0 * resY }, wantCell);
    // Source cells are rectangles when resX differs from resY: sample with the x spacing and rescale y.
    const ry = resY / resX;
    const scaled: Grid = { ...src, y0: src.y0 / ry, z: src.z };
    for (let j = 0; j < target.ny; j++) for (let i = 0; i < target.nx; i++) {
      target.z[j * target.nx + i] = sampleGrid(scaled, target.x0 + i * target.cell, (target.y0 + j * target.cell) / ry);
    }
    grid = target;
    warnings.push({ code: 'dem-resampled', severity: 'info', message: `The DEM was resampled to ${wantCell} m cells.` });
  }
  warnings.push({ code: 'dem-planning-only', severity: 'warn', message: 'Elevations from a DEM are planning-level. Bare-earth models smooth curbs, swales and walls. Do not use them for grading design without a topographic survey.' });
  return { grid, epsg, planningOnly: true, provenance: 'dem', warnings };
}
