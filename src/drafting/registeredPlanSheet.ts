/**
 * Registered-plan-style sheet (M-plan appearance), labelled prominently
 * "Illustrative only: not a plan of survey and not for registration".
 * It reproduces the layout and conventions of an Ontario plan of
 * subdivision (research/ontario-plans-of-subdivision-and-survey.md, 4 and 8.3)
 * so the output can be reviewed in that form. It is NOT registrable: it has no
 * survey, no certificates, no monuments and no approvals, only placeholders.
 *
 * Illustrative only, and never to be filled in by the tool: the surveyor's
 * certificate, the owner's certificate (except the one confirmed dedication
 * sentence, quoted verbatim), the approval authority certificate, the AOLS
 * plan submission form number, the plan number, the registration certificate,
 * monuments, PINs, the coordinate system and the scale factor.
 *
 * Overridable defaults ([ASSUMPTION], [VERIFY] or practice; the exported
 * REGISTERED_PLAN_DEFAULTS holds them):
 * - sheet size: the smallest rectangle (multiples of 10 mm) that fits, inside
 *   the regulation limits (not more than 915 x 1500 mm, not less than
 *   216 x 356 mm; O. Reg. 43/96 s. 9(1)); the scale starts at 1:500 and steps
 *   up through standard scales until the sheet is within the limits.
 * - 15 mm margin line (s. 71(1)) and the 110 mm high x 160 mm wide blank
 *   registration space at the upper right (s. 81, Part XIII). Whether the box
 *   applies to hard copy is [VERIFY]; it is drawn here.
 * - black on white only: every layer is ACI 7 (STYLE_REGISTERED.monochrome).
 * - bearings are grid azimuths computed from the drawing coordinates in the
 *   northward quadrant form N 72°15'30" E, seconds to the nearest second
 *   (survey practice rounds to 5 or 10 seconds as input data); the plan says
 *   they are computed from the drawing geometry and not surveyed.
 * - distances to 0.01 m; lot areas in square metres to 0.01 m2 inside the lot,
 *   block areas in hectares to four decimals [ASSUMPTION; the report allows
 *   m2 or ha as appropriate]. The area table is optional.
 * - bearings go once per run of collinear limits, distances on every limit
 *   [PRACTICE]; curves are numbered C1, C2 and listed in a table.
 * - text heights and line weights: STYLE_REGISTERED [ASSUMPTION].
 * - lots and blocks are numbered consecutively, blocks continuing the lot
 *   sequence (O. Reg. 43/96 s. 10); no use text (s. 11).
 * - monuments are listed by letters only and none is drawn, because Plot has no
 *   survey. On a plan of survey a solid square with a short tick from each side
 *   is a monument found, and an open one a monument planted.
 * - Toronto-style "FINAL APPROVAL CERTIFICATE" wording for the approval
 *   authority placeholder: off unless `toronto`.
 * - division numbers for the LRO come from the input; the names table is from
 *   O. Reg. 549/20 and 550/20 as quoted in the report.
 */
