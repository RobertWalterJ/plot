/**
 * Existing ground in the project: the imported survey (or DEM) as plain data,
 * the layer role table, and the user's datum, offset and units. Everything
 * here is pure so a Web Worker can build the surface from it.
 *
 * What is stored is what the file said. The user's choices (layer roles,
 * units, a vertical offset, a horizontal shift that places the survey on the
 * site) are applied when the surface is built, so they can change without
 * reading the file again. Plot never converts a vertical datum with a fixed
 * number: the offset is whatever the user types.
 */
import type { Pt, Ring } from '../geometry/index.ts';
import {
  guessLayerRole, readDxfSurvey, readGeoTiffDem, readPnezdCsv, surveyToTin, type Grid, type Survey, type SurveyBreakline, type SurveyContour,
  type SurveyPoint, type Tin, type TerrainWarning,
} from '../terrain/index.ts';

export type GroundRole = 'contour' | 'spot' | 'breakline' | 'ignore';
export const GROUND_ROLES: readonly { id: GroundRole; label: string }[] = [
  { id: 'spot', label: 'Spot heights' },
  { id: 'contour', label: 'Contours' },
  { id: 'breakline', label: 'Breaklines' },
  { id: 'ignore', label: 'Ignore' },
];

export type FileUnits = 'm' | 'ft' | 'usft';
/** Metres per file unit. These are the definitions of the units, not planning standards. */
export const UNIT_FACTORS: Record<FileUnits, number> = { m: 1, ft: 0.3048, usft: 1200 / 3937 };
export const UNIT_LABELS: Record<FileUnits, string> = { m: 'Metres', ft: 'Feet (international)', usft: 'US survey feet' };

export interface GroundDem { x0: number; y0: number; cell: number; nx: number; ny: number; z: number[] }

export interface Ground {
  fileName: string;
  format: 'dxf' | 'csv' | 'geotiff';
  /** The survey as read (file coordinates and heights). Null for a DEM. */
  survey: Survey | null;
  dem: GroundDem | null;
  /** The vertical datum the person records for this project. Free text; never converted. */
  datum: string;
  /** The datum the file itself names, when it names exactly one. */
  datumInFile: string | null;
  /** Added to every elevation. Zero unless the person typed one from a published or surveyor-stated offset. */
  verticalOffset: number;
  /** What the file's coordinates and heights are in, when the file does not say. */
  fileUnits: FileUnits;
  /** Added to every x and y after the units factor: places the survey on the site. */
  shift: Pt;
  roles: Record<string, GroundRole>;
}

export const SEVERITY_ORDER = { blocking: 0, warn: 1, info: 2 } as const;
export const bySeverity = (a: TerrainWarning, b: TerrainWarning) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The role a layer starts with: what it holds first, then what its name suggests. */
export function autoRole(layer: string, c: { points: number; breaklines: number; contours: number }): GroundRole {
  const guess = guessLayerRole(layer);
  if (guess === 'proposed' || guess === 'boundary' || guess === 'building' || guess === 'tree' || guess === 'structure') return 'ignore';
  if (guess === 'contour' && c.contours + c.breaklines > 0) return 'contour';
  if (guess === 'breakline' && c.breaklines + c.contours > 0) return 'breakline';
  if (c.points > 0) return 'spot';
  if (c.contours >= c.breaklines && c.contours > 0) return 'contour';
  if (c.breaklines > 0) return 'breakline';
  return 'ignore';
}

export interface LayerRow { layer: string; points: number; breaklines: number; contours: number; role: GroundRole }

/** The layers of a survey with what each holds and the role it has now. */
export function layerTable(g: Ground): LayerRow[] {
  if (!g.survey) return [];
  const rows = new Map<string, LayerRow>();
  const row = (layer: string) => rows.get(layer) ?? rows.set(layer, { layer, points: 0, breaklines: 0, contours: 0, role: 'spot' }).get(layer)!;
  for (const p of g.survey.points) row(p.layer ?? 'Points').points++;
  for (const b of g.survey.breaklines) row(b.layer ?? b.kind).breaklines++;
  for (const c of g.survey.contours) row(c.layer ?? 'Contours').contours++;
  for (const r of rows.values()) r.role = g.roles[r.layer] ?? autoRole(r.layer, r);
  return [...rows.values()].sort((a, b) => a.layer.localeCompare(b.layer));
}

