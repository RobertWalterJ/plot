/**
 * Shared finishing step for survey readers (DXF, CSV): applies the caller's
 * explicit vertical offset, drops sentinel elevations, and raises the
 * data-quality warnings from research/topographic-surveys.md section 6. Plot
 * never converts datums by itself and never certifies a survey: the seal,
 * surveyor and date are metadata.
 */
import { candidateCrsForBounds } from '../geo/crs.ts';
import { buildTin, elevationAt, longTriangles, type Tin } from './tin.ts';
import {
  IMPORT_HEURISTICS, type Pt3, type Survey, type SurveyBreakline, type SurveyContour, type SurveyOptions, type SurveyPoint,
  type SurveyStructure, type TerrainWarning,
} from './types.ts';

export interface RawSurvey {
  points: SurveyPoint[];
  breaklines: SurveyBreakline[];
  contours: SurveyContour[];
  structures: SurveyStructure[];
  /** Drawing text that may state a datum, benchmark, surveyor or date. */
  notes: string[];
  warnings: TerrainWarning[];
  layerRoles: Record<string, string>;
  excludedLayers: string[];
  counts: Record<string, number>;
  unitsFactor: number;
  unitsNote: string;
  /** False when the file does not state its units. */
  unitsStated: boolean;
}

const median = (a: number[]): number => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const MAX_WHERE = 5;
const at = (p: { x: number; y: number }) => ({ x: p.x, y: p.y });

export function detectDatum(notes: readonly string[]): { datum: string | null; names: string[]; assumed: boolean; benchmarkText: string[] } {
  const names = new Set<string>();
  let assumed = false;
  const benchmarkText: string[] = [];
  for (const raw of notes) {
    const t = raw.toUpperCase();
    if (/CGVD\s?-?2013/.test(t)) names.add('CGVD2013');
    if (/CGVD\s?-?28/.test(t)) names.add('CGVD28');
    if (/\bASSUMED\b|\bARBITRARY\b|\bLOCAL DATUM\b/.test(t)) assumed = true;
    if (/CGVD|GEODETIC|BENCH\s?MARK|\bTBM\b|\bGBM\b|\bDATUM\b/.test(t)) benchmarkText.push(raw.trim());
  }
  const list = [...names];
  return { datum: list.length === 1 ? list[0]! : null, names: list, assumed, benchmarkText: benchmarkText.slice(0, 10) };
}

