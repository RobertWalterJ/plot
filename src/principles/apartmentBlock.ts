/**
 * The inside of an apartment block (SPEC Phase 17): bars at the street with surface parking behind, on the shops
 * block's layout. Shops take part of the ground floor at the junction where the person asks for them.
 *
 * Storeys start low and rise only where the homes do not fit, up to the height the zone or the street allows; upper
 * floors step back, and a tall building is towers on a base (apartmentForm.ts). The homes drawn never pass what the
 * spaces can serve: at the surface, or in a garage below with a ramp (undergroundParking.ts).
 * Every dimension comes from the municipality's apartment zones, else rulesets/plot-design-defaults/apartment-block.json, with its source. Pure functions.
 */
import type { WasteRules } from './waste.ts';
import data from '../../rulesets/plot-design-defaults/apartment-block.json' with { type: 'json' };
import { bufferLine, difference, intersection, offset, polygonArea, pointInPolygon, pt, totalArea, union, type Polygon } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset, type Violation } from '../rules/index.ts';
import { apartmentZones, floorArea, formCheck, formLimits, heightLimit, heightOf, inFrame, onGround, podiumDepth, stackFloors, storeysWithin, townFigure, boxArea, type Box, type Figure, type FormCheck, type FormScope, type Line, type Tier } from './apartmentForm.ts';
import { planFloors, type CoreSize, type FloorPlan, type PlanCheck } from './apartmentFloor.ts';
import { nearest } from './mainStreet.ts';
import { aisleSize, checkPickup, codeAisle, pickupDepth, type AisleSize, pickupLength, pickupNeed, placePickup, type PickupPlace, type PickupPlan, type PickupRules } from './pickup.ts';
import { planGarage, type Garage, type GarageParams } from './undergroundParking.ts';
import { shopsBlock, streetsOn, type ShopsInput, type ShopsParams, type ShopsPlan } from './shopsBlock.ts';

