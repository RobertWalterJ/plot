/**
 * The inside of a townhouse block (SPEC Phase 17): condominium, stacked or back-to-back rows on a private lane.
 *
 * The first row faces the street with its garages on the lane behind, so no driveway crosses the public sidewalk. Rows
 * then alternate: garages face each other over a lane, front doors face each other over a green. A row at the back faces
 * a street where there is one, or keeps a rear yard and has its doors on the lane. A sidewalk runs along each lane and out to the street. A back-to-back
 * building in a shallow block faces the street on one side and a lane on the other. Lanes run out to a side street, or meet one drive from the front.
 * Where the green between two rows is deep enough, one more row stands in it with its entrances on pedestrian walkways. It
 * has no lane, so its homes park in shared spaces, on the lanes and where the drive crosses the green, or underground.
 * Visitor parking and a shared green take homes out of an inside row, never the row on the street.
 * With waste rules, lanes with no side street at both ends join in a loop a collection truck can drive, corners are
 * rounded for it, each home gets a set-out spot, and stacked homes get shared bins at the end of a drive.
 *
 * Every dimension comes from rulesets/plot-design-defaults/townhouse-block.json, with its source. Pure functions.
 */
import type { AmenityBuilding, AmenityMade, AmenityNeed } from './amenity.ts';
import type { PlanCheck } from './limits.ts';
import data from '../../rulesets/plot-design-defaults/townhouse-block.json' with { type: 'json' };
import { centroid, difference, intersection, offset, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import type { Crossing } from './blockWalks.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';
import { cornerRadius } from './truckRoute.ts';
import { planGarage, type Garage, type GarageParams } from './undergroundParking.ts';
import { BIN, binsFor, stageDepth, truckOf, type Enclosure, type HomeBins, type WasteRoom, type WasteRules } from './waste.ts';

export const TOWNHOUSE_DEFAULTS: LoadedRuleset = loadRuleset(data);

export type TownhouseForm = 'condoTownhouse' | 'stackedTownhouse' | 'backToBackTownhouse';
const FORMS: Partial<Record<string, TownhouseForm>> = { condo_townhouse: 'condoTownhouse', stacked_townhouse: 'stackedTownhouse', back_to_back_townhouse: 'backToBackTownhouse' };
export const townhouseForm = (use: string): TownhouseForm | null => FORMS[use] ?? null;

const KEYS = ['setback.front', 'setback.corner', 'setback.rear', 'distance.facing', 'distance.walkway', 'distance.end', 'length.row', 'units.row', 'units.rowMin', 'width.condoTownhouse', 'width.stackedTownhouse', 'width.backToBackTownhouse', 'depth.condoTownhouse', 'depth.stackedTownhouse', 'depth.backToBackTownhouse', 'homes.stackedTownhouse', 'depth.driveway', 'width.driveway', 'width.lane', 'width.laneWalk', 'length.deadEnd', 'length.laneEnd', 'loop.homes', 'strip', 'visitor', 'stall.width', 'stall.length', 'amenity', 'width.path', 'parking.shared'] as const;
export type TownhouseParams = Record<(typeof KEYS)[number], number>;
export const townhouseParams = (rules: LoadedRuleset = TOWNHOUSE_DEFAULTS): TownhouseParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.townhouse.${k}`).value])) as TownhouseParams;

/** The kind of home in a row, where a block holds more than one: ordinary townhouses or stacked ones. */
export type RowForm = 'condoTownhouse' | 'stackedTownhouse';
/** How much of the rows take one form: a share (0 to 1) of the homes or of the length of the rows, or a number of homes. */
export interface RowMix { basis: 'homes' | 'frontage' | 'count'; form: RowForm; amount: number }

export interface TownhouseRow { polygon: Polygon; /** Its homes on the street have their own driveways to it: the first half of `units`. */ drives?: true; /** Ordinary or stacked homes; left out for a back-to-back building. */ form?: RowForm; /** One for each width of the row, or two back to back. */ units: Polygon[]; homes: number; /** True for the row on the public street. */ street: boolean; /** Homes on both faces, sharing the wall between. */ backToBack?: true; /** Entrances on pedestrian walkways only, with no lane or driveway. */ walkway?: true; /** The front door of each home at the ground: a point on the face, and the way out of it. */ doors: { at: Pt; out: Pt }[] }

export interface TownhousePlan {
  /** A shared amenity building in the green or the yard. */
  hall?: AmenityBuilding;
  /** What amenity space the rows need, and what there is. */
  amenity?: { need: AmenityNeed; made: AmenityMade; checks: PlanCheck[] };
  rows: TownhouseRow[];
  /** Lanes, the drive from the street, driveways and visitor spaces. */
  parking: Polygon[];
  walkways: Polygon[];
  /** Marked crossings of the lanes, which are part of `parking`. */
  crossings: Crossing[];
  /** Lanes and the drive from the street, without driveways, which are part of `parking`. */
  lanes: Polygon[];
  /** The garage below, where the homes on walkways park underground. */
  garage?: Garage;
  /** The visitor spaces, which are part of `parking`. */
  stalls: Polygon[];
  /** Widths to dimension on a site plan: across each lane, and across each green between facing fronts. */
  widths: { a: Pt; b: Pt }[];
  /** The shared green. */
  green: Polygon[];
  /** Setbacks, rear yards and other open land. */
  yard: Polygon[];
  homes: number;
  visitors: number;
  visitorsNeeded: number;
  /** Homes on pedestrian walkways and the shared spaces they need, drawn among `stalls` unless underground. */
  shared?: { homes: number; spaces: number; underground: boolean; /** Visitor spaces for those homes that are underground with the rest. */ visitors: number };
  /** Homes the walkway row would gain with its parking underground. */
  moreUnderground?: number;
  greenArea: number;
  greenNeeded: number;
  /** The longest stretch of lane with one way out (m). */
  deadEnd: number;
  /** Room for waste collection, where waste rules were given. */
  collection?: WasteRoom;
  /** What the layout does not meet, in plain words. */
  notes: string[];
}

export interface TownhouseInput { /** The front lies along its one long side (mainStreet.ts). */ straight?: true; block: Polygon; form: TownhouseForm; streets: readonly BesideStreet[]; params: TownhouseParams; /** Ordinary and stacked rows on the same lanes; `form` is then condoTownhouse. */ mix?: RowMix; /** The street the rows face; the widest beside the block where left out. */ front?: BesideStreet; /** Leave room for waste collection. */ waste?: WasteRules; /** Least curb radius where lanes meet, for a fire route (m). */ corner?: number; /** Homes on a walkway park underground, not in shared surface spaces. */ underground?: boolean; /** Garage figures: draws the garage and its ramp where homes park underground. */ garage?: GarageParams | null }

interface Span { a: number; b: number }
/** A drive from the street to the last lane, and the side its walk is on. */
interface Drive extends Span { side: 'a' | 'b' }
interface Box { x0: number; x1: number; y0: number; y1: number }
interface Band { y: number; depth: number; /** Lanes the garages open to, by index. */ lanes: number[]; double: boolean; /** Depth of rear yard behind it. */ yard: number; /** Homes facing the street have their own driveways to it. */ drives?: boolean }
interface Stack { bands: Band[]; lanes: number[]; greens: { y0: number; y1: number }[] }

/** The floor a cart takes (m2), from the Halton guide: a drawing size, not a rule. */
const CART = 0.8;
/** The head of a hammerhead for a private street (m): City of Toronto, DIPS-6, November 2005. */
const HAMMERHEAD = 34;
/** Drawing tolerance (m), not a standard. */
const HAIR = 0.01;

/** Take spans out of a span. */
const cut = (s: Span, out: readonly Span[]): Span[] => out.reduce<Span[]>((r, o) => r.flatMap((x) => (o.b <= x.a || o.a >= x.b ? [x] : [{ a: x.a, b: o.a }, { a: o.b, b: x.b }].filter((y) => y.b - y.a > 1e-6))), [s]);

/** Rows, lanes and greens from the street back, as many as the depth takes. The depth left over widens one green, or the rear yard. */
function stack(depth: number, form: TownhouseForm, p: TownhouseParams, rear: number, rearStreet: boolean, behind: number = p.strip): Stack | null {
  const back = form === 'backToBackTownhouse', d = back ? p['depth.condoTownhouse'] : p[`depth.${form}`], a = p['depth.driveway'], lane = p['width.lane'] + p['width.laneWalk'], facing = p['distance.facing'];
  const pair = 2 * d + 2 * a + lane, front = p['setback.front'];
  const bands: Band[] = [], lanes: number[] = [], greens: Stack['greens'] = [];
  const row = (y: number, on: number[], yard = 0, double = false) => bands.push({ y, depth: double ? p['depth.backToBackTownhouse'] : d, lanes: on, double, yard });
  // A back-to-back building between two lanes is a step more than the pair of single rows.
  const step = 2 * a + p['depth.backToBackTownhouse'] + lane;
  if (depth >= front + pair + rear + (back ? step - 1e-6 : 0)) {
    if (back) {
      const n = Math.floor((depth - front - pair - rear + 1e-6) / step);
      row(front, [0]);
      lanes.push(front + d + a);
      for (let i = 0; i < n; i++) { const y = lanes[i]! + lane + a; row(y, [i, i + 1], 0, true); lanes.push(y + p['depth.backToBackTownhouse'] + a); }
      const y = lanes[n]! + lane + a;
      row(y, [n], rear);
      greens.push({ y0: y + d, y1: depth });
      return { bands, lanes, greens };
    }
    const n = Math.floor((depth - front - rear + facing + 1e-6) / (pair + facing));
    let left = depth - front - rear - n * pair - (n - 1) * facing;
    // One more row fits with its lane at the back, against other land.
    const more = !rearStreet && left + rear >= facing + d + a + lane + behind;
    if (more) left += rear - facing - d - a - lane - behind;
    let y = front;
    for (let i = 0; i < n; i++) {
      row(y, [lanes.length]); lanes.push(y + d + a); y += d + 2 * a + lane;
      const last = i === n - 1 && !more;
      row(y, [lanes.length - 1], last ? rear : 0); y += d;
      if (!last) { const extra = i === 0 ? left : 0; greens.push({ y0: y, y1: y + facing + extra }); y += facing + extra; }
    }
    if (more) { row(y, [lanes.length]); lanes.push(y + d + a); } else if (n === 1) greens.push({ y0: y, y1: depth });
    return { bands, lanes, greens };
  }
  if (back) {
    // Too shallow for a building between two lanes: one side faces the street with its own driveways, the other a lane.
    const deep = p['depth.backToBackTownhouse'], end = 2 * a + deep + lane;
    if (depth >= end + p.strip) {
      bands.push({ y: a, depth: deep, lanes: [0], double: true, yard: 0, drives: true });
      lanes.push(2 * a + deep);
      if (depth >= end + a + d + rear) { row(end + a, [0], rear); greens.push({ y0: end + a + d, y1: depth }); } else greens.push({ y0: end, y1: depth });
      return { bands, lanes, greens };
    }
  }
  // One row on the street, its lane behind.
  if (depth < front + d + a + lane + behind) return null;
  row(front, [0]); lanes.push(front + d + a);
  greens.push({ y0: front + d + a + lane, y1: depth });
  return { bands, lanes, greens };
}

/** The depths rows of a form fill with nothing left over, between a street and other land, smallest first (m). */
export function townhouseDepths(form: TownhouseForm, p: TownhouseParams, most = 5): number[] {
  const back = form === 'backToBackTownhouse', d = back ? p['depth.condoTownhouse'] : p[`depth.${form}`], a = p['depth.driveway'], lane = p['width.lane'] + p['width.laneWalk'];
  const pair = p['setback.front'] + 2 * d + 2 * a + lane, one = d + a + lane;
  const out: number[] = [];
  // A back-to-back building faces the street on one side in a shallow block; in a deep one it stands between two lanes.
  if (back) { const end = 2 * a + p['depth.backToBackTownhouse'] + lane; out.push(end + p.strip, end + a + d + p['setback.rear']); }
  for (let i = back ? 1 : 0; out.length < most; i++) {
    if (back) out.push(pair + p['setback.rear'] + i * (2 * a + p['depth.backToBackTownhouse'] + lane));
    else { const y = pair + i * (2 * d + 2 * a + lane + p['distance.facing']); out.push(y + p['setback.rear'], y + p['distance.facing'] + one + p.strip); }
  }
  return out.slice(0, most);
}

/** A row this much too long still fits (m): the geometry library rounds to a millionth, which a turned block meets several times over. */
const FITS = 1e-5;
/** Homes for each width of a row. */
const perForm = (kind: RowForm, p: TownhouseParams) => (kind === 'stackedTownhouse' ? p['homes.stackedTownhouse'] : 1);
const ROW_FORMS = ['condoTownhouse', 'stackedTownhouse'] as const;
const mostIn = (kind: RowForm, p: TownhouseParams) => Math.min(p['units.row'], Math.floor((p['length.row'] + 1e-6) / p[`width.${kind}`]));

/** A run of land for a row, and how many buildings stand on it. */
interface Run { i: number; x: Span; k: number }
/** Buildings a run takes where forms are mixed: two at least where they fit, so both kinds can stand on it. */
function buildingsIn(x: Span, p: TownhouseParams): number {
  const long = x.b - x.a, end = p['distance.end'], least = p['units.rowMin'] * Math.max(...ROW_FORMS.map((k) => p[`width.${k}`])), most = Math.min(...ROW_FORMS.map((k) => mostIn(k, p) * p[`width.${k}`]));
  const room = Math.floor((long + end + 1e-6) / (least + end));
  return room < 1 ? 0 : Math.min(room, Math.max(2, Math.ceil((long + end - 1e-6) / (most + end))));
}

/** Which buildings are stacked, so the block comes as near what was asked as whole buildings allow. The row on the street is stacked first. */
function chooseForms(runs: readonly Run[], mix: RowMix, p: TownhouseParams) {
  type Option = { buildings: { m: number; uw: number; form: RowForm }[]; homes: number; stacked: number; long: number; stackedLong: number; order: number };
  const options = runs.map((r): Option[] => Array.from({ length: 2 ** r.k }, (_, bits) => {
    const list = Array.from({ length: r.k }, (_, j) => { const form = ROW_FORMS[(bits >> j) & 1]!; return { m: p['units.rowMin'], uw: p[`width.${form}`], form, most: mostIn(form, p) }; });
    const used = () => list.reduce((t, b) => t + b.m * b.uw, 0) + (r.k - 1) * p['distance.end'];
    // One home at a time, to the building with most room left.
    for (;;) { const left = r.x.b - r.x.a - used() + FITS, b = list.filter((q) => q.m < q.most && q.uw <= left).sort((x, y) => x.m / x.most - y.m / y.most)[0]; if (!b) break; b.m++; }
    const sum = (f: (b: (typeof list)[number]) => number, only = false) => list.reduce((t, b) => t + (only && b.form !== 'stackedTownhouse' ? 0 : f(b)), 0), homes = (b: (typeof list)[number]) => b.m * perForm(b.form, p), long = (b: (typeof list)[number]) => b.m * b.uw;
    return { buildings: list.map(({ m, uw, form }) => ({ m, uw, form })), homes: sum(homes), stacked: sum(homes, true), long: sum(long), stackedLong: sum(long, true), order: r.i * sum(homes, true) + list.filter((b, j) => j > 0 && b.form !== list[j - 1]!.form).length };
  }));
  const pick = options.map(() => 0);
  const score = () => {
    const at = options.map((o, i) => o[pick[i]!]!), t = (f: (o: Option) => number) => at.reduce((x, o) => x + f(o), 0), homes = t((o) => o.homes), stacked = t((o) => o.stacked);
    const long = t((o) => o.long), stackedLong = t((o) => o.stackedLong), own = mix.form === 'stackedTownhouse' ? stacked : homes - stacked, ownLong = mix.form === 'stackedTownhouse' ? stackedLong : long - stackedLong;
    const gap = Math.abs((mix.basis === 'count' ? own - mix.amount : mix.basis === 'homes' ? own - mix.amount * homes : ((ownLong - mix.amount * long) / long) * homes) / homes);
    return gap - 1e-4 * homes / runs.length + 1e-6 * t((o) => o.order);
  };
  for (let best = Infinity, better = true, n = 0; better && n < 8; n++) {
    better = false;
    options.forEach((o, i) => { let keep = pick[i]!; o.forEach((_, k) => { pick[i] = k; const v = score(); if (v < best - 1e-12) { best = v; keep = k; better = true; } }); pick[i] = keep; });
  }
  return runs.map((r, i) => ({ i: r.i, x: r.x, buildings: options[i]![pick[i]!]!.buildings }));
}

/** How the lanes are reached: from side streets alone, by a drive in the middle, or by one at each end a side street does not serve. */
type Access = 'centre' | 'ends';
/** The most homes a row may give up for a garage ramp: a search limit, not a standard. */
const RAMP_GAP = 4;

/** Lay a townhouse block out on the widest street beside it. Null where no street passes it or no row fits. */
export function townhouseBlock(input: TownhouseInput): TownhousePlan | null {
  const w = input.waste, p = input.params;
  let plan = layOut(input);
  if (!plan || !w) return plan;
  // Lanes that stop at the lot line need a turnaround; a drive at each end joins them into a loop instead.
  // A lane no longer than half the head of a hammerhead is part of one.
  if (plan.deadEnd > HAMMERHEAD / 2) {
    const loop = layOut(input, 'ends'), long = plan.deadEnd > p['length.laneEnd'];
    // Judged with surface parking, so parking underground does not move the drives.
    const [a, b] = input.underground && !long ? [layOut({ ...input, underground: false })?.homes ?? 0, layOut({ ...input, underground: false }, 'ends')?.homes ?? 0] : [plan.homes, loop?.homes ?? 0];
    if (loop && loop.deadEnd < plan.deadEnd && (long || (loop.deadEnd <= HAMMERHEAD / 2 && b >= a * (1 - p['loop.homes'])))) plan = loop;
    if (plan.deadEnd > HAMMERHEAD / 2) plan.notes.push(`Lanes extend up to ${Math.round(plan.deadEnd)} m from the drive without a turnaround at the end. Vehicles turn where the lane meets the drive.`);
  }
  if (!plan.collection?.shared) return plan;
  // One enclosure at the end of a middle drive may be too few: a drive at each end has room for two.
  const lifted = binsFor(plan.collection.shared, w).lifted, room = (q: TownhousePlan) => q.collection!.enclosures.reduce((s, e) => s + e.bins.length, 0);
  if (room(plan) >= lifted) return plan;
  const other = layOut(input, 'ends');
  return other && room(other) >= binsFor(other.collection!.shared, w).lifted ? other : plan;
}

/** The room behind the last lane an enclosure takes: the bins, the strip for bulky items, and planting to screen it (m). */
const behindLane = (w: WasteRules, p: TownhouseParams) => w.value['enclosure.depth'] + w.value['enclosure.bulky'] + p['setback.front'] / 2;

function layOut(input: TownhouseInput, ask?: Access): TownhousePlan | null {
  const { block, form, params: p } = input, o = block.outer;
  const mid = (a: Pt, b: Pt) => pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  const on = (s: BesideStreet, q: Pt) => nearest(q, s.points) < s.width / 2 + 1.5;
  const beside = input.streets.filter((s) => o.some((a, i) => { const b = o[(i + 1) % o.length]!; return Math.hypot(b.x - a.x, b.y - a.y) > p['width.condoTownhouse'] && on(s, mid(a, b)); }));
  const c = pt(o.reduce((s, q) => s + q.x, 0) / o.length, o.reduce((s, q) => s + q.y, 0) / o.length);
  const front = input.front ?? [...beside].sort((a, b) => b.width - a.width || nearest(c, a.points) - nearest(c, b.points))[0];
  if (!front) return null;
  const f = frontOf(block, front.points, front.points[0]!, input.straight);
  const world = (x: number, y: number) => pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y);
  const local = (q: Pt) => pt((q.x - f.a.x) * f.u.x + (q.y - f.a.y) * f.u.y, (q.x - f.a.x) * f.n.x + (q.y - f.a.y) * f.n.y);
  const rect = (x0: number, x1: number, y0: number, y1: number) => polygon([world(x0, y0), world(x1, y0), world(x1, y1), world(x0, y1)]);
  const flat = o.map(local), near = Math.min(...flat.map((q) => q.x)), far = Math.max(...flat.map((q) => q.x)), deep = Math.max(...flat.map((q) => q.y));
  const street = (x0: number, x1: number, y0: number, y1: number) => { const q = [world(x0, y0), world(x1, y1)] as const; return beside.some((s) => on(s, mid(q[0], q[1]))); };

  // Which sides are on a street: the back at its middle, the ends at each lane.
  const spanAt = (y0: number, y1: number, land: readonly Polygon[]): Span[] => {
    // Every x where the whole band is on the land.
    // A hair inside the band, so a line the band stands exactly on does not count as off the land.
    const off = difference([rect(near - 1, far + 1, y0 + HAIR, y1 - HAIR)], land).map((q) => { const xs = q.outer.map((v) => local(v).x); return { a: Math.min(...xs), b: Math.max(...xs) }; });
    return cut({ a: near - 1, b: far + 1 }, off);
  };
  const longest = (s: readonly Span[]) => [...s].sort((a, b) => b.b - b.a - (a.b - a.a))[0];
  const across = longest(spanAt(p['setback.front'], p['setback.front'] + p[`depth.${form === 'backToBackTownhouse' ? 'condoTownhouse' : form}`], [block]));
  if (!across) return null;
  const centre = (across.a + across.b) / 2, column = intersection([rect(centre - 0.5, centre + 0.5, -5, deep + 5)], [block]);
  const depth = Math.max(...column.flatMap((q) => q.outer.map((v) => local(v).y)), 0);
  const rearStreet = street(centre, centre, depth, depth);
  const keep = rearStreet ? p['setback.front'] : p['setback.rear'], waste = input.waste, sharing = !!waste && (form === 'stackedTownhouse' || !!input.mix);
  const s = (sharing ? stack(depth, form, p, keep, rearStreet, Math.max(p.strip, behindLane(waste!, p) + waste!.value['stage.depth'])) ?? stack(depth, form, p, keep, rearStreet, Math.max(p.strip, behindLane(waste!, p))) : null) ?? stack(depth, form, p, keep, rearStreet);
  if (!s) return null;

  // The sidewalk is on the street side of each lane; `lane` is the two together.
  const walk = p['width.laneWalk'], lane = p['width.lane'] + walk, half = p['width.lane'] / 2, mid0 = walk + half, end = p['distance.end'];
  const laneSpan = s.lanes.map((y) => longest(spanAt(y, y + lane, [block])));
  const open = s.lanes.map((y, i) => { const l = laneSpan[i]; return l ? { a: street(l.a, l.a, y + mid0, y + mid0), b: street(l.b, l.b, y + mid0, y + mid0) } : { a: false, b: false }; });
  // A drive from the front where a lane has no side street, or runs too far from the one it has.
  const needs = s.lanes.some((_, i) => { const l = laneSpan[i], q = open[i]!; return !l || (!q.a && !q.b) || (q.a !== q.b && l.b - l.a > p['length.deadEnd']); });
  const driveEnd = s.lanes[s.lanes.length - 1]! + lane;
  const truck = waste ? truckOf(waste) : null, R = truck ? Math.max(cornerRadius(truck, p['width.lane']), input.corner ?? 0) : 0;
  const middle: Drive = { a: centre - half, b: centre + half, side: 'a' }, drives: Drive[] = [];
  if (!waste) { if (needs) drives.push(middle); } else {
    // A truck may not back out of a lane, so each end no side street opens gets a drive, and the lanes make a loop. Where
    // homes share bins the truck needs only one long straight drive to them, and turns in the lanes either side of it.
    const openA = open.every((q) => q.a), openB = open.every((q) => q.b), whole = longest(spanAt(p['setback.front'], driveEnd, [block])), room = whole ? whole.b - whole.a : 0;
    const left: Drive | undefined = whole && { a: whole.a + p.strip, b: whole.a + p.strip + p['width.lane'], side: 'b' }, right: Drive | undefined = whole && { a: whole.b - p.strip - p['width.lane'], b: whole.b - p.strip, side: 'a' };
    // A row of the fewest homes has to fit between the two, and the truck has to get round.
    const loops = room >= 2 * (p.strip + p['width.lane']) + Math.max(2 * R, 2 * end + p['units.rowMin'] * p['width.condoTownhouse']), arms = room / 2 >= truck!.radius + truck!.length / 2 + 1;
    if (ask === 'ends' && left && right && loops) drives.push(left, right);
    else if (openA && openB) { if (sharing) drives.push(middle); }
    else if (openA && right && room > 2 * p['width.lane'] + p.strip) drives.push(right);
    else if (openB && left && room > 2 * p['width.lane'] + p.strip) drives.push(left);
    else if (left && right && loops && !(form === 'stackedTownhouse' && arms)) drives.push(left, right);
    else drives.push(middle);
  }
  const drive = drives.includes(middle) ? middle : null, firstDrive = drives[0], lastDrive = drives[drives.length - 1];

  // Homes keep clear of the lot lines: more beside a street than beside a neighbour.
  const sides = o.flatMap((a, i) => { const b = o[(i + 1) % o.length]!; return beside.some((r) => r !== front && on(r, mid(a, b))) ? [[a, b] as const] : []; });
  const strips = sides.map(([a, b]) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = ((b.y - a.y) / l) * p['setback.corner'], ny = (-(b.x - a.x) / l) * p['setback.corner']; return polygon([pt(a.x + nx, a.y + ny), pt(b.x + nx, b.y + ny), pt(b.x - nx, b.y - ny), pt(a.x - nx, a.y - ny)]); });
  const inset = offset([block], -end);
  const buildable = strips.length && !rearStreet ? difference(inset, strips) : inset;

  const mix = form === 'condoTownhouse' ? input.mix : undefined, sw = p['stall.width'], sl = p['stall.length'];
  const w = p[`width.${form}`], perWidth = form === 'stackedTownhouse' ? p['homes.stackedTownhouse'] : 1;
  // The rows the bay comes out of: those facing the first green, one then the other, so it opens to one larger green.
  const common = s.bands.length > 1 ? 1 : 0, second = s.bands[2] && form !== 'backToBackTownhouse' ? 2 : s.bands[2]?.double ? 2 : common;
  /** A path between two buildings of a row, from the street or the green in front to the walk on the lane behind. */
  const way = (band: Band, i: number, x: number, greens: Stack['greens']): Box => {
    const ys = band.lanes.map((l) => s.lanes[l]!), ends = [band.y, band.y + band.depth, ...ys, ...ys.map((y) => y + walk), ...(i === 0 ? [f.lead - 1] : [])];
    for (const g of greens) if (g.y1 < depth - 1 && (Math.abs(g.y1 - band.y) < HAIR || Math.abs(g.y0 - band.y - band.depth) < HAIR)) ends.push((g.y0 + g.y1) / 2);
    if (rearStreet && i === s.bands.length - 1) ends.push(deep + 1);
    return { x0: x - p['width.path'] / 2, x1: x + p['width.path'] / 2, y0: Math.min(...ends), y1: Math.max(...ends) };
  };
  /** Where the front lot line is at x: the front may lean or bend. */
  const frontAt = (x: number) => { const hit = intersection([rect(x - 0.05, x + 0.05, f.lead - 1, deep + 1)], [block]); return Math.min(...hit.flatMap((q) => q.outer.map((v) => local(v).y))); };
  // A row in the middle of a deep green, with a walkway on each side of it. Stacked homes have an entrance on each side.
  const G = mix || form === 'backToBackTownhouse' ? undefined : s.greens.find((g) => g.y1 < depth - 1 && g.y1 - g.y0 >= 2 * p['distance.walkway'] + p[`depth.${form}`] - FITS);
  const midRow: Band | null = G ? { y: (G.y0 + G.y1 - p[`depth.${form}`]) / 2, depth: p[`depth.${form}`], lanes: [], double: false, yard: 0 } : null;
  /** `wide`: how many homes side by side the row in the green may hold. */
  const build = (bays: ReadonlyMap<number, Span>, wide = 0, under = !!input.underground) => {
    const greens = wide && midRow ? s.greens.flatMap((g) => (g === G ? [{ y0: g.y0, y1: midRow.y }, { y0: midRow.y + midRow.depth, y1: g.y1 }] : [g])) : s.greens;
    const rows: TownhouseRow[] = [], pads: Polygon[] = [], pads0: { x: number; pad: Box; curb: number; up: boolean; face: number; deep: number; street?: true }[] = [], gaps: Box[] = [], fronts: Polygon[] = [];
    const pw = p['width.path'];
    const taken: Span[][] = s.lanes.map(() => []);
    const lanePart: (Span | null)[] = s.lanes.map(() => null);
    /** The buildings of one run of a band, end to end. */
    const emit = (i: number, x: Span, list: readonly { m: number; uw: number; form?: RowForm }[]) => {
      const band = i < 0 ? midRow! : s.bands[i]!, first = i >= 0 && !band.double && s.lanes[band.lanes[0]!]! > band.y, onLane = band.yard > 0 && !rearStreet;
      // Start at the end nearest the drive, so what is left over is at the lot line.
      const total = list.reduce((t, b) => t + b.m * b.uw, 0) + (list.length - 1) * end;
      let at = drive && x.a < centre ? x.b - total : x.a;
      list.forEach(({ m, uw, form: kind }, j) => {
        // A shallower building keeps the line of front doors; its driveways are that much longer.
        const deepRow = kind ? p[`depth.${kind}`] : band.depth, y0 = first ? band.y : band.y + band.depth - deepRow, y1 = y0 + deepRow;
        const half = deepRow / (band.double ? 2 : 1), units = Array.from({ length: m * (band.double ? 2 : 1) }, (_, k) => { const q = k % m, y = y0 + (k >= m ? half : 0); return rect(at + q * uw, at + (q + 1) * uw, y, y + half); });
        // Doors face the street or the green; a row with private yards behind it has them on the lane, beside the garage.
        const faces = band.double || (i < 0 && form === 'stackedTownhouse') ? [-1, 1] : [first || onLane ? -1 : 1];
        const doors = units.slice(0, m).flatMap((_, q) => faces.map((k) => { const x = at + (q + 0.5) * uw, y = k < 0 ? y0 : y1; return { at: world(x, y), out: pt(f.n.x * k, f.n.y * k) }; }));
        // A walk from each door to the street or to the path along the green; a door on a lane opens to the driveway.
        for (const k of faces) {
          const y = k < 0 ? band.y : band.y + band.depth, g = greens.find((q) => Math.abs((k < 0 ? q.y1 : q.y0) - y) < HAIR && q.y1 < depth - 1);
          const to = k < 0 && i === 0 ? f.lead - 1 : g ? (g.y0 + g.y1) / 2 : k > 0 && rearStreet && i === s.bands.length - 1 ? deep + 1 : null;
          if (to !== null) for (let q = 0; q < m; q++) { const x = at + (q + 0.5) * uw; fronts.push(rect(x - pw / 2, x + pw / 2, Math.min(y, to), Math.max(y, to))); }
        }
        rows.push({ polygon: rect(at, at + m * uw, y0, y1), units, homes: m * (band.double ? 2 : kind ? perForm(kind, p) : perWidth), street: i === 0, ...(band.drives ? { drives: true as const } : {}), ...(band.double ? {} : { form: kind ?? (form === 'stackedTownhouse' ? form : 'condoTownhouse') }), ...(band.double ? { backToBack: true } : {}), ...(i < 0 ? { walkway: true } : {}), doors });
        const perHome = (kind ?? form) !== 'stackedTownhouse';
        for (const li of band.lanes) {
          const ly = s.lanes[li]!, above = ly > band.y, a0 = above ? y1 : ly + lane, a1 = above ? ly : y0;
          for (let q = 0; q < m; q++) { const cx = at + (q + 0.5) * uw; pads.push(rect(cx - p['width.driveway'] / 2, cx + p['width.driveway'] / 2, a0, a1)); if (perHome) pads0.push({ x: cx, pad: { x0: cx - p['width.driveway'] / 2, x1: cx + p['width.driveway'] / 2, y0: a0, y1: a1 }, curb: above ? a1 : a0, up: !above, face: above ? a0 : a1, deep: half }); }
          taken[li]!.push({ a: at, b: at + m * uw, ...{ above } } as Span & { above: boolean });
          const was = lanePart[li];
          lanePart[li] = { a: Math.min(was?.a ?? Infinity, at), b: Math.max(was?.b ?? -Infinity, at + m * uw) };
        }
        if (band.drives) for (let q = 0; q < m; q++) { const cx = at + (q + 0.5) * uw; pads.push(rect(cx - p['width.driveway'] / 2, cx + p['width.driveway'] / 2, f.lead - 1, band.y)); if (perHome) pads0.push({ x: cx, pad: { x0: cx - p['width.driveway'] / 2, x1: cx + p['width.driveway'] / 2, y0: 0, y1: band.y }, curb: 0, up: true, face: band.y, deep: half, street: true }); }
        at += m * uw;
        if (j < list.length - 1) { gaps.push(way(band, i, at + end / 2, greens)); at += end; }
      });
    };
    const runs: Run[] = [];
    s.bands.forEach((band, i) => {
      const block0 = [...drives.map((d) => ({ a: d.a - end, b: d.b + end })), ...(bays.has(i) ? [bays.get(i)!] : [])];
      const spans = spanAt(band.y, band.y + band.depth, buildable).flatMap((x) => cut(x, block0));
      // A rear yard has to be there behind the row.
      const held = band.yard ? spans.flatMap((x) => { const ok = spanAt(band.y, band.y + band.depth + band.yard - 0.01, [block]); return ok.map((k) => ({ a: Math.max(k.a, x.a), b: Math.min(k.b, x.b) })).filter((k) => k.b > k.a); }) : spans;
      const uw = band.double || form !== 'backToBackTownhouse' ? w : p['width.condoTownhouse'];
      const most = Math.min(p['units.row'], Math.floor((p['length.row'] + 1e-6) / uw));
      for (const x of held) {
        if (mix) { const forms = buildingsIn(x, p); if (forms) runs.push({ i, x, k: forms }); continue; }
        let k = 1, n = 0;
        for (; k < 50; k++) { n = Math.floor((x.b - x.a - (k - 1) * end + FITS) / uw); if (n <= k * most) break; }
        if (n < p['units.rowMin']) continue;
        let given = 0;
        emit(i, x, Array.from({ length: k }, (_, j) => { const m = Math.round(((j + 1) * n) / k) - given; given += m; return { m, uw }; }));
      }
    });
    if (mix) for (const r of chooseForms(runs, mix, p)) emit(r.i, r.x, r.buildings);
    if (!rows.length) return null;
    const onLanes = rows.reduce((t, r) => t + r.homes, 0);
    if (wide && midRow) {
      const most = mostIn(form as RowForm, p), deepStall = under ? 0 : sl, beside: Span[] = drives.map((d) => ({ a: d.a - end - (d.side === 'a' ? walk : 0) - deepStall, b: d.b + end + (d.side === 'b' ? walk : 0) + deepStall }));
      let left = wide;
      for (const x of spanAt(midRow.y, midRow.y + midRow.depth, buildable).flatMap((q) => cut(q, beside)).sort((q, r) => r.b - r.a - (q.b - q.a))) {
        let k = 1, n = 0;
        for (; k < 50; k++) { n = Math.min(left, Math.floor((x.b - x.a - (k - 1) * end + FITS) / w)); if (n <= k * most) break; }
        if (n < p['units.rowMin']) continue;
        let given = 0;
        emit(-1, x, Array.from({ length: k }, (_, j) => { const m = Math.round(((j + 1) * n) / k) - given; given += m; return { m, uw: w }; }));
        left -= n;
      }
    }
    const homes = rows.reduce((t, r) => t + r.homes, 0), walkway = homes - onLanes, shared = Math.ceil(walkway * p['parking.shared'] - 1e-9);
    // Lanes reach the homes on them, the drive, and any side street.
    const lanes = s.lanes.flatMap((y, i) => {
      const l = laneSpan[i], part = lanePart[i];
      if (!l) return [];
      let a = part?.a ?? Infinity, b = part?.b ?? -Infinity;
      for (const d of drives) { a = Math.min(a, d.a); b = Math.max(b, d.b); }
      for (const [k, bay] of bays) if (s.bands[k]!.lanes.includes(i)) { a = Math.min(a, bay.a); b = Math.max(b, bay.b); }
      if (!(b > a)) return [];
      if (open[i]!.a) a = l.a - 5; else a = Math.max(a, l.a);
      if (open[i]!.b) b = l.b + 5; else b = Math.min(b, l.b);
      return [{ i, y, a, b }];
    });
    const visiting = Math.ceil(homes * p.visitor - 1e-9), needed = visiting + (under ? 0 : shared), stalls: Polygon[] = [], stallBoxes: Box[] = [];
    // Visitor spaces in any stretch of lane with no home on it, the shared bay first.
    const places = lanes.flatMap(({ i, y, a, b }) => [true, false].flatMap((above) => {
      // On the side with the walk the spaces stand against the lane and the walk goes round behind them, so no car backs over it.
      const y0 = above ? y + walk - sl : y + lane, y1 = y0 + sl, turn = above ? walk : 0;
      const homesHere = (taken[i] as (Span & { above: boolean })[]).filter((t) => t.above === above).map((t) => ({ a: t.a - (waste ? 1.5 : 1), b: t.b + (waste ? 1.5 : 1) }));
      const keep = [...homesHere, ...drives.map((d) => ({ a: d.a - Math.max(walk, 1.5, R), b: d.b + Math.max(1.5, R) }))];
      return spanAt(y0 - turn, y1, offset([block], -1.5)).flatMap((x) => cut({ a: Math.max(x.a, a + (open[i]!.a ? 8 : 0)), b: Math.min(x.b, b - (open[i]!.b ? 8 : 0)) }, keep)).map((x) => ({ a: x.a + turn, b: x.b - turn })).filter((x) => x.b - x.a >= 2 * sw).map((x) => ({ ...x, y0, y1, above, inBay: [...bays].some(([k, bay]) => s.bands[k]!.lanes.includes(i) && x.b > bay.a && x.a < bay.b) }));
    })).sort((x, y) => Number(y.inBay) - Number(x.inBay) || y.b - y.a - (x.b - x.a));
    const open1: (Box & { run?: string; back?: 'x0' | 'y0' | 'x1' })[] = places.flatMap((x, i) => Array.from({ length: Math.floor((x.b - x.a) / sw + 1e-6) }, (_, k) => ({ x0: x.a + k * sw, x1: x.a + (k + 1) * sw, y0: x.y0, y1: x.y1, ...(x.above ? { run: `l${i}`, back: 'y0' as const } : {}) })));
    // Shared spaces also stand along each drive where it crosses the green, clear of the paths, with the walk round behind them.
    if (wide && drives.length && G && !under) {
      const gone = greens.filter((g) => g.y0 >= G.y0 - HAIR && g.y1 <= G.y1 + HAIR).map((g) => ({ a: (g.y0 + g.y1) / 2 - pw / 2 - 0.5, b: (g.y0 + g.y1) / 2 + pw / 2 + 0.5 }));
      const cols = drives.flatMap((d) => { return [{ x0: d.b, x1: d.b + sl, back: d.side === 'b' ? 'x1' as const : undefined }, { x0: d.a - sl, x1: d.a, back: d.side === 'a' ? 'x0' as const : undefined }]; });
      for (const c of cols) for (const g of cut({ a: G.y0 + 1 + (c.back ? walk : 0), b: G.y1 - 1 - (c.back ? walk : 0) }, gone)) if (g.b - g.a >= 2 * sw) for (let y = g.a; y + sw <= g.b + 1e-6; y += sw) {
        const q = { x0: c.x0, x1: c.x1, y0: y, y1: y + sw, ...(c.back ? { back: c.back, run: `d${c.x0},${g.a}` } : {}) }, here = [rect(q.x0 - (c.back === 'x0' ? walk : 0), q.x1 + (c.back === 'x1' ? walk : 0), q.y0, q.y1)];
        if (totalArea(intersection(here, [...fronts, ...gaps.map((v) => rect(v.x0, v.x1, v.y0, v.y1))])) < 1e-3 && totalArea(difference(here, [block])) < 1e-3) open1.push(q);
      }
    }
    const space = open1.length, below = under && walkway ? Math.min(Math.max(0, visiting - space), Math.ceil(walkway * p.visitor)) : 0;
    const runs1 = new Map<string, Box & { back: 'x0' | 'y0' | 'x1' }>();
    for (const q of open1.slice(0, needed)) {
      stalls.push(rect(q.x0, q.x1, q.y0, q.y1)); stallBoxes.push(q);
      if (!q.run || !q.back) continue;
      const was = runs1.get(q.run);
      runs1.set(q.run, { x0: Math.min(was?.x0 ?? q.x0, q.x0), x1: Math.max(was?.x1 ?? q.x1, q.x1), y0: Math.min(was?.y0 ?? q.y0, q.y0), y1: Math.max(was?.y1 ?? q.y1, q.y1), back: q.back });
    }
    // The walk round behind each run of spaces: past both ends of it and along the back.
    const behind = [...runs1.values()].map((q): Box => (q.back === 'y0' ? { x0: q.x0 - walk, x1: q.x1 + walk, y0: q.y0 - walk, y1: q.y1 } : { x0: q.x0 - (q.back === 'x0' ? walk : 0), x1: q.x1 + (q.back === 'x1' ? walk : 0), y0: q.y0 - walk, y1: q.y1 + walk }));
    // Where a lane meets a drive, the curb is rounded for the truck and the walk follows the curb round.
    const corners = R ? lanes.flatMap((l) => drives.flatMap((d) => [{ x: d.a, dx: -1, on: l.a < d.a - R }, { x: d.b, dx: 1, on: l.b > d.b + R }].filter((q) => q.on).flatMap((q) => [{ ...q, y: l.y + walk, dy: -1 }, ...(l.y + lane < driveEnd - 1 ? [{ ...q, y: l.y + lane, dy: 1 }] : [])]))) : [];
    const arc = (q: (typeof corners)[number], r: number) => Array.from({ length: 13 }, (_, k) => { const t = (k / 12) * (Math.PI / 2); return world(q.x + q.dx * (R - r * Math.sin(t)), q.y + q.dy * (R - r * Math.cos(t))); });
    const curbs = corners.map((q) => polygon([world(q.x, q.y), ...arc(q, R)])), rounds = corners.map((q) => polygon([...arc(q, R), ...arc(q, R - walk).reverse()]));
    // A set-out spot for each home beside its driveway, on the side with room for it.
    const homeBins: HomeBins[] = [], setouts: Polygon[] = [], enclosures: Enclosure[] = [];
    const meets = (u: Box, v: Box) => u.x0 < v.x1 - HAIR && v.x0 < u.x1 - HAIR && u.y0 < v.y1 - HAIR && v.y0 < u.y1 - HAIR;
    if (waste) {
      const w1 = waste.value['home.setout.length'], w2 = waste.value['home.setout.width'], hard = [...pads0.map((q) => q.pad), ...stallBoxes, ...behind];
      const rounded = (b: Box) => corners.some((q) => { const u = [(b.x0 - q.x) * q.dx, (b.x1 - q.x) * q.dx], v = [(b.y0 - q.y) * q.dy, (b.y1 - q.y) * q.dy]; const x = Math.min(...u), y = Math.min(...v); return Math.max(...u) > HAIR && Math.max(...v) > HAIR && x < R && y < R && Math.hypot(R - x, R - y) > R - walk; });
      const free = (b: Box) => !hard.some((q) => meets(q, b)) && !rounded(b) && totalArea(difference([rect(b.x0, b.x1, b.y0, b.y1)], [block])) < 1e-6;
      const choices = pads0.map((h) => {
        const away = [...drives].sort((p1, p2) => Math.abs(p1.a - h.x) - Math.abs(p2.a - h.x))[0], first = away && away.a > h.x ? -1 : 1, side = p['width.driveway'] / 2;
        const spots = [[w1, w2], [w2, w1]].flatMap(([long, deepTo]) => [first, -first].map((k): Box => ({ x0: k > 0 ? h.x + side : h.x - side - long!, x1: k > 0 ? h.x + side + long! : h.x - side, y0: h.up ? h.curb : h.curb - deepTo!, y1: h.up ? h.curb + deepTo! : h.curb })));
        return { h, open: spots.filter(free) };
      });
      // A home with no place left moves the neighbour that took it to another of its own, where it has one.
      const spot: (Box | null)[] = choices.map(() => null);
      const place = (i: number, seen: Set<number>): boolean => {
        seen.add(i);
        const tries = choices[i]!.open.map((b) => ({ b, by: spot.flatMap((q, k) => (q && k !== i && meets(q, b) ? [k] : [])) })).sort((u, v) => u.by.length - v.by.length);
        for (const { b, by } of tries) {
          if (!by.length) { spot[i] = b; return true; }
          const k = by[0]!, was = spot[k]!;
          if (by.length > 1 || seen.has(k)) continue;
          spot[i] = b; spot[k] = null;
          // Each place of the home without one is tried afresh; the neighbours it moves are each moved once.
          if (place(k, seen.size === 1 ? new Set(seen) : seen)) return true;
          spot[i] = null; spot[k] = was;
        }
        return false;
      };
      choices.forEach((_, i) => place(i, new Set()));
      for (const [i, { h }] of choices.entries()) {
        const at = spot[i]!;
        if (at) setouts.push(rect(at.x0, at.x1, at.y0, at.y1));
        // Storage is at the back of the garage, past the car.
        const s1 = waste.value['home.storage.length'], s2 = waste.value['home.storage.width'], fitsIn = p['depth.driveway'] + s2 <= h.deep && s1 <= p['width.driveway'], y0 = h.up ? h.face + p['depth.driveway'] : h.face - p['depth.driveway'] - s2;
        homeBins.push({ storage: fitsIn ? rect(h.x - s1 / 2, h.x + s1 / 2, y0, y0 + s2) : null, setout: at && setouts[setouts.length - 1]!, at: at && world((at.x0 + at.x1) / 2, (at.y0 + at.y1) / 2), ...(h.street ? { street: true as const } : {}) });
      }
      // Shared bins at the end of a drive, so the drive is the straight way up to them.
      const sharedHomes = rows.reduce((t, r) => t + (r.form === 'stackedTownhouse' ? r.homes : 0), 0), bins = binsFor(sharedHomes, waste), each = waste.value['enclosure.bins'], v = waste.value;
      const from = [...drives].sort((p1, p2) => Math.abs(p1.a - centre) - Math.abs(p2.a - centre));
      // Drives farther apart than the walk to the bins may be each have their own.
      const spots = sharedHomes && drives.length > 1 && lastDrive!.a - firstDrive!.b + driveEnd > v['walk.most'] ? drives.length : 1, cartsEach = Math.ceil(bins.carts / spots);
      let left = bins.lifted > 0 ? Math.max(bins.lifted, each * spots) : 0, carts = cartsEach;
      for (const d of from) {
        if (left <= 0) break;
        // Carts stand in what a second bin leaves free, else in a bay beside the bins.
        const n = Math.min(left, each), bw = v['enclosure.width'] / each, deepTo = v['enclosure.depth'], free = (each - n) * bw * deepTo, extra = Math.max(0, Math.ceil((carts * CART - free) / deepTo / 0.1) * 0.1), wide = v['enclosure.width'] + extra, m = (d.a + d.b) / 2, x0 = m - v['enclosure.width'] / 2, h = deepTo + v['enclosure.bulky'], stops = Math.min(from.length, Math.ceil(left / each) + enclosures.length);
        if (extra > end) continue;
        // Containers wait between the truck and the gates: the full room, else what one container takes, else none.
        const wait = stageDepth(waste, sharedHomes, Math.max(bins.lifted, 1), stops, v['enclosure.width']), clear = (s: number) => { const all = rect(x0, x0 + wide, driveEnd, driveEnd + s + h); return totalArea(difference([all], [block])) < 1e-6 && !rows.some((r) => totalArea(intersection([r.polygon], [all])) > 1e-6); };
        const stage = [wait, Math.min(wait, v['stage.depth']), 0].find(clear);
        if (stage === undefined) continue;
        const y0 = driveEnd + stage, y1 = y0 + h, pad = rect(x0, x0 + wide, y0, y1);
        enclosures.push({ pad, stage: stage ? rect(x0, x0 + wide, driveEnd, y0) : null, bulky: rect(x0, x0 + wide, y0 + deepTo, y1), bins: Array.from({ length: n }, (_, k) => { const c = x0 + (k + 0.5) * bw; return rect(c - BIN.width / 2, c + BIN.width / 2, y0 + (deepTo - BIN.depth) / 2, y0 + (deepTo + BIN.depth) / 2); }), approach: rect(x0, x0 + v['enclosure.width'], driveEnd - v['approach.length'], driveEnd), face: world(m, driveEnd), heading: f.n });
        left -= n; carts = enclosures.length < spots ? cartsEach : 0;
      }
    }
    const paved = intersection(union([...lanes.map((l) => rect(l.a, l.b, l.y + walk, l.y + lane)), ...drives.map((d) => rect(d.a, d.b, f.lead - 1, driveEnd)), ...curbs, ...difference(pads, rounds), ...stalls, ...setouts, ...enclosures.flatMap((e) => (e.stage ? [e.pad, e.stage] : [e.pad]))]), [block]);
    const bodies = rows.map((r) => r.polygon);
    // The shared green: between facing fronts and behind the visitor spaces, not the private yards at the back.
    const inner = greens.filter((g) => g.y1 < depth - 1), pad = p['depth.driveway'], last = s.bands[s.bands.length - 1]!;
    const zone = [
      ...inner.map((g) => rect(near - 1, far + 1, g.y0, g.y1)),
      ...(wide && G ? [rect(near - 1, far + 1, G.y0, G.y1)] : []),
      ...[...bays].map(([k, bay]) => { const at = s.bands[k]!; return rect(bay.a, bay.b, at.y - (at.double || k === common ? pad : 0), at.double || k !== common ? at.y + at.depth + pad : inner.length ? at.y + at.depth : depth); }),
      // Land past the private yards of the last row is shared, where it is deep enough to use.
      ...(s.lanes[s.lanes.length - 1]! < last.y && depth - last.y - last.depth - keep > pad ? [rect(near - 1, far + 1, last.y + last.depth + keep, deep + 1)] : []),
      ...(s.bands.length === 1 ? greens.map((g) => rect(near - 1, far + 1, g.y0, g.y1)) : []),
    ];
    // The path along a green stops at the drives, or goes on to the homes past them.
    const outerX = (r: TownhouseRow) => local(centroid(r.polygon.outer)).x;
    const paths = [...behind.map((q) => rect(q.x0, q.x1, q.y0, q.y1)), ...gaps.map((q) => rect(q.x0, q.x1, q.y0, q.y1)), ...fronts, ...lanes.map((l) => rect(l.a, l.b, l.y, l.y + walk)), ...drives.map((d) => (d.side === 'a' ? rect(d.a - walk, d.a, f.lead - 1, driveEnd) : rect(d.b, d.b + walk, f.lead - 1, driveEnd))), ...rounds, ...inner.map((g) => rect(drives.length > 1 && !rows.some((r) => outerX(r) < firstDrive!.a) ? firstDrive!.a : near - 1, drives.length > 1 && !rows.some((r) => outerX(r) > lastDrive!.b) ? lastDrive!.b : far + 1, (g.y0 + g.y1) / 2 - p['width.path'] / 2, (g.y0 + g.y1) / 2 + p['width.path'] / 2))];
    const walkways = difference(intersection(paths, [block]), [...bodies, ...paved]);
    // Where a path crosses a lane, or the walk on a lane crosses the drive, the crossing is marked on the paving.
    const over = (x0: number, x1: number, y0: number, y1: number, along: boolean): Crossing[] => {
      const polygon = rect(x0, x1, y0, y1);
      if (totalArea(intersection([polygon], [block])) < 0.98 * polygonArea(polygon)) return [];
      return [{ polygon, from: along ? world(x0, (y0 + y1) / 2) : world((x0 + x1) / 2, y0), to: along ? world(x1, (y0 + y1) / 2) : world((x0 + x1) / 2, y1), width: along ? y1 - y0 : x1 - x0 }];
    };
    const crossings = lanes.flatMap((l) => [
      ...gaps.filter((q) => q.y0 < l.y + walk && q.y1 > l.y + lane && q.x0 > l.a && q.x1 < l.b).flatMap((q) => over(q.x0, q.x1, l.y + walk, l.y + lane, false)),
      ...drives.flatMap((d) => { const x = d.side === 'a' ? d.a - R - walk : d.b + R; return [...(l.y + lane < driveEnd - 1 ? over(x, x + walk, l.y + walk, l.y + lane, false) : []), ...(l.b > d.b + 1 && l.a < d.a ? over(d.a, d.b, R ? l.y + walk - R - walk : l.y, R ? l.y + walk - R : l.y + walk, true) : [])]; }),
    ]);
    // The path along a green goes on across the drive.
    for (const d of drives) for (const g of greens) if (g.y1 < depth - 1 && g.y1 < driveEnd) crossings.push(...over(d.a, d.b, (g.y0 + g.y1) / 2 - pw / 2, (g.y0 + g.y1) / 2 + pw / 2, true));
    const green = zone.length ? difference(intersection(union(zone), [block]), [...bodies, ...paved, ...walkways]) : [];
    const greenArea = totalArea(green);
    const dead = Math.max(0, ...lanes.map((l) => { const q = open[l.i]!, outs = [...(q.a ? [l.a] : []), ...(q.b ? [l.b] : []), ...drives.flatMap((d) => [d.a, d.b])]; return outs.length ? Math.max(q.a ? 0 : Math.min(...outs) - l.a, q.b ? 0 : l.b - Math.max(...outs)) : l.b - l.a; }));
    const across1 = (x: number, y0: number, y1: number) => ({ a: world(x, y0), b: world(x, y1) });
    const widths = [...lanes.map((l) => across1((l.a + l.b) / 2 + (l.b - l.a) * 0.3, l.y + walk, l.y + lane)), ...inner.map((g) => across1(centre + (across.b - across.a) * 0.3, g.y0, g.y1))];
    const roads = intersection(union([...lanes.map((l) => rect(l.a, l.b, l.y + walk, l.y + lane)), ...drives.map((d) => rect(d.a, d.b, f.lead - 1, driveEnd))]), [block]);
    return { rows, paved, roads, stalls, widths, walkways, crossings, green, homes, onLanes, space, visitors: Math.min(visiting, stalls.length) + below, needed: visiting, parked: stalls.length >= needed, ...(walkway ? { walks: { homes: walkway, spaces: shared, underground: under, visitors: below } } : {}), greenArea, greenNeeded: homes * p.amenity, dead, ...(waste ? { collection: { homes: homeBins, shared: rows.reduce((t, r) => t + (r.form === 'stackedTownhouse' ? r.homes : 0), 0), enclosures, pavement: intersection(union([...lanes.map((l) => rect(l.a, l.b, l.y + walk, l.y + lane)), ...drives.map((d) => rect(d.a, d.b, f.lead - 1, driveEnd)), ...curbs]), [block]), gates: [...drives.map((d) => ({ at: world((d.a + d.b) / 2, frontAt((d.a + d.b) / 2)), in: f.n })), ...lanes.flatMap((l) => { const y = l.y + mid0, q = open[l.i]!, sp = laneSpan[l.i]!; return [...(q.a ? [{ at: world(sp.a, y), in: f.u }] : []), ...(q.b ? [{ at: world(sp.b, y), in: pt(-f.u.x, -f.u.y) }] : [])]; })], turns: drive ? lanes.filter((l) => l.a < drive.a && l.b > drive.b).map((l) => ({ at: world(centre, l.y + mid0), along: f.u, head: waste.value['turn.head'], length: 2 * Math.min(centre - l.a, l.b - centre) })) : [], axis: f.u, width: p['width.lane'] } satisfies WasteRoom } : {}) };
  };

  // The bay grows a home at a time, from the drive or the middle, until the spaces and the green are there.
  let best = build(new Map()), held: ReadonlyMap<number, Span> = new Map();
  if (!best) return null;
  const short = (b: NonNullable<ReturnType<typeof build>>) => b.visitors < b.needed || b.greenArea < b.greenNeeded;
  const bay = (n: number): Span => (drive ? { a: drive.b, b: drive.b + end + n * w } : { a: centre - (n * w) / 2, b: centre + (n * w) / 2 });
  for (let n = 1; short(best) && n * w <= across.b - across.a; n++) {
    // Shared between the two rows once one has given up two homes or more.
    const split = second !== common && n > 3, open = split ? new Map([[common, bay(Math.ceil(n / 2))], [second, bay(Math.floor(n / 2))]]) : new Map([[common, bay(n)]]), next = build(open);
    if (!next) break;
    // Homes are not given up for nothing.
    if (next.visitors - next.needed > best.visitors - best.needed || next.greenArea > best.greenArea + 1 || next.homes >= best.homes) { best = next; held = open; }
  }
  /** The garage lies under the homes that park in it. Its ramp leaves a lane where the land is open, a walk's width from any home. */
  const dig = (b: NonNullable<ReturnType<typeof build>>) => {
    const bodies = b.rows.map((r) => r.polygon), mean = b.rows.reduce((t, r) => { const c = centroid(r.polygon.outer), k = polygonArea(r.polygon); return { x: t.x + c.x * k, y: t.y + c.y * k, k: t.k + k }; }, { x: 0, y: 0, k: 0 });
    const open = difference([block], [...offset(bodies, p['width.path']), ...b.paved, ...b.walkways]);
    return input.garage && b.walks ? planGarage({ block, streets: input.streets, frame: { a: f.a, u: f.u, n: f.n }, lanes: difference(b.roads, b.stalls), free: open, under: pt(mean.x / mean.k, mean.y / mean.k), spaces: b.walks.spaces + b.walks.visitors, params: input.garage }) : null;
  };
  const notes: string[] = [];
  let gain = 0;
  if (midRow) {
    const most = Math.floor((across.b - across.a) / w), per = perWidth * (p['parking.shared'] + p.visitor), base = best, full = build(held, most, true), fit = input.underground ? null : build(held, most);
    // Surface parking decides how long the row may be; underground parking lets it fill the green.
    let row = full;
    if (fit) for (let n = Math.min(Math.floor((fit.homes - fit.onLanes) / perWidth), Math.floor((fit.space - base.needed) / per + 1e-9)); ; n--) {
      row = n >= p['units.rowMin'] ? build(held, n) : null;
      if (!row || row.parked) break;
    }
    // A ramp needs a gap in a row: a home or two more than the bay has already, as few as will do.
    if (input.garage && input.underground && row && !dig(row)) search: for (let more = 1; more <= RAMP_GAP; more++) for (const k of new Set([second, common, ...s.bands.keys()])) {
      const was = held.get(k), wide = new Map(held).set(k, was ? { a: was.a, b: was.b + more * w } : bay(more)), next = build(wide, most, true);
      if (next?.walks && next.visitors >= next.needed && dig(next)) { row = next; break search; }
    }
    const good = (b: NonNullable<ReturnType<typeof build>>) => b.walks && b.greenArea >= Math.min(b.greenNeeded, base.greenArea);
    if (row && good(row)) best = row;
    const more = full && good(full) ? full.homes - best.homes : 0;
    if (!input.underground) gain = more;
    if (gain) notes.push(`Underground parking for the walkway row would add ${more} homes, with ${full!.walks!.spaces} resident spaces underground.`);
    if (best.walks?.underground) notes.push(`${best.walks.spaces} resident${best.walks.visitors ? ` and ${best.walks.visitors} visitor` : ''} spaces for the homes on the walkways are underground.`);
  }
  if (s.bands[0]!.drives) notes.push(`Homes on the street have driveways to it. On a busy road make the block at least ${Math.ceil(townhouseDepths(form, p, 3)[2]!)} m deep, so every driveway is on a lane.`);
  if (best.visitors < best.needed) notes.push(`${best.visitors} of ${best.needed} visitor spaces fit.`);
  if (best.greenArea < best.greenNeeded) notes.push(`Shared green is ${Math.round(best.greenArea)} m\u00b2 of ${Math.round(best.greenNeeded)} m\u00b2.`);
  if (best.dead > p['length.deadEnd']) notes.push(`A lane runs ${Math.round(best.dead)} m with one way out: a turnaround is needed past ${p['length.deadEnd']} m.`);
  if (form === 'backToBackTownhouse' && !best.rows.some((r) => r.backToBack)) notes.push(`The block is too shallow for a back-to-back building: it needs about ${Math.ceil(townhouseDepths(form, p, 1)[0]!)} m.`);
  const garage = input.garage && best.walks?.underground ? dig(best) : null;
  let yard = difference([block], [...best.rows.map((r) => r.polygon), ...best.paved, ...best.walkways, ...best.green]), green = best.green, parking = best.paved;
  if (garage) { const dug = [garage.ramp.open, ...(garage.ramp.drive ? [garage.ramp.drive] : [])]; yard = difference(yard, dug); green = difference(green, dug); parking = union([...parking, ...dug]); }
  else if (input.garage && best.walks?.underground) notes.push('There is no room for a garage ramp clear of the homes, walks and lanes.');
  return { rows: best.rows, parking, lanes: best.roads, ...(garage ? { garage } : {}), stalls: best.stalls, widths: best.widths, walkways: best.walkways, crossings: best.crossings, green, yard, homes: best.homes, visitors: best.visitors, visitorsNeeded: best.needed, ...(best.walks ? { shared: best.walks } : {}), ...(gain ? { moreUnderground: gain } : {}), greenArea: garage ? totalArea(green) : best.greenArea, greenNeeded: best.greenNeeded, deadEnd: best.dead, ...(best.collection ? { collection: best.collection } : {}), notes };
}

/** Area of the block no part of the plan accounts for, and area counted twice (m2): both are zero in a sound plan. */
export function townhouseFaults(block: Polygon, plan: TownhousePlan): { gap: number; overlap: number } {
  const all = [...plan.rows.map((r) => r.polygon), ...plan.parking, ...plan.walkways, ...plan.green, ...plan.yard];
  return { gap: totalArea(difference([block], all)), overlap: all.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(block) };
}
