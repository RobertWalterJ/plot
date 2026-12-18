import type { Layer, Linetype } from './drawing.ts';

/**
 * The default layer standard, loosely after the US National CAD Standard
 * (discipline, major group, minor group). Every layer name used by the
 * drafting modules lives here and nowhere else. Callers can rename or
 * recolour any layer with a partial override per key.
 */
export type LayerKey =
  | 'siteBoundary' | 'roadRow' | 'roadCentre' | 'roadLabels'
  | 'lots' | 'lotLabels' | 'lotDims' | 'blocks' | 'remnants' | 'walkways' | 'openSpace' | 'envelopes'
  | 'parkStalls' | 'parkAccessible' | 'parkIslands' | 'parkAisles' | 'planting'
  | 'dims' | 'tables' | 'titleBlock' | 'north';

export interface LayerDef { name: string; color: number; linetype: Linetype; description: string }
export type LayerMap = Record<LayerKey, LayerDef>;
export type LayerOverrides = Partial<Record<LayerKey, Partial<LayerDef>>>;

// AutoCAD Color Index values.
const RED = 1, YELLOW = 2, GREEN = 3, CYAN = 4, BLUE = 5, MAGENTA = 6, WHITE = 7, GREY = 8, ORANGE = 30;

export const DEFAULT_LAYERS: LayerMap = {
  siteBoundary: { name: 'C-PROP-BNDY', color: MAGENTA, linetype: 'CONTINUOUS', description: 'Site boundary' },
  roadRow: { name: 'C-ROAD-ROW', color: YELLOW, linetype: 'CONTINUOUS', description: 'Street rights-of-way' },
  roadCentre: { name: 'C-ROAD-CNTR', color: RED, linetype: 'CENTER', description: 'Street centrelines' },
  roadLabels: { name: 'C-ROAD-IDEN', color: YELLOW, linetype: 'CONTINUOUS', description: 'Street names, widths and curve labels' },
  lots: { name: 'C-LOTS', color: GREEN, linetype: 'CONTINUOUS', description: 'Lot lines (closed polygons)' },
  lotLabels: { name: 'C-LOTS-IDEN', color: GREEN, linetype: 'CONTINUOUS', description: 'Lot and block numbers, areas and sizes' },
  lotDims: { name: 'C-LOTS-DIMS', color: CYAN, linetype: 'CONTINUOUS', description: 'Lot frontage dimensions' },
  blocks: { name: 'C-BLCK', color: GREY, linetype: 'CONTINUOUS', description: 'Block outlines' },
  remnants: { name: 'C-RMNT', color: ORANGE, linetype: 'CONTINUOUS', description: 'Remnant and back land parcels' },
  walkways: { name: 'C-WALK', color: BLUE, linetype: 'CONTINUOUS', description: 'Walkway and mid-block connections' },
  openSpace: { name: 'C-OPEN', color: GREEN, linetype: 'DASHED', description: 'Open space blocks' },
  envelopes: { name: 'C-BLDG-ENVL', color: GREY, linetype: 'DASHED', description: 'Building envelopes and massing footprints' },
  parkStalls: { name: 'C-PKNG-STRP', color: WHITE, linetype: 'CONTINUOUS', description: 'Parking stall striping' },
  parkAccessible: { name: 'C-PKNG-ACCS', color: BLUE, linetype: 'CONTINUOUS', description: 'Accessible stalls, access aisles and symbols' },
  parkIslands: { name: 'C-PKNG-ISLD', color: GREEN, linetype: 'CONTINUOUS', description: 'Landscape islands in parking rows' },
  parkAisles: { name: 'C-PKNG-AISL', color: GREY, linetype: 'CONTINUOUS', description: 'Drive aisles' },
  planting: { name: 'L-PLNT', color: GREEN, linetype: 'CONTINUOUS', description: 'Landscape areas' },
  dims: { name: 'C-ANNO-DIMS', color: CYAN, linetype: 'CONTINUOUS', description: 'Dimension strings' },
  tables: { name: 'C-ANNO-TABL', color: WHITE, linetype: 'CONTINUOUS', description: 'Tables and notes' },
  titleBlock: { name: 'C-ANNO-TTLB', color: WHITE, linetype: 'CONTINUOUS', description: 'Title block and certificates' },
  north: { name: 'C-ANNO-NRTH', color: WHITE, linetype: 'CONTINUOUS', description: 'North arrow and scale bar' },
};

/** Merge caller overrides over the default standard. Layer names are upper-cased (DXF names are case-insensitive). */
export function resolveLayers(overrides: LayerOverrides = {}): LayerMap {
  const out = {} as LayerMap;
  for (const key of Object.keys(DEFAULT_LAYERS) as LayerKey[]) {
    const def = { ...DEFAULT_LAYERS[key], ...(overrides[key] ?? {}) };
    out[key] = { ...def, name: def.name.toUpperCase() };
  }
  return out;
}

export const toLayer = (d: LayerDef): Layer => ({ name: d.name, color: d.color, linetype: d.linetype, description: d.description });
