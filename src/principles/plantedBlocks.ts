/**
 * Laid-out blocks with their planting (SPEC Phase 17). Each kind of block is laid out with room for trees first, more
 * islands are added until the trees by the parking are there, and the same block is laid out with parking favoured, so
 * the person sees what the planting cost. Pure functions.
 */
import { difference, offset, pointInPolygon, polygonArea, pt, totalArea } from '../geometry/index.ts';
import type { RowStandards } from '../generators/parking/index.ts';
import { amenityBuilding, amenityChecks, type AmenityMade, type AmenityNeed } from './amenity.ts';
import { apartmentBlock, parkingLevel, type AmenityPlan, type ApartmentPlan } from './apartmentBlock.ts';
import { planLandscape, plantingRoom, withTrees, type BlockLandscape, type LandscapeParams, type LandscapeUse, type TownRules } from './blockLandscape.ts';
import type { Crossing } from './blockWalks.ts';
import type { MainStreetPlan, MainStreetInput, BesideStreet } from './mainStreet.ts';
import { shopsBlock, type ParkingEdit, type ShopsInput, type ShopsPlan } from './shopsBlock.ts';
import { TOWNHOUSE_DEFAULTS, type TownhousePlan } from './townhouseBlock.ts';
import type { Polygon } from '../geometry/index.ts';
import { worstChecks } from './limits.ts';
import type { GarageParams } from './undergroundParking.ts';
import type { ServiceRules } from './siteServices.ts';
import type { WasteRoom } from './waste.ts';

type Open = { yard: Polygon[]; walkways: Polygon[]; green?: Polygon[]; crossings?: Crossing[] };
export interface PlantingRules {
  params: LandscapeParams; town: TownRules;
  /** Keep a place for a transformer. */
  utility?: Pick<ServiceRules, 'value'>;
  /** Join the public walkways that end at the block to its own walks, before anything is planted in their way. */
  join?: <T extends Open>(plan: T) => T;
}
const joined = <T extends Open>(r: PlantingRules, plan: T | null): T | null => (plan && r.join ? r.join(plan) : plan);
/** What the planting took, against the same block with parking favoured. */
export interface PlantingCost { spaces: number; homes: number; floor: number }
/** What room for the collection truck took, against the same block without it. Spaces past the number needed are not counted. */
const took = (a: { spaces: number; homes: number; floor: number } | null, b: { spaces: number; homes: number; floor: number } | null): PlantingCost | null => a && b && { spaces: a.spaces - b.spaces, homes: a.homes - b.homes, floor: Math.round(a.floor - b.floor) };
type Ground = { block: Polygon; streets: readonly BesideStreet[] };

const planted = <T extends { yard: Polygon[]; walkways: Polygon[] }>(g: Ground, use: LandscapeUse, r: PlantingRules, plan: T, lay: Parameters<typeof planLandscape>[0]['lay'], more: { homes: number; shops: boolean; green?: Parameters<typeof planLandscape>[0]['green']; shared?: Parameters<typeof planLandscape>[0]['shared']; rowsOnly?: boolean }, room?: WasteRoom): BlockLandscape =>
  planLandscape({ block: g.block, use, streets: g.streets, params: r.params, town: r.town, ...(r.utility ? { utility: r.utility } : {}), lay: { ...lay, ...(room?.enclosures[0] && !room.enclosures[0].inside ? { waste: room.enclosures[0].pad } : {}) }, ...more });
/** The plan with the open land and walks the planting left it. */
const withLand = <T extends { yard: Polygon[]; walkways: Polygon[] }>(plan: T, land: BlockLandscape): T => ({ ...plan, yard: land.yard, walkways: land.walkways });

