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
import { amenityRow, roofAmenity, withRoom, type AmenityBuilding, type AmenityEdit, type AmenityMade, type AmenityNeed, type AmenityPlace } from './amenity.ts';
import data from '../../rulesets/plot-design-defaults/apartment-block.json' with { type: 'json' };
import { bufferLine, difference, intersection, offset, polygonArea, pointInPolygon, polygon, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset, type Violation } from '../rules/index.ts';
import { stopWords, zoningTest, type TestSide, type ZoningResult } from './zoningTest.ts';
import { apartmentZones, floorArea, formCheck, formLimits, heightLimit, heightOf, boxGap, inFrame, onGround, towerAreas, type FormLimits, type Frame, ownFigure, picksZone, planeBack, podiumDepth, stackFloors, storeysWithin, townFigure, boxArea, type Box, type Figure, type FormCheck, type FormScope, type Line, type OwnZoning, type Tier } from './apartmentForm.ts';
import type { StairKind } from './buildingCore.ts';
import type { Entrance } from '../drafting/entrances.ts';
import { planGround, type GroundInput, type GroundPlan } from './groundFloor.ts';
import { coreRow, townRow } from './buildingCore.ts';
import { groundChecks, serviceRooms, type ServiceInput, type ServicePlan } from './serviceRooms.ts';
import type { LimitRow } from './limits.ts';
import { CHECK_RULES, limitRow, planFloors, type CoreFacts, type CoreSize, type FloorPlan, type PlanCheck } from './apartmentFloor.ts';
import { NEAR as WALK_NEAR } from './blockWalks.ts';
import { nearest } from './mainStreet.ts';
import { aisleSize, checkPickup, codeAisle, pickupDepth, type AisleSize, pickupLength, pickupNeed, placePickup, spacesNear, type PickupPlace, type PickupPlan, type PickupRules } from './pickup.ts';
import { placeOnStreet } from './pickupStreet.ts';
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
  /** The greatest height (m) and floor space ratio a zoning map or a site exception sets, and the area of the municipality's tower map. */
  height?: number; fsr?: number; area?: string;
  /** The size of a tower's core, where the person sets it. */
  core?: CoreSize;
  /** The exit stairs of a tower, and the lifts in each building. */
  stairs?: StairKind; lifts?: number;
  /** Sizes of service rooms by name (m2). */
  rooms?: Record<string, number>;
  /** Where amenity rooms go, and the person's own rates. */
  amenity?: AmenityEdit;
}

