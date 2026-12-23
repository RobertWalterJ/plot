/**
 * Houses on lots (SPEC Phase 17). A builder brings a short list of plans to each lot width and repeats them, so Plot picks a
 * plan for a lot rather than drawing a shape to fill it. The house stays rectangular, sits at the front of its envelope, has
 * its garage against one side with the entrance beside it, and is mirrored so neighbours' driveways pair up.
 *
 * The envelope (yards, building length, easements) and the lot coverage come from the zoning ruleset and are never exceeded:
 * a house is as wide as the widest plan between the side yards, its depth stays in the range measured for homes of its
 * type and width, and the porch stands inside the front yard line too. Sizes come from houseModels.json, the rest from rulesets/plot-design-defaults/houses.json. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/houses.json' with { type: 'json' };
import models from './houseModels.json' with { type: 'json' };
import { intersection, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { Lot } from '../generators/lots/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';

export const HOUSE_DEFAULTS: LoadedRuleset = loadRuleset(data);
const KEYS = ['garage.single', 'garage.narrow', 'garage.double', 'garage.depth', 'garage.doubleLot', 'entry.width', 'entry.narrow', 'porch.width', 'drive.length', 'drive.inset', 'slide.max', 'slide.step', 'models.min', 'sizes.detached', 'sizes.attached', 'plans.main', 'plans.other', 'repeat.of', 'repeat.max', 'fronts.max', 'elevation.distance', 'width.townInside'] as const;
export type HouseParams = Record<(typeof KEYS)[number], number>;
export const houseParams = (rules: LoadedRuleset = HOUSE_DEFAULTS): HouseParams => Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.house.${k}`).value])) as HouseParams;

const DEFAULTS = houseParams();

export type HouseLot = Pick<Lot, 'id' | 'kind' | 'polygon' | 'envelope' | 'lines' | 'frontage' | 'corner'> & { typology?: string; requirements?: Partial<Lot['requirements']> };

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
  /** Between the outside faces of the front and rear walls (m), porch left out. */
  depth: number;
  storeys: number;
  /** Main floor without the garage, and all floors: the upper floors cover the whole footprint (m2). An estimate. */
  mainFloor: number;
  floorArea: number;
  /** The outside walls, garage included and porch left out. */
  footprint: Polygon;
  garage: Polygon;
  porch: Polygon;
  driveway: Polygon;
  door: { at: Pt; out: Pt };
  /** Whether the entrance is in the front wall or, on a corner lot, in the wall facing the other street. */
  entrance: 'front' | 'side';
  /** The way the garage door and front wall look: toward the street. */
  facing: Pt;
  /** From the front lot line to the front of the house and to the garage door (m). */
  setback: number;
  garageSetback: number;
}
export interface HousePlan {
  houses: House[];
  /** Lots no plan fits, and lots that take fewer plans than they should. */
  none: string[];
  few: string[];
  /** Lots too shallow for any plan of a measured depth, which take a short one. */
  short: string[];
  /** Lots that take a house of a width outside the plan's short list for their type. */
  odd: string[];
  /** Semi-detached and townhouse lots whose shared lot lines splay, so the homes cannot share their walls. */
  apart: string[];
}

/** How far a home may fall short of a listed width and still be that size (m). A drawing tolerance. */
const EXACT = 0.015;
/** Drawing tolerance (m), not a standard: how far a corner may touch the line it stands on. */
const HAIR = 0.001;
/** Two lots are neighbours when their front lot lines meet this closely (m). */
const MEET = 0.1;
/** Overlap with cut-out land too small to matter (m2). A drawing tolerance. */
const CLEAR = 0.01;
/** A straight part of a curved front this long (m) is enough for a house to stand square to. A drawing tolerance. */
const WIDE_FRONT = 8;
/** Two lines this close to parallel (cosine, about 1.5 degrees) run the same way. A drawing tolerance. */
const EVEN = 0.99965;

