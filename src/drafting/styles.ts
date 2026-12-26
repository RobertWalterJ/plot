import { resolveLayers, type LayerKey, type LayerMap, type LayerOverrides } from './layers.ts';

/**
 * One style table per sheet type: text heights and line weights in paper
 * millimetres. These are drafting recommendations from the research reports
 * ([ASSUMPTION] in both: no municipal or AOLS source publishes mm values),
 * collected here so they are easy to tune. Callers can override any entry.
 */
export interface TextStyle {
  /** Sheet title. */
  title: number;
  /** Section headings (LEGEND, NOTES, tables). */
  heading: number;
  /** Table body and general labels. */
  body: number;
  /** Lot and block numbers. */
  number: number;
  /** Lot area and dimension line inside a lot. */
  lotDetail: number;
  /** Street names. */
  street: number;
  /** Bearings, distances and dimension text. */
  bearing: number;
  /** Notes and certificate text. */
  note: number;
}

export interface SheetStyle {
  id: 'draft' | 'registered' | 'site' | 'block';
  /** Black on white only: every layer is forced to ACI 7. */
  monochrome: boolean;
  /** Margin line inset from the sheet edge (mm). */
  marginMm: number;
  text: TextStyle;
  weights: Partial<Record<LayerKey, number>>;
  /** Linetype overrides per layer. */
  linetypes: Partial<Record<LayerKey, 'CONTINUOUS' | 'DASHED' | 'CENTER'>>;
}

/** Draft plan: Planning Act s. 51(17) plans carry light colour on most municipal sheets [PRACTICE]. */
export const STYLE_DRAFT: SheetStyle = {
  id: 'draft',
  monochrome: false,
  marginMm: 10,
  text: { title: 7, heading: 4, body: 2.5, number: 2.4, lotDetail: 1.4, street: 3.5, bearing: 1.6, note: 2 },
  weights: {
    siteBoundary: 0.7, roadRow: 0.5, roadCentre: 0.18, lots: 0.35, blocks: 0.25, remnants: 0.35, walkways: 0.35, openSpace: 0.35,
    envelopes: 0.18, reserves: 0.35, daylight: 0.25, existingRoad: 0.25, features: 0.25, contours: 0.09, adjacent: 0.18,
    dims: 0.13, lotDims: 0.13, tables: 0.25, titleBlock: 0.35, north: 0.25, frame: 0.5, keyPlan: 0.25, legend: 0.25, notes: 0.25,
  },
  linetypes: {},
};

/** Registered plan: black on white, boundary 0.70, new limits 0.50, existing 0.18 to 0.25, margin 0.50 (research 8.1). */
export const STYLE_REGISTERED: SheetStyle = {
  id: 'registered',
  monochrome: true,
  marginMm: 15,
  text: { title: 6, heading: 3.5, body: 2, number: 3.5, lotDetail: 2, street: 3.5, bearing: 2, note: 2 },
  weights: {
    siteBoundary: 0.7, roadRow: 0.5, lots: 0.5, blocks: 0.5, remnants: 0.5, walkways: 0.5, openSpace: 0.5, reserves: 0.35,
    roadCentre: 0.18, existingRoad: 0.25, features: 0.18, adjacent: 0.18, dims: 0.13, lotDims: 0.13, tables: 0.25, titleBlock: 0.25,
    north: 0.25, frame: 0.5, keyPlan: 0.25, legend: 0.25, notes: 0.25, monuments: 0.35, limitPoints: 0.13, daylight: 0.35,
  },
  linetypes: { openSpace: 'CONTINUOUS', existingRoad: 'DASHED', roadCentre: 'CENTER' },
};

/** Site plan: property line heaviest, chain line; weights from research 7.9. */
export const STYLE_SITE: SheetStyle = {
  id: 'site',
  monochrome: false,
  marginMm: 10,
  text: { title: 7, heading: 4, body: 2.8, number: 3, lotDetail: 2.5, street: 3.5, bearing: 2.5, note: 2.2 },
  weights: {
    siteBoundary: 0.7, frame: 0.7, buildings: 0.5, roadRow: 0.25, parkStalls: 0.18, parkAccessible: 0.25, parkIslands: 0.25, parkAisles: 0.25,
    sidewalks: 0.25, driveways: 0.25, setbacks: 0.25, dims: 0.13, hatchBuilding: 0.09, hatchPlanting: 0.09, planting: 0.13,
    entrances: 0.35, tables: 0.25, titleBlock: 0.35, north: 0.25, keyPlan: 0.09, legend: 0.25, notes: 0.25, existingRoad: 0.25, stamp: 0.25,
  },
  linetypes: { siteBoundary: 'CENTER', setbacks: 'CENTER' },
};

/** Block plan: blocks and phases to read at a glance, so larger words than a draft plan and heavy phase lines. */
export const STYLE_BLOCK: SheetStyle = {
  id: 'block',
  // The colour is in the areas; every line and word prints black.
  monochrome: true,
  marginMm: 10,
  text: { title: 7, heading: 4, body: 2.5, number: 4, lotDetail: 2.3, street: 2.8, bearing: 1.8, note: 2 },
  weights: {
    siteBoundary: 0.8, phases: 0.7, phaseLabels: 0.35, temporary: 0.35, accesses: 0.35, roadRow: 0.25, roadCentre: 0.13, blocks: 0.35, openSpace: 0.35, walkways: 0.18, remnants: 0.25,
    tables: 0.25, titleBlock: 0.35, north: 0.25, frame: 0.5, legend: 0.25, notes: 0.25, hatchPlanting: 0.09,
  },
  linetypes: { siteBoundary: 'CENTER', openSpace: 'CONTINUOUS' },
};

/** The layer standard with a sheet style's weights, linetypes and (for black-and-white sheets) colour applied. */
export function styledLayers(style: SheetStyle, overrides: LayerOverrides = {}): LayerMap {
  const base = resolveLayers(overrides);
  for (const key of Object.keys(base) as LayerKey[]) {
    const d = base[key];
    if (style.monochrome) d.color = BLACK;
    const lt = style.linetypes[key];
    if (lt && !overrides[key]?.linetype) d.linetype = lt;
    const w = style.weights[key];
    if (w !== undefined && overrides[key]?.weight === undefined) d.weight = w;
  }
  return base;
}

/** AutoCAD colour index 7 prints black on white. The only colour a registered plan uses. */
export const BLACK = 7;

/** Merge text and weight overrides over a style. */
export function withStyle(style: SheetStyle, o: { text?: Partial<TextStyle>; weights?: SheetStyle['weights']; marginMm?: number } = {}): SheetStyle {
  return { ...style, marginMm: o.marginMm ?? style.marginMm, text: { ...style.text, ...(o.text ?? {}) }, weights: { ...style.weights, ...(o.weights ?? {}) } };
}