/** How far outside a wall open land is looked for, and the length of the walk out of an amenity room (m; drawing steps, not standards). */
const GARDEN = 8, STEP = 2;
/** A shared room or terrace on the plan, and the floor it is on. */
export interface AmenityPiece { polygon: Polygon; area: number; building: number; level: number }
/** The shared rooms of a block and the terrace or ground they open on. */
export interface AmenityPlan {
  need: AmenityNeed; place: AmenityPlace | null;
  rooms: AmenityPiece[]; terraces: AmenityPiece[];
  /** Doors from a room to its terrace, and the door of a room at the ground to the yard. */
  doors: Entrance[]; garden: { at: { x: number; y: number }; out: { x: number; y: number } } | null;
  building: AmenityBuilding | null;
  /** A building of its own was asked for. */
  apart?: boolean;
  /** From the lifts to the room (m), and homes the rooms take the floor of. */
  lifts?: number; homes: number;
  /** Set in from the roof edge. */
  edge: LimitRow;
  /** What there is, measured once the ground is planted. */
  made?: AmenityMade;
  checks: PlanCheck[];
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
  /** The first zoning rule that stops the block, and what easing it would add. */
  zoning: ZoningResult;
  homes: number;
  /** Shop floor on the ground floor (m2). */
  shops: number;
  /** Spaces the homes and shops need, and the part of them at the surface. */
  spacesNeeded: number; surfaceNeeded: number;
  garage?: Garage;
  /** The inside of each floor of homes, and what it is checked against. */
  floors: FloorPlan[]; floorChecks: PlanCheck[]; cores: CoreFacts[];
  /** Rooms at the ground, below and on the roof, in the largest building, and the outline of the ground and top floors they are drawn on. */
  service: ServicePlan & { building: number; ground: Box; roof: Box };
  /** The ground floor of each building: lobby, shops and what serves them, rooms and homes. */
  grounds: GroundPlan[];
  /** Every way in and out of the buildings, by kind. */
  entrances: Entrance[];
  /** Floor area drawn, and the most the setbacks, step-backs and height leave room for (m2). */
  envelope: { used: number; room: number };
  amenity?: AmenityPlan;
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
  /** Which municipality's service room rules apply, and its garbage room for a number of homes. */
  serviceTown?: { id: string | null; garbage: (homes: number) => ServiceInput['garbage'] };
  /** Lots of lower homes near the block, for an angular plane. */
  low?: readonly Polygon[];
  /** Garage figures: residents park below, visitors and shops at the surface. */
  below?: GarageParams | null;
  /** What amenity space some homes need, and how far a terrace stands in from the roof edge. No room is laid out where left out. */
  amenity?: { need: (o: { homes: number; zone: string | null; storeys: number }) => AmenityNeed; edge: (o: { zone: string | null; storeys: number }) => LimitRow };
  /** The municipality, as the checks name it. */
  amenityTown?: string | null;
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
function layApartments(q: ApartmentInput): ApartmentPlan | null {
  const asked = q.edit?.waste;
  if (!q.waste || !q.serviceTown || asked === 'outside') return flatsWith(q, false);
  // Containers belong in the building. They go outside where its ground floor has no room for them, or the truck bay beside it costs homes an enclosure would not.
  const inside = flatsWith(q, true), roomy = !!inside && !inside.service.plan.left.includes('garbage'), served = (p: ApartmentPlan) => !!p.collection?.enclosures.length;
  if (asked === 'inside' || (inside && roomy && served(inside) && inside.homes >= q.homes)) return inside;
  const outside = flatsWith(q, false), worth = (p: ApartmentPlan) => p.homes * (served(p) ? 1 : 1 - ROUTE_COST);
  if (!inside || !outside) return inside ?? outside;
  if (roomy && worth(inside) >= worth(outside) * (1 - INSIDE_COST)) return inside;
  return { ...outside, notes: [...outside.notes, roomy ? `Waste containers are kept outdoors: a truck bay beside the building would cost ${outside.homes - inside.homes > 0 ? `${outside.homes - inside.homes} homes` : 'the way through for the truck'}.` : 'Waste containers are kept outdoors: the ground floor has no room for them.'] };
}
/** The share of the homes that keeping waste containers in the building may cost before they go outdoors: a design choice, not a standard. */
const INSIDE_COST = 0.1;

function flatsWith(q: ApartmentInput, inside: boolean): ApartmentPlan | null {
  const plain = layFlats(q, 0, inside);
  // A ramp off the parking comes before one off another street, which cuts through the open land behind the buildings.
  const aside = !!plain?.garage?.ramp.drive;
  if (!q.below || (plain && plain.homes >= q.homes && !aside)) return plain;
  // Room kept for the ramp beside a building at the back may let it be built at all. The bay for bulky items beside an outdoor enclosure stands there too.
  const v = inside ? undefined : q.waste?.value, bulky = v ? (v['enclosure.bulky'] * v['enclosure.width']) / v['enclosure.depth'] : 0;
  const kept = layFlats(q, q.below['ramp.width'] + 2 * q.below['ramp.wall'] + bulky + RAMP_PLAY, inside);
  if (kept && (!plain || kept.homes > plain.homes || (aside && !kept.garage?.ramp.drive && kept.homes >= plain.homes * (1 - RAMP_COST)))) return kept;
  if (!plain || !aside) return plain;
  const lost = kept && !kept.garage?.ramp.drive ? plain.homes - kept.homes : 0;
  return { ...plain, notes: [...plain.notes, lost > 0 ? `The garage ramp comes off another street: one off the parking would cost ${lost} homes.` : 'The garage ramp comes off a street: there is no room for one off the parking.'] };
}
/** Play in where the ramp stands, so the search for its place finds one (m). */
const RAMP_PLAY = 2;
/** The share of the homes that a ramp off the parking may cost before one off another street is used: a design choice, not a standard. */
const RAMP_COST = 0.1;
/** A building this size needs a fire route by law, so a layout a truck drives through comes first until it takes this share of the homes. */
const ROUTE_COST = 0.4;

/** A garage drive keeps this far from the paving of a lay-by on the street, which stands off the street line (m). */
const STREET_CLEAR = 6;

/** The widest circle that stands on some pavement, to the nearest metre or so (m). */
function widestCircle(ground: readonly Polygon[]): number {
  let r = 0;
  for (const g of ground) {
    const x = g.outer.map((v) => v.x), y = g.outer.map((v) => v.y), rings = [g.outer, ...g.holes].map((o) => [...o, o[0]!]);
    for (let a = Math.min(...x); a < Math.max(...x); a += 1.5) for (let b = Math.min(...y); b < Math.max(...y); b += 1.5) { const c = pt(a, b); if (!pointInPolygon(c, g)) continue; const d = Math.min(...rings.map((o) => nearest(c, o))); if (d > r) r = d; }
  }
  return r;
}

/** Whether the door nearest the curb ramp is a principal entrance: one on the street that leads to the homes. */
function servesFront(k: Pick<PickupPlan, 'ramp'>, plan: ShopsPlan): boolean {
  const o = k.ramp.outer, c = pt(o.reduce((s, v) => s + v.x, 0) / o.length, o.reduce((s, v) => s + v.y, 0) / o.length), d = [...plan.doors].sort((a, b) => Math.hypot(a.at.x - c.x, a.at.y - c.y) - Math.hypot(b.at.x - c.x, b.at.y - c.y))[0];
  return !!d && !d.shop && d.out.x * plan.frame.n.x + d.out.y * plan.frame.n.y < 0;
}

type Side = { a: Pt; b: Pt; street: boolean };
interface SiteChecks {
  zone: string | null; height: number; shopped: boolean; lot: number; town: LoadedRuleset | null; map: OwnZoning; area: string | undefined;
  check: (item: string, label: string, f: Figure | null, provided: number, most: boolean, suffix: string) => void;
  of: (k: string, h?: number, top?: number) => Figure | null; q1: FormLimits;
  sides: readonly Side[]; floors: readonly (readonly Tier[])[]; towers: readonly (readonly Tier[])[]; frame: Frame; ask: (c: BuildingCheck) => void;
}
/** The rules measured on the ground: yards at every height, distances between buildings and towers, the size of the lot, and what the person must look up. */
function siteChecks({ zone, height, shopped, lot, town, map, area, check, of, q1, sides, floors, towers, frame, ask }: SiteChecks): void {
  const local = sides.map((s) => ({ ...s, a: inFrame(frame, s.a), b: inFrame(frame, s.b) })), along = (s: Side) => Math.abs(s.b.x - s.a.x) > Math.abs(s.b.y - s.a.y);
  const corners = (b: Box) => [pt(b.x0, b.y0), pt(b.x1, b.y0), pt(b.x1, b.y1), pt(b.x0, b.y1)], gap = (b: Box, s: Side) => boxGap(b, s);
  const all = floors.flat().map((t) => ({ box: t.box, top: heightOf(t.to, shopped) }));
  /** The floor with the least to spare, against the rule at its own height. */
  const yards = (item: string, label: string, keys: readonly string[], of1: readonly Side[]) => {
    let worst = null as { f: Figure; far: number } | null;
    for (const t of all) for (const k of keys) { const f = of(k, height, t.top); if (!f) continue; for (const s of of1) { const far = gap(t.box, s); if (!worst || far - f.value < worst.far - worst.f.value) worst = { f, far }; } }
    if (worst) check(item, label, worst.f, worst.far, false, ' m');
  };
  const streets = local.filter((s) => s.street), front = streets.filter(along).sort((a, b) => Math.abs(a.a.y) - Math.abs(b.a.y))[0];
  yards('street', 'Setback from the street', ['setback.street'], front ? [front] : streets);
  yards('sideStreet', 'Setback from a side street', ['setback.sideStreet'], streets.filter((s) => s !== front));
  yards('side', 'Side yard', ['setback.side'], local.filter((s) => !s.street && !along(s)));
  yards('rear', 'Rear yard', ['setback.rear'], local.filter((s) => !s.street && along(s)));
  if (front) check('streetMost', 'Greatest setback from the street', of('setback.street.most', height), Math.min(...all.map((t) => gap(t.box, front))), true, ' m');
  check('heightLeast', 'Least building height', of('height.least', height), height, false, ' m');
  const apart = (list: readonly (readonly Box[])[]) => Math.min(...list.flatMap((a, i) => list.slice(i + 1).flatMap((b) => a.flatMap((m) => b.map((n) => Math.hypot(Math.max(n.x0 - m.x1, 0, m.x0 - n.x1), Math.max(n.y0 - m.y1, 0, m.y0 - n.y1)))))));
  if (floors.length > 1) check('distance', 'Distance between buildings', of('distance', height), apart(floors.map((f) => f.map((t) => t.box))), false, ' m');
  // Each tower is the floors round one core, above the base.
  const cores = new Map<Box, Box[]>();
  for (const t of towers.flat()) if (t.core) cores.set(t.core, [...(cores.get(t.core) ?? []), t.box]);
  const each = [...cores.values()], beside = local.filter((s) => !s.street);
  if (each.length && beside.length) check('towerLine', 'Distance from a tower to a lot line', q1.lotLine, Math.min(...each.flat().flatMap((b) => beside.map((s) => gap(b, s)))), false, ' m');
  if (each.length > 1) check('towerApart', 'Distance between towers', q1.apart, apart(each), false, ' m');
  const widthOf = (s: Side) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  if (front) check('lotWidth', 'Lot width', of('lot.width', height), widthOf(front), false, ' m');
  check('lotSize', 'Lot area', of('lot.area', height), lot, false, ' m\u00b2');
  check('buildingWidth', 'Building width', of('building.width', height), Math.max(...floors.map((f) => Math.max(...f.flatMap((t) => corners(t.box).map((c) => c.x))) - Math.min(...f.flatMap((t) => corners(t.box).map((c) => c.x))))), true, ' m');
  const look = (item: string, label: string, text: string) => ask({ item, label, text, status: 'ask', basis: 'set', source: '', ruleId: `site.${item}`, required: null, provided: null, most: true, unit: '' });
  if (apartmentZones(town).length && !zone) look('askZone', 'Apartment zone', 'Not chosen. Pick it under Set zoning; until then the guidelines alone are used.');
  if (zone && !of('height.max') && !map.height) look('askHeight', 'Greatest height', `Not found for zone ${zone}. Where the zoning map or a site exception sets one, enter it under Set zoning; until then the width of the street is used.`);
  if (towerAreas(town).length && !area && q1.tall) look('askArea', 'Tower rules', 'They depend on the area on the by-law map. Pick the area under Set zoning; until then a guideline is used.');
}

function layFlats(q: ApartmentInput, slot: number, indoors: boolean): ApartmentPlan | null {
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
  const tests = new Map<string | null, ZoningResult>();
  const own = q.building?.zone, tallest = q.building?.storeys, auto = zones.filter((z) => picksZone(town, z)), open: (string | null)[] = own && zones.includes(own) ? [own] : auto.length ? auto : [null];
  // A height or a floor space ratio from a zoning map or a site exception stands in for the zone's.
  const map: OwnZoning = { ...(q.building?.height ? { height: ownFigure(q.building.height, 'height') } : {}), ...(q.building?.fsr ? { fsr: ownFigure(q.building.fsr, 'fsr') } : {}) }, about = { shopped, low: sides.some((s) => s.low && !s.street), corner: sides.filter((s) => s.street).length > 1, ...(q.building?.area ? { area: q.building.area } : {}) };
  // Storeys the person set go in a zone that allows them, where there is one.
  const allows = open.filter((z) => !tallest || storeysWithin(heightLimit(town, z, row, map).value, shopped) >= tallest);
  for (const zone of allows.length ? allows : open.slice(-1)) {
    const limit = heightLimit(town, zone, row, map), allowed = storeysWithin(limit.value, shopped), set = q.building?.storeys;
    const scope = (height: number, portionHeight: number): FormScope => ({ zone, row, height, portionHeight, homes: q.homes, ...about }), of = (k: string, h = 0, top = h) => townFigure(town, k, scope(h, top));
    // The homes the lot may hold by its area.
    const perLot = of('lotArea.home'), dense = of('density'), cover = of('coverage'), fsr = map.fsr ?? of('fsr'), cap = Math.min(perLot ? Math.floor(lot / perLot.value + 1e-6) : Infinity, dense ? Math.floor((lot / 10_000) * dense.value + 1e-6) : Infinity);
    const asked = Math.min(q.homes, cap), widest = cover ? (lot * cover.value) / 100 : Infinity;
    if (asked < 1) continue;
    // Taller than the few storeys a surface lot can serve only where the parking is below, or the person says so.
    const top = set ?? (below ? allowed : Math.min(allowed, p['storeys.most']));
    // Ground for a garage ramp among the parking spaces, found on one try and kept clear on the next.
    let rampOn: Polygon[] = [];
    for (let storeys = set ?? Math.min(p['storeys.least'], top); storeys <= top; storeys++) {
      const reserved = rampOn;
      rampOn = [];
      const height = heightOf(storeys, shopped), q1 = formLimits(town, scope(height, height)), yards = new Map<number, number>();
      const yard = (t: number) => { let v = yards.get(t); if (v === undefined) { const s = of('setback.side', height, t), r = of('setback.rear', height, t); yards.set(t, (v = s || r ? Math.max(s?.value ?? 0, r?.value ?? 0) : p['setback.houses'])); } return v; };
      const streetAt = (t: number) => Math.max(of('setback.street', height, t)?.value ?? p['setback.street'], of('setback.sideStreet', height, t)?.value ?? 0), front = streetAt(heightOf(1, shopped)), depth = q1.tall ? podiumDepth() : p.depth, shared = (homes: number) => (q.amenity && q.building?.amenity?.place !== 'building' ? q.amenity.need({ homes, zone, storeys }).aim.indoor : 0), wanted = asked * each + ground + shared(asked) / q.efficiency, stops = stopsFor(asked), stopTakes = stops ? Math.ceil(pickupLength(q.pickup!) / (q.parking?.width ?? q.shopsParams['stall.width'])) + stops : 0;
      // A lay-by on the street leaves the parking alone but for the other pickup spaces. The site is next, where no street takes it.
      let onStreet = stops > 0 && q.edit?.pickupAt !== 'site' && streetsOn(q.block, q.streets, q.shopsParams['width.aisle']).some((s) => s.curb), why = undefined as string | undefined;
      // A number of spaces the person sets is what is left once the stop has taken its own.
      const given = q.edit?.spaces;
      let extra = 0;
      const lay = (footprint: number) => { const need = asked * perHome + q.shops / perShop + (onStreet ? stops - 1 : stopTakes), shopsP = onStreet ? q.shopsParams : { ...q.shopsParams, 'width.walk': walkWide(asked) }; return shopsBlock({
        block: q.block, streets: q.streets, entries: q.entries, parking: q.parking, edit: extra && given !== undefined ? { ...q.edit, spaces: given + extra } : q.edit, room: q.room, ...(below ? { trim: true } : {}), ...(reserved.length ? { ramp: reserved } : {}), ...(slot ? { slot } : {}), truckCost: ROUTE_COST, ...(q.loads ? { loads: q.loads } : {}), ...(q.corner ? { corner: q.corner } : {}), ...(q.waste ? { waste: { rules: q.waste, homes: asked, inside: indoors } } : {}), floor: footprint,
        params: { ...shopsP, 'setback.street': front, 'setback.houses': p.strip, 'depth.building': depth, 'width.unit': p['length.least'], 'parking.floor': footprint / need, 'corner.floor': 0 },
        bars: { longest: p['length.most'], apart: Math.max(of('distance', height)?.value ?? 0, p['distance.buildings']), clear: yard(heightOf(1, shopped)), shops: ground },
      }); };
      const stack = (plan: ShopsPlan) => stackFloors({ boxes: plan.boxes, storeys, bar: p.depth, shops: shopped, limits: q1, yard, street: streetAt, lines: sides.map((s): Line => { const a = inFrame(plan.frame, s.a), b = inFrame(plan.frame, s.b); return { a, b, street: s.street, planed: !s.street && s.low && Math.abs(b.x - a.x) > Math.abs(b.y - a.y) }; }) });
      // The shops need the ground floor to themselves, so a low building with many shops is long.
      let footprint = Math.min(widest, Math.max(wanted / storeys, ground)), plan = lay(footprint);
      if (!plan) continue;
      let floors = stack(plan);
      // Floors that step back hold less, so the building is longer for the same homes.
      const short = wanted / Math.max(floorArea(floors), 1);
      if (short > 1.01 && plan.floor > footprint * 0.98 && footprint < widest) { const more = Math.min(widest, footprint * short), again = lay(more), f = again && stack(again); if (again && f && floorArea(f) > floorArea(floors)) { plan = again; floors = f; footprint = more; } }
      let stop = null as PickupPlace | null, aisleDrawn = null as AisleSize | null;
      for (let tries = 0; stops && tries < 4; tries++) {
        const w: ShopsPlan = plan, street = w.doors.filter((d) => d.out.x * w.frame.n.x + d.out.y * w.frame.n.y < 0), lobbies = street.some((d) => !d.shop) ? street.filter((d) => !d.shop) : street;
        stop = null;
        if (onStreet) {
          for (const size of [aisleSize(q.pickup!), codeAisle(q.pickup!)]) {
            if (stop) break;
            const r = placeOnStreet({ rules: q.pickup!, block: q.block, streets: q.streets, size: (aisleDrawn = size), doors: lobbies, buildings: w.buildings.map((b) => b.polygon), walk: q.shopsParams['width.walk'], clear: [...w.parking, ...(w.collection?.enclosures.flatMap((e) => [e.pad, e.approach]) ?? [])], ...(q.edit?.pickupAt === 'street' ? { asked: true } : {}) });
            if ('why' in r) { why ??= r.why; continue; }
            const spaces = spacesNear(w.frame, r.place.plan.at, stops - 1, w.stalls, w.accessible) ?? [];
            stop = { ...r.place, plan: { ...r.place.plan, spaces }, taken: spaces };
          }
          if (!stop) { onStreet = false; const again = lay(footprint); if (!again) break; plan = again; floors = stack(again); tries--; continue; }
          why = undefined;
        } else for (const size of [aisleSize(q.pickup!), codeAisle(q.pickup!)]) if (!stop) stop = placePickup({ rules: q.pickup!, size: (aisleDrawn = size), frame: w.frame, count: stops, stalls: w.stalls, accessible: w.accessible, bays: w.bays, stall, walkways: w.walkways, walk: q.shopsParams['width.walk'], doors: w.doors, clear: [...w.accessAisles, ...w.crossings.map((c) => c.polygon), ...(w.loading ? [w.loading] : []), ...(w.moreLoading ?? []), ...(w.waste ? [w.waste] : []), ...w.walkways.flatMap((g) => intersection([g], w.bays)), ...(w.collection?.enclosures.flatMap((e) => [e.pad, e.approach]) ?? [])] });
        if (stop) {
          const at = stop.plan, taken = new Set(stop.taken), parking = at.street ? w.parking : union([...difference(w.parking, stop.gone), at.layby, at.aisle]), walkways = difference(union([...w.walkways, ...at.landing]), parking);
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
      // Amenity rooms take floor that would hold homes.
      const floorFor = Math.min(total, fsr ? fsr.value * lot : Infinity) - shopFront, room = Math.max(0, Math.floor((floorFor - shared(Math.min(asked, Math.max(0, Math.floor(floorFor / each + 1e-6)))) / q.efficiency) / each + 1e-6)), parked = q.edit?.spaces !== undefined || !perHome ? Infinity : Math.floor((plan.stalls.length - shops / perShop) / perHome + 1e-6);
      const had: number = best?.homes ?? 0;
      let homes: number = Math.max(0, Math.min(asked, room, parked));
      // Homes on a layout no truck gets through count for less, so one with a way through is found first.
      const through = !q.waste || q.edit?.truck === 'none' || !!plan.collection?.enclosures.length, worth = (n: number, open: boolean) => n * (open ? 1 : 1 - ROUTE_COST);
      if (homes < 1 || worth(homes, through) <= worth(had, reached)) continue;
      let garage = null as Garage | null, dug: Polygon[] = [];
      if (below) {
        const own = plan, bodies = own.buildings.map((b) => b.polygon), c = own.boxes.reduce((s, b) => ({ x: s.x + ((b.x0 + b.x1) / 2) * boxArea(b), y: s.y + ((b.y0 + b.y1) / 2) * boxArea(b), a: s.a + boxArea(b) }), { x: 0, y: 0, a: 0 }), f = own.frame, x = c.x / c.a, y = c.y / c.a;
        // The ramp keeps a walk's width from the building and the planted strip beside the neighbours.
        const free = difference(own.yard, [...offset(bodies, q.shopsParams['width.walk']), ...sides.flatMap((s) => (s.street ? [] : bufferLine([s.a, s.b], p.strip))), ...(stop?.plan.street ? offset([stop.plan.street.pave], STREET_CLEAR) : [])]);
        const lanes = difference(own.parking, [...own.stalls, ...own.accessAisles, ...(stop ? [...(stop.plan.street ? [] : [stop.plan.layby, stop.plan.aisle]), ...stop.plan.spaces] : []), ...(own.loading ? [own.loading] : []), ...(own.moreLoading ?? []), ...(own.waste ? [own.waste] : []), ...(own.collection?.enclosures.map((e) => e.pad) ?? [])]);
        const dig = (n: number, on = free): Garage | null => planGarage({ block: q.block, streets: q.streets, frame: f, lanes, free: on, under: pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y), spaces: Math.ceil(n * rate.home - 1e-6), params: below });
        garage = dig(homes);
        if (garage && garage.capacity < garage.spaces) { homes = Math.floor(garage.capacity / rate.home + 1e-6); garage = worth(homes, through) > worth(had, reached) ? dig(homes) : null; }
        if (!garage) {
          const spaces = new Set(own.accessible), again = reserved.length ? null : dig(homes, union([...free, ...own.stalls.filter((s) => !spaces.has(s) && !stop?.plan.spaces.includes(s))]));
          if (again) { rampOn = [again.ramp.open, ...(again.ramp.drive ? [again.ramp.drive] : [])]; storeys--; }
          continue;
        }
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
      siteChecks({ zone, height: h, shopped, check, of, q1, sides, floors, towers, frame: plan.frame, lot, town, map, area: q.building?.area, ask: (c) => figures.push(c) });
      if (!tests.has(zone)) {
        const back = (s: { a: Pt; b: Pt }) => { const a = inFrame(plan!.frame, s.a), b = inFrame(plan!.frame, s.b); return Math.abs(b.x - a.x) > Math.abs(b.y - a.y); };
        tests.set(zone, zoningTest({ block: q.block, sides: sides.map((s): TestSide => ({ ...s, rear: back(s) })), town, scope: { zone, row, homes: q.homes, ...about }, own: map, shopped, street: p['setback.street'], beside: p['setback.houses'], depth: p.depth, each }));
      }
      reached = through;
      const kept = stop && !ownStops && q.pickup && given === undefined ? Math.max(1, pickupNeed(q.pickup, homes, noParking)) : stops, spare = stop?.plan.spaces.slice(kept - 1) ?? [], pickup = stop && { ...stop.plan, spaces: stop.plan.spaces.slice(0, kept - 1) };
      const bodies = plan.buildings.map((b) => b.polygon), ramp = garage?.ramp, drives = difference(plan.parking, [...plan.stalls, ...plan.accessAisles, ...(plan.loading ? [plan.loading] : [])]);
      const seen = (a: { x: number; y: number }, b: { x: number; y: number }) => { for (let i = 1; i < 40; i++) if (bodies.some((g) => pointInPolygon(pt(a.x + ((b.x - a.x) * i) / 40, a.y + ((b.y - a.y) * i) / 40), g))) return false; return true; };
      const needed = q.pickup ? pickupNeed(q.pickup, homes, noParking) : 0, stopChecks = q.pickup && (pickup || needed) ? checkPickup({
        rules: q.pickup, homes, needed: ownStops && !needed ? ownStops : needed, provided: pickup ? 1 + pickup.spaces.length : 0, front: Math.max(0, ...sides.filter((s) => s.street).map((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y))),
        ...(why ? { why } : {}),
        zone: pickup && { street: !!pickup.street, principal: servesFront(pickup, plan), size: aisleDrawn!, cost: pickup.cost, walk: pickup.walk, through, circle: widestCircle(drives), seen: plan.doors.some((d) => seen(pt(d.at.x + d.out.x * 0.3, d.at.y + d.out.y * 0.3), pickup.at)), clash: ramp && nearest(ramp.at, [...pickup.layby.outer, pickup.layby.outer[0]!]) < q.shopsParams['width.aisle'] / 2 ? 'The garage ramp opens beside the stop.' : null },
      }) : [];
      const local = (g: Polygon): Box => { const c = g.outer.map((o) => inFrame(plan.frame, o)); return { x0: Math.min(...c.map((o) => o.x)), x1: Math.max(...c.map((o) => o.x)), y0: Math.min(...c.map((o) => o.y)), y1: Math.max(...c.map((o) => o.y)) }; };
      // The chute stands at the end of the lifts nearest the shops, so waste is handled in one place.
      const chuteEnd = plan.buildings.map((b): 'x0' | 'x1' => { if (!b.front) return 'x0'; const s = local(b.front), g = local(b.polygon); return s.x0 + s.x1 > g.x0 + g.x1 + 0.1 ? 'x1' : 'x0'; });
      const inside = planFloors({ stacks: floors, chuteEnd, home: q.averageUnitArea, efficiency: q.efficiency, heightOf: (k) => heightOf(k, shopped), ...(q.building?.stairs ? { stairKind: q.building.stairs } : {}), ...(q.building?.lifts ? { liftCount: q.building.lifts } : {}), ...(q.building?.core ? { core: q.building.core } : {}) });
      // The amenity room goes beside a roof terrace where a lower roof is wide enough for one, else on the ground floor.
      const needs = q.amenity?.need({ homes, zone, storeys: reach }), edge = q.amenity?.edge({ zone, storeys: reach }), rooms = needs && q.building?.amenity?.place !== 'building' ? needs.aim.indoor : 0;
      const above = needs && rooms > 0 && q.building?.amenity?.place !== 'ground' ? roofAmenity({ floors: inside.floors, stacks: floors, indoor: rooms, outdoor: needs.aim.outdoor, edge: edge!.value }) : null, atGround = Math.max(0, rooms - (above?.roomArea ?? 0)), rest1 = atGround >= amenityRow('side').value ** 2 ? atGround : 0;
      if (above) inside.floors = withRoom(inside.floors, above);
      // Service rooms go in the building with the largest ground floor.
      const grounds = floors.map((f) => { const g = f.filter((t) => t.from === 1).map((t) => t.box), all = { x0: Math.min(...g.map((b) => b.x0)), x1: Math.max(...g.map((b) => b.x1)), y0: Math.min(...g.map((b) => b.y0)), y1: Math.max(...g.map((b) => b.y1)) }; return boxArea(all) < g.reduce((s, b) => s + boxArea(b), 0) + 1 ? all : [...g].sort((a, b) => boxArea(b) - boxArea(a))[0]!; });
      const main = grounds.reduce((k, g, i) => (boxArea(g) > boxArea(grounds[k]!) + 1e-6 ? i : k), 0), base = grounds[main]!, typical = inside.floors.filter((f) => f.building === main), last = typical.at(-1), topTier = floors[main]!.reduce((x, t) => (t.to > x.to ? t : x)), midY = (base.y0 + base.y1) / 2;
      const across = (p: { x: number; y: number }) => p.x * plan.frame.n.x + p.y * plan.frame.n.y, byDoor = plan.collection?.enclosures.find((e) => e.inside)?.pad, bays = (byDoor ? [byDoor] : [...(plan.loading ? [plan.loading] : []), ...(plan.moreLoading ?? [])]).map((g) => g.outer.map((o) => inFrame(plan.frame, o)));
      // The rear entrance stays on the walk that was laid out to it.
      const atFrame = (p: { x: number; y: number }) => pt(plan.frame.a.x + plan.frame.u.x * p.x + plan.frame.n.x * p.y, plan.frame.a.y + plan.frame.u.y * p.x + plan.frame.n.y * p.y), walkNet = union(offset([...plan.walkways, ...plan.crossings.map((c) => c.polygon)], WALK_NEAR)), walkAt = (p: { x: number; y: number }) => walkNet.findIndex((w) => pointInPolygon(p, w));
      const floorOf = (i: number): Omit<GroundInput, 'wanted'> => {
        const g = grounds[i]!, f = inside.floors.find((x) => x.building === i), core = f?.cores[0] ?? null, mid = core ? (core.y0 + core.y1) / 2 : (g.y0 + g.y1) / 2, half = coreRow('ground.service.width').value / 2, bar = f?.corridors.find((c) => f.parts.some((p) => p.kind !== 'core' && c.y0 >= p.box.y0 && c.y1 <= p.box.y1 && c.x1 - c.x0 > c.y1 - c.y0 && c.x0 < p.box.x1 && c.x1 > p.box.x0));
        const doorsAt = (shop: boolean, back = false) => plan.doors.filter((d) => !!d.shop === shop && (back ? across(d.out) > 0.5 : across(d.out) < 0)).map((d) => inFrame(plan.frame, d.at)).filter((o) => o.x > g.x0 && o.x < g.x1 && Math.abs(o.y - (back ? g.y1 : g.y0)) < 1).map((o) => o.x), near = bays.map((b) => b.reduce((s, o) => s + o.x, 0) / b.length).sort((a, b) => Math.abs(a - (g.x0 + g.x1) / 2) - Math.abs(b - (g.x0 + g.x1) / 2))[0];
        const rear = doorsAt(false, true)[0] ?? null, walk = rear === null ? -1 : walkAt(atFrame({ x: rear, y: g.y1 }));
        return { ground: g, stairs: f?.stairs ?? [], rooms: f?.rooms ?? [], core, spine: bar ? { y0: bar.y0, y1: bar.y1 } : { y0: mid - half, y1: mid + half }, shops: plan.buildings[i]?.front ? [local(plan.buildings[i]!.front!)] : [], shopShare: q.shopShare, shopDoors: doorsAt(true), door: doorsAt(false)[0] ?? null, rear, ...(walk >= 0 ? { walked: (x: number) => walkAt(atFrame({ x, y: g.y1 })) === walk } : {}), home: q.averageUnitArea, deepest: (limitRow(CHECK_RULES, 'depth.both.stop').value - 2 * half) / 2 + 1e-6, loading: near ?? null };
      };
      const loadingAt = bays.length ? (from: { x: number; y: number }) => Math.min(...bays.map((b) => nearest(from, [...b, b[0]!]))) : null;
      /** Open land just outside a wall of a room at the ground: at an end of the building, or behind it (m2). */
      const outside = (b: Box, side: 'x0' | 'x1' | 'y1') => totalArea(intersection([onGround(plan.frame, { x0: side === 'x0' ? b.x0 - GARDEN : side === 'x1' ? b.x1 : b.x0, x1: side === 'x0' ? b.x0 : side === 'x1' ? b.x1 + GARDEN : b.x1, y0: side === 'y1' ? b.y1 : b.y0, y1: side === 'y1' ? b.y1 + GARDEN : b.y1 })], plan.yard));
      const ends = rest1 ? (['x0', 'x1'] as const).map((s) => ({ s, open: outside(base, s) / (base.y1 - base.y0) })).sort((a, b) => b.open - a.open)[0]! : null, amenityAt = ends && ends.open > outside(base, 'y1') / (base.x1 - base.x0) ? base[ends.s] : undefined;
      const service = { building: main, ground: base, roof: topTier.box, ...serviceRooms({
        town: q.serviceTown?.id ?? null, homes, storeys: reach, shops: !!plan.buildings[main]?.front, garbage: q.serviceTown?.garbage(homes) ?? null, indoors, below: !!garage, ground: { ...floorOf(main), ...(amenityAt !== undefined ? { amenityAt } : {}) }, loadingAt,
        roof: topTier.box, lift: last?.lifts[0] ?? pt((base.x0 + base.x1) / 2, midY), tower: !!inside.cores[main]?.tower, storey: heightOf(2, false) - heightOf(1, false), topFloor: heightOf(reach - 1, shopped), ...(rest1 ? { amenity: rest1 } : {}), ...(q.building?.rooms ? { own: q.building.rooms } : {}),
      }) };
      // Another building with shops has a garbage room of its own for them.
      const levels = grounds.map((_, i) => { if (i === main) return service.plan; const f = floorOf(i), size = q.building?.rooms?.['shopGarbage'] ?? townRow('ground.shopGarbage', q.serviceTown?.id)?.value, g = planGround({ ...f, wanted: f.shops.length && size ? [{ id: 'shopGarbage', area: size }] : [] }); for (const c of groundChecks(g, f.shops, loadingAt)) { const had = service.checks.findIndex((o) => o.item === c.item); if (had < 0) service.checks.push(c); else if (service.checks[had]!.level === 'fine') service.checks[had] = c; } return g; });
      // What the zone leaves room for, floor by floor: clear of the yards, stepped back over the wall at the street, and no more than a tower floor above a base.
      const most = Math.max(allowed, reach), f1 = formLimits(town, scope(heightOf(most, shopped), heightOf(most, shopped))), room3 = new Map<string, number>(), standing = Math.max(1, ...floors.map((f) => f.filter((t) => t.core && t.to === reach).length));
      let envelope = 0;
      for (let k = 1; k <= most; k++) {
        const t = heightOf(k, shopped), up = t > f1.wall.value + 1e-6, tower = f1.tall && up, dStreet = Math.max(streetAt(t), front + (up ? f1.step.value : 0)), dSide = Math.max(yard(t), tower ? f1.lotLine.value : 0), plane = planeBack(f1, t), key = `${dStreet.toFixed(2)},${dSide.toFixed(2)},${sides.some((s) => s.low) ? plane.toFixed(2) : ''}`;
        let a = room3.get(key);
        if (a === undefined) { a = totalArea(difference([q.block], sides.flatMap((s) => bufferLine([s.a, s.b], Math.max(0.01, s.street ? dStreet : s.low ? Math.max(dSide, plane) : dSide))))); room3.set(key, a); }
        envelope += Math.min(a, tower ? f1.plate.value * standing : widest);
      }
      // Every way in and out, by kind. A rear entrance stands where its passage meets the back wall.
      const n = plan.frame.n, place = atFrame;
      const doors = plan.doors.flatMap((d) => { if (d.shop || across(d.out) <= 0.5) return [d]; const o = inFrame(plan.frame, d.at), i = grounds.findIndex((g) => o.x > g.x0 && o.x < g.x1 && Math.abs(o.y - g.y1) < 1); return i < 0 ? [d] : levels[i]!.rear ? [{ ...d, at: place(levels[i]!.rear!) }] : []; });
      const entrances: Entrance[] = [...doors.map((d): Entrance => ({ at: d.at, out: d.out, kind: d.shop || across(d.out) < 0.5 ? 'principal' : 'secondary' })), ...levels.flatMap((g) => [...g.exits.map((b): Entrance => ({ at: place({ x: (b.x0 + b.x1) / 2, y: b.y1 }), out: n, kind: 'exit' })), ...[...(g.out ? [g.out] : []), ...g.placed.filter((r) => r.id === 'vault').map(({ box: b }) => ({ x: (b.x0 + b.x1) / 2, y: b.y1 }))].map((p): Entrance => ({ at: place(p), out: n, kind: 'service' }))])];
      const amenity = needs && ((): AmenityPlan => {
        const low = levels.flatMap((g, i) => [...g.placed.filter((r) => r.id === 'amenity').map((r) => ({ box: r.box, i })), ...g.amenity.map((box) => ({ box, i }))]), back = low.flatMap((r) => (['x0', 'x1', 'y1'] as const).filter((s) => Math.abs(r.box[s] - grounds[r.i]![s]) < 0.1).map((s) => ({ box: r.box, s, open: outside(r.box, s) }))).filter((r) => r.open > 1).sort((a, b) => b.open - a.open)[0], across1 = (d: { x: number; y: number }) => ({ x: plan.frame.u.x * d.x + n.x * d.y, y: plan.frame.u.y * d.x + n.y * d.y });
        return {
          need: needs, place: above ? 'roof' : low.length ? 'ground' : null, edge: edge!, building: null, homes: Math.round((rooms / q.averageUnitArea) * 10) / 10, checks: [], ...(above ? { lifts: above.lifts } : {}),
          rooms: [...(above?.room.map((b) => ({ polygon: onGround(plan.frame, b), area: boxArea(b), building: above.building, level: above.level })) ?? []), ...low.map((r) => ({ polygon: onGround(plan.frame, r.box), area: boxArea(r.box), building: r.i, level: 1 }))],
          terraces: above ? [{ polygon: { outer: above.terrace.outer.map(place), holes: above.terrace.holes.map((h) => h.map(place)) }, area: above.terraceArea, building: above.building, level: above.level }] : [],
          doors: above?.doors.map((d) => ({ at: place(d.at), out: across1(d.out), kind: 'secondary' as const })) ?? [], garden: !back ? null : back.s === 'y1' ? { at: place({ x: (back.box.x0 + back.box.x1) / 2, y: back.box.y1 }), out: n } : { at: place({ x: back.box[back.s], y: (back.box.y0 + back.box.y1) / 2 }), out: across1({ x: back.s === 'x0' ? -1 : 1, y: 0 }) },
        };
      })();
      // The door of a room at the ground opens to a short walk into its outdoor space.
      const g1 = amenity?.garden, half1 = q.shopsParams['width.walk'] / 2, step = g1 ? intersection([polygon([[0, -half1], [STEP, -half1], [STEP, half1], [0, half1]].map(([d, k]) => pt(g1.at.x + g1.out.x * d! - g1.out.y * k!, g1.at.y + g1.out.y * d! + g1.out.x * k!)))], rest0.yard) : [];
      if (g1) entrances.push({ ...g1, kind: 'secondary' });
      const rest = { ...rest0, ...(step.length ? { yard: difference(rest0.yard, step), walkways: [...rest0.walkways, ...step] } : {}), doors, stalls: [...rest0.stalls, ...spare] };
      const kept0 = ((r) => r && { need: r.area, own: r.own, source: r.source, ...(r.url ? { url: r.url } : {}) })(q.serviceTown?.garbage(homes)), garbageAt = service.rooms.find((r) => r.id === 'garbage' && r.box), away = byDoor && service.plan.out ? loadingAt!(service.plan.out) : null;
      best = {
        floors: inside.floors, floorChecks: inside.checks, cores: inside.cores, service, grounds: levels, entrances, ...(amenity ? { amenity } : {}), envelope: { used: floors.flat().reduce((s, t) => s + boxArea(t.box) * (t.to - t.from + 1), 0), room: envelope }, pickup: pickup && { ...pickup, needed, checks: stopChecks }, pickupChecks: stopChecks,
        ...rest, ...(rest.collection ? { collection: { ...rest.collection, shared: homes, ...(indoors && kept0 ? { indoor: { ...kept0, area: garbageAt?.area ?? null, away } } : {}) } } : {}), buildings: plan.buildings.map((b) => ({ ...b, units: [b.polygon] })), storeys: reach, height: h, zone, zones, storeysMost: allowed, checks: figures, zoning: tests.get(zone)!,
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

/** Numbers of homes tried where the number asked for does not fit the storeys the person set: the same steps whatever was asked, so asking for more never gives fewer. Search settings. */
const TRY_FROM = 8, TRY_STEP = 1.15;

/**
 * One apartment block. Where the person sets the storeys and asks for more homes than fit, the building is laid out for
 * the most that do, so asking for more never loses the building. Where that height fits nowhere, fewer storeys are drawn.
 */
export function apartmentBlock(q: ApartmentInput): ApartmentPlan | null {
  const first = layApartments(q), set = q.building?.storeys;
  if (!set || (first && first.homes >= q.homes)) return first;
  let best = first;
  // No more homes than floors over the whole block would hold.
  const most = Math.min(q.homes - 1, (polygonArea(q.block) * set * q.efficiency) / q.averageUnitArea);
  // The sizes to try, largest first. Multiplied up, not from a logarithm, whose last digit differs between browsers.
  const sizes: number[] = []; for (let n = TRY_FROM; n <= most; n *= TRY_STEP) sizes.unshift(Math.round(n));
  for (const homes of sizes) {
    if (homes <= (best?.homes ?? 0)) break;
    const r = layApartments({ ...q, homes });
    if (r && r.homes > (best?.homes ?? 0)) best = r;
  }
  if (!best) {
    const { storeys: _, ...building } = q.building!, r = layApartments({ ...q, building });
    if (r) r.notes.push(`${r.storeys} storeys drawn, not ${set}: a building of ${set} storeys does not fit this block with its yards and parking.`);
    return r;
  }
  if (best !== first && !best.notes.some((n) => n.startsWith('The block has room for'))) best.notes.push(`The block has room for ${best.homes} homes at ${best.storeys} storeys, short of ${q.homes}.`);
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