interface Plan { id: string; name: string; at?: number; /** The depth of a short plan (m), outside the measured range, and the least width it is built at. */ depth?: number; widthFrom?: number; entry: number; porch: number; rearStep: number; rearShare: number }
interface Corner { from: number; length: number; depth: number }
interface Depths { upTo: number; from: number; to: number }
interface Type { storeys: number; widths: readonly number[]; depths: readonly Depths[]; models: readonly Plan[] }
const DETACHED: Type = models.detached;
const typeOf = (kind: string): Type => (kind === 'detached' ? DETACHED : kind === 'townhouse' ? models.town : models.semi);
/** The depths measured for homes of a type and width (m), or null past the widest one measured. */
export const depthRange = (kind: string, width: number): readonly [number, number] | null => { const d = typeOf(kind).depths.find((x) => width <= x.upTo + 1e-9); return d ? [d.from, d.to] : null; };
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

/** A plan as drawn: x from 0 to the width, y from the front of the porch or garage back, with the garage on the left (low x). */
interface Shape { ring: Pt[]; width: number; depth: number; /** From the front of the porch or garage to the rear wall. */ reach: number; /** Where the garage door, the entrance wall and the porch front stand. */ garageAt: number; entryAt: number; porchAt: number; porch: number; garage: number; cars: 1 | 2; /** Widths by depth: from y0 to y1 the house and its porch run from x0 to x1. */ bands: { y0: number; y1: number; x0: number; x1: number }[]; /** The porch cut into the side wall away from the garage, by its distance back. */ side?: { y0: number; y1: number; depth: number } }