/** The way the longest wall of the buildings runs, for a building of its own to stand square to. */
const along = (bodies: readonly Polygon[]) => { const d = bodies.flatMap(({ outer: o }) => o.map((a, i) => { const b = o[(i + 1) % o.length]!; return { x: b.x - a.x, y: b.y - a.y, l: Math.hypot(b.x - a.x, b.y - a.y) }; })).sort((a, b) => b.l - a.l)[0]; return d && d.l > 0 ? pt(d.x / d.l, d.y / d.l) : pt(1, 0); };
type Build = { bodies: readonly Polygon[]; lanes?: readonly Polygon[]; doors: readonly { at: { x: number; y: number } }[]; walk: number };
/** A plan with a shared amenity building in its open ground, or the plan as it was where there is no place for one. */
function withBuilding<T extends Open>(g: Ground, plan: T, area: number, b: Build) {
  const own = amenityBuilding({ yard: plan.yard, green: plan.green ?? [], bodies: b.bodies, walkways: plan.walkways, ...(b.lanes ? { lanes: b.lanes } : {}), doors: b.doors.map((d) => d.at), area, u: along(b.bodies), walk: b.walk, streets: g.streets.map((s) => s.points) });
  const cut = own && [own.polygon, ...own.walk];
  return { own, plan: cut ? { ...plan, yard: difference(plan.yard, cut), walkways: [...plan.walkways, ...own.walk], ...(plan.green ? { green: difference(plan.green, cut) } : {}) } : plan };
}
/** Shared ground that a door opens on, or comes within a step or two of (m2). */
const JOINS = 3;
/** Open ground tried for an amenity building, as a share of its floor: itself and the space around it (a search step, not a standard). */
const HALL_ROOM = 2;
const joinedTo = (ground: readonly Polygon[], at: { x: number; y: number } | undefined) => (at ? ground.filter((p) => offset([p], JOINS).some((o) => pointInPolygon(at, o))).reduce((s, p) => s + polygonArea(p), 0) : 0);

export function plantedShops(input: ShopsInput, rules: PlantingRules, withCost = true): { plan: ShopsPlan; land: BlockLandscape; cost: PlantingCost | null; wasteCost: PlantingCost | null } | null {
  const favour = input.edit?.favour, lay = (every: number, f = favour, waste = input.waste) => joined(rules, shopsBlock({ ...input, waste: waste ?? null, room: plantingRoom(rules.params, rules.town, { every, ...(f ? { favour: f } : {}) }) }));
  const best = withTrees(lay, (p, rowsOnly = false) => planted(input, 'commercial', rules, p, { ...p, bodies: p.buildings.map((b) => b.polygon) }, { homes: 0, shops: true, rowsOnly }, p.collection), !favour);
  if (!best) return null;
  const bare = withCost && !favour ? lay(0, 'parking') : null;
  const sum = (p: ShopsPlan | null) => p && { spaces: Math.min(p.stalls.length, Math.ceil(p.floor / input.params['parking.floor'] - 1e-6)), homes: 0, floor: p.floor };
  return { plan: withLand(best.plan, best.land), land: best.land, cost: bare && { spaces: bare.stalls.length - best.plan.stalls.length, homes: 0, floor: Math.round(bare.floor - best.plan.floor) }, wasteCost: withCost && input.waste ? took(sum(lay(0, favour, null)), sum(lay(0))) : null };
}

