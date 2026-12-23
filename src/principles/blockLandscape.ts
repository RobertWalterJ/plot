/**
 * The planting and paved places inside a laid-out block (SPEC Phase 17): trees with their soil, screens, a patio, bicycle
 * racks, shared outdoor space and snow storage, with a check of each against the by-law and the guidelines.
 *
 * The layouts leave the room first (`plantingRoom`), then `planLandscape` fills the open land they made. A municipality's
 * rows in force come from rulesets/block-planting; every other number is an adjustable default from
 * rulesets/plot-design-defaults/block-landscape.json, with its source. Where neither has a rule, the check says so. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/block-landscape.json' with { type: 'json' };
import { bounds, bufferLine, difference, intersection, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';
import type { PlantingRoom } from './shopsBlock.ts';

export const LANDSCAPE_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['tree.stalls', 'tree.far', 'tree.soil', 'soil.depth', 'tree.paving', 'tree.walk', 'tree.building', 'tree.spacing', 'tree.spacing.least', 'tree.spacing.lawn', 'island.width', 'strip.street', 'through.spaces', 'through.strip', 'amenity.home', 'amenity.least', 'amenity.width', 'snow.share', 'snow.width', 'bicycle.length', 'bicycle.width', 'bicycle.far', 'waste.width', 'patio.width', 'patio.depth', 'walk.width'] as const;
export type LandscapeParams = Record<(typeof KEYS)[number], number>;
export const landscapeParams = (rules: LoadedRuleset = LANDSCAPE_DEFAULTS): LandscapeParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.landscape.${k}`).value])) as LandscapeParams;

export type LandscapeUse = 'commercial' | 'mixed_use' | 'apartment' | 'townhouse';

/** What a municipality's by-law asks of a block, where it has a rule: each with where it is written. */
export type TownKey = 'share.min' | 'strip.street' | 'strip.houses' | 'amenity.home';
const cite = (rules: LoadedRuleset, id: string) => { const c = rules.rules.get(id)!.rule.citation; return `${c.document}, ${c.clause}`; };
export type TownRules = Partial<Record<TownKey, { value: number; source: string }>>;
export function townRules(rules: LoadedRuleset, use: LandscapeUse): TownRules {
  const out: TownRules = {};
  for (const k of ['share.min', 'strip.street', 'strip.houses', 'amenity.home'] as const) {
    const id = `planting.${k}`, r = rules.rules.has(id) ? resolveIfApplicable(rules, id, { use }) : null;
    if (r) out[k] = { value: r.value, source: cite(rules, id) };
  }
  return out;
}

