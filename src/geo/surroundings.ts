/**
 * What stands round a site. In Ontario, streams, ponds, wetlands and the conservation authority come from the Province's open
 * data; the rest is from OpenStreetMap through the Overpass API: buildings, streets, transit stops, schools,
 * shops, water and parks. This file writes the request and reads the answer; it fetches nothing. OpenStreetMap is drawn
 * by volunteers, so a building may be missing or out of date, and its street classes are not the municipality's.
 */
import type { Pt } from '../geometry/index.ts';

export type StreetKind = 'arterial' | 'collector' | 'local' | 'lane' | 'path';
export interface NearBuilding { ring: Pt[]; use: 'house' | 'other'; /** Storeys, where mapped. */ storeys?: number }
export interface NearStreet { points: Pt[]; kind: StreetKind; name?: string }
export interface NearArea { ring: Pt[]; kind: 'water' | 'park' | 'wood' | 'school' | 'wetland' }
export interface NearStream { points: Pt[]; name?: string }
export interface NearPlace { at: Pt; kind: 'stop' | 'school' | 'shop'; name?: string }
export interface Surroundings { /** Day it was read (ISO). */ read: string; buildings: NearBuilding[]; streets: NearStreet[]; areas: NearArea[]; places: NearPlace[]; streams: NearStream[]; /** The conservation authority whose area holds the site. */ authority?: string }

export const SURROUNDINGS_SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'] as const;
export const SURROUNDINGS_CREDIT = '\u00a9 OpenStreetMap contributors';
export const ONTARIO_CREDIT = 'Contains information licensed under the Open Government Licence \u2013 Ontario';

/** Search settings, not standards: how far out buildings, and places worth walking to, are read (m). */
export const READ = { buildings: 400, places: 800 };
/** Footprints that can be a house where the map does not say (m2), and the like neighbours that make a row of them. Search settings. */
const HOUSE = { min: 45, max: 350, near: 60, others: 3 };

const M_PER_DEG = 111_320;
/** A box of south, west, north, east round lon/lat points, `out` metres larger. */
export function boxRound(lonLat: readonly Pt[], out: number): string {
  const ys = lonLat.map((p) => p.y), xs = lonLat.map((p) => p.x), dy = out / M_PER_DEG, dx = dy / Math.cos((Math.max(...ys) * Math.PI) / 180);
  return [Math.min(...ys) - dy, Math.min(...xs) - dx, Math.max(...ys) + dy, Math.max(...xs) + dx].map((v) => v.toFixed(5)).join(',');
}

/** The Overpass request for a site given in lon/lat. Only this box is sent: no plan, no name. */
export function surroundingsQuery(lonLat: readonly Pt[]): string {
  const near = boxRound(lonLat, READ.buildings), wide = boxRound(lonLat, READ.places);
  return `[out:json][timeout:25];(way[building](${near});relation[building](${near});way[highway](${near});way[natural~"^(water|wood)$"](${near});way[waterway~"^(river|stream|canal|ditch)$"](${near});way[leisure=park](${near});way[landuse=forest](${near});nwr[amenity=school](${wide});nwr[shop](${wide});node[highway=bus_stop](${wide});node[railway~"^(station|tram_stop|halt)$"](${wide}););out geom;`;
}

interface OsmElement { type: string; id: number; tags?: Record<string, string>; lat?: number; lon?: number; geometry?: { lat: number; lon: number }[]; members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[] }

const STREET: Record<string, StreetKind> = {
  motorway: 'arterial', trunk: 'arterial', primary: 'arterial', secondary: 'arterial', tertiary: 'collector', unclassified: 'local', residential: 'local', living_street: 'local',
  service: 'lane', footway: 'path', path: 'path', cycleway: 'path', pedestrian: 'path', steps: 'path',
};
const HOUSES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'residential']);
const area = (r: readonly Pt[]) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]!; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
const mid = (r: readonly Pt[]): Pt => ({ x: r.reduce((s, p) => s + p.x, 0) / r.length, y: r.reduce((s, p) => s + p.y, 0) / r.length });

