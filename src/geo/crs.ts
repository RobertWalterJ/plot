// Uses proj4 (proj4js, MIT). Credited in NOTICE.
/**
 * Coordinate reference systems.
 *
 * A small registry of the systems an Ontario site or subdivision is likely to
 * arrive in, built on proj4 (MIT). Internal geometry is always projected
 * metres; geographic systems are only used to talk to maps and GIS files.
 *
 * Codes and parameters were checked against the PROJ 9.8 EPSG database
 * (the same data as epsg.io):
 *   EPSG:26915 to 26918  NAD83 / UTM zone 15N to 18N
 *   EPSG:2958, 2959      NAD83(CSRS) / UTM zone 17N, 18N
 *   EPSG:3159, 3160      NAD83(CSRS) / UTM zone 15N, 16N
 *   EPSG:32188 to 32193  NAD83 / MTM zone 8 to 13
 *   EPSG:2950 to 2952    NAD83(CSRS) / MTM zone 8 to 10
 *   EPSG:2019            NAD27(76) / MTM zone 10 (historic City of Toronto data)
 *   EPSG:2952            NAD83(CSRS) / MTM zone 10 (current City of Toronto data)
 * Note the Ontario MTM zones are not a regular 3 degree series after zone 11:
 * EPSG gives zone 12 a central meridian of 81 W and zone 13 one of 84 W.
 *
 * Datum shifts. NAD83, NAD83(CSRS) and WGS 84 differ by about a metre or less
 * in Ontario. Here they are treated as one datum (no shift), so a lon/lat from
 * a web map and a NAD83 coordinate agree to that tolerance. NAD27(76) is
 * different: the real shift is a grid (NTv2) that proj4 cannot apply here, so
 * a three-parameter mean shift is used and the entry is flagged approximate.
 */
import proj4 from 'proj4';
import type { Pt } from '../geometry/index.ts';

export type CrsKind = 'geographic' | 'projected' | 'local';

export interface CrsDef {
  /** Registry key, e.g. "EPSG:26917", or "LOCAL", or "WKT:<hash>" for a custom system. */
  id: string;
  epsg: number | null;
  name: string;
  kind: CrsKind;
  /** proj4 definition (or WKT for custom systems); null for local. */
  proj4: string | null;
  /** OGC WKT 1 with AUTHORITY nodes, for GeoPackage and .prj; null for local. */
  wkt: string | null;
  /** Horizontal accuracy caveat, when the definition is approximate. */
  approximate?: string;
  /** For UTM and MTM zones. */
  zone?: { type: 'UTM' | 'MTM'; number: number; centralMeridian: number; k0: number };
  /** Lower-case alphanumeric alternative names (ESRI style) used when matching a .prj. */
  aliases?: string[];
}

export const LOCAL_CRS_ID = 'LOCAL';

interface Geog { name: string; epsg: number; datum: string; datumEpsg: number; spheroid: string; spheroidEpsg: number; a: number; invf: number; ellps: string; towgs84?: string }

const GRS80 = { spheroid: 'GRS 1980', spheroidEpsg: 7019, a: 6378137, invf: 298.257222101, ellps: 'GRS80' };
const NAD83: Geog = { name: 'NAD83', epsg: 4269, datum: 'North_American_Datum_1983', datumEpsg: 6269, ...GRS80, towgs84: '0,0,0' };
const CSRS: Geog = { name: 'NAD83(CSRS)', epsg: 4617, datum: 'NAD83_Canadian_Spatial_Reference_System', datumEpsg: 6140, ...GRS80, towgs84: '0,0,0' };
const NAD27_76: Geog = {
  name: 'NAD27(76)', epsg: 4608, datum: 'North_American_Datum_1927_1976', datumEpsg: 6608,
  spheroid: 'Clarke 1866', spheroidEpsg: 7008, a: 6378206.4, invf: 294.978698213898, ellps: 'clrk66',
  // Mean NAD27 to WGS 84 shift for Canada. Metre-level only; the survey-grade shift is an NTv2 grid.
  towgs84: '-10,158,187',
};

const GEOG_UNIT = 'UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]]';
const num = (n: number) => String(Number(n.toPrecision(15)));

