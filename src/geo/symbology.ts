/**
 * Map symbology as data: the single source of colours and line weights for
 * the GIS exports (QGIS styles in a GeoPackage, .qml sidecars next to
 * Shapefiles). Pure data, no UI imports.
 *
 * The values mirror the app's canvas palette (typology fills, relief status,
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

/** Typology fills, assigned in the order typologies appear. Same as the app (drawSub.ts). */
export const TYPOLOGY_COLOURS: readonly string[] = ['#f4b183', '#9dc3e6', '#a9d18e', '#ffd966', '#c9a7e8', '#8fd3d0', '#f0a3b8', '#c7c7c7'];
export const STATUS_COLOURS = { pass: '#a9d9b0', relief: '#f2b86b' } as const;
export const PARKING_COLOURS = {
  stall: '#ffffff', stallLine: '#2e3338', accessible: '#2f7be5', accessAisle: '#cfe2fb', aisle: '#a3a8ae',
  island: '#6fb36a', landscape: '#cfe8c4', violation: '#e5484d',
} as const;
export const OPEN_SPACE_COLOUR = '#b5dba6';

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Apartment tier colour by tier index from the ground up: hsl(265, 38%, max(28, 80 - 14k)) as in the app. */
export const tierColourHex = (k: number): string => hslToHex(265, 0.38, Math.max(28, 80 - k * 14) / 100);

/** Fixed layer ids used by the GIS export. */
export const GIS_LAYER_IDS = [
  'site_boundary', 'rights_of_way', 'centrelines', 'blocks', 'lots', 'lot_envelopes', 'remnants', 'walkways', 'open_space',
  'massing_tiers', 'parking_stalls', 'parking_aisles', 'parking_islands', 'parking_landscape',
] as const;
export type GisLayerId = (typeof GIS_LAYER_IDS)[number];

export const LAYER_SYMBOLS: Record<GisLayerId, SymbolStyle> = {
  site_boundary: { fill: null, outline: '#111111', outlineWidth: 0.7 },
  rights_of_way: { fill: '#b8bcc2', outline: '#7b8189', outlineWidth: 0.2 },
  centrelines: { fill: null, outline: '#5b6168', outlineWidth: 0.3, outlineStyle: 'dash' },
  blocks: { fill: null, outline: '#7b8189', outlineWidth: 0.25, outlineStyle: 'dash' },
  lots: { fill: '#f6f6f3', outline: '#5b6168', outlineWidth: 0.2 },
  lot_envelopes: { fill: null, outline: '#3d444b', outlineWidth: 0.15, outlineStyle: 'dash' },
  remnants: { fill: '#f7d0d1', outline: '#e5484d', outlineWidth: 0.25 },
  walkways: { fill: '#f1e7d0', outline: '#7b8189', outlineWidth: 0.2 },
  open_space: { fill: OPEN_SPACE_COLOUR, outline: '#6fb36a', outlineWidth: 0.2 },
  massing_tiers: { fill: tierColourHex(0), outline: '#3d444b', outlineWidth: 0.2 },
  parking_stalls: { fill: PARKING_COLOURS.stall, outline: PARKING_COLOURS.stallLine, outlineWidth: 0.1 },
  parking_aisles: { fill: PARKING_COLOURS.aisle, outline: PARKING_COLOURS.aisle, outlineWidth: 0.1 },
  parking_islands: { fill: PARKING_COLOURS.island, outline: '#4f8a4a', outlineWidth: 0.1 },
  parking_landscape: { fill: PARKING_COLOURS.landscape, outline: PARKING_COLOURS.landscape, outlineWidth: 0.1 },
};

/** The relief rule: lots needing relief get a heavy orange outline over their typology fill. */
export const RELIEF_OUTLINE: SymbolStyle = { fill: null, outline: '#f08c00', outlineWidth: 0.8 };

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