const roleOf = (g: Ground, layer: string, counts: { points: number; breaklines: number; contours: number }): GroundRole => g.roles[layer] ?? autoRole(layer, counts);

/** Apply the role table, units, offset and shift: the survey as the surface will see it, in project metres. */
export function groundSurvey(g: Ground): Survey | null {
  const s = g.survey;
  if (!s) return null;
  const k = UNIT_FACTORS[g.fileUnits];
  const tx = (x: number) => x * k + g.shift.x, ty = (y: number) => y * k + g.shift.y, tz = (z: number) => z * k + g.verticalOffset;
  const table = new Map(layerTable(g).map((r) => [r.layer, r.role]));
  const role = (layer: string) => table.get(layer) ?? 'spot';
  const points: SurveyPoint[] = [];
  const breaklines: SurveyBreakline[] = [];
  const contours: SurveyContour[] = [];
  for (const p of s.points) if (role(p.layer ?? 'Points') !== 'ignore') points.push({ ...p, x: tx(p.x), y: ty(p.y), z: tz(p.z) });
  for (const b of s.breaklines) {
    const r = role(b.layer ?? b.kind);
    if (r === 'ignore') continue;
    const vs = b.vertices.map((v) => ({ x: tx(v.x), y: ty(v.y), z: tz(v.z) }));
    if (r === 'spot') for (const v of vs) points.push({ ...v, source: 'breakline', layer: b.layer ?? b.kind, confidence: 'medium' });
    else if (r === 'contour') contours.push({ elevation: vs.reduce((a, v) => a + v.z, 0) / vs.length, vertices: vs.map((v) => ({ x: v.x, y: v.y })), layer: b.layer });
    else breaklines.push({ ...b, vertices: vs });
  }
  for (const c of s.contours) {
    const r = role(c.layer ?? 'Contours');
    if (r === 'ignore') continue;
    const vs = c.vertices.map((v) => ({ x: tx(v.x), y: ty(v.y) }));
    const z = tz(c.elevation);
    if (r === 'spot') for (const v of vs) points.push({ ...v, z, source: 'contour', layer: c.layer, confidence: 'low' });
    else if (r === 'breakline') breaklines.push({ id: `C${breaklines.length + 1}`, kind: 'breakline', layer: c.layer, vertices: vs.map((v) => ({ ...v, z })) });
    else contours.push({ ...c, elevation: z, vertices: vs });
  }
  const provenance = points.length > 0 ? 'survey' : 'contours-only';
  return {
    ...s, points, breaklines, contours,
    structures: s.structures.map((q) => ({ ...q, x: tx(q.x), y: ty(q.y), rim: q.rim === undefined ? undefined : tz(q.rim), invert: q.invert === undefined ? undefined : tz(q.invert) })),
    metadata: { ...s.metadata, provenance, planningOnly: provenance !== 'survey', verticalOffsetApplied: g.verticalOffset },
  };
}

/** The DEM as a grid in project metres. */
export function groundDemGrid(g: Ground): Grid | null {
  if (!g.dem) return null;
  const k = UNIT_FACTORS[g.fileUnits], d = g.dem;
  return { x0: d.x0 * k + g.shift.x, y0: d.y0 * k + g.shift.y, cell: d.cell * k, nx: d.nx, ny: d.ny, z: Float64Array.from(d.z as (number | null)[], (v) => (v === null || Number.isNaN(v) ? NaN : v * k + g.verticalOffset)) };
}