import { isSliver } from '../principles/slivers.ts';
import { drawLanes, type PlanLane } from './lanes.ts';
import { bounds, pointInPolygon, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { LotResult } from '../generators/lots/index.ts';
import { blockPurpose } from './draftPlanSheet.ts';
import type { MidblockResult } from '../principles/midblock.ts';
import { coordArea, ringAreaLocal, ringCentroidLocal, textWidth, type Drawing } from './drawing.ts';
import { azimuthDeg, formatDistance, formatQuadrant, placeAlong, distance, readableRotation, DEFAULT_SECONDS_STEP } from './cogo.ts';
import type { LayerOverrides } from './layers.ts';
import { drawLotLabels } from './lotKit.ts';
import { LabelRoom, boxesMeet, streetLabels, textBox } from './labelRoom.ts';
import { groupStraight, ringRuns, runKey, type Run } from './linework.ts';
import { detectArcs } from './curves.ts';
import {
  Legend, METRIC_NOTE, Paper, boxedBlock, labelValueBlock, longAxisRotation, paragraphs, plotSizeNote, th,
} from './sheetKit.ts';
import { finishPlain } from './plainSheet.ts';
import { Sheet, addNorthArrow, addScaleBar, addTable } from './sheet.ts';
import { STYLE_REGISTERED, styledLayers, withStyle, type SheetStyle } from './styles.ts';
import { placeholderStreetName, segsOf } from './subdivisionPlan.ts';
import type { LegalDescription } from './draftPlanSheet.ts';

/** O. Reg. 43/96 s. 9(1) limits (mm). */
export const SHEET_LIMITS = { maxShort: 915, maxLong: 1500, minShort: 216, minLong: 356 } as const;
/** O. Reg. 43/96 s. 81: blank space for the certificate of registration (mm). */
export const REGISTRATION_BOX = { w: 160, h: 110 } as const;
export const PLAN_BANNER = 'ILLUSTRATIVE ONLY: NOT A PLAN OF SURVEY AND NOT FOR REGISTRATION';
export const DEDICATION_SENTENCE = 'The streets and street widenings and lanes are dedicated as public highways.';
/** Standard scales the sheet steps through to stay inside the size limits. */
export const REGISTERED_SCALES = [250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000] as const;

/** Land registry division numbers (O. Reg. 549/20 and 550/20, as quoted in the research report). */
export const LRO_DIVISIONS: Record<string, string> = {
  '66': 'Toronto', '65': 'York Region', '43': 'Peel', '20': 'Halton', '40': 'Durham', '62': 'Wentworth (Hamilton)',
  '4': 'Ottawa-Carleton', '51': 'Simcoe', '58': 'Waterloo', '33': 'Middlesex', '30': 'Niagara North', '59': 'Niagara South',
};

export const REGISTERED_PLAN_DEFAULTS = {
  scale: 500,
  marginMm: 15,
  columnMm: 160,
  secondsStep: DEFAULT_SECONDS_STEP,
  areaLabels: 'inline' as 'inline' | 'table' | 'none',
  toronto: false,
  monumentCodes: [
    ['CP', 'CONCRETE PIN'], ['CC', 'CUT CROSS'], ['IB', 'IRON BAR'], ['PB', 'PLASTIC BAR'], ['RB', 'ROCK BAR'], ['RPL', 'ROCK PLUG'],
    ['RP', 'ROCK POST'], ['SSIB', 'SHORT STANDARD IRON BAR'], ['SIB', 'STANDARD IRON BAR'],
  ] as const,
} as const;

export interface RegisteredPlanSheetInput {
  site: Polygon;
  roads: RoadResult;
  lots: LotResult;
  walkways?: MidblockResult['walkways'];
  lanes?: readonly PlanLane[];
  openSpace?: Polygon[];
  legal?: LegalDescription & { localMunicipality?: string };
  /** Land registry division number, e.g. 66; the plan number box reads "PLAN 66M-____". */
  lroDivision?: number | string;
  crs?: { label: string; gridScaleFactor?: number };
  title?: { firm?: string; date?: string };
  /** Lines for the notes block: survey and title constraints the person chose to ignore (SPEC section 21). */
  surveyNotes?: string[];
  areaLabels?: 'inline' | 'table' | 'none';
  toronto?: boolean;
  scale?: number;
  /** The drawing alone, without the frame, registration box, tables and certificates. */
  plain?: boolean;
  layerMap?: LayerOverrides;
  style?: SheetStyle;
  secondsStep?: number;
  /**
   * Label park, walkway and other blocks by purpose, with area, so a reviewer can check block sizes from the plan
   * (default true). A registered plan normally carries no use text (O. Reg. 43/96 s. 11 [VERIFY]); the Ottawa Terms
   * of Reference list the block purposes, so this is an option.
   */
  purposeLabels?: boolean;
  /** Purpose by block number (school, stormwater, hydro corridor and so on); overrides the defaults PARK and WALKWAY. */
  blockPurposes?: Record<number, string>;
}

export interface LimitEntry {
  key: string;
  kind: 'straight' | 'curve';
  a: Pt;
  b: Pt;
  distance: string;
  /** Group bearing for straight limits, chord bearing for curves. */
  bearing: string;
  /** Whether the bearing is printed on this very limit (once per collinear group). */
  bearingHere: boolean;
  curveId?: string;
  source: 'boundary' | 'unit';
}

export interface RegisteredPlanInfo {
  sheetMm: { w: number; h: number };
  scale: number;
  withinLimits: boolean;
  /** Null on a plain plan. */
  registrationBox: { x0: number; y0: number; x1: number; y1: number } | null;
  limits: LimitEntry[];
  curves: { id: string; radius: number; arc: number; chord: number; chordBearing: string }[];
  numbering: { lots: number; blocks: { number: number; area: number }[] };
  planNumber: string;
  legend: string[];
  /** The legend itself, to draw elsewhere. */
  key: Legend;
}

const fmt2 = (v: number) => v.toFixed(2);

function withinLimits(W: number, H: number): boolean {
  const lo = Math.min(W, H), hi = Math.max(W, H);
  return lo <= SHEET_LIMITS.maxShort && hi <= SHEET_LIMITS.maxLong && lo >= SHEET_LIMITS.minShort && hi >= SHEET_LIMITS.minLong;
}

interface RingSrc { ring: Ring; source: 'boundary' | 'unit' }

/** Distinct limits of every ring, with the side that is outside the unit they came from. */
interface StreetArc { centre: Pt; radius: number; width: number }

/**
 * Frontage curves are cut from street limits, which are the centreline arc offset by half the right-of-way. A chain of a few
 * vertices fits a circle only to within coordinate rounding, so a curve whose vertices lie on a known street arc (or its offsets)
 * takes that arc's radius instead of the noisy fit.
 */
function snapToStreets(fit: NonNullable<Run['fit']>, pts: Pt[], arcs: readonly StreetArc[]): NonNullable<Run['fit']> {
  for (const a of arcs) {
    // Concentric with a street arc: every vertex the same distance from its centre, whatever the offset (limit, rear line).
    const dist = pts.map((p) => distance(a.centre, p));
    const spread = Math.max(...dist) - Math.min(...dist);
    if (spread > 2 * SNAP_TOL) continue;
    const r = dist.reduce((x, y) => x + y, 0) / dist.length;
    const chord = distance(pts[0]!, pts[pts.length - 1]!);
    const delta = 2 * Math.asin(Math.min(1, chord / (2 * r)));
    return { ...fit, centre: a.centre, radius: r, delta: (delta * 180) / Math.PI, arcLength: r * delta, chordLength: chord, maxDeviation: spread / 2 };
  }
  return fit;
}
/** A vertex within this distance of a street arc lies on it (m). A drawing tolerance covering coordinate rounding. */
const SNAP_TOL = 0.02;

function collectLimits(rings: RingSrc[], origin: Pt, step: number, arcs: readonly StreetArc[] = []): { entries: (LimitEntry & { run: Run; rightOut: boolean; hostLen: number })[]; curves: { id: string; fit: NonNullable<Run['fit']> }[] } {
  const seen = new Map<string, number>();
  const raw: { run: Run; source: 'boundary' | 'unit'; rightOut: boolean }[] = [];
  for (const { ring, source } of rings) {
    const ccw = (() => { let s = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i]!, b = ring[(i + 1) % ring.length]!; s += a.x * b.y - b.x * a.y; } return s > 0; })();
    for (const run of ringRuns(ring, arcs.map((a) => ({ centre: a.centre, radii: [a.radius - a.width / 2, a.radius + a.width / 2] })))) {
      const k = runKey(run);
      if (seen.has(k)) continue;
      seen.set(k, raw.length);
      raw.push({ run, source, rightOut: ccw });
    }
  }
  const groups = groupStraight(raw.map((r) => r.run), origin);
  const host = new Map<Run, { az: number; isHost: boolean }>();
  for (const g of groups) {
    let best = g.runs[0]!;
    // Boundary runs host first (they are drawn outside, clear of lot labels); otherwise the longest run.
    const rank = (r: Run) => distance(r.a, r.b) + (raw.find((x) => x.run === r)?.source === 'boundary' ? 1e6 : 0);
    for (const r of g.runs) if (rank(r) > rank(best)) best = r;
    for (const r of g.runs) host.set(r, { az: g.az, isHost: r === best });
  }
  let n = 0;
  const curves: { id: string; fit: NonNullable<Run['fit']> }[] = [];
  const entries = raw.map(({ run, source, rightOut }) => {
    const len = distance(run.a, run.b);
    if (run.kind === 'curve') {
      const id = `C${++n}`;
      const fit = snapToStreets(run.fit!, run.pts, arcs);
      curves.push({ id, fit });
      return { key: runKey(run), kind: 'curve' as const, a: run.a, b: run.b, distance: fmt2(fit.chordLength), bearing: formatQuadrant(fit.chordAzimuth, step), bearingHere: false, curveId: id, source, run: { ...run, fit }, rightOut, hostLen: len };
    }
    const h = host.get(run)!;
    return { key: runKey(run), kind: 'straight' as const, a: run.a, b: run.b, distance: formatDistance(len), bearing: formatQuadrant(h.az, step), bearingHere: h.isHost, source, run, rightOut, hostLen: len };
  });
  return { entries, curves };
}

