/**
 * Surface parking generator (SPEC section 5.2, v1).
 *
 * Pure function: (boundary, ruleset, params, mode) => layout options. Every
 * planning dimension comes from the ruleset through `resolve`; the only
 * numbers here are geometric tolerances and search settings.
 *
 * Method, in a frame rotated so bays run along the x axis:
 *  1. Shrink the boundary by the landscape strip (usable area).
 *  2. Reserve a circulation loop just inside it, as wide as a two-way aisle
 *     at 90 degrees; bays go in the field inside the loop and every bay
 *     aisle runs out to the loop.
 *  3. Stack modules (stall row + aisle + stall row) across the field, trying
 *     several phases; leftover bands get single-loaded modules.
 *  4. Fill each row greedily with slots (stalls, islands every N stalls),
 *     keeping only slots that fit wholly in the field with their aisle in front.
 *  5. Put accessible spaces (with access aisles) in the rows nearest the
 *     access target, re-pack, and repeat until the accessible count settles.
 *  6. Score by stalls, then aisle area per stall; return the best options.
 */
import { requireSound } from '../../geometry/outline.ts';
import {
  bounds, centroid, convexInside, difference, edgeDirections, intersection, offset, polygon, polygonArea, pt,
  rotatePolygon, rotateRing, totalArea, union, type Polygon, type Pt, type Ring,
} from '../../geometry/index.ts';
import { subtractNear } from '../../geometry/spatial.ts';
import {
  accessibleWidths, allocateAccessible, check, resolve, resolveIfApplicable, resolveParameter,
  type Requirement, type Violation,
} from '../../rules/index.ts';
import type { Scope } from '../../rules/expr.ts';
import type { Measure, ParkingInput, ParkingLayout, ParkingResult, Stall, StallKind } from './types.ts';

export * from './types.ts';

/** Search settings (not planning standards). */
const SCAN_STEP = 0.1;
const PHASES = [0, 0.25, 0.5, 0.75];
const MAX_ORIENTATIONS = 6;
const DEG = Math.PI / 180;

interface Dims {
  angle: number;            // degrees
  aisle: number;            // drive aisle width for this angle
  loop: number;             // circulation loop width
  length: number;           // stall length
  width: number;            // stall width
  depth: number;            // row depth across the band
  accLength: number;
  accWidthA: number;
  accWidthB: number;
  accAisle: number;
  accParallel: boolean;     // accessible stalls laid parallel (in a parallel layout)
  accFits: boolean;         // accessible stalls fit this row depth
}

/** One placed item in a row, in the rotated frame. */
interface Placed { kind: StallKind | 'island' | 'access-aisle'; ring: Ring }

interface SlotSpec { kind: 'standard' | 'island' | 'accessible'; widths: { kind: StallKind | 'access-aisle'; w: number }[] }

interface Row {
  y0: number; y1: number;   // band
  up: boolean;              // stalls open upward (aisle above)
  aisle: [number, number];  // aisle band served
  items: Placed[];
}

interface Candidate {
  orientation: number;
  dims: Dims;
  rows: Row[];
  aisles: Polygon[];        // rotated frame
  loop: Polygon[];
  usable: Polygon[];
}

