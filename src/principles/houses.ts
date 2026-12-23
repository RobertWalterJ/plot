/**
 * Houses on lots (SPEC Phase 17). A builder brings a short list of plans to each lot width and repeats them, so Plot picks a
 * plan for a lot rather than drawing a shape to fill it. The house stays rectangular, sits at the front of its envelope, has
 * its garage against one side with the entrance beside it, and is mirrored so neighbours' driveways pair up.
 *
 * The envelope (yards, building length, easements) and the lot coverage come from the zoning ruleset and are never exceeded.
 * Sizes come from houseModels.json, the rest from rulesets/plot-design-defaults/houses.json. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/houses.json' with { type: 'json' };
import models from './houseModels.json' with { type: 'json' };
import { intersection, polygon, polygonArea, pt, type Polygon, type Pt } from '../geometry/index.ts';
import type { Lot } from '../generators/lots/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';

export const HOUSE_DEFAULTS: LoadedRuleset = loadRuleset(data);
const KEYS = ['share.inside', 'share.corner', 'garage.single', 'garage.double', 'garage.depth', 'garage.doubleLot', 'entry.width', 'drive.length', 'drive.inset', 'slide.max', 'slide.step', 'models.min', 'elevation.distance', 'width.semi', 'width.town', 'width.townInside'] as const;
export type HouseParams = Record<(typeof KEYS)[number], number>;
export const houseParams = (rules: LoadedRuleset = HOUSE_DEFAULTS): HouseParams => Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.house.${k}`).value])) as HouseParams;

export type HouseLot = Pick<Lot, 'id' | 'kind' | 'polygon' | 'envelope' | 'lines' | 'frontage' | 'corner'> & { requirements?: Partial<Lot['requirements']> };

/** Left and right are as seen from the street. */
export type Side = 'left' | 'right';

export interface House {
  lot: string;
  /** The plan and its width, such as "7.9-1". The same plan mirrored has the same name. */
  model: string;
  name: string;
  /** The front of the house, apart from its plan: A, B, C and so on. */
  elevation: string;
  garageSide: Side;
  cars: 1 | 2;
  width: number;
  depth: number;
  footprint: Polygon;
  garage: Polygon;
  driveway: Polygon;
  door: { at: Pt; out: Pt };
  /** From the front lot line to the front of the house and to the garage door (m). */
  setback: number;
  garageSetback: number;
}
export interface HousePlan {
  houses: House[];
  /** Lots no plan fits, and lots that take fewer plans than they should. */
  none: string[];
  few: string[];
  /** Semi-detached and townhouse lots whose shared lot lines splay, so the homes cannot share their walls. */
  apart: string[];
}

/** Drawing tolerance (m), not a standard: how far a corner may touch the line it stands on. */
const HAIR = 0.001;
/** Two lots are neighbours when their front lot lines meet this closely (m). */
const MEET = 0.1;
/** Two lines this close to parallel (cosine, about 1.5 degrees) run the same way. A drawing tolerance. */
const EVEN = 0.99965;

interface Plan { id: string; name: string; shorter: number; frontStep: number; rearStep: number; rearShare: number; spare?: boolean; /** The least width it is built at (m). */ from?: number }
const PLANS: readonly Plan[] = models.plans;
const USUAL = PLANS.filter((x) => !x.spare).length;
interface Frame { o: Pt; t: Pt; n: Pt }
const toFrame = (f: Frame, p: Pt): Pt => pt((p.x - f.o.x) * f.t.x + (p.y - f.o.y) * f.t.y, (p.x - f.o.x) * f.n.x + (p.y - f.o.y) * f.n.y);
const toWorld = (f: Frame, p: Pt): Pt => pt(f.o.x + p.x * f.t.x + p.y * f.n.x, f.o.y + p.x * f.t.y + p.y * f.n.y);
const unit = (a: Pt, b: Pt): Pt => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return pt((b.x - a.x) / l, (b.y - a.y) / l); };