/** The room a layout keeps for planting. Where the person favours parking, only what the by-law asks is kept. */
export function plantingRoom(p: LandscapeParams, town: TownRules, o: { homes?: number; every?: number; favour?: 'parking' } = {}): PlantingRoom {
  const own = o.favour !== 'parking', rate = town['amenity.home']?.value ?? (own ? p['amenity.home'] : 0), want = (o.homes ?? 0) * rate;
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
  /** Drawn over the open land, not areas of their own. */
  trees: Pt[];
  hedges: Polygon[];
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
  town: TownRules;
  lay: {
    bodies: readonly Polygon[]; parking: readonly Polygon[]; walkways: readonly Polygon[]; green?: readonly Polygon[]; yard: readonly Polygon[];
    stalls: readonly Polygon[]; loading?: Polygon | null; doors: readonly { at: Pt; out: Pt }[]; islandTrees?: readonly Pt[]; longestRun?: number; /** The buildings that need a bicycle rack; every one with a door where left out. */ racksFor?: readonly Polygon[];
  };
  homes: number;
  /** Shops on the ground floor, for a patio. */
  shops: boolean;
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
const least = (list: readonly number[]) => list.reduce((a, b) => Math.min(a, b), Infinity);

/** Plant the open land of a laid-out block. The parts still cover the block once: what is paved here comes out of the yard or the walk it stands on. */
export function planLandscape(input: LandscapeInput): BlockLandscape {
  const { block, params: p, town, lay, streets } = input, o = block.outer, parking = [...lay.parking], bodies = [...lay.bodies], green = [...(lay.green ?? [])];
  const sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! })).filter((s) => gap(s.a, s.b) > 1), mid = (s: { a: Pt; b: Pt }) => pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2);
  const onStreet = (s: { a: Pt; b: Pt }) => streets.some((r) => nearest(mid(s), r.points) < r.width / 2 + 1.5), roadside = sides.filter(onStreet), houses = sides.filter((s) => !onStreet(s));
  const main = [...streets].sort((a, b) => b.width - a.width)[0], f = main ? frontOf(block, main.points, main.points[0]!) : { u: pt(1, 0), n: pt(0, 1), a: o[0]!, length: 0, lead: 0 };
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
  const soft = [...yard, ...green], paved = [...walkways, ...racks, ...(patio ? [patio] : [])];

  // Trees: each clear of paving, walks, buildings and other trees, and each with its own soil.
  const room = union(soft).map((q) => ({ q, left: Math.floor((polygonArea(q) * p['soil.depth']) / p['tree.soil'] + 1e-9) })), trees: Pt[] = [];
  const fits = (c: Pt) => {
    const land = room.find((r) => r.left > 0 && pointInPolygon(c, r.q));
    if (!land || trees.some((t) => gap(t, c) < p['tree.spacing.least'] - 1e-6) || nearest(c, [...o, o[0]!]) < p['tree.walk']) return null;
    return farFrom(c, parking, p['tree.paving']) && farFrom(c, paved, p['tree.walk']) && farFrom(c, bodies, p['tree.building']) ? land : null;
  };
  const nudges = [0, 0.7, -0.7, 1.4, -1.4], plant = (c: Pt, along = f.u, out = f.n) => {
    for (const j of nudges) for (const i of nudges) { const q = pt(c.x + along.x * i + out.x * j, c.y + along.y * i + out.y * j), land = fits(q); if (land) { trees.push(q); land.left--; return true; } }
    return false;
  };
  for (const t of lay.islandTrees ?? []) plant(t);
  const edge = (spacing: number, by?: readonly Polygon[]) => { for (const s of sides) {
    const l = gap(s.a, s.b), u = pt((s.b.x - s.a.x) / l, (s.b.y - s.a.y) / l), side = pointInPolygon(pt(mid(s).x - u.y * 0.05, mid(s).y + u.x * 0.05), block) ? 1 : -1, n = pt(-u.y * side, u.x * side), k = Math.max(1, Math.round(l / spacing));
    for (let i = 0; i < k; i++) { const at = ((i + 0.5) * l) / k, c = pt(s.a.x + u.x * at + n.x * p['tree.paving'], s.a.y + u.y * at + n.y * p['tree.paving']); if (!by || !farFrom(c, by, p['strip.street'])) plant(c, u, n); }
  } };
  edge(p['tree.spacing']);
  // Trees in the parking area or in the strip along it are the ones that count toward it.
  const beside = () => trees.filter((t) => !farFrom(t, parking, p['strip.street'])).length, need = Math.ceil(lay.stalls.length / p['tree.stalls'] - 1e-9), middles = lay.stalls.map(middle);
  const farthest = () => (middles.length ? Math.max(...middles.map((m) => least(trees.map((t) => gap(t, m))))) : 0);
  if (!town_ && (beside() < need || farthest() > p['tree.far'])) edge(p['tree.spacing.least'], parking);
  // Still short: a row in the open land along the paving, which shades the spaces without taking any.
  const kerbs = town_ || beside() >= need ? [] : offset(parking, p['tree.paving'] + 0.05).flatMap((q) => q.outer.map((a, i) => ({ a, b: q.outer[(i + 1) % q.outer.length]! }))).sort((s, t) => gap(t.a, t.b) - gap(s.a, s.b));
  for (const { a, b } of kerbs) if (beside() < need) {
    const l = gap(a, b), u = pt((b.x - a.x) / (l || 1), (b.y - a.y) / (l || 1));
    for (let x = p['tree.spacing.least'] / 2; x < l; x += p['tree.spacing.least'] / 2) plant(pt(a.x + u.x * x + u.y * 0.05, a.y + u.y * x - u.x * 0.05), u, pt(u.y, -u.x));
  }
  // Lawns: a row round the edge at the spacing for open ground, with the middle left open.
  const rim = (c: Pt) => soft.some((q) => pointInPolygon(c, q) && [q.outer, ...q.holes].some((r) => nearest(c, [...r, r[0]!]) < p['tree.spacing.lawn'] / 2 + 1));
  const lawn = p['tree.spacing.lawn'], xs = o.map((v) => (v.x - f.a.x) * f.u.x + (v.y - f.a.y) * f.u.y), ys = o.map((v) => (v.x - f.a.x) * f.n.x + (v.y - f.a.y) * f.n.y);
  for (let x = least(xs) + lawn / 2; x < Math.max(...xs); x += lawn) for (let y = least(ys) + lawn / 2; y < Math.max(...ys); y += lawn) {
    const c = pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y);
    if (rim(c) && trees.every((t) => gap(t, c) > lawn * 0.8)) plant(c);
  }

  // Screens: a low hedge where parking faces a street, a hedge or fence along the houses.
  const line = (s: readonly { a: Pt; b: Pt }[], d: number) => s.flatMap((x) => bufferLine([x.a, x.b], d));
  const clearOfWalks = offset(paved, BY), pads = [...lay.stalls, ...(lay.loading ? [lay.loading] : [])];
  const facing = pads.length && roadside.length ? intersection(offset(pads, HEDGE + BY), line(roadside, Math.max(p['strip.street'], town['strip.street']?.value ?? 0) + BY)) : [];
  const hedges = [
    ...(facing.length ? difference(intersection(difference(facing, offset(pads, BY)), soft), clearOfWalks) : []),
    ...(!town_ && houses.length ? difference(intersection(difference(line(houses, HEDGE + BY), line(houses, BY)), soft), clearOfWalks) : []),
  ].filter((q) => polygonArea(q) > HEDGE);

  // Shared outdoor space: land wide enough to use, large enough to count, and not a front strip.
  const wide = (land: readonly Polygon[], w: number) => intersection(offset(offset(land, -w / 2 + 1e-3), w / 2 - 1e-3), land);
  const homesNeed = input.homes > 0 && !town_, usable = homesNeed ? wide(yard, p['amenity.width']).filter((q) => polygonArea(q) >= p['amenity.least']) : [], amenityNeed = homesNeed ? input.homes * (town['amenity.home']?.value ?? p['amenity.home']) : 0;
  // The part nearest the doors is the shared space; the rest stays open lawn.
  const amenity: Polygon[] = [], doorAt = lay.doors.map((d) => d.at), near = (q: Polygon) => least(doorAt.map((d) => away(d, q)));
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

  // Snow: open land by the paving, behind the front, off the hedges, trees and the shared space; beside houses only where nothing else is left.
  const hardArea = totalArea(parking) + totalArea(paved), wanted = hardArea * p['snow.share'], snow: Polygon[] = [];
  if (!town_ && parking.length) {
    const front = main ? roadside.filter((s) => nearest(mid(s), main.points) < main.width / 2 + 1.5) : [], away_ = p['strip.street'];
    const open = difference(intersection(yard, offset(parking, 3 * p['snow.width'])), [...line(front, away_), ...offset(hedges, BY), ...trees.map((t) => box(t, 2 * TRUNK, 2 * TRUNK)), ...amenity, ...offset(paved, BY)]);
    const by = houses.length ? line(houses, 3 * p['snow.width']) : [], first = by.length ? difference(open, by) : open, rest = by.length ? intersection(open, by) : [];
    let left = wanted;
    for (const land of [first, rest]) for (const q of wide(land, p['snow.width']).sort((a, b) => polygonArea(b) - polygonArea(a))) { if (left <= 0 || polygonArea(q) < HEAP) continue; snow.push(q); left -= polygonArea(q); }
  }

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
  if (homesNeed) { const law = town['amenity.home']; add('amenity', 'Shared outdoor space', totalArea(amenity), amenityNeed, 'm\u00b2', 'least', law ? 'by-law' : 'guideline', law?.source ?? guide('amenity.home')); }
  if (input.green) add('amenity', 'Shared green', input.green.area, input.green.needed, 'm\u00b2', 'least', 'guideline', input.green.source);
  if (!town_) {
    add('snow', 'Snow storage', totalArea(snow), wanted, 'm\u00b2', 'least', 'guideline', guide('snow.share'));
    add('bicycles', 'Bicycle racks by the doors', racks.length, doorsOf.filter((d, i) => d.length && (!lay.racksFor || lay.racksFor.includes(bodies[i]!))).length, '', 'least', 'guideline', guide('bicycle.far'));
  }
  return { yard, walkways, patio, racks, trees, hedges, snow, amenity, soft: softArea, hard: hardArea, checks };
}

