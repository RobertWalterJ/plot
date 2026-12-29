import { isSliver, SLIVER } from '../principles/slivers.ts';
import { letters, planBlocks, type PlanBlock } from '../principles/planNames.ts';
import { drawLanes, laneRow, type PlanLane } from './lanes.ts';
import { roomiest } from './lotKit.ts';
import { bounds, difference, pointInPolygon, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { ROUNDING_WIDTH, stripWidth } from '../geometry/landCheck.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { LandUse, Lot, LotResult } from '../generators/lots/index.ts';
import type { MassingResult } from '../generators/massing/index.ts';
import type { MidblockResult } from '../principles/midblock.ts';
import { coordArea, ringCentroidLocal, type Drawing } from './drawing.ts';
import { detectArcs, formatDms, type CurveData } from './curves.ts';
import { resolveLayers, type LayerOverrides } from './layers.ts';
import {
  Sheet, TEXT_MM, addCertificates, addNorthArrow, addScaleBar, addTable, addTitleBlock, type TitleFields,
} from './sheet.ts';
import { paragraphs } from './sheetKit.ts';

/** Drawing tolerance: a lot edge this close to a right-of-way edge is on the street (m). */
export const FRONT_EDGE_TOL = 0.01;
/** Edges shorter than this are not taken as a street frontage (m). */
const MIN_FRONT_EDGE = 0.5;
/** An unallocated area smaller than this is rounding, not a gap (m2). */
const UNALLOCATED_TOL = 0.005;
/** Default plot scale denominator. */
export const DEFAULT_PLAN_SCALE = 1000;

export interface SubdivisionPlanInput {
  site: Polygon;
  roads: RoadResult;
  lots: LotResult;
  /** Blocks to outline; defaults to the road result's blocks. */
  blocks?: Polygon[];
  walkways?: MidblockResult['walkways'];
  /** What each street is called, by its id (planNames.ts). */
  streetNames?: ReadonlyMap<string, string>;
  /** Rear lanes, public right-of-way like the streets. */
  lanes?: readonly PlanLane[];
  openSpace?: Polygon[];
  massings?: MassingResult[];
  title?: TitleFields;
  /** Plot scale denominator, default 1000. */
  scale?: number;
  layerMap?: LayerOverrides;
  /** Homes in the blocks placed for the block list, by the id in `remnant.planned`; null where nothing says how many. */
  blockUnits?: Readonly<Record<string, number | null>>;
  /** Display names for typology ids in the land use schedule. */
  typologyLabels?: Record<string, string>;
  /** Draw each lot's building envelope (default true). */
  showEnvelopes?: boolean;
  /** Draw a frontage dimension string on each lot (default true). */
  lotDimensions?: boolean;
  /** Lines printed in the side panel: survey and title constraints the person chose to ignore (SPEC section 21). */
  surveyNotes?: string[];
}

export interface LandUseRow {
  key: string;
  label: string;
  /** Lots or blocks; null where a count means nothing (streets). */
  count: number | null;
  units: number | null;
  /** Blocks in the line whose homes are not known. They are in no total. */
  open?: number;
  /** Square metres, from the written coordinates. */
  area: number;
  /** Share of the site, 0 to 100. */
  percent: number;
}

export interface LandUseSchedule {
  siteArea: number;
  rows: LandUseRow[];
  total: { count: number; units: number; area: number; percent: number };
}

export interface CurveRecord extends CurveData { id: string; road: string }

export interface SubdivisionPlan { drawing: Drawing; schedule: LandUseSchedule; curves: CurveRecord[] }

const sumArea = (ps: readonly Polygon[]) => ps.reduce((s, p) => s + coordArea(p), 0);

type Blocks = Pick<SubdivisionPlanInput, 'roads' | 'lots' | 'walkways' | 'openSpace'>;
/** The numbered blocks of a plan (planNames.ts). */
export const blocksOn = (i: Blocks): PlanBlock[] => planBlocks({ lots: i.lots.lots, remnants: i.lots.remnants, openSpace: i.openSpace, walkways: i.walkways }, i.roads.remnants);
const USE_KEY: Record<string, string> = { park: 'open', walkway: 'walkways', conservation: 'conservation' };
/** The blocks of a plan by use, one line for each, as every schedule lists them; then the pieces too small to number. */
export function blockRows(i: Blocks, homes?: Readonly<Record<string, number | null>>): (Omit<LandUseRow, 'percent'> & { numbers: number[] })[] {
  const by = new Map<string, PlanBlock[]>();
  for (const b of blocksOn(i)) { const k = b.use ? USE_KEY[b.use] ?? `block:${b.use}` : 'remnants'; by.set(k, [...(by.get(k) ?? []), b]); }
  const undecided = by.get('remnants'); if (undecided) { by.delete('remnants'); by.set('remnants', undecided); }
  const out = [...by].map(([key, of]) => {
    const name = purposeOf(of[0]!), units = of.reduce((n, b) => n + ((b.planned && homes?.[b.planned]) || 0), 0);
    const open = of.filter((b) => b.planned && homes?.[b.planned] === null).length;
    return { key, ...(open ? { open } : {}), label: name.charAt(0) + name.slice(1).toLowerCase(), count: of.length as number | null, units: units || null, area: sumArea(of.map((b) => b.polygon)), numbers: of.map((b) => b.number) };
  });
  const bits = [...i.lots.remnants, ...i.roads.remnants.map((polygon) => ({ polygon }))].filter(isSliver);
  return bits.length ? [...out, { key: 'slivers', label: `Slivers under ${SLIVER} m\u00b2 (${bits.length} pieces, not numbered)`, count: null, units: null, area: sumArea(bits.map((r) => r.polygon)), numbers: [] }] : out;
}

/** The homes of a schedule line: "190", "190 + 1 not set", or nothing where it holds none. */
export const unitsText = (r: Pick<LandUseRow, 'units' | 'open'>): string => [r.units === null ? '' : String(r.units), r.open ? `${r.open} not set` : ''].filter(Boolean).join(' + ');

/**
 * The land use schedule: every area is computed from coordinates, and the total is the site area. Land no line holds, and land
 * two lines both hold, are found on the shapes and each has its own line, so one never hides the other (SPEC 26.14).
 */
export function landUseSchedule(input: Pick<SubdivisionPlanInput, 'site' | 'roads' | 'lots' | 'walkways' | 'lanes' | 'openSpace' | 'typologyLabels' | 'blockUnits'>): LandUseSchedule {
  const siteArea = coordArea(input.site);
  const pct = (a: number) => (siteArea > 0 ? (100 * a) / siteArea : 0);
  const rows: LandUseRow[] = [];
  const byType = new Map<string, { count: number; units: number; area: number }>();
  for (const l of input.lots.lots) {
    const e = byType.get(l.typology) ?? { count: 0, units: 0, area: 0 };
    e.count++;
    e.units += l.units;
    e.area += coordArea(l.polygon);
    byType.set(l.typology, e);
  }
  for (const [id, e] of byType) {
    const label = input.typologyLabels?.[id] ?? id;
    rows.push({ key: `lots:${id}`, label: `Lots: ${label}`, count: e.count, units: e.units, area: e.area, percent: pct(e.area) });
  }
  const streets = sumArea(input.roads.row);
  rows.push({ key: 'streets', label: 'Streets', count: null, units: null, area: streets, percent: pct(streets) });
  const lane = laneRow(input.lanes);
  if (lane) rows.push({ key: 'lanes', label: lane.label, count: lane.count, units: null, area: lane.area, percent: pct(lane.area) });
  for (const g of blockRows(input, input.blockUnits)) rows.push({ ...g, percent: pct(g.area) });
  const used = rows.reduce((s, r) => s + r.area, 0);
  const held = [...input.lots.lots, ...input.lots.remnants].map((l) => l.polygon).concat(input.roads.row, input.roads.remnants, (input.lanes ?? []).flatMap((l) => l.polygon), (input.walkways ?? []).flatMap((w) => w.polygon), input.openSpace ?? []);
  const empty = difference([input.site], held).filter((p) => stripWidth(p) > ROUNDING_WIDTH).reduce((s, p) => s + polygonArea(p), 0), twice = siteArea - used - empty;
  if (empty > UNALLOCATED_TOL) rows.push({ key: 'unallocated', label: 'Unallocated', count: null, units: null, area: empty, percent: pct(empty) });
  if (Math.abs(twice) > UNALLOCATED_TOL) rows.push({ key: 'twice', label: 'Counted twice, or outside the site', count: null, units: null, area: twice, percent: pct(twice) });
  const area = rows.reduce((s, r) => s + r.area, 0);
  return {
    siteArea,
    rows,
    total: {
      count: rows.reduce((s, r) => s + (r.count ?? 0), 0),
      units: rows.reduce((s, r) => s + (r.units ?? 0), 0),
      area,
      percent: pct(area),
    },
  };
}

/** What a block of a use is called on every plan. Land with no use says so. */
export const blockPurpose = (use: string): string => ({ conservation: 'NATURAL AREA', stormwater: 'STORMWATER POND', commercial: 'COMMERCIAL', future: 'FUTURE DEVELOPMENT', undecided: 'USE NOT DECIDED', apartment: 'APARTMENTS',
  condo_townhouse: 'CONDOMINIUM TOWNHOUSES', stacked_townhouse: 'STACKED TOWNHOUSES', back_to_back_townhouse: 'BACK-TO-BACK TOWNHOUSES' })[use] ?? use.replace(/_/g, ' ').toUpperCase();
export const purposeOf = (b: { use?: string | undefined }): string => (b.use ? blockPurpose(b.use) : 'UNDECIDED LAND');

/** Street names are placeholders: STREET A, STREET B, ... STREET AA. */
export const placeholderStreetName = (i: number): string => `STREET ${letters(i)}`;
/** What each street of a layout is called on a sheet: its name on the plan (planNames.ts), or its place in the list where a sheet is given none. */
export const nameOnSheet = (names: ReadonlyMap<string, string> | undefined, roads: readonly { id: string }[]) => (i: number): string => names?.get(roads[i]!.id)?.toUpperCase() ?? placeholderStreetName(i);

export interface Seg { a: Pt; b: Pt }
export const segsOf = (polys: readonly Polygon[]): Seg[] => {
  const out: Seg[] = [];
  for (const p of polys) for (const r of [p.outer, ...p.holes]) for (let i = 0; i < r.length; i++) out.push({ a: r[i]!, b: r[(i + 1) % r.length]! });
  return out;
};
export function distToSeg(p: Pt, s: Seg): number {
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / l2));
  return Math.hypot(p.x - (s.a.x + t * dx), p.y - (s.a.y + t * dy));
}