function shapeOf(width: number, type: Type, plan: Plan, frontage: number, p: HouseParams, corner?: Corner): Shape | null {
  const cars = frontage >= p['garage.doubleLot'] && width >= p['garage.double'] + p['entry.width'] ? 2 : 1, slim = type !== DETACHED && width < p['garage.single'] + p['entry.width'];
  const garage = cars === 2 ? p['garage.double'] : slim ? p['garage.narrow'] : p['garage.single'];
  const range = type.depths.find((x) => width <= x.upTo + 1e-9);
  if (!range || width < garage + (slim ? p['entry.narrow'] : p['entry.width']) - 1e-9 || width < (plan.widthFrom ?? 0)) return null;
  // A side entrance needs a front room beside the garage as well as its porch; without the width the door stays in front.
  const cut = corner && width >= garage + p['entry.width'] + corner.depth - 1e-9 ? corner : undefined;
  const porchFront = plan.entry - (cut ? 0 : plan.porch), front = Math.min(0, porchFront), g = -front, e = plan.entry - front, q = porchFront - front;
  const depth = plan.depth ?? range.from + (range.to - range.from) * (plan.at ?? 0), rear = Math.min(g, e) + depth, r = plan.rearStep, cutAt = width * (1 - plan.rearShare);
  const porch = Math.min(width - garage, p['porch.width']);
  const ring = [pt(0, g), pt(garage, g), pt(garage, e), pt(width, e), ...(cut ? [pt(width, e + cut.from), pt(width - cut.depth, e + cut.from), pt(width - cut.depth, e + cut.from + cut.length), pt(width, e + cut.from + cut.length)] : []), ...(r ? [pt(width, rear - r), pt(cutAt, rear - r), pt(cutAt, rear)] : [pt(width, rear)]), pt(0, rear)];
  // Across at each depth: the garage from its door back, the porch before the entrance wall, and all of it behind.
  const bands: Shape['bands'] = [], cuts = [...new Set([0, g, e, q])].filter((y) => y <= Math.max(g, e)).sort((x, y) => x - y);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const y0 = cuts[i]!, y1 = cuts[i + 1]!, has = y0 >= g, x1 = y0 >= e ? width : y0 >= q ? garage + porch : garage;
    bands.push({ y0, y1, x0: has ? 0 : garage, x1 });
  }
  const back = Math.max(g, e);
  bands.push({ y0: back, y1: rear - r, x0: 0, x1: width }, ...(r ? [{ y0: rear - r, y1: rear, x0: 0, x1: cutAt }] : []));
  return { ring, width, depth, reach: rear, garageAt: g, entryAt: e, porchAt: q, porch, garage, cars, bands, ...(cut ? { side: { y0: e + cut.from, y1: e + cut.from + cut.length, depth: cut.depth } } : {}) };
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
interface Site { lot: HouseLot; /** The envelope's size in each frame, to pass over plans it cannot hold. */ boxes: Box[]; area: number; start: Pt; end: Pt; frames: Frame[]; envs: Pt[][]; /** Where the lot starts behind the street, for the driveway, in each frame. */ base: number[]; /** The front yard. */ setback: number; party: { left: boolean; right: boolean }; streetSide?: Side; streetWall: boolean; /** How many of the frames, from the first, run along a shared wall. */ walls: number; /** Whether its shared walls run the same way, so one house can stand on them all. */ parallel: boolean }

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
  let streetSide: Side | undefined, streetWall = false;
  for (const l of sides) {
    if (l.role !== 'interiorSide') streetSide = place(l);
    else if (!l.open && lot.kind !== 'detached') party[place(l)] = true;
  }
  // Square to the front, along the middle of the lot, then along each side line.
  const inward = (l: HouseLot['lines'][number]) => { const d = unit(l.a, l.b); return d.x * into.x + d.y * into.y < 0 ? pt(-d.x, -d.y) : d; }, runsBack = (d: Pt) => d.x * into.x + d.y * into.y > 0.7;
  const deepest = Math.max(0, ...sides.map(long)), back = sides.filter((l) => long(l) > deepest / 3).map(inward).filter(runsBack);
  // The other street runs back beside the lot, so a wall can face it.
  streetWall = back.length > 0 && sides.some((l) => l.role !== 'interiorSide' && long(l) > deepest / 3 && runsBack(inward(l)) && place(l) === streetSide);
  // A home with a shared wall stands along it before anything else.
  const walls = lot.kind === 'detached' ? [] : sides.filter((l) => l.role === 'interiorSide' && !l.open && long(l) > deepest / 3).map(inward).filter(runsBack);
  const dirs: Pt[] = [...walls, into, ...(back.length > 1 ? [unit(pt(0, 0), back.reduce((s, d) => pt(s.x + d.x, s.y + d.y), pt(0, 0)))] : []), ...back];
  const parallel = walls.every((d) => d.x * walls[0]!.x + d.y * walls[0]!.y > EVEN);
  // Round a wide bend the ends of the front say little about it: the house may also stand square to its longest straight part.
  const alone = !straight && long(most) >= WIDE_FRONT ? pt(-main.y, main.x) : undefined;
  if (alone) dirs.push(alone);
  const use = dirs.filter((d, i) => !dirs.slice(0, i).some((e) => Math.abs(e.x * d.y - e.y * d.x) < 1e-3));
  const frames = use.map((n): Frame => ({ o: mid, t: pt(n.y, -n.x), n }));
  const envs = frames.map((f) => lot.envelope!.outer.map((p) => toFrame(f, p)));
  const boxes = envs.map((e): Box => ({ x0: Math.min(...e.map((q) => q.x)), x1: Math.max(...e.map((q) => q.x)), y0: Math.min(...e.map((q) => q.y)), y1: Math.max(...e.map((q) => q.y)) }));
  return { lot, start, end, frames, envs, boxes, area: polygonArea(lot.envelope), setback: Math.max(...front.map((l) => l.setback)), base: frames.map((f, i) => Math.max(...(use[i] === alone ? [most] : level).flatMap((l) => [toFrame(f, l.a).y, toFrame(f, l.b).y]))), party, streetSide, streetWall, walls: use.filter((d) => walls.includes(d)).length, parallel };
}

interface Spot { shape: Shape; frame: number; y: number; x: number; flip: boolean }

/** Whether a house stands clear of any land cut out of the middle of its envelope (an easement, a corner left over). */
function clearOfHoles(site: Site, { shape, frame, y, x, flip }: Spot): boolean {
  const holes = site.lot.envelope!.holes;
  if (!holes.length) return true;
  const f = site.frames[frame]!, X = (v: number) => x + (flip ? shape.width - v : v);
  const parts = shape.bands.map((b) => polygon([pt(X(b.x0), y + b.y0), pt(X(b.x1), y + b.y0), pt(X(b.x1), y + b.y1), pt(X(b.x0), y + b.y1)].map((q) => toWorld(f, q))));
  return parts.every((q) => holes.every((h) => totalArea(intersection([q], [polygon([...h])])) < CLEAR));
}

