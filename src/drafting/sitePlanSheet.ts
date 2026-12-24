/**
 * Site plan sheet: the "common denominator Ontario site plan" of
 * research/site-plan-standards.md (7.2 to 7.9). Same `Drawing` model as the
 * other builders, with `drawing.page` set.
 *
 * Content: property lines (heaviest, chain line) with computed bearings and
 * lengths, corner pins, building footprints (hatched) with setbacks
 * dimensioned to every lot line, entrances, parking with dimensioned stalls and
 * aisles and accessible spaces, driveways, sidewalks, soft landscape (hatched),
 * abutting streets, a key plan, a site statistics table (Item, clause,
 * Required, Provided, unit, note) fed from the generator results and ruleset
 * requirements, an optional Toronto Green Standard style table (Required,
 * Proposed, Proposed %), a legend for every symbol and hatch, a survey
 * reference placeholder, an optional municipal stamp area, notes, a title
 * block with a professional seal placeholder, north arrow and scale bar.
 *
 * Not claimed anywhere on the sheet: sealed, signed, certified, approved,
 * surveyed, compliant. Bearings are computed from the drawing geometry.
 *
 * Overridable defaults ([ASSUMPTION], [VERIFY] or practice; the exported
 * SITE_PLAN_DEFAULTS holds them):
 * - sheet: smallest of A1, ARCH-D, A0 that fits; scale 1:250, stepping through
 *   1:200, 1:250, 1:500 (research: Toronto "legible at 1:100 or 1:200",
 *   others 1:200 to 1:500; none mandates one).
 * - statistics columns: Item, clause, Required, Provided, unit, note (7.5);
 *   the Toronto Green Standard table is off unless `tgs` is set and its
 *   "Required" values are user input (they are not in the rulesets).
 * - rows without a ruleset clause say so ("derived" or "user input").
 * - the buildings taken from a massing result are the building envelope,
 *   labelled as such; entrances are assumed at the middle of the footprint edge
 *   nearest the front lot line unless the caller supplies them.
 * - rear versus side lot lines: of the lot lines that are not front lines, the
 *   one farthest from the front lines is the rear [ASSUMPTION].
 * - municipal stamp area: 100 x 60 mm dashed rectangle at the top right [ASSUMPTION].
 * - the disclaimer text and the survey reference wording [ASSUMPTION].
 * - text heights and line weights: STYLE_SITE [ASSUMPTION].
 */
import { ENTRANCES, entranceMark, type Entrance } from './entrances.ts';
import { bounds, closestOnSegment, difference, intersection, labelPoint, offset, polygon, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { ParkingLayout } from '../generators/parking/index.ts';
import type { MassingResult } from '../generators/massing/index.ts';
import { coordArea, ringCentroidLocal, textWidth, type Drawing } from './drawing.ts';
import { azimuthDeg, formatDistance, formatQuadrant, placeAlong, distance, fitCurve, turnDeg } from './cogo.ts';
import type { LayerOverrides } from './layers.ts';
import { ringRuns, type KnownArc } from './linework.ts';
import {
  Legend, Paper, SPECIMEN_DISCLAIMER, boxedBlock, drawKeyPlan, hatchPolygon, labelValueBlock, longAxisRotation, paragraphs, th,
  type ExistingStreet, type KeyPlanInput, type KeyPlanResult,
} from './sheetKit.ts';
import { finishPlain } from './plainSheet.ts';
import { Sheet, addNorthArrow, addScaleBar, addTable } from './sheet.ts';
import { STYLE_SITE, styledLayers, withStyle, type SheetStyle } from './styles.ts';
import { drawParkingLayout } from './sitePlan.ts';
import { WIDENING_NOTATION, hamiltonNotePack, statsTable as presetStatsTable, undertakingBlock } from './sitePlanNotes.ts';

export const SITE_PLAN_DEFAULTS = {
  sheets: ['A1', 'ARCH-D', 'A0'] as const,
  scales: [200, 250, 500] as const,
  scale: 250,
  keyPlanScale: 10000,
  columnMm: 170,
  keyPlanWidthMm: 110,
  stampMm: { w: 100, h: 60 },
  /** Street drawn beside the site is kept on the sheet up to this far out (paper mm). */
  besideMm: 120,
  paddingMm: 24,
  disclaimer:
    'DRAFT FOR PROFESSIONAL REVIEW. Not a survey. Not sealed, signed or certified. Not approved by any municipality or authority. ' +
    'Dimensions, areas and statistics are computed from the input geometry and user-entered zoning values and must be verified by the responsible professionals before any submission.',
  zoningFootnote: 'Values marked "user input" are not verified against the Zoning By-law.',
  surveyReference: 'BASED ON A PLAN OF SURVEY BY ____________, OLS, DATED ____________.',
  userInput: '[USER INPUT]',
} as const;

const SHEETS_MM: Record<string, { w: number; h: number }> = { A1: { w: 841, h: 594 }, 'ARCH-D': { w: 914.4, h: 609.6 }, A0: { w: 1189, h: 841 } };

export interface SiteBuilding {
  id: string;
  footprint: Polygon;
  use?: string;
  storeys?: number;
  height?: number;
  status?: 'proposed' | 'existing' | 'demolish';
  /** Entrance points on the footprint edge; assumed at the middle of the front-facing edge when omitted. */
  entrances?: Pt[];
  /** The homes side by side in a townhouse building, drawn as party lines. */
  units?: Polygon[];
  /** Lines of the label, in place of use, storeys and area. */
  label?: string[];
  /** Doors: a point on the face, the way out of it, and what kind it is (principal unless said). */
  doors?: Entrance[];
}

export interface StatRow {
  item: string;
  /** Ruleset clause (citation) the required value came from, or "derived" / "user input". */
  clause: string;
  required?: string;
  provided?: string;
  unit?: string;
  note?: string;
}

export interface TgsRow { item: string; required?: string; proposed: string; percent?: string }

export interface SitePlanSheetInput {
  boundary: Polygon;
  parking?: ParkingLayout;
  /** Building envelope from the massing placer; its lot must be `boundary` (front edges index boundary.outer). */
  massing?: MassingResult;
  buildings?: SiteBuilding[];
  streets?: ExistingStreet[];
  sidewalks?: Polygon[];
  /** The bars of marked crossings, drawn on the driveways. */
  crossings?: Polygon[];
  driveways?: Polygon[];
  /** Parking spaces drawn on the driveways, with what they are for. */
  spaces?: { label: string; stalls: Polygon[] };
  /** Curves the lot lines were drawn from, so a curve is one line with its radius, arc and chord. */
  curves?: KnownArc[];
  /** Widths to dimension: lanes, and greens between facing buildings. */
  widths?: { a: Pt; b: Pt }[];
  /** Extra soft landscape areas; the parking layout's landscape is drawn too. */
  landscape?: Polygon[];
  /** Trees, beds, berms, hedges and the paved places among them. A tree carries the radius it is drawn at. */
  planting?: { trees: { at: Pt; radius: number; kind: 'deciduous' | 'evergreen' | 'small' }[]; beds: Polygon[]; shrubs: Pt[]; contours: Polygon[]; seats: Polygon[]; planters: Polygon[]; hedges: Polygon[]; snow: Polygon[]; racks: Polygon[]; patio?: Polygon; waste?: Polygon };
  /** Waste collection: the middle of the truck's route, bin enclosures, and each home's set-out spot and storage; and loading spaces. */
  /** The fire route, and a transformer with its clear space. */
  services?: { fireRoute: Polygon[]; transformer?: { pad: Polygon; clear: Polygon } };
  collection?: { route: Pt[]; enclosures: { pad: Polygon; bins: Polygon[]; /** Where containers wait on collection day. */ stage?: Polygon | null; inside?: true }[]; setouts: Polygon[]; storage: Polygon[]; loading: Polygon[] };
  /** An underground garage: its outline, and each ramp with an arrow down it. */
  garage?: { outline: Polygon[]; ramps: { open: Polygon; covered: Polygon; centre: Pt[]; lanes: { line: Pt[]; head: Pt[]; word: string; at: Pt }[]; middle: Pt; /** Width, slopes and curve, one line each. */ notes: string[] }[] };
  /** Pickup and drop-off: where vehicles stop, the level aisle of the accessible loading zone, and its curb ramp. */
  pickup?: { layby: Polygon; cut: Polygon; from: Pt; to: Pt; vehicle: Polygon; aisle: Polygon; ramp: Polygon; spaces: Polygon[] };
  /** Shared outdoor amenity space: terraces on a lower roof, and ground. */
  amenity?: { terraces: { polygon: Polygon; note: string }[]; ground: Polygon[] };
  /** Outlines of the floors that stand back from the ones below. */
  upperFloors?: Polygon[];
  /** Further statistics rows (zoning values the user enters, GFA by use, and so on). */
  extraRows?: StatRow[];
  tgs?: boolean | TgsRow[];
  keyPlan?: KeyPlanInput;
  survey?: { by?: string; date?: string };
  /** Lines for the general notes: survey and title constraints the person chose to ignore (SPEC section 21). */
  surveyNotes?: string[];
  /** Statistics layout: Required/Provided (default, Ottawa), Hamilton's nine rows, or Brampton's list. */
  statsPreset?: 'default' | 'ottawa' | 'hamilton' | 'brampton';
  /** Jurisdiction note pack printed on the sheet (Hamilton: the ten site plan notes, widening notation and an empty undertaking form). */
  notePack?: 'hamilton';
  /** Blanks in the Hamilton visibility triangle note, metres. */
  visibilityTriangle?: { a?: number; b?: number };
  /** Ottawa-style context: label features and adjacent buildings within a 5 m band around the site development limit. */
  context?: { band?: boolean; items?: { polygon: Polygon; label?: string }[] };
  /** Street widenings (lands to be dedicated) and temporary construction and material storage areas. */
  widenings?: Polygon[];
  storage?: Polygon[];
  /** Vertical CITY FILE No. / CITY PLAN No. labels in the right margin (engineering set convention). */
  marginLabels?: boolean;
  /** Reserve the top right corner for a municipal stamp (default true). */
  stampArea?: boolean;
  title?: { project?: string; address?: string; client?: string; firm?: string; date?: string; fileNo?: string; sheet?: string; drawnBy?: string };
  crs?: { label: string; gridScaleFactor?: number };
  scale?: number;
  sheet?: 'A1' | 'ARCH-D' | 'A0';
  /** The drawing alone, without the frame, title block, tables and stamp area. */
  plain?: boolean;
  layerMap?: LayerOverrides;
  style?: SheetStyle;
}

export interface SitePlanSheetInfo {
  sheet: string;
  sheetMm: { w: number; h: number };
  scale: number;
  fits: boolean;
  /** Null on a plain plan. */
  keyPlan: KeyPlanResult | null;
  statistics: StatRow[];
  tgs: TgsRow[];
  setbacks: { buildingId: string; edge: number; provided: number; required?: number }[];
  legend: string[];
  /** The legend itself, to draw elsewhere. */
  key: Legend;
  stamp: { x0: number; y0: number; x1: number; y1: number } | null;
  statsPreset: string;
  statsTable: string[][];
  notePack: string[];
}

/** The radius a tree is drawn at (m): a symbol, not the size of the tree. */
const f2 = (v: number) => v.toFixed(2);
const reqText = (cmp: 'min' | 'max', v: number) => `${cmp === 'min' ? 'MIN' : 'MAX'} ${f2(v)}`;

type Pen = { circle: (layer: 'planting', c: Pt, r: number) => void; line: (layer: 'planting', a: Pt, b: Pt) => void };
const treeSymbol = (s: Pen, c: Pt, r: number) => { s.circle('planting', c, r); s.line('planting', { x: c.x - r / 5, y: c.y }, { x: c.x + r / 5, y: c.y }); s.line('planting', { x: c.x, y: c.y - r / 5 }, { x: c.x, y: c.y + r / 5 }); };
const evergreenSymbol = (s: Pen, c: Pt, r: number) => { for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5, at = (k: number, t: number) => ({ x: c.x + k * Math.cos(t), y: c.y + k * Math.sin(t) }); s.line('planting', c, at(r, a)); s.line('planting', at(r, a), at(r * 0.6, a + Math.PI / 10)); s.line('planting', at(r * 0.6, a + Math.PI / 10), at(r, a + Math.PI / 5)); } };
const smallTreeSymbol = (s: Pen, c: Pt, r: number) => { s.circle('planting', c, r); s.circle('planting', c, r * 0.5); };

