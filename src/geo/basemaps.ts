/**
 * Basemap registry, as data. Nothing here fetches anything, and there are no
 * keys: a provider that needs one is not listed as ready to use.
 *
 * `enabled` means the app may offer it without further steps. Only providers
 * whose published terms clearly allow ordinary browser use without an account
 * or key are enabled. Everything else is listed disabled, so the UI can show
 * it greyed with its licence note and let the user opt in once they have
 * checked the terms for their own use. Entries marked `verified: false` could
 * not be confirmed from public documentation when this was written; a person
 * must open the service's capabilities page and confirm the URL and layer
 * before relying on it.
 */

export interface WmsParams { version: '1.1.1' | '1.3.0'; layers: string; format: string }

export interface Basemap {
  id: string;
  name: string;
  /** XYZ URL template with {z} {x} {y} (and optional {s}), or the WMS endpoint when `wms` is set. Empty for user templates. */
  url: string;
  wms?: WmsParams;
  /** The user pastes the URL template (and attribution) themselves. */
  userTemplate?: boolean;
  attribution: string;
  minZoom: number;
  maxZoom: number;
  subdomains?: string[];
  /** Offered without further steps. */
  enabled: boolean;
  /** Confirmed from public documentation. */
  verified: boolean;
  /** Imagery or street map. */
  kind: 'streets' | 'imagery';
  licence: string;
  /** Plain-words usage note shown next to the entry. */
  usageNote: string;
  sources: string[];
}