function geogcs(g: Geog): string {
  return `GEOGCS["${g.name}",DATUM["${g.datum}",SPHEROID["${g.spheroid}",${num(g.a)},${num(g.invf)},AUTHORITY["EPSG","${g.spheroidEpsg}"]],AUTHORITY["EPSG","${g.datumEpsg}"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],${GEOG_UNIT},AUTHORITY["EPSG","${g.epsg}"]]`;
}

function tmercWkt(name: string, epsg: number, g: Geog, lon0: number, k0: number, x0: number): string {
  return `PROJCS["${name}",${geogcs(g)},PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",${num(lon0)}],PARAMETER["scale_factor",${num(k0)}],PARAMETER["false_easting",${num(x0)}],PARAMETER["false_northing",0],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","${epsg}"]]`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function tmerc(epsg: number, name: string, g: Geog, type: 'UTM' | 'MTM', number: number, lon0: number, k0: number, x0: number, aliases: string[]): CrsDef {
  const p4 = `+proj=tmerc +lat_0=0 +lon_0=${lon0} +k=${k0} +x_0=${x0} +y_0=0 +ellps=${g.ellps} +towgs84=${g.towgs84 ?? '0,0,0'} +units=m +no_defs`;
  const def: CrsDef = {
    id: `EPSG:${epsg}`, epsg, name, kind: 'projected', proj4: p4, wkt: tmercWkt(name, epsg, g, lon0, k0, x0),
    zone: { type, number, centralMeridian: lon0, k0 }, aliases: aliases.map(norm),
  };
  if (g === NAD27_76) def.approximate = 'Datum shift is a mean three-parameter value (about 1 to 3 m error in Ontario). Use the NTv2 grid in survey software for exact work.';
  return def;
}

const utm = (epsg: number, g: Geog, gname: string, zone: number, esri: string) =>
  tmerc(epsg, `${gname} / UTM zone ${zone}N`, g, 'UTM', zone, 6 * zone - 183, 0.9996, 500000, [`${esri}_UTM_Zone_${zone}N`]);

const mtm = (epsg: number, g: Geog, gname: string, zone: number, cm: number, esri: string) =>
  tmerc(epsg, `${gname} / MTM zone ${zone}`, g, 'MTM', zone, cm, 0.9999, 304800, [`${esri}_MTM_${zone}`, `${esri}_MTM_Zone_${zone}`]);

const WGS84_GEOG = 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],' + GEOG_UNIT + ',AUTHORITY["EPSG","4326"]]';

const defs: CrsDef[] = [
  { id: 'EPSG:4326', epsg: 4326, name: 'WGS 84', kind: 'geographic', proj4: '+proj=longlat +datum=WGS84 +no_defs', wkt: WGS84_GEOG, aliases: ['gcswgs1984', 'wgs84'] },
  {
    id: 'EPSG:3857', epsg: 3857, name: 'WGS 84 / Pseudo-Mercator', kind: 'projected',
    proj4: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs',
    wkt: `PROJCS["WGS 84 / Pseudo-Mercator",${WGS84_GEOG},PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"],AUTHORITY["EPSG","3857"]]`,
    aliases: ['wgs1984webmercatorauxiliarysphere', 'wgs84pseudomercator'],
  },
];

// NAD83 / UTM zones 7N to 22N (EPSG 26907 to 26922) cover Canada; 15 to 18 are the Ontario ones.
for (let z = 7; z <= 22; z++) defs.push(utm(26900 + z, NAD83, 'NAD83', z, 'NAD_1983'));
defs.push(utm(3159, CSRS, 'NAD83(CSRS)', 15, 'NAD_1983_CSRS'), utm(3160, CSRS, 'NAD83(CSRS)', 16, 'NAD_1983_CSRS'));
defs.push(utm(2958, CSRS, 'NAD83(CSRS)', 17, 'NAD_1983_CSRS'), utm(2959, CSRS, 'NAD83(CSRS)', 18, 'NAD_1983_CSRS'));