/** The most and the fewest spaces between two islands that are tried (search steps, not a standard). */
const RUN_MOST = 14, RUN_LEAST = 6;

/** Lay a block out with islands at the row ends, then with as many more as the trees by the parking ask for. Keeps the first layout that has them, or the nearest. */
export function withTrees<T extends { stalls: readonly Polygon[] }>(lay: (every: number) => T | null, plant: (plan: T) => BlockLandscape, more = true): { plan: T; land: BlockLandscape } | null {
  let best: { plan: T; land: BlockLandscape } | null = null, short = Infinity, every = 0;
  for (;;) {
    const plan = lay(every);
    if (plan) {
      const land = plant(plan), t = land.checks.find((c) => c.item === 'trees'), d = land.checks.find((c) => c.item === 'treeDistance');
      const miss = Math.max(0, (t?.required ?? 0) - (t?.provided ?? 0)) + (d?.status === 'below' ? 1 : 0);
      if (miss < short) { best = { plan, land }; short = miss; }
      if (!miss) break;
      if (!every) { every = Math.max(RUN_LEAST, Math.min(RUN_MOST, Math.floor(plan.stalls.length / miss))); if (more) continue; break; }
    }
    if (!more || every === RUN_LEAST) break;
    every = RUN_LEAST;
  }
  return best;
}
