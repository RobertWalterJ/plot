/**
 * Pure helpers for placing a project on the earth and for the survey import
 * flow. Coordinates in a survey are large real numbers (hundreds of
 * thousands of metres), so a project keeps small local coordinates and a
 * translation in its georeference puts them back.
 */
import { commonCrs, getCrs, fromWgs84, localToCrs, type ProjectGeoref, LOCAL_CRS_ID } from '../geo/crs.ts';
import { centroid, polygon, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { BoundaryCandidate, ImportedLayer } from '../io/gisImport.ts';
import type { RefLayer } from './docmodel.ts';

/** Most reference features kept in a project (a survey can hold tens of thousands). */
export const MAX_REFERENCE_FEATURES = 4000;

const R = (rotation: number, scale = 1) => ({ c: Math.cos(rotation) * scale, s: Math.sin(rotation) * scale });

/** A round local origin near a polygon's centre (to the nearest 10 m), so local numbers stay small and tidy. */
export function surveyOrigin(poly: Polygon): Pt {
  const c = centroid(poly.outer);
  return { x: Math.round(c.x / 10) * 10, y: Math.round(c.y / 10) * 10 };
}

/** Georef for real coordinates held as local ones: crs = origin + local. */
export const georefFromOrigin = (crs: string, origin: Pt): ProjectGeoref => ({ crs, transform: { origin, rotation: 0, scale: 1 } });

export const shiftRing = (r: readonly Pt[], origin: Pt): Ring => r.map((p) => ({ x: p.x - origin.x, y: p.y - origin.y }));
export const shiftPolygon = (p: Polygon, origin: Pt): Polygon => polygon(shiftRing(p.outer, origin), p.holes.map((h) => shiftRing(h, origin)));

/** Imported layers as reference layers in local metres. Skips the feature chosen as the boundary. */
export function referenceFromImport(layers: readonly ImportedLayer[], origin: Pt, skipFeatureId?: string): { layers: RefLayer[]; kept: number; dropped: number } {
  const out: RefLayer[] = [];
  let kept = 0, dropped = 0;
  for (const l of layers) {
    const ref: RefLayer = { name: l.name, role: l.role, polygons: [], lines: [], points: [] };
    for (const f of l.features) {
      if (f.id === skipFeatureId) continue;
      if (kept >= MAX_REFERENCE_FEATURES) { dropped++; continue; }
      const of = f.kind === 'polygon' ? 'polygons' as const : f.kind === 'line' ? 'lines' as const : 'points' as const;
      if (f.kind === 'polygon' && f.polygon) ref.polygons.push(shiftPolygon(f.polygon, origin));
      else if (f.kind === 'line' && f.line) ref.lines.push(shiftRing(f.line, origin));
      else if (f.kind === 'point' && f.point) ref.points.push({ x: f.point.x - origin.x, y: f.point.y - origin.y });
      else continue;
      if (Object.values(f.attributes).some((v) => v !== null && v !== undefined && v !== '')) (ref.given ??= []).push({ of, at: ref[of].length - 1, values: f.attributes });
      kept++;
    }
    if (ref.polygons.length || ref.lines.length || ref.points.length) out.push(ref);
  }
  return { layers: out, kept, dropped };
}

export interface PreviewCandidate {
  id: string;
  layer: string;
  /** Local metres, for drawing. */
  polygon: Polygon;
  area: number;
  score: number;
  reasons: string[];
}

export interface SurveyPreview {
  origin: Pt;
  candidates: PreviewCandidate[];
  /** Everything except the boundary candidates, in local metres. */
  reference: RefLayer[];
  dropped: number;
}

/** What to show on the canvas before the person has chosen: candidates and reference, at a local origin. */
export function previewFromImport(layers: readonly ImportedLayer[], candidates: readonly BoundaryCandidate[]): SurveyPreview {
  let origin: Pt;
  if (candidates[0]) origin = surveyOrigin(candidates[0].polygon);
  else {
    const pts = layers.flatMap((l) => l.features.flatMap((f) => (f.polygon ? f.polygon.outer : f.line ?? (f.point ? [f.point] : []))));
    origin = pts.length ? { x: Math.round(pts.reduce((s, p) => s + p.x, 0) / pts.length / 10) * 10, y: Math.round(pts.reduce((s, p) => s + p.y, 0) / pts.length / 10) * 10 } : { x: 0, y: 0 };
  }
  const ref = referenceFromImport(layers, origin);
  return {
    origin,
    candidates: candidates.map((c) => ({ id: c.feature.id, layer: c.feature.layer, polygon: shiftPolygon(c.polygon, origin), area: c.area, score: c.score, reasons: c.reasons })),
    reference: ref.layers,
    dropped: ref.dropped,
  };
}

/** Rows for the coordinate system picker: Local first, then the usual systems. */
export function crsOptions(): { id: string; label: string }[] {
  return [{ id: LOCAL_CRS_ID, label: 'Local (unreferenced)' }, ...commonCrs().filter((d) => d.id !== LOCAL_CRS_ID && d.kind === 'projected').map((d) => ({ id: d.id, label: d.name }))];
}

/** Move the site over the map: the same shift in local metres, as a change of origin in the project system. */
export function moveGeoref(g: ProjectGeoref, dLocal: Pt): ProjectGeoref {
  const t = g.transform ?? { origin: { x: 0, y: 0 }, rotation: 0, scale: 1 };
  const { c, s } = R(t.rotation, t.scale);
  return { ...g, transform: { ...t, origin: { x: t.origin.x + c * dLocal.x - s * dLocal.y, y: t.origin.y + s * dLocal.x + c * dLocal.y } } };
}

/** Turn the site about a pivot (local metres) without moving the pivot on the map. */
export function rotateGeorefAbout(g: ProjectGeoref, pivotLocal: Pt, rotation: number): ProjectGeoref {
  const t = g.transform ?? { origin: { x: 0, y: 0 }, rotation: 0, scale: 1 };
  const fixed = localToCrs(g, pivotLocal);
  const { c, s } = R(rotation, t.scale);
  return { ...g, transform: { ...t, rotation, origin: { x: fixed.x - (c * pivotLocal.x - s * pivotLocal.y), y: fixed.y - (s * pivotLocal.x + c * pivotLocal.y) } } };
}

/** Put a local pivot point at a longitude and latitude, for a chosen system. */
export function placeAtLonLat(crs: string, lonLat: Pt, pivotLocal: Pt, rotation = 0): ProjectGeoref {
  const target = fromWgs84(crs, lonLat);
  const { c, s } = R(rotation);
  return { crs, transform: { origin: { x: target.x - (c * pivotLocal.x - s * pivotLocal.y), y: target.y - (s * pivotLocal.x + c * pivotLocal.y) }, rotation, scale: 1 } };
}

/** A short name for a project system, for the canvas corner. */
export function crsTag(g: ProjectGeoref): string {
  const d = getCrs(g.crs);
  return d.kind === 'local' ? 'LOCAL, NO COORDINATE SYSTEM' : `${d.id.toUpperCase()} ${d.name.split(' / ').pop()?.toUpperCase() ?? ''}`.trim();
}
