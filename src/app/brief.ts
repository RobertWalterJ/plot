/**
 * The block brief (SPEC 24 step 5, Phase 17): which blocks the person needs, and the blocks placed for them. The person
 * names uses and counts; size, amount and rough location are optional. Plot proposes places, and says what did not fit.
 */
import data from '../../rulesets/plot-design-defaults/blocks.json' with { type: 'json' };
import { polygon, polygonArea, type Pt, type Ring } from '../geometry/index.ts';
import { mainStreetDepth, mainStreetParams } from '../principles/mainStreet.ts';
import { BLOCK_USES, type BlockAsk, type BlockUse, type PlacedBlock } from '../principles/blocks.ts';
import { TRAFFIC_DEFAULTS } from '../principles/trafficDefaults.ts';
import { loadRuleset, resolve } from '../rules/index.ts';

export interface BriefItem {
  id: string;
  use: BlockUse;
  count: number;
  /** Area of each block (m2); null takes the design default. */
  area: number | null;
  /** What each block holds, where the person says so: homes, shop floor (m2), students. */
  homes?: number;
  floor?: number;
  students?: number;
  /** Rough location for the item's blocks. */
  at?: Pt;
}

/** A block placed for the brief. */
export interface PlannedBlock { id: string; item: string; use: BlockUse; ring: Ring }

export const BLOCK_LABELS: Record<BlockUse, string> = {
  commercial: 'Shops', mixed_use: 'Mixed use', apartment: 'Apartments', stacked_townhouse: 'Stacked townhouses', back_to_back_townhouse: 'Back-to-back townhouses',
  condo_townhouse: 'Condominium townhouses', park: 'Park', school: 'School', stormwater: 'Stormwater pond', future: 'Future phase', undecided: 'Decide later',
};
/** Uses with homes in them. */
export const HOME_USES: readonly BlockUse[] = ['mixed_use', 'apartment', 'stacked_townhouse', 'back_to_back_townhouse', 'condo_townhouse'];
export const SHOP_USES: readonly BlockUse[] = ['commercial', 'mixed_use'];

const RULES = loadRuleset(data);
const SIZE: Partial<Record<BlockUse, string>> = { commercial: 'commercial', mixed_use: 'mixedUse', apartment: 'apartment', stacked_townhouse: 'townhouse', back_to_back_townhouse: 'townhouse', condo_townhouse: 'townhouse', park: 'park', school: 'school', future: 'other', undecided: 'other' };

/** The size proposed for a use, or null where only the person can say (a pond depends on the land draining to it). */
export const defaultBlockArea = (use: BlockUse): number | null => (SIZE[use] ? resolve(RULES, `design.block.area.${SIZE[use]}`).value : null);

/** The brief as blocks to place, one for each. Items with no size to go by are left out. */
export function blockAsks(brief: readonly BriefItem[]): BlockAsk[] {
  return brief.flatMap((b) => {
    const area = b.area ?? defaultBlockArea(b.use);
    if (!area) return [];
    // The frontage goes with the default size: a person who sets a smaller school has their own site in mind.
    const frontage = b.use === 'school' && b.area === null ? resolve(RULES, 'design.block.frontage.school').value : undefined;
    // Mixed use lines the main street at the depth of its typology instead of filling a pad.
    const depth = b.use === 'mixed_use' ? mainStreetDepth(mainStreetParams()) : undefined;
    return Array.from({ length: b.count }, () => ({ item: b.id, use: b.use, area, ...(depth ? { depth } : {}), ...(frontage ? { frontage } : {}), ...(b.at ? { at: b.at } : {}) }));
  });
}

export const plannedFrom = (placed: readonly PlacedBlock[], id: () => string): PlannedBlock[] => placed.map((p) => ({ id: id(), item: p.item, use: p.use, ring: p.polygon.outer }));

/** Homes in a block of an item, and the vehicle trips a day it makes, from the figures the person gave. */
export function blockLoad(item: BriefItem | undefined): { homes: number; trips: number } {
  if (!item) return { homes: 0, trips: 0 };
  const rate = (id: string) => resolve(TRAFFIC_DEFAULTS, `design.traffic.${id}`).value;
  const homes = HOME_USES.includes(item.use) ? item.homes ?? 0 : 0;
  const shops = SHOP_USES.includes(item.use) ? item.floor ?? 0 : 0, students = item.use === 'school' ? item.students ?? 0 : 0;
  return { homes, trips: homes * rate('tripsPerApartment') + (shops / 100) * rate('tripsPer100m2Shops') + students * rate('tripsPerStudent') };
}

export interface BriefLine { item: BriefItem; placed: number; areas: number[]; /** What stands between the item and being delivered, in plain words. */ short: string | null }

/** The brief against what was placed, item by item. */
export function briefReport(brief: readonly BriefItem[], planned: readonly PlannedBlock[]): BriefLine[] {
  return brief.map((item) => {
    const own = planned.filter((p) => p.item === item.id && p.use === item.use), want = item.area ?? defaultBlockArea(item.use);
    const missing = item.count - own.length;
    return { item, placed: own.length, areas: own.map((p) => polygonArea(polygon([...p.ring]))), short: !want ? 'Give a size.' : missing > 0 && own.length + missing > 0 ? `${missing} of ${item.count} not placed.` : null };
  });
}

/** Trips are counted only from figures the person gave: the uses with none. */
export const uncounted = (brief: readonly BriefItem[]): BriefItem[] => brief.filter((b) => b.count > 0
  && ((HOME_USES.includes(b.use) && !b.homes) || (SHOP_USES.includes(b.use) && !b.floor) || (b.use === 'school' && !b.students)));

const isUse = (u: unknown): u is BlockUse => (BLOCK_USES as readonly unknown[]).includes(u);
const isPt = (p: unknown): p is Pt => !!p && Number.isFinite((p as Pt).x) && Number.isFinite((p as Pt).y);

export function sanitiseBrief(raw: unknown): BriefItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): BriefItem[] => {
    const b = x as Partial<BriefItem> | null;
    if (!b || typeof b.id !== 'string' || !isUse(b.use)) return [];
    const num = (k: 'homes' | 'floor' | 'students') => (typeof b[k] === 'number' && b[k]! > 0 ? { [k]: b[k] } : {});
    return [{ id: b.id, use: b.use, count: Math.max(0, Math.min(50, Math.round(Number(b.count) || 0))), area: typeof b.area === 'number' && b.area > 0 ? b.area : null, ...num('homes'), ...num('floor'), ...num('students'), ...(isPt(b.at) ? { at: { x: b.at.x, y: b.at.y } } : {}) }];
  });
}

export function sanitisePlanned(raw: unknown): PlannedBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): PlannedBlock[] => {
    const p = x as Partial<PlannedBlock> | null;
    if (!p || typeof p.id !== 'string' || typeof p.item !== 'string' || !isUse(p.use) || !Array.isArray(p.ring) || p.ring.length < 3 || !p.ring.every(isPt)) return [];
    return [{ id: p.id, item: p.item, use: p.use, ring: p.ring.map((q) => ({ x: q.x, y: q.y })) }];
  });
}