function ringEdges(r: Pt[]): [Pt, Pt][] { return r.map((a, i) => [a, r[(i + 1) % r.length]!]); }

/** Nearest approach between two rings (building and one lot line): points on the line and on the building. */
function nearestPair(building: Pt[], a: Pt, b: Pt): { onLine: Pt; onBuilding: Pt; d: number } | null {
  let best: { onLine: Pt; onBuilding: Pt; d: number } | null = null;
  const take = (onLine: Pt, onBuilding: Pt) => { const d = distance(onLine, onBuilding); if (!best || d < best.d) best = { onLine, onBuilding, d }; };
  for (const v of building) { const c = closestOnSegment(v, a, b); if (c.t > 1e-9 && c.t < 1 - 1e-9) take(c.pt, v); }
  for (const [p, q] of ringEdges(building)) for (const w of [a, b]) { const c = closestOnSegment(w, p, q); if (c.t > 1e-9 && c.t < 1 - 1e-9) take(w, c.pt); }
  return best;
}

/** Statistics rows from the generator results; `required` and `clause` come from ruleset requirements. */
export function siteStatistics(input: SitePlanSheetInput, setbackProvided: { front?: number; rear?: number; side?: number } = {}): StatRow[] {
  const rows: StatRow[] = [];
  const UI = SITE_PLAN_DEFAULTS.userInput;
  rows.push({ item: 'Site area', clause: 'derived', provided: f2(coordArea(input.boundary)), unit: 'm2', note: 'from the boundary coordinates' });
  const m = input.massing;
  if (m) {
    const byId = (re: RegExp) => m.requirements.find((r) => re.test(r.ruleId));
    const front = byId(/setback\.front/), rear = byId(/setback\.rear/), side = byId(/setback\.side/);
    const frontage = byId(/frontage/), lotArea = byId(/lot\.area/), height = byId(/height/), amenity = byId(/amenity/);
    const add = (label: string, r: typeof front, provided: string | undefined, unit: string, note?: string) => {
      if (!r) return;
      rows.push({ item: label, clause: r.citation.clause, required: reqText(r.comparator, r.value), provided: provided ?? UI, unit, note: note ?? (provided ? undefined : 'user input') });
    };
    const frontLen = m.frontEdges.reduce((s, i) => s + distance(input.boundary.outer[i]!, input.boundary.outer[(i + 1) % input.boundary.outer.length]!), 0);
    add('Lot frontage', frontage, f2(frontLen), 'm', 'front lot line length');
    add('Lot area', lotArea, f2(m.lotArea), 'm2');
    add('Building height', height, f2(m.height), 'm', `${m.storeys} storeys`);
    add('Front yard setback', front, setbackProvided.front === undefined ? undefined : f2(setbackProvided.front), 'm', 'least distance, building to front lot line');
    add('Rear yard setback', rear, setbackProvided.rear === undefined ? undefined : f2(setbackProvided.rear), 'm', 'least distance, building to rear lot line');
    add('Side yard setback', side, setbackProvided.side === undefined ? undefined : f2(setbackProvided.side), 'm', 'least distance, building to side lot lines');
    add('Amenity space', amenity, undefined, 'm2');
    rows.push({ item: 'Gross floor area', clause: 'derived', provided: f2(m.gfa), unit: 'm2', note: 'envelope massing' });
    rows.push({ item: 'Floor space index', clause: 'derived', provided: f2(m.fsi), unit: '' });
    rows.push({ item: 'Building coverage', clause: 'derived', provided: f2(m.coverage), unit: '%', note: `${f2((m.coverage * m.lotArea) / 100)} m2` });
    rows.push({ item: 'Dwelling units', clause: 'derived', provided: String(m.units), unit: 'units', note: 'from average unit area, user input' });
  }
  const p = input.parking;
  if (p) {
    for (const t of p.metrics.table) {
      const label = t.label === 'Landscaped area' ? 'Landscaped area (parking site)' : t.label;
      rows.push({
        item: label, clause: t.clause ?? 'derived', required: t.required === undefined ? undefined : f2(t.required), provided: t.unit === 'spaces' ? String(t.provided) : f2(t.provided), unit: t.unit,
        note: t.ok === undefined ? undefined : t.ok ? 'meets the cited value' : 'does not meet the cited value',
      });
    }
    rows.push({ item: 'Aisle area per stall', clause: 'derived', provided: f2(p.metrics.aislePerStall), unit: 'm2' });
  }
  const demolished = (input.buildings ?? []).filter((b) => b.status === 'demolish').reduce((a, b) => a + coordArea(b.footprint), 0);
  if (demolished > 0) rows.push({ item: 'Floor area to be demolished', clause: 'derived', provided: f2(demolished), unit: 'm2', note: 'footprint area; floor area is user input' });
  for (const r of input.extraRows ?? []) rows.push(r);
  return rows;
}