/** The nearest place to the street a plan fits, or null. */
function fit(site: Site, shape: Shape, garage: Side, p: HouseParams): Spot | null {
  const flip = garage === 'right';
  let best: Spot | null = null;
  if (areaOf(shape) > site.area + 1) return null;
  site.envs.forEach((env, i) => {
    const b = site.boxes[i]!, top = b.y0, from = Math.max(top, site.base[i]! + Math.max(site.setback, p['drive.length'] - shape.garageAt));
    if (shape.width > b.x1 - b.x0 + HAIR) return;
    for (let y = from; y <= from + p['slide.max'] + 1e-9 && y + shape.reach <= b.y1 + HAIR * 2; y += p['slide.step']) {
      // Going back only pays when it is clearly nearer the street than the place already found.
      if (best && y > best.y - p['slide.step'] - 1e-9) return;
      const r = room(env, shape, y, flip);
      if (!r) continue;
      const { party, streetSide } = site, lone = party.left !== party.right;
      // A shared wall stands on its line. A corner house keeps its extra yard on the street side.
      const x = lone ? (party.left ? r[0] : r[1]) : streetSide ? (streetSide === 'left' ? r[1] : r[0]) : (r[0] + r[1]) / 2;
      const spot = { shape, frame: i, y, x, flip };
      if (!clearOfHoles(site, spot)) continue;
      best = spot;
      return;
    }
  });
  return best;
}

/** The widest a house reaching this far back can be with its front at `y`. */
function widthAt(env: readonly Pt[], y: number, reach: number): number {
  let lo = -Infinity, hi = Infinity;
  for (const l of [y + HAIR, y + reach - HAIR, ...env.filter((q) => q.y > y + HAIR && q.y < y + reach - HAIR).flatMap((q) => [q.y - 1e-6, q.y + 1e-6])]) { const c = slice(env, l); if (!c) return 0; lo = Math.max(lo, c[0]); hi = Math.min(hi, c[1]); }
  return hi - lo;
}

/** A home with a shared wall is as wide as its lot takes, up to the widest: the best width over the places it may stand. */
function fitJoined(site: Site, type: Type, plan: Plan, widest: number, garage: Side, p: HouseParams, corner?: Corner): Spot | null {
  let best: Spot | null = null;
  const size = shapeOf(widest, type, plan, site.lot.frontage, p, corner);
  if (!size) return null;
  site.envs.forEach((env, i) => {
    if (best && best.frame < site.walls && i >= site.walls) return;
    const b = site.boxes[i]!, from = Math.max(b.y0, site.base[i]! + Math.max(site.setback, p['drive.length'] - size.garageAt));
    for (let y = from; y <= from + p['slide.max'] + 1e-9 && y + size.reach <= b.y1 + HAIR * 2; y += p['slide.step']) {
      const width = Math.min(widest, Math.floor(widthAt(env, y, size.reach) * 100) / 100);
      if (best && width <= best.shape.width + p['slide.step']) continue;
      const shape = shapeOf(width, type, plan, site.lot.frontage, p, corner), r = shape && room(env, shape, y, garage === 'right');
      if (!shape || !r) continue;
      const spot = { shape, frame: i, y, x: site.party.left ? r[0] : site.party.right ? r[1] : (r[0] + r[1]) / 2, flip: garage === 'right' };
      if (clearOfHoles(site, spot)) best = spot;
    }
  });
  return best;
}

/** How far behind the front yard line the width between the yards is read (m): the line itself can be ragged round a bend. A search setting. */
const READ_BACK = 1;
/** The width between the side yards where the house begins: the by-law's, so a lot that widens behind its front takes an ordinary house, not a wider one. */
function widthBetweenYards(site: Site): number {
  const c = slice(site.envs[0]!, Math.max(site.boxes[0]!.y0, site.base[0]! + site.setback) + READ_BACK);
  return c ? c[1] - c[0] : 0;
}

const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < MEET;

/** Lots of one type on the plan share a list. */
const typeKey = (lot: HouseLot) => `${lot.kind} ${lot.typology ?? ''}`;

