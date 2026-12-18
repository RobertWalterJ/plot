/**
 * Georeferenced import. Two steps so the UI can ask the person things in
 * between:
 *
 *  1. `readGisFile` reads a DXF, GeoJSON, zipped Shapefile or GeoPackage and
 *     reports what the file says about its coordinate system. Nothing is
 *     reprojected yet.
 *  2. `reprojectSource` moves every feature to the project CRS, keeping real
 *     coordinates (nothing is shifted to the origin; if a renderer needs a
 *     local origin for precision it subtracts one at draw time), and ranks
 *     the closed polygons as property boundary candidates.
 *
 * `importGisFile` does both. When the file names no coordinate system and
 * the caller gives none, the result has `needsCrs: true` and a list of
 * likely systems to offer.
 */
import { polygon, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import {
  assertProjected, candidateCrsForBounds, getCrs, isGeographic, suggestCrs, transformPoint, type CrsCandidate,
} from '../geo/crs.ts';
import type { SqlJsStatic } from 'sql.js';
import { readDxfLayers } from './dxf.ts';
import { readGeoJsonLayers } from './geojsonRead.ts';
import { readGeoPackage } from './gpkgRead.ts';
import type { RawLayer } from './rawLayers.ts';
import { readShapefileZip } from './shpRead.ts';
import { loadSql } from './sqlite.ts';
import type { GeoGeometry, Position } from './wkb.ts';

export type GisFormat = 'dxf' | 'geojson' | 'shapefile' | 'geopackage';

export interface GisSource {
  format: GisFormat;
  fileName: string;
  layers: RawLayer[];
  /** The coordinate system the file states, if every layer agrees. */
  detectedCrs: RawLayer['crs'];
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  warnings: string[];
}

export type LayerRole = 'boundary' | 'building' | 'road' | 'easement' | 'other';

export interface ImportedFeature {
  /** Stable within one import: "<layer>#<n>". */
  id: string;
  layer: string;
  kind: 'polygon' | 'line' | 'point';
  polygon?: Polygon;
  line?: Pt[];
  point?: Pt;
  /** Source attributes (DBF fields, GeoPackage columns, GeoJSON properties). */
  attributes: Record<string, unknown>;
  /** Square metres, polygons only. */
  area?: number;
}

export interface ImportedLayer {
  name: string;
  role: LayerRole;
  features: ImportedFeature[];
}

export interface BoundaryCandidate {
  feature: ImportedFeature;
  polygon: Polygon;
  area: number;
  /** Higher is more likely to be the property boundary. */
  score: number;
  reasons: string[];
}

export interface GisImportResult {
  format: GisFormat;
  /** Source system actually used, or null when it is still needed. */
  sourceCrs: string | null;
  sourceCrsVia: 'file' | 'user' | 'none';
  targetCrs: string;
  needsCrs: boolean;
  /** Likely systems when the file names none. */
  crsCandidates: CrsCandidate[];
  layers: ImportedLayer[];
  /** Closed polygons, best first. */
  candidates: BoundaryCandidate[];
  warnings: string[];
}

// ---- reading ------------------------------------------------------------------------------------------

function detectFormat(name: string, bytes: Uint8Array): GisFormat {
  const n = name.toLowerCase();
  if (n.endsWith('.dxf')) return 'dxf';
  if (n.endsWith('.zip') || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return 'shapefile';
  if (n.endsWith('.gpkg') || new TextDecoder().decode(bytes.subarray(0, 15)) === 'SQLite format 3') return 'geopackage';
  if (n.endsWith('.json') || n.endsWith('.geojson')) return 'geojson';
  const head = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart();
  if (head.startsWith('{')) return 'geojson';
  throw new Error('Unrecognised file. Use DXF, GeoJSON, a zipped Shapefile or a GeoPackage.');
}

function boundsOf(layers: RawLayer[]): GisSource['bounds'] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const scan = (c: unknown): void => {
    if (typeof (c as number[])[0] === 'number') { const p = c as Position; minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    else for (const x of c as unknown[]) scan(x);
  };
  for (const l of layers) for (const f of l.features) scan(f.geometry.coordinates);
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/** Read a file. GeoPackage needs sql.js; pass a loaded one, or it is fetched lazily. */
export async function readGisFile(fileName: string, bytes: Uint8Array, opts: { sql?: SqlJsStatic } = {}): Promise<GisSource> {
  const format = detectFormat(fileName, bytes);
  let layers: RawLayer[];
  let warnings: string[] = [];
  if (format === 'dxf') ({ layers, warnings } = readDxfLayers(new TextDecoder().decode(bytes)));
  else if (format === 'geojson') ({ layers, warnings } = readGeoJsonLayers(new TextDecoder().decode(bytes)));
  else if (format === 'shapefile') layers = readShapefileZip(bytes);
  else layers = readGeoPackage(opts.sql ?? (await loadSql()), bytes);
  layers = layers.filter((l) => l.features.length > 0);
  if (!layers.length) throw new Error('No features found in this file.');
  const ids = new Set(layers.map((l) => l.crs?.id ?? ''));
  const detectedCrs = ids.size === 1 && layers[0]!.crs ? layers[0]!.crs : null;
  if (format === 'shapefile' && layers.some((l) => !l.crs)) warnings.push('A Shapefile has no .prj, so its coordinate system is unknown. Choose one.');
  return { format, fileName, layers, detectedCrs, bounds: boundsOf(layers), warnings };
}

// ---- classification and ranking -------------------------------------------------------------------

const BOUNDARY_EXACT = /^(?:[A-Z]-)?(PROP|PROPERTY|BOUNDARY|BNDY|PL|PLINE|LOT|LOTS|PARCEL|PARCELS|SITE|SURVEY|PROP[-_ ]?LINE|PROPERTY[-_ ]?LINE|PROP[-_ ]?BNDY|LOT[-_ ]?LINE|LOT[-_ ]?LINES)$/i;
const BOUNDARY_WORD = /(PROP|BOUND|BNDY|PARCEL|(^|[-_ ])PL($|[-_ ]))/i;
const BUILDING_WORD = /(BLDG|BUILD|STRUCT|ROOF|HOUSE|FOOTPRINT)/i;
const ROAD_WORD = /(ROAD|ROW|CURB|PAVE|STREET|CENTRELINE|CENTERLINE|\bCL\b)/i;
const EASEMENT_WORD = /(EASE|ESMT)/i;
const NOISE_WORD = /(TREE|FENCE|HYDRO|DIM|TEXT|ANNO|TITLE|GRID|HATCH|CONTOUR|SPOT|NOTE|VIEWPORT|DEFPOINTS)/i;

export function layerRole(name: string): LayerRole {
  if (BUILDING_WORD.test(name)) return 'building';
  if (EASEMENT_WORD.test(name)) return 'easement';
  if (ROAD_WORD.test(name)) return 'road';
  if (BOUNDARY_EXACT.test(name.trim()) || BOUNDARY_WORD.test(name)) return 'boundary';
  return 'other';
}

/** Smallest area worth offering as a site (m2). */
const MIN_CANDIDATE_AREA = 10;

function rank(features: ImportedFeature[], layerRoles: Map<string, LayerRole>): BoundaryCandidate[] {
  const polys = features.filter((f) => f.kind === 'polygon' && f.polygon && (f.area ?? 0) >= MIN_CANDIDATE_AREA);
  const maxArea = Math.max(0, ...polys.map((f) => f.area!));
  return polys
    .map((f): BoundaryCandidate => {
      const reasons: string[] = [];
      let score = 20;
      reasons.push('closed polygon');
      const role = layerRoles.get(f.layer) ?? 'other';
      if (BOUNDARY_EXACT.test(f.layer.trim())) { score += 60; reasons.push(`layer name "${f.layer}" is a boundary name`); }
      else if (role === 'boundary') { score += 40; reasons.push(`layer name "${f.layer}" mentions a boundary`); }
      if (role === 'building') { score -= 40; reasons.push('building layer'); }
      if (role === 'road' || role === 'easement') { score -= 25; reasons.push(`${role} layer`); }
      if (NOISE_WORD.test(f.layer)) { score -= 40; reasons.push('annotation or noise layer'); }
      score += 20 * (f.area! / maxArea);
      return { feature: f, polygon: f.polygon!, area: f.area!, score, reasons };
    })
    .sort((a, b) => b.score - a.score || b.area - a.area);
}

// ---- reprojection ---------------------------------------------------------------------------------------

function toPolygons(g: GeoGeometry, project: (p: Position) => Pt): Polygon[] {
  const one = (rings: Position[][]): Polygon | null => {
    const clean = rings.map((r) => {
      const pts = r.map(project);
      const a = pts[0], b = pts[pts.length - 1];
      if (pts.length > 1 && a && b && a.x === b.x && a.y === b.y) pts.pop();
      return pts;
    }).filter((r) => r.length >= 3);
    const [outer, ...holes] = clean;
    return outer ? polygon(outer, holes) : null;
  };
  if (g.type === 'Polygon') { const p = one(g.coordinates); return p ? [p] : []; }
  if (g.type === 'MultiPolygon') return g.coordinates.map(one).filter((p): p is Polygon => !!p);
  return [];
}

function expand(layer: RawLayer, project: (p: Position) => Pt): ImportedFeature[] {
  const out: ImportedFeature[] = [];
  let n = 0;
  const id = () => `${layer.name}#${++n}`;
  for (const f of layer.features) {
    const g = f.geometry;
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      for (const p of toPolygons(g, project)) out.push({ id: id(), layer: layer.name, kind: 'polygon', polygon: p, attributes: f.properties, area: polygonArea(p) });
    } else if (g.type === 'LineString') out.push({ id: id(), layer: layer.name, kind: 'line', line: g.coordinates.map(project), attributes: f.properties });
    else if (g.type === 'MultiLineString') for (const l of g.coordinates) out.push({ id: id(), layer: layer.name, kind: 'line', line: l.map(project), attributes: f.properties });
    else if (g.type === 'Point') out.push({ id: id(), layer: layer.name, kind: 'point', point: project(g.coordinates), attributes: f.properties });
    else for (const c of g.coordinates) out.push({ id: id(), layer: layer.name, kind: 'point', point: project(c), attributes: f.properties });
  }
  return out;
}

export interface ReprojectOptions {
  /** Project CRS (projected, metres). Default: the file's own system if projected, else the usual zone for the data. */
  targetCrs?: string;
  /** Chosen by the person when the file does not say, or to override it. */
  sourceCrs?: string;
}

/** Likely project CRS for data in a given source system. */
export function suggestTargetCrs(src: GisSource, sourceCrs: string): string {
  const d = getCrs(sourceCrs);
  if (d.kind === 'projected') return d.id;
  const b = src.bounds;
  if (!b) return 'EPSG:26917';
  return suggestCrs((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2)[0]?.id ?? 'EPSG:26917';
}

export function reprojectSource(src: GisSource, opts: ReprojectOptions = {}): GisImportResult {
  const warnings = [...src.warnings];
  const base = { format: src.format, warnings };
  const perLayerCrs = (l: RawLayer) => opts.sourceCrs ?? l.crs?.id ?? null;
  const unknown = src.layers.some((l) => !perLayerCrs(l));
  if (unknown) {
    const crsCandidates = src.bounds ? candidateCrsForBounds(src.bounds) : [];
    warnings.push('The file does not say which coordinate system it uses. Choose one' + (crsCandidates.length ? ` (${crsCandidates.slice(0, 3).map((c) => c.name).join(', ')} fit the coordinates).` : '.'));
    return { ...base, sourceCrs: null, sourceCrsVia: 'none', targetCrs: opts.targetCrs ?? '', needsCrs: true, crsCandidates, layers: [], candidates: [] };
  }
  const firstSrc = perLayerCrs(src.layers[0]!)!;
  const target = opts.targetCrs ?? suggestTargetCrs(src, firstSrc);
  assertProjected(target);
  const layers: ImportedLayer[] = [];
  const roles = new Map<string, LayerRole>();
  const all: ImportedFeature[] = [];
  for (const l of src.layers) {
    const s = perLayerCrs(l)!;
    const geographic = isGeographic(s);
    const project = (p: Position): Pt => {
      if (s === target) return { x: p[0], y: p[1] };
      if (geographic && !(Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)) throw new Error(`A coordinate (${p[0]}, ${p[1]}) is not a longitude and latitude. Choose the right coordinate system.`);
      return transformPoint(s, target, { x: p[0], y: p[1] });
    };
    const role = layerRole(l.name);
    roles.set(l.name, role);
    const features = expand(l, project);
    layers.push({ name: l.name, role, features });
    all.push(...features);
  }
  if (src.layers.some((l) => perLayerCrs(l) !== firstSrc)) warnings.push('Layers use different coordinate systems; each was converted separately.');
  if (getCrs(firstSrc).approximate || getCrs(target).approximate) warnings.push(`${getCrs(getCrs(firstSrc).approximate ? firstSrc : target).name} is converted with an approximate datum shift (metres of error).`);
  if (firstSrc !== target) warnings.push(`Converted from ${getCrs(firstSrc).name} to ${getCrs(target).name}.`);
  return {
    ...base, sourceCrs: firstSrc, sourceCrsVia: opts.sourceCrs ? 'user' : 'file', targetCrs: target, needsCrs: false, crsCandidates: [], layers,
    candidates: rank(all, roles),
  };
}

/** Read and reproject in one call. */
export async function importGisFile(fileName: string, bytes: Uint8Array, opts: ReprojectOptions & { sql?: SqlJsStatic } = {}): Promise<GisImportResult> {
  const src = await readGisFile(fileName, bytes, { sql: opts.sql });
  return reprojectSource(src, opts);
}
