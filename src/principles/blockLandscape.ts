/**
 * The planting and paved places inside a laid-out block (SPEC Phase 17): trees with their soil, screens, a patio, bicycle
 * racks, shared outdoor space and snow storage, with a check of each against the by-law and the guidelines.
 *
 * The layouts leave the room first (`plantingRoom`), then `planLandscape` fills the open land they made. A municipality's
 * rows in force come from rulesets/block-planting; every other number is an adjustable default from
 * rulesets/plot-design-defaults/block-landscape.json, with its source. Where neither has a rule, the check says so. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/block-landscape.json' with { type: 'json' };
import { bounds, bufferLine, centroid, difference, intersection, labelPoint, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, resolveIfApplicable, type Citation, type LoadedRuleset, type Unit, type Violation } from '../rules/index.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';
import { bedFor, bermAt, plantGroups, plantParams, shrubsIn, type Berm, type GroupPlace, type Plant, type PlantKind, type PlantParams } from './plantGroups.ts';
import type { PlantingRoom } from './shopsBlock.ts';
import { transformerSpot, type ServiceRules, type TransformerSpot } from './siteServices.ts';

export const LANDSCAPE_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['tree.stalls', 'tree.far', 'tree.soil', 'soil.depth', 'tree.paving', 'tree.walk', 'tree.building', 'tree.spacing', 'tree.spacing.least', 'island.width', 'strip.street', 'through.spaces', 'through.strip', 'amenity.home', 'amenity.least', 'amenity.width', 'snow.share', 'snow.width', 'bicycle.length', 'bicycle.width', 'bicycle.far', 'waste.width', 'patio.width', 'patio.depth', 'walk.width'] as const;
export type LandscapeParams = Record<(typeof KEYS)[number], number>;
export const landscapeParams = (rules: LoadedRuleset = LANDSCAPE_DEFAULTS): LandscapeParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.landscape.${k}`).value])) as LandscapeParams;

export type LandscapeUse = 'commercial' | 'mixed_use' | 'apartment' | 'townhouse';

/** What a municipality's by-law asks of a block, where it has a rule: each with where it is written. */
export type TownKey = 'share.min' | 'strip.street' | 'strip.houses';
const cite = (rules: LoadedRuleset, id: string) => { const c = rules.rules.get(id)!.rule.citation; return `${c.document}, ${c.clause}`; };
export type TownRules = Partial<Record<TownKey, { value: number; source: string; /** The rule itself, for a violation. */ rule?: { id: string; title: string; unit: Unit; citation: Citation } }>>;
export function townRules(rules: LoadedRuleset, use: LandscapeUse): TownRules {
  const out: TownRules = {};
  for (const k of ['share.min', 'strip.street', 'strip.houses'] as const) {
    const id = `planting.${k}`, r = rules.rules.has(id) ? resolveIfApplicable(rules, id, { use }) : null;
    if (r) { const { title, unit, citation } = rules.rules.get(id)!.rule; out[k] = { value: r.value, source: cite(rules, id), rule: { id, title, unit, citation } }; }
  }
  return out;
}

/** The room a layout keeps for planting. Where the person favours parking, only what the by-law asks is kept. */
export function plantingRoom(p: LandscapeParams, town: TownRules, o: { /** Shared outdoor space to keep room for (m2), and whether a by-law in force asks for it. */ green?: number; law?: boolean; every?: number; favour?: 'parking' } = {}): PlantingRoom {
  const own = o.favour !== 'parking', want = own || o.law ? o.green ?? 0 : 0;
  return {
    island: own ? p['island.width'] : 0, every: own ? o.every ?? 0 : 0,
    street: Math.max(own ? p['strip.street'] : 0, town['strip.street']?.value ?? 0), houses: town['strip.houses']?.value ?? 0,
    throughSpaces: own ? p['through.spaces'] : Infinity, throughStrip: p['through.strip'],
    waste: p['waste.width'], green: want ? Math.max(want, p['amenity.least']) : 0, greenWidth: p['amenity.width'],
  };
}

export interface LandscapeCheck {
  item: 'trees' | 'treeDistance' | 'streetStrip' | 'houseStrip' | 'share' | 'amenity' | 'snow' | 'bicycles' | 'run';
  label: string;
  provided: number;
  /** Null where no rule was found. */
  required: number | null;
  unit: string;
  /** 'most' where less is better. */
  sense: 'least' | 'most';
  status: 'meets' | 'below' | 'none';
  /** By-law, guideline, or nothing found; and where it is written. */
  basis: 'by-law' | 'guideline' | 'none';
  source: string;
}