/** One place a house could stand, by lot, width, plan and garage side. Kept with the lot, so a drag tries again only the lots it changed. */
interface Tried { site: Site | null; room: number; spots: Map<string, Spot | null> }
const tried = new WeakMap<HouseParams, WeakMap<HouseLot, Tried>>();
function lotOf(lot: HouseLot, p: HouseParams): Tried {
  let of = tried.get(p);
  if (!of) tried.set(p, (of = new WeakMap()));
  let t = of.get(lot);
  if (!t) { const site = siteOf(lot); of.set(lot, (t = { site, room: site ? widthBetweenYards(site) : 0, spots: new Map() })); }
  return t;
}
/** Where a plan stands on a lot, or null. An attached home may come out narrower than `width`. */
function tryPlan(t: Tried, plan: Plan, width: number, garage: Side, p: HouseParams): Spot | null {
  const key = `${plan.id} ${width} ${garage}`, had = t.spots.get(key);
  if (had !== undefined) return had;
  const site = t.site!, { lot, streetSide } = site, type = typeOf(lot.kind), corner = site.streetWall ? models.corner : undefined, cap = lot.requirements?.coverage ? (lot.requirements.coverage.value / 100) * polygonArea(lot.polygon) : Infinity;
  const shape = lot.kind === 'detached' ? shapeOf(width, type, plan, lot.frontage, p, corner) : null;
  const spot = lot.kind !== 'detached' ? fitJoined(site, type, plan, width, garage, p, corner) : shape && areaOf(shape) <= cap ? fit(site, shape, garage, p) ?? (streetSide ? null : fit(site, shape, other(garage), p)) : null, got = spot && areaOf(spot.shape) <= cap ? spot : null;
  t.spots.set(key, got);
  return got;
}

/** Whether any house in the library stands on a lot inside its yards. The lot cutter asks this of the lots it makes. */
export function takesHouse(lot: HouseLot, p: HouseParams = DEFAULTS): boolean {
  if (!HOUSE_KINDS.includes(lot.kind)) return true;
  const t = lotOf(lot, p), type = typeOf(lot.kind);
  if (!t.site) return false;
  const widths = lot.kind === 'detached' ? type.widths.filter((w) => w <= t.room + HAIR).concat(type.widths.filter((w) => w > t.room + HAIR)) : [p['width.townInside']], side: Side = t.site.streetSide ? other(t.site.streetSide) : 'left';
  // The short plans stand in the most places, so they are asked first.
  return [...type.models].sort((a, b) => (a.depth ?? 99) - (b.depth ?? 99)).some((m) => widths.some((w) => tryPlan(t, m, w, side, p)));
}
const HOUSE_KINDS: readonly string[] = ['detached', 'semi-detached', 'townhouse'];

/** The widths a lot type uses across the plan, and the plans offered at each. */
type Offer = Map<number, Plan[]>;
/**
 * The short list for each lot type. The library is wide, but a builder brings only a few plans to one site: each type takes
 * the few widths that waste the least room between the side yards of its lots, and at each width the plans that fit most of them.
 */
function offersFor(lots: readonly Tried[], p: HouseParams): Map<string, Offer> {
  const groups = new Map<string, Tried[]>();
  for (const t of lots) if (t.site && !(t.site.party.left && t.site.party.right)) { const k = typeKey(t.site.lot); groups.set(k, [...(groups.get(k) ?? []), t]); }
  const out = new Map<string, Offer>();
  for (const [key, group] of groups) {
    const { kind } = group[0]!.site!.lot, type = typeOf(kind), most = p[kind === 'detached' ? 'sizes.detached' : 'sizes.attached'], fits = new Map<number, number>();
    const widest = (t: Tried, ws: readonly number[]) => ws.filter((x) => x <= t.room + HAIR).pop();
    for (const t of group) { const w = widest(t, type.widths); if (w !== undefined) fits.set(w, (fits.get(w) ?? 0) + 1); }
    let best: number[] = [], least = Infinity;
    const all = type.widths.filter((w) => fits.has(w));
    // Every set of up to `most` widths. A lot too narrow for all of them takes a house of its own, which counts as its whole width wasted.
    const pick = (set: number[], from: number) => {
      const waste = [...fits].reduce((s, [w, n]) => s + n * (w - Math.max(0, ...set.filter((x) => x <= w))), 0);
      if (waste < least - 1e-9) { least = waste; best = set; }
      if (set.length < most) for (let i = from; i < all.length; i++) pick([...set, all[i]!], i + 1);
    };
    all.forEach((w, i) => pick([w], i + 1));
    const users = best.map((w) => group.filter((t) => widest(t, best) === w)), main = users.reduce((m, u, i) => (u.length > users[m]!.length ? i : m), 0);
    out.set(key, new Map(best.map((w, i) => {
      const plans = type.models.filter((m) => !m.depth), count = new Map(plans.map((m) => [m, users[i]!.filter((t) => takes(t, m, w, p)).length]));
      return [w, plans.filter((m) => count.get(m)).sort((a, b) => count.get(b)! - count.get(a)!).slice(0, p[i === main ? 'plans.main' : 'plans.other'])];
    })));
  }
  return out;
}
const takes = (t: Tried, plan: Plan, width: number, p: HouseParams) => (['left', 'right'] as const).some((g) => { const s = tryPlan(t, plan, width, g, p); return s !== null && s.shape.width > width - EXACT; });