/** The longest run of consecutive lot edges lying on a right-of-way edge, as vertex indices. */
export function frontChain(ring: readonly Pt[], row: readonly Seg[]): { from: number; to: number; length: number } | null {
  const n = ring.length;
  const on: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i]!, b = ring[(i + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    on.push(len >= MIN_FRONT_EDGE && row.some((s) => distToSeg(m, s) <= FRONT_EDGE_TOL));
  }
  if (!on.some(Boolean)) return null;
  let best: { from: number; to: number; length: number } | null = null;
  for (let start = 0; start < n; start++) {
    if (!on[start] || on[(start + n - 1) % n]) continue; // start of a run
    let len = 0, k = start;
    while (on[k % n] && k - start < n) {
      const a = ring[k % n]!, b = ring[(k + 1) % n]!;
      len += Math.hypot(b.x - a.x, b.y - a.y);
      k++;
    }
    if (!best || len > best.length) best = { from: start, to: k % n, length: len };
  }
  return best ?? { from: 0, to: 0, length: 0 };
}

export function buildSubdivisionPlan(input: SubdivisionPlanInput): Drawing { return subdivisionPlan(input).drawing; }

export function subdivisionPlan(input: SubdivisionPlanInput): SubdivisionPlan {
  const { site, roads, lots } = input;
  const scale = input.scale ?? DEFAULT_PLAN_SCALE;
  const s = new Sheet(scale, resolveLayers(input.layerMap));
  const hN = s.mm(1.6), hS = s.mm(1.2), hD = s.mm(1.2);
  const readable = (deg: number) => { let r = deg; while (r > 90 + 1e-9) r -= 180; while (r <= -90 + 1e-9) r += 180; return r; };

  for (const k of ['siteBoundary', 'roadRow', 'roadCentre', 'lots', 'lotLabels', 'blocks', 'tables', 'titleBlock', 'north', 'dims'] as const) s.register(k);

  s.polygon('siteBoundary', site);
  for (const p of roads.row) s.polygon('roadRow', p);
  for (const b of input.blocks ?? roads.blocks) s.polygon('blocks', b);

  // Streets: centreline, placeholder name, width, curve labels.
  const curves: CurveRecord[] = [], name = nameOnSheet(input.streetNames, roads.roads);
  roads.roads.forEach((r, i) => {
    s.poly('roadCentre', r.centreline, false);
    const pts = r.centreline;
    if (pts.length >= 2) {
      let total = 0;
      for (let k = 0; k < pts.length - 1; k++) total += Math.hypot(pts[k + 1]!.x - pts[k]!.x, pts[k + 1]!.y - pts[k]!.y);
      let run = 0, mid = pts[0]!, ang = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k]!, b = pts[k + 1]!;
        const l = Math.hypot(b.x - a.x, b.y - a.y);
        if (run + l >= total / 2 || k === pts.length - 2) {
          const t = l > 0 ? (total / 2 - run) / l : 0;
          mid = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          ang = readable((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
          break;
        }
        run += l;
      }
      const rad = (ang * Math.PI) / 180;
      const up = { x: -Math.sin(rad), y: Math.cos(rad) };
      const h = s.mm(TEXT_MM.small);
      s.text('roadLabels', { x: mid.x + up.x * h * 0.8, y: mid.y + up.y * h * 0.8 }, name(i), h, { rotation: ang, align: 'center' });
      const width = `${Number(r.width.toFixed(2))} m ROW`;
      s.text('roadLabels', { x: mid.x - up.x * h * 1.8, y: mid.y - up.y * h * 1.8 }, width, h, { rotation: ang, align: 'center' });
    }
    for (const c of detectArcs(r.centreline)) {
      const rec: CurveRecord = { ...c, id: `C${curves.length + 1}`, road: name(i) };
      curves.push(rec);
      const m = r.centreline[Math.floor((c.startIndex + c.endIndex) / 2)]!;
      const ox = m.x - c.centre.x, oy = m.y - c.centre.y;
      const ol = Math.hypot(ox, oy) || 1;
      const off = s.mm(5);
      s.text('roadLabels', { x: m.x + (ox / ol) * off, y: m.y + (oy / ol) * off }, rec.id, s.mm(TEXT_MM.small), { align: 'center' });
    }
  });

  drawLanes(s, input.lanes, s.mm(TEXT_MM.small));

  // Lots: closed polygons, labels, frontage dimension, envelope.
  const rowSegs = segsOf(roads.row);
  for (const lot of lots.lots) drawLot(s, lot, rowSegs, { hN, hS, hD, readable, dims: input.lotDimensions ?? true, env: input.showEnvelopes ?? true });

  // Other blocks, by their numbers on the plan.
  const blockLabel = ({ number: blockNo, polygon: poly }: PlanBlock, purpose: string) => {
    const c = ringCentroidLocal(poly.outer);
    // Labels inside the block: round its centroid where they fit, else at the roomiest point inside it.
    const fits = (q: Pt) => [hN * 0.9, -hS * 0.4, -hS * 1.9].every((dy) => pointInPolygon({ x: q.x, y: q.y + dy }, poly));
    const at = fits(c) ? c : roomiest(poly.outer, (q) => pointInPolygon(q, poly)) ?? (pointInPolygon(c, poly) ? c : poly.outer[0]!);
    // A block too small to hold three lines carries one, set at its roomiest point, so no label falls in a lot.
    if (!fits(at)) s.text('lotLabels', at, `BLOCK ${blockNo} ${purpose} ${coordArea(poly).toFixed(2)} m\u00b2`, hS, { align: 'center' });
    else {
      s.text('lotLabels', { x: at.x, y: at.y + hN * 0.9 }, `BLOCK ${blockNo}`, hN, { align: 'center' });
      s.text('lotLabels', { x: at.x, y: at.y - hS * 0.4 }, purpose, hS, { align: 'center' });
      s.text('lotLabels', { x: at.x, y: at.y - hS * 1.9 }, `${coordArea(poly).toFixed(2)} m\u00b2`, hS, { align: 'center' });
    }
  };
  for (const b of blocksOn(input)) {
    s.polygon(b.of === 'open' ? 'openSpace' : b.of === 'walkway' ? 'walkways' : 'remnants', b.polygon);
    blockLabel(b, purposeOf(b));
  }
  for (const r of [...lots.remnants, ...roads.remnants.map((polygon) => ({ polygon }))]) if (isSliver(r)) s.polygon('remnants', r.polygon);

  for (const m of input.massings ?? []) {
    m.tiers.forEach((t, i) => {
      for (const p of t.footprint) s.polygon('envelopes', p);
      const base = t.footprint[0];
      if (i === 0 && base) {
        const c = ringCentroidLocal(base.outer);
        s.text('envelopes', c, `${m.storeys} ST`, hS, { align: 'center' });
      }
    });
  }

  // Side panel: north arrow, scale bar, schedules, certificates, title block.
  const b = bounds(site.outer);
  const x0 = b.maxX + s.mm(18);
  const top = b.maxY;
  const gap = s.mm(8);
  addNorthArrow(s, { x: x0 + s.mm(10), y: top - s.mm(14) });
  addScaleBar(s, { x: x0 + s.mm(30), y: top - s.mm(12) });
  let y = top - s.mm(34);

  const schedule = landUseSchedule(input);
  const f2 = (v: number) => v.toFixed(2);
  const rows: string[][] = [['DESCRIPTION', 'LOTS/BLKS', 'UNITS', 'AREA (m\u00b2)', '% OF SITE']];
  for (const r of schedule.rows) rows.push([r.label, r.count === null ? '' : String(r.count), unitsText(r).toUpperCase(), f2(r.area), r.percent.toFixed(1)]);
  rows.push(['TOTAL', String(schedule.total.count), String(schedule.total.units), f2(schedule.total.area), schedule.total.percent.toFixed(1)]);
  const cols = [{ width: 50 }, { width: 18, align: 'right' as const }, { width: 24, align: 'right' as const }, { width: 26, align: 'right' as const }, { width: 22, align: 'right' as const }];
  y -= addTable(s, { x: x0, y }, cols, rows, { headerRows: 1, title: 'LAND USE SCHEDULE' }) + gap;

  if (curves.length) {
    const crow: string[][] = [['CURVE', 'RADIUS (m)', 'ARC (m)', 'CHORD (m)', 'CHORD BEARING', 'DELTA']];
    for (const c of curves) crow.push([c.id, f2(c.radius), f2(c.arcLength), f2(c.chordLength), formatDms(c.chordBearing), formatDms(c.delta)]);
    const cc = [{ width: 14 }, { width: 22, align: 'right' as const }, { width: 22, align: 'right' as const }, { width: 22, align: 'right' as const }, { width: 28, align: 'right' as const }, { width: 22, align: 'right' as const }];
    y -= addTable(s, { x: x0, y }, cc, crow, { headerRows: 1, title: 'CURVE DATA' }) + gap;
  }

  if (input.surveyNotes?.length) y -= paragraphs(s, 'tables', { x: x0, y }, 130, input.surveyNotes, s.mm(TEXT_MM.small)) + gap;
  y -= addCertificates(s, { x: x0, y }, 130) + gap;
  addTitleBlock(s, { x: x0, y }, 130, { drawing: 'DRAFT PLAN OF SUBDIVISION', ...input.title });
  return { drawing: s.drawing, schedule, curves };
}