export interface BlockLandscape {
  /** Open land left to plant: the layout's own yard less the paved places below. */
  yard: Polygon[];
  walkways: Polygon[];
  patio: Polygon | null;
  racks: Polygon[];
  /** A place kept for a transformer, where asked for; null where none was found. Its base is paved, the clear space round it is lawn. */
  transformer?: TransformerSpot | null;
  /** Drawn over the open land, not areas of their own. */
  trees: Plant[];
  hedges: Polygon[];
  /** Beds that join each group and line a building's foot: ground cover, with shrubs over part of it. */
  beds: Polygon[];
  shrubs: Pt[];
  berms: Berm[];
  seatWalls: Polygon[];
  planters: Polygon[];
  snow: Polygon[];
  /** Shared outdoor space that counts, where homes need it. */
  amenity: Polygon[];
  /** Planted and paved shares of the block (m2); buildings are the rest. */
  soft: number;
  hard: number;
  checks: LandscapeCheck[];
}

export interface LandscapeInput {
  block: Polygon;
  use: LandscapeUse;
  streets: readonly BesideStreet[];
  params: LandscapeParams;
  plants?: PlantParams;
  /** Only what the parking checks count: no groups, beds or seats. For trying layouts. */
  rowsOnly?: boolean;
  /** Keep a place for a transformer. */
  utility?: Pick<ServiceRules, 'value'>;
  town: TownRules;
  lay: {
    bodies: readonly Polygon[]; parking: readonly Polygon[]; walkways: readonly Polygon[]; green?: readonly Polygon[]; yard: readonly Polygon[];
    stalls: readonly Polygon[]; loading?: Polygon | null; moreLoading?: readonly Polygon[]; waste?: Polygon | null; doors: readonly { at: Pt; out: Pt }[]; islandTrees?: readonly Pt[]; longestRun?: number; /** The buildings that need a bicycle rack; every one with a door where left out. */ racksFor?: readonly Polygon[];
  };
  homes: number;
  /** Shops on the ground floor, for a patio. */
  shops: boolean;
  /** Shared outdoor space to mark at the ground (m2), and the door it goes beside. The block's amenity checks hold it to its rate. */
  shared?: { area: number; at?: Pt };
  /** The shared green the layout already holds the block to (m2), where it has its own rule for one. */
  green?: { area: number; needed: number; source: string };
}

const middle = (q: Polygon): Pt => pt(q.outer.reduce((s, v) => s + v.x, 0) / q.outer.length, q.outer.reduce((s, v) => s + v.y, 0) / q.outer.length);
const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** Distance from a point to a polygon: nothing where it is inside. */
const away = (q: Pt, p: Polygon) => (pointInPolygon(q, p) ? 0 : Math.min(...[p.outer, ...p.holes].map((r) => nearest(q, [...r, r[0]!]))));
const boxes = new WeakMap<Polygon, ReturnType<typeof bounds>>();
const farFrom = (q: Pt, list: readonly Polygon[], d: number) => list.every((p) => {
  // The box first: most of a block is nowhere near.
  let b = boxes.get(p);
  if (!b) boxes.set(p, (b = bounds(p.outer)));
  return q.x < b.minX - d || q.x > b.maxX + d || q.y < b.minY - d || q.y > b.maxY + d || away(q, p) >= d - 1e-6;
});

/** Drawing choices (m), not standards: the smallest heap of snow worth marking (m2), the width a hedge is drawn at, the grid places are looked for on, and the clear ground round a tree and past a hedge. */
const HEAP = 15, HEDGE = 1, STEP = 1, TRUNK = 1.5, BY = 0.3;
/** How far from the edge of a lawn groups reach before the middle is left open (m), and the share of a crown's width kept off a wall: drawing choices. */
const OPEN = 9, CROWN = 0.35;
const centroidOf = (t: readonly Pt[]): Pt => pt(t.reduce((s, q) => s + q.x, 0) / t.length, t.reduce((s, q) => s + q.y, 0) / t.length);
const least = (list: readonly number[]) => list.reduce((a, b) => Math.min(a, b), Infinity);