/** Read the answer into the project's metres. `toLocal` gives null for a place it cannot turn. Anything malformed is left out. */
export function readSurroundings(json: unknown, toLocal: (lonLat: Pt) => Pt | null, read: string): Surroundings {
  const out: Surroundings = { read, buildings: [], streets: [], areas: [], places: [], streams: [] }, unsaid: NearBuilding[] = [];
  const line = (g: OsmElement['geometry']): Pt[] => (g ?? []).flatMap((p) => { const q = p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? toLocal({ x: p.lon, y: p.lat }) : null; return q ? [q] : []; });
  const closed = (g: OsmElement['geometry']): Pt[] | null => { const l = line(g), a = l[0], b = l.at(-1); return l.length > 3 && a && b && Math.hypot(a.x - b.x, a.y - b.y) < 0.01 ? l.slice(0, -1) : null; };
  const named = (t: Record<string, string>) => (t['name'] ? { name: t['name'] } : {});
  for (const e of Array.isArray((json as { elements?: unknown })?.elements) ? (json as { elements: OsmElement[] }).elements : []) {
    const t = e?.tags ?? {}, outers = (e?.members ?? []).filter((m) => m.role === 'outer').flatMap((m) => { const r = closed(m.geometry); return r ? [r] : []; });
    const ring = e?.type === 'way' ? closed(e.geometry) : null, rings = ring ? [ring] : outers;
    if (t['building']) {
      const n = Number(t['building:levels']), use = HOUSES.has(t['building']) ? 'house' : 'other';
      for (const r of rings) { const b: NearBuilding = { ring: r, use, ...(n > 0 ? { storeys: n } : {}) }; out.buildings.push(b); if (t['building'] === 'yes' && !t['shop'] && !t['amenity'] && !t['office']) unsaid.push(b); }
    } else if (t['highway'] && e.type === 'way') {
      // A street being built is read as the class it is being built to.
      const kind = STREET[(t['highway'] === 'construction' ? t['construction'] ?? 'residential' : t['highway']).replace(/_link$/, '')], points = line(e.geometry);
      if (kind && points.length > 1 && t['area'] !== 'yes') out.streets.push({ points, kind, ...named(t) });
    }
    if (t['waterway'] && e.type === 'way') { const points = line(e.geometry); if (points.length > 1) out.streams.push({ points, ...named(t) }); }
    const wet = t['natural'] === 'water' ? 'water' : t['leisure'] === 'park' ? 'park' : t['natural'] === 'wood' || t['landuse'] === 'forest' ? 'wood' : t['amenity'] === 'school' && !t['building'] ? 'school' : null;
    if (wet) for (const r of rings) out.areas.push({ ring: r, kind: wet });
    const kind = t['highway'] === 'bus_stop' || t['railway'] ? 'stop' : t['amenity'] === 'school' ? 'school' : t['shop'] ? 'shop' : null;
    const spot = kind ? (e.type === 'node' ? line([{ lat: e.lat!, lon: e.lon! }])[0] : rings[0] && mid(rings[0])) : undefined;
    if (kind && spot) out.places.push({ at: spot, kind, ...named(t) });
  }
  // Most maps say only "building". One the size of a house, among others like it, is read as a house.
  const like = [...out.buildings.filter((b) => b.use === 'house'), ...unsaid.filter((b) => { const a = area(b.ring); return a >= HOUSE.min && a <= HOUSE.max; })], at = like.map((b) => mid(b.ring));
  like.forEach((b, i) => { if (at.filter((q, k) => k !== i && Math.hypot(q.x - at[i]!.x, q.y - at[i]!.y) < HOUSE.near).length >= HOUSE.others) b.use = 'house'; });
  return out;
}