/** Checks on the person's own entries: datum, offset, units. Never changes a number. */
export function groundWarnings(g: Ground): TerrainWarning[] {
  const out: TerrainWarning[] = [];
  if (!g.datum.trim()) {
    out.push({ code: 'datum-unrecorded', severity: 'warn', message: g.datumInFile
      ? `The file names ${g.datumInFile}. Record the vertical datum for this project so it travels with the numbers.`
      : 'No vertical datum is recorded. Elevations are used as given. Record the datum from the survey.' });
  } else if (g.datumInFile && g.datum.trim().toUpperCase() !== g.datumInFile.toUpperCase()) {
    out.push({ code: 'datum-differs', severity: 'warn', message: `The file names ${g.datumInFile} but ${g.datum.trim()} is recorded. Plot does not convert between datums. Type an offset only if the surveyor or a published conversion gives one.` });
  }
  if (g.verticalOffset !== 0) {
    out.push({ code: 'offset-applied', severity: 'info', message: `${g.verticalOffset > 0 ? '+' : ''}${g.verticalOffset} m was added to every elevation, as typed. Plot does not check it.` });
  }
  if (g.fileUnits !== 'm' && !g.survey?.metadata.unitsNote.includes('converted')) {
    out.push({ code: 'units-declared', severity: 'info', message: `Coordinates and heights were read as ${UNIT_LABELS[g.fileUnits].toLowerCase()} and converted to metres.` });
  }
  if (g.shift.x !== 0 || g.shift.y !== 0) {
    out.push({ code: 'survey-shifted', severity: 'info', message: `The survey was moved ${r3(g.shift.x)} m east and ${r3(g.shift.y)} m north to sit on the site. Edit the shift under More if it is wrong.` });
  }
  if (g.dem) out.push({ code: 'dem-planning-only', severity: 'warn', message: 'A DEM is planning-level ground. Grading from it is a screening, not a design.' });
  return out;
}

export interface GroundSurface {
  existing: Tin | Grid;
  planningOnly: boolean;
  /** Survey, surface, datum and units findings together, worst first. */
  warnings: TerrainWarning[];
  counts: { points: number; breaklines: number; contours: number };
}

/** Build the existing-ground surface, or null when there is nothing to build it from. */
export function groundSurface(g: Ground): GroundSurface | null {
  const warnings: TerrainWarning[] = [...groundWarnings(g)];
  if (g.dem) {
    const grid = groundDemGrid(g)!;
    return { existing: grid, planningOnly: true, warnings: warnings.sort(bySeverity), counts: { points: 0, breaklines: 0, contours: 0 } };
  }
  const s = groundSurvey(g);
  if (!s) return null;
  warnings.push(...s.warnings);
  if (s.points.length === 0 && s.contours.length === 0 && s.breaklines.length === 0) {
    warnings.push({ code: 'no-ground', severity: 'blocking', message: 'Every layer is set to Ignore, so there is no ground to build a surface from.' });
    return { existing: emptyTin(), planningOnly: true, warnings: warnings.sort(bySeverity), counts: { points: 0, breaklines: 0, contours: 0 } };
  }
  if (s.points.length > 0 && s.points.length < 3 && s.breaklines.length === 0) {
    warnings.push({ code: 'too-few-points', severity: 'blocking', message: `Only ${s.points.length} spot height(s) were found. A surface needs at least three.` });
  }
  let built;
  try { built = surveyToTin(s); } catch (e) {
    warnings.push({ code: 'surface-failed', severity: 'blocking', message: e instanceof Error ? e.message : 'The surface could not be built.' });
    return { existing: emptyTin(), planningOnly: true, warnings: warnings.sort(bySeverity), counts: { points: s.points.length, breaklines: s.breaklines.length, contours: s.contours.length } };
  }
  warnings.push(...built.warnings.filter((w) => !s.warnings.some((x) => x.code === w.code && x.message === w.message)));
  if (built.usedContours) warnings.push({ code: 'contours-only', severity: 'warn', message: 'The surface is built from contour lines alone. It is planning-level: contours cannot show swales, curbs or small rises.' });
  return { existing: built.tin, planningOnly: built.planningOnly, warnings: warnings.sort(bySeverity), counts: { points: s.points.length, breaklines: s.breaklines.length, contours: s.contours.length } };
}

function emptyTin(): Tin {
  return { x: new Float64Array(0), y: new Float64Array(0), z: new Float64Array(0), triangles: new Uint32Array(0), hull: new Uint32Array(0), bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, constraints: [], warnings: [] };
}

export const hasSurface = (s: GroundSurface | null): s is GroundSurface => !!s && (('triangles' in s.existing) ? s.existing.triangles.length >= 3 : true);