export function plantedFlats(asked: Parameters<typeof apartmentBlock>[0], rules: PlantingRules, garage: GarageParams | null = null): { plan: ApartmentPlan; land: BlockLandscape; cost: PlantingCost | null; wasteCost: PlantingCost | null } | null {
  // Where residents park is settled once, on the block before its trees.
  const level = garage ? parkingLevel({ ...asked, room: plantingRoom(rules.params, rules.town, { every: 0 }) }, garage) : null, input = { ...asked, below: level?.below ?? null };
  const favour = input.edit?.favour, own = input.building?.amenity?.place === 'building';
  const lay = (every: number, green: number, f = favour, waste = input.waste): ApartmentPlan | null => {
    const plan = joined(rules, apartmentBlock({ ...input, waste: waste ?? null, room: plantingRoom(rules.params, rules.town, { green, law, every, ...(f ? { favour: f } : {}) }) })), a = plan?.amenity;
    if (!plan || !a || !own || a.need.aim.indoor <= 0) return plan;
    const r = withBuilding(input, plan, a.need.aim.indoor, { bodies: plan.buildings.map((b) => b.polygon), doors: plan.doors, walk: input.shopsParams['width.walk'] });
    return { ...r.plan, amenity: { ...a, place: r.own ? 'building' : a.rooms.length ? a.place : null, apart: true, building: r.own, garden: r.own?.garden ?? null } };
  };
  /** Outdoor space still to find at the ground, beside what the terraces hold (m2). */
  const groundAim = (p: ApartmentPlan) => (p.amenity ? Math.max(p.amenity.need.aim.outdoor - p.amenity.terraces.reduce((s, t) => s + t.area, 0), p.amenity.need.ground?.area ?? 0, 0) : p.homes * rules.params['amenity.home']);
  const law = !!input.amenity && [15, 200].some((homes) => { const n = input.amenity!.need({ homes, zone: input.building?.zone ?? null, storeys: 6 }); return !!(n.outdoor?.law || n.total?.law); });
  const grow = (green: number) => withTrees((every) => lay(every, green), (p, rowsOnly = false) => planted(input, 'apartment', rules, p, { ...p, bodies: [...p.buildings.map((b) => b.polygon), ...(p.amenity?.building ? [p.amenity.building.polygon] : [])] }, { homes: p.homes, ...(p.amenity ? { shared: { area: groundAim(p), ...(p.amenity.garden ? { at: p.amenity.garden.at } : {}) } } : {}), shops: p.buildings.some((b) => b.front), rowsOnly }, p.collection), !favour);
  // Open land already there may hold the shared space; only where it does not does the building give way to it.
  let best = grow(0);
  if (best && totalArea(best.land.amenity) < groundAim(best.plan) - 0.5 && (!favour || law)) best = grow(groundAim(best.plan)) ?? best;
  // A building of its own that found no open ground asks the parking and the building to give way to it as well.
  const hall = best?.plan.amenity?.need.aim.indoor ?? 0;
  if (best && own && hall > 0 && !best.plan.amenity!.building) { const more = grow(groundAim(best.plan) + HALL_ROOM * hall); if (more?.plan.amenity?.building) best = more; }
  if (!best) return null;
  const bare = favour ? null : lay(0, 0, 'parking'), sum = (p: ApartmentPlan | null) => p && { spaces: Math.min(p.stalls.length, p.spacesNeeded), homes: p.homes, floor: p.shops };
  const note = level?.note ?? (level?.below && input.edit?.level !== 'underground' ? `Parking is underground: it adds ${level.more} homes over surface parking.` : level?.more && !level.below ? `Underground parking would add ${level.more} homes.` : null);
  const amenity = best.plan.amenity && finished(best.plan.amenity, best.plan, best.land, input.amenityTown ?? null);
  const plan = { ...withLand(best.plan, best.land), ...(amenity ? { amenity } : {}), ...(level?.more && !level.below ? { moreUnderground: level.more } : {}), notes: [...best.plan.notes, ...(note ? [note] : [])] };
  return { plan, land: best.land, cost: bare && { spaces: bare.stalls.length - best.plan.stalls.length, homes: bare.homes - best.plan.homes, floor: 0 }, wasteCost: input.waste ? took(sum(lay(0, 0, favour, null)), sum(lay(0, 0))) : null };
}

/** The amenity space of an apartment plan, measured and checked once its ground is planted. */
function finished(a: AmenityPlan, p: ApartmentPlan, land: BlockLandscape, town: string | null): AmenityPlan {
  const sum = (l: readonly { area: number }[]) => l.reduce((s, x) => s + x.area, 0), terrace = sum(a.terraces), ground = totalArea(land.amenity), b = a.building, near = joinedTo(land.amenity, a.garden?.at);
  const made: AmenityMade = {
    indoor: sum(a.rooms) + (b?.area ?? 0), terrace, ground, place: a.place, joined: terrace + near, doors: Math.max(a.doors.length, 1), edge: a.edge, roof: Math.max(0, ...a.terraces.map((t) => t.area)),
    // Rooms on one floor that stand side by side are one room; at the ground the largest speaks for them.
    room: Math.max(b?.area ?? 0, sum(a.rooms.filter((r) => r.level > 1)), ...a.rooms.filter((r) => r.level === 1).map((r) => r.area)),
    above: sum(a.rooms.filter((r) => r.level > 1)), ...(b || !a.apart ? {} : { noRoom: a.need.aim.indoor }),
    ...(a.lifts !== undefined ? { lifts: a.lifts } : {}), ...(b ? { walk: farthest(p.doors, b.door.at) } : {}),
  };
  return { ...a, made, checks: amenityChecks(a.need, made, town) };
}
const farthest = (doors: readonly { at: { x: number; y: number } }[], to: { x: number; y: number }) => Math.max(0, ...doors.map((d) => Math.hypot(d.at.x - to.x, d.at.y - to.y)));