const ONTARIO = 'https://ws.lioservices.lrc.gov.on.ca/arcgis1071a/rest/services/LIO_OPEN_DATA';
/** The Province's open layers read round a site, and the extent of Ontario they cover (lon/lat). */
const LAYERS = [['stream', 'LIO_Open01/MapServer/26', 'OFFICIAL_NAME_LABEL'], ['water', 'LIO_Open01/MapServer/25', 'OFFICIAL_NAME_LABEL'], ['wetland', 'LIO_Open01/MapServer/15', 'WETLAND_TYPE'], ['authority', 'LIO_Open03/MapServer/11', 'LEGAL_NAME']] as const;
const EXTENT = { west: -95.2, east: -74.3, south: 41.6, north: 56.9 };
export type OntarioLayer = (typeof LAYERS)[number][0];

/** One address per layer to ask for the land round the site; none outside Ontario. Only a box is sent, or for the authority one point. */
export function ontarioRequests(lonLat: readonly Pt[]): { layer: OntarioLayer; url: string }[] {
  const c = mid(lonLat);
  if (c.x < EXTENT.west || c.x > EXTENT.east || c.y < EXTENT.south || c.y > EXTENT.north) return [];
  const [s, w, n, e] = boxRound(lonLat, READ.buildings).split(',');
  return LAYERS.map(([layer, path, field]) => ({ layer, url: `${ONTARIO}/${path}/query?${new URLSearchParams({
    ...(layer === 'authority' ? { geometry: `${c.x.toFixed(5)},${c.y.toFixed(5)}`, geometryType: 'esriGeometryPoint', returnGeometry: 'false' } : { geometry: [w, s, e, n].join(','), geometryType: 'esriGeometryEnvelope', returnGeometry: 'true' }),
    inSR: '4326', outSR: '4326', outFields: field, f: 'geojson' })}` }));
}

interface Feature { properties?: Record<string, unknown>; geometry?: { type: string; coordinates: unknown } | null }
/** Put the Province's answers in: its streams, ponds and wetlands take the place of the volunteers' where it has any. */
export function addOntario(s: Surroundings, answers: readonly { layer: OntarioLayer; json: unknown }[], toLocal: (lonLat: Pt) => Pt | null): Surroundings {
  const out = { ...s }, line = (l: unknown): Pt[] => (Array.isArray(l) ? l : []).flatMap((p) => { const q = Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? toLocal({ x: p[0], y: p[1] }) : null; return q ? [q] : []; });
  for (const { layer, json } of answers) {
    const found = (json as { features?: Feature[] } | null)?.features, features = Array.isArray(found) ? found : [], text = (f: Feature, k: string) => { const v = f?.properties?.[k]; return typeof v === 'string' && v ? v : null; };
    if (layer === 'authority') { const name = features[0] && text(features[0], 'LEGAL_NAME'); if (name) out.authority = name; continue; }
    if (layer === 'stream') {
      const streams = features.flatMap((f) => (f?.geometry?.type === 'LineString' ? [f.geometry.coordinates] : f?.geometry?.type === 'MultiLineString' ? (f.geometry.coordinates as unknown[]) : []).map((l) => ({ points: line(l), ...(text(f, 'OFFICIAL_NAME_LABEL') ? { name: text(f, 'OFFICIAL_NAME_LABEL')! } : {}) })).filter((x) => x.points.length > 1));
      if (streams.length) out.streams = streams;
      continue;
    }
    const kind = layer === 'water' ? 'water' as const : 'wetland' as const;
    const areas = features.flatMap((f) => (f?.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f?.geometry?.type === 'MultiPolygon' ? (f.geometry.coordinates as unknown[]) : []).map((p) => line((p as unknown[])[0]).slice(0, -1)).filter((r) => r.length > 2).map((ring) => ({ ring, kind })));
    if (areas.length) out.areas = [...out.areas.filter((a) => a.kind !== kind), ...areas];
  }
  return out;
}
