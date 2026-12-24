/**
 * What waste collection asks of a laid-out block (SPEC Phase 17): the truck and its route, storage and a set-out spot for
 * a home with its own door, shared bins behind an enclosure for stacked homes and apartments.
 *
 * Values come from the collector's guide for the town chosen (rulesets/waste-collection), else from the defaults in
 * rulesets/plot-design-defaults/waste.json. Most are guidelines, not law: one not met is a warning. A town's value not confirmed as in
 * force is never applied: the default stands, and the value is shown as a note. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/waste.json' with { type: 'json' };
import type { Polygon, Pt } from '../geometry/index.ts';
import { loadRuleset, resolveIfApplicable, type LoadedRuleset, type Requirement } from '../rules/index.ts';
import type { TruckSize } from './truckRoute.ts';

export const WASTE_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['route.width', 'route.radius', 'route.slope', 'route.reverse', 'route.clear', 'route.clearBins', 'turn.head', 'turn.width', 'turn.circle', 'truck.length', 'truck.width', 'home.storage.length', 'home.storage.width', 'home.setout.length', 'home.setout.width', 'home.reach', 'stage.depth', 'bay.length', 'corner', 'shared.garbage', 'shared.compacted', 'shared.recycling', 'shared.carts', 'shared.cartsUnder', 'enclosure.width', 'enclosure.depth', 'enclosure.bulky', 'enclosure.apron', 'enclosure.bins', 'approach.length', 'approach.slope', 'walk.most'] as const;
export type WasteKey = (typeof KEYS)[number];
export interface WasteRules {
  value: Record<WasteKey, number>;
  /** Where each value is written, and whether it is the town's own. */
  source: Record<WasteKey, { text: string; url?: string; own: boolean }>;
  /** The town's values that are not confirmed as in force and differ from the ones used. */
  pending: { title: string; value: number; unit: string; used: number; text: string; url?: string }[];
  /** The town's own table of containers, where it gives one for this number of homes. */
  table?: (kind: 'garbage' | 'recycling', homes: number, compacted: boolean) => number | null;
  /** The storage area a by-law asks for, where it does. */
  storage?: (homes: number) => Requirement | null;
  /** The staging area where containers wait beside the truck: the town's own size, else a suggestion. `unsure` is a town's size not confirmed as in force. */
  stage: (homes: number, containers: number, stops: number) => { need: Requirement; own: boolean; unsure?: Requirement };
}
export function wasteRules(town: LoadedRuleset | null = null): WasteRules {
  const value = {} as WasteRules['value'], source = {} as WasteRules['source'], pending: WasteRules['pending'] = [];
  for (const k of KEYS) {
    const theirs = town?.rules.get(`waste.${k}`)?.rule, own = theirs?.status === 'open-question' ? undefined : theirs, r = own ?? WASTE_DEFAULTS.rules.get(`design.waste.${k}`)!.rule;
    value[k] = r.value!;
    source[k] = { text: `${r.citation.document}, ${r.citation.clause}`, ...(r.citation.url ? { url: r.citation.url } : {}), own: !!own };
    if (theirs && !own && theirs.value !== r.value) pending.push({ title: theirs.title, value: theirs.value!, unit: theirs.unit, used: r.value!, text: `${theirs.citation.document}, ${theirs.citation.clause}`, ...(theirs.citation.url ? { url: theirs.citation.url } : {}) });
  }
  const has = (id: string) => !!town?.rules.has(id);
  const area = (rules: LoadedRuleset, id: string) => (homes: number, containers: number, stops: number) => resolveIfApplicable(rules, id, { homes, containers, stops })!;
  const mine = has('waste.stage.area') ? area(town!, 'waste.stage.area') : null, sure = town?.rules.get('waste.stage.area')?.rule.status !== 'open-question', plain = area(WASTE_DEFAULTS, 'design.waste.stage.area');
  return {
    value, source, pending,
    stage: (homes, containers, stops) => (mine && sure ? { need: mine(homes, containers, stops), own: true } : { need: plain(homes, containers, stops), own: false, ...(mine ? { unsure: mine(homes, containers, stops) } : {}) }),
    ...(has('waste.count.garbage') ? { table: (kind, homes, compacted) => resolveIfApplicable(town!, `waste.count.${kind}`, { homes, use: compacted ? 'apartment' : 'townhouse' })?.value ?? null } : {}),
    ...(has('waste.storage.area') ? { storage: (homes) => resolveIfApplicable(town!, 'waste.storage.area', { homes }) } : {}),
  };
}
export const truckOf = (r: WasteRules): TruckSize => ({ length: r.value['truck.length'], width: r.value['truck.width'], radius: r.value['route.radius'], reverse: r.value['route.reverse'] });