// Ontario MTM zones 8 to 13: central meridians as given by EPSG.
const MTM_CM: Record<number, number> = { 8: -73.5, 9: -76.5, 10: -79.5, 11: -82.5, 12: -81, 13: -84 };
const NAD83_MTM: Record<number, number> = { 8: 32188, 9: 32189, 10: 32190, 11: 32191, 12: 32192, 13: 32193 };
for (const z of [8, 9, 10, 11, 12, 13]) defs.push(mtm(NAD83_MTM[z]!, NAD83, 'NAD83', z, MTM_CM[z]!, 'NAD_1983'));
defs.push(mtm(2950, CSRS, 'NAD83(CSRS)', 8, -73.5, 'NAD_1983_CSRS'), mtm(2951, CSRS, 'NAD83(CSRS)', 9, -76.5, 'NAD_1983_CSRS'), mtm(2952, CSRS, 'NAD83(CSRS)', 10, -79.5, 'NAD_1983_CSRS'));
defs.push(mtm(2019, NAD27_76, 'NAD27(76)', 10, -79.5, 'NAD_1927_1976'));

defs.push({ id: LOCAL_CRS_ID, epsg: null, name: 'Local (unreferenced)', kind: 'local', proj4: null, wkt: null });

const registry = new Map<string, CrsDef>(defs.map((d) => [d.id, d]));
const custom = new Map<string, CrsDef>();

/** Accepts "EPSG:26917", "epsg:26917", 26917, "26917", or "LOCAL". */
export function normaliseCrsId(id: string | number): string {
  const s = String(id).trim();
  if (/^local$/i.test(s)) return LOCAL_CRS_ID;
  const m = /^(?:epsg:)?(\d+)$/i.exec(s);
  if (m) return `EPSG:${m[1]}`;
  return s;
}

export function findCrs(id: string | number): CrsDef | undefined {
  const k = normaliseCrsId(id);
  return registry.get(k) ?? custom.get(k);
}

export function getCrs(id: string | number): CrsDef {
  const d = findCrs(id);
  if (!d) throw new Error(`Unknown coordinate system "${id}".`);
  return d;
}

/** Every built-in system, local last. Custom systems from imported files are not listed. */
export function listCrs(): CrsDef[] {
  return [...registry.values()];
}

/** The systems offered first in a picker: Ontario UTM and MTM, plus Web Mercator and WGS 84. */
export function commonCrs(): CrsDef[] {
  const ids = [26917, 26918, 26916, 26915, 2958, 2959, 32190, 2952, 2019, 32189, 32191, 4326, 3857];
  return [...ids.map((n) => getCrs(n)), getCrs(LOCAL_CRS_ID)];
}

export const isGeographic = (id: string | number) => getCrs(id).kind === 'geographic';

/** Internal geometry must be projected metres: throws a plain message for a geographic system. */
export function assertProjected(id: string | number): CrsDef {
  const d = getCrs(id);
  if (d.kind === 'geographic') {
    throw new Error(`${d.name} uses degrees. Choose a projected coordinate system (for example a UTM or MTM zone) so lengths and areas are in metres.`);
  }
  return d;
}

// ---- transforms -------------------------------------------------------------------------------

type Conv = { forward: (p: [number, number]) => [number, number] };
const converters = new Map<string, Conv>();

function converter(from: CrsDef, to: CrsDef): Conv {
  if (!from.proj4 || !to.proj4) throw new Error('A local (unreferenced) project has no map position. Choose a coordinate system or place it on the map first.');
  const key = `${from.id}>${to.id}`;
  let c = converters.get(key);
  if (!c) { c = proj4(from.proj4, to.proj4) as unknown as Conv; converters.set(key, c); }
  return c;
}

/** Transform between two systems. For a geographic system x is longitude and y latitude, in degrees. */
export function transformPoint(from: string | number, to: string | number, p: Pt): Pt {
  const a = getCrs(from), b = getCrs(to);
  if (a.id === b.id) return { x: p.x, y: p.y };
  const [x, y] = converter(a, b).forward([p.x, p.y]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`Point ${p.x}, ${p.y} cannot be converted from ${a.name} to ${b.name}.`);
  return { x, y };
}

export const transformPoints = (from: string | number, to: string | number, ps: readonly Pt[]): Pt[] => ps.map((p) => transformPoint(from, to, p));

/** Longitude and latitude (x, y in degrees) of a point in a system. */
export const toWgs84 = (crs: string | number, p: Pt): Pt => transformPoint(crs, 'EPSG:4326', p);
export const fromWgs84 = (crs: string | number, lonLat: Pt): Pt => transformPoint('EPSG:4326', crs, lonLat);