function tgsRows(input: SitePlanSheetInput): TgsRow[] {
  if (Array.isArray(input.tgs)) return input.tgs;
  const siteArea = coordArea(input.boundary);
  const UI = SITE_PLAN_DEFAULTS.userInput;
  const rows: TgsRow[] = [{ item: 'Total site area (m2)', proposed: f2(siteArea), percent: '100.0' }];
  const p = input.parking;
  if (p) {
    rows.push({ item: 'Number of parking spaces', required: UI, proposed: String(p.metrics.stalls) });
    rows.push({ item: 'Accessible parking spaces', required: UI, proposed: String(p.metrics.accessibleA + p.metrics.accessibleB) });
    rows.push({ item: 'Soft landscape area (m2)', required: UI, proposed: f2(p.metrics.landscapeArea), percent: ((100 * p.metrics.landscapeArea) / siteArea).toFixed(1) });
  }
  if (input.massing) rows.push({ item: 'Total gross floor area (m2)', proposed: f2(input.massing.gfa) }, { item: 'Number of residential units', proposed: String(input.massing.units) });
  rows.push({ item: 'Long-term bicycle spaces', required: UI, proposed: UI }, { item: 'Short-term bicycle spaces', required: UI, proposed: UI });
  return rows;
}

interface Ctx { input: SitePlanSheetInput; style: SheetStyle; buildings: SiteBuilding[]; setbackInfo: SitePlanSheetInfo['setbacks']; provided: { front?: number; rear?: number; side?: number } }