/** Shared bins for a number of homes: lifted bins, and carts where recycling is still in carts. */
export interface BinCount { garbage: number; recycling: number; carts: number; lifted: number }
export function binsFor(homes: number, r: WasteRules, compacted = false): BinCount {
  if (homes <= 0) return { garbage: 0, recycling: 0, carts: 0, lifted: 0 };
  const asked = r.table?.('garbage', homes, compacted), reuse = r.table?.('recycling', homes, compacted);
  if (asked && reuse) return { garbage: asked, recycling: reuse, carts: 0, lifted: asked + reuse };
  const garbage = Math.ceil(homes / r.value[compacted ? 'shared.compacted' : 'shared.garbage'] - 1e-9), carts = homes < r.value['shared.cartsUnder'] ? Math.ceil(homes / r.value['shared.carts'] - 1e-9) : 0, recycling = carts ? 0 : Math.ceil(homes / r.value['shared.recycling'] - 1e-9);
  return { garbage, recycling, carts, lifted: garbage + recycling };
}

/** How deep the staging area in front of one enclosure is (m), for homes sharing a number of containers at a number of stops. */
export function stageDepth(r: WasteRules, homes: number, containers: number, stops: number, width: number): number {
  const each = homes > 0 ? r.stage(homes, containers, stops).need.value / stops : 0;
  return each > 0 ? Math.max(r.value['stage.depth'], Math.ceil((each / width) * 10 - 1e-9) / 10) : 0;
}

/** The size a front-end bin is drawn at (m), from the Durham guide: a drawing size, not a rule. */
export const BIN = { width: 2, depth: 2.1 };

/** A home with its own door: where its bins are kept, and where they stand on collection day. Null where there is no room. */
export interface HomeBins { storage: Polygon | null; setout: Polygon | null; /** The middle of the set-out spot. */ at: Pt | null; /** Set out on the public street, not on a lane. */ street?: true }
export interface Enclosure {
  /** Walls round the bins and the strip for bulky items: a paved pad, part of the paved area. */
  pad: Polygon;
  /** The part for bulky items; none for shops. */
  bulky: Polygon | null;
  bins: Polygon[];
  /** Paved room outside the gates where containers wait on collection day, in front of the truck; null where there is none. */
  stage: Polygon | null;
  /** The straight approach, kept clear of parking, buildings and trees. */
  approach: Polygon;
  /** Where the front of the truck stops, at the staging area or the gates, and the way it faces there. */
  face: Pt;
  heading: Pt;
  /** Containers are kept in the building and rolled out on collection day: `pad` is then the staging area, with no walls round it. */
  inside?: true;
}
/** What a layout leaves for collection. */
export interface WasteRoom {
  homes: HomeBins[];
  /** Homes that share bins. */
  shared: number;
  /** The garbage room in the building, where containers are kept there: its size drawn and asked for (m2), and from its door to the staging area (m). */
  indoor?: { area: number | null; need: number; own: boolean; source: string; url?: string; away: number | null };
  enclosures: Enclosure[];
  /** The pavement the truck may use, and where it comes in. */
  pavement: Polygon[];
  gates: { at: Pt; in: Pt }[];
  turns: { at: Pt; along: Pt; /** The head the collection vehicle needs (m). */ head: number; /** The head there is, equal to each side (m). */ length: number }[];
  axis: Pt;
  /** The least width of the lanes and aisles (m). */
  width: number;
}

/** The garbage room in an apartment building (m2): the municipality's own size where it gives one in force, else a suggestion. */
export interface GarbageRoom { area: number; own: boolean; source: string; url?: string }
export function garbageRoom(town: LoadedRuleset | null, homes: number): GarbageRoom {
  const rule = town?.rules.get('waste.room.area')?.rule, theirs = rule && rule.status !== 'open-question' ? resolveIfApplicable(town!, 'waste.room.area', { homes }) : null, r = theirs ?? resolveIfApplicable(WASTE_DEFAULTS, 'design.waste.room.area', { homes })!;
  return { area: r.value, own: !!theirs, source: `${r.citation.document}, ${r.citation.clause}`, ...(r.citation.url ? { url: r.citation.url } : {}) };
}
