/**
 * Map symbology as data: the single source of colours and line weights for
 * the GIS exports (QGIS styles in a GeoPackage, .qml sidecars next to
 * Shapefiles). Pure data, no UI imports.
 *
 * The values mirror the app's light canvas palette (typology fills, relief outline,
 * parking, right-of-way greys) so a layer opened in QGIS looks like the plan
 * on screen. If the app palette changes, change it here and the exports follow.
 * Two deliberate differences: centrelines are grey, because white would vanish
 * on a light QGIS canvas, and widths are in millimetres at print scale.
 */

export interface SymbolStyle {
  /** Fill colour as #rrggbb, or null for outline only (or a plain line layer). */
  fill: string | null;
  outline: string;
  /** Millimetres. */
  outlineWidth: number;
  outlineStyle?: 'solid' | 'dash' | 'dot' | 'dash dot';
  /** 0 to 1, fill only. */
  opacity?: number;
}

export interface LabelStyle {
  /** Attribute name to print. */
  field: string;
  /** Points. */
  size: number;
  colour: string;
  bufferColour: string;
}

/** Typology fills, assigned in the order typologies appear. Same as the app's light land-use palette (styles.css, --fill-t0 to --fill-t7). */
export const TYPOLOGY_COLOURS: readonly string[] = ['#f7e98e', '#f2b134', '#d9722a', '#cc5e86', '#7b55a3', '#5a9bd5', '#a4d8d0', '#b3afa5'];
/** Compliance is carried by hatch in the app, not colour; for a GIS the status fill is a plain grey step. */
export const STATUS_COLOURS = { pass: '#ffffff', relief: '#c8c8c8', action: '#e8b4b4' } as const;
export const PARKING_COLOURS = {
  stall: '#ffffff', stallLine: '#141414', accessible: '#5a9bd5', accessAisle: '#5a9bd5', aisle: '#eeedea',
  island: '#6fb07f', landscape: '#6fb07f', violation: '#141414',
} as const;
export const OPEN_SPACE_COLOUR = '#6fb07f';
/** Fill by use for blocks of land, the same as the app's (drawSub.ts, landFill). */
export const LAND_USE_COLOURS: Readonly<Record<string, { label: string; fill: string }>> = {
  park: { label: 'Park', fill: OPEN_SPACE_COLOUR }, landscape: { label: 'Landscape', fill: OPEN_SPACE_COLOUR }, conservation: { label: 'Natural area', fill: '#3f7d58' }, walkway: { label: 'Walkway', fill: '#e3d3a8' },
  commercial: { label: 'Shops', fill: '#cc5e86' }, mixed_use: { label: 'Mixed use', fill: '#ac4d5b' }, apartment: { label: 'Apartments', fill: '#8c3b30' },
  condo_townhouse: { label: 'Condominium townhouses', fill: '#d9722a' }, back_to_back_townhouse: { label: 'Back-to-back townhouses', fill: '#c2622c' }, stacked_townhouse: { label: 'Stacked townhouses', fill: '#ab512e' },
  school: { label: 'School', fill: '#5a9bd5' }, civic: { label: 'Civic site', fill: '#62a3b3' }, stormwater: { label: 'Stormwater pond', fill: '#a4d8d0' }, future: { label: 'Future phase', fill: '#f8f8f6' }, undecided: { label: 'Decide later', fill: '#f8f8f6' },
};

