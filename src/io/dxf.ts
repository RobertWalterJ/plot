// Uses dxf-parser (MIT). Credited in NOTICE.
import DxfParser from 'dxf-parser';
import { polygon, type Polygon, type Pt } from '../geometry/index.ts';
import type { RawLayer } from './rawLayers.ts';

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

// ---- georeferenced import ------------------------------------------------------------------------


/** Metres per drawing unit for the $INSUNITS header codes that appear in survey files. */
const INSUNITS_TO_M: Record<number, { m: number; name: string }> = {
  1: { m: 0.0254, name: 'inches' }, 2: { m: 0.3048, name: 'feet' }, 4: { m: 0.001, name: 'millimetres' }, 5: { m: 0.01, name: 'centimetres' },
  6: { m: 1, name: 'metres' }, 7: { m: 1000, name: 'kilometres' }, 21: { m: 1200 / 3937, name: 'US survey feet' },
};

/** An open polyline whose ends are this close is read as closed (m): CAD files often miss the closed flag. */
const CLOSE_GAP_M = 0.01;

/**
 * Read a DXF with its real-world coordinates kept as they are (no shifting).
 * Closed polylines become Polygons, open polylines and LINE entities become
 * LineStrings; features are grouped by DXF layer. Units come from $INSUNITS
 * (inches, feet, millimetres, centimetres, metres, kilometres) and are
 * converted to metres; with none, metres are assumed and a warning says so.
 * A DXF carries no coordinate system: the caller chooses or guesses one.
 */
export function readDxfLayers(text: string): { layers: RawLayer[]; warnings: string[] } {
  let dxf: { header?: Record<string, unknown>; entities?: (RawEntity & { vertices?: { x: number; y: number }[] })[] } | null;
  try {
    dxf = new DxfParser().parseSync(text) as typeof dxf;
  } catch {
    throw new Error('This file could not be read as DXF.');
  }
  const warnings: string[] = [];
  const code = Number(dxf?.header?.['$INSUNITS']);
  const unit = INSUNITS_TO_M[code];
  const k = unit?.m ?? 1;
  if (unit && unit.m !== 1) warnings.push(`DXF units are ${unit.name}; coordinates were converted to metres.`);
  else if (!unit) warnings.push('The DXF does not state its units. Metres were assumed.');
  const byLayer = new Map<string, RawLayer>();
  const layerOf = (name: string): RawLayer => {
    let l = byLayer.get(name);
    if (!l) { l = { name, features: [], crs: null }; byLayer.set(name, l); }
    return l;
  };
  const sc = (v: { x: number; y: number }): [number, number] => [v.x * k, v.y * k];
  for (const e of dxf?.entities ?? []) {
    const layer = e.layer ?? '0';
    const verts = (e.vertices ?? []).map(sc);
    if (e.type === 'LINE' && verts.length >= 2) {
      layerOf(layer).features.push({ geometry: { type: 'LineString', coordinates: [verts[0]!, verts[1]!] }, properties: { layer, entity: 'LINE' } });
      continue;
    }
    if ((e.type !== 'LWPOLYLINE' && e.type !== 'POLYLINE') || verts.length < 2) continue;
    const a = verts[0]!, b = verts[verts.length - 1]!;
    const repeats = Math.hypot(a[0] - b[0], a[1] - b[1]) <= CLOSE_GAP_M;
    const closed = (!!e.shape || repeats) && verts.length >= (repeats && !e.shape ? 4 : 3);
    if (closed) {
      const ring = repeats ? verts.slice(0, -1) : verts;
      ring.push([ring[0]![0], ring[0]![1]]);
      layerOf(layer).features.push({ geometry: { type: 'Polygon', coordinates: [ring] }, properties: { layer, entity: e.type }, closed: true });
    } else {
      layerOf(layer).features.push({ geometry: { type: 'LineString', coordinates: verts }, properties: { layer, entity: e.type }, closed: false });
    }
  }
  return { layers: [...byLayer.values()], warnings };
}