/** The amenity space of the rows of a block, measured and checked: their shared green, and a building of its own where indoor space is wanted. */
export function townAmenity(plan: TownhousePlan, need: AmenityNeed, town: string | null): TownhousePlan {
  const b = plan.hall, made: AmenityMade = { indoor: b?.area ?? 0, terrace: 0, ground: totalArea(plan.green), place: b ? 'building' : null, ...(b || need.aim.indoor <= 0 ? {} : { noRoom: need.aim.indoor }), joined: joinedTo(plan.green, b?.garden.at), room: b?.area ?? 0, roof: 0, doors: 1, ...(b ? { walk: farthest(plan.rows.flatMap((r) => r.doors), b.door.at) } : {}) };
  return { ...plan, amenity: { need, made, checks: amenityChecks(need, made, town) } };
}

/** The parking court of a main street block, with or without room for trees. */
export function plantedMain(g: Ground & { rows: RowStandards | null; walk: number; loads: readonly { length: number; width: number }[]; edit?: ParkingEdit }, rules: PlantingRules, lay: (court?: MainStreetInput['court']) => MainStreetPlan | null): { plan: MainStreetPlan; land: BlockLandscape; cost: PlantingCost | null } | null {
  const favour = g.edit?.favour, court = (every: number, f = favour): MainStreetInput['court'] | undefined => (g.rows ? { rows: g.rows, walk: g.walk, loads: g.loads, room: plantingRoom(rules.params, rules.town, { every, ...(f ? { favour: f } : {}) }) } : undefined);
  const best = withTrees((every) => joined(rules, lay(court(every))), (p, rowsOnly = false) => planted(g, 'mixed_use', rules, p, { ...p, bodies: p.buildings.map((b) => b.polygon), racksFor: p.buildings.filter((b) => b.kind === 'mixed_use').map((b) => b.polygon) }, { homes: 0, shops: p.shops > 0, rowsOnly }), !favour && !!g.rows);
  if (!best) return null;
  const bare = favour || !g.rows ? null : lay(court(0, 'parking'));
  return { plan: withLand(best.plan, best.land), land: best.land, cost: bare && { spaces: bare.stalls.length - best.plan.stalls.length, homes: 0, floor: 0 } };
}

/** The parts of one block put back together: its rows as one plan, and its planting as one. */
export function joinTown(plans: readonly TownhousePlan[]): TownhousePlan | null {
  const dug = plans.flatMap((p) => (p.garage ? [p.garage] : [])), all = <K extends 'rows' | 'lanes' | 'parking' | 'walkways' | 'crossings' | 'stalls' | 'widths' | 'green' | 'yard'>(k: K) => plans.flatMap((p) => p[k] as unknown[]) as TownhousePlan[K], sum = (k: 'homes' | 'visitors' | 'visitorsNeeded' | 'greenArea' | 'greenNeeded') => plans.reduce((s, p) => s + p[k], 0);
  if (plans.length < 2) return plans[0] ?? null;
  return {
    rows: all('rows'), lanes: all('lanes'), ...(dug.length ? { garage: { ...dug[0]!, checks: worstChecks(dug.map((g) => g.checks)), outline: dug.flatMap((g) => g.outline), spaces: dug.reduce((t, g) => t + g.spaces, 0), capacity: dug.reduce((t, g) => t + g.capacity, 0), cost: [dug.reduce((t, g) => t + g.cost[0], 0), dug.reduce((t, g) => t + g.cost[1], 0)] as [number, number], ...(dug.length > 1 ? { more: dug.slice(1).map((g) => g.ramp) } : {}) } } : {}), parking: all('parking'), walkways: all('walkways'), crossings: all('crossings'), stalls: all('stalls'), widths: all('widths'), green: all('green'), yard: all('yard'),
    homes: sum('homes'), visitors: sum('visitors'), visitorsNeeded: sum('visitorsNeeded'), greenArea: sum('greenArea'), greenNeeded: sum('greenNeeded'), ...(plans.some((p) => p.shared) ? { shared: { homes: plans.reduce((s, p) => s + (p.shared?.homes ?? 0), 0), spaces: plans.reduce((s, p) => s + (p.shared?.spaces ?? 0), 0), underground: plans.some((p) => p.shared?.underground), visitors: plans.reduce((s, p) => s + (p.shared?.visitors ?? 0), 0) } } : {}), ...(plans.some((p) => p.moreUnderground) ? { moreUnderground: plans.reduce((s, p) => s + (p.moreUnderground ?? 0), 0) } : {}), deadEnd: Math.max(...plans.map((p) => p.deadEnd)), ...(plans.some((p) => p.hall) ? { hall: plans.find((p) => p.hall)!.hall! } : {}), notes: [...new Set(plans.flatMap((p) => p.notes))],
  };
}

