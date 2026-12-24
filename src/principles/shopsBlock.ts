/**
 * The inside of a shops block (SPEC Phase 17): a corner shop, a strip of shops, or a small plaza.
 *
 * The first building stands at the street, from the junction outward, with its parking behind or, in a shallow block,
 * beside it. Where the floor asked for needs more, a second building at the back faces the same parking. The drive uses
 * a side street where there is one. Sizes, accessible spaces and islands
 * come from the zoning loaded, through the surface parking generator's rules. A planted strip keeps parking and buildings off the neighbours. The shop floor
 * never passes what the spaces drawn can serve; only a corner shop goes without parking.
 *
 * Every dimension comes from rulesets/plot-design-defaults/shops-block.json, with its source. Pure functions.
 */
import type { Crossing } from './blockWalks.ts';
import data from '../../rulesets/plot-design-defaults/shops-block.json' with { type: 'json' };
import { bufferLine, difference, intersection, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import type { RowStandards } from '../generators/parking/index.ts';
import { inFrame, type Box, type Frame } from './apartmentForm.ts';
import type { RampShape } from './garageRamp.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';
import { fillRows, spacesIn, type CellKind } from './parkingRows.ts';
import { cornerRadius } from './truckRoute.ts';
import { BIN, binsFor, stageDepth, truckOf, type Enclosure, type WasteRoom, type WasteRules } from './waste.ts';

export const SHOPS_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['setback.street', 'setback.houses', 'depth.building', 'width.unit', 'parking.floor', 'stall.width', 'stall.length', 'width.aisle', 'loading.width', 'loading.length', 'width.walk', 'corner.floor', 'length.building', 'width.passage'] as const;
export type ShopsParams = Record<(typeof KEYS)[number], number>;
export const shopsParams = (rules: LoadedRuleset = SHOPS_DEFAULTS): ShopsParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.shops.${k}`).value])) as ShopsParams;

export interface ShopsBuilding { polygon: Polygon; /** One for each shop unit. */ units: Polygon[]; /** True for the building at the street. */ street: boolean; /** The part of the ground floor with shops, where the building has homes above. */ front?: Polygon }

/** What the person sets for the parking of one block. Anything left out is Plot's to choose. */
export interface ParkingEdit {
  /** Parking spaces to draw, in place of the number the rate asks for. */
  spaces?: number;
  /** Where the parking is, seen from the street. */
  place?: 'behind' | 'beside';
  /** The street the drive comes from: the one the building fronts, or the side street. */
  drive?: 'front' | 'side';
  /** What gives way where trees and parking compete: planting comes first unless the person says parking. */
  favour?: 'parking';
  /** 'none' lays the block out without room for a collection truck. */
  truck?: 'none';
  /** Where an apartment building keeps its waste containers, whatever Plot would choose. */
  waste?: 'inside' | 'outside';
  /** Where residents park, or the homes on walkways in a townhouse block, whatever Plot would choose. */
  level?: 'surface' | 'underground';
  /** Where pickup and drop-off goes: a lay-by on the street, or on the site. */
  pickupAt?: 'street' | 'site';
  /** The shape of the ramp to an underground garage, whatever Plot would choose. */
  ramp?: RampShape;
  /** Gain in homes (%) at which Plot puts parking underground by itself. */
  uplift?: number;
  /** Pickup and drop-off spaces beside an apartment building, the accessible one included; 0 for none. */
  pickup?: number;
}

/** Planting the layout leaves room for before it counts spaces. */
export interface PlantingRoom {
  /** Island width, and the most spaces between two (0 for islands at row ends only). */
  island: number; every: number;
  /** Planted strip between parking and a street, and beside a side that is not a street (m). */
  street: number; houses: number;
  /** Lots with this many spaces take a strip this wide beside the walk through them. */
  throughSpaces: number; throughStrip: number;
  /** Waste enclosure, along the row (m). */
  waste: number;
  /** Shared outdoor space to keep beside the building at the street (m2), and the least width that counts (m). */
  green: number; greenWidth: number;
}

export interface ShopsPlan {
  /** The line of the front street, and each building as a rectangle on it. */
  frame: Frame; boxes: Box[];
  form: 'corner' | 'strip' | 'plaza';
  buildings: ShopsBuilding[];
  /** Aisles, drives, parking spaces and the loading space. */
  parking: Polygon[];
  /** The parking spaces, which are part of `parking`, accessible ones included. */
  stalls: Polygon[];
  /** The accessible spaces, in the row nearest the building, and the access aisles between them. */
  accessible: Polygon[];
  accessAisles: Polygon[];
  /** The loading space, which is part of `parking`. */
  loading: Polygon | null;
  walkways: Polygon[];
  /** Each bay of parking: an aisle with the rows that open on it. */
  bays: Polygon[];
  /** The waste enclosure, which is part of `parking`: a paved pad beside the loading space. */
  waste: Polygon | null;
  /** The middle of each planted island, where a tree goes. The islands are part of `yard`. */
  islandTrees: Pt[];
  /** The most spaces side by side without a break (count). */
  longestRun: number;
  /** Marked crossings of the aisles, which are part of `parking`. */
  crossings: Crossing[];
  /** The door of each shop, or the lobbies of each apartment building: one on the street, one to parking behind. */
  doors: { at: Pt; out: Pt; /** Into a shop, under homes. */ shop?: true }[];
  /** Room for waste collection, where waste rules were given. */
  collection?: WasteRoom;
  /** Loading spaces past the first, which are part of `parking`. */
  moreLoading?: Polygon[];
  /** Planted strips and other open land. */
  yard: Polygon[];
  /** Shop floor drawn (m2). */
  floor: number;
  /** Spaces the floor drawn needs at the rate. */
  spacesNeeded: number;
  /** Where the parking and the drive are, and whether there is a side street to use. */
  place: 'behind' | 'beside' | 'none';
  drive: 'front' | 'side' | 'none';
  sideStreet: boolean;
  /** What the layout does not meet, in plain words. */
  notes: string[];
  /** The person's settings that do not fit this block, in plain words. */
  editNotes: string[];
}

export interface ShopsInput {
  block: Polygon;
  streets: readonly BesideStreet[];
  /** Ways into the site: the building starts at the end of the front nearest one. */
  entries: readonly Pt[];
  /** Shop floor wanted (m2). */
  floor: number;
  params: ShopsParams;
  /** For apartment bars: the longest building, the distance between two, the distance from a building to the neighbours, and the ground floor with shops (m2). */
  bars?: { longest: number; apart: number; clear: number; shops: number };
  /** Parking sizes, accessible spaces and islands from the zoning loaded; the design defaults where left out. */
  parking?: RowStandards | null;
  /** The person's own settings for this block. */
  edit?: ParkingEdit;
  /** Plant the spaces past those the floor drawn needs, as where the rest of the parking is underground. */
  trim?: boolean;
  /** Ground a garage ramp takes: spaces and islands on it are left out before any others. */
  ramp?: readonly Polygon[];
  /** Room for planting; none is kept where left out. */
  room?: PlantingRoom | null;
  /** Room for a garage ramp off the last aisle, beside a building at the back (m). */
  slot?: number;
  /** The most of the floor a way through for trucks may take before the layout goes without one (share). A tenth where left out. */
  truckCost?: number;
  /** Leave room for a collection truck and shared bins; `homes` is what the bins serve besides shops. */
  waste?: { rules: WasteRules; homes: number; /** Containers are kept in the building, and the truck comes to a staging area beside it. */ inside?: boolean } | null;
  /** Least curb radius where aisles of a width meet, for a fire route (m). */
  corner?: (aisle: number) => number;
  /** The loading spaces the by-law asks for, largest first (m). One of the default size where left out. */
  loads?: readonly { length: number; width: number }[];
}

/** From the aisle to the middle of a truck standing in its bay beside the building (m): found with the turning check. */
const NOSE = 2.1;
/** The most of the shop floor or homes a way round for the truck may take before the layout goes without one (share). */
const TRUCK_COST = 0.1;
/** A corner of two aisles, and which way the land lies from it. */
interface Curb { x: number; y: number; dx: 1 | -1; dy: 1 | -1 }

/** Area of a box that lies inside a shape: the shape's rings cut to the box side by side, so a hole takes its own area off. */
export function boxOverlap(b: Box, rings: readonly (readonly Pt[])[]): number {
  let sum = 0;
  rings.forEach((ring, k) => {
    let r: readonly Pt[] = ring;
    for (const [axis, at, keep] of [['x', b.x0, 1], ['x', b.x1, -1], ['y', b.y0, 1], ['y', b.y1, -1]] as const) {
      const out: Pt[] = [];
      for (let i = 0; i < r.length; i++) {
        const p = r[i]!, q = r[(i + 1) % r.length]!, dp = (p[axis] - at) * keep, dq = (q[axis] - at) * keep;
        if (dp >= 0) out.push(p);
        if (dp >= 0 !== dq >= 0) { const t = dp / (dp - dq); out.push(pt(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t)); }
      }
      r = out;
    }
    let a = 0;
    for (let i = 0; i < r.length; i++) { const p = r[i]!, q = r[(i + 1) % r.length]!; a += (p.x - b.x0) * (q.y - b.y0) - (q.x - b.x0) * (p.y - b.y0); }
    sum += (k ? -1 : 1) * Math.abs(a) / 2;
  });
  return sum;
}

const middle = (o: readonly Pt[]) => pt(o.reduce((s, q) => s + q.x, 0) / o.length, o.reduce((s, q) => s + q.y, 0) / o.length);
/** The streets a block is on, with a side longer than `least`: the widest first, which is the one the building fronts. */
export function streetsOn(block: Polygon, streets: readonly BesideStreet[], least: number): BesideStreet[] {
  const o = block.outer, c = middle(o), sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! })).filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) > least);
  return streets.filter((t) => sides.some((s) => nearest(pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), t.points) < t.width / 2 + 1.5)).sort((a, b) => b.width - a.width || nearest(c, a.points) - nearest(c, b.points));
}

/** Lay a shops block out. Null where the block is on no street, or no building fits. */
export function shopsBlock({ block, streets, entries, floor, params: p, bars, parking: law, edit = {}, room: land = null, waste: collect = null, corner, loads, trim, ramp = [], slot = 0, truckCost = TRUCK_COST }: ShopsInput): ShopsPlan | null {
  const base = law ?? { width: p['stall.width'], length: p['stall.length'], aisle: p['width.aisle'], islandEvery: 0, islandWidth: 0, accessible: () => [] };
  const std = land ? { ...base, islandWidth: Math.max(base.islandWidth, land.island), islandEvery: Math.min(...[base.islandEvery, land.every].filter((n) => n > 0), Infinity) } : base;
  if (std.islandEvery === Infinity) std.islandEvery = 0;
  const o = block.outer, sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! }));
  const mid = (s: { a: Pt; b: Pt }) => pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), len = (s: { a: Pt; b: Pt }) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  const on = (s: { a: Pt; b: Pt }, t: BesideStreet) => nearest(mid(s), t.points) < t.width / 2 + 1.5;
  const c = middle(o), near = streetsOn(block, streets, std.aisle), front = near[0];
  if (!front) return null;
  const junction = [...entries].sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0] ?? front.points[0]!;
  const f = frontOf(block, front.points, junction);
  const at = (x: number, y: number) => pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y);
  const rect = (b: Box) => polygon([at(b.x0, b.y0), at(b.x1, b.y0), at(b.x1, b.y1), at(b.x0, b.y1)]);
  const local = o.map((q) => ({ x: (q.x - f.a.x) * f.u.x + (q.y - f.a.y) * f.u.y, y: (q.x - f.a.x) * f.n.x + (q.y - f.a.y) * f.n.y }));
  const minX = Math.min(...local.map((q) => q.x)), maxX = Math.max(...local.map((q) => q.x)), deep = Math.max(...local.map((q) => q.y));

  // The land buildings and parking may use: clear of the planted strips along streets and neighbours.
  const strip = land ? Math.max(p['setback.street'], land.street) : p['setback.street'], hedge = land ? Math.max(p['setback.houses'], land.houses) : p['setback.houses'];
  const clearOf = (d: number, side: number) => difference([block], sides.flatMap((s) => bufferLine([s.a, s.b], on(s, front) ? p['setback.street'] : streets.some((t) => on(s, t)) ? side : d))).sort((a, b) => polygonArea(b) - polygonArea(a))[0];
  const safe = clearOf(hedge, strip), open = bars ? clearOf(bars.clear, p['setback.street']) : safe;
  if (!safe || !open) return null;
  // Only rounding is forgiven (m2): a larger sliver over a leaning lot line is a setback short by centimetres.
  const rings = new Map<Polygon, Pt[][]>(), inBox = (b: Box, land: Polygon) => { let l = rings.get(land); if (!l) rings.set(land, (l = [land.outer, ...land.holes].map((r) => r.map((q) => inFrame(f, q))))); return boxOverlap(b, l); };
  const fits = (b: Box, land: Polygon) => inBox(b, land) > (b.x1 - b.x0) * (b.y1 - b.y0) - 3e-4;
  /** The widest stretch of the front clear from y0 to y1, or null. */
  const span = (y0: number, y1: number, least: number, on = safe, from = minX, to = maxX): { a: number; b: number } | null => {
    if (y1 > deep) return null;
    let a = from, b = to;
    while (b - a >= least) {
      if (fits({ x0: a, x1: b, y0, y1 }, on)) return { a, b };
      if (!fits({ x0: a, x1: a + least, y0, y1 }, on)) a += 0.5; else b -= 0.5;
    }
    return null;
  };
  // Shops with parking behind break for a way through to the street; elsewhere only a longest building splits them.
  const longest = bars?.longest ?? Infinity, apart = bars?.apart ?? p['width.passage'], broken = bars?.longest ?? p['length.building'];
  /** The most length of building a stretch holds, split where one would be too long. */
  const most = (room: number, longest = bars?.longest ?? Infinity) => { let m = Math.min(room, longest); for (let n = 2; n * p['width.unit'] + (n - 1) * apart <= room && n <= room / longest + 1; n++) m = Math.max(m, Math.min(n * longest, room - (n - 1) * apart)); return m; };
  const split = (x0: number, length: number, y0: number, y1: number, longest = bars?.longest ?? Infinity): Box[] => { const n = Math.max(1, Math.ceil(length / longest - 1e-9)), l = length / n; return Array.from({ length: n }, (_, i) => ({ x0: x0 + i * (l + apart), x1: x0 + i * (l + apart) + l, y0, y1 })); };

  const ys = p['setback.street'], walk = p['width.walk'], aisle = std.aisle, stall = std.length, unit = p['width.unit'], bay = 2 * stall + aisle;
  const D = Math.min(p['depth.building'], Math.max(unit, Math.sqrt(floor))), per = p['parking.floor'], given = edit.spaces;
  /** Floor the spaces can serve: no limit where the person sets the number. */
  const serves = (spaces: number) => (given === undefined ? spaces * per : Infinity);
  /** Is there a street at this end of the front, beside the parking? */
  const streetAt = (x: number, y: number) => near.some((t) => t !== front && nearest(at(x, y), t.points) < t.width / 2 + 6);

  interface Draft { place: ShopsPlan['place']; drive: ShopsPlan['drive']; form: ShopsPlan['form']; floor: number; buildings: Box[]; pave: Box[]; cells: { box: Box; kind: CellKind }[]; spaces: number; loading: Box | null; waste?: Box; walks: Box[]; /** Where a walk crosses an aisle, and along which axis. */ cross?: Box[]; bays?: Box[]; /** Planting beside the walk through a large lot. */ strips?: Box[]; /** A truck can drive through: its pavement at the corners, its bins, and where it comes in. */ truck?: { curbs: Curb[]; heads: Box[]; /** Depth of the staging area in front of each (m). */ stage: number; /** Length of the bay for bulky items beside the bins, where it does not stand behind them (m). */ beside: number; gates: { x: number; y: number; dx: number; dy: number }[]; /** The staging area at the building, and the open row a truck pulls into to reach it. */ dock?: { pad: Box; bay: Box; /** The truck stands facing the far end. */ turned: boolean } }; more?: Box[] }
  const drafts: Draft[] = [];
  // Parking behind: rows along the front, one bay or more, with or without a building at the back.
  const back = ys + D + walk;
  const R = collect ? Math.max(collect.rules.value['corner'], cornerRadius(truckOf(collect.rules), aisle), corner?.(aisle) ?? 0) : 0, bins = collect && (collect.homes ? binsFor(collect.homes, collect.rules, true) : null), wv = collect?.rules.value;
  const dock = loads ?? [{ length: p['loading.length'], width: p['loading.width'] }], dockLong = dock.reduce((t, l) => t + l.length, 0);
  for (const round of collect ? [false, true] : [false]) for (const rear of [false, true]) for (let rows = 1; rows <= 8; rows++) {
    if (rear && rows % 2) continue; // the building at the back faces a full bay across its walk
    const bays = Math.ceil(rows / 2), end = back + (rows % 2 ? (bays - 1) * bay + stall + aisle : bays * bay), y1 = rear ? end + walk + p['depth.building'] : end;
    const s = span(ys, y1, unit + p['loading.length']);
    if (!s) break;
    const first = back + stall + aisle / 2, side = edit.drive === 'front' ? null : streetAt(maxX, first) ? 'far' : streetAt(minX, first) ? 'near' : null;
    // A cross aisle joins the bays, and carries the drive where it comes from the front.
    // A truck goes through and never backs out, so its lot has a way round: a second cross aisle, or a second way to the street.
    // Two bays are too close for a truck to turn back on itself, so they too have a second way out.
    const frontB = !side || (round && side === 'near' && bays <= 2), hasA = round && !(side === 'near' && bays === 1), frontA = hasA && (bays === 1 || (side !== 'near' && bays === 2));
    const cross = bays > 1 || frontB ? { x0: s.b - aisle, x1: s.b } : null, to = cross ? cross.x0 : s.b, crossA = hasA ? { x0: s.a, x1: s.a + aisle } : null, inA = crossA ? crossA.x1 : s.a;
    if (round && (rows % 2 || to - inA < 2 * R + unit)) continue;
    // A building at the back has its doors on the last aisle, so a fire route turns there even where a collection truck has no way round.
    const bends = !round && rear && corner && cross ? [...(side === 'far' && bays > 1 ? [{ row: -1, x: cross.x1, y: back + stall + aisle, dx: 1 as const, dy: 1 as const }] : []), ...(side === 'near' && bays > 1 ? [{ row: 1, x: cross.x0, y: back + stall + aisle, dx: -1 as const, dy: 1 as const }] : []), ...(frontB || bays > 1 ? [{ row: 2 * (bays - 1), x: cross.x0, y: back + (bays - 1) * bay + stall, dx: -1 as const, dy: -1 as const }] : [])] : [];
    const bent = (i: number) => (round && cross) || bends.some((q) => q.row === i);
    // Buildings may stand further off the neighbours than the parking does.
    const own = span(ys, ys + D, unit, open, frontA ? inA + walk : s.a, frontB ? cross!.x0 - walk : s.b), behind = rear ? span(end + walk, y1, unit, open, s.a, slot ? to - slot - walk : s.b) : null;
    if (!own || (rear && !behind)) continue;
    // Shared outdoor space beside the building takes its width before the building does.
    const lawn = land?.green ? Math.max(land.greenWidth, land.green / D) : 0, front1 = own.b - own.a - lawn >= 2 * unit ? own.b - lawn : own.b;
    const room = most(front1 - own.a, broken), space = behind ? most(behind.b - behind.a) : 0;
    const aisles: Box[] = Array.from({ length: bays }, (_, i) => ({ x0: s.a, x1: to, y0: back + i * bay + stall, y1: back + i * bay + stall + aisle }));
    const pave = [...aisles];
    if (cross) pave.push({ ...cross, y0: frontB ? f.lead - 1 : aisles[0]!.y0, y1: aisles[bays - 1]!.y1 });
    if (crossA) pave.push({ ...crossA, y0: frontA ? f.lead - 1 : aisles[0]!.y0, y1: aisles[bays - 1]!.y1 });
    if (side) pave.push(side === 'far' ? { ...aisles[0]!, x1: maxX + 1 } : { ...aisles[0]!, x0: minX - 1 });
    // Planted islands close the rows where the cross aisle passes them; loading and waste stand inside the end one.
    const tip = Math.max(land && cross ? std.islandWidth : 0, bent(0) ? R : 0), bin = round ? 0 : land?.waste ?? 0, lo = round && crossA ? inA + R : s.a;
    const spots: Box[] = [];
    // Containers kept in the building wait at the end of a truck bay beside it, which takes in the first loading space. The bay is
    // open to the cross aisle the truck comes by, so it pulls in going forward: from the end by the side street, or by the drive.
    const inside = round && !!wv && !!collect!.inside && !!cross, padLong = inside ? Math.max(1, stageDepth(collect!.rules, collect!.homes, bins?.lifted ?? 2, 1, stall)) : 0, bayLong = inside ? Math.max(wv!['bay.length'], dock[0]!.length) : 0, turned = inside && side === 'near' && bays > 1;
    const row0 = { y0: back, y1: aisles[0]!.y0 }, padAt = turned ? inA + bayLong : to - bayLong - padLong;
    const byDoor = inside ? { pad: { x0: padAt, x1: padAt + padLong, ...row0 }, bay: turned ? { x0: inA, x1: padAt, ...row0 } : { x0: padAt + padLong, x1: to, ...row0 }, turned } : undefined;
    const spot = (x1: number, l: { length: number; width: number }): Box => ({ x0: x1 - l.length, x1, y0: aisles[0]!.y0 - l.width, y1: aisles[0]!.y0 });
    let dockEnd = byDoor && !turned ? padAt : to - tip;
    dock.forEach((l, i) => { if (byDoor && !i) spots.push(spot(turned ? padAt : byDoor.pad.x1 + l.length, l)); else { spots.push(spot(dockEnd, l)); dockEnd -= l.length; } });
    if (byDoor) pave.push(byDoor.bay);
    const loading: Box | null = spots[0] ?? null, lo0 = turned ? padAt + padLong : lo;
    const waste: Box | null = bin ? { x0: dockEnd - bin, x1: dockEnd, y0: back, y1: aisles[0]!.y0 } : null, cap = dockEnd - bin;
    // Bins stand at the end of a cross aisle, past the last row, so the truck drives straight up to them.
    const heads: Box[] = []; let stage = 0, besideBins = 0; const lifted = bins?.lifted ?? 2, top = aisles[bays - 1]!.y1;
    if (round && wv && !byDoor) {
      const h = wv['enclosure.depth'] + (collect!.homes ? wv['enclosure.bulky'] : 0), w = wv['enclosure.width'], ends = [...(cross ? [{ x0: cross.x1 - w, x1: cross.x1 }] : []), ...(crossA ? [{ x0: crossA.x0, x1: crossA.x0 + w }] : [])];
      // The first bins are at the end away from the side street, where the truck comes to them and goes on round.
      if (side === 'far') ends.reverse();
      const use = ends.slice(0, Math.ceil(lifted / wv['enclosure.bins'])), wait = stageDepth(collect!.rules, collect!.homes, lifted, Math.max(1, use.length), w);
      // Containers wait between the truck and the gates. The enclosure goes back into the land behind the rows to leave the room, where there is any.
      if (wait && (wait + h <= stall || (!rear && use.every((e) => top + wait + h <= deep && fits({ ...e, y0: top, y1: top + wait + h }, safe))))) stage = wait;
      // Else the bay for bulky items stands beside the bins, in the planted corner next to the aisle.
      const bulky = h - wv['enclosure.depth'], bay1 = (bulky * w) / wv['enclosure.depth'];
      if (wait && !stage && bulky && wait + wv['enclosure.depth'] <= stall + 1e-9 && bay1 <= R) { stage = wait; besideBins = bay1; }
      if (besideBins) for (const e of use) heads.push({ ...e, y0: top + stage, y1: top + stage + wv['enclosure.depth'] });
      else if (stage || h <= stall) for (const e of use) heads.push({ ...e, y0: top + stage, y1: top + stage + h });
      if (!heads.length) continue;
    }
    if (cap < lo0) continue;
    // Past the first bay, or to a building at the back, people get a walk through the rows. It stands in line with the way
    // past the end of the front building where there is one, so the route from the street is straight.
    const through = rear || rows > (land ? 1 : 2);
    if (through && cap - walk < lo0) continue;
    let beside = 0;
    const place = (x: number) => Math.max(lo0, Math.min(x, cap - walk - beside));
    // The last row needs no walk through it unless something is past it.
    const crossed = (i: number) => rear || rows % 2 === 1 || i < rows - 1;
    const fill = (x: number | null) => fillRows(Array.from({ length: rows }, (_, i) => ({ lo: i ? lo : lo0, hi: i ? to - (rear && i === rows - 1 ? slot : 0) - (bent(i) ? Math.max(0, R - (land ? std.islandWidth : 0), i === rows - 1 ? besideBins : 0) : 0) : cap, endIsland: !!(land && cross) && i > 0, gaps: x !== null && crossed(i) ? [{ lo: x, hi: x + walk + beside }] : [] })), std, given);
    const long = (n: number) => { const t = Math.min(floor, serves(n), room * D + space * p['depth.building']); return Math.max(unit, Math.min(t, room * D) / D); };
    // Shops with a way through the middle have the walk in line with it.
    const route = () => {
      if (!through) return null;
      const row = split(own.a, long(spacesIn(fill(place((s.a + to) / 2)))), ys, ys + D, broken), mid = !bars && row[Math.floor(row.length / 2)];
      return place(mid && row.length > 1 ? mid.x0 - (apart + walk) / 2 : row.at(-1)!.x1);
    };
    let lane = route(), filled = fill(lane);
    // A large lot takes a strip of trees beside the walk through it.
    if (land && lane !== null && spacesIn(filled) >= land.throughSpaces && cap - walk - land.throughStrip > lo0) { beside = land.throughStrip; lane = route(); filled = fill(lane); }
    const spaces = spacesIn(filled);
    const cells = filled.flatMap((r, i) => { const y = back + Math.floor(i / 2) * bay + (i % 2 ? stall + aisle : 0); return r.map((q) => ({ kind: q.kind, box: { x0: q.lo, x1: q.hi, y0: y, y1: y + stall } })); });
    const take = Math.min(floor, serves(spaces), room * D + space * p['depth.building']), a1 = Math.min(take, room * D);
    const L = Math.max(unit, a1 / D), rest = rear ? (take - a1) / p['depth.building'] : 0;
    if ((rear && rest < unit) || L * D + rest * p['depth.building'] > serves(spaces) + 1e-6) continue;
    const buildings = split(own.a, L, ys, ys + D, broken), last = buildings.at(-1)!.x1, walks: Box[] = [{ x0: own.a, x1: last, y0: f.lead - 1, y1: ys }, { x0: frontA ? inA : s.a, x1: to, y0: ys + D, y1: back }];
    // The walk beside the parking runs out to the side street the drive uses.
    if (side) walks.push(side === 'far' ? { x0: to, x1: maxX + 1, y0: ys + D, y1: back } : { x0: minX - 1, x1: s.a, y0: ys + D, y1: back });
    const run = rear ? end : rows % 2 ? end - aisle : end - stall;
    if (lane !== null) walks.push({ x0: lane, x1: lane + walk, y0: back, y1: run });
    for (const b of buildings.slice(1)) walks.push(bars ? { x0: b.x0 - (apart + walk) / 2, x1: b.x0 - (apart - walk) / 2, y0: ys, y1: ys + D } : { x0: b.x0 - apart, x1: b.x0, y0: ys, y1: ys + D });
    if (own.b - last >= walk || !side) walks.push({ x0: last, x1: last + walk, y0: f.lead - 1, y1: ys + D });
    if (behind) { const row = split(behind.a, rest, end + walk, y1); buildings.push(...row); walks.push({ x0: Math.min(behind.a, lane!), x1: Math.max(row.at(-1)!.x1, lane! + walk), y0: end, y1: end + walk }); }
    const curbs: Curb[] = round ? aisles.flatMap((q, k) => [
      ...(cross ? [...(frontB || k ? [{ x: cross.x0, y: !k && byDoor && !turned ? back : q.y0, dx: -1, dy: -1 } as Curb] : []), ...(k < bays - 1 ? [{ x: cross.x0, y: q.y1, dx: -1, dy: 1 } as Curb] : []), ...(side === 'far' && !k && bays > 1 ? [{ x: cross.x1, y: q.y1, dx: 1, dy: 1 } as Curb] : [])] : []),
      ...(crossA ? [...(frontA || k ? [{ x: crossA.x1, y: !k && turned ? back : q.y0, dx: 1, dy: -1 } as Curb] : []), ...(k < bays - 1 ? [{ x: crossA.x1, y: q.y1, dx: 1, dy: 1 } as Curb] : []), ...(side === 'near' && !k && bays > 1 ? [{ x: crossA.x0, y: q.y1, dx: -1, dy: 1 } as Curb] : [])] : []),
    ]) : bends;
    const gates = [...(frontB ? [{ x: cross!.x0 + aisle / 2, y: back, dx: 0, dy: 1 }] : []), ...(frontA ? [{ x: crossA!.x0 + aisle / 2, y: back, dx: 0, dy: 1 }] : []), ...(side ? [{ x: (s.a + s.b) / 2, y: first, dx: side === 'far' ? -1 : 1, dy: 0 }] : [])];
    drafts.push({ ...(collect ? { truck: { curbs, heads, stage, beside: besideBins, gates, ...(byDoor ? { dock: byDoor } : {}) } } : {}), ...(spots.length > 1 ? { more: spots.slice(1) } : {}), place: 'behind', drive: side ? 'side' : 'front', form: rear ? 'plaza' : 'strip', floor: L * D + rest * p['depth.building'], buildings, pave, cells, spaces, loading, ...(waste ? { waste } : {}), walks, bays: aisles.map((q, i) => ({ ...q, y0: q.y0 - stall, y1: Math.min(end, q.y1 + (rows % 2 && i === bays - 1 ? 0 : stall)) })), cross: lane === null ? [] : aisles.filter((_, i) => rear || rows % 2 === 0 || i < bays - 1).map((q) => ({ x0: lane, x1: lane + walk, y0: q.y0, y1: q.y1 })), ...(beside ? { strips: Array.from({ length: rows }, (_, i) => i).filter(crossed).map((i) => { const y = back + Math.floor(i / 2) * bay + (i % 2 ? stall + aisle : 0); return { x0: lane! + walk, x1: lane! + walk + beside, y0: y, y1: y + stall }; }) } : {}) });
  }
  // Parking beside the building: one bay running back from the street, for a block too shallow to park behind.
  for (let y1 = ys + D; y1 <= deep; y1 += 2 * std.width) {
    const s = span(ys, y1, unit + walk + bay);
    if (!s) break;
    const own = span(ys, ys + D, unit, open, s.a, s.b - bay - walk);
    if (!own) continue;
    // One side of the bay gives up spaces for loading; the building is as long as the rest can serve.
    const bin = land?.waste ?? 0, y2 = Math.max(ys, strip), dockY = Math.max(0, ...dock.map((l) => l.width)), filled = fillRows([{ lo: y2, hi: y1 - dockLong - bin }, { lo: y2, hi: y1 }], std, given), spaces = spacesIn(filled);
    const L = Math.max(unit, Math.min(own.b - own.a, longest, floor / D, serves(spaces) / D)), x = own.a + L + walk;
    if (L * D > serves(spaces) + 1e-6) continue;
    const spots: Box[] = [];
    { let y = y1; for (const l of dock) { spots.push({ x0: x + stall - l.width, x1: x + stall, y0: y - l.length, y1: y }); y -= l.length; } }
    if (dockY > stall) continue;
    drafts.push({
      place: 'beside', drive: 'front', form: 'strip', floor: L * D, buildings: [{ x0: own.a, x1: own.a + L, y0: ys, y1: ys + D }], pave: [{ x0: x + stall, x1: x + stall + aisle, y0: f.lead - 1, y1 }],
      cells: filled.flatMap((r, i) => r.map((q) => ({ kind: q.kind, box: { x0: i ? x + stall + aisle : x, x1: i ? x + bay : x + stall, y0: q.lo, y1: q.hi } }))), spaces, loading: spots[0] ?? null, ...(spots.length > 1 ? { more: spots.slice(1) } : {}), ...(collect ? { truck: { curbs: [], heads: [], stage: 0, beside: 0, gates: [{ x: x + stall + aisle / 2, y: y1 - 1, dx: 0, dy: 1 }] } } : {}), ...(bin ? { waste: { x0: x, x1: x + stall, y0: y1 - dockLong - bin, y1: y1 - dockLong } } : {}), bays: [{ x0: x, x1: x + bay, y0: y2, y1 }],
      walks: [{ x0: own.a, x1: own.a + L, y0: f.lead - 1, y1: ys }, { x0: x - walk, x1: x, y0: f.lead - 1, y1 }],
    });
  }
  // The arrangement that holds the floor wanted with the least paving; short of that, the one that holds the most.
  const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0), paved = (d: Draft) => [...d.pave, ...d.cells.filter((c) => c.kind !== 'island').map((c) => c.box)].reduce((s, b) => s + area(b), 0);
  const editNotes: string[] = [], own = Object.keys(edit).some((k) => !['truck', 'waste', 'level', 'uplift', 'pickup', 'ramp'].includes(k));
  // The person's own settings come first. One that fits no arrangement is said, and the rest still hold.
  let pool = given === 0 ? [] : drafts;
  const keep = (ok: (d: Draft) => boolean, note: string) => { if (given === 0) return; const kept = pool.filter(ok); if (kept.length) pool = kept; else editNotes.push(note); };
  if (edit.place) keep((d) => d.place === edit.place, `There is no room for parking ${edit.place} the building.`);
  if (edit.drive) keep((d) => d.drive === edit.drive, edit.drive === 'side' ? 'The parking cannot be reached from a side street here.' : 'The drive does not fit from the front street.');
  if (given) {
    const most = Math.max(0, ...pool.map((d) => d.spaces));
    if (most < given) editNotes.push(`The block has room for ${most} parking spaces, short of ${given}.`);
    pool = pool.filter((d) => d.spaces >= Math.min(given, most));
  }
  // A lot a truck can drive through comes first, unless it would take too much of the floor.
  if (collect && !given) {
    const most = (l: readonly Draft[]) => Math.max(0, ...l.map((d) => Math.min(d.floor, floor))), served = pool.filter((d) => d.truck?.heads.length || d.truck?.dock);
    if (served.length && most(served) >= most(pool) * (1 - truckCost)) pool = served;
  }
  const enough = pool.filter((d) => d.floor >= floor * 0.98 - 1e-6);
  let best = enough.length ? enough.sort((a, b) => paved(a) - paved(b))[0]! : [...pool].sort((a, b) => b.floor - a.floor || paved(a) - paved(b))[0];
  // With no parking the building may take the whole front: a corner shop by itself, or any size where the person says so.
  if (given === 0) {
    const s = span(ys, ys + D, unit, open), L = s ? Math.max(unit, Math.min(most(s.b - s.a), floor / D)) : 0;
    if (s) { const row = split(s.a, L, ys, ys + D); best = { place: 'none', drive: 'none', form: 'corner', floor: L * D, buildings: row, pave: [], cells: [], spaces: 0, loading: null, walks: [{ x0: s.a, x1: row.at(-1)!.x1, y0: f.lead - 1, y1: ys }] }; }
  } else if (p['corner.floor'] > 0 && !own && (!best || (best.floor < floor * 0.98 && floor <= p['corner.floor']))) {
    const want = Math.min(floor, p['corner.floor']), d = Math.max(unit, Math.sqrt(want)), L = want / d, s = span(ys, ys + d, L);
    if (s && (!best || want > best.floor)) best = { place: 'none', drive: 'none', form: 'corner', floor: want, buildings: [{ x0: s.a, x1: s.a + L, y0: ys, y1: ys + d }], pave: [], cells: [], spaces: 0, loading: null, walks: [{ x0: s.a, x1: s.a + L, y0: f.lead - 1, y1: ys }] };
  }
  if (!best) return null;
  // Spaces past the number the person set are planted, from the far end of the last row.
  const keepTo = given ?? (trim ? Math.ceil(best.floor / per - 1e-6) : 0);
  if (ramp.length) {
    const taken = ramp.map((g) => g.outer.map((c) => inFrame(f, c)));
    best.cells = best.cells.filter((c) => (c.kind !== 'space' && c.kind !== 'island') || taken.every((g) => boxOverlap(c.box, [g]) < 0.01) || (c.kind === 'space' && (best!.spaces--, false)));
  }
  if (keepTo) for (let i = best.cells.length - 1, over = best.spaces - keepTo; i >= 0 && over > 0; i--) if (best.cells[i]!.kind === 'space') { best.cells.splice(i, 1); over--; }

  let shops = bars?.shops ?? 0;
  const buildings: ShopsBuilding[] = best.buildings.map((b) => {
    const street = b.y0 === ys, l = street ? Math.min(b.x1 - b.x0, shops / (b.y1 - b.y0)) : 0;
    shops -= l * (b.y1 - b.y0);
    const w = b.x1 - b.x0, n = Math.max(1, Math.floor(w / unit + 1e-6));
    return { polygon: rect(b), units: Array.from({ length: n }, (_, k) => rect({ ...b, x0: b.x0 + (w * k) / n, x1: b.x0 + (w * (k + 1)) / n })), street, ...(l > 0 ? { front: rect({ ...b, x1: b.x0 + l }) } : {}) };
  });
  const bodies = buildings.map((b) => b.polygon), cut = (...k: CellKind[]) => best!.cells.filter((c) => k.includes(c.kind)).map((c) => rect(c.box)), stalls = cut('space', 'accessible'), accessAisles = cut('access-aisle'), loading = best.loading ? rect(best.loading) : null, waste = best.waste ? rect(best.waste) : null;
  const curbs = (best.truck?.curbs ?? []).map((q) => polygon([at(q.x, q.y), ...Array.from({ length: 13 }, (_, k) => { const t = (k / 12) * (Math.PI / 2); return at(q.x + q.dx * R * (1 - Math.sin(t)), q.y + q.dy * R * (1 - Math.cos(t))); })]));
  const moreLoading = (best.more ?? []).map(rect);
  let toLift = bins?.lifted ?? 2;
  const enclosures = (best.truck?.heads ?? []).map((h): Enclosure => {
    const v = wv!, stage = best!.truck!.stage, front = h.y0 - stage, n = Math.min(toLift, v['enclosure.bins']), w = (h.x1 - h.x0) / v['enclosure.bins'], y = h.y0 + v['enclosure.depth'], m = (h.x0 + h.x1) / 2;
    toLift -= n;
    // The bay beside the bins is on the side away from the end of the lot.
    const long = best!.truck!.beside, left = h.x0 > (best!.pave[0]!.x0 + best!.pave[0]!.x1) / 2, all = long ? { ...h, ...(left ? { x0: h.x0 - long } : { x1: h.x1 + long }) } : h;
    return { pad: rect(all), stage: stage ? rect({ ...all, y0: front, y1: h.y0 }) : null, bulky: long ? rect(left ? { ...h, x0: h.x0 - long, x1: h.x0 } : { ...h, x0: h.x1, x1: h.x1 + long }) : h.y1 - y > 0.1 ? rect({ ...h, y0: y }) : null, bins: Array.from({ length: n }, (_, k) => { const c = h.x0 + (k + 0.5) * w; return rect({ x0: c - BIN.width / 2, x1: c + BIN.width / 2, y0: h.y0 + (v['enclosure.depth'] - BIN.depth) / 2, y1: h.y0 + (v['enclosure.depth'] + BIN.depth) / 2 }); }), approach: rect({ x0: h.x0, x1: h.x1, y0: front - v['approach.length'], y1: front }), face: at(m, front), heading: f.n };
  });
  // The nose of the truck stands at the staging area, near the aisle side of its bay.
  const door = best.truck?.dock;
  if (door) enclosures.push({ pad: rect(door.pad), stage: rect(door.pad), bulky: null, bins: [], approach: rect(door.bay), face: at(door.turned ? door.pad.x0 : door.pad.x1, door.pad.y1 - NOSE), heading: door.turned ? f.u : pt(-f.u.x, -f.u.y), inside: true });
  /** The lot line behind a place on the pavement, going back the way a truck comes in. */
  const lotLine = (g: { x: number; y: number; dx: number; dy: number }) => { let { x, y } = g; for (let n = 0; n < 4000 && pointInPolygon(at(x, y), block); n++) { x -= g.dx * 0.25; y -= g.dy * 0.25; } return { at: at(x, y), in: pt(f.u.x * g.dx + f.n.x * g.dy, f.u.y * g.dx + f.n.y * g.dy) }; };
  const collection: WasteRoom | null = collect && best.truck ? { homes: [], shared: collect.homes, enclosures, pavement: intersection(union([...best.pave.map(rect), ...curbs]), [block]), gates: best.truck.gates.map(lotLine), turns: [], axis: f.u, width: aisle } : collect ? { homes: [], shared: collect.homes, enclosures: [], pavement: [], gates: [], turns: [], axis: f.u, width: aisle } : null;
  const parking = intersection(union([...best.pave.map(rect), ...curbs, ...moreLoading, ...enclosures.flatMap((e) => (e.stage ? [e.pad, e.stage] : [e.pad])), ...stalls, ...accessAisles, ...(loading ? [loading] : []), ...(waste ? [waste] : [])]), [block]);
  const walkways = difference(intersection(union(best.walks.map(rect)), [block]), [...bodies, ...parking]);
  const crossings = (best.cross ?? []).map((c): Crossing => ({ polygon: rect(c), from: at((c.x0 + c.x1) / 2, c.y0), to: at((c.x0 + c.x1) / 2, c.y1), width: c.x1 - c.x0 }));
  // Doors are on the side the building faces: the street, or the parking for a building at the back.
  let asked = bars?.shops ?? 0;
  const doors = best.buildings.flatMap((b, i) => {
    const w = b.x1 - b.x0, n = buildings[i]!.units.length, l = bars && b.y0 === ys ? Math.min(w, asked / (b.y1 - b.y0)) : 0;
    asked -= l * (b.y1 - b.y0);
    const xs = bars ? [...(l > 0 ? [b.x0 + l / 2] : []), ...(w - l > 1 ? [b.x0 + (w + l) / 2] : [])] : Array.from({ length: n }, (_, k) => b.x0 + (w * (k + 0.5)) / n);
    const rear = bars && b.y0 === ys && best!.place === 'behind' ? [{ at: at(xs.at(-1) ?? b.x0 + w / 2, b.y1), out: f.n }] : [];
    return [...xs.map((x, k) => ({ at: at(x, b.y0), out: pt(-f.n.x, -f.n.y), ...(l > 0 && !k ? { shop: true as const } : {}) })), ...rear];
  });
  // A tree stands in each island, and in each row's part of the strip beside a walk through a large lot.
  const islandTrees = best.cells.filter((c) => c.kind === 'island').map((c) => at((c.box.x0 + c.box.x1) / 2, (c.box.y0 + c.box.y1) / 2));
  if (best.strips) for (const b of best.strips) islandTrees.push(at((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2));
  let longestRun = 0;
  { let run = 0, last: Box | null = null; for (const c of best.cells) { if (c.kind === 'island') { run = 0; last = null; continue; } const b = c.box, next = last && (Math.abs(b.x0 - last.x1) < 0.01 && Math.abs(b.y0 - last.y0) < 0.01 || Math.abs(b.y0 - last.y1) < 0.01 && Math.abs(b.x0 - last.x0) < 0.01); run = (next ? run : 0) + (c.kind === 'access-aisle' ? 0 : 1); longestRun = Math.max(longestRun, run); last = b; } }
  const drawn = totalArea(bodies), sideStreet = streetAt(maxX, back + stall) || streetAt(minX, back + stall);
  const spacesNeeded = best.form === 'corner' && given === undefined ? 0 : Math.ceil(drawn / per - 1e-6);
  const notes: string[] = [];
  if (best.place === 'none') notes.push('There is no parking on the block: the shop relies on the street.');
  if (given !== undefined && stalls.length < spacesNeeded) notes.push(`${stalls.length} parking spaces, fewer than the ${spacesNeeded} the shops need at one for each ${per} m².`);
  if (drawn < floor * 0.98) notes.push(`The block has room for ${Math.round(drawn)} m² of shops with parking, short of ${Math.round(floor)} m².`);
  return { form: best.form, frame: { a: f.a, u: f.u, n: f.n }, boxes: best.buildings, buildings, parking, stalls, accessible: cut('accessible'), accessAisles, loading, waste, ...(moreLoading.length ? { moreLoading } : {}), ...(collection ? { collection } : {}), islandTrees, longestRun, walkways, crossings, bays: (best.bays ?? []).map(rect), doors, yard: difference([block], [...bodies, ...parking, ...walkways]), floor: drawn, spacesNeeded, place: best.place, drive: best.drive, sideStreet, notes, editNotes };
}