/** Lots whose house, plan and front together, appears too often in a row, or needs more fronts than a plan usually has. */
export function repeated(houses: readonly House[], p: HouseParams = DEFAULTS): string[] {
  const out = new Set<string>(), look = (h: House) => `${h.model} ${h.elevation}`;
  houses.forEach((h, i) => {
    if (h.elevation.charCodeAt(0) - 64 > p['fronts.max']) out.add(h.lot);
    const same = houses.slice(Math.max(0, i - p['repeat.of'] + 1), i + 1).filter((o) => look(o) === look(h));
    if (same.length > p['repeat.max']) out.add(h.lot);
  });
  return [...out];
}

export function placeHouses(lots: readonly HouseLot[], p: HouseParams = DEFAULTS): HousePlan {
  const out: HousePlan = { houses: [], none: [], few: [], short: [], odd: [], apart: [] };
  const placed: { at: Pt; look: string }[] = [];
  const known = lots.map((l) => lotOf(l, p)), offers = offersFor(known, p);
  let prev: { site: Site; garage: Side; plan: number } | null = null, turn = 0;
  for (const [n, lot] of lots.entries()) {
    const here = known[n]!, site = here.site;
    if (!site) { out.none.push(lot.id); prev = null; continue; }
    const beside: Side | null = prev && near(prev.site.end, site.start) ? 'left' : prev && near(prev.site.start, site.end) ? 'right' : null;
    // Garages of neighbours stand together; a corner or end home keeps its garage off the street side; halves of a pair meet at the garage.
    const { party, streetSide } = site, lone = party.left !== party.right;
    const garage: Side = streetSide ? other(streetSide) : lone ? (party.left ? 'left' : 'right') : beside && prev ? (prev.garage === other(beside) ? beside : other(beside)) : 'right';
    // Homes that share a wall share a plan.
    const first = beside && prev && party[beside] ? prev.plan : turn++;
    const type = typeOf(lot.kind), usual = type.models.filter((m) => !m.depth), spare = type.models.filter((m) => m.depth), inside = party.left && party.right;
    const found: { spot: Spot; plan: Plan }[] = [], offer = inside ? undefined : offers.get(typeKey(lot)), size = offer && [...offer.keys()];
    const put = (plan: Plan, width: number, exact: boolean) => {
      if (found.length >= p['models.min'] || found.some((f) => f.plan === plan)) return;
      const spot = tryPlan(here, plan, width, garage, p);
      if (spot && (!exact || spot.shape.width > width - EXACT)) found.push({ spot, plan });
    };
    const wide = type.widths[type.widths.length - 1]!, most = Math.min(here.room, lot.kind === 'detached' ? Infinity : wide), order = (ws: readonly number[]) => [...ws.filter((w) => w <= most + HAIR).reverse(), ...ws.filter((w) => w > most + HAIR)];
    const turned = (plans: readonly Plan[]) => plans.map((_, k) => plans[(first + k) % plans.length]!);
    // The plan's own short list first, widest first, then any other plan and width in the library, so an odd lot still takes a house. The short plans come last.
    const listed = size ? order(size) : [], rest = inside ? [p['width.townInside']] : order(type.widths);
    for (const w of listed) for (const plan of turned(offer!.get(w)!)) put(plan, w, true);
    for (const plans of [turned(usual), spare]) {
      for (const w of [...listed, ...rest]) for (const plan of plans) put(plan, w, !inside);
      if (!inside && lot.kind !== 'detached') for (const plan of plans) put(plan, wide, false);
    }
    if (!found.length) { out.none.push(lot.id); prev = null; continue; }
    // How many fronts of the same plan already stand near it: that many letters on is the first front not yet used here.
    const seen = found.map(({ spot, plan }) => {
      const centre = toWorld(site.frames[spot.frame]!, pt(spot.x + spot.shape.width / 2, spot.y)), model = `${lot.kind === 'detached' ? '' : lot.kind === 'townhouse' ? 'T' : 'S'}${spot.shape.width.toFixed(1)}-${plan.id}`;
      const close = new Set(placed.filter((h) => Math.hypot(h.at.x - centre.x, h.at.y - centre.y) < p['elevation.distance']).map((h) => h.look));
      let look = 0;
      while (close.has(`${model}${look}`)) look++;
      return { centre, model, look };
    });
    // Where the first choice would need a front more than a builder draws, the lot's other plan is used instead.
    const swap: 0 | 1 = lot.kind === 'detached' && seen[0]!.look >= p['fronts.max'] && found.length > 1 && !found[1]!.plan.depth && seen[1]!.look < seen[0]!.look ? 1 : 0, pick: { spot: Spot; plan: Plan } = found[swap]!, { centre, model, look } = seen[swap]!;
    if (site.walls && (pick.spot.frame >= site.walls || !site.parallel)) out.apart.push(lot.id);
    if (found.length < p['models.min']) out.few.push(lot.id);
    if (pick.plan.depth) out.short.push(lot.id);
    if (size && !size.includes(Math.round(pick.spot.shape.width * 100) / 100)) out.odd.push(lot.id);
    const { shape, frame, y, x, flip } = pick.spot, f = site.frames[frame]!, cut = shape.side, facing = pt(-f.n.x, -f.n.y);
    const at = (q: Pt) => toWorld(f, pt(x + (flip ? shape.width - q.x : q.x), y + q.y));
    const box = (x0: number, y0: number, x1: number, y1: number) => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)].map(at));
    const i = p['drive.inset'], g = shape.garage, reach = y + shape.garageAt - Math.min(...lot.polygon.outer.map((q) => toFrame(f, q).y)) + 1;
    const strips = intersection([box(i, shape.garageAt - reach, g - i, shape.garageAt)], [lot.polygon]).sort((a, b) => polygonArea(b) - polygonArea(a));
    const side: Side = flip ? 'right' : 'left';
    placed.push({ at: centre, look: `${model}${look}` });
    const walls = Math.abs(polygonArea(polygon(shape.ring))), mainFloor = walls - g * p['garage.depth'];
    out.houses.push({
      lot: lot.id, model, name: pick.plan.name, elevation: String.fromCharCode(65 + look), garageSide: side, cars: shape.cars, width: shape.width, depth: shape.depth, storeys: type.storeys, mainFloor, floorArea: mainFloor + (type.storeys - 1) * walls,
      footprint: polygon(shape.ring.map(at)), garage: box(0, shape.garageAt, g, shape.garageAt + p['garage.depth']), porch: cut ? box(shape.width - cut.depth, cut.y0, shape.width, cut.y1) : box(g, shape.porchAt, g + shape.porch, shape.entryAt),
      driveway: strips[0] ?? box(i, 0, g - i, shape.garageAt),
      door: cut ? { at: at(pt(shape.width - cut.depth, (cut.y0 + cut.y1) / 2)), out: flip ? pt(-f.t.x, -f.t.y) : f.t } : { at: at(pt(g + shape.porch / 2, shape.entryAt)), out: facing },
      entrance: cut ? 'side' : 'front', facing, setback: y - site.base[frame]!, garageSetback: y + shape.garageAt - site.base[frame]!,
    });
    prev = { site, garage: side, plan: Math.max(0, usual.indexOf(pick.plan)) };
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