/** The widest stretch of a polygon along a level line, as x from and to. */
function slice(ring: readonly Pt[], y: number): [number, number] | null {
  const xs: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    if (a.y <= y !== b.y <= y) xs.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
  }
  xs.sort((a, b) => a - b);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1]! - xs[i]! > best[1] - best[0]) best = [xs[i]!, xs[i + 1]!];
  return best;
}

/** A plan as drawn: x from 0 to the width, y from the front back, with the garage on the left (low x). */
interface Shape { ring: Pt[]; width: number; depth: number; step: number; garage: number; cars: 1 | 2; /** Widths by depth: from y0 to y1 the house runs from x0 to x1. */ bands: { y0: number; y1: number; x0: number; x1: number }[] }

function shapeOf(width: number, depth: number, plan: Plan, frontage: number, p: HouseParams): Shape | null {
  const cars = frontage >= p['garage.doubleLot'] && width >= p['garage.double'] + p['entry.width'] ? 2 : 1, garage = cars === 2 ? p['garage.double'] : p['garage.single'];
  if (width < garage + p['entry.width'] - 1e-9 || width < (plan.from ?? 0)) return null;
  const d = depth - plan.shorter, s = plan.frontStep, r = plan.rearStep, cutAt = width * (1 - plan.rearShare);
  const ring = [pt(0, s), pt(garage, s), pt(garage, 0), pt(width, 0), ...(r ? [pt(width, d - r), pt(cutAt, d - r), pt(cutAt, d)] : [pt(width, d)]), pt(0, d)];
  return { ring, width, depth: d, step: s, garage, cars, bands: [{ y0: 0, y1: s, x0: garage, x1: width }, { y0: s, y1: d - r, x0: 0, x1: width }, ...(r ? [{ y0: d - r, y1: d, x0: 0, x1: cutAt }] : [])] };
}
const areaOf = (s: Shape) => s.bands.reduce((a, b) => a + (b.y1 - b.y0) * (b.x1 - b.x0), 0);

/** How far right the house may stand with its front at `y`, from and to, or null when it does not fit there. Exact for straight-sided land. */
function room(env: readonly Pt[], s: Shape, y: number, flip: boolean): [number, number] | null {
  let lo = -Infinity, hi = Infinity;
  for (const b of s.bands) {
    const x0 = flip ? s.width - b.x1 : b.x0, x1 = flip ? s.width - b.x0 : b.x1;
    const levels = [y + b.y0 + HAIR, y + b.y1 - HAIR, ...env.filter((q) => q.y > y + b.y0 + HAIR && q.y < y + b.y1 - HAIR).flatMap((q) => [q.y - 1e-6, q.y + 1e-6])];
    for (const l of levels) {
      const c = slice(env, l);
      if (!c) return null;
      lo = Math.max(lo, c[0] - x0); hi = Math.min(hi, c[1] - x1);
      if (lo > hi) return null;
    }
  }
  return [lo, hi];
}

interface Box { x0: number; x1: number; y0: number; y1: number }
interface Site { lot: HouseLot; /** The envelope's size in each frame, to pass over plans it cannot hold. */ boxes: Box[]; area: number; start: Pt; end: Pt; frames: Frame[]; envs: Pt[][]; /** Where the lot starts behind the street, for the driveway, in each frame. */ base: number[]; /** The front yard. */ setback: number; party: { left: boolean; right: boolean }; streetSide?: Side; /** How many of the frames, from the first, run along a shared wall. */ walls: number; /** Whether its shared walls run the same way, so one house can stand on them all. */ parallel: boolean }

