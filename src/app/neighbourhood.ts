/**
 * What a large site needs before its streets are drawn (docs/proposals/neighbourhood-structure.md): parks from the
 * parkland it must give, a stormwater pond from the land draining to it, and a centre with as many shops as its homes
 * support. Each becomes a line of the block list, so the person sees its size, can change it and can take it off.
 * Pure functions.
 */
import { difference, polygon, polygonArea, totalArea } from '../geometry/index.ts';
import type { BlockAsk } from '../principles/blocks.ts';
import { neighbourhoodRule } from '../principles/centres.ts';
import type { StreetLoad } from '../principles/streetClasses.ts';
import { TRAFFIC_DEFAULTS } from '../principles/trafficDefaults.ts';
import { resolve, resolveIfApplicable, loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import { computeParkland, personsPerUnit, resolveRetail, retailCapacity, torontoPpuRules } from '../yield/index.ts';
import volumes from '../../rulesets/toronto-road-classification/traffic-volume.json' with { type: 'json' };
import { openPoints, pointsWithoutBlocks, toPoints, type PlanPoint } from './planPoints.ts';
import { SHOP_USES, asksLeft, blockAsks, type BriefItem, ringArea } from './brief.ts';
import type { Pt } from '../geometry/index.ts';
import { nearestOf, toPreferred } from './decisions.ts';
import { DEFAULTS } from './defaults.ts';
import { designLotDepth, type Typology } from '../generators/lots/index.ts';
import { inZones } from '../generators/lots/zones.ts';
import type { Doc } from './docmodel.ts';
import { parkSizes } from '../principles/parkTypes.ts';
import { projectTown } from './rulesets.ts';
import { townParks } from './townParks.ts';
import { PPU_CATEGORY, parklandFor } from './yieldRun.ts';

export type NeighbourhoodDoc = Pick<Doc, 'boundary'> & Partial<Pick<Doc, 'centres' | 'brief' | 'planned' | 'points' | 'streets' | 'lotMix' | 'maxLotDepth' | 'nearbyHomes' | 'nearbyShops' | 'openSpace' | 'principles' | 'yield' | 'zoningId'>>;

const val = (id: string) => neighbourhoodRule(id).value;
export const VOLUMES = loadRuleset(volumes);
/** Vehicles a day a street of each class carries at most (Toronto's classification, used everywhere until a town's own is loaded). */
export const volumeLimit = (k: 'local' | 'collector' | 'arterial.minor') => resolve(VOLUMES, `road.traffic.volume.${k}.max`);

const areaOf = (doc: Pick<Doc, 'boundary'>) => polygonArea(polygon([...doc.boundary]));
/** The land there is to plan: the site less the natural land the person keeps (m2). */
export const planArea = (doc: Pick<NeighbourhoodDoc, 'boundary' | 'openSpace'>) => {
  const kept = (doc.openSpace ?? []).filter((o) => o.source === 'user' && o.use === 'conservation').map((o) => polygon([...o.ring]));
  return kept.length ? totalArea(difference([polygon([...doc.boundary])], kept)) : areaOf(doc);
};

/** Whether Plot plans the site as a neighbourhood: asked for, or left to Plot on a site large enough. */
export function plansNeighbourhood(doc: NeighbourhoodDoc): boolean {
  const plan = doc.centres?.plan ?? 'off';
  return doc.boundary.length >= 3 && (plan === 'on' || (plan === 'auto' && areaOf(doc) >= val('site.min')));
}

/** What a lot frontage rule asks about a type of lot. */
export const lotInputs = (t: Typology) => ({ lane: false, position: 'interior', zone: t.zone, typology: t.kind, labelFrontage: t.labelFrontage ?? 0, labelArea: t.labelArea ?? 0, individualDriveway: t.individualDriveway ?? true, overlayCoverage: t.overlayCoverage ?? 0 });

/** Homes a hectare of the site may hold, from the lots in the mix and the land lots usually take. */
export function homesPerHa(doc: NeighbourhoodDoc, rules: LoadedRuleset): number {
  // Each kind of house in the zone the municipality's by-law puts it in, as the lots are cut.
  const types = inZones(rules, doc.lotMix?.typologies ?? []).filter((t) => t.share > 0), depth = designLotDepth(types, DEFAULTS.lotDepth, doc.maxLotDepth ?? Infinity);
  let long = 0, homes = 0;
  for (const t of types) {
    const f = t.targetFrontage ?? (rules.rules.has('lot.frontage.min') ? resolveIfApplicable(rules, 'lot.frontage.min', lotInputs(t))?.value : undefined);
    if (!f) continue;
    // Shares are of homes, or of the street front they stand on.
    const n = doc.lotMix!.mixBasis === 'frontage' ? t.share / f : t.share;
    long += n * f; homes += n;
  }
  return homes ? ((val('netShare') / 100) * 10_000) / (depth * (long / homes)) : 0;
}

/** The traffic the homes would make, for setting street classes. Null where no lot size is known. */
export function streetLoad(doc: NeighbourhoodDoc, rules: LoadedRuleset): StreetLoad | null {
  const per = homesPerHa(doc, rules);
  return per > 0 ? { homesPerHa: per, tripsPerHome: resolve(TRAFFIC_DEFAULTS, 'design.traffic.tripsPerHome').value, localMax: volumeLimit('local').value, collectorMax: volumeLimit('collector').value } : null;
}

export interface NeighbourhoodNeeds {
  homes: number;
  /** Parkland to give (m2), and what the person has drawn already. */
  parkland: number; drawn: number;
  /** Sizes of the parks to place, the main one first. */
  parks: number[];
  ponds: number;
  /** Everyday shop floor the homes support (m2), and the centres that makes. */
  shops: number; centres: number;
}

export function neighbourhoodNeeds(doc: NeighbourhoodDoc, rules: LoadedRuleset): NeighbourhoodNeeds {
  const area = planArea(doc), homes = Math.round((homesPerHa(doc, rules) * area) / 10_000), walk = val('walk');
  const parkland = doc.yield ? computeParkland({ ...parklandFor(doc.yield, (area * val('streets')) / 100), siteAreaM2: area, residentialUnits: homes }).landM2 : 0;
  const drawn = (doc.openSpace ?? []).filter((o) => o.source === 'user' && o.use === 'park').reduce((s, o) => s + polygonArea(polygon([...o.ring])), 0)
    + (doc.planned ?? []).filter((p) => p.keep && p.use === 'park').reduce((s, p) => s + ringArea(p.ring), 0);
  // A walk along a grid of streets covers a square standing on its corner.
  const spots = Math.max(1, Math.round(area / (2 * walk * walk)));
  const people = homes * (personsPerUnit({ kind: 'ruleset', rules: torontoPpuRules() }, PPU_CATEGORY.detached!)?.value ?? 0), per = homes ? people / homes : 0;
  const shop = retailCapacity({ newPeople: people, areaPeople: (doc.nearbyHomes ?? 0) * per, competing: doc.nearbyShops ?? null }).base, shops = shop.room ?? shop.local;
  const centres = doc.centres?.centres ?? (shops < resolveRetail('design.mixedUse.floor.min') ? 0 : Math.max(1, Math.min(spots, Math.floor(shops / resolveRetail('design.mixedUse.floor.cluster')))));
  // Each park is a size the municipality has a type for, and together they reach the site within its walk of a park.
  const left = Math.max(0, parkland - drawn), least = val('park.min'), parks = parkSizes(townParks(projectTown(doc)).types, { land: left, site: area, least, main: val('park.main') / 100, walk, wanted: Math.min(Math.max(centres, openPoints(doc.points ?? [], doc.planned ?? []).filter((p) => p.use === 'park').length), Math.floor(left / least)) });
  return { homes, parkland, drawn, parks, ponds: Math.ceil(area / 10_000 / val('pond.drainage')), shops, centres };
}

/** The block list with the neighbourhood's own lines worked out again. Lines the person made or changed stay as they are, and a use they have a line for is left to them. */
export function neighbourhoodBrief(doc: NeighbourhoodDoc, rules: LoadedRuleset, id: () => string): BriefItem[] {
  const all = doc.brief ?? [], own = all.filter((b) => !b.auto);
  // A block the person drew is one of those the site needs, not the whole list of its use.
  const still = (doc.planned ?? []).filter((p) => p.keep), drawn = (b: BriefItem) => b.count > 0 && still.filter((p) => p.item === b.id).length >= b.count, set = (...uses: string[]) => still.filter((p) => uses.includes(p.use)).length;
  const skip = doc.centres?.skip ?? [], has = (...uses: string[]) => own.some((b) => uses.includes(b.use) && !drawn(b)) || skip.some((u) => uses.includes(u));
  const old = all.filter((b) => b.auto), out: BriefItem[] = [];
  // The same line keeps its id, so a block drawn for it keeps its settings.
  const line = (b: Omit<BriefItem, 'id' | 'auto'>) => { const k = old.findIndex((o) => o.use === b.use); out.push({ id: k >= 0 ? old.splice(k, 1)[0]!.id : id(), ...b, auto: true }); };
  if (plansNeighbourhood(doc)) sized();
  // A star for a use the list has no block for asks for one.
  for (const use of pointsWithoutBlocks(doc.points ?? [], [...own, ...out], doc.planned ?? [])) line({ use, count: 1, area: null, starred: true });
  return own.length === all.length && !out.length ? (all as BriefItem[]) : [...own, ...out];

  function sized() {
    const need = neighbourhoodNeeds(doc, rules);
    // Shops face each other across the street where there are enough for both sides.
    if (!has(...SHOP_USES)) for (let i = 0; i < need.centres - set(...SHOP_USES); i++) line({ use: 'mixed_use', count: need.shops >= need.centres * resolveRetail('design.mixedUse.floor.cluster') ? 2 : 1, area: null });
    if (!has('park') && need.parks.length) { line({ use: 'park', count: 1, area: need.parks[0]! }); if (need.parks.length > 1) line({ use: 'park', count: need.parks.length - 1, area: need.parks[1]! }); }
    if (!has('stormwater') && need.ponds > set('stormwater')) line({ use: 'stormwater', count: need.ponds - set('stormwater'), area: null });
  }
}

/** The blocks to place, with those that make the neighbourhood's structure marked. */
export function neighbourhoodAsks(doc: NeighbourhoodDoc, brief: readonly BriefItem[], support: number | undefined): BlockAsk[] {
  // Blocks that stay where they are have taken their place already.
  const still = (doc.planned ?? []).filter((p) => p.keep), asks = asksLeft(blockAsks(brief, support, areaOf(doc)), still), stars = doc.points ?? [];
  const besideAt = (id: string, from: Pt) => nearestOf({ streets: doc.streets ?? [], planned: doc.planned ?? [], points: stars as PlanPoint[], openSpace: doc.openSpace ?? [] }, id, [from], () => 0)?.at ?? null;
  if (!plansNeighbourhood(doc)) return toPreferred(toPoints(asks, stars, still), doc.planned ?? [], besideAt);
  const parks = brief.filter((b) => b.use === 'park' && asks.some((a) => a.item === b.id)), main = parks[0]?.id, auto = new Set(brief.filter((b) => b.auto).map((b) => b.id));
  const seen = new Set<string>(), shops = asks.find((a) => SHOP_USES.includes(a.use) && !a.at)?.item;
  return toPreferred(toPoints(asks.map((a) => {
    if (a.at || (a.use !== 'park' && a.use !== 'stormwater' && !SHOP_USES.includes(a.use))) return a;
    if (a.use === 'stormwater') return auto.has(a.item) ? { ...a, core: 'spread' as const } : a;
    const first = a.item === main && !seen.has(a.item);
    seen.add(a.item);
    const core = a.use === 'park' && !first ? 'spread' as const : 'centre' as const;
    return { ...a, core, ...(core === 'centre' && doc.centres?.at && (a.use === 'park' || a.item === shops) ? { near: doc.centres.at } : {}) };
  }), stars, still), doc.planned ?? [], besideAt);
}