export const BASEMAPS: readonly Basemap[] = [
  {
    id: 'osm',
    name: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '\u00a9 OpenStreetMap contributors',
    minZoom: 0,
    maxZoom: 19,
    enabled: true,
    verified: true,
    kind: 'streets',
    licence: 'Map data ODbL 1.0; tiles are served under the OpenStreetMap Foundation tile usage policy.',
    usageNote:
      'The OpenStreetMap Foundation tile servers are a shared community resource. Their policy forbids heavy use (no bulk downloading or pre-fetching), requires a valid identifying Referer or User-Agent, and requires visible attribution. If you need more, switch to another provider or your own tile server.',
    sources: ['https://operations.osmfoundation.org/policies/tiles/', 'https://www.openstreetmap.org/copyright'],
  },
  {
    id: 'custom',
    name: 'Custom XYZ tiles',
    url: '',
    userTemplate: true,
    attribution: '',
    minZoom: 0,
    maxZoom: 22,
    enabled: true,
    verified: true,
    kind: 'imagery',
    licence: 'Set by the provider you paste in.',
    usageNote:
      'Paste an XYZ URL template such as https://example.com/{z}/{x}/{y}.png and the attribution the provider requires. Use it for satellite or orthoimagery you are licensed to use. The app never stores a key anywhere but your own browser.',
    sources: [],
  },
  {
    id: 'esri-world-imagery',
    name: 'Esri World Imagery',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    minZoom: 0,
    maxZoom: 19,
    enabled: false,
    verified: true,
    kind: 'imagery',
    licence: 'Esri terms of use for ArcGIS Online content; attribution required.',
    usageNote:
      'The tile URL works in a browser without a key, but Esri ties its imagery to its terms of use and to usage limits, and points larger or commercial use to an ArcGIS account. Read the terms and confirm your use is covered before turning it on. Attribution above must stay visible.',
    sources: [
      'https://www.esri.com/en-us/legal/terms/full-master-agreement',
    ],
  },
  {
    id: 'toronto-ortho',
    name: 'City of Toronto orthoimagery',
    // The City publishes orthoimagery on its ArcGIS server; the exact service path and tiling scheme were
    // not confirmed. Verify at https://gis.toronto.ca/arcgis/rest/services before enabling.
    url: 'https://gis.toronto.ca/arcgis/rest/services/basemap/cot_ortho/MapServer/tile/{z}/{y}/{x}',
    attribution: '\u00a9 City of Toronto',
    minZoom: 10,
    maxZoom: 20,
    enabled: false,
    verified: false,
    kind: 'imagery',
    licence: 'Unconfirmed. Toronto open data uses the Open Government Licence - Toronto, but some orthoimagery vintages are released only under a data agreement.',
    usageNote:
      'Not confirmed as a public Web Mercator tile service. Check the City of Toronto open data catalogue and the service page for the licence of the vintage you want, and for whether the cache uses standard XYZ levels. Imagery from the City is published in MTM zone 10 (NAD83 CSRS) in recent vintages.',
    sources: [
      'https://www.toronto.ca/city-government/data-research-maps/maps/purchase-maps-data/orthoimagery-specifications/',
      'https://open.toronto.ca/',
    ],
  },
  {
    id: 'ontario-oiwms',
    name: 'Ontario Imagery Web Map Service (LIO)',
    // Land Information Ontario publishes this service with REST and WMTS endpoints
    // (…/LIO_Imagery/Ontario_Imagery_Web_Map_Service/MapServer, WMTS capabilities under …/MapServer/WMTS).
    // The tile path below was tested in December 2026 and serves web map tiles without a key.
    url: 'https://ws.lioservices.lrc.gov.on.ca/arcgis2/rest/services/LIO_Imagery/Ontario_Imagery_Web_Map_Service/MapServer/tile/{z}/{y}/{x}',
    attribution: '\u00a9 King\u2019s Printer for Ontario. Imagery sources vary by area.',
    minZoom: 8,
    maxZoom: 20,
    enabled: false,
    verified: false,
    kind: 'imagery',
    licence: 'Copyright King\u2019s Printer for Ontario, all rights reserved (notice of April 28, 2026). No open licence was found for the service.',
    usageNote:
      'The photos can be viewed without a key, but the copyright notice gives no open licence. Ask imagery@ontario.ca about your use, then paste the tile address above as a custom source.',
    sources: [
      'https://ws.lioservices.lrc.gov.on.ca/arcgis2/rest/services/LIO_Imagery/Ontario_Imagery_Web_Map_Service/MapServer/WMTS',
      'https://www.publicdocs.mnr.gov.on.ca/mirb/Ontario_Imagery_Copyright_Notices_Revised.pdf',
      'https://www.publicdocs.mnr.gov.on.ca/mirb/Ontario-Web-Raster-Services-User-Guide.docx',
    ],
  },
  {
    id: 'nrcan-canimage',
    name: 'Natural Resources Canada (CanImage, coarse)',
    // NRCan and the Open Government Portal list WMS services; the CanImage endpoint below is from memory of
    // the GeoGratis service and is unconfirmed. CanImage is resampled Landsat 7 (about 15 m), so it is only
    // useful for context at regional scale.
    url: 'https://maps.geogratis.gc.ca/wms/canimage_en',
    wms: { version: '1.3.0', layers: 'canimage', format: 'image/jpeg' },
    attribution: 'Contains information licensed under the Open Government Licence - Canada. Natural Resources Canada.',
    minZoom: 0,
    maxZoom: 12,
    enabled: false,
    verified: false,
    kind: 'imagery',
    licence: 'Open Government Licence - Canada (data); service availability unconfirmed.',
    usageNote: 'Landsat-scale imagery only: too coarse to place a lot. Check the service capabilities for the current endpoint and layer name.',
    sources: [
      'https://open.canada.ca/data/en/dataset/560351c7-061f-442f-9539-e38bb453ccbf',
      'https://natural-resources.canada.ca/science-data/science-research/geomatics/web-services',
    ],
  },
];

export const getBasemap = (id: string): Basemap | undefined => BASEMAPS.find((b) => b.id === id);

/** Basemaps the UI may offer straight away. */
export const enabledBasemaps = (): Basemap[] => BASEMAPS.filter((b) => b.enabled);

/** Is a user-supplied template usable: http(s), with {z}, {x} and {y} (or {-y}). */
export function validTemplate(t: string): string | null {
  if (!/^https:\/\//i.test(t.trim())) return 'The tile URL must start with https://';
  for (const k of ['{z}', '{x}']) if (!t.includes(k)) return `The tile URL needs ${k}.`;
  if (!t.includes('{y}') && !t.includes('{-y}')) return 'The tile URL needs {y}.';
  return null;
}
