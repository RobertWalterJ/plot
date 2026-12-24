/**
 * Parking under a condominium block (SPEC Phase 17): the outline of the garage, its levels, and the ramp down to it.
 *
 * The ramp (garageRamp.ts) starts on the pavement of the block, or on a street where nothing else fits. It is open
 * to the sky until there is headroom under a roof, then runs on under cover, below a building where need be. Columns, aisles
 * and the spaces inside are not drawn.
 *
 * Every figure comes from the municipality chosen or rulesets/plot-design-defaults/underground-parking.json.
 */
import { bufferLine, difference, intersection, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { inFrame, onGround, type Frame } from './apartmentForm.ts';
import { drawRamp, firstLevel, rampChecks, rampLegs, RAMP_SHAPES, type GarageParams, type Ramp, type RampShape, type RampShapeAt } from './garageRamp.ts';
import type { PlanCheck } from './limits.ts';
import { nearest, type BesideStreet } from './mainStreet.ts';

export { firstLevel, GARAGE_DEFAULTS, garageParams, openLength, rampLength, type GarageParams, type Ramp } from './garageRamp.ts';

export interface Garage {
  outline: Polygon[];
  levels: number;
  /** Spaces asked for underground, and spaces the garage has room for. */
  spaces: number; capacity: number;
  /** Floor of the first level below the ground (m). */
  depth: number;
  ramp: Ramp;
  /** Ramps past the first, where parts of a mixed block each have a garage. */
  more?: Ramp[];
  /** What the ramp is held against. */
  checks: PlanCheck[];
  /** Construction cost at the low and high figure (dollars). */
  cost: [number, number];
}

export interface GarageInput {
  block: Polygon; streets: readonly BesideStreet[];
  /** The street line the block fronts. */
  frame: Frame;
  /** Lanes and aisles a car can turn off, without the spaces along them. */
  lanes: readonly Polygon[];
  /** Open land the ramp may take. */
  free: readonly Polygon[];
  /** What the garage is wanted under: the middle of the buildings it serves. */
  under: Pt;
  spaces: number; params: GarageParams;
}
/** How finely places for the ramp are tried (m), and what rounding is forgiven (m2). */
const STEP = 2, SLIVER = 0.02;
/** The shortest straight edge at the rounded end of an island that a ramp may start from (m). */
const SHORT = 1;
const area = (g: readonly Polygon[]) => totalArea(g);

/** A place a ramp may start: the way down, the drive that leads to it (m), and what the place counts against it. */
interface Start { at: Pt; down: Pt; lead: number }
/** Shares of the straight run tried before the curve. */
const BEFORE = [0, 1, 0.5];
const DRAWN = new WeakMap<GarageParams, Map<string, RampShapeAt[]>>();

/** The ramps of one shape, turning either way. Up traffic is on the outside lane, the flatter one, where the ramp turns right on the way down, so that comes first. */
function shapes(p: GarageParams, shape: RampShape, inside: number): RampShapeAt[] {
  const kept = DRAWN.get(p) ?? new Map<string, RampShapeAt[]>(), key = `${shape} ${inside}`, had = kept.get(key);
  if (had) return had;
  const all = shape === 'straight' ? [drawRamp(p, shape, rampLegs(p, firstLevel(p), shape)!, 1)] : BEFORE.flatMap((b) => { const legs = rampLegs(p, firstLevel(p), shape, inside, b); return legs ? ([-1, 1] as const).map((h) => drawRamp(p, shape, legs, h)) : []; });
  DRAWN.set(p, kept.set(key, all));
  return all;
}

/**
 * The best ramp: near the buildings it serves and away from the front street. A straight one comes first, then a quarter
 * turn, a half turn and, for a deep garage, a circle. A shape the person asks for comes before all of them.
 */
function bestRamp(q: GarageInput, land: Polygon[], levels: number): Ramp | null {
  const p = q.params, W = p['ramp.width'] + 2 * p['ramp.wall'], free = union([...q.free]);
  const boxed = (g: readonly Polygon[]) => g.map((shape) => { const x = shape.outer.map((c) => c.x), y = shape.outer.map((c) => c.y); return { shape, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) }; });
  const open = boxed(free), below = boxed(land);
  const within = (c: Pt, on: typeof open) => on.some((g) => c.x >= g.x0 && c.x <= g.x1 && c.y >= g.y0 && c.y <= g.y1 && pointInPolygon(c, g.shape));
  const set = (s: Start) => (c: Pt) => pt(s.at.x + s.down.x * (s.lead + c.x) - s.down.y * c.y, s.at.y + s.down.y * (s.lead + c.x) + s.down.x * c.y);
  const place = (s: Start, r: RampShapeAt): Ramp | null => {
    const to = set(s);
    // The far end is the likeliest to miss, so it is tried first.
    for (let i = r.probeOpen.length - 1; i >= 0; i--) if (!within(to(r.probeOpen[i]!), open)) return null;
    for (let i = r.probeCovered.length - 1; i >= 0; i--) if (!within(to(r.probeCovered[i]!), below)) return null;
    const sky = polygon(r.open.outer.map(to)), covered = polygon(r.covered.outer.map(to));
    if (area(difference([sky], free)) > SLIVER || area(difference([covered], land)) > SLIVER) return null;
    const drive = s.lead ? polygon([[-0.5, 1], [-0.5, -1], [s.lead, -1], [s.lead, 1]].map(([x, y]) => to(pt(x! - s.lead, (y! * W) / 2)))) : null, own = drive && intersection([drive], [q.block]);
    if (own && (own.length !== 1 || area(difference(own, [...free, ...q.lanes])) > SLIVER)) return null;
    const { probeOpen: _o, probeCovered: _c, ...rest } = r;
    return { ...rest, open: sky, covered, line: r.line.map(to), drive: own?.[0] ?? null, at: to(pt(0, 0)), down: s.down };
  };
  const cost = (s: Start, r: RampShapeAt) => { const f = set(s)(r.line.at(-1)!); return Math.hypot(f.x - q.under.x, f.y - q.under.y); };
  const lanes: Start[] = [], side: Start[] = [], main: Start[] = [];
  for (const g of union([...q.lanes])) for (const ring of [g.outer, ...g.holes]) ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < SHORT) return;
    // Outer rings run one way and holes the other, so the pavement is always on the same hand.
    const u = pt((b.x - a.x) / l, (b.y - a.y) / l), m = pt((a.x + b.x) / 2, (a.y + b.y) / 2), out = pointInPolygon(pt(m.x + u.y * 0.05, m.y - u.x * 0.05), g) ? pt(-u.y, u.x) : pt(u.y, -u.x);
    // The end of an island between two aisles has rounded corners: a metre of level pavement squares it off.
    if (l < W) { lanes.push({ at: m, down: out, lead: 1 }); return; }
    const n = Math.max(1, Math.floor((l - W) / STEP));
    for (let k = 0; k <= n; k++) { const t = W / 2 + ((l - W) * k) / n; lanes.push({ at: pt(a.x + u.x * t, a.y + u.y * t), down: out, lead: 0 }); }
  });
  const o = q.block.outer, front = inFrame(q.frame, q.under).y;
  const sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! })).map((s) => ({ ...s, street: q.streets.find((t) => nearest(pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), t.points) < t.width / 2 + 1.5) }));
  sides.forEach((s, i) => {
    const l = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    if (!s.street || l < W) return;
    const u = pt((s.b.x - s.a.x) / l, (s.b.y - s.a.y) / l), m = pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), into = pointInPolygon(pt(m.x - u.y * 0.05, m.y + u.x * 0.05), q.block) ? pt(-u.y, u.x) : pt(u.y, -u.x);
    // Clear of the corner with another street at either end.
    const other = (k: number) => { const t = sides[(k + sides.length) % sides.length]!.street; return t && t !== s.street ? p.corner : 0; }, from = W / 2 + other(i - 1), to = l - W / 2 - other(i + 1);
    const list = inFrame(q.frame, m).y < Math.min(1, front) ? main : side;
    for (let t = from; t <= to; t += STEP) list.push({ at: pt(s.a.x + u.x * t, s.a.y + u.y * t), down: into, lead: p.landing });
  });
  // Every ramp needs its first metre clear, so places without it are passed over once for all shapes.
  const clear = (list: Start[]) => list.filter((s) => { const to = set(s); return [[0.7, 0], [0.7, W / 2 - 0.1], [0.7, 0.1 - W / 2], [3, 0]].every(([x, y]) => within(to(pt(x!, y!)), open)); });
  const near = clear(lanes), aside = clear(side), front1 = clear(main);
  // The gentler curve first; the steeper one only where it is what fits.
  const slopes = [...new Set([Math.min(p['curve.slopeGood'], p['curve.slope']), p['curve.slope']])];
  const find = (shape: RampShape, groups: readonly Start[][]): Ramp | null => {
    for (const starts of groups) for (const slope of shape === 'straight' ? slopes.slice(0, 1) : slopes) {
      const tries = shapes(p, shape, slope).flatMap((r) => starts.map((s) => ({ s, r, cost: cost(s, r) }))).sort((a, b) => a.cost - b.cost);
      for (const t of tries) { const r = place(t.s, t.r); if (r) return r; }
    }
    return null;
  };
  if (p.shape) { const own = find(p.shape, [near, aside, front1]); if (own) return own; }
  const tried = RAMP_SHAPES.filter((s) => s !== p.shape && (s !== 'circle' || levels >= p['curve.levels']));
  for (const groups of [[near, aside], [front1]]) for (const s of tried) { const r = find(s, groups); if (r) return r; }
  return null;
}