function chunk<T>(a: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += size) out.push(a.slice(i, i + size));
  return out;
}

export function buildRegisteredPlanSheet(input: RegisteredPlanSheetInput): { drawing: Drawing; info: RegisteredPlanInfo } {
  const D = REGISTERED_PLAN_DEFAULTS;
  const style = input.style ?? withStyle(STYLE_REGISTERED);
  const layers = styledLayers(style, input.layerMap);
  const step = input.secondsStep ?? D.secondsStep;
  const first = input.scale ?? D.scale;
  const scales = [first, ...REGISTERED_SCALES.filter((x) => x > first)];
  let last: { drawing: Drawing; info: RegisteredPlanInfo } | null = null;
  for (const sc of scales) {
    const r = layout(input, style, layers, sc, step);
    last = r;
    if (r.info.withinLimits) return r;
  }
  return last!;
}

export const registeredPlanSheet = (input: RegisteredPlanSheetInput): Drawing => buildRegisteredPlanSheet(input).drawing;

function layout(input: RegisteredPlanSheetInput, style: SheetStyle, layers: ReturnType<typeof styledLayers>, scale: number, step: number): { drawing: Drawing; info: RegisteredPlanInfo } {
  const D = REGISTERED_PLAN_DEFAULTS;
  const mm = (v: number) => (v * scale) / 1000;
  const margin = style.marginMm;
  const sb = bounds(input.site.outer);
  const siteWmm = ((sb.maxX - sb.minX) * 1000) / scale, siteHmm = ((sb.maxY - sb.minY) * 1000) / scale;
  const padMm = 22;
  const colW = D.columnMm;
  const areaMode = input.areaLabels ?? D.areaLabels;
  const origin = input.site.outer[0]!;

  // Units and numbering: lots 1..n, then blocks continuing the sequence.
  const maxLot = Math.max(0, ...input.lots.lots.map((l) => l.number));
  const blocks: { number: number; poly: Polygon; purpose?: string }[] = [];
  let bn = maxLot;
  for (const p of input.openSpace ?? []) blocks.push({ number: ++bn, poly: p, purpose: input.blockPurposes?.[bn] ?? 'PARK' });
  for (const w of input.walkways ?? []) for (const p of w.polygon) blocks.push({ number: ++bn, poly: p, purpose: input.blockPurposes?.[bn] ?? 'WALKWAY' });
  for (const r of [...input.lots.remnants, ...input.roads.remnants.map((polygon) => ({ polygon, use: undefined }))]) if (!isSliver(r)) blocks.push({ number: ++bn, poly: r.polygon, purpose: input.blockPurposes?.[bn] ?? (r.use ? blockPurpose(r.use) : undefined) });

  const rings: RingSrc[] = [{ ring: input.site.outer, source: 'boundary' }];
  for (const h of input.site.holes) rings.push({ ring: h, source: 'boundary' });
  for (const l of input.lots.lots) rings.push({ ring: l.polygon.outer, source: 'unit' });
  for (const b of blocks) rings.push({ ring: b.poly.outer, source: 'unit' });
  const streetArcs: StreetArc[] = input.roads.roads.flatMap((r) => detectArcs(r.centreline).map((c) => ({ centre: c.centre, radius: c.radius, width: r.width })));
  const { entries, curves } = collectLimits(rings, origin, step, streetArcs);

  const body = (s: Sheet, legend: Legend) => drawBody(s, legend, input, style, entries, blocks, areaMode, step);

  // Dry run for the legend, then panel heights.
  const legend0 = new Legend();
  const alone = new Sheet(scale, layers);
  body(alone, legend0);
  const O: Pt = { x: 0, y: 0 };
  const sh = () => new Sheet(scale, layers);
  const div = input.lroDivision === undefined ? '__' : String(input.lroDivision);
  const planNumber = `PLAN ${div}M-____`;
  const facts = {
    limits: entries.map(({ run: _r, rightOut: _o, hostLen: _h, ...e }) => e),
    curves: curves.map((c) => ({ id: c.id, radius: c.fit.radius, arc: c.fit.arcLength, chord: c.fit.chordLength, chordBearing: formatQuadrant(c.fit.chordAzimuth, step) })),
    numbering: { lots: input.lots.lots.length, blocks: blocks.map((b) => ({ number: b.number, area: coordArea(b.poly) })) },
    planNumber,
  };
  if (input.plain) {
    const { drawing, sheetMm } = finishPlain(alone, 'ILLUSTRATIVE ONLY. NOT A PLAN OF SURVEY AND NOT FOR REGISTRATION. BEARINGS AND DISTANCES IN METRES ARE COMPUTED FROM THE DRAWING.', input.surveyNotes);
    const ok = Math.min(sheetMm.w, sheetMm.h) <= SHEET_LIMITS.maxShort && Math.max(sheetMm.w, sheetMm.h) <= SHEET_LIMITS.maxLong;
    return { drawing, info: { sheetMm, scale, withinLimits: ok, registrationBox: null, ...facts, legend: legend0.entries.map((e) => e.label), key: legend0 } };
  }

  const notesText = registeredNotes(input);
  const monLines = D.monumentCodes.map(([c, n]) => `${c}  ${n}`);
  const notesBlock = (s: Sheet, at: Pt) => boxedBlock(s, style, at, 150, 'NOTES', notesText, { layer: 'notes' });
  const legendBlock = (s: Sheet, at: Pt, lg: Legend) => {
    const h1 = lg.draw(s, style, at, 120);
    const h2 = boxedBlock(s, style, { x: at.x, y: at.y - h1 }, 120, 'MONUMENT TYPES (O. REG. 525/91, S. 3)', [monLines.join('   '), 'MONUMENTS ARE TO BE SET BY AN ONTARIO LAND SURVEYOR. NO MONUMENTS ARE SHOWN OR IMPLIED ON THIS PLAN.'], { layer: 'legend' });
    return h1 + h2;
  };
  const coordTable = (s: Sheet, at: Pt) => {
    const corners = [input.site.outer.reduce((m, p) => (p.x + p.y < m.x + m.y ? p : m)), input.site.outer.reduce((m, p) => (p.x + p.y > m.x + m.y ? p : m))];
    const rows: string[][] = [['MONUMENT ID', 'EASTING (m)', 'NORTHING (m)']];
    for (const c of corners) rows.push(['[MONUMENT ID]', input.crs ? c.x.toFixed(3) : '[USER INPUT]', input.crs ? c.y.toFixed(3) : '[USER INPUT]']);
    return addTable(s, at, [{ width: 36 }, { width: 40, align: 'right' }, { width: 40, align: 'right' }], rows, { headerRows: 1, title: 'COORDINATES OF MONUMENTED POINTS (AT LEAST TWO)', textMm: 2 });
  };
  const curveRows = curves.map((c) => [c.id, c.fit.radius.toFixed(2), c.fit.arcLength.toFixed(2), c.fit.chordLength.toFixed(2), formatQuadrant(c.fit.chordAzimuth, step)]);
  const curveChunks = chunk(curveRows, Math.max(18, Math.ceil(curveRows.length / 3)));
  const curveCols = [{ width: 14 }, { width: 22, align: 'right' as const }, { width: 22, align: 'right' as const }, { width: 22, align: 'right' as const }, { width: 34, align: 'right' as const }];
  const curveTable = (s: Sheet, at: Pt, ci: number) => addTable(s, at, curveCols, [['CURVE', 'RADIUS', 'ARC', 'CHORD', 'CHORD BEARING'], ...curveChunks[ci]!], { headerRows: 1, title: ci === 0 ? 'CURVE DATA (METRES)' : 'CURVE DATA (CONTINUED)', textMm: 2 });
  const areaRows = input.lots.lots.map((l) => [String(l.number), fmt2(coordArea(l.polygon))]);
  const areaChunks = areaMode === 'table' ? chunk(areaRows, 45) : [];
  const areaTable = (s: Sheet, at: Pt, ci: number) => addTable(s, at, [{ width: 14 }, { width: 28, align: 'right' }], [['LOT', 'AREA (m\u00b2)'], ...areaChunks[ci]!], { headerRows: 1, title: ci === 0 ? 'LOT AREAS' : 'LOT AREAS (CONT.)', textMm: 1.8 });

  const hNotes = notesBlock(sh(), O);
  const hLegend = legendBlock(sh(), O, legend0);
  const hCoord = coordTable(sh(), O);
  const hCurves = curveChunks.length ? Math.max(...curveChunks.map((_, i) => curveTable(sh(), O, i))) : 0;
  const hAreas = areaChunks.length ? Math.max(...areaChunks.map((_, i) => areaTable(sh(), O, i))) : 0;
  const stripWmm = 150 + 6 + 120 + 6 + 116 + curveChunks.length * 120 + areaChunks.length * 48;
  const stripH = Math.max(hNotes, hLegend + 0, hCoord, hCurves, hAreas);

  // Right column panels.
  const col = {
    below: (s: Sheet, at: Pt) => paragraphs(s, 'notes', at, colW, [
      'ABOVE: SPACE RESERVED FOR THE CERTIFICATE OF REGISTRATION, 110 mm HIGH BY 160 mm WIDE. LEAVE BLANK.',
      '[PLACEHOLDER: NOTE RELATING THE LAND IN THIS PLAN TO THE UNDERLYING PINs (O. REG. 43/96 S. 24(b))]',
      '[PLACEHOLDER: SUBDIVISION UNITS SUBJECT TO EASEMENT AND THE REGISTRATION NUMBER OF THE INSTRUMENT, IF ANY (S. 24(c))]',
    ], th(s, style, 'note')),
    owner: (s: Sheet, at: Pt) => boxedBlock(s, style, at, colW, "OWNER'S CERTIFICATE (PLACEHOLDER)", [
      "1. [OWNER'S CERTIFICATE PLACEHOLDER: statement of ownership and consent, in the prescribed form, to be completed by each owner]",
      `2. ${DEDICATION_SENTENCE}`,
      '3. [PLACEHOLDER: corporate owners include a statement that the signing officers have authority to bind the corporation]',
      'Owner: ____________________   Date: ____________',
    ]),
    approval: (s: Sheet, at: Pt) => boxedBlock(s, style, at, colW, (input.toronto ?? D.toronto) ? 'FINAL APPROVAL CERTIFICATE (PLACEHOLDER)' : 'APPROVAL AUTHORITY CERTIFICATE (PLACEHOLDER)', [
      '[APPROVAL AUTHORITY CERTIFICATE PLACEHOLDER: wording to be supplied by the approval authority]',
      'Date: ____________',
    ]),
    surveyor: (s: Sheet, at: Pt) => boxedBlock(s, style, at, colW, "SURVEYOR'S CERTIFICATE (PLACEHOLDER)", [
      '[OLS CERTIFICATE PLACEHOLDER: to be completed and signed by an Ontario Land Surveyor]',
      '[AOLS PLAN SUBMISSION FORM No.: ______]',
      'Ontario Land Surveyor: ____________________   Date: ____________',
    ]),
    plan: (s: Sheet, at: Pt) => {
      const lro = LRO_DIVISIONS[div];
      return labelValueBlock(s, style, at, colW, [
        ['PLAN No.', `${planNumber} [LEFT BLANK]`],
        ['LRO', `LAND REGISTRY OFFICE DIVISION No. ${div}${lro ? ` (${lro.toUpperCase()})` : ''}`],
        ['FIRM', `${input.title?.firm ?? '[FIRM / CERTIFICATE OF AUTHORIZATION HOLDER: PLACEHOLDER]'}`],
        ['DATE', input.title?.date ?? 'YYYY-MM-DD'],
      ], { emphasiseRow: 0 });
    },
  };
  const gM = mm(4);
  const hBelow = col.below(sh(), O);
  const hOwner = col.owner(sh(), O), hAppr = col.approval(sh(), O), hSurv = col.surveyor(sh(), O), hPlan = col.plan(sh(), O);
  const colH = mm(REGISTRATION_BOX.h) + gM + hBelow + gM + hOwner + gM + hAppr + gM + hSurv + gM + hPlan + gM;

  // Title region.
  const titleHmm = 62;
  const bodyWmm = siteWmm + 2 * padMm, bodyHmm = siteHmm + 2 * padMm;
  const leftW = Math.max(bodyWmm, stripWmm);
  const needW = 2 * margin + leftW + 10 + colW;
  const needH = Math.max(2 * margin + titleHmm + bodyHmm + 20 + stripH / mm(1), 2 * margin + colH / mm(1));
  const ceil10 = (v: number) => Math.ceil(v / 10) * 10;
  const W = Math.max(ceil10(needW), SHEET_LIMITS.minLong), H = Math.max(ceil10(needH), SHEET_LIMITS.minShort);
  const ok = withinLimits(W, H);

  const s = new Sheet(scale, layers);
  const bx = margin + padMm + (leftW - bodyWmm) / 2;
  const by = H - margin - titleHmm - padMm - siteHmm;
  const P = new Paper(s, { x: sb.minX - mm(bx), y: sb.minY - mm(by) });
  const legend = new Legend();
  body(s, legend);

  // Margin line and the registration box: the margin encloses its top and right sides, the certificate border its lower and left sides.
  s.rect('frame', P.x(margin), P.y(margin), mm(W - 2 * margin), mm(H - 2 * margin));
  const bx1 = W - margin, bx0 = bx1 - REGISTRATION_BOX.w, by1 = H - margin, by0 = by1 - REGISTRATION_BOX.h;
  s.poly('frame', [P.pt(bx0, by1), P.pt(bx0, by0), P.pt(bx1, by0)], false);
  const dh = th(s, style, 'note');
  s.dim('dims', P.pt(bx0, by0), P.pt(bx1, by0), -mm(7), dh, '160 mm');
  s.dim('dims', P.pt(bx0, by0), P.pt(bx0, by1), mm(7), dh, '110 mm');

  const cl = P.x(W - margin - colW);
  let cy = P.y(by0) - mm(10);
  cy -= col.below(s, { x: cl, y: cy }) + gM;
  cy -= col.owner(s, { x: cl, y: cy }) + gM;
  cy -= col.approval(s, { x: cl, y: cy }) + gM;
  cy -= col.surveyor(s, { x: cl, y: cy }) + gM;
  cy -= col.plan(s, { x: cl, y: cy }) + gM;

  // Banner, title, scale, notes.
  const tx = P.x(margin + 6);
  let ty = P.y(H - margin - 3);
  const bannerH = mm(6);
  s.text('titleBlock', { x: tx, y: ty - bannerH }, PLAN_BANNER, bannerH);
  ty -= bannerH * 1.9;
  const L = input.legal ?? {};
  const ph = (v: string | undefined, n: string) => v ?? `[${n}]`;
  s.text('titleBlock', { x: tx, y: ty - th(s, style, 'title') }, 'PLAN OF SUBDIVISION OF', th(s, style, 'title'));
  ty -= th(s, style, 'title') * 1.5;
  const lines = [
    `${(L.part ?? 'PART').toUpperCase()} OF LOT ${ph(L.lot, 'LOT')} CONCESSION ${ph(L.concession, 'CONCESSION')}`,
    `GEOGRAPHIC TOWNSHIP OF ${ph(L.township, 'GEOGRAPHIC TOWNSHIP')}`,
    `${ph(L.localMunicipality ?? L.municipality, 'LOCAL MUNICIPALITY')} / ${ph(L.upperTier, 'UPPER-TIER MUNICIPALITY')}`,
  ];
  for (const l of lines) { s.text('titleBlock', { x: tx, y: ty - th(s, style, 'heading') }, l, th(s, style, 'heading')); ty -= th(s, style, 'heading') * 1.45; }
  const barY = ty - mm(10);
  const barLen = addScaleBar(s, { x: tx + mm(4), y: barY }, 60);
  s.text('north', { x: tx + mm(4), y: barY - mm(8) }, plotSizeNote(W, H, scale), th(s, style, 'note'));
  s.text('titleBlock', { x: tx + mm(4), y: barY - mm(13) }, METRIC_NOTE, th(s, style, 'note') * 1.15);
  void barLen;
  addNorthArrow(s, P.pt(bx + siteWmm + padMm - 14, by + siteHmm + padMm - 14), 14);

  // Strip under the body.
  const sy = P.y(by - padMm - 8);
  let sx = P.x(margin + 6);
  notesBlock(s, { x: sx, y: sy });
  sx += mm(156);
  legendBlock(s, { x: sx, y: sy }, legend);
  sx += mm(126);
  coordTable(s, { x: sx, y: sy });
  sx += mm(122);
  curveChunks.forEach((_, i) => { curveTable(s, { x: sx, y: sy }, i); sx += mm(120); });
  areaChunks.forEach((_, i) => { areaTable(s, { x: sx, y: sy }, i); sx += mm(48); });
  s.text('titleBlock', { x: P.x(margin + 6), y: P.y(margin + 2) }, 'GENERATED BY PLOT. ' + PLAN_BANNER + '. DIMENSIONS ARE ILLUSTRATIVE.', th(s, style, 'note'));

  const d = s.drawing;
  d.extents = { min: P.pt(0, 0), max: P.pt(W, H) };
  d.page = { w: W, h: H, margin };
  const info: RegisteredPlanInfo = {
    sheetMm: { w: W, h: H }, scale, withinLimits: ok,
    registrationBox: { x0: P.x(bx0), y0: P.y(by0), x1: P.x(bx1), y1: P.y(by1) },
    ...facts, legend: legend.entries.map((e) => e.label), key: legend,
  };
  return { drawing: d, info };
}