/** Where the ground sits, in project metres (after units and shift), or null when it has no extent. */
export function groundBounds(g: Ground): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const k = UNIT_FACTORS[g.fileUnits];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; };
  if (g.dem) {
    const d = g.dem;
    add(d.x0 - d.cell / 2, d.y0 - d.cell / 2); add(d.x0 + (d.nx - 0.5) * d.cell, d.y0 + (d.ny - 0.5) * d.cell);
  } else if (g.survey) {
    const s = g.survey;
    for (const p of s.points) add(p.x, p.y);
    for (const b of s.breaklines) for (const v of b.vertices) add(v.x, v.y);
    for (const c of s.contours) for (const v of c.vertices) add(v.x, v.y);
  }
  if (!Number.isFinite(minX)) return null;
  return { minX: minX * k + g.shift.x, minY: minY * k + g.shift.y, maxX: maxX * k + g.shift.x, maxY: maxY * k + g.shift.y };
}

const bboxOf = (r: Ring) => ({ minX: Math.min(...r.map((p) => p.x)), maxX: Math.max(...r.map((p) => p.x)), minY: Math.min(...r.map((p) => p.y)), maxY: Math.max(...r.map((p) => p.y)) });

/**
 * Where to put a survey so it sits on the site. A survey that already covers
 * the site stays put. With a site elsewhere (survey coordinates are usually
 * far from a local sketch) its centre goes to the site's centre. With no site
 * yet, its south-west corner goes to the origin, where a sample or a drawn
 * site usually starts.
 */
export function placeOnSite(bounds: { minX: number; minY: number; maxX: number; maxY: number }, boundary: Ring): Pt {
  if (boundary.length < 3) return { x: -bounds.minX, y: -bounds.minY };
  const s = bboxOf(boundary);
  const ox = Math.min(bounds.maxX, s.maxX) - Math.max(bounds.minX, s.minX), oy = Math.min(bounds.maxY, s.maxY) - Math.max(bounds.minY, s.minY);
  const cover = ox > 0 && oy > 0 ? (ox * oy) / ((s.maxX - s.minX) * (s.maxY - s.minY) || 1) : 0;
  if (cover >= 0.5) return { x: 0, y: 0 };
  return { x: (s.minX + s.maxX) / 2 - (bounds.minX + bounds.maxX) / 2, y: (s.minY + s.maxY) / 2 - (bounds.minY + bounds.maxY) / 2 };
}

const maxDemCells = 160_000;

/** Thin a DEM by averaging blocks until it has at most `max` cells (keeps the project file small). */
export function thinGrid(g: Grid, max = maxDemCells): Grid {
  const f = Math.max(1, Math.ceil(Math.sqrt((g.nx * g.ny) / max)));
  if (f === 1) return g;
  const nx = Math.ceil(g.nx / f), ny = Math.ceil(g.ny / f);
  const z = new Float64Array(nx * ny).fill(NaN);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let sum = 0, n = 0;
    for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) {
      const ii = i * f + a, jj = j * f + b;
      if (ii >= g.nx || jj >= g.ny) continue;
      const v = g.z[jj * g.nx + ii]!;
      if (!Number.isNaN(v)) { sum += v; n++; }
    }
    if (n) z[j * nx + i] = sum / n;
  }
  return { x0: g.x0 + ((f - 1) / 2) * g.cell, y0: g.y0 + ((f - 1) / 2) * g.cell, cell: g.cell * f, nx, ny, z };
}

function compactSurvey(s: Survey, format: 'dxf' | 'csv'): Survey {
  const p = (v: { x: number; y: number }) => ({ x: r3(v.x), y: r3(v.y) });
  return {
    ...s,
    points: s.points.map((q) => ({ ...q, x: r3(q.x), y: r3(q.y), z: r3(q.z), layer: q.layer ?? (format === 'csv' ? (q.code?.trim().split(/\s+/)[0] || 'Points') : 'Points') })),
    breaklines: s.breaklines.map((b) => ({ ...b, layer: b.layer ?? (format === 'csv' ? b.kind : undefined), vertices: b.vertices.map((v) => ({ ...p(v), z: r3(v.z) })) })),
    contours: s.contours.map((c) => ({ ...c, elevation: r3(c.elevation), vertices: c.vertices.map(p) })),
    structures: s.structures.map((q) => ({ ...q, x: r3(q.x), y: r3(q.y) })),
  };
}