function siteOf(lot: HouseLot): Site | null {
  const front = lot.lines.filter((l) => l.role === 'front');
  if (!lot.envelope || !front.length) return null;
  // The front lot line runs with the lot on its left; it may be in several pieces round a bend.
  const first = Math.max(0, front.findIndex((l) => !front.some((m) => Math.hypot(m.b.x - l.a.x, m.b.y - l.a.y) < MEET)));
  const run = [front[first]!];
  for (;;) { const e = run[run.length - 1]!.b, next = front.find((l) => !run.includes(l) && Math.hypot(l.a.x - e.x, l.a.y - e.y) < MEET); if (!next) break; run.push(next); }
  const start = run[0]!.a, end = run[run.length - 1]!.b, mid = pt((start.x + end.x) / 2, (start.y + end.y) / 2);
  // Along the front: its straight part where that is most of it, or a good part of it on a corner lot (the rest is the corner's rounding), else end to end round a bend.
  const long = (l: HouseLot['lines'][number]) => Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y), most = run.reduce((m, l) => (long(l) > long(m) ? l : m)), main = unit(most.a, most.b);
  const even = run.filter((l) => { const d = unit(l.a, l.b); return d.x * main.x + d.y * main.y > EVEN; }), total = (r: typeof run) => r.reduce((s, l) => s + long(l), 0);
  const straight = total(even) > total(run) / (lot.corner ? 4 : 2), square = straight ? main : unit(start, end), level = straight ? even : run;
  if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-6) return null;
  const into = pt(-square.y, square.x), sides = lot.lines.filter((l) => l.role === 'interiorSide' || l.role === 'exteriorSide' || l.role === 'secondFront');
  const place = (l: HouseLot['lines'][number]): Side => ((l.a.x + l.b.x) / 2 - mid.x) * square.x + ((l.a.y + l.b.y) / 2 - mid.y) * square.y < 0 ? 'left' : 'right';
  const party = { left: false, right: false };
  let streetSide: Side | undefined;
  for (const l of sides) {
    if (l.role !== 'interiorSide') streetSide = place(l);
    else if (!l.open && lot.kind !== 'detached') party[place(l)] = true;
  }
  // Square to the front, along the middle of the lot, then along each side line.
  const inward = (l: HouseLot['lines'][number]) => { const d = unit(l.a, l.b); return d.x * into.x + d.y * into.y < 0 ? pt(-d.x, -d.y) : d; }, runsBack = (d: Pt) => d.x * into.x + d.y * into.y > 0.7;
  const deepest = Math.max(0, ...sides.map(long)), back = sides.filter((l) => long(l) > deepest / 3).map(inward).filter(runsBack);
  // A home with a shared wall stands along it before anything else.
  const walls = lot.kind === 'detached' ? [] : sides.filter((l) => l.role === 'interiorSide' && !l.open && long(l) > deepest / 3).map(inward).filter(runsBack);
  const dirs: Pt[] = [...walls, into, ...(back.length > 1 ? [unit(pt(0, 0), back.reduce((s, d) => pt(s.x + d.x, s.y + d.y), pt(0, 0)))] : []), ...back];
  const parallel = walls.every((d) => d.x * walls[0]!.x + d.y * walls[0]!.y > EVEN);
  const use = dirs.filter((d, i) => !dirs.slice(0, i).some((e) => Math.abs(e.x * d.y - e.y * d.x) < 1e-3));
  const frames = use.map((n): Frame => ({ o: mid, t: pt(n.y, -n.x), n }));
  const envs = frames.map((f) => lot.envelope!.outer.map((p) => toFrame(f, p)));
  const boxes = envs.map((e): Box => ({ x0: Math.min(...e.map((q) => q.x)), x1: Math.max(...e.map((q) => q.x)), y0: Math.min(...e.map((q) => q.y)), y1: Math.max(...e.map((q) => q.y)) }));
  return { lot, start, end, frames, envs, boxes, area: polygonArea(lot.envelope), setback: Math.max(...front.map((l) => l.setback)), base: frames.map((f) => Math.max(...level.flatMap((l) => [toFrame(f, l.a).y, toFrame(f, l.b).y]))), party, streetSide, walls: use.filter((d) => walls.includes(d)).length, parallel };
}

interface Spot { shape: Shape; frame: number; y: number; x: number; flip: boolean }

