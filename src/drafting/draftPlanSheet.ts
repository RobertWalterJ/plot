/**
 * Draft plan of subdivision sheet (Planning Act s. 51(17)). A formal sheet
 * builder: it returns the same `Drawing` model as the other builders, with
 * `drawing.page` set to the sheet it was laid out on.
 *
 * Every s. 51(17) item (a) to (l), including (f.1), has a place on the sheet,
 * and the "INFORMATION REQUIRED UNDER S. 51(17)" block says where. Items the
 * tool cannot know (h, i, k, l, and the features, contours, adjoining uses and
 * key plan surroundings) are user-entered text or "To be provided".
 *
 * Defaults that are [ASSUMPTION], [VERIFY] or practice rather than law, all
 * overridable through the input (the exported DRAFT_PLAN_DEFAULTS holds them):
 * - sheet: A1 landscape, falling back to ARCH-D then A0 when the content does
 *   not fit; scale 1:1000 (research 3.7: practice, not regulated).
 * - key plan scale 1:10,000 (one centimetre to 100 metres is the legal limit;
 *   the arithmetic is the report's [ASSUMPTION]); a larger scale is allowed,
 *   a smaller one is clamped.
 * - land use schedule columns and the percent column [PRACTICE, percent [VERIFY]];
 *   categories follow O. Reg. 544/06 Schedule 1 s. 7 (uses) with areas in hectares (s. 9).
 * - certificates are placeholders; the specimen surveyor's wording is
 *   [VERIFY] against a municipal template.
 * - Toronto-style draft approval certificate placeholder: off unless `toronto`.
 * - text heights and line weights: STYLE_DRAFT in styles.ts [ASSUMPTION].
 * - blocks are numbered separately from lots on a draft plan (practice varies).
 * - lot dimensions are printed to 0.1 m ("approximate dimensions").
 * - corner roundings and 0.3 m reserves are drawn only when supplied;
 *   labelling conventions outside Toronto are [ASSUMPTION].
 * - the draft banner and disclaimer wording [ASSUMPTION].
 * - bearings on a draft plan are not shown; a reference bearing note is a
 *   placeholder for the surveyor.
 */
import { isSliver, SLIVER } from '../principles/slivers.ts';
import { drawLanes, laneRow, type PlanLane } from './lanes.ts';
import { bounds, bufferLine, pointInPolygon, type Polygon, type Pt } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { LotResult } from '../generators/lots/index.ts';
import type { MidblockResult } from '../principles/midblock.ts';
import { coordArea, ringCentroidLocal, textWidth, type Drawing } from './drawing.ts';
import { detectArcs, formatDms } from './curves.ts';
import { ringRuns } from './linework.ts';
import { placeAlong, azimuthDeg, canonicalAzimuth, formatQuadrant } from './cogo.ts';
import type { LayerOverrides } from './layers.ts';
import { drawLotLabels } from './lotKit.ts';
import { LabelRoom, streetLabels, textBox } from './labelRoom.ts';
import {
  CRS_PRESETS, Legend, METRIC_NOTE, Paper, SPECIMEN_DISCLAIMER, boxedBlock, drawKeyPlan, hatchPolygon, labelValueBlock, longAxisRotation, paragraphs, ranges, th,
  type ExistingStreet, type KeyPlanInput, type KeyPlanResult,
} from './sheetKit.ts';
import { finishPlain } from './plainSheet.ts';
import { Sheet, addNorthArrow, addScaleBar, addTable } from './sheet.ts';
import { parkAdvisories, type ParkAdvisory, type ParkGuideline } from './parkAdvisories.ts';
import { STYLE_DRAFT, styledLayers, withStyle, type SheetStyle } from './styles.ts';
import { frontChain, placeholderStreetName, segsOf, type CurveRecord, type LandUseSchedule } from './subdivisionPlan.ts';

export const TO_BE_PROVIDED = 'To be provided';

export const DRAFT_PLAN_DEFAULTS = {
  sheets: ['A1', 'ARCH-D', 'A0'] as const,
  scale: 1000,
  keyPlanScale: 10000,
  showPercentColumn: true,
  torontoCertificates: false,
  blocksContinueLots: false,
  lotDimDecimals: 1,
  affordableHousingText: 'NONE PROPOSED [USER TO CONFIRM]',
  banner: 'CONCEPT DRAFT: NOT CERTIFIED BY AN ONTARIO LAND SURVEYOR, NOT FOR SUBMISSION',
  surveyorSpecimen: 'I certify that the boundaries of the land to be subdivided and their relationship to the adjacent lands are correctly shown on this plan.',
  surveyorSpecimenNote: 'SPECIMEN WORDING [VERIFY AGAINST THE MUNICIPAL TEMPLATE]',
  disclaimer: SPECIMEN_DISCLAIMER,
  columnWidthMm: 150,
  keyPlanWidthMm: 120,
  paddingMm: 18,
} as const;

/** Sheet sizes (mm, landscape) the draft plan chooses between. */
const SHEETS_MM: Record<string, { w: number; h: number }> = { A1: { w: 841, h: 594 }, 'ARCH-D': { w: 914.4, h: 609.6 }, A0: { w: 1189, h: 841 } };

export interface LegalDescription {
  part?: string; lot?: string; concession?: string; township?: string; municipality?: string; upperTier?: string; referencePlan?: string; address?: string;
}

export interface FeatureInput {
  kind: 'building' | 'structure' | 'railway' | 'watercourse' | 'ditch' | 'wetland' | 'wooded' | 'other';
  geometry: Polygon | Pt[];
  label?: string;
}

export interface Contour { elevation: number; points: Pt[] }

export interface CrsLabel {
  /** e.g. a projection, zone and datum text supplied by the user; never invented. */
  label: string;
  /** Combined or grid scale factor, if the user supplies one. */
  gridScaleFactor?: number;
}

export interface InfoBlock {
  /** (f.1) text; default says none proposed, to be confirmed. */
  affordableHousing?: string;
  /** (h) domestic water supply, (i) soil, (k) services, (l) restrictions: user text. */
  water?: string; soil?: string; services?: string; restrictions?: string;
  /** (g) and (j) text when not drawn. */
  features?: string; contours?: string;
}