export class GroundImportError extends Error {}

export const groundFormat = (name: string): Ground['format'] | null =>
  /\.dxf$/i.test(name) ? 'dxf' : /\.(csv|txt|pnezd|xyz)$/i.test(name) ? 'csv' : /\.tiff?$/i.test(name) ? 'geotiff' : null;

/** Read a topographic file into a Ground, placed on the site. Throws GroundImportError with a plain message. */
export async function importGround(fileName: string, bytes: Uint8Array, boundary: Ring = []): Promise<Ground> {
  const format = groundFormat(fileName);
  if (!format) throw new GroundImportError('Topo files can be DXF, CSV (PNEZD) or GeoTIFF.');
  const base: Omit<Ground, 'survey' | 'dem'> = { fileName, format, datum: '', datumInFile: null, verticalOffset: 0, fileUnits: 'm', shift: { x: 0, y: 0 }, roles: {} };
  try {
    if (format === 'geotiff') {
      const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const r = await readGeoTiffDem(copy);
      const grid = thinGrid(r.grid);
      const dem: GroundDem = { x0: r3(grid.x0), y0: r3(grid.y0), cell: grid.cell, nx: grid.nx, ny: grid.ny, z: Array.from(grid.z, (v) => (Number.isNaN(v) ? NaN : r3(v))) };
      const g: Ground = { ...base, survey: null, dem };
      const b = groundBounds(g);
      return { ...g, shift: b ? placeOnSite(b, boundary) : { x: 0, y: 0 } };
    }
    const text = new TextDecoder().decode(bytes);
    const raw = format === 'dxf' ? readDxfSurvey(text) : readPnezdCsv(text);
    const survey = compactSurvey(raw, format);
    const g: Ground = { ...base, survey, dem: null, datumInFile: survey.metadata.datum, datum: survey.metadata.datum ?? '' };
    g.roles = Object.fromEntries(layerTable(g).map((r) => [r.layer, r.role]));
    const b = groundBounds(g);
    return { ...g, shift: b ? placeOnSite(b, boundary) : { x: 0, y: 0 } };
  } catch (e) {
    if (e instanceof GroundImportError) throw e;
    throw new GroundImportError(e instanceof Error && e.message ? e.message : 'This file could not be read.');
  }
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** A saved ground, or null when it is missing or not the right shape. Never throws. */
export function sanitiseGround(raw: unknown): Ground | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Partial<Ground>;
  if (g.format !== 'dxf' && g.format !== 'csv' && g.format !== 'geotiff') return null;
  const survey = g.survey && typeof g.survey === 'object' && Array.isArray(g.survey.points) && Array.isArray(g.survey.breaklines) && Array.isArray(g.survey.contours) && g.survey.metadata ? g.survey : null;
  const d = g.dem as Partial<GroundDem> | null | undefined;
  const dem = d && finite(d.x0) && finite(d.y0) && finite(d.cell) && d.cell > 0 && Number.isInteger(d.nx) && Number.isInteger(d.ny) && Array.isArray(d.z) && d.z.length === d.nx! * d.ny! ? (d as GroundDem) : null;
  if (!survey && !dem) return null;
  const units = g.fileUnits === 'ft' || g.fileUnits === 'usft' ? g.fileUnits : 'm';
  const roleOk = (r: unknown): r is GroundRole => r === 'spot' || r === 'contour' || r === 'breakline' || r === 'ignore';
  return {
    fileName: typeof g.fileName === 'string' ? g.fileName : 'topo',
    format: g.format,
    survey: survey as Survey | null,
    dem: survey ? null : dem,
    datum: typeof g.datum === 'string' ? g.datum : '',
    datumInFile: typeof g.datumInFile === 'string' ? g.datumInFile : null,
    verticalOffset: finite(g.verticalOffset) ? g.verticalOffset : 0,
    fileUnits: units,
    shift: g.shift && finite(g.shift.x) && finite(g.shift.y) ? { x: g.shift.x, y: g.shift.y } : { x: 0, y: 0 },
    roles: Object.fromEntries(Object.entries(g.roles ?? {}).filter(([, v]) => roleOk(v))) as Record<string, GroundRole>,
  };
}
