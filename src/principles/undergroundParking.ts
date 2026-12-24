/**
 * Parking under a condominium block (SPEC Phase 17): the outline of the garage, its levels, and the ramp down to it.
 *
 * The ramp starts on the pavement of the block, or on a street where nothing else fits. Its length follows from the depth
 * of the first level, the steepest slope and the gentler slope at each end. It is open to the sky until there is
 * headroom under a roof, then runs on under cover. Columns, aisles and the spaces inside are not drawn.
 *
 * Every figure comes from the municipality chosen or rulesets/plot-design-defaults/underground-parking.json.
 */
import data from '../../rulesets/plot-design-defaults/underground-parking.json' with { type: 'json' };
import { bufferLine, difference, intersection, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import { inFrame, onGround, type Frame } from './apartmentForm.ts';
import { nearest, type BesideStreet } from './mainStreet.ts';

export const GARAGE_DEFAULTS: LoadedRuleset = loadRuleset(data);
const KEYS = ['uplift', 'space', 'cost.low', 'cost.high', 'levels', 'level', 'clear', 'roof', 'soil', 'depth.least', 'setback.street', 'setback.line', 'ramp.width', 'ramp.wall', 'ramp.slope', 'ramp.transition', 'ramp.transitionSlope', 'landing', 'corner'] as const;
export type GarageParams = Record<(typeof KEYS)[number], number>;
export const garageParams = (town: LoadedRuleset | null = null): GarageParams =>
  Object.fromEntries(KEYS.map((k) => [k, (town?.rules.get(`garage.${k}`) ?? GARAGE_DEFAULTS.rules.get(`garage.${k}`))!.rule.value!])) as GarageParams;

export interface Ramp {
  /** The part open to the sky, side walls included, and the part under cover. */
  open: Polygon; covered: Polygon;
  /** The near-level drive from the street, where the ramp starts on one. */
  drive: Polygon | null;
  /** Middle of the top of the ramp, and the way down. */
  at: Pt; down: Pt;
  /** Top to bottom along the slope's plan (m), clear width (m) and steepest slope (%). */
  length: number; width: number; slope: number;
}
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
  /** Construction cost at the low and high figure (dollars). */
  cost: [number, number];
}