export const APARTMENT_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['setback.street', 'setback.houses', 'strip', 'depth', 'length.most', 'length.least', 'distance.buildings', 'storeys.least', 'storeys.most', 'parking.home', 'parking.visitor'] as const;
export type ApartmentParams = Record<(typeof KEYS)[number], number>;
export const apartmentParams = (rules: LoadedRuleset = APARTMENT_DEFAULTS): ApartmentParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.apartment.${k}`).value])) as ApartmentParams;

/** What the person sets for the building itself. Anything left out is Plot's to choose. */
export interface BuildingEdit {
  /** The apartment zone the block is under. */
  zone?: string;
  storeys?: number;
  /** The lifts and stairs in the middle of a tower, whose size no source gives. */
  core?: CoreSize;
}

export interface BuildingCheck extends FormCheck { violation?: Omit<Violation, 'title' | 'geometryRef'> }

export interface ApartmentPlan extends Omit<ShopsPlan, 'floor' | 'form'> {
  storeys: number;
  /** Top of the building above the ground (m). */
  height: number;
  /** The floors of each building, lowest first: some storeys with one outline. */
  tiers: { polygon: Polygon; from: number; to: number; building: number }[];
  /** The apartment zone the building is drawn for, those to choose from, and the most storeys it allows. */
  zone: string | null; zones: string[]; storeysMost: number;
  checks: BuildingCheck[];
  homes: number;
  /** Shop floor on the ground floor (m2). */
  shops: number;
  /** Spaces the homes and shops need, and the part of them at the surface. */
  spacesNeeded: number; surfaceNeeded: number;
  garage?: Garage;
  /** The inside of each floor of homes, and what it is checked against. */
  floors: FloorPlan[]; floorChecks: PlanCheck[];
  /** Floor area drawn, and the most the setbacks, step-backs and height leave room for (m2). */
  envelope: { used: number; room: number };
  /** Pickup and drop-off, where the block has enough homes for it, and what it is checked against. */
  pickup: PickupPlan | null; pickupChecks: PlanCheck[];
  /** Homes that parking underground would add, where the block parks at the surface. */
  moreUnderground?: number;
}

export interface ApartmentInput extends Pick<ShopsInput, 'block' | 'streets' | 'entries' | 'parking' | 'edit' | 'room' | 'loads'> {
  homes: number;
  /** Shop floor wanted on the ground floor (m2). */
  shops: number;
  params: ApartmentParams;
  /** Leave room for a collection truck and shared bins. */
  waste?: WasteRules | null;
  /** Least curb radius where aisles meet, for a fire route (m). */
  corner?: (aisle: number) => number;
  /** Sizes shared with a shops block: loading, walks and the spaces shops need. */
  shopsParams: ShopsParams;
  /** Design choices: share of a floor that is homes, the average home (m2), and the share of the ground floor behind a shop front that is shop. */
  efficiency: number; averageUnitArea: number; shopShare: number;
  /** The municipality's apartment zones; the guidelines alone where left out. */
  town?: LoadedRuleset | null;
  building?: BuildingEdit;
  /** Lots of lower homes near the block, for an angular plane. */
  low?: readonly Polygon[];
  /** Garage figures: residents park below, visitors and shops at the surface. */
  below?: GarageParams | null;
  /** Pickup and drop-off on the site; none is laid out where left out. */
  pickup?: PickupRules | null;
}

/** Spaces for each home, residents and visitors. */
export function parkingRates(q: Pick<ApartmentInput, 'params' | 'town' | 'homes'>): { home: number; visitor: number; source: Figure | null } {
  const s: FormScope = { zone: null, row: 0, height: 0, portionHeight: 0, homes: q.homes }, home = townFigure(q.town ?? null, 'parking.home', s), visitor = townFigure(q.town ?? null, 'parking.visitor', s);
  return home ? { home: home.value, visitor: visitor?.value ?? 0, source: home } : { home: q.params['parking.home'] - q.params['parking.visitor'], visitor: q.params['parking.visitor'], source: null };
}

/** How far a neighbour's lot may be from the lot line and still be beside it (m). */
const BESIDE = 1;

/** Lay an apartment block out. Null where the block is on no street, or no building fits with its parking. */
export function apartmentBlock(q: ApartmentInput): ApartmentPlan | null {
  const plain = layFlats(q, 0);
  if (!q.below || (plain && plain.homes >= q.homes)) return plain;
  // Room kept for the ramp beside a building at the back may let it be built at all.
  const kept = layFlats(q, q.below['ramp.width'] + 2 * q.below['ramp.wall'] + RAMP_PLAY);
  return kept && (!plain || kept.homes > plain.homes) ? kept : plain;
}
/** Play in where the ramp stands, so the search for its place finds one (m). */
const RAMP_PLAY = 2;
/** A building this size needs a fire route by law, so a layout a truck drives through comes first until it takes this share of the homes. */
const ROUTE_COST = 0.4;

/** The widest circle that stands on some pavement, to the nearest metre or so (m). */
function widestCircle(ground: readonly Polygon[]): number {
  let r = 0;
  for (const g of ground) {
    const x = g.outer.map((v) => v.x), y = g.outer.map((v) => v.y), rings = [g.outer, ...g.holes].map((o) => [...o, o[0]!]);
    for (let a = Math.min(...x); a < Math.max(...x); a += 1.5) for (let b = Math.min(...y); b < Math.max(...y); b += 1.5) { const c = pt(a, b); if (!pointInPolygon(c, g)) continue; const d = Math.min(...rings.map((o) => nearest(c, o))); if (d > r) r = d; }
  }
  return r;
}

function layFlats(q: ApartmentInput, slot: number): ApartmentPlan | null {
  const p = q.params, each = q.averageUnitArea / q.efficiency, ground = q.shops / q.shopShare, perShop = q.shopsParams['parking.floor'], town = q.town ?? null, below = q.below ?? null;
  if (q.homes <= 0) return null;
  const street = streetsOn(q.block, q.streets, q.parking?.aisle ?? q.shopsParams['width.aisle'])[0];
  if (!street) return null;
  const row = street.width, lot = polygonArea(q.block), shopped = q.shops > 0, zones = apartmentZones(town), rate = parkingRates(q), perHome = below ? rate.visitor : rate.home + rate.visitor;
  const o = q.block.outer, sides = o.map((a, i) => { const b = o[(i + 1) % o.length]!, m = pt((a.x + b.x) / 2, (a.y + b.y) / 2); return { a, b, street: q.streets.some((t) => nearest(m, t.points) < t.width / 2 + 1.5), low: (q.low ?? []).some((l) => nearest(m, [...l.outer, l.outer[0]!]) < BESIDE || pointInPolygon(m, l)) }; });
  // Room for pickup and drop-off is kept before the homes are counted. The walk is wider, as the side aisle cuts into it.
  const stall = q.parking?.length ?? q.shopsParams['stall.length'], ownStops = q.edit?.pickup, noParking = !below && !rate.home, stopsFor = (homes: number) => (q.pickup ? ownStops ?? pickupNeed(q.pickup, homes, noParking) : 0);
  const walkWide = (homes: number) => q.shopsParams['width.walk'] + (stopsFor(homes) ? Math.max(0, pickupDepth(q.pickup!) - stall) : 0);
  let best = null as ApartmentPlan | null, done = false, reached = false;
  const own = q.building?.zone, tallest = q.building?.storeys, open: (string | null)[] = own && zones.includes(own) ? [own] : zones.length ? zones : [null];
  // Storeys the person set go in a zone that allows them, where there is one.
  const allows = open.filter((z) => !tallest || storeysWithin(heightLimit(town, z, row).value, shopped) >= tallest);
  for (const zone of allows.length ? allows : open.slice(-1)) {
    const limit = heightLimit(town, zone, row), allowed = storeysWithin(limit.value, shopped), set = q.building?.storeys;
    const scope = (height: number, portionHeight: number): FormScope => ({ zone, row, height, portionHeight, homes: q.homes }), of = (k: string, h = 0, top = h) => townFigure(town, k, scope(h, top));
    // The homes the lot may hold by its area.
    const perLot = of('lotArea.home'), dense = of('density'), cover = of('coverage'), fsr = of('fsr'), cap = Math.min(perLot ? Math.floor(lot / perLot.value + 1e-6) : Infinity, dense ? Math.floor((lot / 10_000) * dense.value + 1e-6) : Infinity);
    const asked = Math.min(q.homes, cap), widest = cover ? (lot * cover.value) / 100 : Infinity;
    if (asked < 1) continue;
    // Taller than the few storeys a surface lot can serve only where the parking is below, or the person says so.
    const top = set ?? (below ? allowed : Math.min(allowed, p['storeys.most']));
    for (let storeys = set ?? Math.min(p['storeys.least'], top); storeys <= top; storeys++) {
      const height = heightOf(storeys, shopped), q1 = formLimits(town, scope(height, height)), yards = new Map<number, number>();
      const yard = (t: number) => { let v = yards.get(t); if (v === undefined) { const s = of('setback.side', height, t), r = of('setback.rear', height, t); yards.set(t, (v = s || r ? Math.max(s?.value ?? 0, r?.value ?? 0) : p['setback.houses'])); } return v; };
      const front = Math.max(of('setback.street', height)?.value ?? p['setback.street'], of('setback.sideStreet', height)?.value ?? 0), depth = q1.tall ? podiumDepth() : p.depth, wanted = asked * each + ground, stops = stopsFor(asked), shopsP = { ...q.shopsParams, 'width.walk': walkWide(asked) }, stopTakes = stops ? Math.ceil(pickupLength(q.pickup!) / (q.parking?.width ?? q.shopsParams['stall.width'])) + stops : 0, need = asked * perHome + q.shops / perShop + stopTakes;
      // A number of spaces the person sets is what is left once the stop has taken its own.
      const given = q.edit?.spaces;
      let extra = 0;
      const lay = (footprint: number) => shopsBlock({
        block: q.block, streets: q.streets, entries: q.entries, parking: q.parking, edit: extra && given !== undefined ? { ...q.edit, spaces: given + extra } : q.edit, room: q.room, ...(below ? { trim: true } : {}), ...(slot ? { slot } : {}), truckCost: ROUTE_COST, ...(q.loads ? { loads: q.loads } : {}), ...(q.corner ? { corner: q.corner } : {}), ...(q.waste ? { waste: { rules: q.waste, homes: asked } } : {}), floor: footprint,
        params: { ...shopsP, 'setback.street': front, 'setback.houses': p.strip, 'depth.building': depth, 'width.unit': p['length.least'], 'parking.floor': footprint / need, 'corner.floor': 0 },
        bars: { longest: p['length.most'], apart: Math.max(of('distance', height)?.value ?? 0, p['distance.buildings']), clear: yard(heightOf(1, shopped)), shops: ground },
      });
      const stack = (plan: ShopsPlan) => stackFloors({ boxes: plan.boxes, storeys, bar: p.depth, shops: shopped, limits: q1, yard, lines: sides.map((s): Line => { const a = inFrame(plan.frame, s.a), b = inFrame(plan.frame, s.b); return { a, b, street: s.street, planed: !s.street && s.low && Math.abs(b.x - a.x) > Math.abs(b.y - a.y) }; }) });
      // The shops need the ground floor to themselves, so a low building with many shops is long.
      let footprint = Math.min(widest, Math.max(wanted / storeys, ground)), plan = lay(footprint);
      if (!plan) continue;
      let floors = stack(plan);
      // Floors that step back hold less, so the building is longer for the same homes.
      const short = wanted / Math.max(floorArea(floors), 1);
      if (short > 1.01 && plan.floor > footprint * 0.98 && footprint < widest) { const more = Math.min(widest, footprint * short), again = lay(more), f = again && stack(again); if (again && f && floorArea(f) > floorArea(floors)) { plan = again; floors = f; footprint = more; } }
      let stop = null as PickupPlace | null, aisleDrawn = null as AisleSize | null;
      for (let tries = 0; stops && tries < 4; tries++) {
        const w = plan;
        stop = null;
        for (const size of [aisleSize(q.pickup!), codeAisle(q.pickup!)]) if (!stop) stop = placePickup({ rules: q.pickup!, size: (aisleDrawn = size), frame: w.frame, count: stops, stalls: w.stalls, accessible: w.accessible, bays: w.bays, stall, walkways: w.walkways, walk: q.shopsParams['width.walk'], doors: w.doors, clear: [...w.accessAisles, ...w.crossings.map((c) => c.polygon), ...(w.loading ? [w.loading] : []), ...(w.moreLoading ?? []), ...(w.waste ? [w.waste] : []), ...w.walkways.flatMap((g) => intersection([g], w.bays)), ...(w.collection?.enclosures.flatMap((e) => [e.pad, e.approach]) ?? [])] });
        if (stop) {
          const at = stop.plan, taken = new Set(stop.taken), parking = union([...difference(w.parking, stop.gone), at.layby, at.aisle]), walkways = difference(union([...w.walkways, ...at.landing]), parking);
          plan = { ...w, stalls: w.stalls.filter((x) => !taken.has(x)), parking, walkways, yard: difference([q.block], [...w.buildings.map((b) => b.polygon), ...parking, ...walkways]), islandTrees: w.islandTrees.filter((t) => ![at.layby, at.aisle, ...at.landing].some((g) => pointInPolygon(t, g))) };
        }
        if (!stop || given === undefined || plan.stalls.length >= given || tries === 3) break;
        extra += given - plan.stalls.length;
        const more = lay(footprint);
        if (!more || more.stalls.length <= w.stalls.length) break; // the lot holds no more
        plan = more;
        floors = stack(more);
      }
      const reach = Math.max(...floors.flat().map((t) => t.to));
      if (reach < storeys && !set) continue;
      const total = floorArea(floors), shopFront = totalArea(plan.buildings.flatMap((b) => b.front ?? [])), shops = shopFront * q.shopShare;
      const room = Math.floor((Math.min(total, fsr ? fsr.value * lot : Infinity) - shopFront) / each + 1e-6), parked = q.edit?.spaces !== undefined || !perHome ? Infinity : Math.floor((plan.stalls.length - shops / perShop) / perHome + 1e-6);
      const had: number = best?.homes ?? 0;
      let homes: number = Math.max(0, Math.min(asked, room, parked));
      // Homes on a layout no truck gets through count for less, so one with a way through is found first.
      const through = !q.waste || q.edit?.truck === 'none' || !!plan.collection?.enclosures.length, worth = (n: number, open: boolean) => n * (open ? 1 : 1 - ROUTE_COST);
      if (homes < 1 || worth(homes, through) <= worth(had, reached)) continue;
      let garage = null as Garage | null, dug: Polygon[] = [];
      if (below) {
        const own = plan, bodies = own.buildings.map((b) => b.polygon), c = own.boxes.reduce((s, b) => ({ x: s.x + ((b.x0 + b.x1) / 2) * boxArea(b), y: s.y + ((b.y0 + b.y1) / 2) * boxArea(b), a: s.a + boxArea(b) }), { x: 0, y: 0, a: 0 }), f = own.frame, x = c.x / c.a, y = c.y / c.a;
        // The ramp keeps a walk's width from the building and the planted strip beside the neighbours.
        const free = difference(own.yard, [...offset(bodies, q.shopsParams['width.walk']), ...sides.flatMap((s) => (s.street ? [] : bufferLine([s.a, s.b], p.strip)))]);
        const lanes = difference(own.parking, [...own.stalls, ...own.accessAisles, ...(stop ? [stop.plan.layby, stop.plan.aisle, ...stop.plan.spaces] : []), ...(own.loading ? [own.loading] : []), ...(own.moreLoading ?? []), ...(own.waste ? [own.waste] : []), ...(own.collection?.enclosures.map((e) => e.pad) ?? [])]);
        const dig = (n: number): Garage | null => planGarage({ block: q.block, streets: q.streets, frame: f, lanes, free, under: pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y), spaces: Math.ceil(n * rate.home - 1e-6), params: below });
        garage = dig(homes);
        if (garage && garage.capacity < garage.spaces) { homes = Math.floor(garage.capacity / rate.home + 1e-6); garage = worth(homes, through) > worth(had, reached) ? dig(homes) : null; }
        if (!garage) continue;
        dug = [garage.ramp.open, ...(garage.ramp.drive ? [garage.ramp.drive] : [])];
      }
      const { floor: _floor, form: _form, ...rest0 } = plan, surfaceNeeded = Math.ceil(homes * perHome + shops / perShop - 1e-6), under: number = garage?.spaces ?? 0, h = heightOf(reach, shopped);
      const towers = floors.map((f) => f.filter((t) => q1.tall && heightOf(t.to, shopped) > q1.wall.value + 1e-6)), figures: BuildingCheck[] = [], unit = (f: Figure) => (f.ruleId.endsWith('coverage') ? 'percent' as const : f.ruleId.endsWith('fsr') ? 'ratio' as const : f.ruleId.endsWith('density') ? 'none' as const : f.ruleId.includes('parking') ? 'count' as const : /plate|lotArea/.test(f.ruleId) ? 'm2' as const : 'm' as const);
      const check = (item: string, label: string, f: Figure | null, provided: number, most: boolean, suffix: string) => {
        if (!f) return;
        const c = formCheck(item, label, f, provided, most, suffix), cite = town?.rules.get(f.ruleId)?.rule.citation;
        figures.push({ ...c, ...(c.status === 'below' && f.basis === 'by-law' && cite ? { violation: { ruleId: f.ruleId, citation: cite, comparator: most ? 'max' : 'min', unit: unit(f), required: f.value, provided, delta: provided - f.value } } : {}) });
      };
      check('height', 'Height', limit, h, true, ' m');
      check('coverage', 'Building coverage', cover, (100 * totalArea(plan.buildings.map((b) => b.polygon))) / lot, true, '%');
      check('lotArea', 'Lot area for each home', perLot, lot / homes, false, ' m\u00b2');
      check('density', 'Density', dense, homes / (lot / 10_000), true, ' homes a hectare');
      check('fsr', 'Floor space ratio', fsr, Math.min(floors.flat().reduce((s, t) => s + boxArea(t.box) * (t.to - t.from + 1), 0), homes * each + shopFront) / lot, true, '');
      if (towers.some((t) => t.length)) {
        check('base', 'Height of the base', q1.wall, Math.max(...floors.map((f, i) => heightOf(Math.max(...f.filter((t) => !towers[i]!.includes(t)).map((t) => t.to)), shopped))), true, ' m');
        check('plate', 'Tower floor', q1.plate, Math.max(...towers.flat().map((t) => boxArea(t.box))), true, ' m\u00b2');
      } else if (h > q1.wall.value) check('wall', 'Height of the wall at the street', q1.wall, heightOf(Math.max(1, ...floors.map((f) => f[0]?.to ?? 1).map((k) => Math.min(k, storeysWithin(q1.wall.value, shopped)))), shopped), true, ' m');
      check('parking', 'Parking for each home, visitors included', rate.source && { ...rate.source, value: rate.home + rate.visitor }, (under + Math.max(0, plan.stalls.length - shops / perShop)) / homes, false, ' spaces');
      reached = through;
      const kept = stop && !ownStops && q.pickup && given === undefined ? Math.max(1, pickupNeed(q.pickup, homes, noParking)) : stops, spare = stop?.plan.spaces.slice(kept - 1) ?? [], pickup = stop && { ...stop.plan, spaces: stop.plan.spaces.slice(0, kept - 1) };
      const bodies = plan.buildings.map((b) => b.polygon), ramp = garage?.ramp, drives = difference(plan.parking, [...plan.stalls, ...plan.accessAisles, ...(plan.loading ? [plan.loading] : [])]);
      const seen = (a: { x: number; y: number }, b: { x: number; y: number }) => { for (let i = 1; i < 40; i++) if (bodies.some((g) => pointInPolygon(pt(a.x + ((b.x - a.x) * i) / 40, a.y + ((b.y - a.y) * i) / 40), g))) return false; return true; };
      const needed = q.pickup ? pickupNeed(q.pickup, homes, noParking) : 0, stopChecks = q.pickup && (pickup || needed) ? checkPickup({
        rules: q.pickup, homes, needed: ownStops && !needed ? ownStops : needed, provided: pickup ? 1 + pickup.spaces.length : 0, front: Math.max(0, ...sides.filter((s) => s.street).map((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y))),
        zone: pickup && { size: aisleDrawn!, cost: pickup.cost, walk: pickup.walk, through, circle: widestCircle(drives), seen: plan.doors.some((d) => seen(pt(d.at.x + d.out.x * 0.3, d.at.y + d.out.y * 0.3), pickup.at)), clash: ramp && nearest(ramp.at, [...pickup.layby.outer, pickup.layby.outer[0]!]) < q.shopsParams['width.aisle'] / 2 ? 'The garage ramp opens beside the stop.' : null },
      }) : [];
      const inside = planFloors({ stacks: floors, home: q.averageUnitArea, efficiency: q.efficiency, ...(q.building?.core ? { core: q.building.core } : {}) });
      // What the zone leaves room for, floor by floor: clear of the yards, stepped back over the wall at the street, and no more than a tower floor above a base.
      const most = Math.max(allowed, reach), f1 = formLimits(town, scope(heightOf(most, shopped), heightOf(most, shopped))), room3 = new Map<string, number>(), standing = Math.max(1, ...floors.map((f) => f.filter((t) => t.core && t.to === reach).length));
      let envelope = 0;
      for (let k = 1; k <= most; k++) {
        const t = heightOf(k, shopped), up = t > f1.wall.value + 1e-6, tower = f1.tall && up, dStreet = front + (up ? f1.step.value : 0), dSide = Math.max(yard(t), tower ? f1.lotLine.value : 0), plane = f1.plane ? t * Math.tan((Math.PI / 180) * (90 - f1.plane.value)) : 0, key = `${dStreet.toFixed(2)},${dSide.toFixed(2)},${sides.some((s) => s.low) ? plane.toFixed(2) : ''}`;
        let a = room3.get(key);
        if (a === undefined) { a = totalArea(difference([q.block], sides.flatMap((s) => bufferLine([s.a, s.b], Math.max(0.01, s.street ? dStreet : s.low ? Math.max(dSide, plane) : dSide))))); room3.set(key, a); }
        envelope += Math.min(a, tower ? f1.plate.value * standing : widest);
      }
      const rest = { ...rest0, stalls: [...rest0.stalls, ...spare] };
      best = {
        floors: inside.floors, floorChecks: inside.checks, envelope: { used: floors.flat().reduce((s, t) => s + boxArea(t.box) * (t.to - t.from + 1), 0), room: envelope }, pickup: pickup && { ...pickup, needed, checks: stopChecks }, pickupChecks: stopChecks,
        ...rest, ...(rest.collection ? { collection: { ...rest.collection, shared: homes } } : {}), buildings: plan.buildings.map((b) => ({ ...b, units: [b.polygon] })), storeys: reach, height: h, zone, zones, storeysMost: allowed, checks: figures,
        tiers: floors.flatMap((f, building) => f.map((t: Tier) => ({ polygon: onGround(rest.frame, t.box as Box), from: t.from, to: t.to, building }))),
        ...(garage ? { garage, parking: union([...rest.parking, ...dug]), yard: difference(rest.yard, dug), islandTrees: rest.islandTrees.filter((t) => !dug.some((g) => pointInPolygon(t, g))) } : {}),
        homes, shops, surfaceNeeded, spacesNeeded: surfaceNeeded + under, notes: [],
      };
      if (cap < q.homes && homes >= asked) best.notes.push(`Zone ${zone} allows ${cap} homes on this lot, short of ${q.homes}.`);
      if (homes >= asked && shops >= q.shops * 0.98 && through) { done = asked >= q.homes; break; }
    }
    if (done) break;
  }
  if (!best) return null;
  if (tallest && best.storeys < tallest) best.notes.push(`${best.storeys} storeys drawn, not ${tallest}: the building has no room for a tower on its base. More homes or underground parking would make it larger.`);
  if (q.edit?.spaces !== undefined && best.stalls.length < best.surfaceNeeded) best.notes.push(`${best.stalls.length} parking spaces, fewer than the ${best.surfaceNeeded} the homes and shops need${below ? ' at the surface' : ''}.`);
  if (best.homes < q.homes && !best.notes.length) best.notes.push(`The block has room for ${best.homes} homes${q.edit?.spaces === undefined ? ` with ${below ? 'underground' : 'surface'} parking` : ''}, short of ${q.homes}.`);
  if (best.shops < q.shops * 0.98) best.notes.push(`The ground floor at the street has room for ${Math.round(best.shops)} m\u00b2 of shops, short of ${Math.round(q.shops)} m\u00b2.`);
  return best;
}

/**
 * Where residents park. The surface, unless the person says below, or parking below would add enough homes to be worth
 * its cost. Also the homes it would add, and what stops it where the person asked and it does not fit.
 */
export function parkingLevel(q: ApartmentInput, garage: GarageParams): { below: GarageParams | null; more: number; note?: string } {
  const at = (below: GarageParams | null) => apartmentBlock({ ...q, below })?.homes ?? 0, asked = q.edit?.level, surface = at(null);
  if (asked === 'underground') return at(garage) ? { below: garage, more: 0 } : { below: null, more: 0, note: 'There is no room for a garage ramp clear of the building, walks and loading, so parking stays at the surface.' };
  if (surface >= q.homes) return { below: null, more: 0 };
  const more = at(garage) - surface;
  return more <= 0 ? { below: null, more: 0 } : { below: asked !== 'surface' && more >= (surface * (q.edit?.uplift ?? garage.uplift)) / 100 ? garage : null, more };
}