/** The nearest place to the street a plan fits, or null. */
function fit(site: Site, shape: Shape, garage: Side, p: HouseParams): Spot | null {
  const flip = garage === 'right';
  let best: Spot | null = null;
  if (areaOf(shape) > site.area + 1) return null;
  site.envs.forEach((env, i) => {
    const b = site.boxes[i]!, top = b.y0, from = Math.max(top, site.base[i]! + Math.max(site.setback, p['drive.length'] - shape.step));
    if (shape.width > b.x1 - b.x0 + HAIR) return;
    for (let y = from; y <= from + p['slide.max'] + 1e-9 && y + shape.depth <= b.y1 + HAIR * 2; y += p['slide.step']) {
      // Going back only pays when it is clearly nearer the street than the place already found.
      if (best && y > best.y - p['slide.step'] - 1e-9) return;
      const r = room(env, shape, y, flip);
      if (!r) continue;
      const { party, streetSide } = site, lone = party.left !== party.right;
      // A shared wall stands on its line. A corner house keeps its extra yard on the street side.
      const x = lone ? (party.left ? r[0] : r[1]) : streetSide ? (streetSide === 'left' ? r[1] : r[0]) : (r[0] + r[1]) / 2;
      best = { shape, frame: i, y, x, flip };
      return;
    }
  });
  return best;
}

/** The widest a house of this depth can be with its front at `y`. */
function widthAt(env: readonly Pt[], y: number, depth: number): number {
  let lo = -Infinity, hi = Infinity;
  for (const l of [y + HAIR, y + depth - HAIR, ...env.filter((q) => q.y > y + HAIR && q.y < y + depth - HAIR).flatMap((q) => [q.y - 1e-6, q.y + 1e-6])]) { const c = slice(env, l); if (!c) return 0; lo = Math.max(lo, c[0]); hi = Math.min(hi, c[1]); }
  return hi - lo;
}

/** A home with a shared wall is as wide as its lot takes, up to the widest: the best width over the places it may stand. */
function fitJoined(site: Site, depth: number, plan: Plan, widest: number, garage: Side, p: HouseParams): Spot | null {
  let best: Spot | null = null;
  site.envs.forEach((env, i) => {
    if (best && best.frame < site.walls && i >= site.walls) return;
    const b = site.boxes[i]!, from = Math.max(b.y0, site.base[i]! + Math.max(site.setback, p['drive.length'] - plan.frontStep));
    for (let y = from; y <= from + p['slide.max'] + 1e-9 && y + depth - plan.shorter <= b.y1 + HAIR * 2; y += p['slide.step']) {
      const width = Math.min(widest, Math.floor(widthAt(env, y, depth - plan.shorter) * 100) / 100);
      if (best && width <= best.shape.width + p['slide.step']) continue;
      const shape = shapeOf(width, depth, plan, site.lot.frontage, p), r = shape && room(env, shape, y, garage === 'right');
      if (!shape || !r) continue;
      best = { shape, frame: i, y, x: site.party.left ? r[0] : site.party.right ? r[1] : (r[0] + r[1]) / 2, flip: garage === 'right' };
    }
  });
  return best;
}

/** The width of a lot behind its front yard. A corner lot at a turning circle can be far wider there than its front lot line. */
function widthBehind(site: Site): number {
  const c = slice(site.lot.polygon.outer.map((q) => toFrame(site.frames[0]!, q)), site.base[0]! + site.setback + HAIR);
  return c ? c[1] - c[0] : 0;
}

const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < MEET;

