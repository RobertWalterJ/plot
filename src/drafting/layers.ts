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
  | 'dims' | 'tables' | 'titleBlock' | 'north'
  // Formal sheets (draft plan, registered plan, site plan)
  | 'frame' | 'bearings' | 'keyPlan' | 'legend' | 'notes' | 'features' | 'contours' | 'existingRoad' | 'reserves' | 'daylight'
  | 'phases' | 'phaseLabels' | 'temporary' | 'accesses'
  | 'adjacent' | 'monuments' | 'limitPoints' | 'stamp'
  | 'setbacks' | 'buildings' | 'hatchBuilding' | 'hatchPlanting' | 'entrances' | 'driveways' | 'sidewalks' | 'fireRoute';

export interface LayerDef { name: string; color: number; linetype: Linetype; description: string; /** Plot weight, paper mm. */ weight?: number }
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
  frame: { name: 'C-ANNO-FRAM', color: WHITE, linetype: 'CONTINUOUS', description: 'Sheet margin line and certificate borders' },
  bearings: { name: 'C-ANNO-BRNG', color: CYAN, linetype: 'CONTINUOUS', description: 'Bearings, distances and curve numbers' },
  keyPlan: { name: 'C-ANNO-KEYP', color: WHITE, linetype: 'CONTINUOUS', description: 'Key plan' },
  legend: { name: 'C-ANNO-LEGD', color: WHITE, linetype: 'CONTINUOUS', description: 'Legend' },
  notes: { name: 'C-ANNO-NOTE', color: WHITE, linetype: 'CONTINUOUS', description: 'General notes' },
  features: { name: 'C-TOPO-FEAT', color: GREEN, linetype: 'CONTINUOUS', description: 'Natural and artificial features' },
  contours: { name: 'C-TOPO-CONT', color: GREY, linetype: 'CONTINUOUS', description: 'Contours' },
  existingRoad: { name: 'C-ROAD-EXST', color: YELLOW, linetype: 'DASHED', description: 'Existing abutting streets' },
  reserves: { name: 'C-RSRV', color: ORANGE, linetype: 'CONTINUOUS', description: '0.3 m reserves' },
  daylight: { name: 'C-ROAD-DAYL', color: ORANGE, linetype: 'CONTINUOUS', description: 'Corner roundings (daylight triangles)' },
  adjacent: { name: 'C-ADJN', color: GREY, linetype: 'CONTINUOUS', description: 'Adjoining lands and their existing uses' },
  monuments: { name: 'C-PROP-MNMT', color: WHITE, linetype: 'CONTINUOUS', description: 'Monument symbols' },
  limitPoints: { name: 'C-PROP-PNTS', color: WHITE, linetype: 'CONTINUOUS', description: 'Ends of measured limits: plan points, not monuments' },
  phases: { name: 'C-PHAS', color: RED, linetype: 'DASHED', description: 'Phase limits' },
  phaseLabels: { name: 'C-PHAS-IDEN', color: RED, linetype: 'CONTINUOUS', description: 'Phase names and areas' },
  temporary: { name: 'C-ROAD-TEMP', color: ORANGE, linetype: 'DASHED', description: 'Temporary turning circles and the lots held for them' },
  accesses: { name: 'C-ROAD-ACCS', color: RED, linetype: 'CONTINUOUS', description: 'Site accesses' },
  stamp: { name: 'C-ANNO-STMP', color: WHITE, linetype: 'DASHED', description: 'Municipal stamp area' },
  fireRoute: { name: 'C-FIRE-ROUT', color: RED, linetype: 'DASHED', description: 'Fire routes' },
  setbacks: { name: 'C-PROP-SETB', color: RED, linetype: 'CENTER', description: 'Setback lines' },
  buildings: { name: 'C-BLDG-PROP', color: WHITE, linetype: 'CONTINUOUS', description: 'Building footprints' },
  hatchBuilding: { name: 'C-BLDG-HTCH', color: GREY, linetype: 'CONTINUOUS', description: 'Building hatch' },
  hatchPlanting: { name: 'L-PLNT-HTCH', color: GREEN, linetype: 'CONTINUOUS', description: 'Landscape hatch' },
  entrances: { name: 'C-BLDG-ENTR', color: RED, linetype: 'CONTINUOUS', description: 'Building entrances' },
  driveways: { name: 'C-ROAD-DRVW', color: GREY, linetype: 'CONTINUOUS', description: 'Driveways' },
  sidewalks: { name: 'C-WALK-SDWK', color: GREY, linetype: 'CONTINUOUS', description: 'Sidewalks and walkways' },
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

export const toLayer = (d: LayerDef): Layer => ({ name: d.name, color: d.color, linetype: d.linetype, description: d.description, ...(d.weight === undefined ? {} : { weight: d.weight }) });