function registeredNotes(input: RegisteredPlanSheetInput): string[] {
  const crs = input.crs?.label?.toUpperCase();
  const f = input.crs?.gridScaleFactor;
  return [
    `BEARINGS ARE GRID BEARINGS AND ARE REFERRED TO ${crs ?? '[USER INPUT: MAP PROJECTION, ZONE, DATUM AND ADJUSTMENT EPOCH]'}.`,
    'BEARINGS AND DISTANCES ARE COMPUTED FROM THE DRAWING GEOMETRY. THEY ARE NOT FROM A SURVEY.',
    f
      ? `DISTANCES SHOWN ON THIS PLAN CAN BE CONVERTED BETWEEN GROUND AND GRID BY THE COMBINED SCALE FACTOR OF ${f} [USER TO CONFIRM WHETHER GROUND OR GRID].`
      : 'COMBINED SCALE FACTOR: [USER INPUT]. [USER INPUT: DISTANCES ARE GROUND OR GRID.]',
    'COORDINATES CANNOT, IN THEMSELVES, BE USED TO RE-ESTABLISH THE CORNERS OR BOUNDARIES SHOWN ON THIS PLAN.',
    '[OLS TO CONFIRM: COORDINATES COMPLY WITH SUBSECTION 14 (2) OF O. REG. 216/10.]',
    `COORDINATE SOURCE, PROJECTION, ZONE AND DATUM: ${crs ?? '[USER INPUT]'}.`,
    'STREET NAMES ARE PLACEHOLDERS. LOTS AND BLOCKS ARE NUMBERED CONSECUTIVELY, BLOCKS CONTINUING THE LOT NUMBERS.',
    'LOT, BLOCK AND PART NUMBERING AS PRODUCED BY THE DRAFT PLAN. EXACT SURVEYED BOUNDARIES, DIMENSIONS AND NUMBERING MUST COME FROM THE SURVEYOR\'S DATA, NOT FROM THIS SHEET.',
    'MONUMENTS ARE TO BE SET BY AN ONTARIO LAND SURVEYOR.',
    ...(input.surveyNotes ?? []),
    METRIC_NOTE,
  ];
}