/** Apartment tier colour by tier index from the ground up: the apartment fill mixed toward ink, 12 percent a tier, as in the app. */
export const APARTMENT_COLOUR = '#8c3b30';
export const tierColourHex = (k: number): string => {
  const t = Math.min(0.6, 0.12 * k);
  const a = parseInt(APARTMENT_COLOUR.slice(1), 16), b = 0x141414;
  const ch = (sh: number) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`;
};

/** Fixed layer ids used by the GIS export. */
export const GIS_LAYER_IDS = [
  'site_boundary', 'rights_of_way', 'lanes', 'centrelines', 'street_blocks', 'lots', 'lot_envelopes', 'driveways', 'houses', 'remnants', 'walkways', 'open_space',
  'massing_tiers', 'parking_stalls', 'parking_aisles', 'parking_islands', 'parking_landscape', 'contours', 'swales',
] as const;
export type GisLayerId = (typeof GIS_LAYER_IDS)[number];

export const LAYER_SYMBOLS: Record<GisLayerId, SymbolStyle> = {
  site_boundary: { fill: null, outline: '#111111', outlineWidth: 0.7 },
  rights_of_way: { fill: '#eeedea', outline: '#7b8189', outlineWidth: 0.2 },
  lanes: { fill: '#e2e0dc', outline: '#7b8189', outlineWidth: 0.2 },
  centrelines: { fill: null, outline: '#5b6168', outlineWidth: 0.3, outlineStyle: 'dash' },
  street_blocks: { fill: null, outline: '#7b8189', outlineWidth: 0.25, outlineStyle: 'dash' },
  lots: { fill: '#f7e98e', outline: '#141414', outlineWidth: 0.2 },
  lot_envelopes: { fill: null, outline: '#3d444b', outlineWidth: 0.15, outlineStyle: 'dash' },
  driveways: { fill: '#b3afa5', outline: '#7b8189', outlineWidth: 0.1 },
  houses: { fill: '#ffffff', outline: '#3d444b', outlineWidth: 0.2 },
  remnants: { fill: '#d8c7c0', outline: '#141414', outlineWidth: 0.25, outlineStyle: 'dash' },
  walkways: { fill: '#e3d3a8', outline: '#7b8189', outlineWidth: 0.2 },
  open_space: { fill: OPEN_SPACE_COLOUR, outline: '#141414', outlineWidth: 0.2 },
  massing_tiers: { fill: tierColourHex(0), outline: '#3d444b', outlineWidth: 0.2 },
  parking_stalls: { fill: PARKING_COLOURS.stall, outline: PARKING_COLOURS.stallLine, outlineWidth: 0.1 },
  parking_aisles: { fill: PARKING_COLOURS.aisle, outline: '#7b8189', outlineWidth: 0.1 },
  parking_islands: { fill: PARKING_COLOURS.island, outline: '#141414', outlineWidth: 0.1 },
  parking_landscape: { fill: PARKING_COLOURS.landscape, outline: '#6fb07f', outlineWidth: 0.1 },
  contours: { fill: null, outline: '#8a6a44', outlineWidth: 0.15 },
  swales: { fill: null, outline: '#1f6fb2', outlineWidth: 0.3, outlineStyle: 'dash' },
};

/** The relief rule: lots needing relief get a heavy ink outline over their typology fill (the app adds a cross-hatch). */
export const RELIEF_OUTLINE: SymbolStyle = { fill: null, outline: '#141414', outlineWidth: 0.8 };
/** A lot held for the person's action: a heavy red outline. */
export const ACTION_OUTLINE: SymbolStyle = { fill: null, outline: '#c0392b', outlineWidth: 1.2 };

export const LAYER_LABELS: Partial<Record<GisLayerId, LabelStyle>> = {
  lots: { field: 'number', size: 8, colour: '#1d2125', bufferColour: '#ffffff' },
};

/** Parking stall fills by kind, and tier fills by storey band, for categorized renderers. */
export const STALL_KIND_COLOURS: Record<string, string> = {
  standard: PARKING_COLOURS.stall, 'accessible-a': PARKING_COLOURS.accessible, 'accessible-b': PARKING_COLOURS.accessible,
};

// ---- style specifications -----------------------------------------------------------------------
// Renderer-neutral descriptions of a layer's look. The QGIS QML writer (io/qml.ts) turns these into
// categorizedSymbol, singleSymbol or RuleRenderer XML.

export type RendererSpec =
  | { kind: 'single'; symbol: SymbolStyle }
  | { kind: 'categorized'; field: string; categories: { value: string; label: string; symbol: SymbolStyle }[]; fallback: SymbolStyle }
  /** Every rule whose filter matches draws; later rules paint over earlier ones. Filters are QGIS expressions. */
  | { kind: 'rules'; rules: { label: string; filter: string; symbol: SymbolStyle }[] };

export interface StyleSpec {
  name: string;
  description: string;
  renderer: RendererSpec;
  label?: LabelStyle;
}

const fillOf = (hex: string, base: SymbolStyle): SymbolStyle => ({ ...base, fill: hex });

/** Quote a value for a QGIS expression. */
export const qgisString = (v: string) => `'${v.replace(/'/g, "''")}'`;
export const qgisField = (f: string) => `"${f.replace(/"/g, '""')}"`;