/** Plant the open land of a laid-out block. The parts still cover the block once: what is paved here comes out of the yard or the walk it stands on. */
export function planLandscape(input: LandscapeInput): BlockLandscape {
  const { block, params: p, plants: g = plantParams(), town, lay, streets } = input, o = block.outer, parking = [...lay.parking], bodies = [...lay.bodies], green = [...(lay.green ?? [])];
  const sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! })).filter((s) => gap(s.a, s.b) > 1), mid = (s: { a: Pt; b: Pt }) => pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2);
  const onStreet = (s: { a: Pt; b: Pt }) => streets.some((r) => nearest(mid(s), r.points) < r.width / 2 + 1.5), roadside = sides.filter(onStreet), houses = sides.filter((s) => !onStreet(s));
  const main = [...streets].sort((a, b) => b.width - a.width)[0], f = main ? frontOf(block, main.points, main.points[0]!) : { u: pt(1, 0), n: pt(0, 1), a: o[0]!, length: 0, lead: 0 };
  const inward = (s: { a: Pt; b: Pt }) => { const l = gap(s.a, s.b), n = pt(-(s.b.y - s.a.y) / l, (s.b.x - s.a.x) / l), m = mid(s), k = pointInPolygon(pt(m.x + n.x * 0.05, m.y + n.y * 0.05), block) ? 1 : -1; return pt(n.x * k, n.y * k); };
  let yard = [...lay.yard], walkways = [...lay.walkways];

  // Paved places first, so trees keep clear of them.
  const box = (c: Pt, w: number, d: number, u = f.u, n = f.n) => polygon([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => pt(c.x + (u.x * w * i!) / 2 + (n.x * d * j!) / 2, c.y + (u.y * w * i!) / 2 + (n.y * d * j!) / 2)));
  const whole = (q: Polygon, land: readonly Polygon[]) => q.outer.every((v) => land.some((l) => pointInPolygon(pt(v.x + (middle(q).x - v.x) * 1e-3, v.y + (middle(q).y - v.y) * 1e-3), l))) && totalArea(difference([q], land)) < 1e-3;
  /** The best place near a door for a rectangle that lies wholly on the land. */
  const spot = (near: readonly Pt[], reach: number, w: number, d: number, land: readonly Polygon[], ok: (c: Pt, q: Polygon) => number | null, rows: readonly number[] = Array.from({ length: Math.floor((2 * reach) / STEP) + 1 }, (_, i) => i * STEP - reach), u = f.u, n = f.n): Polygon | null => {
    let best: Polygon | null = null, score = Infinity;
    for (const c0 of near) for (let i = -reach; i <= reach; i += STEP) for (const j of rows) {
      const c = pt(c0.x + u.x * i + n.x * j, c0.y + u.y * i + n.y * j);
      if (Math.hypot(i, j) > reach || !land.some((l) => pointInPolygon(c, l))) continue;
      const q = box(c, w, d, u, n), s = ok(c, q);
      if (s !== null && s < score && whole(q, land)) { best = q; score = s; }
    }
    return best;
  };
  const doorsOf = bodies.map((b) => lay.doors.filter((d) => away(d.at, b) < 0.05).map((d) => d.at)), town_ = input.use === 'townhouse';
  const racks: Polygon[] = [];
  let patio: Polygon | null = null;
  if (input.shops) {
    const fronts = doorsOf.flat().filter((q) => roadside.some((s) => nearest(q, [s.a, s.b]) < p['patio.depth'] * 3));
    const ok = (c: Pt, q: Polygon) => (least(bodies.map((b) => away(c, b))) < p['patio.depth'] && farFrom(c, parking, p['patio.width']) ? least(walkways.map((w) => away(c, w))) + (houses.some((s) => nearest(middle(q), [s.a, s.b]) < p['patio.width']) ? p['bicycle.far'] : 0) : null), by = fronts.length ? fronts : doorsOf.flat(), at = (u: Pt, n: Pt) => spot(by, p['bicycle.far'], p['patio.width'], p['patio.depth'], yard, ok, undefined, u, n);
    patio = at(f.u, f.n) ?? at(f.n, f.u);
    if (patio) yard = difference(yard, [patio]);
  }
  if (!town_) for (const [i, doors] of doorsOf.entries()) if (doors.length && (!lay.racksFor || lay.racksFor.includes(bodies[i]!))) {
    const reach = p['bicycle.far'] - STEP, w = p['bicycle.length'], d = p['bicycle.width'], past = p['walk.width'], body = bodies[i]!, close = (c: Pt) => least(doors.map((x) => gap(c, x)));
    let q = spot(doors, reach, w, d, yard, (c) => (least(walkways.map((x) => away(c, x))) < d ? close(c) : null));
    // On a wide paved front, or in a passage beside the building, the rack stands against the wall with a full walk past it.
    const wall = (rows: number[], u: Pt, n: Pt) => spot(doors, reach, w, d, walkways, (c) => (away(c, body) < d && close(c) > w && ([1, -1] as const).some((k) => whole(box(pt(c.x + (n.x * k * (d + past)) / 2, c.y + (n.y * k * (d + past)) / 2), w, past, u, n), walkways)) ? close(c) : null), rows, u, n);
    q ??= wall([-d / 2 - 0.02, d / 2 + 0.02], f.u, f.n) ?? wall(Array.from({ length: 8 * reach + 1 }, (_, i) => i / 4 - reach), f.n, f.u);
    if (q) { racks.push(q); yard = difference(yard, [q]); walkways = difference(walkways, [q]); }
  }
  const spotOf = input.utility && transformerSpot({ block, yard, paving: parking, streets, solid: [...bodies, ...lay.stalls, ...racks, ...(patio ? [patio] : []), ...[lay.loading, lay.waste, ...(lay.moreLoading ?? [])].filter((q): q is Polygon => !!q)], doors: lay.doors, u: f.u, n: f.n }, input.utility);
  if (spotOf) yard = difference(yard, [spotOf.pad]);
  // Nothing is planted in the clear space, and trees stand farther off.
  const kept = spotOf ? [spotOf.clear] : [], treesOff = spotOf ? offset([spotOf.pad], input.utility!.value['transformer.tree']) : [];
  const soft = [...yard, ...green], paved = [...walkways, ...racks, ...(patio ? [patio] : []), ...(spotOf ? [spotOf.pad] : [])];

  // Shared outdoor space: land wide enough to use, large enough to count, and not a front strip.
  const wide = (land: readonly Polygon[], w: number) => intersection(offset(offset(land, -w / 2 + 1e-3), w / 2 - 1e-3), land);
  // An island with paving on most of its sides is not a place to sit.
  const island = (q: Polygon) => { const ring = difference(offset([q], STEP), [q]); return totalArea(intersection(ring, [...parking, ...lay.stalls])) > totalArea(ring) * 0.6; };
  const homesNeed = input.homes > 0 && !town_, usable = homesNeed ? wide(kept.length ? difference(yard, kept) : yard, p['amenity.width']).filter((q) => polygonArea(q) >= p['amenity.least'] && !island(q)) : [], amenityNeed = homesNeed ? input.shared?.area ?? input.homes * p['amenity.home'] : 0;
  // The part nearest the doors is the shared space; the rest stays open lawn.
  const amenity: Polygon[] = [], doorAt = input.shared?.at ? [input.shared.at] : lay.doors.map((d) => d.at), near = (q: Polygon) => least(doorAt.map((d) => away(d, q)));
  let still = amenityNeed;
  for (const q of [...usable].sort((a, b) => near(a) - near(b))) {
    if (still <= 0) break;
    let part = [q];
    if (polygonArea(q) > still * 1.1) {
      const b = bounds(q.outer), door = [...doorAt].sort((a, c) => away(a, q) - away(c, q))[0] ?? middle(q), c = [...q.outer].sort((a, c) => gap(a, door) - gap(c, door))[0]!;
      let lo = 0, hi = 2 * (b.maxX - b.minX + b.maxY - b.minY);
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2, t = wide(intersection([q], [box(c, m, m)]), p['amenity.width']); if (totalArea(t) >= still) { hi = m; part = t; } else lo = m; }
    }
    const got = part.filter((x) => polygonArea(x) >= Math.min(p['amenity.least'], still));
    amenity.push(...got); still -= totalArea(got);
  }

  // Landform: a low berm between the parking and a street, where the land is wide enough for its slopes.
  const pads = [...lay.stalls, ...(lay.loading ? [lay.loading] : []), ...(lay.moreLoading ?? [])], berms: Berm[] = [];
  if (!input.rowsOnly && pads.length && roadside.length) {
    const room = difference(offset(yard, -BY), [...amenity, ...kept, ...offset(paved, BY)]), long = 2 * g['gap.least'];
    for (const s of roadside) {
      const l = gap(s.a, s.b), u = pt((s.b.x - s.a.x) / l, (s.b.y - s.a.y) / l), side = inward(s);
      for (let i = 0, k = Math.floor(l / long); i < k; i++) for (const depth of [g['berm.height'], g['berm.least']].map((h) => h * g['berm.slope'] + 2 * BY + 0.5)) {
        const at = ((i + 0.5) * l) / k, c = pt(s.a.x + u.x * at + side.x * depth, s.a.y + u.y * at + side.y * depth);
        if (farFrom(c, pads, 0) && !farFrom(c, pads, 4 * p['strip.street'])) { const b = bermAt(c, u, room, g, i % 2 ? 1 : -1); if (b && berms.every((o) => farFrom(c, [o.base], long / 2))) { berms.push(b); break; } }
      }
    }
  }

  // Trees: each clear of paving, walks, buildings, street corners and other trees, and each with its own soil.
  const room = union(soft).map((q) => ({ q, left: polygonArea(q) * p['soil.depth'] })), trees: Plant[] = [], ends = roadside.flatMap((s) => roadside.filter((t) => t !== s && gap(s.b, t.a) < 1).map((t) => t.a));
  const soilAt = (c: Pt, kind: PlantKind) => room.find((r) => r.left >= g[`${kind}.soil`] - 1e-9 && pointInPolygon(c, r.q));
  const clear = (c: Pt) => nearest(c, [...o, o[0]!]) >= p['tree.walk'] && ends.every((e) => gap(e, c) >= g['corner.clear']) && farFrom(c, treesOff, 0.01) && farFrom(c, parking, p['tree.paving']) && farFrom(c, paved, p['tree.walk']) && farFrom(c, bodies, p['tree.building']);
  const nudges = [0, 0.7, -0.7, 1.4, -1.4], plant = (c: Pt, along = f.u, out = f.n) => {
    for (const j of nudges) for (const i of nudges) {
      const q = pt(c.x + along.x * i + out.x * j, c.y + along.y * i + out.y * j), land = soilAt(q, 'medium');
      if (land && clear(q) && trees.every((t) => gap(t, q) >= p['tree.spacing.least'] - 1e-6)) { trees.push({ ...q, kind: 'medium', row: true }); land.left -= g['medium.soil']; return true; }
    }
    return false;
  };
  // Formal rows stand only in the islands and along the edges of the parking, and only as many sides as the checks ask for.
  for (const t of lay.islandTrees ?? []) plant(t);
  const beside = () => trees.filter((t) => !farFrom(t, parking, p['strip.street'])).length, need = Math.ceil(lay.stalls.length / p['tree.stalls'] - 1e-9), middles = lay.stalls.map(middle);
  const farthest = () => (middles.length ? Math.max(...middles.map((m) => least(trees.map((t) => gap(t, m))))) : 0), short = () => !town_ && (beside() < need || farthest() > p['tree.far']);
  // The sides beside other land first: the street side is better in groups, with views between them.
  for (const spacing of [p['tree.spacing'], p['tree.spacing.least']]) for (const s of [...houses, ...roadside]) if (short()) {
    const l = gap(s.a, s.b), u = pt((s.b.x - s.a.x) / l, (s.b.y - s.a.y) / l), n = inward(s), k = Math.max(1, Math.round(l / spacing));
    for (let i = 0; i < k; i++) { const at = ((i + 0.5) * l) / k, c = pt(s.a.x + u.x * at + n.x * p['tree.paving'], s.a.y + u.y * at + n.y * p['tree.paving']); if (!farFrom(c, parking, p['strip.street'])) plant(c, u, n); }
  }
  // Still short: a row in the open land along the paving, which shades the spaces without taking any.
  const kerbs = town_ || beside() >= need ? [] : offset(parking, p['tree.paving'] + 0.05).flatMap((q) => q.outer.map((a, i) => ({ a, b: q.outer[(i + 1) % q.outer.length]! }))).sort((s, t) => gap(t.a, t.b) - gap(s.a, s.b));
  for (const { a, b } of kerbs) if (beside() < need) {
    const l = gap(a, b), u = pt((b.x - a.x) / (l || 1), (b.y - a.y) / (l || 1));
    for (let x = p['tree.spacing.least'] / 2; x < l; x += p['tree.spacing.least'] / 2) plant(pt(a.x + u.x * x + u.y * 0.05, a.y + u.y * x - u.x * 0.05), u, pt(u.y, -u.x));
  }

  // Screens: a low hedge where parking faces a street or other land, broken by the beds of the groups below.
  const line = (s: readonly { a: Pt; b: Pt }[], d: number) => s.flatMap((x) => bufferLine([x.a, x.b], d));
  const clearOfWalks = [...offset(paved, BY), ...kept];
  const facing = pads.length && roadside.length ? intersection(offset(pads, HEDGE + BY), line(roadside, Math.max(p['strip.street'], town['strip.street']?.value ?? 0) + BY)) : [];
  const screens = [
    ...(facing.length ? difference(intersection(difference(facing, offset(pads, BY)), soft), clearOfWalks) : []),
    ...(!town_ && houses.length ? difference(intersection(intersection(difference(line(houses, HEDGE + BY), line(houses, BY)), soft), offset(parking, 2 * p['strip.street'])), clearOfWalks) : []),
  ].filter((q) => polygonArea(q) > HEDGE);

  // Snow is set aside before the groups: open land by the paving, behind the front, off the hedges, trees and the shared space; beside houses only where nothing else is left.
  const hardArea = totalArea(parking) + totalArea(paved), wanted = hardArea * p['snow.share'], snow: Polygon[] = [];
  if (!town_ && parking.length) {
    const front = main ? roadside.filter((s) => nearest(mid(s), main.points) < main.width / 2 + 1.5) : [], away_ = p['strip.street'];
    const open = difference(intersection(yard, offset(parking, 3 * p['snow.width'])), [...line(front, away_), ...offset(screens, BY), ...trees.map((t) => box(t, 2 * TRUNK, 2 * TRUNK)), ...amenity, ...kept, ...berms.map((b) => b.base), ...offset(paved, BY)]);
    const by = houses.length ? line(houses, 3 * p['snow.width']) : [], first = by.length ? difference(open, by) : open, rest = by.length ? intersection(open, by) : [];
    let left = wanted;
    for (const land of [first, rest]) for (const q of wide(land, p['snow.width']).sort((a, b) => polygonArea(b) - polygonArea(a))) { if (left <= 0 || polygonArea(q) < HEAP) continue; snow.push(q); left -= polygonArea(q); }
  }

  // Everywhere else, uneven groups: evergreens round the service places and on the north and west, small flowering trees
  // by the doors, large shade trees at the ends of the street side. The middle of a lawn stays open.
  const beds: Polygon[] = [], shrubs: Pt[] = [], seatWalls: Polygon[] = [], planters: Polygon[] = [], rows = [...trees];
  if (!input.rowsOnly) {
    const area = difference(offset(soft, -p['tree.walk']), [...offset(parking, p['tree.paving']), ...offset(paved, p['tree.walk']), ...offset(bodies, p['tree.building']), ...offset(snow, TRUNK), ...treesOff]);
    const service = [lay.loading, lay.waste].filter((q): q is Polygon => !!q), c0 = centroid(o), tips = sides.flatMap((s) => (onStreet(s) ? [s.a, s.b] : [])), by = lay.doors.map((d) => d.at), rowEnds = town_ ? bodies.flatMap((b) => b.outer) : [];
    const rim = (c: Pt) => least(soft.filter((q) => pointInPolygon(c, q)).flatMap((q) => [q.outer, ...q.holes].map((r) => nearest(c, [...r, r[0]!]))));
    const place = (c: Pt): GroupPlace | null => {
      const near = [...sides].map((s) => ({ s, d: nearest(c, [s.a, s.b]) })).sort((a, b) => a.d - b.d)[0]!, angle = Math.atan2(near.s.b.y - near.s.a.y, near.s.b.x - near.s.a.x), cold = c.y - c0.y > c.x - c0.x, inner = rim(c);
      if (inner > OPEN || (amenity.some((q) => pointInPolygon(c, q)) && inner > OPEN / 2)) return null;
      const most = inner < 2 ? 5 : 7;
      if (service.length && !farFrom(c, service, g['gap.least'] * 0.75)) return { rank: 0, main: 'evergreen', second: 'small', angle, most };
      if (tips.some((t) => gap(t, c) < g['gap.least'])) return { rank: 1, main: town_ ? 'small' : 'large', second: town_ ? 'medium' : 'small', angle, most };
      if (!town_ && by.some((t) => gap(t, c) < g['gap.least'] * 0.75)) return { rank: 2, main: 'small', second: 'medium', angle, most: 3 };
      if (town_ && rowEnds.some((t) => gap(t, c) < g['gap.least'] / 2)) return { rank: 2, main: 'small', second: cold ? 'evergreen' : 'medium', angle, most };
      if (near.d < g['gap.least'] / 2 && houses.includes(near.s)) return cold ? { rank: 3, main: 'evergreen', second: 'medium', angle, most } : { rank: 3, main: 'medium', second: 'evergreen', angle, most };
      return { rank: 4, main: cold ? 'medium' : 'large', second: 'small', angle, most };
    };
    // A wide crown needs a wide bed, and stands farther from a wall than a small one.
    const allowed = (c: Pt, kind: PlantKind) => !!soilAt(c, kind) && ends.every((e) => gap(e, c) >= g['corner.clear']) && rim(c) >= g[`${kind}.bed`] / 2 - 0.01 && farFrom(c, bodies, Math.max(p['tree.building'], g[`${kind}.width`] * CROWN));
    const spent = new Map<string, (typeof room)[number]>(), id = (c: Pt) => `${c.x},${c.y}`;
    const take = (c: Pt, kind: PlantKind, back = false) => { const r = back ? spent.get(id(c)) : soilAt(c, kind); if (!r) return; r.left += (back ? 1 : -1) * g[`${kind}.soil`]; spent.set(id(c), r); };
    const groups = plantGroups({ area, trees: rows, place, allowed, take, between: 1.9 * g['gap.least'], params: g }), offBed = [...offset(parking, g['shrub.curb']), ...offset(paved, BY), ...bodies, ...snow, ...kept];
    for (const t of groups) { trees.push(...t); beds.push(...bedFor(t, g, soft, offBed)); }
    // A bed along the foot of an apartment building, and one at each corner of a townhouse row.
    const foot = input.use === 'apartment' ? offset(bodies, g['base.width']) : town_ ? intersection(offset(bodies, g['base.width']), rowEnds.map((c) => box(c, 2 * g['base.width'], 2 * g['base.width']))) : [];
    if (foot.length) beds.push(...difference(intersection(foot, soft), [...offBed, ...amenity]).filter((q) => polygonArea(q) > g['base.width']));
    const merged = union(beds);
    beds.splice(0, beds.length, ...merged);
    shrubs.push(...shrubsIn(beds, trees, g));
    // Seat walls on the edge of a bed, facing the open middle of the shared space.
    for (const lawn of [...amenity, ...green].filter((q) => polygonArea(q) >= p['amenity.least'])) {
      const heart = labelPoint(lawn), near = groups.map((t) => centroidOf(t)).filter((c) => gap(c, heart) < 2 * g['gap.least']).sort((a, b) => gap(a, heart) - gap(b, heart)).slice(0, 2);
      for (const c of near) {
        const l = gap(c, heart) || 1, n = pt((heart.x - c.x) / l, (heart.y - c.y) / l), u = pt(-n.y, n.x);
        for (let d = 0.5; d < l - 1; d += 0.5) {
          const q = box(pt(c.x + n.x * d, c.y + n.y * d), g['seat.length'], g['seat.width'], u, n);
          if (totalArea(intersection([q], [...beds, ...seatWalls])) < 1e-3 && farFrom(middle(q), trees.map((t) => box(t, 1, 1)), 0.5)) { if (whole(q, soft)) seatWalls.push(q); break; }
        }
      }
    }
    if (patio) {
      const [a, b, , d] = patio.outer as [Pt, Pt, Pt, Pt], w = gap(a, b), h = gap(a, d), u = pt((b.x - a.x) / w, (b.y - a.y) / w), n = pt((d.x - a.x) / h, (d.y - a.y) / h), c = middle(patio), wide = w >= h, [x, y, L] = wide ? [u, n, w] : [n, u, h];
      for (const k of [-1, 1]) planters.push(box(pt(c.x + x.x * k * (L / 2 - g['planter.width'] / 2 - BY), c.y + x.y * k * (L / 2 - g['planter.width'] / 2 - BY)), g['planter.width'], g['planter.length'], x, y));
    }
  }

  const hedges = difference(screens, beds).filter((q) => polygonArea(q) > HEDGE);

  const checks: LandscapeCheck[] = [], guide = (k: (typeof KEYS)[number]) => { return cite(LANDSCAPE_DEFAULTS, `design.landscape.${k}`); };
  const add = (item: LandscapeCheck['item'], label: string, provided: number, required: number | null, unit: string, sense: 'least' | 'most', basis: LandscapeCheck['basis'], source: string, slack = 0) =>
    checks.push({ item, label, provided, required, unit, sense, basis, source, status: required === null ? 'none' : (sense === 'least' ? provided >= required - slack : provided <= required + slack) ? 'meets' : 'below' });
  const none = 'No rule found';
  if (!town_ && lay.stalls.length) {
    add('trees', 'Trees by the parking', beside(), need, '', 'least', 'guideline', guide('tree.stalls'));
    add('treeDistance', 'Farthest space to a tree', farthest(), p['tree.far'], 'm', 'most', 'guideline', guide('tree.far'));
    add('run', 'Most spaces without an island', lay.longestRun ?? 0, null, '', 'most', 'none', none);
  }
  const strip = (s: readonly { a: Pt; b: Pt }[], things: readonly Polygon[]) => least(s.flatMap((x) => things.flatMap((q) => [least(q.outer.map((v) => nearest(v, [x.a, x.b]))), least([x.a, x.b].map((v) => least([nearest(v, [...q.outer, q.outer[0]!])])))])));
  if (!town_ && pads.length) {
    const st = strip(roadside, pads), ho = strip(houses, parking), law = town['strip.street'], lawH = town['strip.houses'];
    if (Number.isFinite(st)) add('streetStrip', 'Strip by the street', st, law?.value ?? p['strip.street'], 'm', 'least', law ? 'by-law' : 'guideline', law?.source ?? guide('strip.street'), 0.02);
    if (Number.isFinite(ho)) add('houseStrip', 'Strip beside other land', ho, lawH?.value ?? null, 'm', 'least', lawH ? 'by-law' : 'none', lawH?.source ?? none, 0.02);
  }
  const softArea = totalArea(soft), share = town['share.min'];
  add('share', 'Planted share', (100 * softArea) / polygonArea(block), share?.value ?? null, '%', 'least', share ? 'by-law' : 'none', share?.source ?? none);
  if (homesNeed && !input.shared) add('amenity', 'Shared outdoor space', totalArea(amenity), amenityNeed, 'm\u00b2', 'least', 'guideline', guide('amenity.home'));
  if (input.green) add('amenity', 'Shared green', input.green.area, input.green.needed, 'm\u00b2', 'least', 'guideline', input.green.source);
  if (!town_) {
    add('snow', 'Snow storage', totalArea(snow), wanted, 'm\u00b2', 'least', 'guideline', guide('snow.share'));
    add('bicycles', 'Bicycle racks by the doors', racks.length, doorsOf.filter((d, i) => d.length && (!lay.racksFor || lay.racksFor.includes(bodies[i]!))).length, '', 'least', 'guideline', guide('bicycle.far'));
  }
  return { yard, walkways, patio, racks, ...(input.utility ? { transformer: spotOf ?? null } : {}), trees, beds, shrubs, berms, seatWalls, planters, hedges, snow, amenity, soft: softArea, hard: hardArea, checks };
}

