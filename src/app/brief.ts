/**
 * The block brief (SPEC 24 step 5, Phase 17): which blocks the person needs, and the blocks placed for them. The person
 * names uses and counts; size, amount and rough location are optional. Plot proposes places, and says what did not fit.
 */
import { cleanHold, type Holding, cleanMark, type Marked } from './decisionMarks.ts';
import { cleanStudy, type PondStudyRecord } from './pondStanding.ts';
import { AMENITY_PLACES, type AmenityEdit, type AmenityPlace } from '../principles/amenity.ts';
import { serviceRules, type SchoolLevel } from '../principles/siteServices.ts';
import data from '../../rulesets/plot-design-defaults/blocks.json' with { type: 'json' };
import { polygon, polygonArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { mainStreetDepth, mainStreetParams } from '../principles/mainStreet.ts';
import { townhouseDepths, townhouseForm, townhouseParams } from '../principles/townhouseBlock.ts';
import { BLOCK_SEARCH, BLOCK_USES, type BlockAsk, type BlockUse, type PlacedBlock } from '../principles/blocks.ts';
import { cleanMix, isMixUse, type BlockMix } from '../principles/blockParts.ts';
import type { ParkingEdit } from '../principles/shopsBlock.ts';
import { RAMP_SHAPES } from '../principles/garageRamp.ts';
import type { BuildingEdit } from '../principles/apartmentBlock.ts';
import { sanitiseWants, type RoundWant } from '../principles/programme.ts';
import { TRAFFIC_DEFAULTS } from '../principles/trafficDefaults.ts';
import { loadRuleset, resolve } from '../rules/index.ts';
import { estimatePond, type PondEstimate } from '../stormwater/pondSize.ts';

export interface BriefItem {
  id: string;
  use: BlockUse;
  count: number;
  /** Area of each block (m2); null takes the design default. */
  area: number | null;
  /** The least and the most each block may be (m2), where the person says so. */
  least?: number;
  most?: number;
  /** What each block holds, where the person says so: homes, shop floor (m2), students. */
  homes?: number;
  floor?: number;
  students?: number;
  /** How many homes there will be is not decided: they are left out of every total, which says so, and none are estimated. */
  homesOpen?: true;
  /** Beds in a care home, counted apart from homes. Left out means not known. */
  beds?: number;
  /** Guest suites in an inn or hotel, counted apart from homes and beds. Left out means not known. */
  suites?: number;
  /** A secondary school; elementary where left out. */
  level?: SchoolLevel;
  /** What a pond left without a size is estimated from: land draining to each (ha; the site if blank), its hard surface (percent) and flood storage in each (m3). */
  drainage?: number;
  hard?: number;
  flood?: number;
  /** Rough location for the item's blocks. */
  at?: Pt;
  /** Added and sized by Plot for a site planned as a neighbourhood; the person's first change makes it theirs. */
  auto?: true;
  /** Added for a starred point the list had no block for (planPoints.ts). */
  starred?: true;
}

/** A block placed for the brief. */
export interface PlannedBlock extends Marked, Holding { id: string; item: string; use: BlockUse; ring: Ring; /** A piece that only brings its block to a street. */ way?: true; /** The drainage study that supports a pond here (pondStudy.ts). */ study?: PondStudyRecord; /** A change to its outline that Plot suggests and has not made (SPEC 6.8). */ offer?: { ring: Ring; why: string; /** What the plan has now and would lose by it. */ cost?: string }; /** What the person wants round it (principles/programme.ts). */ round?: RoundWant[]; /** Stays exactly as it is, or as `hold` says, when Plot draws the streets or places blocks again: the person drew it, reshaped it or asked to keep it. */ keep?: boolean; /** The person's own parking for a shops or apartment block. */ parking?: ParkingEdit; /** The zone and storeys the person set for an apartment building. */ building?: BuildingEdit; /** The person's own building mix; blank, the block is all of its use. */ mix?: BlockMix; /** Its rows are laid out arm by arm, each on its own street (SPEC 26.7). */ wings?: true }

export const BLOCK_LABELS: Record<BlockUse, string> = {
  commercial: 'Shops', mixed_use: 'Mixed use', apartment: 'Apartments', stacked_townhouse: 'Stacked townhouses', back_to_back_townhouse: 'Back-to-back townhouses',
  condo_townhouse: 'Condominium townhouses', park: 'Park', school: 'School', civic: 'Civic site', stormwater: 'Stormwater pond', future: 'Future phase', undecided: 'Decide later',
};
/** Uses with homes in them. */
export const HOME_USES: readonly BlockUse[] = ['mixed_use', 'apartment', 'stacked_townhouse', 'back_to_back_townhouse', 'condo_townhouse'];
export const SHOP_USES: readonly BlockUse[] = ['commercial', 'mixed_use'];
/** Uses that can take shop floor: an apartment block has none unless the person asks for it. */
export const SHOP_FLOOR_USES: readonly BlockUse[] = [...SHOP_USES, 'apartment'];

const RULES = loadRuleset(data);
const SIZE: Partial<Record<BlockUse, string>> = { commercial: 'commercial', mixed_use: 'mixedUse', apartment: 'apartment', stacked_townhouse: 'townhouse', back_to_back_townhouse: 'townhouse', condo_townhouse: 'townhouse', park: 'park', school: 'school', civic: 'civic', future: 'other', undecided: 'other' };

/** The site a school is proposed at: area (ha) or frontage (m). */
const school = (level: SchoolLevel, k: 'area' | 'frontage') => serviceRules().value[`school.${level}.${k}`];

/** The size proposed for a use, or null where it depends on the site (a pond: see pondFor). */
export const defaultBlockArea = (use: BlockUse): number | null => (SIZE[use] ? resolve(RULES, `design.block.area.${SIZE[use]}`).value : null);

/** The estimate for each pond of an item: all of a site of `siteArea` (m2) drains to the ponds asked for, in equal shares, unless the person says otherwise. */
export function pondFor(item: BriefItem, brief: readonly BriefItem[], siteArea: number): PondEstimate | null {
  if (item.use !== 'stormwater') return null;
  const given = brief.reduce((s, b) => s + (b.use === 'stormwater' && b.drainage ? b.drainage * b.count : 0), 0), blank = brief.reduce((s, b) => s + (b.use === 'stormwater' && !b.drainage ? b.count : 0), 0);
  const drainage = item.drainage ?? Math.max(0, siteArea / 10_000 - given) / Math.max(1, blank);
  return drainage > 0 ? estimatePond(drainage, item.hard, item.flood) : null;
}

/** The uses whose homes are estimated from the size of the block, and the rule with their homes for each net hectare. */
const HOMES_RULE: Partial<Record<string, string>> = { apartment: 'apartment', stacked_townhouse: 'stackedTownhouse', back_to_back_townhouse: 'backToBackTownhouse', condo_townhouse: 'condoTownhouse' };
export const homesFromSize = (use: string): boolean => use in HOMES_RULE;
/** Homes a block is estimated to hold from its size, where the person gives none. Zero for the uses Plot has no density for. */
export const blockHomes = (use: string, area: number): number => (homesFromSize(use) ? Math.round((area / 10_000) * resolve(RULES, `design.block.homes.${HOMES_RULE[use]}`).value) : 0);

const shopRule = (k: string) => resolve(RULES, `design.block.shops.${k}`).value;

/** Shop floor of the smallest corner store (m2). */
export const leastStore = (): number => shopRule('cornerStoreFloor');

/** Land a shops block takes for its floor (m2): never less than one corner store needs, nor more than the size for a neighbourhood centre unless the person gave the floor. */
function shopsBlockArea(floor: number | undefined, given = false): number {
  const most = defaultBlockArea('commercial')!;
  if (floor === undefined) return most;
  const area = Math.max(floor, shopRule('cornerStoreFloor')) / (shopRule('coverage') / 100);
  return given ? area : Math.min(most, area);
}
/** Shop floor a shops block holds where the person gives none (m2). */
export const shopsBlockFloor = (area: number): number => area * (shopRule('coverage') / 100);

/** Shop floor nearby homes support (m2), low to high, by the two methods in docs/METHODS.md. */
export function shopSupport(homes: number, people: number): { low: number; high: number } {
  const a = homes * shopRule('perHomeSpending'), b = people * shopRule('perPerson');
  return { low: Math.min(a, b), high: Math.max(a, b) };
}

/**
 * Shop fronts to open in each main street block, sized to local demand. A block with a floor from the person opens what
 * that takes. The others open one front each, then one at a time in turn, so facing blocks match, while the total stays
 * within `most` (m2). `fronts` is the floor of each front a block has room for, from the junction outward.
 */
export function openFronts(blocks: readonly { fronts: readonly number[]; floor?: number }[], most: number): number[] {
  const sum = (b: { fronts: readonly number[] }, n: number) => b.fronts.slice(0, n).reduce((s, f) => s + f, 0);
  const open = blocks.map((b) => {
    if (b.floor === undefined) return Math.min(1, b.fronts.length);
    let n = 0;
    while (n < b.fronts.length && sum(b, n) < b.floor - 0.5) n++;
    return n;
  });
  let total = blocks.reduce((s, b, i) => s + (b.floor ?? sum(b, open[i]!)), 0);
  for (let more = true; more;) {
    more = false;
    blocks.forEach((b, i) => {
      const next = b.fronts[open[i]!];
      if (b.floor !== undefined || next === undefined || total + next > most) return;
      open[i]!++; total += next; more = true;
    });
  }
  return open;
}

/** The size to aim for, inside the range the person gives. */
const within = (b: Pick<BriefItem, 'least' | 'most'>, area: number) => Math.min(b.most ?? Infinity, Math.max(b.least ?? 0, area));
/** The brief as blocks to place, one for each. Items with no size to go by are left out. `support`: shop floor the homes the site may hold would support, which sizes a shops block left blank. */
export function blockAsks(brief: readonly BriefItem[], support?: number, siteArea = 0): BlockAsk[] {
  const count = brief.reduce((s, b) => s + (b.use === 'commercial' ? b.count : 0), 0);
  return brief.flatMap((b) => {
    const area = b.area ?? (b.use === 'commercial' ? (b.floor ? shopsBlockArea(b.floor, true) : shopsBlockArea(support === undefined ? undefined : support / count)) : b.use === 'stormwater' ? pondFor(b, brief, siteArea)?.area : b.use === 'school' && b.level === 'secondary' ? school(b.level, 'area') * 10_000 : defaultBlockArea(b.use));
    if (!area) return [];
    // The frontage goes with the default size: a person who sets a smaller school has their own site in mind.
    const frontage = b.use === 'school' && b.area === null ? (b.level === 'secondary' ? school(b.level, 'frontage') : resolve(RULES, 'design.block.frontage.school').value) : undefined;
    // Mixed use lines the main street at the depth of its typology instead of filling a pad.
    const main = mainStreetParams(), depth = b.use === 'mixed_use' ? mainStreetDepth(main) : undefined;
    // Townhouse rows fill some depths and leave land idle at others.
    const form = townhouseForm(b.use), fits = form ? townhouseDepths(form, townhouseParams()) : undefined;
    return Array.from({ length: b.count }, () => ({ item: b.id, use: b.use, area: within(b, area), ...(b.least ? { least: b.least } : {}), ...(b.most ? { most: b.most } : {}), ...(fits ? { fits } : {}), ...(depth ? { depth, through: depth - main['setback.rear'] } : {}), ...(frontage ? { frontage } : {}), ...(b.at ? { at: b.at } : {}) }));
  });
}

/** The most pickup spaces a person may enter: a slip of the keyboard, not a planning limit. */
const PICKUP_MOST = 30;
/** A parking setting read back or typed in: only what is valid, or undefined where nothing is set. */
export function cleanParking(raw: unknown): ParkingEdit | undefined {
  const p = (raw ?? {}) as ParkingEdit & { walkwayRows?: string }, level = p.level ?? (p.walkwayRows === 'underground' ? 'underground' : undefined), out: ParkingEdit = {
    ...(Number.isFinite(p.spaces) && p.spaces! >= 0 ? { spaces: Math.round(p.spaces!) } : {}),
    ...(p.place === 'behind' || p.place === 'beside' ? { place: p.place } : {}), ...(p.drive === 'front' || p.drive === 'side' ? { drive: p.drive } : {}), ...(p.favour === 'parking' ? { favour: p.favour } : {}), ...(p.truck === 'none' ? { truck: p.truck } : {}), ...(p.waste === 'inside' || p.waste === 'outside' ? { waste: p.waste } : {}), ...(level === 'surface' || level === 'underground' ? { level } : {}), ...(Number.isFinite(p.uplift) && p.uplift! >= 0 ? { uplift: p.uplift! } : {}), ...(Number.isFinite(p.pickup) && p.pickup! >= 0 ? { pickup: Math.min(PICKUP_MOST, Math.round(p.pickup!)) } : {}), ...(p.pickupAt === 'street' || p.pickupAt === 'site' ? { pickupAt: p.pickupAt } : {}), ...(RAMP_SHAPES.includes(p.ramp!) ? { ramp: p.ramp! } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/** The most storeys a person may enter: a slip of the keyboard, not a planning limit. */
const STOREYS_MOST = 60, LIFTS_MOST = 12;
export function cleanBuilding(raw: unknown): BuildingEdit | undefined {
  const p = (raw ?? {}) as BuildingEdit, rooms = Object.entries(p.rooms && typeof p.rooms === 'object' ? p.rooms : {}).filter(([, v]) => Number.isFinite(v) && v > 0), out: BuildingEdit = { ...(typeof p.zone === 'string' && p.zone ? { zone: p.zone } : {}), ...(Number.isFinite(p.storeys) && p.storeys! >= 1 ? { storeys: Math.min(STOREYS_MOST, Math.round(p.storeys!)) } : {}), ...(Number.isFinite(p.height) && p.height! > 0 ? { height: p.height! } : {}), ...(Number.isFinite(p.fsr) && p.fsr! > 0 ? { fsr: p.fsr! } : {}), ...(typeof p.area === 'string' && p.area ? { area: p.area } : {}), ...(p.core && p.core.length > 0 && p.core.width > 0 && Number.isFinite(p.core.length + p.core.width) ? { core: { length: p.core.length, width: p.core.width } } : {}), ...(p.stairs === 'scissor' || p.stairs === 'separate' ? { stairs: p.stairs } : {}), ...(Number.isFinite(p.lifts) && p.lifts! >= 1 ? { lifts: Math.min(LIFTS_MOST, Math.round(p.lifts!)) } : {}), ...(rooms.length ? { rooms: Object.fromEntries(rooms) } : {}) };
  const a = cleanAmenity(p.amenity);
  if (a) out.amenity = a;
  return Object.keys(out).length ? out : undefined;
}
function cleanAmenity(raw: unknown): AmenityEdit | undefined {
  const a = (raw ?? {}) as AmenityEdit, rate = (v: unknown): v is number => Number.isFinite(v) && (v as number) >= 0, out: AmenityEdit = { ...(AMENITY_PLACES.includes(a.place as AmenityPlace) ? { place: a.place! } : {}), ...(rate(a.indoor) ? { indoor: a.indoor } : {}), ...(rate(a.outdoor) ? { outdoor: a.outdoor } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/** Blocks placed again keep the parking and the building mix the person set: the first block of an item takes the first one's, and so on. */
export function keepParking(before: readonly PlannedBlock[], after: readonly PlannedBlock[]): PlannedBlock[] {
  const nth = (list: readonly PlannedBlock[], i: number) => list.slice(0, i).filter((q) => q.item === list[i]!.item).length;
  return after.map((b, i) => {
    if (b.parking || b.building || b.mix || before.some((q) => q.id === b.id)) return b;
    const was = before.filter((q) => q.item === b.item && q.use === b.use)[nth(after, i)];
    return was?.parking || was?.building || was?.mix ? { ...b, ...(was.parking ? { parking: was.parking } : {}), ...(was.building ? { building: was.building } : {}), ...(was.mix ? { mix: was.mix } : {}) } : b;
  });
}

/** The asks left once the blocks that stay have answered theirs, one each. */
export function asksLeft(asks: readonly BlockAsk[], stay: readonly PlannedBlock[]): BlockAsk[] {
  const n = new Map<string, number>();
  for (const p of stay) n.set(p.item, (n.get(p.item) ?? 0) + 1);
  return asks.filter((a) => { const k = n.get(a.item) ?? 0; if (k) n.set(a.item, k - 1); return !k; });
}

/** A ring's area (m2). */
export const ringArea = (ring: Ring) => polygonArea(polygon([...ring]));

export const plannedFrom = (placed: readonly PlacedBlock[], id: () => string): PlannedBlock[] => placed.map((p) => ({ id: id(), item: p.item, use: p.use, ring: p.polygon.outer }));

/** What a block holds, as the person gave it. Left blank, mixed use is estimated from its layout, townhouse blocks from the rows drawn in them, and apartments from their size (subdivide.ts). */
export interface BlockHolds { use: BlockUse; homes?: number; floor?: number; students?: number }

/** Homes in a block and the vehicle trips a day it makes. */
export function blockLoad(item: BlockHolds | undefined): { homes: number; trips: number } {
  if (!item) return { homes: 0, trips: 0 };
  const rate = (id: string) => resolve(TRAFFIC_DEFAULTS, `design.traffic.${id}`).value;
  const homes = HOME_USES.includes(item.use) ? item.homes ?? 0 : 0;
  const shops = SHOP_FLOOR_USES.includes(item.use) ? item.floor ?? 0 : 0, students = item.use === 'school' ? item.students ?? 0 : 0;
  return { homes, trips: homes * rate('tripsPerApartment') + (shops / 100) * rate('tripsPer100m2Shops') + students * rate('tripsPerStudent') };
}

export interface BriefLine { item: BriefItem; placed: number; areas: number[]; /** The size aimed for (m2), or null where it is not known. */ want: number | null; /** What stands between the item and being delivered, in plain words. */ short: string | null }

/** The brief against what was placed, item by item. `drawn`: the blocks as the plan has them, with the leftover land each took in. */
export function briefReport(brief: readonly BriefItem[], planned: readonly PlannedBlock[], drawn: readonly { id: string; polygon: Polygon }[] = [], siteArea = 0): BriefLine[] {
  return brief.map((item) => {
    const own = planned.filter((p) => p.item === item.id && p.use === item.use), want = item.area ?? pondFor(item, brief, siteArea)?.area ?? defaultBlockArea(item.use);
    const missing = item.count - own.length, areas = own.map((p) => polygonArea(drawn.find((d) => d.id === p.id)?.polygon ?? polygon([...p.ring])));
    // A block the person fixed keeps its size, whatever range they give later: that is theirs to settle.
    const off = areas.filter((a) => a < (item.least ?? 0) * (1 - BLOCK_SEARCH.area) || a > (item.most ?? Infinity) * (1 + BLOCK_SEARCH.area)).length;
    const short = [missing > 0 && want ? `${missing} of ${item.count} not placed.` : '', off ? `${off === 1 && areas.length === 1 ? 'It is' : `${off} of them ${off === 1 ? 'is' : 'are'}`} outside the sizes you gave.` : ''].filter(Boolean).join(' ');
    return { item, placed: own.length, areas, want: want ? within(item, want) : null, short: !want ? 'Give a size.' : short || null };
  });
}

/** Uses that may hold a care home. */
export const CARE_USES: readonly string[] = ['apartment', 'civic'];
/** Care beds the person gave, over every block. They are not homes, so no count of homes takes them in. */
export const careBeds = (brief: readonly BriefItem[]): number => brief.reduce((n, b) => n + (CARE_USES.includes(b.use) ? b.count * (b.beds ?? 0) : 0), 0);

/** Uses that may hold guest suites. */
export const SUITE_USES: readonly string[] = ['commercial', 'mixed_use', 'civic'];
/** Guest suites the person gave, over every block. */
export const guestSuites = (brief: readonly BriefItem[]): number => brief.reduce((n, b) => n + (SUITE_USES.includes(b.use) ? b.count * (b.suites ?? 0) : 0), 0);
/** Uses held for later: what they will hold is not decided by their nature. */
export const LATER_USES: readonly string[] = ['future', 'undecided'];

/** Homes left blank are estimated; students are not: the schools with no number of students. */
export const uncounted = (brief: readonly BriefItem[]): BriefItem[] => brief.filter((b) => b.count > 0 && b.use === 'school' && !b.students);

export interface ShopDemand {
  floor: number;
  /** Homes counted: on the site and nearby. */
  homes: number;
  /** Shop floor those homes would support (m2), low to high, by the two methods in docs/METHODS.md. */
  low: number;
  high: number;
  /** Shop floor past what the homes support (m2): it needs outside demand. */
  outside: number;
  /** Local trade alone, a mix usual for a main street, or more outside trade than usual. */
  level: 'local' | 'mixed' | 'outside';
  text: string;
}

/**
 * Shop floor against local demand: homes on the site and those the person says are nearby (docs/METHODS.md). What is
 * past it depends on outside demand, which Plot cannot measure, so this informs and never limits. Null with no shops.
 */
export function shopDemand(floor: number, onSite: number, personsPerHome: number, nearby: number): ShopDemand | null {
  if (!(floor > 0)) return null;
  const rule = shopRule, homes = onSite + nearby, { low, high } = shopSupport(homes, homes * personsPerHome);
  const outside = Math.max(0, floor - high), usual = rule('localShareLow') / 100;
  // Judged on the middle of the range, so the generous method alone never makes a layout look usual.
  const level = outside <= 0 ? 'local' : (low + high) / 2 / floor >= usual ? 'mixed' : 'outside';
  const n = (v: number) => Math.round(v).toLocaleString('en-CA'), m2 = (v: number) => `${n(v)} m\u00b2`;
  const local = `Local demand: ${n(homes)} homes ${nearby > 0 ? 'on the site and nearby' : 'on the site'} would support about ${n(low)} to ${m2(high)} of shops and services.`;
  const share = `${rule('localShareLow')} to ${rule('localShareHigh')}%`;
  const rest = level === 'local' ? ` The ${m2(floor)} here is within that.`
    : ` Outside demand: the other ${m2(outside)} of the ${m2(floor)} here needs passing traffic, visitors or homes elsewhere. ${level === 'mixed' ? `A main street usually draws ${share} of its trade locally, so this mix is common.` : `That is more than usual: a main street generally draws ${share} of its trade locally. A market study would test it.`}`;
  const store = homes < rule('cornerStoreHomes') ? ` One corner store alone usually needs about ${n(rule('cornerStoreHomes'))} homes or a busy road.` : '';
  return { floor, homes, low, high, outside, level, text: local + rest + store };
}

/** A block with a use. A mix goes with homes: a use that holds no other buildings drops it. */
const used = ({ mix, ...p }: PlannedBlock, use: BlockUse): PlannedBlock => ({ ...p, use, ...(mix && isMixUse(use) ? { mix } : {}) });

type BriefState = { brief: BriefItem[]; planned: PlannedBlock[] };

/** Change an item: its blocks follow a new use, and blocks past a smaller count are given up. */
export function editItem(s: BriefState, id: string, patch: Partial<Omit<BriefItem, 'id'>>): BriefState {
  const brief = s.brief.map((b) => { if (b.id !== id) return b; const { auto: _, starred: __, ...own } = b; return { ...own, ...patch }; }), item = brief.find((b) => b.id === id);
  if (!item) return s;
  let n = 0;
  return { brief, planned: s.planned.flatMap((p) => (p.item !== id ? [p] : n++ < item.count ? [used(p, item.use)] : [])) };
}

export const removeItem = (s: BriefState, id: string): BriefState => ({ brief: s.brief.filter((b) => b.id !== id), planned: s.planned.filter((p) => p.item !== id) });

/** Give one placed block a line of its own in the list, so it can take its own use or place. */
export function splitBlock(s: BriefState, id: string, own: string, patch: Partial<Omit<BriefItem, 'id' | 'count'>>): BriefState {
  const block = s.planned.find((p) => p.id === id), item = block && s.brief.find((b) => b.id === block.item);
  if (!block || !item) return s;
  const alone = item.count <= 1, key = alone ? item.id : own;
  const { least, most, homes, homesOpen, floor, students, beds, suites, level, auto: _, starred: __, ...base } = item;
  // Another use holds different things, so what the person gave for the old one does not carry over.
  const holds = patch.use && patch.use !== item.use ? { area: null } : { ...(least ? { least } : {}), ...(most ? { most } : {}), ...(homes ? { homes } : {}), ...(homesOpen ? { homesOpen } : {}), ...(suites ? { suites } : {}), ...(floor ? { floor } : {}), ...(students ? { students } : {}), ...(beds ? { beds } : {}), ...(level ? { level } : {}) };
  const next: BriefItem = { ...base, ...holds, ...patch, id: key, count: 1 };
  const brief = alone ? s.brief.map((b) => (b.id === item.id ? next : b)) : [...s.brief.map((b) => (b.id === item.id ? { ...b, count: b.count - 1 } : b)), next];
  return { brief, planned: s.planned.map((p) => (p.id === id ? { ...used(p, next.use), item: key } : p)) };
}

const isUse = (u: unknown): u is BlockUse => (BLOCK_USES as readonly unknown[]).includes(u);
const isPt = (p: unknown): p is Pt => !!p && Number.isFinite((p as Pt).x) && Number.isFinite((p as Pt).y);

export function sanitiseBrief(raw: unknown): BriefItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): BriefItem[] => {
    const b = x as Partial<BriefItem> | null;
    if (!b || typeof b.id !== 'string' || !isUse(b.use)) return [];
    const num = (k: 'least' | 'most' | 'homes' | 'floor' | 'students' | 'beds' | 'suites' | 'drainage' | 'hard' | 'flood') => (typeof b[k] === 'number' && (b[k]! > 0 || (k === 'homes' && b[k] === 0)) ? { [k]: b[k] } : {}); // No homes is an answer; a blank is not.
    return [{ id: b.id, use: b.use, count: Math.max(0, Math.min(50, Math.round(Number(b.count) || 0))), area: typeof b.area === 'number' && b.area > 0 ? b.area : null, ...(b.auto === true ? { auto: true as const, ...(b.starred === true ? { starred: true as const } : {}) } : {}), ...num('least'), ...num('most'), ...num('homes'), ...num('floor'), ...num('students'), ...num('beds'), ...num('suites'), ...(b.homesOpen === true ? { homesOpen: true as const } : {}), ...(b.level === 'secondary' ? { level: b.level } : {}), ...num('drainage'), ...num('hard'), ...num('flood'), ...(isPt(b.at) ? { at: { x: b.at.x, y: b.at.y } } : {}) }];
  });
}

export function sanitisePlanned(raw: unknown): PlannedBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): PlannedBlock[] => {
    const p = x as Partial<PlannedBlock> | null;
    if (!p || typeof p.id !== 'string' || typeof p.item !== 'string' || !Array.isArray(p.ring) || p.ring.length < 3 || !p.ring.every(isPt)) return [];
    // A use this version does not know: the land the person fixed stays, with its use to be decided again. Plot's own block goes.
    if (!isUse(p.use) && p.keep !== true) return [];
    const use: BlockUse = isUse(p.use) ? p.use : 'undecided';
    return [{ id: p.id, item: p.item, use, ring: p.ring.map((q) => ({ x: q.x, y: q.y })), ...(p.keep === true ? { keep: true, ...cleanHold(p), ...(p.way === true ? { way: true } : {}) } : {}), ...cleanMark(p), ...(sanitiseWants(p.round).length ? { round: sanitiseWants(p.round) } : {}), ...(p.keep === true && use === 'stormwater' && cleanStudy(p.study) ? { study: cleanStudy(p.study)! } : {}), ...(p.keep === true && Array.isArray(p.offer?.ring) && p.offer.ring.length > 2 && p.offer.ring.every(isPt) ? { offer: { ring: p.offer.ring.map((q) => ({ x: q.x, y: q.y })), why: String(p.offer.why ?? '').slice(0, 300), ...(typeof p.offer.cost === 'string' && p.offer.cost ? { cost: p.offer.cost.slice(0, 300) } : {}) } } : {}), ...(cleanParking(p.parking) ? { parking: cleanParking(p.parking)! } : {}), ...(cleanBuilding(p.building) ? { building: cleanBuilding(p.building)! } : {}), ...(isMixUse(use) && cleanMix(p.mix) ? { mix: cleanMix(p.mix)! } : {}), ...(p.wings === true ? { wings: true as const } : {}) }];
  });
}

/** Every placed block has its line in the list: one whose line could not be read gets a new line, so it is never lost. */
export function withLines(brief: readonly BriefItem[], planned: readonly PlannedBlock[]): BriefItem[] {
  const out = [...brief];
  for (const p of planned) if (!out.some((b) => b.id === p.item)) out.push({ id: p.item, use: p.use, count: planned.filter((q) => q.item === p.item).length, area: null });
  return out;
}
