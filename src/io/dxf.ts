import DxfParser from 'dxf-parser';
import { polygon, type Polygon, type Pt } from '../geometry/index.ts';

export interface DxfImport {
  polygons: Polygon[];
  /** Layers that hold at least one closed polyline, in file order. */
  layers: string[];
  /** Layer of each polygon, same order as `polygons`. */
  polygonLayers: string[];
  warnings: string[];
}

interface RawEntity {
  type: string;
  layer?: string;
  shape?: boolean;
  vertices?: { x: number; y: number }[];
}

/**
 * Read closed LWPOLYLINE and POLYLINE entities as polygons. DXF units are
 * assumed to be metres. Pass `layers` to keep only those layers.
 */
export function importDxf(text: string, only?: string[]): DxfImport {
  let dxf: { entities?: RawEntity[] } | null;
  try {
    dxf = new DxfParser().parseSync(text) as { entities?: RawEntity[] } | null;
  } catch {
    throw new Error('This file could not be read as DXF.');
  }
  const polygons: Polygon[] = [];
  const polygonLayers: string[] = [];
  const layers: string[] = [];
  for (const e of dxf?.entities ?? []) {
    if (e.type !== 'LWPOLYLINE' && e.type !== 'POLYLINE') continue;
    const verts: Pt[] = (e.vertices ?? []).map((v) => ({ x: v.x, y: v.y }));
    if (verts.length > 1) {
      const a = verts[0]!;
      const b = verts[verts.length - 1]!;
      const repeats = a.x === b.x && a.y === b.y;
      if (!e.shape && !repeats) continue;
      if (repeats) verts.pop();
    }
    if (verts.length < 3) continue;
    const layer = e.layer ?? '0';
    if (!layers.includes(layer)) layers.push(layer);
    if (only && !only.includes(layer)) continue;
    polygons.push(polygon(verts));
    polygonLayers.push(layer);
  }
  const warnings = ['DXF units were read as metres.'];
  if (polygons.length === 0) warnings.push('No closed polylines found.');
  return { polygons, layers, polygonLayers, warnings };
}
