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
import { closestOnSegment, steady, intersection, lineLength, pointInPolygon, signedArea, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { Lot } from '../generators/lots/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';

export const HOUSE_DEFAULTS: LoadedRuleset = loadRuleset(data);
const KEYS = ['garage.single', 'garage.narrow', 'garage.double', 'garage.depth', 'garage.doubleLot', 'entry.width', 'entry.narrow', 'porch.width', 'drive.length', 'drive.inset', 'slide.max', 'slide.step', 'models.min', 'sizes.detached', 'sizes.attached', 'plans.main', 'plans.other', 'repeat.of', 'repeat.max', 'fronts.max', 'elevation.distance', 'width.townInside', 'lane.garage.depth', 'lane.garage.width', 'lane.garage.setback', 'lane.yard'] as const;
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
  /** None on a rear lane, where the garage opens straight onto it. */
  driveway: Polygon | null;
  /** The garage opens on the street, or stands apart from the house and opens on the rear lane. */
  access: 'street' | 'lane';
  door: { at: Pt; out: Pt };
  /** Whether the entrance is in the front wall or, on a corner lot, in the wall facing the other street. */
  entrance: 'front' | 'side';
  /** The way the garage door and front wall look: toward the street. */
  facing: Pt;
  /** From the front lot line to the front of the house (m), and from the street, or the lane where the garage opens on one, to the garage door. */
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

interface Plan { id: string; name: string; at?: number; /** The depth of a short plan (m), outside the measured range, and the least width it is built at. */ depth?: number; widthFrom?: number; /** For a lot on a rear lane. */ lane?: boolean; entry: number; porch: number; rearStep: number; rearShare: number }
interface Corner { from: number; length: number; depth: number }
interface Depths { upTo: number; from: number; to: number }
interface Type { storeys: number; widths: readonly number[]; depths: readonly Depths[]; models: readonly Plan[] }
const DETACHED: Type = models.detached;
const laneType = (kind: string): Type => (kind === 'detached' ? models.lane.detached : models.lane.attached);
const typeOf = (kind: string): Type => (kind === 'detached' ? DETACHED : kind === 'townhouse' ? models.town : models.semi);
/** The least depth of any house plan of a type (m), as the lots are tested with. Null for a kind with no plans. */
export function leastPlanDepth(kind: string, lane: boolean): number | null { if (!HOUSE_KINDS.includes(kind)) return null; const t = lane ? laneType(kind) : typeOf(kind); return Math.min(...t.models.map((m) => m.depth ?? Infinity), ...t.depths.map((d) => d.from)); }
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
interface Shape { /** Whether the garage opens on a lane. */ lane: boolean; ring: Pt[]; width: number; depth: number; /** From the front of the porch or garage to the rear wall. */ reach: number; /** Where the garage door, the entrance wall and the porch front stand. */ garageAt: number; entryAt: number; porchAt: number; porch: number; garage: number; cars: 1 | 2; /** Widths by depth: from y0 to y1 the house and its porch run from x0 to x1. */ bands: { y0: number; y1: number; x0: number; x1: number }[]; /** The porch cut into the side wall away from the garage, by its distance back. */ side?: { y0: number; y1: number; depth: number } }

/** A lane home: the porch across the front, no garage in it and nothing else on the street side. */
function laneShape(width: number, type: Type, plan: Plan, p: HouseParams, corner?: Corner): Shape | null {
  const range = (type.depths.find((x) => width <= x.upTo + 1e-9) ?? (type === models.lane.attached ? type.depths[type.depths.length - 1] : undefined));
  if (!range || width < (plan.widthFrom ?? 0)) return null;
  const cut = corner && width >= p['entry.width'] + corner.depth ? corner : undefined, e = cut ? 0 : plan.porch;
  const depth = plan.depth ?? range.from + (range.to - range.from) * (plan.at ?? 0), rear = e + depth, r = plan.rearStep, cutAt = width * (1 - plan.rearShare), porch = Math.min(width, p['porch.width']);
  const ring = [pt(0, e), pt(width, e), ...(cut ? [pt(width, e + cut.from), pt(width - cut.depth, e + cut.from), pt(width - cut.depth, e + cut.from + cut.length), pt(width, e + cut.from + cut.length)] : []), ...(r ? [pt(width, rear - r), pt(cutAt, rear - r), pt(cutAt, rear)] : [pt(width, rear)]), pt(0, rear)];
  const bands = [...(e ? [{ y0: 0, y1: e, x0: width - porch, x1: width }] : []), { y0: e, y1: rear - r, x0: 0, x1: width }, ...(r ? [{ y0: rear - r, y1: rear, x0: 0, x1: cutAt }] : [])];
  return { lane: true, ring, width, depth, reach: rear, garageAt: Infinity, entryAt: e, porchAt: 0, porch, garage: 0, cars: 1, bands, ...(cut ? { side: { y0: e + cut.from, y1: e + cut.from + cut.length, depth: cut.depth } } : {}) };
}

function shapeOf(width: number, type: Type, plan: Plan, frontage: number, p: HouseParams, corner?: Corner): Shape | null {
  if (plan.lane) return laneShape(width, type, plan, p, corner);
  const cars = frontage >= p['garage.doubleLot'] && width >= p['garage.double'] + p['entry.width'] ? 2 : 1, slim = type !== DETACHED && width < p['garage.single'] + p['entry.width'];
  const garage = cars === 2 ? p['garage.double'] : slim ? p['garage.narrow'] : p['garage.single'];
  // A home between two others fills its lot, so it can be wider than any measured: it takes the depths of the widest one.
  const range = type.depths.find((x) => width <= x.upTo + 1e-9) ?? (type === DETACHED ? undefined : type.depths[type.depths.length - 1]);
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
  return { lane: false, ring, width, depth, reach: rear, garageAt: g, entryAt: e, porchAt: q, porch, garage, cars, bands, ...(cut ? { side: { y0: e + cut.from, y1: e + cut.from + cut.length, depth: cut.depth } } : {}) };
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
interface Site { lot: HouseLot; /** The whole front lot line in each frame, round any bend: what a driveway can reach. */ street: [Pt, Pt][][]; /** The envelope's size in each frame, to pass over plans it cannot hold. */ boxes: Box[]; area: number; start: Pt; end: Pt; frames: Frame[]; envs: Pt[][]; /** The front lot line in each frame, for the yard and the driveway ahead of the house. */ ahead: [Pt, Pt][][]; /** The front yard. */ setback: number; party: { left: boolean; right: boolean }; streetSide?: Side; streetWall: boolean; /** How many of the frames, from the first, run along a shared wall. */ walls: number; /** Whether its shared walls run the same way, so one house can stand on them all. */ parallel: boolean }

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
  return { lot, street: frames.map((f) => run.map((l): [Pt, Pt] => [toFrame(f, l.a), toFrame(f, l.b)])), start, end, frames, envs, boxes, area: polygonArea(lot.envelope), setback: Math.max(...front.map((l) => l.setback)), ahead: frames.map((f, i) => (use[i] === alone ? [most] : level).map((l): [Pt, Pt] => [toFrame(f, l.a), toFrame(f, l.b)])), party, streetSide, streetWall, walls: use.filter((d) => walls.includes(d)).length, parallel };
}

/** How far back the front lot line lies ahead of a house from x0 to x1: round a bend only the part in front of the house counts, not the ends of the lot. */
function lineAhead(line: readonly [Pt, Pt][], x0 = -Infinity, x1 = Infinity): number {
  let y = -Infinity;
  for (const [a, b] of line) {
    const [p, q] = a.x <= b.x ? [a, b] : [b, a];
    if (q.x < x0 || p.x > x1) continue;
    const at = (x: number) => (q.x - p.x < 1e-9 ? Math.max(p.y, q.y) : p.y + ((q.y - p.y) * (Math.min(q.x, Math.max(p.x, x)) - p.x)) / (q.x - p.x));
    y = Math.max(y, at(x0), at(x1));
  }
  return y > -Infinity ? y : lineAhead(line);
}
const nearestAhead = (line: readonly [Pt, Pt][]) => Math.min(...line.flatMap(([a, b]) => [a.y, b.y]));

interface Spot { shape: Shape; /** The driveway, in the frame, where it is not straight out from the garage door. */ drive?: Pt[]; frame: number; y: number; x: number; flip: boolean; /** The garage on the lane. */ rear?: Rear }
interface Rear { garage: Polygon; cars: 1 | 2; /** From the lane to the garage door (m). */ setback: number }

/** Whether a house stands clear of any land cut out of the middle of its envelope (an easement, a corner left over). */
function clearOfHoles(site: Site, { shape, frame, y, x, flip }: Spot): boolean {
  const holes = site.lot.envelope!.holes;
  if (!holes.length) return true;
  const f = site.frames[frame]!, X = (v: number) => x + (flip ? shape.width - v : v);
  const parts = shape.bands.map((b) => polygon([pt(X(b.x0), y + b.y0), pt(X(b.x1), y + b.y0), pt(X(b.x1), y + b.y1), pt(X(b.x0), y + b.y1)].map((q) => toWorld(f, q))));
  return parts.every((q) => holes.every((h) => totalArea(intersection([q], [polygon([...h])])) < CLEAR));
}

/** How much of a straight driveway's width may miss the front line (m), and how far apart the places an angled one may meet the street are tried (m). Search settings. */
const DRIVE_MISS = 0.6, DRIVE_STEP = 1;
/**
 * The way from the garage door to the street: straight out where the front lot line lies ahead of the door, else at an
 * angle to the nearest stretch of the front line, over the lot's own land and clear of the house. Null where there is none:
 * on a lot in the inside corner of a street, the land straight ahead of the door can be the neighbour's.
 */
function driveWay(site: Site, { shape, frame, y, x, flip }: Spot, p: HouseParams): 'straight' | Pt[] | null {
  if (shape.lane) return 'straight';
  const i = p['drive.inset'], X = (v: number) => x + (flip ? shape.width - v : v), [d0, d1] = [X(i), X(shape.garage - i)].sort((a, b) => a - b) as [number, number], door = y + shape.garageAt, street = site.street[frame]!;
  const ahead = street.reduce((s, [a, b]) => s + (Math.min(a.y, b.y) < door ? Math.max(0, Math.min(d1, Math.max(a.x, b.x)) - Math.max(d0, Math.min(a.x, b.x))) : 0), 0);
  if (ahead >= d1 - d0 - DRIVE_MISS) return 'straight';
  // Points along the whole front line, to try each stretch as wide as the door, or as the line where it is narrower.
  const pts = [street[0]![0], ...street.map((s) => s[1])], total = lineLength(pts), least = p['garage.narrow'] - 2 * i;
  if (total < least) return null;
  const along = (s: number): Pt => { let left = s; for (let k = 1; k < pts.length; k++) { const l = Math.hypot(pts[k]!.x - pts[k - 1]!.x, pts[k]!.y - pts[k - 1]!.y); if (left <= l || k === pts.length - 1) return pt(pts[k - 1]!.x + ((pts[k]!.x - pts[k - 1]!.x) * Math.min(1, left / (l || 1))), pts[k - 1]!.y + ((pts[k]!.y - pts[k - 1]!.y) * Math.min(1, left / (l || 1)))); left -= l; } return pts[0]!; };
  const own = [polygon(site.lot.polygon.outer.map((q) => toFrame(site.frames[frame]!, q)))], house = [polygon(shape.ring.map((q) => pt(X(q.x), y + q.y)))];
  const ways: { ring: Pt[]; far: number; wide: number }[] = [];
  // As wide as the door first; one car wide where the front line has no room for more, as beside an inside corner of the street.
  for (const wide of [Math.min(d1 - d0, total), least]) for (let k = 0, last = total - wide; k <= Math.ceil(last / DRIVE_STEP); k++) {
    const s = Math.min(k * DRIVE_STEP, last);
    const l = along(s), r = along(s + wide);
    if (Math.max(l.y, r.y) > door) continue;
    // Its edges do not cross: of the two ways round, the one that encloses more. A stretch that runs straight away from the door has no left and right.
    const round = [[l, r], [r, l]].map(([u, v]) => [pt(d0, door), u!, v!, pt(d1, door)]).sort((u, v) => Math.abs(signedArea(v)) - Math.abs(signedArea(u)));
    ways.push({ ring: round[0]!, far: Math.hypot((l.x + r.x) / 2 - (d0 + d1) / 2, (l.y + r.y) / 2 - door), wide });
  }
  return ways.sort((a, b) => steady(b.wide) - steady(a.wide) || steady(a.far) - steady(b.far)).find(({ ring, far }) => {
    const g = polygon(signedArea(ring) < 0 ? [...ring].reverse() : ring), area = polygonArea(g);
    return area / far >= least - DRIVE_MISS && totalArea(intersection([g], own)) >= area - CLEAR && totalArea(intersection([g], house)) < CLEAR;
  })?.ring ?? null;
}

/** The nearest place to the street a plan fits, or null. */
function fit(site: Site, shape: Shape, garage: Side, p: HouseParams): Spot | null {
  const flip = garage === 'right';
  let best: Spot | null = null;
  if (areaOf(shape) > site.area + 1) return null;
  site.envs.forEach((env, i) => {
    const b = site.boxes[i]!, top = b.y0, back = Math.max(site.setback, p['drive.length'] - shape.garageAt), from = Math.max(top, nearestAhead(site.ahead[i]!) + back), last = Math.max(top, lineAhead(site.ahead[i]!) + back) + p['slide.max'];
    if (shape.width > b.x1 - b.x0 + HAIR) return;
    for (let y = from; y <= last + 1e-9 && y + shape.reach <= b.y1 + HAIR * 2; y += p['slide.step']) {
      // Going back only pays when it is clearly nearer the street than the place already found.
      if (best && y > best.y - p['slide.step'] - 1e-9) return;
      const r = room(env, shape, y, flip);
      if (!r) continue;
      const { party, streetSide } = site, lone = party.left !== party.right;
      // A shared wall stands on its line. A corner house keeps its extra yard on the street side.
      // Else it stands in the middle, or against a side yard where only that lets the driveway reach the street.
      for (const x of lone ? [party.left ? r[0] : r[1]] : streetSide ? [streetSide === 'left' ? r[1] : r[0]] : [(r[0] + r[1]) / 2, r[0], r[1]]) {
        // A hair short of the full distance from the street, the house moves back to it.
        const least = lineAhead(site.ahead[i]!, x, x + shape.width) + back;
        if (y < least - HAIR) continue;
        const spot: Spot = { shape, frame: i, y: Math.max(y, least), x, flip }, way = driveWay(site, spot, p);
        if (!way || !clearOfHoles(site, spot)) continue;
        best = way === 'straight' ? spot : { ...spot, drive: way };
        return;
      }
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
    const b = site.boxes[i]!, top = b.y0, back = Math.max(site.setback, p['drive.length'] - size.garageAt), from = Math.max(top, nearestAhead(site.ahead[i]!) + back), last = Math.max(top, lineAhead(site.ahead[i]!) + back) + p['slide.max'];
    for (let y = from; y <= last + 1e-9 && y + size.reach <= b.y1 + HAIR * 2; y += p['slide.step']) {
      const width = Math.min(widest, Math.floor(widthAt(env, y, size.reach) * 100) / 100);
      // Farther back only for a home wider by more than it gives up in front, so a row keeps its front line.
      if (best && width - best.shape.width <= Math.max(p['slide.step'], y - best.y)) continue;
      const shape = shapeOf(width, type, plan, site.lot.frontage, p, corner), r = shape && room(env, shape, y, garage === 'right');
      if (!shape || !r) continue;
      const spot: Spot = { shape, frame: i, y, x: site.party.left ? r[0] : site.party.right ? r[1] : (r[0] + r[1]) / 2, flip: garage === 'right' };
      const least = lineAhead(site.ahead[i]!, spot.x, spot.x + width) + back;
      if (y < least - HAIR) continue;
      spot.y = Math.max(y, least);
      const way = driveWay(site, spot, p);
      if (way && clearOfHoles(site, spot)) best = way === 'straight' ? spot : { ...spot, drive: way };
    }
  });
  return best;
}

/** How far behind the front yard line the width between the yards is read (m): the line itself can be ragged round a bend. A search setting. */
const READ_BACK = 1;
/** The width between the side yards where the house begins: the by-law's, so a lot that widens behind its front takes an ordinary house, not a wider one. */
function widthBetweenYards(site: Site): number {
  const c = slice(site.envs[0]!, Math.max(site.boxes[0]!.y0, lineAhead(site.ahead[0]!) + site.setback) + READ_BACK);
  return c ? c[1] - c[0] : 0;
}

const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < MEET;

/** Lots of one type on the plan share a list. */
const typeKey = (t: Tried) => `${t.site!.lot.kind} ${t.site!.lot.typology ?? ''}${t.type.models[0]!.lane ? ' lane' : ''}`;

/** One place a house could stand, by lot, width, plan and garage side. Kept with the lot, so a drag tries again only the lots it changed. */
interface Tried { site: Site | null; type: Type; room: number; spots: Map<string, Spot | null> }
const tried = new WeakMap<HouseParams, WeakMap<HouseLot, Tried>>();
function lotOf(lot: HouseLot, p: HouseParams): Tried {
  let of = tried.get(p);
  if (!of) tried.set(p, (of = new WeakMap()));
  let t = of.get(lot);
  if (!t) { const site = siteOf(lot); of.set(lot, (t = { site, type: typeOf(lot.kind), room: site ? widthBetweenYards(site) : 0, spots: new Map() }));
    // A lot on a lane takes only a lane home: no garage in the house and no driveway on the street.
    if (lot.lines.some((l) => l.lane)) t.type = laneType(lot.kind);
    // The home at the end of an attached row, with the lane along its side and not behind it, takes its driveway from the street as the rest of its row does, where no lane home fits.
    if (site && lot.kind !== 'detached' && lot.lines.some((l) => l.lane) && !lot.lines.some((l) => l.lane && l.role === 'rear') && !takesAny(t, p)) of.set(lot, (t = { ...t, type: typeOf(lot.kind), spots: new Map() }));
  }
  return t;
}
/** Where a plan stands on a lot, or null. An attached home may come out narrower than `width`. */
function tryPlan(t: Tried, plan: Plan, width: number, garage: Side, p: HouseParams): Spot | null {
  const key = `${plan.id} ${width} ${garage}`, had = t.spots.get(key);
  if (had !== undefined) return had;
  const site = t.site!, { lot, streetSide } = site, { type } = t, corner = site.streetWall ? models.corner : undefined, cap = lot.requirements?.coverage ? (lot.requirements.coverage.value / 100) * polygonArea(lot.polygon) : Infinity;
  const shape = lot.kind === 'detached' ? shapeOf(width, type, plan, lot.frontage, p, corner) : null;
  const spot = lot.kind !== 'detached' ? fitJoined(site, type, plan, width, garage, p, corner) : shape && areaOf(shape) <= cap ? fit(site, shape, garage, p) ?? (streetSide ? null : fit(site, shape, other(garage), p)) : null, got = spot && areaOf(spot.shape) <= cap ? spot : null;
  let put = got;
  if (got?.shape.lane) {
    const rear = rearGarage(site, got, garage, p);
    put = rear && areaOf(got.shape) + polygonArea(rear.garage) <= cap ? { ...got, rear } : null;
  }
  t.spots.set(key, put);
  return put;
}

/** The space between two outlines that do not overlap (m), or 0 where one stands in the other. */
function apart(a: readonly Pt[], b: readonly Pt[]): number {
  if (a.some((p) => pointInPolygon(p, polygon([...b]))) || b.some((p) => pointInPolygon(p, polygon([...a])))) return 0;
  const one = (from: readonly Pt[], to: readonly Pt[]) => Math.min(...from.flatMap((p) => to.map((q, i) => closestOnSegment(p, q, to[(i + 1) % to.length]!).dist)));
  return Math.min(one(a, b), one(b, a));
}

/** The garage of a lane home: a building of its own that opens straight onto the lane, past the back yard. Null where it does not fit. */
function rearGarage(site: Site, spot: Spot, side: Side, p: HouseParams): Rear | null {
  const { lot } = site, { shape } = spot, f = site.frames[spot.frame]!, all = lot.lines.filter((l) => l.lane), back = all.filter((l) => l.role === 'rear'), lane = back.length ? back : all;
  // One half of a pair can stand on a lane where the other does not.
  if (!lane.length) return null;
  const at = (q: Pt) => toWorld(f, pt(spot.x + (spot.flip ? shape.width - q.x : q.x), spot.y + q.y)), rect = (to: (q: Pt) => Pt, x0: number, y0: number, x1: number, y1: number) => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)].map(to));
  // Square to the lane, looking into the lot.
  const long = lane.reduce((m, l) => (Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) > Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) ? l : m)), t = unit(long.a, long.b), n = pt(-t.y, t.x), k: Frame = { o: long.a, t, n };
  const own = lot.polygon.outer.map((q) => toFrame(k, q)), near = p['lane.garage.setback'], far = near + p['lane.garage.depth'];
  const a = slice(own, near + HAIR), b = slice(own, far - HAIR), lines = lane.flatMap((l) => [toFrame(k, l.a).x, toFrame(k, l.b).x]);
  if (!a || !b) return null;
  const lo = Math.max(a[0], b[0], Math.min(...lines)), hi = Math.min(a[1], b[1], Math.max(...lines)), mid = (lo + hi) / 2;
  // The garage keeps the lot's side yards, and the yard to a street that runs off from the lane; a shared line has none.
  const yard = (s: 1 | -1) => Math.max(0, ...lot.lines.filter((l) => {
    const p = toFrame(k, l.a), q = toFrame(k, l.b);
    return !l.lane && l.role !== 'rear' && (l.role !== 'front' || Math.abs(q.y - p.y) > Math.abs(q.x - p.x)) && (p.x + q.x - 2 * mid) * s > 0;
  }).map((l) => l.setback));
  const x0 = lo + yard(-1), x1 = hi - yard(1), cars = x1 - x0 >= p['lane.garage.width'] - HAIR ? 2 : 1, g = cars === 2 ? p['lane.garage.width'] : x1 - x0 >= p['garage.single'] ? p['garage.single'] : p['garage.narrow'];
  if (x1 - x0 < g - HAIR) return null;
  // On a rear lane the garage stands on the wanted side of the lot, seen from the street. On a lane along the side of a
  // corner lot it goes to the back. Where it does not fit there, or a corner is cut off it, the other end is tried.
  const west = toFrame(f, toWorld(k, pt(x0, far))).x < toFrame(f, toWorld(k, pt(x1, far))).x, deep = (x: number) => toFrame(f, toWorld(k, pt(x, far))).y;
  const first = back.length ? west === (side === 'left') : Math.abs(deep(x0) - deep(x1)) > 1 ? deep(x0) > deep(x1) : yard(-1) < yard(1), house = shape.ring.map(at);
  for (const from of first ? [x0, x1 - g] : [x1 - g, x0]) {
    const garage = rect((q) => toWorld(k, q), from, near, from + g, far);
    if (apart(garage.outer, house) >= p['lane.yard'] - HAIR && totalArea(intersection([garage], [lot.polygon])) >= polygonArea(garage) - CLEAR) return { garage, cars, setback: near };
  }
  return null;
}

