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
import { bufferLine, difference, intersection, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import type { RowStandards } from '../generators/parking/index.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';
import { fillRows, spacesIn, type CellKind } from './parkingRows.ts';

export const SHOPS_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['setback.street', 'setback.houses', 'depth.building', 'width.unit', 'parking.floor', 'stall.width', 'stall.length', 'width.aisle', 'loading.width', 'loading.length', 'width.walk', 'corner.floor'] as const;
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
  doors: { at: Pt; out: Pt }[];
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
  /** Room for planting; none is kept where left out. */
  room?: PlantingRoom | null;
}

interface Box { x0: number; x1: number; y0: number; y1: number }

/** Lay a shops block out. Null where the block is on no street, or no building fits. */
export function shopsBlock({ block, streets, entries, floor, params: p, bars, parking: law, edit = {}, room: land = null }: ShopsInput): ShopsPlan | null {
  const base = law ?? { width: p['stall.width'], length: p['stall.length'], aisle: p['width.aisle'], islandEvery: 0, islandWidth: 0, accessible: () => [] };
  const std = land ? { ...base, islandWidth: Math.max(base.islandWidth, land.island), islandEvery: Math.min(...[base.islandEvery, land.every].filter((n) => n > 0), Infinity) } : base;
  if (std.islandEvery === Infinity) std.islandEvery = 0;
  const o = block.outer, sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! }));
  const mid = (s: { a: Pt; b: Pt }) => pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2), len = (s: { a: Pt; b: Pt }) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  const on = (s: { a: Pt; b: Pt }, t: BesideStreet) => nearest(mid(s), t.points) < t.width / 2 + 1.5;
  const near = streets.filter((t) => sides.some((s) => len(s) > std.aisle && on(s, t)));
  const c = pt(o.reduce((s, q) => s + q.x, 0) / o.length, o.reduce((s, q) => s + q.y, 0) / o.length);
  const front = [...near].sort((a, b) => b.width - a.width || nearest(c, a.points) - nearest(c, b.points))[0];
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
  const fits = (b: Box, land: Polygon) => { const r = rect(b); return totalArea(intersection([r], [land])) > polygonArea(r) - 3e-4; };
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
  const longest = bars?.longest ?? Infinity, apart = bars?.apart ?? 0;
  /** The most length of building a stretch holds, split where one would be too long. */
  const most = (room: number) => { let m = Math.min(room, longest); for (let n = 2; n * p['width.unit'] + (n - 1) * apart <= room && n <= room / longest + 1; n++) m = Math.max(m, Math.min(n * longest, room - (n - 1) * apart)); return m; };
  const split = (x0: number, length: number, y0: number, y1: number): Box[] => { const n = Math.max(1, Math.ceil(length / longest - 1e-9)), l = length / n; return Array.from({ length: n }, (_, i) => ({ x0: x0 + i * (l + apart), x1: x0 + i * (l + apart) + l, y0, y1 })); };

  const ys = p['setback.street'], walk = p['width.walk'], aisle = std.aisle, stall = std.length, unit = p['width.unit'], bay = 2 * stall + aisle;
  const D = Math.min(p['depth.building'], Math.max(unit, Math.sqrt(floor))), per = p['parking.floor'], given = edit.spaces;
  /** Floor the spaces can serve: no limit where the person sets the number. */
  const serves = (spaces: number) => (given === undefined ? spaces * per : Infinity);
  /** Is there a street at this end of the front, beside the parking? */
  const streetAt = (x: number, y: number) => near.some((t) => t !== front && nearest(at(x, y), t.points) < t.width / 2 + 6);

  interface Draft { place: ShopsPlan['place']; drive: ShopsPlan['drive']; form: ShopsPlan['form']; floor: number; buildings: Box[]; pave: Box[]; cells: { box: Box; kind: CellKind }[]; spaces: number; loading: Box | null; waste?: Box; walks: Box[]; /** Where a walk crosses an aisle, and along which axis. */ cross?: Box[]; bays?: Box[]; /** Planting beside the walk through a large lot. */ strips?: Box[] }
  const drafts: Draft[] = [];
  // Parking behind: rows along the front, one bay or more, with or without a building at the back.
  const back = ys + D + walk;
  for (const rear of [false, true]) for (let rows = 1; rows <= 8; rows++) {
    if (rear && rows % 2) continue; // the building at the back faces a full bay across its walk
    const bays = Math.ceil(rows / 2), end = back + (rows % 2 ? (bays - 1) * bay + stall + aisle : bays * bay), y1 = rear ? end + walk + p['depth.building'] : end;
    const s = span(ys, y1, unit + p['loading.length']);
    if (!s) break;
    const first = back + stall + aisle / 2, side = edit.drive === 'front' ? null : streetAt(maxX, first) ? 'far' : streetAt(minX, first) ? 'near' : null;
    // A cross aisle joins the bays, and carries the drive where it comes from the front.
    const cross = bays > 1 || !side ? { x0: s.b - aisle, x1: s.b } : null, to = cross ? cross.x0 : s.b;
    // Buildings may stand further off the neighbours than the parking does.
    const own = span(ys, ys + D, unit, open, s.a, side ? s.b : cross!.x0 - walk), behind = rear ? span(end + walk, y1, unit, open, s.a, s.b) : null;
    if (!own || (rear && !behind)) continue;
    // Shared outdoor space beside the building takes its width before the building does.
    const lawn = land?.green ? Math.max(land.greenWidth, land.green / D) : 0, front1 = own.b - own.a - lawn >= 2 * unit ? own.b - lawn : own.b;
    const room = most(front1 - own.a), space = behind ? most(behind.b - behind.a) : 0;
    const aisles: Box[] = Array.from({ length: bays }, (_, i) => ({ x0: s.a, x1: to, y0: back + i * bay + stall, y1: back + i * bay + stall + aisle }));
    const pave = [...aisles];
    if (cross) pave.push({ ...cross, y0: side ? aisles[0]!.y0 : f.lead - 1, y1: aisles[bays - 1]!.y1 });
    if (side) pave.push(side === 'far' ? { ...aisles[0]!, x1: maxX + 1 } : { ...aisles[0]!, x0: minX - 1 });
    // Planted islands close the rows where the cross aisle passes them; loading and waste stand inside the end one.
    const tip = land && cross ? std.islandWidth : 0, bin = land?.waste ?? 0;
    const loading: Box = { x0: to - tip - p['loading.length'], x1: to - tip, y0: aisles[0]!.y0 - p['loading.width'], y1: aisles[0]!.y0 };
    const waste: Box | null = bin ? { x0: loading.x0 - bin, x1: loading.x0, y0: back, y1: aisles[0]!.y0 } : null, cap = loading.x0 - bin;
    if (cap < s.a) continue;
    // Past the first bay, or to a building at the back, people get a walk through the rows. It stands in line with the way
    // past the end of the front building where there is one, so the route from the street is straight.
    const through = rear || rows > (land ? 1 : 2);
    if (through && cap - walk < s.a) continue;
    let beside = 0;
    const place = (x: number) => Math.max(s.a, Math.min(x, cap - walk - beside));
    // The last row needs no walk through it unless something is past it.
    const crossed = (i: number) => rear || rows % 2 === 1 || i < rows - 1;
    const fill = (x: number | null) => fillRows(Array.from({ length: rows }, (_, i) => ({ lo: s.a, hi: i ? to : cap, endIsland: !!tip && i > 0, gaps: x !== null && crossed(i) ? [{ lo: x, hi: x + walk + beside }] : [] })), std, given);
    const long = (n: number) => { const t = Math.min(floor, serves(n), room * D + space * p['depth.building']); return Math.max(unit, Math.min(t, room * D) / D); };
    const route = () => (through ? place(split(own.a, long(spacesIn(fill(place((s.a + to) / 2)))), ys, ys + D).at(-1)!.x1) : null);
    let lane = route(), filled = fill(lane);
    // A large lot takes a strip of trees beside the walk through it.
    if (land && lane !== null && spacesIn(filled) >= land.throughSpaces && cap - walk - land.throughStrip > s.a) { beside = land.throughStrip; lane = route(); filled = fill(lane); }
    const spaces = spacesIn(filled);
    const cells = filled.flatMap((r, i) => { const y = back + Math.floor(i / 2) * bay + (i % 2 ? stall + aisle : 0); return r.map((q) => ({ kind: q.kind, box: { x0: q.lo, x1: q.hi, y0: y, y1: y + stall } })); });
    const take = Math.min(floor, serves(spaces), room * D + space * p['depth.building']), a1 = Math.min(take, room * D);
    const L = Math.max(unit, a1 / D), rest = rear ? (take - a1) / p['depth.building'] : 0;
    if ((rear && rest < unit) || L * D + rest * p['depth.building'] > serves(spaces) + 1e-6) continue;
    const buildings = split(own.a, L, ys, ys + D), last = buildings.at(-1)!.x1, walks: Box[] = [{ x0: own.a, x1: last, y0: f.lead - 1, y1: ys }, { x0: s.a, x1: to, y0: ys + D, y1: back }];
    // The walk beside the parking runs out to the side street the drive uses.
    if (side) walks.push(side === 'far' ? { x0: to, x1: maxX + 1, y0: ys + D, y1: back } : { x0: minX - 1, x1: s.a, y0: ys + D, y1: back });
    const run = rear ? end : rows % 2 ? end - aisle : end - stall;
    if (lane !== null) walks.push({ x0: lane, x1: lane + walk, y0: back, y1: run });
    for (const b of buildings.slice(1)) walks.push({ x0: b.x0 - (apart + walk) / 2, x1: b.x0 - (apart - walk) / 2, y0: ys, y1: ys + D });
    if (own.b - last >= walk || !side) walks.push({ x0: last, x1: last + walk, y0: f.lead - 1, y1: ys + D });
    if (behind) { const row = split(behind.a, rest, end + walk, y1); buildings.push(...row); walks.push({ x0: Math.min(behind.a, lane!), x1: Math.max(row.at(-1)!.x1, lane! + walk), y0: end, y1: end + walk }); }
    drafts.push({ place: 'behind', drive: side ? 'side' : 'front', form: rear ? 'plaza' : 'strip', floor: L * D + rest * p['depth.building'], buildings, pave, cells, spaces, loading, ...(waste ? { waste } : {}), walks, bays: aisles.map((q, i) => ({ ...q, y0: q.y0 - stall, y1: Math.min(end, q.y1 + (rows % 2 && i === bays - 1 ? 0 : stall)) })), cross: lane === null ? [] : aisles.filter((_, i) => rear || rows % 2 === 0 || i < bays - 1).map((q) => ({ x0: lane, x1: lane + walk, y0: q.y0, y1: q.y1 })), ...(beside ? { strips: Array.from({ length: rows }, (_, i) => i).filter(crossed).map((i) => { const y = back + Math.floor(i / 2) * bay + (i % 2 ? stall + aisle : 0); return { x0: lane! + walk, x1: lane! + walk + beside, y0: y, y1: y + stall }; }) } : {}) });
  }
  // Parking beside the building: one bay running back from the street, for a block too shallow to park behind.
  for (let y1 = ys + D; y1 <= deep; y1 += 2 * std.width) {
    const s = span(ys, y1, unit + walk + bay);
    if (!s) break;
    const own = span(ys, ys + D, unit, open, s.a, s.b - bay - walk);
    if (!own) continue;
    // One side of the bay gives up spaces for loading; the building is as long as the rest can serve.
    const bin = land?.waste ?? 0, y2 = Math.max(ys, strip), filled = fillRows([{ lo: y2, hi: y1 - p['loading.length'] - bin }, { lo: y2, hi: y1 }], std, given), spaces = spacesIn(filled);
    const L = Math.max(unit, Math.min(own.b - own.a, longest, floor / D, serves(spaces) / D)), x = own.a + L + walk;
    if (L * D > serves(spaces) + 1e-6) continue;
    const loading: Box = { x0: x + stall - p['loading.width'], x1: x + stall, y0: y1 - p['loading.length'], y1 };
    drafts.push({
      place: 'beside', drive: 'front', form: 'strip', floor: L * D, buildings: [{ x0: own.a, x1: own.a + L, y0: ys, y1: ys + D }], pave: [{ x0: x + stall, x1: x + stall + aisle, y0: f.lead - 1, y1 }],
      cells: filled.flatMap((r, i) => r.map((q) => ({ kind: q.kind, box: { x0: i ? x + stall + aisle : x, x1: i ? x + bay : x + stall, y0: q.lo, y1: q.hi } }))), spaces, loading, ...(bin ? { waste: { x0: x, x1: x + stall, y0: loading.y0 - bin, y1: loading.y0 } } : {}), bays: [{ x0: x, x1: x + bay, y0: y2, y1 }],
      walks: [{ x0: own.a, x1: own.a + L, y0: f.lead - 1, y1: ys }, { x0: x - walk, x1: x, y0: f.lead - 1, y1 }],
    });
  }
  // The arrangement that holds the floor wanted with the least paving; short of that, the one that holds the most.
  const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0), paved = (d: Draft) => [...d.pave, ...d.cells.filter((c) => c.kind !== 'island').map((c) => c.box)].reduce((s, b) => s + area(b), 0);
  const editNotes: string[] = [];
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
  const enough = pool.filter((d) => d.floor >= floor * 0.98 - 1e-6);
  let best = enough.length ? enough.sort((a, b) => paved(a) - paved(b))[0]! : [...pool].sort((a, b) => b.floor - a.floor || paved(a) - paved(b))[0];
  // With no parking the building may take the whole front: a corner shop by itself, or any size where the person says so.
  if (given === 0) {
    const s = span(ys, ys + D, unit, open), L = s ? Math.max(unit, Math.min(most(s.b - s.a), floor / D)) : 0;
    if (s) { const row = split(s.a, L, ys, ys + D); best = { place: 'none', drive: 'none', form: 'corner', floor: L * D, buildings: row, pave: [], cells: [], spaces: 0, loading: null, walks: [{ x0: s.a, x1: row.at(-1)!.x1, y0: f.lead - 1, y1: ys }] }; }
  } else if (p['corner.floor'] > 0 && !Object.keys(edit).length && (!best || (best.floor < floor * 0.98 && floor <= p['corner.floor']))) {
    const want = Math.min(floor, p['corner.floor']), d = Math.max(unit, Math.sqrt(want)), L = want / d, s = span(ys, ys + d, L);
    if (s && (!best || want > best.floor)) best = { place: 'none', drive: 'none', form: 'corner', floor: want, buildings: [{ x0: s.a, x1: s.a + L, y0: ys, y1: ys + d }], pave: [], cells: [], spaces: 0, loading: null, walks: [{ x0: s.a, x1: s.a + L, y0: f.lead - 1, y1: ys }] };
  }
  if (!best) return null;
  // Spaces past the number the person set are planted, from the far end of the last row.
  if (given) for (let i = best.cells.length - 1, over = best.spaces - given; i >= 0 && over > 0; i--) if (best.cells[i]!.kind === 'space') { best.cells.splice(i, 1); over--; }

  let shops = bars?.shops ?? 0;
  const buildings: ShopsBuilding[] = best.buildings.map((b) => {
    const street = b.y0 === ys, l = street ? Math.min(b.x1 - b.x0, shops / (b.y1 - b.y0)) : 0;
    shops -= l * (b.y1 - b.y0);
    const w = b.x1 - b.x0, n = Math.max(1, Math.floor(w / unit + 1e-6));
    return { polygon: rect(b), units: Array.from({ length: n }, (_, k) => rect({ ...b, x0: b.x0 + (w * k) / n, x1: b.x0 + (w * (k + 1)) / n })), street, ...(l > 0 ? { front: rect({ ...b, x1: b.x0 + l }) } : {}) };
  });
  const bodies = buildings.map((b) => b.polygon), cut = (...k: CellKind[]) => best!.cells.filter((c) => k.includes(c.kind)).map((c) => rect(c.box)), stalls = cut('space', 'accessible'), accessAisles = cut('access-aisle'), loading = best.loading ? rect(best.loading) : null, waste = best.waste ? rect(best.waste) : null;
  const parking = intersection(union([...best.pave.map(rect), ...stalls, ...accessAisles, ...(loading ? [loading] : []), ...(waste ? [waste] : [])]), [block]);
  const walkways = difference(intersection(union(best.walks.map(rect)), [block]), [...bodies, ...parking]);
  const crossings = (best.cross ?? []).map((c): Crossing => ({ polygon: rect(c), from: at((c.x0 + c.x1) / 2, c.y0), to: at((c.x0 + c.x1) / 2, c.y1), width: c.x1 - c.x0 }));
  // Doors are on the side the building faces: the street, or the parking for a building at the back.
  let asked = bars?.shops ?? 0;
  const doors = best.buildings.flatMap((b, i) => {
    const w = b.x1 - b.x0, n = buildings[i]!.units.length, l = bars && b.y0 === ys ? Math.min(w, asked / (b.y1 - b.y0)) : 0;
    asked -= l * (b.y1 - b.y0);
    const xs = bars ? [...(l > 0 ? [b.x0 + l / 2] : []), ...(w - l > 1 ? [b.x0 + (w + l) / 2] : [])] : Array.from({ length: n }, (_, k) => b.x0 + (w * (k + 0.5)) / n);
    const rear = bars && b.y0 === ys && best!.place === 'behind' ? [{ at: at(xs.at(-1) ?? b.x0 + w / 2, b.y1), out: f.n }] : [];
    return [...xs.map((x) => ({ at: at(x, b.y0), out: pt(-f.n.x, -f.n.y) })), ...rear];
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
  return { form: best.form, buildings, parking, stalls, accessible: cut('accessible'), accessAisles, loading, waste, islandTrees, longestRun, walkways, crossings, bays: (best.bays ?? []).map(rect), doors, yard: difference([block], [...bodies, ...parking, ...walkways]), floor: drawn, spacesNeeded, place: best.place, drive: best.drive, sideStreet, notes, editNotes };
}
