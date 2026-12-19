/**
 * The validity gate (SPEC 7.3, "Legal and logical before yield"). A layout passes when:
 *
 * - no piece is an orphan: every piece that is not a lot or the right-of-way is a public block (park, walkway,
 *   landscape, conservation) or a block that fronts a public street for at least the access width, or touches a
 *   future-connection access point;
 * - every lot meets the frontage, area and shape rules (its violations carry none of those rule ids);
 * - no lot line is jagged: the side and rear lot lines, simplified to `jagTolerance`, turn by `jagTurnDeg` or more
 *   at no more than `maxTurns` points (a rectangle turns at two);
 * - no block or open space piece is a hairline strip.
 *
 * The thresholds are design defaults (rulesets/OPEN_QUESTIONS.md), not standards. Pure functions.
 */
import { closestOnSegment, intersection, offset, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../geometry/index.ts';

export interface ValidityParams {
  /** Street frontage a block needs to be held for future development (m): OpenSpaceParams.accessWidth. */
  accessWidth: number;
  /** Simplification tolerance for reading a lot line's turns (m). */
  jagTolerance: number;
  /** A turn of at least this (degrees) counts. */
  jagTurnDeg: number;
  /** Most counted turns along a lot's side and rear lot lines together. */
  maxTurns: number;
  /** Mean width under which a block is a hairline strip (m). */
  thinWidth: number;
}

export const DEFAULT_VALIDITY_PARAMS: ValidityParams = { accessWidth: 6, jagTolerance: 0.5, jagTurnDeg: 20, maxTurns: 4, thinWidth: 0.1 };

export interface ValidityFault {
  kind: 'orphan' | 'lot-rule' | 'jagged' | 'thin-block';
  /** Lot id, or `piece-<n>` for a leftover piece. */
  ref: string;
  detail: string;
}

/** Rule ids the gate holds every lot to: frontage, area and the lot shape rules. */
const GATE_RULES = /^(lot\.frontage\.min|lot\.area\.min|lot\.shape\.)/;
/** In relief mode a lot short of the frontage or area minimum is a deliberate request for relief, listed in the relief schedule: the gate holds it to the shape rules only. */
const SHAPE_RULES = /^lot\.shape\./;

interface GateLot { id: string; polygon: Polygon; violations: readonly { ruleId: string }[] }
interface GatePiece { polygon: Polygon; kind?: 'block' | 'remnant'; use?: string }

/** Length of a polygon's boundary along the right-of-way (m), read as the area of a thin skin over it. */
export function frontageLength(p: Polygon, row: readonly Polygon[]): number {
  const skin = 0.05;
  return totalArea(intersection(offset([p], skin), [...row])) / skin;
}

/** Mean width of a polygon: twice its area over its perimeter (m). */
export function meanWidth(p: Polygon): number {
  const r = p.outer;
  const per = r.reduce((s, a, i) => s + Math.hypot(r[(i + 1) % r.length]!.x - a.x, r[(i + 1) % r.length]!.y - a.y), 0);
  return per > 0 ? (2 * polygonArea(p)) / per : 0;
}

/** Douglas-Peucker simplification of an open polyline. */
function simplifyLine(points: readonly Pt[], tol: number): Pt[] {
  if (points.length < 3) return [...points];
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let far = -1, fd = tol;
    for (let k = i + 1; k < j; k++) { const d = closestOnSegment(points[k]!, points[i]!, points[j]!).dist; if (d > fd) { fd = d; far = k; } }
    if (far >= 0) { keep[far] = true; stack.push([i, far], [far, j]); }
  }
  return points.filter((_, k) => keep[k]);
}

/** Grid cell size for the right-of-way edge index (m): a search setting. */
const CELL = 10;
type EdgeIndex = Map<string, [Pt, Pt][]>;
const indexes = new WeakMap<readonly Polygon[], EdgeIndex>();

/** The right-of-way boundary edges bucketed on a grid, built once per right-of-way array. */
function edgeIndex(row: readonly Polygon[]): EdgeIndex {
  let idx = indexes.get(row);
  if (idx) return idx;
  idx = new Map();
  for (const r of row.flatMap((x) => [x.outer, ...x.holes])) for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    const x0 = Math.floor((Math.min(p.x, q.x) - 0.1) / CELL), x1 = Math.floor((Math.max(p.x, q.x) + 0.1) / CELL);
    const y0 = Math.floor((Math.min(p.y, q.y) - 0.1) / CELL), y1 = Math.floor((Math.max(p.y, q.y) + 0.1) / CELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = `${x},${y}`;
      const list = idx.get(k);
      if (list) list.push([p, q]); else idx.set(k, [[p, q]]);
    }
  }
  indexes.set(row, idx);
  return idx;
}