export function finalizeSurvey(raw: RawSurvey, opts: SurveyOptions = {}): Survey {
  const warnings = [...raw.warnings];
  const offset = opts.verticalOffset ?? 0;
  const shift = (z: number) => z + offset;
  const H = IMPORT_HEURISTICS;

  // Sentinel elevations are "no data", not ground.
  const sentinel = new Set<number>(H.sentinelValues.filter((v) => v !== 0));
  const bad = raw.points.filter((p) => sentinel.has(p.z));
  let points = raw.points.filter((p) => !sentinel.has(p.z));
  if (bad.length) {
    warnings.push({ code: 'sentinel-elevations', severity: 'warn', count: bad.length, where: bad.slice(0, MAX_WHERE).map(at),
      message: `${bad.length} point(s) have an elevation that usually means "no data" (such as 999 or -9999). They were left out.` });
  }
  points = points.map((p) => ({ ...p, z: shift(p.z) }));
  const breaklines = raw.breaklines.map((b) => ({ ...b, vertices: b.vertices.map((v) => ({ ...v, z: shift(v.z) })) }));
  const contours = raw.contours.map((c) => ({ ...c, elevation: shift(c.elevation) }));
  const structures = raw.structures.map((s) => ({ ...s, rim: s.rim === undefined ? undefined : shift(s.rim), invert: s.invert === undefined ? undefined : shift(s.invert) }));

  // Datum: stated by the caller, found in drawing text, or unknown.
  const found = detectDatum(raw.notes);
  let datum = opts.datum ?? found.datum;
  if (found.names.length > 1) {
    datum = null;
    warnings.push({ code: 'datum-mixed', severity: 'blocking', message: `The drawing mentions more than one vertical datum (${found.names.join(', ')}). Confirm which applies before using the elevations.` });
  } else if (opts.datum && found.datum && opts.datum !== found.datum) {
    warnings.push({ code: 'datum-mixed', severity: 'blocking', message: `You stated ${opts.datum} but the drawing says ${found.datum}. Confirm which applies.` });
  }
  if (found.assumed) {
    warnings.push({ code: 'datum-assumed', severity: 'blocking', message: 'The drawing says its elevations are on an assumed or arbitrary datum. They cannot be related to sewers or other surveys until tied to a geodetic benchmark.' });
  }
  if (!datum && found.names.length === 0 && !found.assumed) {
    warnings.push({ code: 'no-datum', severity: 'warn', message: 'No vertical datum is stated. Toronto surveys are usually CGVD28 (pre-1978 adjustment), not CGVD2013. State it before relying on the elevations.' });
  }
  if (datum && opts.projectDatum && datum !== opts.projectDatum) {
    warnings.push({ code: 'datum-mismatch', severity: 'blocking', message: `The survey is on ${datum} but the project uses ${opts.projectDatum}. Plot does not convert between datums with a fixed number: supply a published grid conversion or the surveyor's offset as verticalOffset.` });
  }
  if (offset !== 0) {
    warnings.push({ code: 'offset-applied', severity: 'info', message: `A vertical offset of ${offset} m was added to every elevation, as you asked.` });
  }

  const zs = [...points.map((p) => p.z), ...breaklines.flatMap((b) => b.vertices.map((v) => v.z))];
  const medianZ = median(zs);
  if (zs.length) {
    const near100 = zs.filter((z) => z >= 99 && z <= 101).length / zs.length;
    if (near100 >= 0.9) {
      warnings.push({ code: 'assumed-benchmark', severity: 'blocking', message: 'Nearly every elevation lies between 99 and 101 m, which suggests an assumed benchmark of 100.00 rather than a geodetic datum.' });
    } else if (!datum && !found.assumed && Math.abs(medianZ - 100) <= 5) {
      warnings.push({ code: 'possible-assumed-datum', severity: 'warn', message: 'The median elevation is close to 100 m and no datum is stated: check it is not an assumed benchmark.' });
    }
    const range = opts.plausibleElevation === undefined ? { min: 70, max: 450 } : opts.plausibleElevation;
    if (range && (medianZ < range.min || medianZ > range.max)) {
      warnings.push({ code: 'implausible-elevation', severity: 'blocking', message: `The median elevation is ${medianZ.toFixed(2)} m, outside the plausible range ${range.min} to ${range.max} m for the site. This often means millimetres or feet, or a local datum.` });
    }
    if (medianZ > 10000) {
      warnings.push({ code: 'units-suspect', severity: 'blocking', message: 'Elevations are in the tens of thousands: the file may be in millimetres. Check the drawing units.' });
    }
  }
  if (!raw.unitsStated) {
    warnings.push({ code: 'units-unstated', severity: 'warn', message: 'The file does not state its units. Metres were assumed.' });
  }

  // Horizontal system.
  const xy = [...points, ...breaklines.flatMap((b) => b.vertices)];
  let horizontal: { kind: 'local' | 'projected'; candidates: string[] } = { kind: 'local', candidates: [] };
  if (xy.length) {
    const b = { minX: Math.min(...xy.map((p) => p.x)), maxX: Math.max(...xy.map((p) => p.x)), minY: Math.min(...xy.map((p) => p.y)), maxY: Math.max(...xy.map((p) => p.y)) };
    if (Math.max(Math.abs(b.minX), Math.abs(b.maxX), Math.abs(b.minY), Math.abs(b.maxY)) < 1e5) {
      warnings.push({ code: 'horizontal-local', severity: 'warn', message: 'Coordinates look like a local grid. Georeference the drawing by hand before overlaying open elevation data.' });
    } else {
      let candidates: string[] = [];
      try { candidates = candidateCrsForBounds(b).slice(0, 4).map((c) => c.id); } catch { /* unknown systems are fine */ }
      horizontal = { kind: 'projected', candidates };
      if (!candidates.length) warnings.push({ code: 'horizontal-unknown', severity: 'warn', message: 'The coordinates do not match a known Ontario projection. Choose the coordinate system by hand.' });
    }
    const w = b.maxX - b.minX, h = b.maxY - b.minY;
    if (Math.max(w, h) > 20000) {
      warnings.push({ code: 'extent-large', severity: 'warn', message: `The data span ${(Math.max(w, h) / 1000).toFixed(1)} km. Stray points or the wrong units are likely.` });
    }
  }

  // Stray points: far from the median position compared with the rest.
  if (points.length >= 10) {
    const mx = median(points.map((p) => p.x)), my = median(points.map((p) => p.y));
    const d = points.map((p) => Math.hypot(p.x - mx, p.y - my));
    const md = median(d);
    const stray = points.filter((_, i) => d[i]! > 10 * md && d[i]! > 100);
    if (stray.length) {
      warnings.push({ code: 'stray-points', severity: 'warn', count: stray.length, where: stray.slice(0, MAX_WHERE).map(at),
        message: `${stray.length} point(s) lie far from the rest of the survey (often an origin point or a stray label).` });
    }
  }

  // Spikes and contour disagreement need a surface of the spot heights.
  if (points.length >= 4) {
    try {
      const t = buildTin({ points });
      const nbr: number[][] = Array.from({ length: t.x.length }, () => []);
      for (let k = 0; k < t.triangles.length; k += 3) {
        const a = t.triangles[k]!, b = t.triangles[k + 1]!, c = t.triangles[k + 2]!;
        nbr[a]!.push(t.z[b]!, t.z[c]!); nbr[b]!.push(t.z[a]!, t.z[c]!); nbr[c]!.push(t.z[a]!, t.z[b]!);
      }
      const dev = Array.from(t.x, (_, i) => (nbr[i]!.length >= 6 ? Math.abs(t.z[i]! - median(nbr[i]!)) : 0));
      const mad = median(dev.filter((d) => d > 0).map((d) => d)) || 0;
      const limit = Math.max(H.spikeMinDelta, 8 * 1.4826 * mad);
      const spikes: { x: number; y: number }[] = [];
      dev.forEach((d, i) => { if (d > limit) spikes.push({ x: t.x[i]!, y: t.y[i]! }); });
      if (spikes.length) {
        warnings.push({ code: 'spikes', severity: 'warn', count: spikes.length, where: spikes.slice(0, MAX_WHERE),
          message: `${spikes.length} spot height(s) differ from their neighbours by more than ${limit.toFixed(2)} m. Check for typing errors.` });
      }
      if (contours.length) {
        let off = 0;
        const where: { x: number; y: number }[] = [];
        for (const c of contours) for (const v of c.vertices) {
          const z = elevationAt(t, v.x, v.y);
          if (!Number.isNaN(z) && Math.abs(z - c.elevation) > H.contourDisagreement) { off++; if (where.length < MAX_WHERE) where.push(at(v)); }
        }
        if (off) warnings.push({ code: 'contours-disagree', severity: 'warn', count: off, where, message: `${off} contour vertices differ from the spot-height surface by more than ${H.contourDisagreement} m.` });
      }
    } catch { /* too few or collinear points: nothing to compare */ }
  }

  const provenance = points.length === 0 && breaklines.length === 0 && contours.length > 0 ? 'contours-only' : 'survey';
  if (provenance === 'contours-only') {
    warnings.push({ code: 'contours-only', severity: 'warn', message: 'The surface comes from contours only, with no spot heights. It is planning-level, not for grading design.' });
  } else if (points.length > 0 && breaklines.length === 0) {
    warnings.push({ code: 'no-breaklines', severity: 'info', message: 'There are spot heights but no breaklines (curbs, swales, tops of bank). Curbs and swales will be smoothed over.' });
  }
  if (raw.excludedLayers.length) {
    warnings.push({ code: 'proposed-layers', severity: 'info', message: `Layers that look like proposed or design work were left out: ${raw.excludedLayers.join(', ')}.` });
  }
  if (opts.sealed === undefined) {
    warnings.push({ code: 'seal-unknown', severity: 'info', message: 'Whether the survey is sealed is not recorded. Municipalities want a current survey sealed by an Ontario Land Surveyor or the responsible engineer. Plot does not certify it.' });
  } else if (!opts.sealed) {
    warnings.push({ code: 'not-sealed', severity: 'warn', message: 'The survey is recorded as not sealed.' });
  }
  if (opts.surveyDate && opts.today) {
    const days = (Date.parse(opts.today) - Date.parse(opts.surveyDate)) / 86400000;
    if (Number.isFinite(days) && days > H.staleDays) {
      warnings.push({ code: 'survey-stale', severity: 'warn', message: `The survey is about ${Math.round(days / 30)} months old. Municipalities usually want a current survey.` });
    }
  }

  return {
    points, breaklines, contours, structures,
    metadata: {
      datum: datum ?? null, benchmarkText: found.benchmarkText, verticalOffsetApplied: offset, unitsFactor: raw.unitsFactor, unitsNote: raw.unitsNote,
      horizontal, sealed: opts.sealed ?? null, surveyor: opts.surveyor ?? null, surveyDate: opts.surveyDate ?? null,
      provenance, planningOnly: provenance !== 'survey', layerRoles: raw.layerRoles, excludedLayers: raw.excludedLayers,
      counts: { ...raw.counts, points: points.length, breaklines: breaklines.length, contours: contours.length, structures: structures.length },
    },
    warnings,
  };
}