/** Counts and areas add up over the parts; for a share or a distance the part farthest from its rule speaks for the block. */
export function joinLand(lands: readonly { land: BlockLandscape; area: number }[]): BlockLandscape {
  if (lands.length === 1) return lands[0]!.land;
  const all = <T>(f: (l: BlockLandscape) => readonly T[]) => lands.flatMap((x) => f(x.land)), whole = lands.reduce((s, x) => s + x.area, 0);
  const items = [...new Set(all((l) => l.checks.map((c) => c.item)))];
  return {
    yard: all((l) => l.yard), walkways: all((l) => l.walkways), patio: lands.find((x) => x.land.patio)?.land.patio ?? null, racks: all((l) => l.racks), ...(lands.some((x) => x.land.transformer !== undefined) ? { transformer: lands.find((x) => x.land.transformer)?.land.transformer ?? null } : {}), trees: all((l) => l.trees), hedges: all((l) => l.hedges), beds: all((l) => l.beds), shrubs: all((l) => l.shrubs), berms: all((l) => l.berms),
    seatWalls: all((l) => l.seatWalls), planters: all((l) => l.planters), snow: all((l) => l.snow), amenity: all((l) => l.amenity), soft: lands.reduce((s, x) => s + x.land.soft, 0), hard: lands.reduce((s, x) => s + x.land.hard, 0),
    checks: items.map((item) => {
      const own = lands.flatMap((x) => x.land.checks.filter((c) => c.item === item).map((c) => ({ c, area: x.area }))), first = own.find((x) => x.c.status === 'below')?.c ?? own.find((x) => x.c.required !== null)?.c ?? own[0]!.c;
      if (own.length === 1) return first;
      if (item === 'share') return { ...first, provided: own.reduce((s, x) => s + x.c.provided * x.area, 0) / whole };
      if (first.unit === 'm' || first.unit === '%' || item === 'run') { const least = first.sense === 'least'; return own.map((x) => x.c).filter((c) => (c.required === null) === (first.required === null)).sort((a, b) => (least ? a.provided - (a.required ?? 0) - b.provided + (b.required ?? 0) : b.provided - (b.required ?? 0) - a.provided + (a.required ?? 0)))[0]!; }
      return { ...first, provided: own.reduce((s, x) => s + x.c.provided, 0), required: first.required === null ? null : own.reduce((s, x) => s + (x.c.required ?? 0), 0) };
    }),
  };
}

/** `hall`: floor area of a shared amenity building to find a place for (m2), and how wide the walk to it is (m). */
export function plantedTown(g: Ground, rules: PlantingRules, own: TownhousePlan, hall?: { area: number; walk: number }): { plan: TownhousePlan; land: BlockLandscape } {
  const first = joined(rules, own)!, bodies = first.rows.map((r) => r.polygon), doors = first.rows.flatMap((r) => r.doors);
  const built = hall && hall.area > 0 ? withBuilding(g, first, hall.area, { bodies, doors, walk: hall.walk, lanes: difference(first.lanes, first.stalls) }) : null, plan = built?.own ? { ...built.plan, greenArea: totalArea(built.plan.green), hall: built.own } : first;
  const c = TOWNHOUSE_DEFAULTS.rules.get('design.townhouse.amenity')!.rule.citation;
  const land = planted(g, 'townhouse', rules, plan, { ...plan, bodies: [...bodies, ...(plan.hall ? [plan.hall.polygon] : [])], doors }, { homes: plan.homes, shops: false, green: { area: totalArea(plan.green), needed: plan.greenNeeded, source: `${c.document}, ${c.clause}` } }, plan.collection);
  return { plan: withLand(plan, land), land };
}