export interface DraftPlanSheetInput {
  site: Polygon;
  roads: RoadResult;
  lots: LotResult;
  blocks?: Polygon[];
  walkways?: MidblockResult['walkways'];
  lanes?: readonly PlanLane[];
  openSpace?: Polygon[];
  title?: { project?: string; date?: string; sheet?: string; drawnBy?: string; firm?: string; fileNo?: string; owner?: string };
  legal?: LegalDescription;
  abuttingStreets?: ExistingStreet[];
  keyPlan?: KeyPlanInput;
  /** Existing uses of adjoining lands by side of the site, user text. */
  adjoining?: Partial<Record<'N' | 'E' | 'S' | 'W', string>>;
  /** Extra adjoining-use labels at chosen points. */
  adjoiningLabels?: { at: Pt; text: string }[];
  features?: FeatureInput[];
  contours?: Contour[];
  info?: InfoBlock;
  /** Lot numbers proposed as affordable housing units (s. 51(17)(f.1)); marked "AH" on the plan. */
  affordableLots?: number[];
  crs?: CrsLabel;
  /** Coordinate reference preset offered as a user choice (Ottawa MTM 9, Brampton UTM 17); `crs` wins when both are given. */
  crsPreset?: 'ottawa-mtm9' | 'brampton-utm17';
  /** Label the reference bearing on the longest boundary line (default true). */
  referenceBearing?: boolean;
  /** Homes in the blocks placed for the block list, by the id in `remnant.planned`. */
  blockUnits?: Readonly<Record<string, number>>;
  /** Brampton-style lot table: lot or block number, area, frontage, land use (default false). */
  lotTable?: boolean;
  lotTableRowsPerColumn?: number;
  /** Park block types by index into `openSpace`, with the guideline table the advisories check against. Advisories are notes only. */
  parkBlocks?: { openSpaceIndex: number; type: string }[];
  parkGuidelines?: ParkGuideline[];
  /** 0.3 m reserve strips and corner roundings (daylight triangles), drawn when supplied. */
  reserves?: Polygon[];
  cornerRoundings?: Polygon[];
  /** Toronto-style draft approval certificate placeholder. */
  toronto?: boolean;
  /** Lines for the notes block: survey and title constraints the person chose to ignore (SPEC section 21). */
  surveyNotes?: string[];
  scale?: number;
  /** Force one of the sheet names; otherwise the smallest that fits. */
  sheet?: 'A1' | 'ARCH-D' | 'A0';
  /** The drawing alone, without the frame, title block, tables and certificates. */
  plain?: boolean;
  layerMap?: LayerOverrides;
  style?: SheetStyle;
  typologyLabels?: Record<string, string>;
  lotDimensions?: boolean;
  blocksContinueLots?: boolean;
}

export interface DraftPlanSheetInfo {
  sheet: string;
  sheetMm: { w: number; h: number };
  scale: number;
  fits: boolean;
  /** Null on a plain plan. */
  keyPlan: KeyPlanResult | null;
  curves: CurveRecord[];
  schedule: LandUseSchedule;
  /** Legend labels, in order. */
  legend: string[];
  /** The legend itself, to draw elsewhere. */
  key: Legend;
  /** Block numbers by purpose, as labelled. */
  blocks: { number: number; purpose: string; area: number }[];
  referenceBearing: string | null;
  advisories: ParkAdvisory[];
  lotTable: string[][] | null;
}

const KIND_LABEL: Record<string, string> = {
  detached: 'Detached residential', 'semi-detached': 'Semi-detached residential', townhouse: 'Multiple attached residential',
};

/** What a block of a use is called on a plan. */
export const blockPurpose = (use: string): string => ({ conservation: 'NATURAL AREA', stormwater: 'STORMWATER POND', commercial: 'COMMERCIAL', future: 'FUTURE DEVELOPMENT', undecided: 'FUTURE DEVELOPMENT', apartment: 'APARTMENTS',
  condo_townhouse: 'CONDOMINIUM TOWNHOUSES', stacked_townhouse: 'STACKED TOWNHOUSES', back_to_back_townhouse: 'BACK-TO-BACK TOWNHOUSES' })[use] ?? use.replace(/_/g, ' ').toUpperCase();

interface BlockEntry { number: number; purpose: string; poly: Polygon; openIdx?: number; /** Set on a block placed for the block list. */ use?: string; units?: number; /** Width of a walkway (m). */ width?: number }

const sideOutside = (a: Pt, b: Pt): 'above' | 'below' => {
  const p = placeAlong(a, b, { side: 'above', gap: 1, height: 1 });
  const right = { x: b.y - a.y, y: -(b.x - a.x) };
  return p.up.x * right.x + p.up.y * right.y > 0 ? 'above' : 'below';
};

/** Draft plan land use schedule, by the O. Reg. 544/06 use categories, with areas from coordinates. */
const sliversOf = (input: DraftPlanSheetInput): Polygon[] => [...input.lots.remnants, ...input.roads.remnants.map((polygon) => ({ polygon }))].filter(isSliver).map((r) => r.polygon);

export function draftLandUse(input: DraftPlanSheetInput, blocks: BlockEntry[]): LandUseSchedule & { numbers: Record<string, string> } {
  const siteArea = coordArea(input.site);
  const pct = (a: number) => (siteArea > 0 ? (100 * a) / siteArea : 0);
  const rows: LandUseSchedule['rows'] = [];
  const numbers: Record<string, string> = {};
  const byKind = new Map<string, { nums: number[]; units: number; area: number; types: Set<string> }>();
  for (const l of input.lots.lots) {
    const e = byKind.get(l.kind) ?? { nums: [], units: 0, area: 0, types: new Set<string>() };
    e.nums.push(l.number); e.units += l.units; e.area += coordArea(l.polygon); e.types.add(l.typology);
    byKind.set(l.kind, e);
  }
  for (const [kind, e] of byKind) {
    rows.push({ key: `lots:${kind}`, label: KIND_LABEL[kind] ?? kind, count: e.nums.length, units: e.units, area: e.area, percent: pct(e.area) });
    numbers[`lots:${kind}`] = `Lots ${ranges(e.nums)}`;
  }
  const add = (key: string, label: string, purpose: string | null, polys: readonly Polygon[], count: number | null, units: number | null = null) => {
    if (polys.length === 0 && purpose) return;
    const area = polys.reduce((s, p) => s + coordArea(p), 0);
    rows.push({ key, label, count, units, area, percent: pct(area) });
    if (purpose) numbers[key] = `Blocks ${ranges(blocks.filter((b) => b.purpose === purpose).map((b) => b.number))}`;
  };
  add('open', 'Park or open space', 'OPEN SPACE', blocks.filter((b) => b.purpose === 'OPEN SPACE').map((b) => b.poly), blocks.filter((b) => b.purpose === 'OPEN SPACE').length);
  add('streets', 'Roads', null, input.roads.row, null);
  const lane = laneRow(input.lanes);
  if (lane) rows.push({ key: 'lanes', label: lane.label, count: lane.count, units: null, area: lane.area, percent: pct(lane.area) });
  add('walkways', 'Other: walkways', 'WALKWAY', blocks.filter((b) => b.purpose === 'WALKWAY').map((b) => b.poly), blocks.filter((b) => b.purpose === 'WALKWAY').length);
  for (const use of new Set(blocks.filter((b) => b.use).map((b) => b.purpose))) {
    const own = blocks.filter((b) => b.use && b.purpose === use);
    add(`block:${own[0]!.use}`, `Block: ${use.toLowerCase()}`, use, own.map((b) => b.poly), own.length, own.reduce((t, b) => t + (b.units ?? 0), 0) || null);
  }
  add('remnants', 'Other: remnant blocks', 'REMNANT', blocks.filter((b) => b.purpose === 'REMNANT').map((b) => b.poly), blocks.filter((b) => b.purpose === 'REMNANT').length);
  const bits = sliversOf(input);
  add('slivers', `Other: slivers under ${SLIVER} m\u00b2, not numbered`, null, bits, null);
  if (!bits.length) rows.pop();
  const used = rows.reduce((s, r) => s + r.area, 0);
  const gap = siteArea - used;
  if (Math.abs(gap) > 0.005) rows.push({ key: 'unallocated', label: 'Unallocated', count: null, units: null, area: gap, percent: pct(gap) });
  const area = rows.reduce((s, r) => s + r.area, 0);
  return {
    siteArea, rows, numbers,
    total: { count: rows.reduce((s, r) => s + (r.count ?? 0), 0), units: rows.reduce((s, r) => s + (r.units ?? 0), 0), area, percent: pct(area) },
  };
}