function drawLot(
  s: Sheet, lot: Lot, row: readonly Seg[],
  o: { hN: number; hS: number; hD: number; readable: (d: number) => number; dims: boolean; env: boolean },
): void {
  const poly = lot.polygon;
  s.polygon('lots', poly);
  if (o.env && lot.envelope) s.polygon('envelopes', lot.envelope);
  const ring = poly.outer;
  const chain = frontChain(ring, row);
  let c = ringCentroidLocal(ring);
  if (!pointInPolygon(c, poly)) c = { x: ring.reduce((a, p) => a + p.x, 0) / ring.length, y: ring.reduce((a, p) => a + p.y, 0) / ring.length };

  // Depth direction: from the street, into the lot (interior is on the left of a counter-clockwise ring).
  let rot = 0;
  if (chain && chain.length > 0) {
    const a = ring[chain.from]!, b = ring[chain.to]!;
    const ux = b.x - a.x, uy = b.y - a.y;
    if (Math.hypot(ux, uy) > 1e-9) rot = o.readable((Math.atan2(ux, -uy) * 180) / Math.PI);
    // A frontage shorter than its own figure would print over the next one. The lot table has them all.
    if (o.dims && chain.length >= o.hD * 0.6 * chain.length.toFixed(2).length) {
      s.dim('lotDims', a, b,  -s.mm(3), o.hD, chain.length.toFixed(2));
    }
  }
  const rad = (rot * Math.PI) / 180;
  const up = { x: -Math.sin(rad), y: Math.cos(rad) };
  // A narrow or bent lot: the labels move to the roomiest point inside it, so none falls in the lot next door.
  if (![o.hS * 0.8, -o.hS * 0.7, -o.hS * 2.2].every((b) => pointInPolygon({ x: c.x + up.x * b, y: c.y + up.y * b }, poly))) c = roomiest(ring, (q) => pointInPolygon(q, poly)) ?? c;
  const at = (b: number): Pt => ({ x: c.x + up.x * b, y: c.y + up.y * b });
  s.text('lotLabels', at(o.hS * 0.8), String(lot.number), o.hN, { rotation: rot, align: 'center' });
  if (lot.frontage < o.hN + o.hS * 3) return;
  s.text('lotLabels', at(-o.hS * 0.7), `${coordArea(poly).toFixed(2)} m\u00b2`, o.hS, { rotation: rot, align: 'center' });
  s.text('lotLabels', at(-o.hS * 2.2), `${lot.frontage.toFixed(2)}x${lot.depth.toFixed(2)}`, o.hS, { rotation: rot, align: 'center' });
}