// ---- reading .prj and WKT ------------------------------------------------------------------------

export interface WktMatch {
  def: CrsDef;
  /** How the system was identified. */
  via: 'authority' | 'name' | 'parameters' | 'custom';
}

interface ProjParams { projName?: string; long0?: number; k0?: number; x0?: number; y0?: number; lat0?: number; a?: number; datumCode?: string }

function parseParams(wkt: string): ProjParams {
  const P = (proj4 as unknown as { Proj: new (d: string) => ProjParams }).Proj;
  return new P(wkt);
}

const near = (a: number | undefined, b: number, tol = 1e-9) => a !== undefined && Math.abs(a - b) <= tol;

/**
 * Identify a system from WKT (a .prj or a GeoPackage definition). Order: the
 * outermost EPSG AUTHORITY code, then the name (EPSG or ESRI spelling), then
 * the projection parameters. Anything else that proj4 can read becomes a
 * custom system, registered under a "WKT:" id so it can be used and exported.
 * Returns null if the text is not a coordinate system proj4 understands.
 */
export function crsFromWkt(wkt: string): WktMatch | null {
  const text = wkt.trim();
  if (!text) return null;
  const auth = /AUTHORITY\["EPSG","(\d+)"\]\s*\]\s*$/.exec(text) ?? /ID\["EPSG",(\d+)\]\s*\]\s*$/.exec(text);
  if (auth) {
    const d = findCrs(`EPSG:${auth[1]}`);
    if (d) return { def: d, via: 'authority' };
  }
  const nameM = /^(?:PROJCS|PROJCRS|GEOGCS|GEOGCRS)\["([^"]+)"/.exec(text);
  if (nameM) {
    const n = norm(nameM[1]!);
    for (const d of registry.values()) {
      if (norm(d.name) === n || d.aliases?.includes(n)) return { def: d, via: 'name' };
    }
  }
  let pp: ProjParams;
  try { pp = parseParams(text); } catch { return null; }
  if (!pp.projName) return null;
  if (/^(tmerc|utm|transverse_mercator)$/i.test(pp.projName)) {
    const deg = (r: number | undefined) => (r === undefined ? NaN : (r * 180) / Math.PI);
    const hits = [...registry.values()].filter((d) => {
      if (!d.zone) return false;
      const clarke = d.proj4!.includes('clrk66');
      const sameEllipsoid = pp.a !== undefined && Math.abs(pp.a - (clarke ? 6378206.4 : 6378137)) < 1;
      return sameEllipsoid && near(deg(pp.long0), d.zone.centralMeridian, 1e-7) && near(pp.k0, d.zone.k0, 1e-9)
        && near(pp.x0, d.zone.type === 'UTM' ? 500000 : 304800, 1e-6) && near(pp.y0 ?? 0, 0, 1e-6) && near(pp.lat0 ?? 0, 0, 1e-9);
    });
    if (hits.length) {
      const csrs = /csrs/i.test(text);
      const pick = hits.find((d) => /CSRS/.test(d.name) === csrs) ?? hits[0]!;
      return { def: pick, via: 'parameters' };
    }
  }
  if (/^(merc|mercator\w*)$/i.test(pp.projName) && near(pp.a, 6378137, 1e-3) && /pseudo|auxiliary|web/i.test(text)) return { def: getCrs(3857), via: 'parameters' };
  if (/^longlat$/i.test(pp.projName)) {
    if (/WGS[_ ]?(19)?84/i.test(text)) return { def: getCrs(4326), via: 'parameters' };
  }
  const id = `WKT:${hash(text)}`;
  const existing = custom.get(id);
  if (existing) return { def: existing, via: 'custom' };
  const kind: CrsKind = /^longlat$/i.test(pp.projName) ? 'geographic' : 'projected';
  const def: CrsDef = { id, epsg: null, name: nameM?.[1] ?? 'Custom coordinate system', kind, proj4: text, wkt: text };
  custom.set(id, def);
  return { def, via: 'custom' };
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ---- suggestions and scale ----------------------------------------------------------------------

export interface CrsSuggestion { id: string; name: string; reason: string }

/** UTM zone number for a longitude. */
export const utmZoneFor = (lon: number) => Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));

/**
 * Systems worth offering for a longitude and latitude. Registry zones only
 * (NAD83 UTM 7N to 22N, Ontario MTM 8 to 13); the first is the usual choice.
 */