/** Floor of the first level below the ground (m). */
export const firstLevel = (p: GarageParams): number => p.soil + p.roof + p.clear;
/** Ramp length to a depth, with the gentler slope at each end (m). */
export function rampLength(p: GarageParams, depth: number): number {
  const s = p['ramp.slope'] / 100, t = Math.min(p['ramp.transitionSlope'] / 100, s), ends = 2 * p['ramp.transition'];
  return depth <= ends * t ? depth / t : ends + (depth - ends * t) / s;
}
/** How far down the ramp there is headroom under a roof (m). */
export function openLength(p: GarageParams): number {
  const s = p['ramp.slope'] / 100, t = Math.min(p['ramp.transitionSlope'] / 100, s), need = p.clear + p.roof, first = p['ramp.transition'] * t;
  return Math.min(rampLength(p, firstLevel(p)), need <= first ? need / t : p['ramp.transition'] + (need - first) / s);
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
const area = (g: readonly Polygon[]) => totalArea(g);

/** Where the ramp can go, best first: near the buildings it serves, away from the front street, off a lane before off a street. */
function ramps(q: GarageInput, land: Polygon[]): Ramp[] {
  const p = q.params, W = p['ramp.width'] + 2 * p['ramp.wall'], length = rampLength(p, firstLevel(p)), open = openLength(p), free = union([...q.free]);
  const strip = (o: Pt, d: Pt, from: number, to: number, w = W) => { const s = pt(-d.y, d.x), h = w / 2; return polygon([pt(o.x + d.x * from + s.x * h, o.y + d.y * from + s.y * h), pt(o.x + d.x * from - s.x * h, o.y + d.y * from - s.y * h), pt(o.x + d.x * to - s.x * h, o.y + d.y * to - s.y * h), pt(o.x + d.x * to + s.x * h, o.y + d.y * to + s.y * h)]); };
  const holds = (r: Polygon, on: readonly Polygon[]) => r.outer.every((c) => on.some((g) => pointInPolygon(pt(c.x + (r.outer[0]!.x + r.outer[2]!.x - 2 * c.x) * 1e-3, c.y + (r.outer[0]!.y + r.outer[2]!.y - 2 * c.y) * 1e-3), g))) && area(intersection([r], [...on])) > polygonArea(r) - SLIVER;
  const found: { ramp: Ramp; cost: number }[] = [];
  const tryAt = (at: Pt, down: Pt, lead: number, extra: number) => {
    const foot = pt(at.x + down.x * (lead + length), at.y + down.y * (lead + length)), cost = Math.hypot(foot.x - q.under.x, foot.y - q.under.y) + extra;
    const sky = strip(at, down, lead, lead + open), deep = strip(at, down, lead + open, lead + length + 1);
    if (!holds(sky, free) || !holds(deep, land)) return;
    const drive = lead ? strip(at, down, -0.5, lead) : null, own = drive && intersection([drive], [q.block]);
    if (own && (own.length !== 1 || area(intersection(own, free)) < area(own) - SLIVER)) return;
    found.push({ cost, ramp: { open: sky, covered: deep, drive: own?.[0] ?? null, at: pt(at.x + down.x * lead, at.y + down.y * lead), down, length, width: p['ramp.width'], slope: p['ramp.slope'] } });
  };
  for (const g of union([...q.lanes])) for (const ring of [g.outer, ...g.holes]) ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < W) return;
    // Outer rings run one way and holes the other, so the pavement is always on the same hand.
    const u = pt((b.x - a.x) / l, (b.y - a.y) / l), m = pt((a.x + b.x) / 2, (a.y + b.y) / 2), out = pointInPolygon(pt(m.x + u.y * 0.05, m.y - u.x * 0.05), g) ? pt(-u.y, u.x) : pt(u.y, -u.x);
    const n = Math.max(1, Math.floor((l - W) / STEP));
    for (let k = 0; k <= n; k++) { const t = W / 2 + ((l - W) * k) / n; tryAt(pt(a.x + u.x * t, a.y + u.y * t), out, 0, 0); }
  });
  if (!found.length) {
    const o = q.block.outer, front = inFrame(q.frame, q.under).y;
    const sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! })).map((s) => ({ ...s, street: q.streets.find((t) => nearest(pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), t.points) < t.width / 2 + 1.5) }));
    sides.forEach((s, i) => {
      const l = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
      if (!s.street || l < W) return;
      const u = pt((s.b.x - s.a.x) / l, (s.b.y - s.a.y) / l), m = pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), into = pointInPolygon(pt(m.x - u.y * 0.05, m.y + u.x * 0.05), q.block) ? pt(-u.y, u.x) : pt(u.y, -u.x);
      // Clear of the corner with another street at either end.
      const other = (k: number) => { const t = sides[(k + sides.length) % sides.length]!.street; return t && t !== s.street ? p.corner : 0; }, from = W / 2 + other(i - 1), to = l - W / 2 - other(i + 1);
      const main = inFrame(q.frame, m).y < Math.min(1, front);
      for (let t = from; t <= to; t += STEP) tryAt(pt(s.a.x + u.x * t, s.a.y + u.y * t), into, p.landing, main ? 1e3 : 0);
    });
  }
  return found.sort((a, b) => a.cost - b.cost).map((f) => f.ramp);
}

/** A garage for this many spaces, or null where no ramp fits or there is no land for it. */
export function planGarage(q: GarageInput): Garage | null {
  const p = q.params;
  if (q.spaces <= 0) return null;
  const o = q.block.outer, sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! }));
  const off = sides.flatMap((s) => { const m = pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), d = q.streets.some((t) => nearest(m, t.points) < t.width / 2 + 1.5) ? p['setback.street'] : p['setback.line']; return d > 0 ? bufferLine([s.a, s.b], d) : []; });
  const land = difference([q.block], off).sort((a, b) => polygonArea(b) - polygonArea(a)).slice(0, 1);
  if (!land.length) return null;
  const ramp = ramps(q, land)[0];
  if (!ramp) return null;
  const local = land[0]!.outer.map((c) => inFrame(q.frame, c)), X0 = Math.min(...local.map((c) => c.x)), X1 = Math.max(...local.map((c) => c.x)), Y0 = Math.min(...local.map((c) => c.y)), Y1 = Math.max(...local.map((c) => c.y));
  let levels = 1;
  while (levels < p.levels && polygonArea(land[0]!) * levels < q.spaces * p.space) levels++;
  const want = Math.min((q.spaces * p.space) / levels, polygonArea(land[0]!));
  const deep = ramp.covered.outer.map((c) => inFrame(q.frame, c)), to = inFrame(q.frame, q.under);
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
  return { outline, levels, spaces: q.spaces, capacity: Math.floor((area(outline) * levels) / p.space + 1e-6), depth: firstLevel(p), ramp, cost: [q.spaces * p['cost.low'], q.spaces * p['cost.high']] };
}