function drawBody(s: Sheet, legend: Legend, ctx: Ctx): void {
  const { input, style } = ctx;
  const D = SITE_PLAN_DEFAULTS;
  const b = input.boundary;
  const hB = th(s, style, 'bearing'), hL = th(s, style, 'lotDetail'), hSt = th(s, style, 'street');
  const mm = (v: number) => s.mm(v);

  // Abutting streets.
  for (const st of input.streets ?? []) {
    if (st.centreline.length < 2) continue;
    s.poly('existingRoad', st.centreline, false);
    if (st.width) {
      const half = st.width / 2;
      for (const sign of [1, -1]) {
        const off = st.centreline.map((p, i) => {
          const q = st.centreline[Math.min(i + 1, st.centreline.length - 1)]!, r = st.centreline[Math.max(i - 1, 0)]!;
          const dx = q.x - r.x, dy = q.y - r.y, l = Math.hypot(dx, dy) || 1;
          return { x: p.x - (dy / l) * half * sign, y: p.y + (dx / l) * half * sign };
        });
        s.poly('existingRoad', off, false);
      }
    }
    const k = Math.floor((st.centreline.length - 1) / 2);
    const pl = placeAlong(st.centreline[k]!, st.centreline[k + 1] ?? st.centreline[k]!, { side: 'above', gap: mm(0.8), height: hSt });
    s.text('roadLabels', pl.at, `${st.name}${st.width ? `, ${Number(st.width.toFixed(2))} m ROW` : ''}${st.status ? `, ${st.status.toUpperCase()}` : ''}`, hSt, { rotation: pl.rotation, align: 'center' });
    legend.add({ id: 'street', label: 'ABUTTING STREET (CENTRELINE AND LIMITS)', swatch: { kind: 'line', layer: 'existingRoad' } });
  }

  // Property lines with computed bearings and lengths, and corner pins.
  s.polygon('siteBoundary', b);
  legend.add({ id: 'property', label: input.plain ? 'PROPERTY LINE' : 'PROPERTY LINE (BEARINGS COMPUTED FROM DRAWING)', swatch: { kind: 'line', layer: 'siteBoundary' } });
  const ring = b.outer;
  const orient = (() => { let a = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i]!, q = ring[(i + 1) % ring.length]!; a += p.x * q.y - q.x * p.y; } return a > 0; })();
  let corner = 0;
  const letter = (n: number) => { let t = '', k = n; do { t = String.fromCharCode(65 + (k % 26)) + t; k = Math.floor(k / 26) - 1; } while (k >= 0); return t; };
  const runs = ringRuns(ring, input.curves);
  // The pieces a curve was drawn with are one lot line.
  const curved = (a: Pt, q: Pt) => runs.find((r) => r.kind === 'curve' && r.pts.some((p, i) => distance(p, a) < 1e-6 && !!r.pts[i + 1] && distance(r.pts[i + 1]!, q) < 1e-6));
  for (const r of runs) {
    const len = distance(r.a, r.b);
    const probe = placeAlong(r.a, r.b, { side: 'above', gap: 1, height: 1 });
    const right = { x: r.b.y - r.a.y, y: -(r.b.x - r.a.x) };
    const aboveIsRight = probe.up.x * right.x + probe.up.y * right.y > 0;
    const outsideAbove = orient ? aboveIsRight : !aboveIsRight;
    const side = outsideAbove ? 'above' : 'below';
    const gap = mm(1.2);
    const fit = (t: string) => Math.min(hB, (len * 0.96) / (t.length * 0.62));
    if (r.kind === 'straight') {
      const bear = formatQuadrant(azimuthDeg(r.a, r.b) > 90 && azimuthDeg(r.a, r.b) <= 270 ? (azimuthDeg(r.a, r.b) + 180) % 360 : azimuthDeg(r.a, r.b));
      const dist = formatDistance(len);
      const h1 = fit(bear), h2 = fit(dist);
      const p1 = placeAlong(r.a, r.b, { side, gap, height: h1 });
      s.text('bearings', p1.at, bear, h1, { rotation: p1.rotation, align: 'center' });
      const p2 = placeAlong(r.a, r.b, { side, gap: gap + h1 * 1.5, height: h2 });
      s.text('bearings', p2.at, dist, h2, { rotation: p2.rotation, align: 'center' });
    } else if (r.fit) {
      const t = `R ${f2(r.fit.radius)}  A ${f2(r.fit.arcLength)}  C ${f2(r.fit.chordLength)}`;
      const h = fit(t);
      const p = placeAlong(r.a, r.b, { side, gap, height: h });
      s.text('bearings', p.at, t, h, { rotation: p.rotation, align: 'center' });
    }
    s.circle('monuments', r.a, mm(0.9));
    s.text('monuments', { x: r.a.x + mm(1.4), y: r.a.y + mm(1.4) }, letter(corner++), hL);
  }
  legend.add({ id: 'pin', label: input.plain ? 'PROPERTY CORNER (NOT A MONUMENT)' : 'PROPERTY CORNER (PLAN POINT, NOT A MONUMENT)', swatch: { kind: 'symbol', layer: 'monuments', draw: (sh, c, size) => sh.circle('monuments', c, size * 0.3) } });
  void turnDeg; void fitCurve;

  // Ottawa-style context: a 5 m band around the site development limit, with adjacent buildings and features inside it labelled.
  if (input.context?.band || input.context?.items?.length) {
    const band = offset([b], 5);
    for (const p of band) s.polygon('setbacks', p);
    legend.add({ id: 'band', label: '5 m CONTEXT LIMIT (FEATURES AND ADJACENT BUILDINGS INSIDE ARE SHOWN)', swatch: { kind: 'line', layer: 'setbacks' } });
    for (const it of input.context?.items ?? []) {
      if (totalArea(intersection([it.polygon], band)) <= 0 && totalArea(intersection([it.polygon], [b])) <= 0) continue;
      s.polygon('adjacent', it.polygon);
      s.text('adjacent', ringCentroidLocal(it.polygon.outer), it.label ?? 'ADJACENT BUILDING', hL, { align: 'center' });
      legend.add({ id: 'ctx', label: 'ADJACENT BUILDING OR FEATURE WITHIN 5 m', swatch: { kind: 'outline', layer: 'adjacent' } });
    }
  }
  for (const p of input.widenings ?? []) {
    s.polygon('daylight', p);
    hatchPolygon(s, 'hatchPlanting', p, mm(1.6), 90);
    s.text('daylight', ringCentroidLocal(p.outer), 'STREET WIDENING', hL, { align: 'center' });
    legend.add({ id: 'widen', label: `STREET WIDENING: ${WIDENING_NOTATION.replace('THE CITY OF HAMILTON', '[MUNICIPALITY]')}`, swatch: { kind: 'hatch', layer: 'hatchPlanting', outline: 'daylight', angle: 90 } });
  }
  for (const p of input.storage ?? []) {
    s.polygon('envelopes', p);
    s.text('envelopes', ringCentroidLocal(p.outer), 'TEMPORARY CONSTRUCTION AND MATERIAL STORAGE', hL * 0.9, { align: 'center' });
    legend.add({ id: 'storage', label: 'TEMPORARY CONSTRUCTION AND MATERIAL STORAGE (DASHED)', swatch: { kind: 'outline', layer: 'envelopes' } });
  }

  // Soft landscape, sidewalks, driveways.
  const soft = [...(input.parking?.landscape ?? []), ...(input.landscape ?? [])];
  for (const p of soft) { s.polygon('planting', p); if (!input.plain) hatchPolygon(s, 'hatchPlanting', p, mm(2.4), 135); }
  // Without the hatch, the larger areas are named instead.
  if (input.plain) for (const p of soft) {
    const text = 'LANDSCAPE', at = ringCentroidLocal(p.outer), w = textWidth(text, hL) * 0.6, box = polygon([{ x: at.x - w, y: at.y - hL }, { x: at.x + w, y: at.y - hL }, { x: at.x + w, y: at.y + hL }, { x: at.x - w, y: at.y + hL }]);
    if (!difference([box], [p]).length) s.text('planting', { x: at.x, y: at.y - hL / 2 }, text, hL, { align: 'center' });
  }
  if (soft.length) legend.add({ id: 'soft', label: 'SOFT LANDSCAPE', swatch: input.plain ? { kind: 'outline', layer: 'planting' } : { kind: 'hatch', layer: 'hatchPlanting', outline: 'planting', angle: 135 } });
  for (const p of input.sidewalks ?? []) { s.polygon('sidewalks', p); legend.add({ id: 'walk', label: 'SIDEWALK / WALKWAY', swatch: { kind: 'outline', layer: 'sidewalks' } }); }
  for (const p of input.driveways ?? []) { s.polygon('driveways', p); legend.add({ id: 'drive', label: 'DRIVEWAY', swatch: { kind: 'outline', layer: 'driveways' } }); }

  for (const p of input.crossings ?? []) { s.polygon('sidewalks', p); legend.add({ id: 'crossing', label: 'MARKED CROSSING', swatch: { kind: 'outline', layer: 'sidewalks' } }); }

  // Parking.
  if (input.parking) {
    drawParkingLayout(s, input.parking, { dimTextMm: th(s, style, 'bearing') / s.mm(1) * 0.9 });
    legend.add({ id: 'stall', label: 'PARKING STALL (DIMENSIONED)', swatch: { kind: 'outline', layer: 'parkStalls' } });
    legend.add({ id: 'aisle', label: 'DRIVE AISLE', swatch: { kind: 'outline', layer: 'parkAisles' } });
    if (input.parking.metrics.accessibleA + input.parking.metrics.accessibleB > 0) {
      legend.add({ id: 'acc', label: 'ACCESSIBLE STALL AND ACCESS AISLE (A: TYPE A, B: TYPE B)', swatch: { kind: 'symbol', layer: 'parkAccessible', draw: (sh, c, size) => { sh.circle('parkAccessible', c, size * 0.4); sh.text('parkAccessible', { x: c.x, y: c.y - size * 0.18 }, 'A', size * 0.36, { align: 'center' }); } } });
    }
    if (input.parking.islands.length) legend.add({ id: 'island', label: 'LANDSCAPE ISLAND', swatch: { kind: 'outline', layer: 'parkIslands' } });
  }

  if (input.spaces?.stalls.length) {
    for (const p of input.spaces.stalls) s.polygon('parkStalls', p);
    legend.add({ id: 'space', label: input.spaces.label.toUpperCase(), swatch: { kind: 'outline', layer: 'parkStalls' } });
  }
  if (input.services) {
    const { fireRoute, transformer } = input.services;
    for (const p of fireRoute) { s.polygon('fireRoute', p); s.text('fireRoute', labelPoint(p), 'FIRE ROUTE', hL * 0.8, { align: 'center' }); }
    if (fireRoute.length) legend.add({ id: 'fire', label: 'FIRE ROUTE', swatch: { kind: 'outline', layer: 'fireRoute' } });
    if (transformer) {
      s.polygon('envelopes', transformer.clear); s.polygon('sidewalks', transformer.pad); s.text('sidewalks', ringCentroidLocal(transformer.pad.outer), 'T', hL * 0.7, { align: 'center' });
      legend.add({ id: 'transformer', label: 'TRANSFORMER (T) AND CLEAR SPACE (DASHED)', swatch: { kind: 'outline', layer: 'sidewalks' } });
    }
  }
  if (input.garage) {
    const { outline, ramps } = input.garage;
    for (const p of outline) s.polygon('envelopes', p);
    for (const r of ramps) {
      s.polygon('sidewalks', r.open); s.polygon('envelopes', r.covered);
      r.centre.slice(1).forEach((q, i) => s.line('roadCentre', r.centre[i]!, q));
      for (const l of r.lanes) { l.line.slice(1).forEach((q, i) => s.line('sidewalks', l.line[i]!, q)); for (const w of l.head) s.line('sidewalks', w, l.line.at(-1)!); s.text('sidewalks', l.at, l.word, hL * 0.7, { align: 'center' }); }
      // The notes stand on the side of the ramp with the most room inside the property line, clear of its arrows.
      const xs = r.open.outer.map((q) => q.x), ys = r.open.outer.map((q) => q.y), h = hL * 0.65, wide = Math.max(...r.notes.map((t) => t.length)) * h * 0.62, tall = hL * r.notes.length, gap = hL * 0.8;
      const spots = [{ x: Math.max(...xs) + gap, y: r.middle.y + tall / 2 }, { x: Math.min(...xs) - gap - wide, y: r.middle.y + tall / 2 }, { x: r.middle.x - wide / 2, y: Math.min(...ys) - gap }, { x: r.middle.x - wide / 2, y: Math.max(...ys) + gap + tall }];
      const box = (p: Pt) => polygon([{ x: p.x, y: p.y - tall }, { x: p.x + wide, y: p.y - tall }, { x: p.x + wide, y: p.y }, { x: p.x, y: p.y }]);
      const solid = [...(input.buildings ?? []).map((b) => b.footprint), ...(input.driveways ?? []), r.covered], free = difference(offset([input.boundary], -mm(4)), solid);
      const at = spots.map((p) => ({ p, a: totalArea(intersection([box(p)], free)) })).sort((a, b) => b.a - a.a)[0]!.p;
      r.notes.forEach((t, i) => s.text('sidewalks', { x: at.x, y: at.y - h - i * hL }, t, h, { align: 'left' }));
    }
    legend.add({ id: 'garage', label: 'UNDERGROUND GARAGE BELOW (DASHED)', swatch: { kind: 'outline', layer: 'envelopes' } });
    legend.add({ id: 'ramp', label: 'GARAGE RAMP, TWO-WAY: DN DOWN, UP UP, SLOPES FROM THE TOP', swatch: { kind: 'outline', layer: 'sidewalks' } });
  }
  if (input.pickup) {
    const { layby, cut, from, to, vehicle, aisle, ramp, spaces } = input.pickup, dx = (to.x - from.x) / 9, dy = (to.y - from.y) / 9;
    for (const p of [layby, ...spaces]) s.polygon('parkStalls', p);
    for (const p of [vehicle, ...spaces]) s.text('parkStalls', ringCentroidLocal(p.outer), 'P/U', hL * 0.7, { align: 'center' });
    s.polygon('envelopes', vehicle); s.polygon('sidewalks', cut);
    for (const k of [1, -1]) s.line('parkStalls', { x: to.x - dx - k * dy * 0.6, y: to.y - dy + k * dx * 0.6 }, to);
    s.polygon('parkAccessible', aisle); hatchPolygon(s, 'parkAccessible', aisle, mm(1.2), 45); s.polygon('sidewalks', ramp);
    legend.add({ id: 'pickup', label: 'PICKUP AND DROP-OFF (P/U): LAY-BY, ARROW IN DIRECTION OF TRAVEL, AND SPACES', swatch: { kind: 'outline', layer: 'parkStalls' } });
    legend.add({ id: 'zone', label: 'ACCESSIBLE LOADING ZONE: LEVEL SIDE AISLE (HATCHED), CURB RAMP AND CURB CUT', swatch: { kind: 'hatch', layer: 'parkAccessible', outline: 'parkAccessible', angle: 45 } });
  }
  if (input.upperFloors?.length) {
    for (const p of input.upperFloors) s.polygon('envelopes', p);
    legend.add({ id: 'upper', label: 'UPPER FLOORS STEPPED BACK (DASHED)', swatch: { kind: 'outline', layer: 'envelopes' } });
  }
  if (input.amenity) {
    const { terraces, ground } = input.amenity;
    for (const t of terraces) { s.polygon('planting', t.polygon); s.text('planting', ringCentroidLocal(t.polygon.outer), t.note, hL * 0.6, { align: 'center' }); }
    for (const p of ground) { s.polygon('planting', p); s.text('planting', ringCentroidLocal(p.outer), 'AMENITY', hL * 0.6, { align: 'center' }); }
    if (terraces.length || ground.length) legend.add({ id: 'amenity', label: 'SHARED OUTDOOR AMENITY SPACE', swatch: { kind: 'outline', layer: 'planting' } });
  }
  if (input.collection) {
    const { route, enclosures, setouts, storage, loading } = input.collection;
    for (const p of loading) { s.polygon('parkStalls', p); s.text('parkStalls', ringCentroidLocal(p.outer), 'LOADING', hL * 0.7, { align: 'center' }); }
    if (loading.length) legend.add({ id: 'loading', label: 'LOADING SPACE', swatch: { kind: 'outline', layer: 'parkStalls' } });
    for (const e of enclosures) { for (const p of [...(e.stage ? [e.stage] : []), e.pad, ...e.bins]) s.polygon('sidewalks', p); }
    if (enclosures.some((e) => e.stage)) legend.add({ id: 'staging', label: 'WASTE STAGING AREA', swatch: { kind: 'outline', layer: 'sidewalks' } });
    if (enclosures.some((e) => !e.inside)) legend.add({ id: 'bins', label: 'WASTE ENCLOSURE', swatch: { kind: 'outline', layer: 'sidewalks' } });
    for (const p of [...setouts, ...storage]) s.polygon('sidewalks', p);
    if (setouts.length) legend.add({ id: 'setout', label: 'WASTE SET-OUT AREA AND STORAGE', swatch: { kind: 'outline', layer: 'sidewalks' } });
    if (route.length > 1) { route.slice(1).forEach((p, i) => s.line('envelopes', route[i]!, p)); legend.add({ id: 'truck', label: 'COLLECTION VEHICLE ROUTE (DASHED)', swatch: { kind: 'outline', layer: 'envelopes' } }); }
  }
  if (input.planting) {
    const { trees, hedges, snow, racks, patio, waste } = input.planting, { beds, shrubs, contours, seats, planters } = input.planting;
    for (const p of hedges) { s.polygon('planting', p); hatchPolygon(s, 'hatchPlanting', p, mm(0.8), 45); }
    if (hedges.length) legend.add({ id: 'hedge', label: 'HEDGE OR SCREEN', swatch: { kind: 'hatch', layer: 'hatchPlanting', outline: 'planting', angle: 45 } });
    for (const p of snow) { s.polygon('envelopes', p); s.text('envelopes', labelPoint(p), 'SNOW', hL * 0.8, { align: 'center' }); }
    if (snow.length) legend.add({ id: 'snow', label: 'SNOW STORAGE (DASHED)', swatch: { kind: 'outline', layer: 'envelopes' } });
    for (const p of [...racks, ...(patio ? [patio] : [])]) s.polygon('sidewalks', p);
    for (const [p, text] of [[racks[0], 'BIKES'], [patio, 'PATIO'], [waste, 'WASTE']] as const) if (p) { s.polygon('sidewalks', p); s.text('sidewalks', ringCentroidLocal(p.outer), text, hL * 0.7, { align: 'center' }); }
    for (const p of beds) { s.polygon('planting', p); hatchPolygon(s, 'hatchPlanting', p, mm(1.4), 0); }
    if (beds.length) legend.add({ id: 'bed', label: 'PLANTING BED, GROUND COVER', swatch: { kind: 'hatch', layer: 'hatchPlanting', outline: 'planting', angle: 0 } });
    for (const c of shrubs) s.circle('planting', c, 0.4);
    if (shrubs.length) legend.add({ id: 'shrub', label: 'SHRUB', swatch: { kind: 'symbol', layer: 'planting', draw: (sh, c, size) => { sh.circle('planting', c, size * 0.15); } } });
    for (const p of contours) s.polygon('envelopes', p);
    if (contours.length) legend.add({ id: 'berm', label: 'BERM CONTOUR, 0.25 m (DASHED)', swatch: { kind: 'outline', layer: 'envelopes' } });
    for (const p of [...seats, ...planters]) s.polygon('sidewalks', p);
    if (seats.length) legend.add({ id: 'seat', label: 'SEAT WALL', swatch: { kind: 'outline', layer: 'sidewalks' } });
    if (planters.length) legend.add({ id: 'planter', label: 'PLANTER', swatch: { kind: 'outline', layer: 'sidewalks' } });
    // One symbol for each kind: a cross at the trunk, spokes to the edge, or a second ring.
    const symbol = { deciduous: treeSymbol, evergreen: evergreenSymbol, small: smallTreeSymbol }, names = { deciduous: 'DECIDUOUS TREE', evergreen: 'EVERGREEN TREE', small: 'SMALL FLOWERING TREE' };
    for (const t of trees) symbol[t.kind](s, t.at, t.radius);
    for (const k of ['deciduous', 'evergreen', 'small'] as const) if (trees.some((t) => t.kind === k)) legend.add({ id: `tree-${k}`, label: names[k], swatch: { kind: 'symbol', layer: 'planting', draw: (sh, c, size) => symbol[k](sh, c, size * 0.4) } });
  }
  for (const w of input.widths ?? []) s.dim('dims', w.a, w.b, 0, hB, f2(distance(w.a, w.b)));

  // Buildings: hatched footprint, label, overall dimensions, setbacks, entrances.
  const m = input.massing;
  const frontIdx = new Set(m?.frontEdges ?? []);
  const edges = ringEdges(ring);
  const mids = edges.map(([p, q]) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }));
  const frontMid = [...frontIdx].map((i) => mids[i]!).filter(Boolean);
  const cls = edges.map((_, i): 'front' | 'rear' | 'side' => (frontIdx.has(i) ? 'front' : 'side'));
  if (frontMid.length) {
    let far = -1, fi = -1;
    edges.forEach((_, i) => { if (cls[i] === 'front') return; const d = Math.min(...frontMid.map((f) => distance(f, mids[i]!))); if (d > far) { far = d; fi = i; } });
    if (fi >= 0) cls[fi] = 'rear';
  }
  const reqOf = (re: RegExp) => m?.requirements.find((r) => re.test(r.ruleId))?.value;
  const required = { front: reqOf(/setback\.front/), rear: reqOf(/setback\.rear/), side: reqOf(/setback\.side/) };
  // The distance from a building to a lot line, taking the pieces of a curve together.
  const same = edges.map(([p, q], i) => { const c = curved(p, q); return c ? edges.flatMap(([a, z], n) => (curved(a, z) === c ? [n] : [])) : [i]; });
  const toLine = (o: SiteBuilding, i: number) => Math.min(...same[i]!.map((n) => nearestPair(o.footprint.outer, ...edges[n]!)?.d ?? Infinity));
  const least: { front?: number; rear?: number; side?: number } = {};
  ctx.setbackInfo.length = 0;
  for (const bld of ctx.buildings) {
    const status = bld.status ?? 'proposed';
    const layer = status === 'proposed' ? 'buildings' : status === 'existing' ? 'buildings' : 'envelopes';
    const c = ringCentroidLocal(bld.footprint.outer);
    const lines = bld.label ?? [
      status === 'demolish' ? 'TO BE DEMOLISHED' : (bld.use ?? (m && !input.buildings ? 'PROPOSED BUILDING (ENVELOPE)' : 'BUILDING')).toUpperCase(),
      [bld.storeys ? `${bld.storeys} ST` : '', bld.height ? `${f2(bld.height)} m` : ''].filter(Boolean).join(', '),
      `${f2(coordArea(bld.footprint))} m\u00b2`,
    ].filter(Boolean);
    // A townhouse row is labelled along its length.
    const rot = bld.units?.length ? longAxisRotation(bld.footprint) : 0, ra = (rot * Math.PI) / 180;
    const size = hL * (bld.units?.length ? 1.2 : 1);
    s.polygon(layer, bld.footprint);
    if (status === 'proposed') {
      // The hatch stops round the label of a building, so it can be read.
      const u = { x: Math.cos(ra), y: Math.sin(ra) }, w = Math.max(...lines.map((x) => textWidth(x, size))) * 0.6 + hL * 0.6, h = hL * 0.75 * lines.length + hL * 0.4;
      const corner = (i: number, j: number) => ({ x: c.x + u.x * w * i - u.y * h * j, y: c.y + u.y * w * i + u.x * h * j });
      const clear = polygon([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
      for (const part of bld.label ? difference([bld.footprint], [clear]) : [bld.footprint]) hatchPolygon(s, 'hatchBuilding', part, mm(2), 45);
      legend.add({ id: 'bldg', label: m && !input.buildings ? 'PROPOSED BUILDING ENVELOPE (HATCHED)' : 'PROPOSED BUILDING (HATCHED)', swatch: { kind: 'hatch', layer: 'hatchBuilding', outline: 'buildings', angle: 45 } });
    } else if (status === 'existing') legend.add({ id: 'exist', label: 'EXISTING BUILDING', swatch: { kind: 'outline', layer: 'buildings' } });
    else legend.add({ id: 'demo', label: 'EXISTING BUILDING TO BE DEMOLISHED (DASHED)', swatch: { kind: 'outline', layer: 'envelopes' } });
    for (const u of bld.units ?? []) s.polygon('buildings', u);
    if (bld.units?.length) legend.add({ id: 'party', label: 'DIVISION BETWEEN UNITS', swatch: { kind: 'line', layer: 'buildings' } });
    lines.forEach((t, i) => { const k = hL * 1.5 * (lines.length / 2 - i - 0.5); s.text('buildings', { x: c.x - Math.sin(ra) * k, y: c.y + Math.cos(ra) * k }, t, size, { align: 'center', rotation: rot }); });
    const mark = (sh: Sheet, d: Entrance, size: number) => { const k = entranceMark(d, size); for (const t of [...k.solid, ...k.open]) sh.poly('entrances', t, true); for (const t of k.solid) hatchPolygon(sh, 'entrances', polygon(t), size * 0.09, 0); for (const l of k.lines) sh.poly('entrances', l, false); };
    for (const d of bld.doors ?? []) mark(s, d, mm(1.6));
    for (const { kind, label } of ENTRANCES) if (bld.doors?.some((d) => (d.kind ?? 'principal') === kind)) legend.add({ id: `door-${kind}`, label: label.toUpperCase(), swatch: { kind: 'symbol', layer: 'entrances', draw: (sh, q, size) => mark(sh, { at: { x: q.x, y: q.y - size * 0.35 }, out: { x: 0, y: 1 }, kind }, size * 0.7) } });

    // Overall length and depth: the two longest non-parallel edges.
    const be = ringEdges(bld.footprint.outer).map(([p, q]) => ({ p, q, l: distance(p, q), a: azimuthDeg(p, q) % 180 })).sort((x, y) => y.l - x.l);
    const e1 = be[0], e2 = be.find((e) => e1 && Math.abs(e.a - e1.a) > 20 && Math.abs(e.a - e1.a) < 160);
    for (const e of [e1, e2]) if (e) s.dim('dims', e.p, e.q, mm(5) * (orient ? -1 : 1), hB, f2(e.l));

    // Setbacks to each lot line.
    edges.forEach(([a, bb], i) => {
      if (distance(a, bb) < mm(8)) return;
      const pair = nearestPair(bld.footprint.outer, a, bb);
      if (!pair || pair.d < 1e-6) return;
      // Several buildings: only the one nearest each lot line is dimensioned to it.
      if (ctx.buildings.length > 1 && ctx.buildings.some((o) => { const d = o === bld ? Infinity : toLine(o, i); return d > 1e-6 && d < pair.d - 1e-9; })) return;
      if (same[i]!.length > 1 && (toLine(bld, i) < pair.d - 1e-9 || same[i]!.some((n) => n < i && Math.abs((nearestPair(bld.footprint.outer, ...edges[n]!)?.d ?? Infinity) - pair.d) < 1e-9))) return;
      const req = required[cls[i]!];
      const k = cls[i]!;
      least[k] = Math.min(least[k] ?? Infinity, pair.d);
      ctx.setbackInfo.push({ buildingId: bld.id, edge: i, provided: pair.d, required: req });
      s.dim('dims', pair.onLine, pair.onBuilding, 0, hB, req === undefined ? f2(pair.d) : `${f2(pair.d)} (MIN ${f2(req)})`);
    });

    // Entrances.
    const ents = bld.entrances ?? (() => {
      if (!frontMid.length) return [];
      const fe = ringEdges(bld.footprint.outer).map(([p, q]) => ({ mid: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, l: distance(p, q), p, q }));
      let best = fe[0]!, bd = Infinity;
      for (const e of fe) { const d = Math.min(...frontMid.map((f) => distance(f, e.mid))); if (d < bd && e.l > mm(6)) { bd = d; best = e; } }
      return [best.mid];
    })();
    for (const e of ents) {
      const r = mm(1.8);
      s.poly('entrances', [{ x: e.x - r, y: e.y - r }, { x: e.x + r, y: e.y - r }, { x: e.x, y: e.y + r }], true);
      s.text('entrances', { x: e.x + r * 1.4, y: e.y - r }, bld.entrances ? 'ENTRANCE' : 'ENTRANCE (ASSUMED)', hL * 0.9);
    }
    if (ents.length) legend.add({ id: 'ent', label: bld.entrances ? 'BUILDING ENTRANCE' : 'BUILDING ENTRANCE (ASSUMED LOCATION)', swatch: { kind: 'symbol', layer: 'entrances', draw: (sh, c, size) => sh.poly('entrances', [{ x: c.x - size * 0.4, y: c.y - size * 0.35 }, { x: c.x + size * 0.4, y: c.y - size * 0.35 }, { x: c.x, y: c.y + size * 0.4 }], true) } });
  }
  ctx.provided.front = least.front; ctx.provided.rear = least.rear; ctx.provided.side = least.side;
  void D;
}

export function buildSitePlanSheet(input: SitePlanSheetInput): { drawing: Drawing; info: SitePlanSheetInfo } {
  const D = SITE_PLAN_DEFAULTS;
  const first = input.scale ?? D.scale;
  const scales = [first, ...D.scales.filter((x) => x > first)];
  let last: ReturnType<typeof layout> | null = null;
  for (const sc of scales) {
    last = layout(input, sc);
    if (last.info.fits) return last;
  }
  return last!;
}

export const sitePlanSheet = (input: SitePlanSheetInput): Drawing => buildSitePlanSheet(input).drawing;

function layout(input: SitePlanSheetInput, scale: number): { drawing: Drawing; info: SitePlanSheetInfo } {
  const D = SITE_PLAN_DEFAULTS;
  const style = input.style ?? withStyle(STYLE_SITE);
  const layers = styledLayers(style, input.layerMap);
  const margin = style.marginMm;
  const mm = (v: number) => (v * scale) / 1000;
  const colW = D.columnMm, gapMm = 8, pad = D.paddingMm;
  // The sheet is fitted to the site with the full width of the streets drawn beside it.
  const edge = bounds(input.boundary.outer), side = (input.streets ?? []).flatMap((r) => r.centreline.flatMap((p) => { const h = (r.width ?? 0) / 2; return [{ x: p.x - h, y: p.y - h }, { x: p.x + h, y: p.y + h }]; }))
    .map((p) => ({ x: Math.min(edge.maxX + mm(D.besideMm), Math.max(edge.minX - mm(D.besideMm), p.x)), y: Math.min(edge.maxY + mm(D.besideMm), Math.max(edge.minY - mm(D.besideMm), p.y)) }));
  const sb = bounds([...input.boundary.outer, ...side]);
  const siteWmm = ((sb.maxX - sb.minX) * 1000) / scale, siteHmm = ((sb.maxY - sb.minY) * 1000) / scale;

  const buildings: SiteBuilding[] = input.buildings ?? (input.massing ? [{ id: 'envelope', footprint: input.massing.tiers[0]?.footprint[0] ?? { outer: [], holes: [] }, storeys: input.massing.storeys, height: input.massing.height, use: undefined }].filter((b) => b.footprint.outer.length >= 3) : []);
  const ctx: Ctx = { input, style, buildings, setbackInfo: [], provided: {} };
  const sh = () => new Sheet(scale, layers);
  const legend0 = new Legend();
  const alone = sh();
  drawBody(alone, legend0, ctx);
  const provided = { ...ctx.provided };
  const stats = siteStatistics(input, provided);
  const tgs = input.tgs ? tgsRows(input) : [];
  if (input.plain) {
    const { drawing, sheetMm } = finishPlain(alone, 'CONCEPT SITE PLAN. NOT A SURVEY AND NOT APPROVED. DIMENSIONS IN METRES, FROM THE DRAWING.', input.surveyNotes);
    return {
      drawing,
      info: {
        sheet: 'Plan only', sheetMm, scale, fits: sheetMm.w <= SHEETS_MM.A1!.w && sheetMm.h <= SHEETS_MM.A1!.h, keyPlan: null, statistics: stats, tgs, setbacks: [...ctx.setbackInfo],
        legend: legend0.entries.map((e) => e.label), key: legend0, stamp: null, statsPreset: 'default', statsTable: [], notePack: [],
      },
    };
  }
  const O: Pt = { x: 0, y: 0 };

  const preset = input.statsPreset ?? 'default';
  const st = presetStatsTable(preset, input, stats, colW);
  const statsTable = (s: Sheet, at: Pt) => addTable(s, at, st.columns, st.rows, { headerRows: 1, title: 'SITE STATISTICS', textMm: 1.9, wrap: true });
  const tgsTable = (s: Sheet, at: Pt) => addTable(s, at, [{ width: 74 }, { width: 32, align: 'right' }, { width: 32, align: 'right' }, { width: 32, align: 'right' }], [['TORONTO GREEN STANDARD STATISTICS', 'REQUIRED', 'PROPOSED', 'PROPOSED %'], ...tgs.map((r) => [r.item, r.required ?? '', r.proposed, r.percent ?? ''])], { headerRows: 1, textMm: 1.9, wrap: true });
  const footnote = (s: Sheet, at: Pt) => paragraphs(s, 'notes', at, colW, [D.zoningFootnote], th(s, style, 'note') * 0.9);
  const keyPlan = (s: Sheet, at: Pt) => drawKeyPlan(s, style, at, D.keyPlanWidthMm, input.boundary, { scale: D.keyPlanScale, ...(input.keyPlan ?? {}), streets: input.keyPlan?.streets ?? input.streets });
  const notes = (s: Sheet, at: Pt) => boxedBlock(s, style, at, colW, 'GENERAL NOTES AND SURVEY REFERENCE', [
    `${input.survey?.by || input.survey?.date ? `BASED ON A PLAN OF SURVEY BY ${input.survey?.by ?? '____________'}, OLS, DATED ${input.survey?.date ?? '____________'}.` : D.surveyReference} [SURVEY REFERENCE PLACEHOLDER]`,
    'ALL DIMENSIONS ARE IN METRES UNLESS NOTED. BEARINGS AND DISTANCES ARE COMPUTED FROM THE DRAWING GEOMETRY, NOT SURVEYED.',
    input.crs ? `COORDINATES: ${input.crs.label.toUpperCase()}${input.crs.gridScaleFactor ? `, SCALE FACTOR ${input.crs.gridScaleFactor}` : ''}.` : 'COORDINATE SYSTEM: [USER INPUT]. NORTH IS DRAWING NORTH.',
    'REQUIRED VALUES COME FROM THE CITED RULESET CLAUSES OR ARE USER INPUT. THIS SHEET DOES NOT STATE COMPLIANCE.',
    'LEGEND LISTS EVERY SYMBOL AND HATCH USED ON THIS SHEET.',
    ...(input.surveyNotes ?? []),
  ], { layer: 'notes' });
  const titleBlock = (s: Sheet, at: Pt) => {
    const t = input.title ?? {};
    const rows: [string, string][] = [
      ['PROJECT', t.project ?? 'PROJECT TITLE'], ['ADDRESS', t.address ?? '[MUNICIPAL ADDRESS PLACEHOLDER]'], ['DRAWING', 'SITE PLAN'], ['CLIENT', t.client ?? '[CLIENT PLACEHOLDER]'],
      ['FIRM', t.firm ?? '[FIRM PLACEHOLDER]'], ['SCALE', `1:${scale}`], ['DATE', t.date ?? 'YYYY-MM-DD'], ['REVISIONS', '[REVISION TABLE PLACEHOLDER]'],
      ['FILE NO.', t.fileNo ?? '[CITY FILE NO.]'], ['SHEET', t.sheet ?? '1 OF 1'], ['DRAWN BY', t.drawnBy ?? 'PLACEHOLDER'],
    ];
    const h1 = labelValueBlock(s, style, at, colW, rows, { emphasiseRow: 2 });
    const seal = mm(26);
    s.rect('titleBlock', at.x, at.y - h1 - seal, mm(colW), seal);
    s.text('titleBlock', { x: at.x + mm(2), y: at.y - h1 - seal / 2 }, '[PROFESSIONAL SEAL]   [SIGNATURE / DATE]', th(s, style, 'note'));
    const h2 = paragraphs(s, 'titleBlock', { x: at.x + mm(1.5), y: at.y - h1 - seal - mm(1) }, colW - 3, [D.disclaimer, SPECIMEN_DISCLAIMER], th(s, style, 'note') * 0.85);
    return h1 + seal + h2 + mm(3);
  };

  const stampW = input.stampArea === false ? 0 : D.stampMm.w, stampH = input.stampArea === false ? 0 : D.stampMm.h;
  const hStamp = stampH ? mm(stampH + 12) : 0;
  const hKey = keyPlan(sh(), O).height;
  const hStats = statsTable(sh(), O), hFoot = footnote(sh(), O);
  const hTgs = tgs.length ? tgsTable(sh(), O) : 0;
  const legendPanel = (s: Sheet, at: Pt, lg: Legend) => {
    const h = lg.draw(s, style, at, colW);
    // Both a bar scale and the written ratio scale belong with the legend; north is to the top of the page.
    addScaleBar(s, { x: at.x + mm(4), y: at.y - h - mm(12) }, 60);
    s.text('legend', { x: at.x + mm(4), y: at.y - h - mm(19) }, `WRITTEN SCALE 1:${scale}. NORTH IS TO THE TOP OF THE PAGE.`, th(s, style, 'note'));
    return h + mm(22);
  };
  const pack = input.notePack === 'hamilton' ? hamiltonNotePack(input.visibilityTriangle) : [];
  const packBlock = (s: Sheet, at: Pt) => {
    const h1 = boxedBlock(s, style, at, colW, 'SITE PLAN NOTES (HAMILTON NOTE PACK, PARAPHRASED [VERIFY])', pack, { layer: 'notes' });
    return h1 + mm(3) + undertakingBlock(s, style, { x: at.x, y: at.y - h1 - mm(3) }, colW);
  };
  const hPack = pack.length ? packBlock(sh(), O) : 0;
  const hLegend = legendPanel(sh(), O, legend0);
  const hNotes = notes(sh(), O);
  const hTitle = titleBlock(sh(), O);
  const g = mm(5);
  const colH = hStamp + hKey + hStats + hFoot + hTgs + hLegend + hNotes + hPack + hTitle + g * (8 + (tgs.length ? 1 : 0));

  const titleHmm = 26;
  const bodyW = siteWmm + 2 * pad, bodyH = siteHmm + 2 * pad;
  const needW = 2 * margin + bodyW + gapMm + colW;
  const needH = Math.max(2 * margin + titleHmm + bodyH + 22, 2 * margin + colH / mm(1));
  const order = input.sheet ? [input.sheet] : [...D.sheets];
  let name = order[order.length - 1]!, W = SHEETS_MM[name]!.w, H = SHEETS_MM[name]!.h, fits = false;
  for (const n of order) { const z = SHEETS_MM[n]!; if (z.w >= needW && z.h >= needH) { name = n; W = z.w; H = z.h; fits = true; break; } }
  if (!fits) { W = Math.max(W, needW); H = Math.max(H, needH); }

  const s = new Sheet(scale, layers);
  const bx = margin + pad + (W - 2 * margin - gapMm - colW - bodyW) / 2;
  const by = H - margin - titleHmm - pad - siteHmm - Math.max(0, H - 2 * margin - titleHmm - bodyH - 22) / 2;
  const P = new Paper(s, { x: sb.minX - mm(bx), y: sb.minY - mm(by) });
  const legend = new Legend();
  ctx.setbackInfo.length = 0;
  drawBody(s, legend, ctx);

  const cl = P.x(W - margin - colW);
  let cy = P.y(H - margin);
  let stamp: SitePlanSheetInfo['stamp'] = null;
  if (stampH) {
    const x1 = P.x(W - margin), x0 = x1 - mm(stampW), y1 = P.y(H - margin), y0 = y1 - mm(stampH);
    s.rect('stamp', x0, y0, mm(stampW), mm(stampH));
    s.text('stamp', { x: x0, y: y0 - mm(5) }, '[MUNICIPAL STAMP AREA: KEEP CLEAR]', th(s, style, 'note'));
    stamp = { x0, y0, x1, y1 };
    cy -= hStamp + g;
  }
  const kp = keyPlan(s, { x: cl, y: cy });
  cy -= kp.height + g;
  cy -= statsTable(s, { x: cl, y: cy }) + g;
  cy -= footnote(s, { x: cl, y: cy }) + g;
  if (tgs.length) cy -= tgsTable(s, { x: cl, y: cy }) + g;
  cy -= legendPanel(s, { x: cl, y: cy }, legend) + g;
  cy -= notes(s, { x: cl, y: cy }) + g;
  if (pack.length) cy -= packBlock(s, { x: cl, y: cy }) + g;
  titleBlock(s, { x: cl, y: P.y(margin) + hTitle });

  // Title, north arrow and scale bar.
  const tx = P.x(margin + 6);
  s.text('titleBlock', { x: tx, y: P.y(H - margin - 4) - th(s, style, 'title') }, 'SITE PLAN', th(s, style, 'title'));
  s.text('titleBlock', { x: tx, y: P.y(H - margin - 4) - th(s, style, 'title') * 1.9 }, 'DRAFT FOR PROFESSIONAL REVIEW: NOT SEALED, NOT APPROVED, NOT A SURVEY', th(s, style, 'body'));
  addNorthArrow(s, P.pt(bx + siteWmm + pad - 12, by + siteHmm + pad - 12), 14);
  addScaleBar(s, P.pt(bx, by - pad + 8), 80);

  s.rect('frame', P.x(margin), P.y(margin), mm(W - 2 * margin), mm(H - 2 * margin));
  if (input.marginLabels) marginFileLabels(s, P, W, margin, style);
  const d = s.drawing;
  d.extents = { min: P.pt(0, 0), max: P.pt(W, H) };
  d.page = { w: W, h: H, margin };
  return {
    drawing: d,
    info: {
      sheet: name, sheetMm: { w: W, h: H }, scale, fits, keyPlan: kp, statistics: stats, tgs, setbacks: [...ctx.setbackInfo],
      legend: legend.entries.map((e) => e.label), key: legend, stamp, statsPreset: preset, statsTable: st.rows, notePack: pack,
    },
  };
}

/** Vertical "CITY PLAN No." and "CITY FILE No." labels in the right margin, reading bottom to top (engineering set convention). */
export function marginFileLabels(s: Sheet, P: Paper, W: number, margin: number, style: SheetStyle): void {
  const h = th(s, style, 'note');
  s.text('titleBlock', P.pt(W - margin / 2 + 1, 18), 'CITY FILE No. ____________', h, { rotation: 90 });
  s.text('titleBlock', P.pt(W - margin / 2 + 1, 90), 'CITY PLAN No. ____________', h, { rotation: 90 });
}