export function suggestCrs(lon: number, lat: number): CrsSuggestion[] {
  const out: CrsSuggestion[] = [];
  const z = utmZoneFor(lon);
  const mtmHit = [...registry.values()]
    .filter((d) => d.zone?.type === 'MTM' && /CSRS/.test(d.name) === false && Math.abs(lon - d.zone.centralMeridian) <= 1.5)
    .sort((a, b) => Math.abs(lon - a.zone!.centralMeridian) - Math.abs(lon - b.zone!.centralMeridian))[0];
  const inOntario = lat >= 41.5 && lat <= 57 && lon >= -95.5 && lon <= -74;
  const utmDef = findCrs(26900 + z);
  const csrsUtm = [...registry.values()].find((d) => d.zone?.type === 'UTM' && d.zone.number === z && /CSRS/.test(d.name));
  const csrsMtm = mtmHit && [...registry.values()].find((d) => d.zone?.type === 'MTM' && d.zone.number === mtmHit.zone!.number && /CSRS/.test(d.name));
  if (utmDef) out.push({ id: utmDef.id, name: utmDef.name, reason: `UTM zone ${z}N covers longitude ${lon.toFixed(2)}` });
  if (csrsUtm) out.push({ id: csrsUtm.id, name: csrsUtm.name, reason: 'Same zone on the current Canadian reference frame' });
  if (mtmHit && inOntario) {
    out.push({ id: (csrsMtm ?? mtmHit).id, name: (csrsMtm ?? mtmHit).name, reason: `MTM zone ${mtmHit.zone!.number} (central meridian ${mtmHit.zone!.centralMeridian}), used by many Ontario municipalities` });
  }
  if (inOntario && lon < -78.2 && lon > -80.8 && lat > 43 && lat < 44.4 && !out.some((s) => s.id === 'EPSG:2952')) {
    out.push({ id: 'EPSG:2952', name: getCrs(2952).name, reason: 'Greater Toronto Area municipal data' });
  }
  return out;
}

/**
 * Grid scale factor at a point: projected distance divided by ground (ellipsoid)
 * distance for a short east-west step. UTM is 0.9996 at the central meridian
 * and about 1.0004 at the zone edge; MTM stays within about 0.9999 to 1.0001.
 */
export function gridScaleFactor(crs: string | number, lon: number, lat: number): number {
  const d = assertProjected(crs);
  const step = 0.0005;
  const a = transformPoint('EPSG:4326', d.id, { x: lon - step, y: lat });
  const b = transformPoint('EPSG:4326', d.id, { x: lon + step, y: lat });
  const grid = Math.hypot(b.x - a.x, b.y - a.y);
  const A = 6378137, E2 = 0.00669438002290342;
  const phi = (lat * Math.PI) / 180;
  const N = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const ground = N * Math.cos(phi) * ((2 * step * Math.PI) / 180);
  return grid / ground;
}

/** A sentence for the UI: how far grid distances sit from ground distances here. */
export function scaleFactorNote(crs: string | number, lon: number, lat: number): string {
  const d = getCrs(crs);
  if (d.kind !== 'projected') return `${d.name} has no grid scale factor.`;
  const k = gridScaleFactor(crs, lon, lat);
  const ppm = (k - 1) * 1e6;
  const sign = ppm >= 0 ? '+' : '-';
  return `In ${d.name} the grid scale factor here is ${k.toFixed(6)} (${sign}${Math.abs(ppm).toFixed(0)} ppm): a 100 m ground distance measures ${(100 * k).toFixed(4)} m on the grid. Survey plans usually quote ground distances, so small differences from this tool are expected.`;
}

// ---- project georeference --------------------------------------------------------------------

/**
 * Where a project sits on the earth. `crs` is the projected system the
 * project's coordinates are in. For a sketch drawn in local metres, `transform`
 * is a similarity (rotate, scale, translate) that places it: crs = origin +
 * scale * R(rotation) * local, with rotation in radians, counter-clockwise.
 * Without `transform` the local coordinates are the CRS coordinates already.
 */
export interface ProjectGeoref {
  crs: string;
  transform?: { origin: Pt; rotation: number; scale: number };
}