/** Other places along a limit for its label, as shares of its length. */
const ALONG = [0.5, 0.35, 0.65, 0.22, 0.78, 0.12, 0.88] as const;

/** Drafting settings, not standards: the sizes a curve's measurements are tried at (share of the bearing text), line spacing, the steps out from the arc and along it (text heights), and the smallest text (mm). */
const CURVE_LABEL = { sizes: [1, 0.8, 0.65], line: 1.45, out: [0, 1, 2, 4], along: [0, 2, -2, 4, -4], least: 1.2 } as const;

/**
 * A curve's number, radius, arc length and chord length, stacked on the street side of the arc (`up`), square to its
 * chord. False where the stack does not fit clear of other labels and lines: the curve then has its number alone, and
 * its measurements are in the curve table.
 */
function curveLabel(s: Sheet, room: LabelRoom, e: LimitEntry & { run: Run }, out: Pt, rotation: number, lines: readonly [Pt, Pt][], height: number, near: number): boolean {
  const f = e.run.fit!, m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }, pts = e.run.pts;
  // How far the arc itself reaches out past its chord.
  const bulge = Math.max(0, ...pts.map((p) => (p.x - m.x) * out.x + (p.y - m.y) * out.y));
  const text = [e.curveId!, `R=${fmt2(f.radius)}`, `A=${fmt2(f.arcLength)}`, `C=${fmt2(f.chordLength)}`], reach = height * 40;
  const close = lines.filter(([a, b]) => Math.min(a.x, b.x) < m.x + reach && Math.max(a.x, b.x) > m.x - reach && Math.min(a.y, b.y) < m.y + reach && Math.max(a.y, b.y) > m.y - reach);
  const r = (rotation * Math.PI) / 180, u = { x: Math.cos(r), y: Math.sin(r) }, v = { x: -u.y, y: u.x }, over = v.x * out.x + v.y * out.y > 0;
  for (const size of CURVE_LABEL.sizes) {
    const h = Math.max(height * size, s.mm(CURVE_LABEL.least)), gap = h * CURVE_LABEL.line, deep = gap * (text.length - 1) + h;
    for (const o of CURVE_LABEL.out) for (const k of CURVE_LABEL.along) {
      // The baseline of the last line, whichever way up the text reads.
      const d = bulge + near + o * h + (over ? 0 : deep), base = { x: m.x + out.x * d + u.x * k * h, y: m.y + out.y * d + u.y * k * h };
      const rows = text.map((t, i) => { const at = { x: base.x + v.x * gap * (text.length - 1 - i), y: base.y + v.y * gap * (text.length - 1 - i) }; return { t, at, box: textBox(at, t, h, rotation, 'center', 0.1) }; });
      if (!rows.every((x) => room.free(x.box) && !close.some((l) => boxesMeet(l, x.box)))) continue;
      for (const x of rows) { room.take(x.box); s.text('bearings', x.at, x.t, h, { rotation, align: 'center' }); }
      return true;
    }
  }
  return false;
}

