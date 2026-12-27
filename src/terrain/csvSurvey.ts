/**
 * Read survey points from a delimited text file: point number, northing,
 * easting, elevation, description (PNEZD) and the common variants. Feature
 * codes in the description column become breaklines (Toronto-style numeric
 * codes with line connectivity, or letter codes such as TC and EP) or
 * structures (CB, MH, FFE), which are kept out of the terrain.
 */
import { pointCodeMeaning } from '../survey/patterns.ts';
import { finalizeSurvey, type RawSurvey } from './surveyChecks.ts';
import type { Survey, SurveyBreakline, SurveyOptions, SurveyPoint, SurveyStructure, TerrainWarning } from './types.ts';

export type CsvColumns = 'PNEZD' | 'PENZD' | 'PXYZD' | 'XYZ' | 'XYZD' | 'NEZD' | 'ENZD';

export interface CsvSurveyOptions extends SurveyOptions {
  /** Column order. Default PNEZD (northing before easting), the survey convention. */
  columns?: CsvColumns;
  /** Metres per file unit (1 for metres). */
  unitsFactor?: number;
  /**
   * What each feature code means. Numeric codes need this (the City's list is
   * not public). Letter codes below are recognised without it.
   */
  legend?: Record<string, 'breakline' | 'structure' | 'ignore' | 'point'>;
  /** Join consecutive points that share a breakline letter code into a line. Default true. */
  connectRuns?: boolean;
}

const LETTER_BREAKLINE: Record<string, string> = {
  TC: 'curb', BC: 'curb', EP: 'edge-of-pavement', GUTTER: 'curb', CURB: 'curb', TOB: 'top-of-bank', TOS: 'slope', TOE: 'slope', SWALE: 'swale', DITCH: 'swale', TW: 'wall', BW: 'wall',
};
const STRUCTURE_CODES = new Set(['CB', 'MH', 'HYD', 'UP', 'TREE', 'INV', 'FFE', 'TFW', 'VALVE', 'TG']);

const COLS: Record<CsvColumns, string> = { PNEZD: 'pnezd', PENZD: 'penzd', PXYZD: 'pxyzd', XYZ: 'xyz', XYZD: 'xyzd', NEZD: 'nezd', ENZD: 'enzd' };

/** The column a header names. Only plain names: anything else leaves the usual order to stand. */
const NAMED: Record<string, string> = {
  p: 'p', pt: 'p', pnt: 'p', point: 'p', id: 'p', no: 'p', number: 'p', pointnumber: 'p', pointno: 'p', pointid: 'p', x: 'x', e: 'x', east: 'x', easting: 'x', y: 'y', n: 'y', north: 'y', northing: 'y',
  z: 'z', el: 'z', elev: 'z', elevation: 'z', height: 'z', level: 'z', d: 'd', desc: 'd', description: 'd', code: 'd',
};
/** The order a header row gives, where it names an x, a y and a height once each. */
function orderOf(cells: readonly string[]): string[] | null {
  const got = cells.map((c) => NAMED[c.toLowerCase().replace(/\(.*\)|[^a-z]/g, '')] ?? '');
  return ['x', 'y', 'z'].every((k) => got.filter((g) => g === k).length === 1) ? got : null;
}