export const localGeoref = (): ProjectGeoref => ({ crs: LOCAL_CRS_ID });

export function localToCrs(g: ProjectGeoref, p: Pt): Pt {
  const t = g.transform;
  if (!t) return { x: p.x, y: p.y };
  const c = Math.cos(t.rotation) * t.scale, s = Math.sin(t.rotation) * t.scale;
  return { x: t.origin.x + c * p.x - s * p.y, y: t.origin.y + s * p.x + c * p.y };
}

export function crsToLocal(g: ProjectGeoref, p: Pt): Pt {
  const t = g.transform;
  if (!t) return { x: p.x, y: p.y };
  const c = Math.cos(t.rotation) / t.scale, s = Math.sin(t.rotation) / t.scale;
  const dx = p.x - t.origin.x, dy = p.y - t.origin.y;
  return { x: c * dx + s * dy, y: -s * dx + c * dy };
}

/** Is the project placed on the earth (so a basemap can be drawn)? */
export const isGeoreferenced = (g: ProjectGeoref) => { const d = findCrs(g.crs); return !!d && d.kind === 'projected'; };

/** Validate a georef and return a plain message, or null if fine. */
export function georefProblem(g: ProjectGeoref): string | null {
  const d = findCrs(g.crs);
  if (!d) return `Unknown coordinate system "${g.crs}".`;
  if (d.kind === 'geographic') return `${d.name} uses degrees. Choose a projected coordinate system so lengths and areas are in metres.`;
  if (d.kind === 'local' && g.transform) return 'Choose a coordinate system to place a local sketch on a map.';
  if (g.transform && !(g.transform.scale > 0 && Number.isFinite(g.transform.scale) && Number.isFinite(g.transform.rotation))) return 'The placement scale must be positive.';
  return null;
}

/** Project (local metres) to longitude and latitude, or null if the project is unreferenced. */
export function localToLonLat(g: ProjectGeoref, p: Pt): Pt | null {
  if (!isGeoreferenced(g)) return null;
  return toWgs84(g.crs, localToCrs(g, p));
}

export function lonLatToLocal(g: ProjectGeoref, lonLat: Pt): Pt | null {
  if (!isGeoreferenced(g)) return null;
  return crsToLocal(g, fromWgs84(g.crs, lonLat));
}

// ---- guessing a system from coordinates -------------------------------------------------------

export interface CrsCandidate { id: string; name: string; /** Degrees from the zone's central meridian: smaller is more likely. */ offCentre: number; lon: number; lat: number }

/**
 * Systems in which a bounding box of plain coordinates lands in Ontario
 * (longitude -96 to -74, latitude 41 to 57) and inside a zone's useful width
 * (UTM 3.2 degrees either side of the central meridian, MTM 1.7). A DXF has
 * no system stamped on it, so this narrows the picker; several can fit, and
 * the person must choose. Most likely first (closest to a central meridian, ties toward south-central Ontario).
 */
export function candidateCrsForBounds(b: { minX: number; minY: number; maxX: number; maxY: number }): CrsCandidate[] {
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const out: CrsCandidate[] = [];
  for (const d of registry.values()) {
    if (!d.zone) continue;
    let ll: Pt;
    try { ll = toWgs84(d.id, { x: cx, y: cy }); } catch { continue; }
    if (!(ll.y >= 41 && ll.y <= 57 && ll.x >= -96 && ll.x <= -74)) continue;
    const off = Math.abs(ll.x - d.zone.centralMeridian);
    if (off > (d.zone.type === 'UTM' ? 3.2 : 1.7)) continue;
    out.push({ id: d.id, name: d.name, offCentre: off, lon: ll.x, lat: ll.y });
  }
  const pri = (id: string) => { const d = getCrs(id); return d.zone!.type === 'UTM' ? (/CSRS/.test(d.name) ? 1 : 0) : d.approximate ? 4 : /CSRS/.test(d.name) ? 3 : 2; };
  // Zones are often equally plausible (the same easting repeats in every zone). Break near ties toward
  // south-central Ontario, where most sites are: a small pull of 0.02 degrees per degree of distance from 80 W.
  const key = (c: CrsCandidate) => c.offCentre + 0.02 * Math.abs(c.lon + 80);
  return out.sort((a, c) => key(a) - key(c) || pri(a.id) - pri(c.id));
}