/**
 * Styles for a layer, default first. Lots get a rule-based default (typology
 * fills plus an orange outline rule for lots that need relief) and a plain
 * categorized style by typology as the alternative.
 * `typologies` are the values found in the `typology` attribute, in the
 * order the app assigns its palette.
 */
export function layerStyles(id: GisLayerId, ctx: { typologies?: readonly string[]; stallKinds?: readonly string[]; tiers?: number } = {}): StyleSpec[] {
  const base = LAYER_SYMBOLS[id];
  const label = LAYER_LABELS[id];
  if (id === 'lots') {
    const types = ctx.typologies ?? [];
    const cats = types.map((t, i) => ({ value: t, label: t, symbol: fillOf(TYPOLOGY_COLOURS[i % TYPOLOGY_COLOURS.length]!, base) }));
    return [
      {
        name: 'Lots: typology and relief',
        description: 'Fill by typology; lots that need relief (status = relief) get a heavy orange outline.',
        renderer: {
          kind: 'rules',
          rules: [
            ...cats.map((c) => ({ label: c.label, filter: `${qgisField('typology')} = ${qgisString(c.value)}`, symbol: c.symbol })),
            { label: 'Needs relief', filter: `${qgisField('status')} = 'relief'`, symbol: RELIEF_OUTLINE },
            { label: 'Needs action', filter: `${qgisField('status')} = 'action'`, symbol: ACTION_OUTLINE },
          ],
        },
        label,
      },
      {
        name: 'Lots: typology',
        description: 'Categorized by typology.',
        renderer: { kind: 'categorized', field: 'typology', categories: cats, fallback: base },
        label,
      },
      {
        name: 'Lots: status',
        description: 'Categorized by compliance status.',
        renderer: {
          kind: 'categorized', field: 'status', fallback: base,
          categories: [
            { value: 'pass', label: 'Complies', symbol: fillOf(STATUS_COLOURS.pass, base) },
            { value: 'relief', label: 'Needs relief', symbol: fillOf(STATUS_COLOURS.relief, base) },
            { value: 'action', label: 'Needs action', symbol: fillOf(STATUS_COLOURS.action, base) },
          ],
        },
        label,
      },
    ];
  }
  if (id === 'parking_stalls') {
    return [{
      name: 'Parking stalls by kind', description: 'Accessible stalls in blue.',
      renderer: {
        kind: 'categorized', field: 'kind', fallback: base,
        categories: ['standard', 'accessible-a', 'accessible-b'].map((k) => ({ value: k, label: k, symbol: fillOf(STALL_KIND_COLOURS[k]!, base) })),
      },
    }];
  }
  if (id === 'remnants') {
    return [{
      name: 'Blocks by use', description: 'Fill by land use; land with no use is leftover.',
      renderer: {
        kind: 'categorized', field: 'use', fallback: base,
        categories: Object.entries(LAND_USE_COLOURS).map(([value, u]) => ({ value, label: u.label, symbol: { ...fillOf(u.fill, base), outlineStyle: value === 'conservation' ? 'dash' as const : 'solid' as const } })),
      },
    }];
  }
  if (id === 'massing_tiers') {
    const n = Math.max(1, ctx.tiers ?? 1);
    return [{
      name: 'Massing tiers', description: 'Darker for higher tiers.',
      renderer: {
        kind: 'categorized', field: 'tier', fallback: base,
        categories: Array.from({ length: n }, (_, k) => ({ value: String(k + 1), label: `Tier ${k + 1}`, symbol: fillOf(tierColourHex(k), base) })),
      },
    }];
  }
  return [{ name: id, description: 'Single symbol.', renderer: { kind: 'single', symbol: base }, label }];
}