interface Ctx {
  refBearing: { a: Pt; b: Pt; text: string } | null;
  input: DraftPlanSheetInput;
  style: SheetStyle;
  blocks: BlockEntry[];
  curves: CurveRecord[];
}

function drawFeature(s: Sheet, legend: Legend, f: FeatureInput): void {
  const label = f.label ?? f.kind.toUpperCase();
  const id = `feature:${f.kind}`;
  const names: Record<FeatureInput['kind'], string> = {
    building: 'EXISTING BUILDING', structure: 'EXISTING STRUCTURE', railway: 'RAILWAY', watercourse: 'WATERCOURSE', ditch: 'DRAINAGE DITCH', wetland: 'WETLAND', wooded: 'WOODED AREA', other: 'OTHER FEATURE',
  };
  if (Array.isArray(f.geometry)) {
    s.poly('features', f.geometry, false);
    legend.add({ id, label: names[f.kind], swatch: { kind: 'line', layer: 'features' } });
    const m = f.geometry[Math.floor(f.geometry.length / 2)];
    if (m) s.text('features', m, label, s.mm(1.6));
    return;
  }
  s.polygon('features', f.geometry);
  const ang = f.kind === 'wetland' ? 45 : f.kind === 'wooded' ? 135 : f.kind === 'building' || f.kind === 'structure' ? 0 : null;
  if (ang !== null && f.kind !== 'building' && f.kind !== 'structure') hatchPolygon(s, 'hatchPlanting', f.geometry, s.mm(1.6), ang);
  legend.add({ id, label: names[f.kind], swatch: ang !== null && f.kind !== 'building' && f.kind !== 'structure' ? { kind: 'hatch', layer: 'hatchPlanting', outline: 'features', angle: ang } : { kind: 'outline', layer: 'features' } });
  s.text('features', ringCentroidLocal(f.geometry.outer), label, s.mm(1.6), { align: 'center' });
}

/** The rounded corners of the street line where streets meet: not its curves along a street, nor round a turning circle. */
export function streetCornerArcs(roads: Pick<RoadResult, 'row' | 'roads' | 'junctions' | 'bulbs'>): { centre: Pt; radius: number; /** From the centre to the middle of the arc. */ out: Pt }[] {
  const off = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y), widest = Math.max(0, ...roads.roads.map((r) => r.width));
  return roads.row.flatMap((p) => [p.outer, ...p.holes]).flatMap((ring) => ringRuns(ring)).flatMap((r) => {
    if (r.kind !== 'curve' || !r.fit) return [];
    const { centre, radius } = r.fit, mid = { x: (r.a.x + r.b.x) / 2, y: (r.a.y + r.b.y) / 2 }, d = off(mid, centre), j = Math.min(...roads.junctions.map((k) => off(k.at, mid)));
    // The arc bows toward the junction, so its centre is farther from it than its middle is.
    if (!(d > 0) || j > widest + radius || roads.bulbs.some((b) => off(b.centre, mid) < b.streetLineRadius + radius) || !roads.junctions.some((k) => off(k.at, mid) === j && off(k.at, centre) > j) || radius > widest) return [];
    return [{ centre, radius, out: { x: (mid.x - centre.x) / d, y: (mid.y - centre.y) / d } }];
  });
}

/** A walkway's width: its land over its length. */
const walkwayWidth = (p: readonly Polygon[], line: readonly Pt[]) => { const l = line.reduce((t, q, i) => t + (i ? Math.hypot(q.x - line[i - 1]!.x, q.y - line[i - 1]!.y) : 0), 0); return l > 0 ? p.reduce((t, q) => t + coordArea(q), 0) / l : undefined; };

/** How far a curve number may sit from its arc, outside first (paper mm). */
const CURVE_OFFSET_MM = [5, -5, 3, -3, 7] as const;