/** The rule in force behind a check. */
const LAW_OF: Partial<Record<LandscapeCheck['item'], TownKey>> = { share: 'share.min', streetStrip: 'strip.street', houseStrip: 'strip.houses' };
/** A by-law rule in force that the planting falls short of fails the design. Guidelines stay on the block's card. */
export function plantingViolations(land: BlockLandscape, town: TownRules, block: { id: string; label: string }): Violation[] {
  return land.checks.flatMap((c) => {
    const rule = c.status === 'below' && c.basis === 'by-law' && c.required !== null ? town[LAW_OF[c.item]!]?.rule : undefined;
    return rule ? [{ ruleId: rule.id, title: `${block.label}: ${c.label.toLowerCase()} is below the by-law`, citation: rule.citation, comparator: 'min' as const, unit: c.unit === '%' ? 'percent' as const : c.unit === 'm' ? 'm' as const : 'm2' as const, required: c.required!, provided: c.provided, delta: c.provided - c.required!, geometryRef: block.id }] : [];
  });
}

/** The most and the fewest spaces between two islands that are tried (search steps, not a standard). */
const RUN_MOST = 14, RUN_LEAST = 6;

/** Lay a block out with islands at the row ends, then with as many more as the trees by the parking ask for. Keeps the first layout that has them, or the nearest. */
export function withTrees<T extends { stalls: readonly Polygon[] }>(lay: (every: number) => T | null, plant: (plan: T, rowsOnly?: boolean) => BlockLandscape, more = true): { plan: T; land: BlockLandscape } | null {
  let best: { plan: T; land: BlockLandscape } | null = null, short = Infinity, every = 0;
  for (;;) {
    const plan = lay(every);
    if (plan) {
      const land = plant(plan, true), t = land.checks.find((c) => c.item === 'trees'), d = land.checks.find((c) => c.item === 'treeDistance');
      const miss = Math.max(0, (t?.required ?? 0) - (t?.provided ?? 0)) + (d?.status === 'below' ? 1 : 0);
      if (miss < short) { best = { plan, land }; short = miss; }
      if (!miss) break;
      if (!every) { every = Math.max(RUN_LEAST, Math.min(RUN_MOST, Math.floor(plan.stalls.length / miss))); if (more) continue; break; }
    }
    if (!more || every === RUN_LEAST) break;
    every = RUN_LEAST;
  }
  return best && { plan: best.plan, land: plant(best.plan) };
}