export function generateParking(input: ParkingInput): ParkingResult {
  const t0 = globalThis.performance?.now() ?? Date.now();
  const { boundary, rules, params, mode } = input;
  requireSound(boundary.outer);
  const ref = input.geometryRef ?? 'site';
  const opts = input.resolveOptions ?? {};
  const whole: Polygon = polygon(boundary.outer, boundary.holes);
  // Excluded land leaves the parking field; the largest piece left is laid out.
  const ex = (input.exclusions ?? []).filter((p) => p.outer.length >= 3);
  const left = ex.length ? subtractNear([whole], ex).sort((a, b) => polygonArea(b) - polygonArea(a)) : [whole];
  if (!left.length) return { options: [], elapsedMs: (globalThis.performance?.now() ?? Date.now()) - t0 };
  const base: Polygon = left[0]!;
  const pivot = centroid(base.outer);
  const violations: Violation[] = [];
  const requirements: Record<string, Requirement> = {};

  /** A rule value with overrides applied by compliance mode; logs relief. */
  const param = (role: string, ruleId: string, ctx: Scope): number => {
    const ruleOnly = resolve(rules, ruleId, ctx, { settings: opts.settings });
    const withOverrides = resolve(rules, ruleId, ctx, opts);
    requirements[role] = ruleOnly;
    if (!withOverrides.overriddenBy) return ruleOnly.value;
    const r = resolveParameter(ruleOnly, withOverrides.value, mode, ref);
    if (r.violation) violations.push(r.violation);
    return r.value;
  };
  const has = (id: string) => rules.rules.has(id);

  const usable0 = offset([base], -params.perimeterStrip);
  const loopWidth = param('circulationAisle', 'parking.driveAisle.width', { stallAngle: 90 });
  const field0 = offset(usable0, -loopWidth);
  const notes: string[] = [];
  if (totalArea(field0) <= 0) {
    return { options: [], elapsedMs: (globalThis.performance?.now() ?? Date.now()) - t0 };
  }

  const widths = accessibleWidths(rules, { parallel: false }, opts);
  requirements.accessibleWidthA = widths.typeA;
  requirements.accessibleWidthB = widths.typeB;
  const accAisle = Math.max(
    has('parking.accessible.barrierFreeAisle.width') ? resolve(rules, 'parking.accessible.barrierFreeAisle.width', {}, opts).value : 0,
    has('parking.accessible.accessAisle.width') ? resolve(rules, 'parking.accessible.accessAisle.width', {}, opts).value : 0,
  );

  const dimsFor = (angle: number): Dims => {
    const parallel = angle === 0;
    const aisle = param(`driveAisle@${angle}`, 'parking.driveAisle.width', { stallAngle: angle });
    const length = param('stallLength', 'parking.space.length', { parallel });
    const width = param('stallWidth', 'parking.space.width', { parallel, aisleWidth: aisle, obstructedSides: 0 });
    const a = angle * DEG;
    const depth = parallel ? width : length * Math.sin(a) + width * Math.cos(a);
    const accLength = has('parking.accessible.length') ? resolve(rules, 'parking.accessible.length', { parallel }, opts).value : length;
    const accW = parallel && has('parking.accessible.width') ? resolve(rules, 'parking.accessible.width', { parallel: true }, opts).value : null;
    return {
      angle, aisle, loop: loopWidth, length, width, depth, accLength,
      accWidthA: accW ?? widths.typeA.value,
      accWidthB: accW ?? widths.typeB.value,
      accAisle,
      accParallel: parallel,
      accFits: parallel ? true : accLength <= depth + 1e-9,
    };
  };

  const orientations = (params.orientations?.length ? params.orientations.map((d) => d * DEG) : edgeDirections(base.outer)).slice(0, MAX_ORIENTATIONS);
  const target = params.accessTarget ?? pivot;
  const candidates: { layout: ParkingLayout; score: number }[] = [];

  for (const angle of params.stallAngles) {
    const dims = dimsFor(angle);
    for (const theta of orientations) {
      // Rotated frame: bays run along x.
      const usable = usable0.map((p) => rotatePolygon(p, -theta, pivot));
      const field = field0.map((p) => rotatePolygon(p, -theta, pivot));
      const tgt = rotateRing([target], -theta, pivot)[0]!;
      for (const phase of PHASES) {
        const cand = packCandidate(usable, field, dims, phase, tgt, theta, params, rules, opts, mode, ref);
        if (!cand) continue;
        const layout = finishLayout(cand, base, pivot, dims, params, rules, opts, mode, ref, requirements, violations, notes);
        const score = layout.metrics.stalls * 1e6 - layout.metrics.aislePerStall;
        candidates.push({ layout, score });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  // Keep distinct options (different orientation or angle), best first.
  const seen = new Set<string>();
  const options: ParkingLayout[] = [];
  for (const c of candidates) {
    const key = `${c.layout.orientation.toFixed(1)}@${c.layout.stallAngle}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(c.layout);
    if (options.length >= (params.maxOptions ?? 3)) break;
  }
  for (const o of options) o.landscape = landscapeOf(o, base, params.perimeterStrip);
  return { options, elapsedMs: (globalThis.performance?.now() ?? Date.now()) - t0 };
}

/** What a layout with its own rows takes from the rules: sizes at 90 degrees, planted islands, and the accessible spaces for a total. */
export interface RowStandards {
  width: number; length: number; aisle: number;
  islandEvery: number; islandWidth: number;
  /** Accessible spaces for a lot of `total` spaces, in pairs that share an access aisle, each part with its width. */
  accessible(total: number): { kind: StallKind | 'access-aisle'; w: number }[][];
}

/** The by-law's parking sizes for rows laid out elsewhere (a shops block). Null where the ruleset has none. */
export function rowStandards(input: Pick<ParkingInput, 'rules' | 'params' | 'mode' | 'resolveOptions'>): RowStandards | null {
  const { rules, params, mode } = input, opts = input.resolveOptions ?? {}, has = (id: string) => rules.rules.has(id);
  if (!has('parking.driveAisle.width') || !has('parking.space.length') || !has('parking.space.width')) return null;
  const v = (id: string, ctx: Scope) => resolve(rules, id, ctx, opts).value, aisle = v('parking.driveAisle.width', { stallAngle: 90 });
  const acc = { accWidthA: 0, accWidthB: 0, accAisle: 0, accParallel: false } as Dims, length = v('parking.space.length', { parallel: false });
  let deep = length;
  const counted = accessibleRequirement(1, params, rules, opts);
  if (counted) {
    const w = accessibleWidths(rules, { parallel: false }, opts);
    acc.accWidthA = w.typeA.value; acc.accWidthB = w.typeB.value;
    acc.accAisle = Math.max(has('parking.accessible.barrierFreeAisle.width') ? v('parking.accessible.barrierFreeAisle.width', {}) : 0, has('parking.accessible.accessAisle.width') ? v('parking.accessible.accessAisle.width', {}) : 0);
    if (has('parking.accessible.length')) deep = Math.max(deep, v('parking.accessible.length', { parallel: false }));
  }
  return {
    aisle, length: deep, width: v('parking.space.width', { parallel: false, aisleWidth: aisle, obstructedSides: 0 }), islandEvery: params.islandEvery, islandWidth: params.islandWidth,
    accessible: (total) => {
      const r = total > 0 ? accessibleRequirement(total, params, rules, opts) : null;
      if (!r) return [];
      const a = allocateAccessible({ required: r.required, typeAMinimum: r.typeAMin, policy: params.typeAPolicy ?? { kind: 'minimum' }, mode, geometryRef: 'site' });
      return accessibleSlots(a.typeA, a.typeB, acc).map((s) => s.widths);
    },
  };
}

// ---------------------------------------------------------------------------
// Packing

function packCandidate(
  usable: Polygon[], field: Polygon[], dims: Dims, phase: number, target: Pt, theta: number,
  params: ParkingInput['params'], rules: ParkingInput['rules'], opts: NonNullable<ParkingInput['resolveOptions']>,
  mode: ParkingInput['mode'], ref: string,
): Candidate | null {
  const b = field.map((p) => bounds(p.outer)).reduce((u, v) => ({
    minX: Math.min(u.minX, v.minX), minY: Math.min(u.minY, v.minY), maxX: Math.max(u.maxX, v.maxX), maxY: Math.max(u.maxY, v.maxY),
  }));
  const D = dims.depth, A = dims.aisle, H = 2 * D + A;

  // Lay out bands: optional single-loaded module below, double modules, optional single above.
  const rows: Row[] = [];
  let y = b.minY + phase * H;
  if (y - b.minY >= D + A) rows.push(...singleModule(y - (D + A), D, A, 'row-then-aisle'));
  else y = b.minY + (phase > 0 ? phase * H : 0);
  if (phase > 0 && y - b.minY < D + A) y = b.minY; // too thin for a single: start at the edge
  while (y + H <= b.maxY + 1e-9) {
    rows.push(
      { y0: y, y1: y + D, up: true, aisle: [y + D, y + D + A], items: [] },
      { y0: y + D + A, y1: y + H, up: false, aisle: [y + D, y + D + A], items: [] },
    );
    y += H;
  }
  if (b.maxY - y >= D + A - 1e-9) rows.push(...singleModule(y, D, A, 'aisle-then-row'));
  if (!rows.length) return null;

  // Pass 1: standard stalls and islands only.
  for (const row of rows) fillRow(row, field, dims, params, [], target);
  let total = countStalls(rows);
  if (!total) return null;

  // Passes 2+: accessible spaces in the rows nearest the target.
  if (dims.accFits) {
    let placedFor = -1;
    for (let pass = 0; pass < 3; pass++) {
      const req = accessibleRequirement(total, params, rules, opts);
      if (!req || req.required.value === placedFor) break;
      const alloc = allocateAccessible({ required: req.required, typeAMinimum: req.typeAMin, policy: params.typeAPolicy ?? { kind: 'minimum' }, mode, geometryRef: ref });
      const queue = accessibleSlots(alloc.typeA, alloc.typeB, dims);
      const order = [...rows].sort((r1, r2) => rowDistance(r1, target) - rowDistance(r2, target));
      for (const row of rows) row.items = [];
      let remaining = queue;
      for (const row of order) remaining = fillRow(row, field, dims, params, remaining, target);
      total = countStalls(rows);
      placedFor = req.required.value;
    }
  }

  // Aisles: each served band, clipped to the usable area, keeping pieces that touch stalls.
  const aisles: Polygon[] = [];
  const bands = new Map<string, Row[]>();
  for (const row of rows) {
    const k = `${row.aisle[0]}:${row.aisle[1]}`;
    bands.set(k, [...(bands.get(k) ?? []), row]);
  }
  for (const rs of bands.values()) {
    const stallsX = rs.flatMap((r) => r.items.filter((i) => i.kind !== 'island').flatMap((i) => i.ring.map((p) => p.x)));
    if (!stallsX.length) continue;
    const [a0, a1] = rs[0]!.aisle;
    const band = polygon([pt(-1e7, a0), pt(1e7, a0), pt(1e7, a1), pt(-1e7, a1)]);
    const lo = Math.min(...stallsX), hi = Math.max(...stallsX);
    for (const piece of intersection([band], usable)) {
      const pb = bounds(piece.outer);
      if (pb.maxX >= lo && pb.minX <= hi) aisles.push(piece);
    }
  }
  const loop = difference(usable, field);
  return { orientation: theta, dims, rows, aisles, loop, usable };
}

function singleModule(y: number, D: number, A: number, kind: 'row-then-aisle' | 'aisle-then-row'): Row[] {
  return kind === 'row-then-aisle'
    ? [{ y0: y, y1: y + D, up: true, aisle: [y + D, y + D + A], items: [] }]
    : [{ y0: y + A, y1: y + A + D, up: false, aisle: [y, y + A], items: [] }];
}

const countStalls = (rows: Row[]) => rows.reduce((n, r) => n + r.items.filter((i) => i.kind !== 'island' && i.kind !== 'access-aisle').length, 0);

function rowDistance(row: Row, t: Pt): number {
  const xs = row.items.flatMap((i) => i.ring.map((p) => p.x));
  if (!xs.length) return Infinity;
  const cx = Math.max(Math.min(t.x, Math.max(...xs)), Math.min(...xs));
  const cy = (row.y0 + row.y1) / 2;
  return Math.hypot(cx - t.x, cy - t.y);
}

function accessibleSlots(typeA: number, typeB: number, dims: Dims): SlotSpec[] {
  const kinds: StallKind[] = [...Array(typeA).fill('accessible-a'), ...Array(typeB).fill('accessible-b')];
  const w = (k: StallKind) => (k === 'accessible-a' ? dims.accWidthA : dims.accWidthB);
  const out: SlotSpec[] = [];
  for (let i = 0; i < kinds.length; i += 2) {
    const k1 = kinds[i]!, k2 = kinds[i + 1];
    const widths: SlotSpec['widths'] = [{ kind: k1, w: w(k1) }];
    if (dims.accAisle > 0 && !dims.accParallel) widths.push({ kind: 'access-aisle', w: dims.accAisle });
    if (k2) widths.push({ kind: k2, w: w(k2) });
    out.push({ kind: 'accessible', widths });
  }
  return out;
}

/**
 * Fill one row left to right (or right to left, toward the target), taking
 * slots from `queue` first (accessible groups), then standard stalls with an
 * island after every N. Returns the queue items that did not fit.
 */
function fillRow(row: Row, field: Polygon[], dims: Dims, params: ParkingInput['params'], queue: SlotSpec[], target: Pt): SlotSpec[] {
  const band = polygon([pt(-1e7, row.y0), pt(1e7, row.y0), pt(1e7, row.y1), pt(-1e7, row.y1)]);
  const spans = intersection([band], field).map((p) => bounds(p.outer));
  if (!spans.length) return queue;
  const left = Math.min(...spans.map((s) => s.minX)), right = Math.max(...spans.map((s) => s.maxX));
  const towardRight = target.x > (left + right) / 2;
  const pending = [...queue];
  const standard: SlotSpec = { kind: 'standard', widths: [{ kind: 'standard', w: dims.width }] };
  const island: SlotSpec = { kind: 'island', widths: [{ kind: 'island' as never, w: params.islandWidth }] };

  let x = towardRight ? right : left;
  let run = 0;
  while (towardRight ? x > left : x < right) {
    let spec: SlotSpec = pending[0] ?? standard;
    if (!pending.length && params.islandEvery > 0 && run >= params.islandEvery) spec = island;
    const placed = buildSlot(spec, x, row, dims, towardRight);
    if (placed && fits(placed.items, placed.front, field)) {
      row.items.push(...placed.items);
      x = placed.next;
      if (spec === island) run = 0;
      else if (pending.length && spec === pending[0]) pending.shift();
      else run++;
    } else {
      if (spec === island) run = 0; // no room for the island: carry on with stalls
      else run = 0;
      x += towardRight ? -SCAN_STEP : SCAN_STEP;
    }
  }
  return pending;
}

function fits(items: Placed[], front: Ring, field: Polygon[]): boolean {
  const inside = (r: Ring) => field.some((p) => convexInside(r, p));
  return items.every((i) => inside(i.ring)) && inside(front);
}

/**
 * Build a slot's rectangles starting at x (its left edge, or right edge when
 * filling leftward). Stalls are rectangles at the row angle; accessible
 * stalls in angled rows are laid at 90 degrees within the row depth.
 */
function buildSlot(spec: SlotSpec, x: number, row: Row, dims: Dims, leftward: boolean): { items: Placed[]; front: Ring; next: number } | null {
  const perpendicular = spec.kind === 'accessible' && !dims.accParallel;
  const angle = perpendicular ? 90 : dims.angle;
  const a = angle * DEG;
  const parallel = angle === 0;
  const len = spec.kind === 'accessible' ? dims.accLength : dims.length;
  const items: Placed[] = [];
  let cursor = 0;
  for (const part of spec.widths) {
    const stride = parallel ? len : part.w / Math.sin(a);
    const rectLen = part.kind === 'access-aisle' || part.kind === ('island' as never) ? (parallel ? part.w : len) : len;
    const r = stallRect(part.w, parallel ? len : rectLen, a, parallel);
    items.push({ kind: part.kind as Placed['kind'], ring: r.map((p) => pt(p.x + cursor, p.y)) });
    cursor += stride;
  }
  const extent = Math.max(...items.flatMap((i) => i.ring.map((p) => p.x)));
  const shift = leftward ? x - extent : x;
  const placeY = (p: Pt): Pt => {
    // Rectangles are built with y in [0, depth]; place in the band, mirrored for downward rows.
    const yy = row.up ? row.y1 - (maxY - p.y) : row.y0 + (maxY - p.y);
    return pt(p.x + shift, yy);
  };
  const maxY = Math.max(...items.flatMap((i) => i.ring.map((p) => p.y)));
  if (maxY > row.y1 - row.y0 + 1e-9) return null; // deeper than the row
  const placedItems = items.map((i) => ({ kind: i.kind, ring: orient(i.ring.map(placeY)) }));
  const xs = placedItems.flatMap((i) => i.ring.map((p) => p.x));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const [a0, a1] = row.aisle;
  const front: Ring = [pt(x0, a0), pt(x1, a0), pt(x1, a1), pt(x0, a1)];
  const width = cursor;
  return { items: placedItems, front, next: leftward ? x - width : x + width };
}

/** A w x l rectangle whose long axis makes angle a with the aisle, with y spanning [0, depth]. */
function stallRect(w: number, l: number, a: number, parallel: boolean): Ring {
  if (parallel) return [pt(0, 0), pt(l, 0), pt(l, w), pt(0, w)];
  const u = pt(Math.cos(a), Math.sin(a));   // along the stall
  const v = pt(Math.sin(a), -Math.cos(a));  // across the stall
  const c0 = pt(0, w * Math.cos(a));        // lift so the lowest corner sits on y = 0
  const r = [c0, pt(c0.x + w * v.x, c0.y + w * v.y), pt(c0.x + w * v.x + l * u.x, c0.y + w * v.y + l * u.y), pt(c0.x + l * u.x, c0.y + l * u.y)];
  const minX = Math.min(...r.map((p) => p.x));
  return r.map((p) => pt(p.x - minX, p.y));
}

const orient = (r: Ring): Ring => polygon(r).outer;

// ---------------------------------------------------------------------------
// Requirements, metrics and output

function accessibleRequirement(total: number, params: ParkingInput['params'], rules: ParkingInput['rules'], opts: NonNullable<ParkingInput['resolveOptions']>) {
  const reqs = [
    resolveIfApplicable(rules, 'parking.accessible.count.shareOfProvided', { use: params.use, parkingZone: params.parkingZone, spacesProvided: total }, opts),
    rules.rules.has('parking.accessible.count.provincial') ? resolve(rules, 'parking.accessible.count.provincial', { totalSpaces: total }, opts) : null,
  ].filter((r): r is Requirement => !!r);
  if (!reqs.length) return null;
  const required = reqs.reduce((m, r) => (r.value > m.value ? r : m));
  const typeAMin: Requirement = rules.rules.has('parking.accessible.typeA.minimum')
    ? resolve(rules, 'parking.accessible.typeA.minimum', { totalSpaces: total, accessibleCount: required.value }, opts)
    : { ...required, ruleId: 'none', title: 'No Type A minimum in the selected rulesets', value: 0 };
  return { required, typeAMin };
}

function finishLayout(
  cand: Candidate, boundary: Polygon, pivot: Pt, dims: Dims, params: ParkingInput['params'], rules: ParkingInput['rules'],
  opts: NonNullable<ParkingInput['resolveOptions']>, mode: ParkingInput['mode'], ref: string,
  sharedReqs: Record<string, Requirement>, sharedViolations: Violation[], sharedNotes: string[],
): ParkingLayout {
  const back = (r: Ring) => rotateRing(r, cand.orientation, pivot);
  const backP = (p: Polygon) => rotatePolygon(p, cand.orientation, pivot);
  const stalls: Stall[] = [];
  const islands: Polygon[] = [];
  const accessAisles: Polygon[] = [];
  for (const row of cand.rows) {
    for (const it of row.items) {
      if (it.kind === 'island') islands.push(polygon(back(it.ring)));
      else if (it.kind === 'access-aisle') accessAisles.push(polygon(back(it.ring)));
      else stalls.push({ id: `S${stalls.length + 1}`, kind: it.kind, ring: polygon(back(it.ring)).outer, angle: it.kind === 'standard' ? dims.angle : dims.accParallel ? 0 : 90 });
    }
  }
  const aisles = union([...cand.aisles, ...cand.loop]).map(backP);
  const total = stalls.length;
  const accA = stalls.filter((s) => s.kind === 'accessible-a').length;
  const accB = stalls.filter((s) => s.kind === 'accessible-b').length;
  const boundaryArea = polygonArea(boundary);
  const aisleArea = totalArea(aisles);
  const stallArea = stalls.reduce((s, st) => s + polygonArea({ outer: st.ring, holes: [] }), 0);
  const accAisleArea = totalArea(accessAisles);
  const landscapeArea = Math.max(0, boundaryArea - aisleArea - stallArea - accAisleArea);

  const violations: Violation[] = [...sharedViolations];
  const notes: string[] = [...sharedNotes];
  const table: Measure[] = [];
  const requirements: Record<string, Requirement> = { ...sharedReqs };

  const rp = params.requiredParking;
  table.push({ label: 'Parking spaces', provided: total, required: rp?.min, unit: 'spaces', clause: rp?.min !== undefined || rp?.max !== undefined ? 'User-entered rate' : undefined,
    ok: (rp?.min === undefined || total >= rp.min) && (rp?.max === undefined || total <= rp.max) });
  if (rp?.min !== undefined && total < rp.min) violations.push(userViolation('parking.required.min', 'Minimum parking (user-entered rate)', 'min', rp.min, total, ref));
  if (rp?.max !== undefined && total > rp.max) violations.push(userViolation('parking.required.max', 'Maximum parking (user-entered rate)', 'max', rp.max, total, ref));

  const acc = accessibleRequirement(total, params, rules, opts);
  if (acc) {
    requirements.accessibleCount = acc.required;
    requirements.typeAMinimum = acc.typeAMin;
    const short = check(acc.required, accA + accB, ref);
    const shortA = acc.typeAMin.ruleId === 'none' ? null : check(acc.typeAMin, accA, ref);
    table.push({ label: 'Accessible spaces', required: acc.required.value, provided: accA + accB, unit: 'spaces', clause: acc.required.citation.clause, ok: !short });
    if (acc.typeAMin.ruleId !== 'none') table.push({ label: 'Type A (van accessible)', required: acc.typeAMin.value, provided: accA, unit: 'spaces', clause: acc.typeAMin.citation.clause, ok: !shortA });
    if (short) violations.push(short);
    if (shortA) violations.push(shortA);
    if (!dims.accFits && acc.required.value > 0) notes.push(`Accessible spaces do not fit a ${dims.angle} degree row; place them by hand or choose 45 to 90 degrees.`);
  }
  const aisleReq = requirements[`driveAisle@${dims.angle}`];
  if (aisleReq) table.push({ label: `Drive aisle (${dims.angle} degree stalls)`, required: aisleReq.value, provided: dims.aisle, unit: 'm', clause: aisleReq.citation.clause, ok: dims.aisle >= aisleReq.value - 1e-9 });
  const lenReq = requirements.stallLength, widReq = requirements.stallWidth;
  if (lenReq) table.push({ label: 'Stall length', required: lenReq.value, provided: dims.length, unit: 'm', clause: lenReq.citation.clause, ok: dims.length >= lenReq.value - 1e-9 });
  if (widReq) table.push({ label: 'Stall width', required: widReq.value, provided: dims.width, unit: 'm', clause: widReq.citation.clause, ok: dims.width >= widReq.value - 1e-9 });
  const ev = resolveIfApplicable(rules, 'parking.ev.energizedShare', { residentialDwellingSpace: params.use === 'residential', inBuilding: false }, opts);
  if (ev) table.push({ label: 'EV-ready outlets (Level 2)', required: Math.ceil((total * ev.value) / 100 - 1e-9), provided: Math.ceil((total * ev.value) / 100 - 1e-9), unit: 'spaces', clause: ev.citation.clause, ok: true });
  table.push({ label: 'Landscaped area', provided: (landscapeArea / boundaryArea) * 100, unit: '%' });

  notes.push('Turning templates and pedestrian routes are not checked yet.');
  if (dims.angle > 0 && dims.angle < 90) notes.push('Angled stalls need one-way aisles; alternate directions between aisles.');

  return {
    orientation: cand.orientation / DEG,
    stallAngle: dims.angle,
    stalls,
    aisles,
    accessAisles,
    islands,
    landscape: [],
    metrics: {
      stalls: total, standard: total - accA - accB, accessibleA: accA, accessibleB: accB,
      boundaryArea, landscapeArea, landscapePercent: (landscapeArea / boundaryArea) * 100,
      aisleArea, aislePerStall: total ? aisleArea / total : Infinity, table,
    },
    requirements,
    violations: dedupe(violations),
    notes: [...new Set(notes)],
  };
}

function landscapeOf(layout: ParkingLayout, boundary: Polygon, strip: number): Polygon[] {
  const hard = [...layout.aisles, ...layout.stalls.map((s) => ({ outer: s.ring, holes: [] })), ...layout.accessAisles];
  void strip;
  return difference([boundary], union(hard));
}

function userViolation(ruleId: string, title: string, comparator: 'min' | 'max', required: number, provided: number, ref: string): Violation {
  return {
    ruleId, title, comparator, unit: 'count', required, provided, delta: provided - required, geometryRef: ref,
    citation: { document: 'User-entered parking rate', clause: 'Project input', text: 'Parking requirement entered by the user.' },
  };
}

function dedupe(vs: Violation[]): Violation[] {
  const seen = new Set<string>();
  return vs.filter((v) => { const k = `${v.ruleId}|${v.geometryRef}|${v.provided}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