function drawBody(s: Sheet, legend: Legend, ctx: Ctx): void {
  const { input, style } = ctx;
  const site = input.site;
  const sb = bounds(site.outer);
  const hN = th(s, style, 'number'), hD = th(s, style, 'lotDetail'), hS = th(s, style, 'street');

  // Abutting existing streets, outside the site.
  for (const st of input.abuttingStreets ?? []) {
    if (st.centreline.length < 2) continue;
    if (st.width && st.width > 0) for (const p of bufferLine(st.centreline, st.width / 2)) s.polygon('existingRoad', p);
    else s.poly('existingRoad', st.centreline, false);
    const mid = st.centreline[Math.floor((st.centreline.length - 1) / 2)]!, nxt = st.centreline[Math.floor((st.centreline.length - 1) / 2) + 1] ?? mid;
    const pl = placeAlong(mid, nxt, { side: 'above', gap: s.mm(0.5), height: hD, t: 0.5 });
    s.text('roadLabels', pl.at, `${st.name}${st.width ? ` (${Number(st.width.toFixed(2))} m)` : ''}${st.status ? `, ${st.status.toUpperCase()}` : ''}`, hD * 1.2, { rotation: pl.rotation, align: 'center' });
    legend.add({ id: 'existingRoad', label: 'EXISTING ABUTTING STREET', swatch: { kind: 'line', layer: 'existingRoad' } });
  }

  s.polygon('siteBoundary', site);
  legend.add({ id: 'boundary', label: input.plain ? 'SITE BOUNDARY' : 'SITE BOUNDARY (TO BE CERTIFIED BY AN OLS)', swatch: { kind: 'line', layer: 'siteBoundary' } });
  for (const p of input.roads.row) s.polygon('roadRow', p);
  legend.add({ id: 'row', label: 'PROPOSED STREET LIMIT', swatch: { kind: 'line', layer: 'roadRow' } });
  for (const b of input.blocks ?? input.roads.blocks) s.polygon('blocks', b);
  legend.add({ id: 'block', label: 'BLOCK LIMIT', swatch: { kind: 'line', layer: 'blocks' } });

  // Proposed streets: centrelines and curves. Names, widths and curve numbers come last, where there is room.
  ctx.curves.length = 0;
  input.roads.roads.forEach((r, i) => {
    s.poly('roadCentre', r.centreline, false);
    for (const c of detectArcs(r.centreline)) {
      const rec: CurveRecord = { ...c, id: `C${ctx.curves.length + 1}`, road: placeholderStreetName(i) };
      ctx.curves.push(rec);
    }
  });
  drawLanes(s, input.lanes, hD * 1.3);
  legend.add({ id: 'centre', label: input.lanes?.length ? 'STREET OR LANE CENTRELINE' : 'STREET CENTRELINE', swatch: { kind: 'line', layer: 'roadCentre' } });

  // Lots.
  const rowSegs = segsOf(input.roads.row);
  const ah = new Set(input.affordableLots ?? []);
  for (const lot of input.lots.lots) {
    s.polygon('lots', lot.polygon);
    drawLotLabels(s, lot, rowSegs, {
      numberH: hN, detailH: hD, showDims: true, dimDecimals: DRAFT_PLAN_DEFAULTS.lotDimDecimals,
      frontDim: input.lotDimensions ?? true, tag: ah.has(lot.number) ? 'AH' : undefined,
    });
    if (lot.envelope && !input.plain) s.polygon('envelopes', lot.envelope);
  }
  legend.add({ id: 'lot', label: input.plain ? 'LOT: NUMBER, AREA, FRONTAGE x DEPTH' : 'LOT LINE (LOT NUMBER, AREA, FRONTAGE x DEPTH)', swatch: { kind: 'line', layer: 'lots' } });
  if (!input.plain && input.lots.lots.some((l) => l.envelope)) legend.add({ id: 'envelope', label: 'BUILDING ENVELOPE (INFORMATION)', swatch: { kind: 'line', layer: 'envelopes' } });
  if (ah.size) legend.add({ id: 'ah', label: 'AH: PROPOSED AFFORDABLE HOUSING UNIT', swatch: { kind: 'symbol', layer: 'lotLabels', draw: (sh, c, size) => sh.text('lotLabels', { x: c.x, y: c.y - size * 0.25 }, 'AH', size * 0.6, { align: 'center' }) } });

  for (const p of sliversOf(input)) s.polygon('remnants', p);
  // Other blocks.
  for (const b of ctx.blocks) {
    const layer = b.purpose === 'OPEN SPACE' ? 'openSpace' : b.purpose === 'WALKWAY' ? 'walkways' : b.use === 'conservation' ? 'openSpace' : b.use ? 'blocks' : 'remnants';
    s.polygon(layer, b.poly);
    if (b.purpose === 'OPEN SPACE') hatchPolygon(s, 'hatchPlanting', b.poly, s.mm(2), 45);
    const c = ringCentroidLocal(b.poly.outer);
    const at = pointInPolygon(c, b.poly) ? c : b.poly.outer[0]!;
    const rot = longAxisRotation(b.poly), rr = (rot * Math.PI) / 180;
    const up = { x: -Math.sin(rr), y: Math.cos(rr) };
    const put = (k: number, text: string, h: number) => s.text('lotLabels', { x: at.x + up.x * k, y: at.y + up.y * k }, text, h, { rotation: rot, align: 'center' });
    put(hD * 1.2, `BLOCK ${b.number}`, hN);
    // A block to be built under its own site plan shows its use, homes and area; its buildings are on the site plan.
    put(-hD * 0.2, b.width ? `${b.purpose} ${b.width.toFixed(1)} m WIDE` : b.purpose, hD);
    if (b.units) put(-hD * 1.6, `${b.units} UNITS`, hD);
    put(-hD * (b.units ? 3 : 1.6), `${(coordArea(b.poly) / 10000).toFixed(4)} ha`, hD);
    if (b.purpose === 'OPEN SPACE') legend.add({ id: 'open', label: 'OPEN SPACE BLOCK', swatch: { kind: 'hatch', layer: 'hatchPlanting', outline: 'openSpace', angle: 45 } });
    if (b.purpose === 'WALKWAY') legend.add({ id: 'walk', label: 'WALKWAY BLOCK', swatch: { kind: 'line', layer: 'walkways' } });
    if (b.use === 'conservation') legend.add({ id: 'natural', label: 'NATURAL AREA', swatch: { kind: 'outline', layer: 'openSpace' } });
    if (b.purpose === 'REMNANT') legend.add({ id: 'remnant', label: 'REMNANT BLOCK', swatch: { kind: 'line', layer: 'remnants' } });
  }

  // 0.3 m reserves and corner roundings, when supplied.
  for (const p of input.reserves ?? []) {
    s.polygon('reserves', p);
    const c = ringCentroidLocal(p.outer);
    const pb = bounds(p.outer);
    const out = { x: c.x + (pb.maxX - pb.minX > pb.maxY - pb.minY ? 0 : s.mm(6)), y: c.y + (pb.maxX - pb.minX > pb.maxY - pb.minY ? s.mm(4) : 0) };
    s.line('reserves', c, out);
    s.text('reserves', out, '0.3 m RESERVE', hD);
    legend.add({ id: 'reserve', label: '0.3 m RESERVE', swatch: { kind: 'line', layer: 'reserves' } });
  }
  for (const p of input.cornerRoundings ?? []) {
    s.polygon('daylight', p);
    hatchPolygon(s, 'hatchPlanting', p, s.mm(0.8), 45);
    const edges = p.outer.map((a, i) => Math.hypot(p.outer[(i + 1) % p.outer.length]!.x - a.x, p.outer[(i + 1) % p.outer.length]!.y - a.y)).sort((x, y) => x - y);
    const c = ringCentroidLocal(p.outer);
    s.text('daylight', { x: c.x + s.mm(2), y: c.y + s.mm(2) }, `${edges[0]!.toFixed(1)} x ${(edges[1] ?? edges[0]!).toFixed(1)}`, hD);
    legend.add({ id: 'rounding', label: 'CORNER ROUNDING (DAYLIGHT TRIANGLE)', swatch: { kind: 'hatch', layer: 'hatchPlanting', outline: 'daylight', angle: 45 } });
  }

  // Features and contours.
  for (const f of input.features ?? []) drawFeature(s, legend, f);
  for (const c of input.contours ?? []) {
    s.poly('contours', c.points, false);
    const m = c.points[Math.floor(c.points.length / 2)];
    if (m) s.text('contours', m, c.elevation.toFixed(1), hD * 0.9);
    legend.add({ id: 'contour', label: 'EXISTING CONTOUR (m)', swatch: { kind: 'line', layer: 'contours' } });
  }

  // Street names with their widths, then curve numbers beside the arcs.
  const room = new LabelRoom(s), metres = (w: number) => `${Number(w.toFixed(2))} m`;
  streetLabels(s, room, input.roads.roads, { name: placeholderStreetName, height: hS, gap: hS * 0.45, width: { text: metres, height: hD * 1.3 } }).forEach((l, i) => {
    if (!l) return;
    s.text('roadLabels', l.name.at, placeholderStreetName(i), hS, { rotation: l.name.rotation, align: 'center' });
    s.text('roadLabels', l.width.at, metres(input.roads.roads[i]!.width), hD * 1.3, { rotation: l.width.rotation, align: 'center' });
  });
  for (const c of ctx.curves) {
    const line = input.roads.roads.find((r, i) => placeholderStreetName(i) === c.road)!.centreline, h = hD * 1.2, places: { at: Pt; box: ReturnType<typeof textBox> }[] = [];
    const middle = (c.startIndex + c.endIndex) / 2;
    const order = Array.from({ length: c.endIndex - c.startIndex + 1 }, (_, i) => c.startIndex + i).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || a - b);
    for (const i of order) for (const out of CURVE_OFFSET_MM) {
      const m = line[i]!, ox = m.x - c.centre.x, oy = m.y - c.centre.y, ol = Math.hypot(ox, oy) || 1, at = { x: m.x + (ox / ol) * s.mm(out), y: m.y + (oy / ol) * s.mm(out) };
      places.push({ at, box: textBox(at, c.id, h) });
    }
    s.text('roadLabels', room.place(places).at, c.id, h, { align: 'center' });
  }

  // The radius of each rounded street corner, in the street, where there is room for it.
  for (const c of streetCornerArcs(input.roads)) {
    const text = `R ${c.radius.toFixed(1)}`, half = (textWidth(text, hD) * Math.abs(c.out.x) + hD * Math.abs(c.out.y)) / 2;
    const at = [0.8, 2, 3.5].map((mm) => { const d = c.radius + half + s.mm(mm); return { x: c.centre.x + c.out.x * d, y: c.centre.y + c.out.y * d - hD / 2 }; }).find((p) => room.free(textBox(p, text, hD)));
    if (at) { room.take(textBox(at, text, hD)); s.text('roadLabels', at, text, hD, { align: 'center' }); legend.add({ id: 'corner', label: 'R: RADIUS OF A STREET CORNER AT THE STREET LINE (m)', swatch: { kind: 'symbol', layer: 'roadLabels', draw: (sh, q, size) => sh.text('roadLabels', { x: q.x, y: q.y - size * 0.25 }, 'R', size * 0.6, { align: 'center' }) } }); }
  }

  // Existing uses of adjoining lands (s. 51(17)(e)), one label per side.
  const gap = s.mm(4), lh = th(s, style, 'note');
  const cx = (sb.minX + sb.maxX) / 2, cy = (sb.minY + sb.maxY) / 2;
  const adj = input.adjoining ?? {};
  const text = (side: 'N' | 'E' | 'S' | 'W') => `ADJOINING LAND (${side}): EXISTING USE: ${adj[side] ?? `[${TO_BE_PROVIDED.toUpperCase()}]`}`;
  // A plain plan has no blanks to fill in: only what is known is written.
  const known = (side: 'N' | 'E' | 'S' | 'W') => !input.plain || !!adj[side];
  // The boundary notes of a full sheet lie nearest the line, so the adjoining use goes outside them.
  const off = input.plain ? gap : gap + lh * 4.5;
  if (known('N')) s.text('adjacent', { x: cx, y: sb.maxY + off }, text('N'), lh, { align: 'center' });
  if (known('S')) s.text('adjacent', { x: cx, y: sb.minY - off - lh }, text('S'), lh, { align: 'center' });
  if (known('E')) s.text('adjacent', { x: sb.maxX + off + lh, y: cy }, text('E'), lh, { align: 'center', rotation: 90 });
  if (known('W')) s.text('adjacent', { x: sb.minX - off, y: cy }, text('W'), lh, { align: 'center', rotation: 90 });
  for (const l of input.adjoiningLabels ?? []) s.text('adjacent', l.at, `ADJOINING: ${l.text}`, lh);

  if (input.plain) return;

  // Boundary certification callout along the longest boundary edge, outside the site.
  const ring = site.outer;
  let best = 0, bi = 0;
  ring.forEach((a, i) => { const d = Math.hypot(ring[(i + 1) % ring.length]!.x - a.x, ring[(i + 1) % ring.length]!.y - a.y); if (d > best) { best = d; bi = i; } });
  const a = ring[bi]!, b = ring[(bi + 1) % ring.length]!;
  const side = sideOutside(a, b);
  const pl = placeAlong(a, b, { side, gap: gap + lh * 2.5, height: lh * 0.9 });
  s.text('adjacent', pl.at, 'BOUNDARY OF THE LAND TO BE CERTIFIED BY AN ONTARIO LAND SURVEYOR', lh * 0.9, { rotation: pl.rotation, align: 'center' });

  // Reference bearing, labelled on the longest boundary line (Ottawa Terms of Reference), outside and nearer the line than the callout.
  if (ctx.refBearing) {
    const rb = ctx.refBearing;
    const sd = sideOutside(rb.a, rb.b);
    const q = placeAlong(rb.a, rb.b, { side: sd, gap: gap * 0.6, height: lh });
    s.text('adjacent', q.at, `REFERENCE BEARING ${rb.text} (COMPUTED FROM DRAWING GEOMETRY)`, lh, { rotation: q.rotation, align: 'center' });
  }
}