export interface SurveyTinOptions {
  /** 'auto' uses contours only when there are no spot heights. */
  useContours?: 'auto' | 'always' | 'never';
  maxEdge?: number;
}

/** Build the existing-ground TIN from a survey: spot heights and breaklines, contours as a fallback or on request. */
export function surveyToTin(s: Survey, opts: SurveyTinOptions = {}) {
  const mode = opts.useContours ?? 'auto';
  const useContours = mode === 'always' || (mode === 'auto' && s.points.length === 0);
  const lines: Pt3[][] = s.breaklines.map((b) => b.vertices);
  const pts: Pt3[] = [...s.points];
  if (useContours) {
    for (const c of s.contours) {
      const line = c.vertices.map((v) => ({ x: v.x, y: v.y, z: c.elevation }));
      if (line.length >= 2) lines.push(line);
    }
  }
  const tin = buildTin({ points: pts, breaklines: lines }, { maxEdge: opts.maxEdge });
  const warnings = [...tin.warnings];
  const gaps = gapWarning(tin);
  if (gaps) warnings.push(gaps);
  return { tin, warnings, usedContours: useContours, planningOnly: s.metadata.planningOnly };
}

function gapWarning(tin: Tin): TerrainWarning | null {
  const { count, where } = longTriangles(tin, IMPORT_HEURISTICS.gapDistance);
  return count
    ? { code: 'coverage-gap', severity: 'warn', count, where, message: `${count} triangle(s) have an edge longer than ${IMPORT_HEURISTICS.gapDistance} m: the survey has gaps there, or the hull edge is untrimmed.` }
    : null;
}