/** House widths are cut down to the whole centimetre, so room for one is asked for with a centimetre to spare. */
/** How far a wall may miss its lot line where the yards behind a bend are ragged (m). A drawing tolerance. */
const WALL = 0.03;
/** Where a lot's shared wall stands in the frame along it: across, or null where it has none on that side. */
function wallAt(site: Site, side: Side): number | null {
  const f = site.frames[0]!, long = site.lot.lines.filter((l) => l.role === 'interiorSide' && !l.open).map((l) => [toFrame(f, l.a), toFrame(f, l.b)] as const).filter(([a, b]) => Math.abs(b.y - a.y) > Math.abs(b.x - a.x) && (site.party.left !== site.party.right || (side === 'left') === (a.x + b.x < 0)));
  if (!long.length) return null;
  const [a, b] = long.reduce((m, l) => (Math.abs(l[1].y - l[0].y) > Math.abs(m[1].y - m[0].y) ? l : m));
  return (a.x + b.x) / 2;
}
/** One half of a semi-detached house: which lot, and the side its other half is on. */
interface Half { t: Tried; wall: Side; at: number; /** From this lot's frame to the first half's, along the wall. */ shift: number }
const halfOf = (t: Tried, wall: Side): Half | null => { const at = t.site?.walls ? wallAt(t.site, wall) : null; return at === null ? null : { t, wall, at, shift: 0 }; };
/** A half with its front at `y` and its side on the shared wall, or null where the yards, the driveway or the coverage do not allow it. */
function standHalf({ t, wall, at }: Half, plan: Plan, width: number, y: number, garage: Side, p: HouseParams): Spot | null {
  const site = t.site!, { lot } = site, shape = shapeOf(width, t.type, plan, lot.frontage, p, site.streetWall ? models.corner : undefined);
  if (!shape) return null;
  const x = wall === 'left' ? at : at - width, r = room(site.envs[0]!, shape, y, garage === 'right');
  if (!r || x < r[0] - WALL || x > r[1] + WALL) return null;
  if (y < lineAhead(site.ahead[0]!, x, x + width) + Math.max(site.setback, shape.lane ? 0 : p['drive.length'] - shape.garageAt) - HAIR) return null;
  const cap = lot.requirements?.coverage ? (lot.requirements.coverage.value / 100) * polygonArea(lot.polygon) : Infinity;
  const spot: Spot = { shape, frame: 0, y, x, flip: garage === 'right' }, way = driveWay(site, spot, p);
  if (!way || !clearOfHoles(site, spot)) return null;
  const rear = shape.lane ? rearGarage(site, spot, garage, p) : undefined;
  if (rear === null || areaOf(shape) + (rear ? polygonArea(rear.garage) : 0) > cap) return null;
  return { ...spot, ...(way === 'straight' ? {} : { drive: way }), ...(rear ? { rear } : {}) };
}
/** Both halves of a semi-detached house on one plan and width, mirrored at the shared wall with their fronts in line: garages together at the wall, else both at the outer sides. */
function standPair(a: Half, b: Half, plan: Plan, width: number, p: HouseParams): { spots: [Spot, Spot]; outside: boolean } | null {
  const front = (h: Half) => { const s = h.t.site!, x = h.wall === 'left' ? h.at : h.at - width, probe = shapeOf(width, h.t.type, plan, s.lot.frontage, p); return probe ? lineAhead(s.ahead[0]!, x, x + width) + Math.max(s.setback, probe.lane ? 0 : p['drive.length'] - probe.garageAt) + h.shift : Infinity; };
  const from = Math.max(front(a), front(b));
  if (from === Infinity) return null;
  for (const outside of [false, true]) for (let y = from; y <= from + p['slide.max'] + 1e-9; y += p['slide.step']) {
    const one = standHalf(a, plan, width, y - a.shift, outside ? other(a.wall) : a.wall, p), two = one && standHalf(b, plan, width, y - b.shift, outside ? other(b.wall) : b.wall, p);
    if (one && two) return { spots: [one, two], outside };
  }
  return null;
}
/** The other half of each semi-detached lot: the lot whose front meets its own at the shared wall. The first of two is on the left as seen from the street. */
function pairsOf(known: readonly Tried[]): Map<number, number> {
  const semis = known.flatMap((t, i) => (t.site?.lot.kind === 'semi-detached' ? [{ i, s: t.site }] : [])), out = new Map<number, number>();
  for (const l of semis) for (const r of semis) if (l !== r && !out.has(l.i) && !out.has(r.i) && l.s.party.right && r.s.party.left && l.s.lot.typology === r.s.lot.typology && near(l.s.end, r.s.start)) { out.set(l.i, r.i); out.set(r.i, l.i); }
  return out;
}
const halves = (l: Tried, r: Tried): [Half, Half] | null => {
  const a = halfOf(l, 'right'), b = halfOf(r, 'left');
  if (!a || !b) return null;
  const f = l.site!.frames[0]!, g = r.site!.frames[0]!;
  if (f.n.x * g.n.x + f.n.y * g.n.y < EVEN) return null;
  return [a, { ...b, shift: (g.o.x - f.o.x) * f.n.x + (g.o.y - f.o.y) * f.n.y }];
};

