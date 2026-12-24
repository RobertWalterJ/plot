/**
 * Laid-out blocks with their planting (SPEC Phase 17). Each kind of block is laid out with room for trees first, more
 * islands are added until the trees by the parking are there, and the same block is laid out with parking favoured, so
 * the person sees what the planting cost. Pure functions.
 */
import { totalArea } from '../geometry/index.ts';
import type { RowStandards } from '../generators/parking/index.ts';
import { apartmentBlock, parkingLevel, type ApartmentPlan } from './apartmentBlock.ts';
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

const planted = <T extends { yard: Polygon[]; walkways: Polygon[] }>(g: Ground, use: LandscapeUse, r: PlantingRules, plan: T, lay: Parameters<typeof planLandscape>[0]['lay'], more: { homes: number; shops: boolean; green?: Parameters<typeof planLandscape>[0]['green']; rowsOnly?: boolean }, room?: WasteRoom): BlockLandscape =>
  planLandscape({ block: g.block, use, streets: g.streets, params: r.params, town: r.town, ...(r.utility ? { utility: r.utility } : {}), lay: { ...lay, ...(room?.enclosures.length ? { waste: room.enclosures[0]!.pad } : {}) }, ...more });
/** The plan with the open land and walks the planting left it. */
const withLand = <T extends { yard: Polygon[]; walkways: Polygon[] }>(plan: T, land: BlockLandscape): T => ({ ...plan, yard: land.yard, walkways: land.walkways });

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
  const level = garage ? parkingLevel({ ...asked, room: plantingRoom(rules.params, rules.town, { homes: 0, every: 0 }) }, garage) : null, input = { ...asked, below: level?.below ?? null };
  const favour = input.edit?.favour, lay = (every: number, homes: number, f = favour, waste = input.waste) => joined(rules, apartmentBlock({ ...input, waste: waste ?? null, room: plantingRoom(rules.params, rules.town, { homes, every, ...(f ? { favour: f } : {}) }) }));
  const grow = (homes: number) => withTrees((every) => lay(every, homes), (p, rowsOnly = false) => planted(input, 'apartment', rules, p, { ...p, bodies: p.buildings.map((b) => b.polygon) }, { homes: p.homes, shops: p.buildings.some((b) => b.front), rowsOnly }, p.collection), !favour);
  // Open land already there may hold the shared space; only where it does not does the building give way to it.
  let best = grow(0);
  if (best && best.land.checks.some((c) => c.item === 'amenity' && c.status === 'below') && (!favour || rules.town['amenity.home'])) best = grow(best.plan.homes) ?? best;
  if (!best) return null;
  const bare = favour ? null : lay(0, 0, 'parking'), sum = (p: ApartmentPlan | null) => p && { spaces: Math.min(p.stalls.length, p.spacesNeeded), homes: p.homes, floor: p.shops };
  const note = level?.note ?? (level?.below && input.edit?.level !== 'underground' ? `Parking is underground: it adds ${level.more} homes over surface parking.` : level?.more && !level.below ? `Underground parking would add ${level.more} homes.` : null);
  const plan = { ...withLand(best.plan, best.land), ...(level?.more && !level.below ? { moreUnderground: level.more } : {}), notes: [...best.plan.notes, ...(note ? [note] : [])] };
  return { plan, land: best.land, cost: bare && { spaces: bare.stalls.length - best.plan.stalls.length, homes: bare.homes - best.plan.homes, floor: 0 }, wasteCost: input.waste ? took(sum(lay(0, 0, favour, null)), sum(lay(0, 0))) : null };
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
    homes: sum('homes'), visitors: sum('visitors'), visitorsNeeded: sum('visitorsNeeded'), greenArea: sum('greenArea'), greenNeeded: sum('greenNeeded'), ...(plans.some((p) => p.shared) ? { shared: { homes: plans.reduce((s, p) => s + (p.shared?.homes ?? 0), 0), spaces: plans.reduce((s, p) => s + (p.shared?.spaces ?? 0), 0), underground: plans.some((p) => p.shared?.underground), visitors: plans.reduce((s, p) => s + (p.shared?.visitors ?? 0), 0) } } : {}), ...(plans.some((p) => p.moreUnderground) ? { moreUnderground: plans.reduce((s, p) => s + (p.moreUnderground ?? 0), 0) } : {}), deadEnd: Math.max(...plans.map((p) => p.deadEnd)), notes: [...new Set(plans.flatMap((p) => p.notes))],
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

export function plantedTown(g: Ground, rules: PlantingRules, own: TownhousePlan): { plan: TownhousePlan; land: BlockLandscape } {
  const plan = joined(rules, own)!;
  const c = TOWNHOUSE_DEFAULTS.rules.get('design.townhouse.amenity')!.rule.citation;
  const land = planted(g, 'townhouse', rules, plan, { ...plan, bodies: plan.rows.map((r) => r.polygon), doors: plan.rows.flatMap((r) => r.doors) }, { homes: plan.homes, shops: false, green: { area: totalArea(plan.green), needed: plan.greenNeeded, source: `${c.document}, ${c.clause}` } }, plan.collection);
  return { plan: withLand(plan, land), land };
}