/** The longest boundary edge and its northward quadrant bearing. */
export function referenceBearing(ring: readonly Pt[], step = 1): { a: Pt; b: Pt; text: string } | null {
  let best = 0, bi = -1;
  ring.forEach((a, i) => { const d = Math.hypot(ring[(i + 1) % ring.length]!.x - a.x, ring[(i + 1) % ring.length]!.y - a.y); if (d > best) { best = d; bi = i; } });
  if (bi < 0) return null;
  const a = ring[bi]!, b = ring[(bi + 1) % ring.length]!;
  return { a, b, text: formatQuadrant(canonicalAzimuth(a, b).az, step) };
}

/** Brampton-style lot table: lot or block number, area (m2), frontage (m), land use. Frontage is the street-line length computed from the drawing. */
export function lotTableRows(input: DraftPlanSheetInput, blocks: { number: number; purpose: string; poly: Polygon }[]): string[][] {
  const row = segsOf(input.roads.row);
  const frontage = (poly: Polygon) => { const c = frontChain(poly.outer, row); return c && c.length > 0 ? c.length.toFixed(2) : '-'; };
  const rows: string[][] = [['LOT / BLOCK', 'AREA (m\u00b2)', 'FRONTAGE (m)', 'LAND USE']];
  for (const l of input.lots.lots) rows.push([`LOT ${l.number}`, coordArea(l.polygon).toFixed(2), frontage(l.polygon), (input.typologyLabels?.[l.typology] ?? KIND_LABEL[l.kind] ?? l.kind).toUpperCase()]);
  for (const b of blocks) rows.push([`BLOCK ${b.number}`, coordArea(b.poly).toFixed(2), frontage(b.poly), b.purpose]);
  return rows;
}

function standardRows(ctx: Ctx, keyPlan: KeyPlanResult): string[][] {
  const { input } = ctx;
  const info = input.info ?? {};
  const tbp = `[${TO_BE_PROVIDED.toUpperCase()}]`;
  const adj = ['N', 'E', 'S', 'W'].map((k) => `${k}: ${input.adjoining?.[k as 'N'] ?? tbp}`).join('; ');
  const streets = (input.abuttingStreets ?? []).map((s) => s.name).join(', ') || tbp;
  const ahLots = (input.affordableLots ?? []).length ? `Lots ${ranges(input.affordableLots!)} marked AH` : info.affordableHousing ?? DRAFT_PLAN_DEFAULTS.affordableHousingText;
  return [
    ['ITEM', 'REQUIRED BY S. 51(17)', 'WHERE SHOWN OR INFORMATION'],
    ['(a)', 'Boundaries of the land, certified by an Ontario land surveyor', 'Heavy outline on plan. To be certified by an OLS: surveyor\'s certificate is a placeholder.'],
    ['(b)', 'Locations, widths and names of proposed highways and abutting existing highways', `Shown on plan (names are placeholders, widths in metres). Abutting existing: ${streets}`],
    ['(c)', 'Key plan, scale not less than 1 cm to 100 m', `Key plan at 1:${keyPlan.scale.toLocaleString('en-CA')}: adjacent owned land, adjacent subdivisions, lot and concession lines (placeholders)`],
    ['(d)', 'Purpose for which the proposed lots are to be used', 'Land use schedule (uses, lot and block numbers, units, area in hectares)'],
    ['(e)', 'Existing uses of all adjoining lands', `Labelled around the plan. ${adj}`],
    ['(f)', 'Approximate dimensions and layout of the proposed lots', 'Shown on plan: lot number, area, frontage x depth, frontage dimension strings'],
    ['(f.1)', 'Affordable housing units, if proposed: shape, dimensions and location', ahLots],
    ['(g)', 'Natural and artificial features within or adjacent to the land', (input.features ?? []).length ? 'Shown on plan (see legend)' : info.features ?? TO_BE_PROVIDED],
    ['(h)', 'Availability and nature of domestic water supplies', info.water ?? TO_BE_PROVIDED],
    ['(i)', 'Nature and porosity of the soil', info.soil ?? TO_BE_PROVIDED],
    ['(j)', 'Existing contours or elevations', (input.contours ?? []).length ? 'Shown on plan (see legend)' : info.contours ?? TO_BE_PROVIDED],
    ['(k)', 'Municipal services available or to be available', info.services ?? TO_BE_PROVIDED],
    ['(l)', 'Restrictions affecting the land, including restrictive covenants and easements', info.restrictions ?? TO_BE_PROVIDED],
  ];
}