/** Is an edge on the right-of-way boundary? Its midpoint and ends lie within the skin of one boundary edge. */
function onRow(a: Pt, b: Pt, idx: EdgeIndex): boolean {
  const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  for (const [p, q] of idx.get(`${Math.floor(m.x / CELL)},${Math.floor(m.y / CELL)}`) ?? []) {
    if (closestOnSegment(m, p, q).dist < 0.05 && closestOnSegment(a, p, q).dist < 0.05 && closestOnSegment(b, p, q).dist < 0.05) return true;
  }
  return false;
}

/**
 * Turns of at least `jagTurnDeg` along a lot's boundary away from the street (its side and rear lot lines), after
 * simplifying each run to `jagTolerance`. The points where a run leaves the street are not counted.
 */
export function lotLineTurns(ring: readonly Pt[], row: readonly Polygon[], p: ValidityParams = DEFAULT_VALIDITY_PARAMS): number {
  const idx = edgeIndex(row);
  const n = ring.length;
  const front = ring.map((a, i) => onRow(a, ring[(i + 1) % n]!, idx));
  const runs: Pt[][] = [];
  if (!front.some(Boolean)) runs.push([...ring, ring[0]!]);
  else {
    const start = front.findIndex((f, i) => f && !front[(i + 1) % n]);
    let run: Pt[] = [];
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (front[i]) { if (run.length) { run.push(ring[i]!); runs.push(run); run = []; } continue; }
      run.push(ring[i]!);
    }
    if (run.length) { run.push(ring[(start + 1) % n]!); runs.push(run); }
  }
  const lim = (p.jagTurnDeg * Math.PI) / 180;
  let count = 0;
  for (const r of runs) {
    const s = simplifyLine(r, p.jagTolerance);
    for (let i = 1; i + 1 < s.length; i++) {
      const a = s[i - 1]!, b = s[i]!, c = s[i + 1]!;
      const t = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) >= lim) count++;
    }
  }
  return count;
}

/** Does one lot fail the gate (a frontage, area or shape rule, or a jagged lot line)? */
export function lotFailsGate(l: GateLot, row: readonly Polygon[], params: Partial<ValidityParams> = {}, relief = false): boolean {
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...params };
  return l.violations.some((v) => (relief ? SHAPE_RULES : GATE_RULES).test(v.ruleId)) || lotLineTurns(l.polygon.outer, row, p) > p.maxTurns;
}

/** Every fault in a layout; an empty list means it passes the gate. */
export function validityFaults(input: { lots: readonly GateLot[]; remnants: readonly GatePiece[]; row: readonly Polygon[]; futureConnections?: readonly Pt[]; params?: Partial<ValidityParams>; relief?: boolean }): ValidityFault[] {
  const p = { ...DEFAULT_VALIDITY_PARAMS, ...input.params };
  const out: ValidityFault[] = [];
  const box = (f: Pt) => polygon([pt(f.x - 1, f.y - 1), pt(f.x + 1, f.y - 1), pt(f.x + 1, f.y + 1), pt(f.x - 1, f.y + 1)]);
  const future = (input.futureConnections ?? []).map(box);
  input.remnants.forEach((r, k) => {
    const ref = `piece-${k + 1}`;
    if (meanWidth(r.polygon) < p.thinWidth) out.push({ kind: 'thin-block', ref, detail: `a hairline strip ${polygonArea(r.polygon).toFixed(2)} m² in area` });
    if (r.use) return;
    if (r.kind !== 'block') { out.push({ kind: 'orphan', ref, detail: 'a remnant with no frontage or public purpose' }); return; }
    const f = frontageLength(r.polygon, input.row);
    if (f < p.accessWidth && !future.some((b) => totalArea(intersection([r.polygon], [b])) > 0)) out.push({ kind: 'orphan', ref, detail: `a block with ${f.toFixed(1)} m of street frontage, under ${p.accessWidth} m` });
  });
  for (const l of input.lots) {
    const bad = l.violations.filter((v) => (input.relief ? SHAPE_RULES : GATE_RULES).test(v.ruleId)).map((v) => v.ruleId);
    if (bad.length) out.push({ kind: 'lot-rule', ref: l.id, detail: [...new Set(bad)].join(', ') });
    const turns = lotLineTurns(l.polygon.outer, input.row, p);
    if (turns > p.maxTurns) out.push({ kind: 'jagged', ref: l.id, detail: `${turns} turns along its side and rear lot lines, over ${p.maxTurns}` });
  }
  return out;
}