/** A garage for this many spaces, or null where no ramp fits or there is no land for it. */
export function planGarage(q: GarageInput): Garage | null {
  const p = q.params, W = p['ramp.width'] + 2 * p['ramp.wall'];
  if (q.spaces <= 0) return null;
  const o = q.block.outer, sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! }));
  const off = sides.flatMap((s) => { const m = pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), d = q.streets.some((t) => nearest(m, t.points) < t.width / 2 + 1.5) ? p['setback.street'] : p['setback.line']; return d > 0 ? bufferLine([s.a, s.b], d) : []; });
  const land = difference([q.block], off).sort((a, b) => polygonArea(b) - polygonArea(a)).slice(0, 1);
  if (!land.length) return null;
  let levels = 1;
  while (levels < p.levels && polygonArea(land[0]!) * levels < q.spaces * p.space) levels++;
  const ramp = bestRamp(q, land, levels);
  if (!ramp) return null;
  const local = land[0]!.outer.map((c) => inFrame(q.frame, c)), X0 = Math.min(...local.map((c) => c.x)), X1 = Math.max(...local.map((c) => c.x)), Y0 = Math.min(...local.map((c) => c.y)), Y1 = Math.max(...local.map((c) => c.y));
  const want = Math.min((q.spaces * p.space) / levels, polygonArea(land[0]!));
  // The parking takes in the foot of the ramp: all of the covered part of a straight one, the last leg of a curved one.
  const last = ramp.line.at(-1)!, deep = (ramp.shape === 'straight' ? ramp.covered.outer : [pt(last.x - W / 2, last.y - W / 2), pt(last.x + W / 2, last.y + W / 2)]).map((c) => inFrame(q.frame, c)), to = inFrame(q.frame, q.under);
  const foot = { x0: Math.min(...deep.map((c) => c.x)), x1: Math.max(...deep.map((c) => c.x)), y0: Math.min(...deep.map((c) => c.y)), y1: Math.max(...deep.map((c) => c.y)) };
  const cut = (x0: number, x1: number, y0: number, y1: number) => intersection(land, [onGround(q.frame, { x0, x1, y0, y1 })]);
  /** A span at least `least` long that holds `a` to `b`, moved toward `c` and kept inside `lo` to `hi`. */
  const span = (a: number, b: number, c: number, least: number, lo: number, hi: number): [number, number] => {
    let more = Math.max(0, least - (b - a)), s = a, e = b;
    const back = Math.min(more, c < s ? s - c + least / 2 : c > e ? 0 : more / 2, s - lo); s -= Math.max(0, back); more -= Math.max(0, back);
    const on = Math.min(more, hi - e); e += Math.max(0, on); more -= Math.max(0, on);
    return [Math.max(lo, s - more), e];
  };
  // One double row across the block where that is room enough, grown back and forward until the spaces fit.
  const grow = (f: (size: number) => Polygon[], from: number, most: number) => { let lo = from, hi = most; if (area(f(lo)) >= want) return f(lo); for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (area(f(m)) >= want) hi = m; else lo = m; } return f(hi); };
  const [y0, y1] = span(foot.y0, foot.y1, to.y, p['depth.least'], Y0, Y1), row = cut(X0, X1, y0, y1);
  const floor = area(row) >= want
    ? grow((w) => { const [a, b] = span(foot.x0, foot.x1, to.x, w, X0, X1); return cut(a, b, y0, y1); }, p['depth.least'], X1 - X0)
    : grow((d) => { const [a, b] = span(foot.y0, foot.y1, to.y, d, Y0, Y1); return cut(X0, X1, a, b); }, p['depth.least'], Y1 - Y0);
  const outline = union([...floor, ...intersection([ramp.covered], land)]);
  return { outline, levels, spaces: q.spaces, capacity: Math.floor((area(outline) * levels) / p.space + 1e-6), depth: firstLevel(p), ramp, checks: rampChecks(ramp, p), cost: [q.spaces * p['cost.low'], q.spaces * p['cost.high']] };
}