export function buildDraftPlanSheet(input0: DraftPlanSheetInput): { drawing: Drawing; info: DraftPlanSheetInfo } {
  const input: DraftPlanSheetInput = { ...input0, crs: input0.crs ?? (input0.crsPreset ? { label: CRS_PRESETS[input0.crsPreset].label } : undefined) };
  const scale = input.scale ?? DRAFT_PLAN_DEFAULTS.scale;
  const step = 1;
  const style = input.style ?? withStyle(STYLE_DRAFT);
  const layers = styledLayers(style, input.layerMap);
  const D = DRAFT_PLAN_DEFAULTS;
  const margin = style.marginMm;
  const colW = D.columnWidthMm, gapMm = 8, pad = D.paddingMm;
  const sb = bounds(input.site.outer);
  const mm = (v: number) => (v * scale) / 1000;
  const siteWmm = ((sb.maxX - sb.minX) * 1000) / scale, siteHmm = ((sb.maxY - sb.minY) * 1000) / scale;

  // Number the blocks that are not lots.
  const continueFrom = (input.blocksContinueLots ?? D.blocksContinueLots) ? Math.max(0, ...input.lots.lots.map((l) => l.number)) : 0;
  const blocks: BlockEntry[] = [];
  let bn = continueFrom;
  (input.openSpace ?? []).forEach((p, i) => blocks.push({ number: ++bn, purpose: 'OPEN SPACE', poly: p, openIdx: i }));
  for (const w of input.walkways ?? []) for (const p of w.polygon) blocks.push({ number: ++bn, purpose: 'WALKWAY', poly: p, ...(w.centreline ? { width: walkwayWidth(w.polygon, w.centreline) } : {}) });
  for (const r of input.lots.remnants) if (!isSliver(r)) blocks.push(r.use === 'park' && !r.planned ? { number: ++bn, purpose: 'OPEN SPACE', poly: r.polygon } : r.use === 'walkway' ? { number: ++bn, purpose: 'WALKWAY', poly: r.polygon } : r.use ? { number: ++bn, purpose: blockPurpose(r.use), poly: r.polygon, use: r.use, units: (r.planned && input.blockUnits?.[r.planned]) || undefined } : { number: ++bn, purpose: 'REMNANT', poly: r.polygon });
  for (const p of input.roads.remnants) if (!isSliver({ polygon: p })) blocks.push({ number: ++bn, purpose: 'REMNANT', poly: p });

  const ctx: Ctx = { input, style, blocks, curves: [], refBearing: input.referenceBearing === false ? null : referenceBearing(input.site.outer, step) };
  const schedule = draftLandUse(input, blocks);

  // Dry run of the body: learns the legend and curves before the layout is fixed.
  const dry = new Sheet(scale, layers);
  const legend0 = new Legend();
  drawBody(dry, legend0, ctx);
  const curves = [...ctx.curves];
  if (input.plain) {
    const { drawing, sheetMm } = finishPlain(dry, 'CONCEPT DRAFT PLAN. NOT A SURVEY AND NOT FOR SUBMISSION. DIMENSIONS IN METRES, FROM THE DRAWING.', input.surveyNotes);
    return {
      drawing,
      info: {
        sheet: 'Plan only', sheetMm, scale, fits: true, keyPlan: null, curves, schedule, legend: legend0.entries.map((e) => e.label), key: legend0,
        blocks: blocks.map((b) => ({ number: b.number, purpose: b.purpose, area: coordArea(b.poly) })), referenceBearing: ctx.refBearing?.text ?? null, advisories: [], lotTable: null,
      },
    };
  }

  const panels = {
    keyPlan: (s: Sheet, at: Pt) => drawKeyPlan(s, style, at, D.keyPlanWidthMm, input.site, { scale: D.keyPlanScale, ...(input.keyPlan ?? {}), streets: input.keyPlan?.streets ?? input.abuttingStreets }),
    legend: (s: Sheet, at: Pt, lg: Legend) => lg.draw(s, style, at, colW),
    schedule: (s: Sheet, at: Pt) => addTable(s, at, [{ width: 34 }, { width: 42 }, { width: 10, align: 'right' }, { width: 12, align: 'right' }, { width: 20, align: 'right' }, { width: 14, align: 'right' }, { width: 14, align: 'right' }], scheduleRows(schedule), { headerRows: 1, title: 'LAND USE SCHEDULE', textMm: 1.8, wrap: true }),
    coords: (s: Sheet, at: Pt) => coordBlock(s, style, at, input),
    owner: (s: Sheet, at: Pt) => boxedBlock(s, style, at, colW, "OWNER'S AUTHORIZATION (PLACEHOLDER)", [
      `[OWNER'S AUTHORIZATION PLACEHOLDER] The registered owner authorizes [FIRM NAME] to prepare and submit this draft plan of subdivision to [MUNICIPALITY] for approval.`,
      'Owner: ______________________   Signature: ______________   Date: __________',
    ]),
    surveyor: (s: Sheet, at: Pt) => boxedBlock(s, style, at, colW, "SURVEYOR'S CERTIFICATE (PLACEHOLDER)", [
      '[OLS CERTIFICATE PLACEHOLDER: to be completed and signed by an Ontario Land Surveyor]',
      `${D.surveyorSpecimenNote}: ${D.surveyorSpecimen}`,
      '[SEAL PLACEHOLDER: EMPTY. THIS SHEET CARRIES NO SEAL.]',
      'Ontario Land Surveyor: ____________________   Signature: ______________   Date: __________',
    ]),
    approval: (s: Sheet, at: Pt) => boxedBlock(s, style, at, colW, 'DRAFT APPROVAL CERTIFICATE (PLACEHOLDER)', [
      '[APPROVAL AUTHORITY CERTIFICATE PLACEHOLDER: wording to be supplied by the approval authority]',
      'File No.: ____________   Date: __________',
    ]),
    titleBlock: (s: Sheet, at: Pt) => {
      const t = input.title ?? {};
      const hdr = labelValueBlock(s, style, at, colW, [
        ['PROJECT', t.project ?? 'PROJECT TITLE'],
        ['DRAWING', 'DRAFT PLAN OF SUBDIVISION'],
        ['OWNER', t.owner ?? '[OWNER PLACEHOLDER]'],
        ['FIRM', t.firm ?? '[PREPARER PLACEHOLDER]'],
        ['SCALE', `1:${scale}`],
        ['DATE', t.date ?? 'YYYY-MM-DD'],
        ['REVISIONS', '[REVISION TABLE PLACEHOLDER]'],
        ['FILE NO.', t.fileNo ?? '[FILE NO. PLACEHOLDER]'],
        ['SHEET', t.sheet ?? '1 OF 1'],
        ['DRAWN BY', t.drawnBy ?? 'PLACEHOLDER'],
      ], { emphasiseRow: 1 });
      const dh = paragraphs(s, 'titleBlock', { x: at.x + mm(1.5), y: at.y - hdr - mm(1) }, colW - 3, [D.disclaimer], th(s, style, 'note') * 0.9);
      return hdr + dh + mm(3);
    },
  };

  // Column and strip heights, from scratch sheets.
  const scratch = new Sheet(scale, layers);
  const O: Pt = { x: 0, y: 0 };
  const hKey = panels.keyPlan(new Sheet(scale, layers), O).height;
  const hLegend = panels.legend(new Sheet(scale, layers), O, legend0);
  const hSched = panels.schedule(new Sheet(scale, layers), O);
  const hCoords = input.crs ? panels.coords(new Sheet(scale, layers), O) : 0;
  const hOwner = panels.owner(new Sheet(scale, layers), O);
  const hSurv = panels.surveyor(new Sheet(scale, layers), O);
  const hAppr = input.toronto ? panels.approval(new Sheet(scale, layers), O) : 0;
  const hTitle = panels.titleBlock(new Sheet(scale, layers), O);
  const gapM = mm(5);
  const colH = hKey + hLegend + hSched + hCoords + hOwner + hSurv + hAppr + hTitle + gapM * (6 + (input.crs ? 1 : 0) + (input.toronto ? 1 : 0));
  void scratch;

  // Strip under the body: s. 51(17) checklist, notes, curve table.
  const checkRows = standardRows(ctx, { height: 0, scale: Math.min(D.keyPlanScale, input.keyPlan?.scale ?? D.keyPlanScale), clamped: false, siteFits: true });
  const checkTable = (s: Sheet, at: Pt) => addTable(s, at, [{ width: 12 }, { width: 70 }, { width: 120 }], checkRows, { headerRows: 1, title: 'INFORMATION REQUIRED UNDER S. 51(17) OF THE PLANNING ACT', textMm: 1.8, wrap: true });
  const hCheck = checkTable(new Sheet(scale, layers), O);
  const advisories = input.parkBlocks?.length
    ? parkAdvisories(
      input.parkBlocks.flatMap((pb) => { const b = blocks.find((x) => x.openIdx === pb.openSpaceIndex); return b ? [{ number: b.number, poly: b.poly, type: pb.type }] : []; }),
      segsOf(input.roads.row), input.parkGuidelines ?? [],
    )
    : [];
  const notesText = notesLines(input, curves, ctx.refBearing?.text ?? null, advisories);
  const noteBlock = (s: Sheet, at: Pt) => boxedBlock(s, style, at, 130, 'NOTES', notesText, { layer: 'notes' });
  const hNotes = noteBlock(new Sheet(scale, layers), O);
  const curveRows = (): string[][] => [['CURVE', 'RADIUS (m)', 'ARC (m)', 'CHORD (m)', 'CHORD BEARING', 'DELTA'], ...curves.map((c) => [c.id, c.radius.toFixed(2), c.arcLength.toFixed(2), c.chordLength.toFixed(2), formatDms(c.chordBearing), formatDms(c.delta)])];
  const curveCols = [{ width: 14 }, { width: 22, align: 'right' as const }, { width: 22, align: 'right' as const }, { width: 22, align: 'right' as const }, { width: 28, align: 'right' as const }, { width: 22, align: 'right' as const }];
  const curveTable = (s: Sheet, at: Pt) => addTable(s, at, curveCols, curveRows(), { headerRows: 1, title: 'CURVE DATA (STREET CENTRELINES)', textMm: 1.6 });
  const hCurve = curves.length ? curveTable(new Sheet(scale, layers), O) : 0;
  const ltRows = input.lotTable ? lotTableRows(input, blocks) : null;
  const ltPer = input.lotTableRowsPerColumn ?? 80;
  const ltChunks: string[][][] = [];
  if (ltRows) for (let i = 1; i < ltRows.length; i += ltPer) ltChunks.push(ltRows.slice(i, i + ltPer));
  const ltTable = (s: Sheet, at: Pt, ci: number) => addTable(s, at, [{ width: 24 }, { width: 28, align: 'right' }, { width: 26, align: 'right' }, { width: 48 }], [ltRows![0]!, ...ltChunks[ci]!], { headerRows: 1, title: ci === 0 ? 'LOT AND BLOCK TABLE (COMPUTED FROM DRAWING GEOMETRY, NOT SURVEYED)' : 'LOT AND BLOCK TABLE (CONTINUED)', textMm: 1.5 });
  const hLt = ltChunks.length ? Math.max(...ltChunks.map((_, i) => ltTable(new Sheet(scale, layers), O, i))) : 0;
  const stripWmm = 204 + 6 + 130 + (curves.length ? 6 + 130 : 0) + ltChunks.length * 132;
  const stripH = Math.max(hCheck, hNotes, hCurve, hLt);

  // Title region above the body.
  const titleHmm = 40;
  const bodyWmm = siteWmm + 2 * pad, bodyHmm = siteHmm + 2 * pad;
  const leftW = Math.max(bodyWmm, stripWmm);
  const needW = 2 * margin + leftW + gapMm + colW;
  const needH = Math.max(2 * margin + titleHmm + bodyHmm + 20 + stripH / mm(1), 2 * margin + colH / mm(1));
  const order = input.sheet ? [input.sheet] : [...D.sheets];
  let name = order[order.length - 1]!, W = SHEETS_MM[name]!.w, H = SHEETS_MM[name]!.h, fits = false;
  for (const n of order) {
    const sz = SHEETS_MM[n]!;
    if (sz.w >= needW && sz.h >= needH) { name = n; W = sz.w; H = sz.h; fits = true; break; }
  }
  if (!fits) { name = order[order.length - 1]!; W = Math.max(SHEETS_MM[name]!.w, needW); H = Math.max(SHEETS_MM[name]!.h, needH); }

  // Real drawing. Paper origin in model space puts the site where the layout says.
  const s = new Sheet(scale, layers);
  const bx = margin + pad + (leftW - bodyWmm) / 2;
  const by = H - margin - titleHmm - pad - siteHmm;
  const P = new Paper(s, { x: sb.minX - mm(bx), y: sb.minY - mm(by) });
  const legend = new Legend();
  drawBody(s, legend, ctx);
  const cl = P.x(W - margin - colW);
  let cy = P.y(H - margin);

  // Right column, top to bottom; title block at the foot.
  const kp = panels.keyPlan(s, { x: cl, y: cy });
  cy -= kp.height + gapM;
  cy -= panels.legend(s, { x: cl, y: cy }, legend) + gapM;
  cy -= panels.schedule(s, { x: cl, y: cy }) + gapM;
  if (input.crs) cy -= panels.coords(s, { x: cl, y: cy }) + gapM;
  cy -= panels.owner(s, { x: cl, y: cy }) + gapM;
  cy -= panels.surveyor(s, { x: cl, y: cy }) + gapM;
  if (input.toronto) cy -= panels.approval(s, { x: cl, y: cy }) + gapM;
  panels.titleBlock(s, { x: cl, y: P.y(margin) + hTitle });

  // Title, banner, north arrow, scale bar, strip.
  const tx = P.x(margin + 6);
  let ty = P.y(H - margin - 4);
  const L = input.legal ?? {};
  const ph = (v: string | undefined, name: string) => v ?? `[${name}]`;
  s.text('titleBlock', { x: tx, y: ty - th(s, style, 'title') }, 'DRAFT PLAN OF SUBDIVISION OF', th(s, style, 'title'));
  ty -= th(s, style, 'title') * 1.7;
  const where = `${L.part ? L.part.toUpperCase() : 'PART'} OF LOT ${ph(L.lot, 'LOT')}, CONCESSION ${ph(L.concession, 'CONCESSION')}, GEOGRAPHIC TOWNSHIP OF ${ph(L.township, 'TOWNSHIP')}, ${ph(L.municipality, 'MUNICIPALITY')}${L.upperTier ? `, ${L.upperTier}` : ''}`;
  for (const line of paragraphsLines(s, where, mm(leftW - 12), th(s, style, 'heading'))) { s.text('titleBlock', { x: tx, y: ty - th(s, style, 'heading') }, line, th(s, style, 'heading')); ty -= th(s, style, 'heading') * 1.5; }
  s.text('titleBlock', { x: tx, y: ty - th(s, style, 'body') }, D.banner, th(s, style, 'body'));
  addNorthArrow(s, P.pt(bx + siteWmm + pad - 12, by + siteHmm + pad - 12 + 2), 14);
  addScaleBar(s, P.pt(bx, by - pad + 6), 60);

  let sx = P.x(margin + 6);
  const sy = P.y(by - pad - 4 - 12);
  checkTable(s, { x: sx, y: sy });
  sx += mm(204 + 6);
  noteBlock(s, { x: sx, y: sy });
  sx += mm(130 + 6);
  if (curves.length) { curveTable(s, { x: sx, y: sy }); sx += mm(136); }
  ltChunks.forEach((_, i) => { ltTable(s, { x: sx, y: sy }, i); sx += mm(132); });

  // Margin line and page.
  s.rect('frame', P.x(margin), P.y(margin), mm(W - 2 * margin), mm(H - 2 * margin));
  const d = s.drawing;
  d.extents = { min: P.pt(0, 0), max: P.pt(W, H) };
  d.page = { w: W, h: H, margin };
  const info: DraftPlanSheetInfo = {
    sheet: name, sheetMm: { w: W, h: H }, scale, fits, keyPlan: kp, curves, schedule,
    legend: legend.entries.map((e) => e.label), key: legend,
    blocks: blocks.map((b) => ({ number: b.number, purpose: b.purpose, area: coordArea(b.poly) })),
    referenceBearing: ctx.refBearing?.text ?? null, advisories, lotTable: ltRows,
  };
  return { drawing: d, info };
}