/** Radius of the dot at the end of a measured limit (paper mm). A drafting choice. */
const POINT_MM = 0.45;

function drawBody(
  s: Sheet, legend: Legend, input: RegisteredPlanSheetInput, style: SheetStyle,
  entries: (LimitEntry & { run: Run; rightOut: boolean; hostLen: number })[], blocks: { number: number; poly: Polygon; purpose?: string }[],
  areaMode: 'inline' | 'table' | 'none', step: number,
): void {
  void step;
  const hB = th(s, style, 'bearing'), hN = th(s, style, 'number'), hD = th(s, style, 'lotDetail'), hS = th(s, style, 'street');
  s.polygon('siteBoundary', input.site);
  legend.add({ id: 'boundary', label: 'BOUNDARY OF THE LAND (HEAVIEST LINE)', swatch: { kind: 'line', layer: 'siteBoundary' } });
  for (const p of input.roads.row) s.polygon('roadRow', p);
  for (const l of input.lots.lots) s.polygon('lots', l.polygon);
  for (const b of blocks) s.polygon('blocks', b.poly);
  for (const r of [...input.lots.remnants, ...input.roads.remnants.map((polygon) => ({ polygon }))]) if (isSliver(r)) s.polygon('blocks', r.polygon);
  legend.add({ id: 'limits', label: 'LIMITS OF LOTS, BLOCKS AND STREETS', swatch: { kind: 'line', layer: 'lots' } });

  // Street centrelines. Names and widths come last, where there is room.
  input.roads.roads.forEach((r) => {
    s.poly('roadCentre', r.centreline, false);
  });
  drawLanes(s, input.lanes, hD);
  legend.add({ id: 'centre', label: input.lanes?.length ? 'STREET OR LANE CENTRELINE' : 'STREET CENTRELINE', swatch: { kind: 'line', layer: 'roadCentre' } });

  // Lot and block numbers with areas.
  const rowSegs = segsOf(input.roads.row);
  for (const lot of input.lots.lots) {
    if (areaMode === 'inline') drawLotLabels(s, lot, rowSegs, { numberH: hN, detailH: hD, showDims: false, dimDecimals: 2, frontDim: false });
    else {
      const c = ringCentroidLocal(lot.polygon.outer);
      const at = pointInPolygon(c, lot.polygon) ? c : lot.polygon.outer[0]!;
      s.text('lotLabels', at, String(lot.number), hN, { align: 'center' });
    }
  }
  for (const b of blocks) {
    const c = ringCentroidLocal(b.poly.outer);
    const at = pointInPolygon(c, b.poly) ? c : b.poly.outer[0]!;
    const rot = longAxisRotation(b.poly), rr = (rot * Math.PI) / 180;
    const up = { x: -Math.sin(rr), y: Math.cos(rr) };
    const put = (k: number, text: string, h: number) => s.text('lotLabels', { x: at.x + up.x * k, y: at.y + up.y * k }, text, h, { rotation: rot, align: 'center' });
    const purpose = input.purposeLabels === false ? undefined : b.purpose;
    // A registered plan names a block by its number alone; use and area are for a reviewer's copy.
    put(hD * (purpose ? 1.6 : 0.6), `BLOCK ${b.number}`, input.plain ? hN : hN * 0.85);
    if (purpose) put(hD * 0.1, purpose, hD);
    if (input.purposeLabels !== false) put(-hD * (purpose ? 1.3 : 1.0), `${(coordArea(b.poly) / 10000).toFixed(4)} ha`, hD);
  }

  // Bearings, distances and curve numbers on every limit, each where no other label is.
  const room = new LabelRoom(s);
  const rough = (a: Pt, b: Pt) => distance(a, b);
  // A dot at each end of every measured limit, so a figure is read between its two points. Solid and round: not a monument symbol.
  const dots = new Map<string, Pt>(), radius = s.mm(POINT_MM);
  for (const e of entries) for (const p of [e.a, e.b]) dots.set(`${Math.round(p.x * 100)},${Math.round(p.y * 100)}`, p);
  for (const p of dots.values()) {
    s.circle('limitPoints', p, radius, true);
    room.take([{ x: p.x - radius, y: p.y - radius }, { x: p.x + radius, y: p.y - radius }, { x: p.x + radius, y: p.y + radius }, { x: p.x - radius, y: p.y + radius }]);
  }
  legend.add({ id: 'points', label: 'END OF A MEASURED LINE OR ARC (PLAN POINT, NOT A MONUMENT)', swatch: { kind: 'symbol', layer: 'limitPoints', draw: (sh, c, size) => sh.circle('limitPoints', c, size * 0.14, true) } });
  /** What a curve's measurements keep off: street limits and centrelines. */
  const lines: [Pt, Pt][] = [...rowSegs.map((g): [Pt, Pt] => [g.a, g.b]), ...input.roads.roads.flatMap((r) => r.centreline.slice(1).map((b, i): [Pt, Pt] => [r.centreline[i]!, b]))];
  // Straight limits first, so that a curve's measurements go where they leave room.
  for (const e of [...entries.filter((x) => x.kind === 'straight'), ...entries.filter((x) => x.kind === 'curve')]) {
    const boundary = e.source === 'boundary';
    const len = rough(e.a, e.b);
    const probe = placeAlong(e.a, e.b, { side: 'above', gap: 1, height: 1 });
    const right = { x: e.b.y - e.a.y, y: -(e.b.x - e.a.x) };
    const rightDot = probe.up.x * right.x + probe.up.y * right.y; // > 0 when "above" is the right-hand side
    const outsideAbove = e.rightOut ? rightDot > 0 : rightDot < 0;
    const near = s.mm(boundary ? 2.2 : 0.9);
    const fit = (text: string, h: number) => {
      const per = textWidth(text, 1);
      const max = (len * 0.96) / per;
      return Math.max(Math.min(h, max), s.mm(1.2));
    };
    // Long unit limits (lot side lines) carry the bearing near one end and the distance near the other, clear of the lot label at the middle.
    const split = !boundary && len >= s.mm(40);
    const place = (stack: 0 | 1, h: number, t = 0.5) => {
      const gap = near + stack * h * 1.5;
      return placeAlong(e.a, e.b, { side: outsideAbove ? 'above' : 'below', gap, height: h, t });
    };
    const clear = (text: string, h: number, stack: 0 | 1, t: number) => room.place([t, ...ALONG].map((k) => { const p = place(stack, h, k); return { ...p, box: textBox(p.at, text, h, p.rotation, 'center', 0) }; }));
    if (e.kind === 'curve') {
      const sign = rightDot > 0 === e.rightOut ? 1 : -1;
      if (curveLabel(s, room, e, { x: probe.up.x * sign, y: probe.up.y * sign }, probe.rotation, lines, hB, near)) continue;
      const h = fit(e.curveId!, hB * 1.1);
      const p = clear(e.curveId!, h, 0, 0.5);
      s.text('bearings', p.at, e.curveId!, h, { rotation: p.rotation, align: 'center' });
      continue;
    }
    let stack: 0 | 1 = 0;
    if (e.bearingHere) {
      const h = boundary ? hB : fit(e.bearing, hB);
      const p = clear(e.bearing, h, 0, split ? 0.22 : 0.5);
      s.text('bearings', p.at, e.bearing, h, { rotation: p.rotation, align: 'center' });
      stack = split ? 0 : 1;
    }
    const h = fit(e.distance, hB);
    const p = clear(e.distance, h, stack, split ? 0.78 : 0.5);
    s.text('bearings', p.at, e.distance, h, { rotation: p.rotation, align: 'center' });
  }
  const wide = (w: number) => `(${fmt2(w)} WIDE)`;
  streetLabels(s, room, input.roads.roads, { name: placeholderStreetName, height: hS, gap: hS * 0.45, width: { text: wide, height: hB } }).forEach((l, i) => {
    if (!l) return;
    s.text('roadLabels', l.name.at, placeholderStreetName(i), hS, { rotation: l.name.rotation, align: 'center' });
    s.text('roadLabels', l.width.at, wide(input.roads.roads[i]!.width), hB, { rotation: l.width.rotation, align: 'center' });
  });
  void ringAreaLocal; void azimuthDeg; void readableRotation;
}
