import { polygon, type Polygon, type Pt, type Ring } from '../geometry/index.ts';

export interface ImportResult {
  polygons: Polygon[];
  warnings: string[];
}

/** Mean Earth radius, metres: used only to project degrees to local metres. */
const EARTH_RADIUS_M = 6371008.8;
/** Coordinates within lon/lat range and spanning no more than this many degrees are read as lon/lat. */
const MAX_LONLAT_SPAN_DEG = 2;

type Position = number[];
type RawRing = Position[];
type RawPolygon = RawRing[];

function collect(node: unknown, out: RawPolygon[]): void {
  if (!node || typeof node !== 'object') return;
  const n = node as { type?: string; coordinates?: unknown; geometry?: unknown; features?: unknown[]; geometries?: unknown[] };
  switch (n.type) {
    case 'Polygon':
      out.push(n.coordinates as RawPolygon);
      break;
    case 'MultiPolygon':
      for (const p of n.coordinates as RawPolygon[]) out.push(p);
      break;
    case 'Feature':
      collect(n.geometry, out);
      break;
    case 'FeatureCollection':
      for (const f of n.features ?? []) collect(f, out);
      break;
    case 'GeometryCollection':
      for (const g of n.geometries ?? []) collect(g, out);
      break;
    default:
      break;
  }
}

function toPts(raw: RawRing): Ring {
  const pts: Pt[] = raw.map((c) => ({ x: Number(c[0]), y: Number(c[1]) }));
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (pts.length > 1 && a && b && a.x === b.x && a.y === b.y) pts.pop();
  return pts;
}

/**
 * Read polygons from GeoJSON text (Polygon, MultiPolygon, Feature,
 * FeatureCollection, GeometryCollection). If the coordinates look like
 * lon/lat they are projected to local metres with an equirectangular
 * projection about the centre of their extent, and a warning says so.
 */
export function importGeoJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const raws: RawPolygon[] = [];
  collect(data, raws);
  const rings = raws
    .map((p) => p.map(toPts).filter((r) => r.length >= 3 && r.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))))
    .filter((p) => p.length > 0);
  if (rings.length === 0) throw new Error('No polygons found in this GeoJSON.');

  const all = rings.flat(2);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of all) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const warnings: string[] = [];
  const inRange = minX >= -180 && maxX <= 180 && minY >= -90 && maxY <= 90;
  const lonLat = inRange && maxX - minX <= MAX_LONLAT_SPAN_DEG && maxY - minY <= MAX_LONLAT_SPAN_DEG;

  let project: (p: Pt) => Pt = (p) => p;
  if (lonLat) {
    const lon0 = (minX + maxX) / 2;
    const lat0 = (minY + maxY) / 2;
    const k = Math.PI / 180;
    const cosLat = Math.cos(lat0 * k);
    project = (p) => ({ x: EARTH_RADIUS_M * (p.x - lon0) * k * cosLat, y: EARTH_RADIUS_M * (p.y - lat0) * k });
    warnings.push(
      `Coordinates look like longitude and latitude. They were projected to local metres (equirectangular, centred on ${lon0.toFixed(5)}, ${lat0.toFixed(5)}). Distances are approximate.`,
    );
  } else {
    warnings.push('Coordinates were read as metres.');
  }

  const polygons = rings.map((p) => {
    const [outer, ...holes] = p.map((r) => r.map(project));
    return polygon(outer!, holes);
  });
  return { polygons, warnings };
}