const CENTIMETRE = 0.01;
/** The least room for the narrowest attached home with a garage in its front: a narrow garage and a front door beside it (m). */
export const narrowestAttached = (p: HouseParams = DEFAULTS): number => p['garage.narrow'] + p['entry.narrow'] + CENTIMETRE;

/** Whether any house in the library stands on a lot inside its yards. The lot cutter asks this of the lots it makes. */
export function takesHouse(lot: HouseLot, p: HouseParams = DEFAULTS): boolean {
  if (!HOUSE_KINDS.includes(lot.kind)) return true;
  const t = lotOf(lot, p);
  return t.site !== null && takesAny(t, p);
}
/** Whether two semi-detached lots side by side can hold one house, its halves sharing the whole wall between them. True where they are not a pair. */
export function takesPair(one: HouseLot, two: HouseLot, p: HouseParams = DEFAULTS): boolean {
  const known = [lotOf(one, p), lotOf(two, p)], mate = pairsOf(known).get(0);
  if (mate === undefined) return true;
  const [l, r] = known[0]!.site!.party.right ? [known[0]!, known[1]!] : [known[1]!, known[0]!], sides = halves(l, r), { models: plans, widths } = l.type;
  if (!sides) return false;
  const least = plans[0]!.lane ? widths[0]! : narrowestAttached(p);
  // The short plans at the least width stand in the most places, so they are asked first.
  return [...plans].sort((x, y) => (x.depth ?? 99) - (y.depth ?? 99)).some((plan) => [least, ...widths].some((w) => standPair(sides[0], sides[1], plan, w, p) !== null));
}
function takesAny(t: Tried, p: HouseParams): boolean {
  const { type } = t, { lot } = t.site!;
  const widths = lot.kind === 'detached' ? type.widths.filter((w) => w <= t.room + HAIR).concat(type.widths.filter((w) => w > t.room + HAIR)) : [p['width.townInside']], side: Side = t.site!.streetSide ? other(t.site!.streetSide) : 'left';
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
  for (const t of lots) if (t.site && !(t.site.party.left && t.site.party.right)) { const k = typeKey(t); groups.set(k, [...(groups.get(k) ?? []), t]); }
  const out = new Map<string, Offer>();
  for (const [key, group] of groups) {
    const { type } = group[0]!, { kind } = group[0]!.site!.lot, most = p[kind === 'detached' ? 'sizes.detached' : 'sizes.attached'], fits = new Map<number, number>();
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
  const pairs = pairsOf(known), joint = new Map<number, { spot: Spot; plan: Plan }[]>();
  for (const [n, lot] of lots.entries()) {
    const here = known[n]!, site = here.site;
    if (!site) { out.none.push(lot.id); prev = null; continue; }
    const beside: Side | null = prev && near(prev.site.end, site.start) ? 'left' : prev && near(prev.site.start, site.end) ? 'right' : null;
    // Garages of neighbours stand together; a corner or end home keeps its garage off the street side; halves of a pair meet at the garage.
    const { party, streetSide } = site, lone = party.left !== party.right;
    const garage: Side = streetSide ? other(streetSide) : lone ? (party.left ? 'left' : 'right') : beside && prev ? (prev.garage === other(beside) ? beside : other(beside)) : 'right';
    // Homes that share a wall share a plan.
    const first = beside && prev && party[beside] ? prev.plan : turn++;
    const { type } = here, usual = type.models.filter((m) => !m.depth), spare = type.models.filter((m) => m.depth), inside = party.left && party.right;
    const found: { spot: Spot; plan: Plan }[] = [], offer = inside ? undefined : offers.get(typeKey(here)), size = offer && [...offer.keys()];
    const put = (plan: Plan, width: number, exact: boolean) => {
      if (found.length >= p['models.min'] || found.some((f) => f.plan === plan)) return;
      const spot = tryPlan(here, plan, width, garage, p);
      if (spot && (!exact || spot.shape.width > width - EXACT)) found.push({ spot, plan });
    };
    const wide = type.widths[type.widths.length - 1]!, most = Math.min(here.room, lot.kind === 'detached' ? Infinity : wide), order = (ws: readonly number[]) => [...ws.filter((w) => w <= most + HAIR).reverse(), ...ws.filter((w) => w > most + HAIR)];
    const turned = (plans: readonly Plan[]) => plans.map((_, k) => plans[(first + k) % plans.length]!);
    // A semi-detached house is placed as one building, both halves together.
    const mate = pairs.get(n);
    if (mate !== undefined && !joint.has(n)) {
      const left = site.party.right, two = left ? halves(here, known[mate]!) : halves(known[mate]!, here), both: { spots: [Spot, Spot]; plan: Plan }[] = [];
      if (two) {
        const take = (plan: Plan, w: number) => { if (both.length < p['models.min'] && !both.some((b) => b.plan === plan)) { const s = standPair(two[0], two[1], plan, w, p); if (s) both.push({ spots: s.spots, plan }); } };
        const least = here.type.models[0]!.lane ? 0 : narrowestAttached(p), own = size ? order(size) : [], widths = [...own, ...[...type.widths].reverse()], between: number[] = [];
        for (let w = type.widths[0]! - p['slide.step']; w >= least; w -= p['slide.step']) between.push(w);
        for (const w of own) for (const plan of turned(offer!.get(w)!)) take(plan, w);
        for (const plans of [turned(usual), spare]) for (const w of [...widths, ...between, least]) for (const plan of plans) take(plan, w);
      }
      joint.set(n, both.map((b) => ({ spot: b.spots[left ? 0 : 1], plan: b.plan })));
      joint.set(mate, both.map((b) => ({ spot: b.spots[left ? 1 : 0], plan: b.plan })));
    }
    found.push(...(joint.get(n) ?? []));
    // The plan's own short list first, widest first, then any other plan and width in the library, so an odd lot still takes a house. The short plans come last.
    const listed = size ? order(size) : [], rest = inside ? [p['width.townInside']] : order(type.widths);
    for (const w of listed) for (const plan of turned(offer!.get(w)!)) put(plan, w, true);
    for (const plans of [turned(usual), spare]) {
      for (const w of [...listed, ...rest]) for (const plan of plans) put(plan, w, !inside);
      if (!inside && lot.kind !== 'detached') for (const plan of plans) put(plan, wide, false);
    }
    if (joint.get(n)?.length === 1) found.length = 1;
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
    if (site.walls && !joint.get(n)?.length && (mate !== undefined || lot.kind === 'semi-detached' || pick.spot.frame >= site.walls || !site.parallel)) out.apart.push(lot.id);
    if (found.length < p['models.min']) out.few.push(lot.id);
    if (pick.plan.depth) out.short.push(lot.id);
    if (size && !size.includes(Math.round(pick.spot.shape.width * 100) / 100)) out.odd.push(lot.id);
    const { shape, frame, y, x, flip } = pick.spot, f = site.frames[frame]!, cut = shape.side, back = pick.spot.rear, line = lineAhead(site.ahead[frame]!, x, x + shape.width), facing = pt(-f.n.x, -f.n.y);
    const at = (q: Pt) => toWorld(f, pt(x + (flip ? shape.width - q.x : q.x), y + q.y));
    const box = (x0: number, y0: number, x1: number, y1: number) => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)].map(at));
    const i = p['drive.inset'], g = shape.garage, reach = back ? 0 : y + shape.garageAt - Math.min(...lot.polygon.outer.map((q) => toFrame(f, q).y)) + 1;
    const strips = back ? [] : intersection([box(i, shape.garageAt - reach, g - i, shape.garageAt)], [lot.polygon]).sort((a, b) => polygonArea(b) - polygonArea(a));
    const side: Side = flip ? 'right' : 'left';
    placed.push({ at: centre, look: `${model}${look}` });
    const walls = Math.abs(polygonArea(polygon(shape.ring))), mainFloor = walls - g * p['garage.depth'];
    const porchOut = back ? box(shape.width - shape.porch, 0, shape.width, shape.entryAt) : box(g, shape.porchAt, g + shape.porch, shape.entryAt), porchMid = back ? shape.width - shape.porch / 2 : g + shape.porch / 2;
    out.houses.push({
      lot: lot.id, model, name: pick.plan.name, elevation: String.fromCharCode(65 + look), garageSide: side, cars: back?.cars ?? shape.cars, access: back ? 'lane' : 'street', width: shape.width, depth: shape.depth, storeys: type.storeys, mainFloor, floorArea: mainFloor + (type.storeys - 1) * walls,
      footprint: polygon(shape.ring.map(at)), garage: back?.garage ?? box(0, shape.garageAt, g, shape.garageAt + p['garage.depth']), porch: cut ? box(shape.width - cut.depth, cut.y0, shape.width, cut.y1) : porchOut,
      driveway: back ? null : pick.spot.drive ? polygon((signedArea(pick.spot.drive) < 0 ? [...pick.spot.drive].reverse() : pick.spot.drive).map((q) => toWorld(f, q))) : strips[0] ?? box(i, 0, g - i, shape.garageAt),
      door: cut ? { at: at(pt(shape.width - cut.depth, (cut.y0 + cut.y1) / 2)), out: flip ? pt(-f.t.x, -f.t.y) : f.t } : { at: at(pt(porchMid, shape.entryAt)), out: facing },
      entrance: cut ? 'side' : 'front', facing, setback: y - line, garageSetback: back?.setback ?? y + shape.garageAt - line,
    });
    prev = { site, garage: pick.spot.flip ? 'right' : 'left', plan: Math.max(0, usual.indexOf(pick.plan)) };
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