export function placeHouses(lots: readonly HouseLot[], p: HouseParams = houseParams()): HousePlan {
  const out: HousePlan = { houses: [], none: [], few: [], apart: [] };
  const placed: { at: Pt; look: string }[] = [];
  let prev: { site: Site; garage: Side; plan: number } | null = null, turn = 0;
  for (const lot of lots) {
    const site = siteOf(lot);
    if (!site) { out.none.push(lot.id); prev = null; continue; }
    const beside: Side | null = prev && near(prev.site.end, site.start) ? 'left' : prev && near(prev.site.start, site.end) ? 'right' : null;
    // Garages of neighbours stand together; a corner or end home keeps its garage off the street side; halves of a pair meet at the garage.
    const { party, streetSide } = site, lone = party.left !== party.right;
    const garage: Side = streetSide ? other(streetSide) : lone ? (party.left ? 'left' : 'right') : beside && prev ? (prev.garage === other(beside) ? beside : other(beside)) : 'right';
    const cap = Math.min(Infinity, ...(lot.requirements?.coverage ? [(lot.requirements.coverage.value / 100) * polygonArea(lot.polygon)] : []));
    // Homes that share a wall share a plan.
    const first = beside && prev && party[beside] ? prev.plan : turn++;
    // Each plan at each width, widest first; the spare plan only once no usual one fits.
    const orders = [Array.from({ length: USUAL }, (_, k) => (first + k) % USUAL), PLANS.map((_, k) => k).slice(USUAL)], most = lot.corner ? Math.max(lot.frontage, widthBehind(site)) * p['share.corner'] : lot.frontage * p['share.inside'];
    const found: { spot: Spot; plan: number }[] = [], enough = () => found.length >= p['models.min'];
    for (const order of orders) {
      if (enough()) break;
      const sizes = lot.kind === 'detached' ? models.detached.filter((m) => m.width <= most + 1e-9).reverse() : [{ width: lot.kind === 'semi-detached' ? p['width.semi'] : party.left && party.right ? p['width.townInside'] : p['width.town'], depth: models[lot.kind === 'townhouse' ? 'town' : 'semi'].depth }];
      for (const size of sizes) for (const plan of order) {
        if (enough()) break;
        const shape = lot.kind === 'detached' ? shapeOf(size.width, size.depth, PLANS[plan]!, lot.frontage, p) : null;
        const spot = lot.kind !== 'detached' ? fitJoined(site, size.depth, PLANS[plan]!, size.width, garage, p) : shape && areaOf(shape) <= cap ? fit(site, shape, garage, p) ?? (streetSide ? null : fit(site, shape, other(garage), p)) : null;
        if (spot && areaOf(spot.shape) <= cap) found.push({ spot, plan });
      }
    }
    const pick = found[0];
    if (!pick) { out.none.push(lot.id); prev = null; continue; }
    if (site.walls && (pick.spot.frame >= site.walls || !site.parallel)) out.apart.push(lot.id);
    if (!enough()) out.few.push(lot.id);
    const { shape, frame, y, x, flip } = pick.spot, f = site.frames[frame]!;
    const at = (q: Pt) => toWorld(f, pt(x + (flip ? shape.width - q.x : q.x), y + q.y));
    const box = (x0: number, y0: number, x1: number, y1: number) => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)].map(at));
    const i = p['drive.inset'], g = shape.garage, reach = y + shape.step - Math.min(...lot.polygon.outer.map((q) => toFrame(f, q).y)) + 1;
    const strips = intersection([box(i, shape.step - reach, g - i, shape.step)], [lot.polygon]).sort((a, b) => polygonArea(b) - polygonArea(a));
    const side: Side = flip ? 'right' : 'left', centre = at(pt(shape.width / 2, 0)), model = `${lot.kind === 'detached' ? '' : lot.kind === 'townhouse' ? 'T' : 'S'}${shape.width.toFixed(1)}-${PLANS[pick.plan]!.id}`;
    const close = new Set(placed.filter((h) => Math.hypot(h.at.x - centre.x, h.at.y - centre.y) < p['elevation.distance']).map((h) => h.look));
    let n = 0;
    while (close.has(`${model}${n}`)) n++;
    placed.push({ at: centre, look: `${model}${n}` });
    out.houses.push({
      lot: lot.id, model, name: PLANS[pick.plan]!.name, elevation: String.fromCharCode(65 + n), garageSide: side, cars: shape.cars, width: shape.width, depth: shape.depth,
      footprint: polygon(shape.ring.map(at)), garage: box(0, shape.step, g, shape.step + p['garage.depth']), driveway: strips[0] ?? box(i, 0, g - i, shape.step),
      door: { at: at(pt(g + (shape.width - g) / 2, 0)), out: pt(-f.n.x, -f.n.y) }, setback: y - site.base[frame]!, garageSetback: y + shape.step - site.base[frame]!,
    });
    prev = { site, garage: side, plan: pick.plan };
  }
  return out;
}

const memo = new WeakMap<object, HousePlan>();
/** The houses of a finished layout, worked out once. */
export function housesOf(lots: readonly HouseLot[]): HousePlan {
  let r = memo.get(lots);
  if (!r) memo.set(lots, (r = placeHouses(lots)));
  return r;
}