export function readPnezdCsv(text: string, opts: CsvSurveyOptions = {}): Survey {
  let order: readonly string[] = [...COLS[opts.columns ?? 'PNEZD']];
  const k = opts.unitsFactor ?? 1;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const warnings: TerrainWarning[] = [];
  const points: SurveyPoint[] = [];
  const breaklines: SurveyBreakline[] = [];
  const structures: SurveyStructure[] = [];
  let bad = 0;
  const badWhere: { x: number; y: number }[] = [];
  const delim = lines.length && lines[0]!.includes(',') ? ',' : lines.length && lines[0]!.includes('\t') ? '\t' : /\s+/;
  let breakId = 0;
  let run: { code: string; kind: string; pts: { x: number; y: number; z: number }[]; lastNo: number } | null = null;
  const numbered = new Map<string, { x: number; y: number; z: number }[]>();
  const flush = () => {
    if (run && run.pts.length >= 2) breaklines.push({ id: `B${++breakId}`, kind: run.kind, vertices: run.pts });
    run = null;
  };
  let rowNo = 0;
  for (const line of lines) {
    const cells = line.split(delim as string | RegExp).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (rowNo === 0 && cells.slice(0, 4).some((c) => /[A-Za-z]/.test(c) && !/^[-+\d.]+$/.test(c)) && order.length >= 3) {
      // A header row. The columns it names are the columns, unless the person gave the order.
      if (!opts.columns) order = orderOf(cells) ?? order;
      rowNo++;
      continue;
    }
    rowNo++;
    let x = NaN, y = NaN, z = NaN, no = '', code = '';
    let ci = 0;
    for (const f of order) {
      const v = cells[ci++] ?? '';
      if (f === 'p') no = v;
      else if (f === 'x' || f === 'e') x = Number(v) * k;
      else if (f === 'y' || f === 'n') y = Number(v) * k;
      else if (f === 'z') z = Number(v) * k;
      else if (f === 'd') code = (ci >= order.length ? cells.slice(ci - 1).join(' ') : v).trim();
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      bad++;
      if (badWhere.length < 5 && Number.isFinite(x) && Number.isFinite(y)) badWhere.push({ x, y });
      continue;
    }
    const upper = code.toUpperCase();
    const letter = /^[A-Z]+/.exec(upper)?.[0] ?? '';
    const numeric = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(code);
    // HP and LP on a topographic survey are poles (features), not high and low points of a grading plan.
    const pole = pointCodeMeaning(letter, 'topo');
    const role = opts.legend?.[numeric ? numeric[1]! : upper] ?? opts.legend?.[letter]
      ?? (pole || STRUCTURE_CODES.has(letter) ? 'structure' : LETTER_BREAKLINE[letter] ? 'breakline' : 'point');
    if (role === 'ignore') continue;
    if (role === 'structure') {
      flush();
      structures.push({ id: no || `S${structures.length + 1}`, kind: pole?.meaning ?? (letter || 'structure'), x, y, rim: z, code });
      continue;
    }
    points.push({ x, y, z, id: no || undefined, code: code || undefined, source: 'csv', confidence: 'high' });
    if (role === 'breakline') {
      if (numeric && numeric[2] !== undefined) {
        // feature.line[.control]: points with the same feature and line id form one line; control code 1 starts it.
        const id = `${numeric[1]}.${numeric[2]}`;
        if (numeric[3] === '1' || !numbered.has(id)) numbered.set(id, []);
        numbered.get(id)!.push({ x, y, z });
      } else if (opts.connectRuns !== false && letter) {
        const kind = LETTER_BREAKLINE[letter] ?? 'breakline';
        const n = Number(no);
        if (run && run.code === letter && (Number.isNaN(n) || n === run.lastNo + 1)) { run.pts.push({ x, y, z }); run.lastNo = n; }
        else { flush(); run = { code: letter, kind, pts: [{ x, y, z }], lastNo: n }; }
      }
    } else flush();
  }
  flush();
  for (const [id, pts] of numbered) if (pts.length >= 2) breaklines.push({ id: `B${++breakId}`, kind: `feature ${id}`, vertices: pts });
  if (bad) warnings.push({ code: 'bad-rows', severity: 'warn', count: bad, where: badWhere, message: `${bad} row(s) could not be read as coordinates and an elevation, and were skipped. Check the column order.` });
  const raw: RawSurvey = {
    points, breaklines, contours: [], structures, notes: [], warnings, layerRoles: {}, excludedLayers: [],
    counts: { rows: lines.length }, unitsFactor: k, unitsNote: k === 1 ? 'CSV values read as metres.' : `CSV values multiplied by ${k} to give metres.`, unitsStated: opts.unitsFactor !== undefined,
  };
  return finalizeSurvey(raw, opts);
}