export const draftPlanSheet = (input: DraftPlanSheetInput): Drawing => buildDraftPlanSheet(input).drawing;

function paragraphsLines(s: Sheet, text: string, width: number, h: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (line && t.length * h * 0.62 > width) { out.push(line); line = w; } else line = t;
  }
  out.push(line);
  void s;
  return out;
}

function scheduleRows(sc: LandUseSchedule & { numbers?: Record<string, string> }): string[][] {
  const rows: string[][] = [['LAND USE', 'LOTS / BLOCKS', 'NO.', 'UNITS', 'AREA (ha)', '% OF SITE', 'UNITS/ha']];
  for (const r of sc.rows) {
    const ha = r.area / 10000;
    rows.push([r.label, sc.numbers?.[r.key] ?? '', r.count === null ? '' : String(r.count), r.units === null ? '' : String(r.units), ha.toFixed(4), r.percent.toFixed(1), r.units ? (r.units / ha).toFixed(1) : '']);
  }
  rows.push(['TOTAL', '', String(sc.total.count), String(sc.total.units), (sc.total.area / 10000).toFixed(4), sc.total.percent.toFixed(1), sc.total.units ? (sc.total.units / (sc.total.area / 10000)).toFixed(1) : '']);
  return rows;
}

function notesLines(input: DraftPlanSheetInput, curves: CurveRecord[], refBearing: string | null, advisories: ParkAdvisory[]): string[] {
  const out = [
    'ALL DIMENSIONS ARE IN METRES. AREAS ARE IN HECTARES UNLESS SHOWN IN SQUARE METRES.',
    'STREET NAMES ARE PLACEHOLDERS. LOT AND BLOCK DIMENSIONS ARE APPROXIMATE.',
    refBearing
      ? `REFERENCE BEARING: ${refBearing}, LABELLED ON THE LONGEST BOUNDARY LINE. COMPUTED FROM THE DRAWING GEOMETRY; TO BE CONFIRMED BY THE ONTARIO LAND SURVEYOR.`
      : 'REFERENCE BEARING: [TO BE IDENTIFIED BY THE ONTARIO LAND SURVEYOR].',
  ];
  if (input.crs) {
    const preset = input.crsPreset ? CRS_PRESETS[input.crsPreset] : null;
    out.push(`COORDINATES ARE IN ${input.crs.label.toUpperCase()}.${input.crs.gridScaleFactor ? ` GRID SCALE FACTOR: ${input.crs.gridScaleFactor}.` : ' GRID SCALE FACTOR: [USER INPUT].'}`);
    if (preset) out.push(`COORDINATE REFERENCE IS A USER CHOICE (${preset.note.toUpperCase()})`);
  } else out.push('COORDINATE REFERENCE: [USER INPUT]. PRESETS: MTM ZONE 9 NAD83 (OTTAWA), UTM ZONE 17 NAD83 (BRAMPTON).');
  if (curves.length) out.push('CURVE DATA IS COMPUTED FROM THE DRAWING GEOMETRY.');
  out.push('THIS SHEET CARRIES NO SEAL. AN ONTARIO LAND SURVEYOR ISSUES THE EMBOSSED ORIGINAL OF A PLAN OF SUBDIVISION.');
  if (input.surveyNotes?.length) out.push(...input.surveyNotes);
  const msgs = advisories.flatMap((a) => a.messages);
  if (msgs.length) out.push('PARK BLOCK ADVISORIES (NON-BLOCKING, FOR REVIEW ONLY):', ...msgs);
  out.push(METRIC_NOTE);
  return out;
}

function coordBlock(s: Sheet, style: SheetStyle, at: Pt, input: DraftPlanSheetInput): number {
  const sb = bounds(input.site.outer);
  const corners: [string, Pt][] = [['SW', { x: sb.minX, y: sb.minY }], ['SE', { x: sb.maxX, y: sb.minY }], ['NE', { x: sb.maxX, y: sb.maxY }], ['NW', { x: sb.minX, y: sb.maxY }]];
  const rows: string[][] = [['CORNER', 'EASTING (m)', 'NORTHING (m)']];
  for (const [k, c] of corners) {
    let best = input.site.outer[0]!, bd = Infinity;
    for (const p of input.site.outer) { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; best = p; } }
    rows.push([k, best.x.toFixed(3), best.y.toFixed(3)]);
  }
  const h = addTable(s, at, [{ width: 24 }, { width: 50, align: 'right' }, { width: 50, align: 'right' }], rows, { headerRows: 1, title: `MAIN CORNER COORDINATES: ${input.crs!.label.toUpperCase()}`, textMm: 1.8 });
  void style; void azimuthDeg;
  return h;
}
