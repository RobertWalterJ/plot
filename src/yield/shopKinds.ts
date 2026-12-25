/**
 * Shops by kind of business: what the people near a site support, the shops that would come to, and whether the shop
 * spaces drawn can hold them (docs/METHODS.md, section 12). For each kind:
 *
 *   floor = people x floor for each resident x share they buy locally / (1 - share of sales from outside)
 *
 * Consultants' planning rates from fifteen Ontario studies give the floor for each resident, so every answer is a range, lowest to
 * highest. Floor measured in towns is shown beside them and never used: a town that serves the country round it has more. Pure functions; every rate comes from
 * rulesets/plot-design-defaults/shop-kinds.json, and a rate not found stays null.
 */
import data from '../../rulesets/plot-design-defaults/shop-kinds.json' with { type: 'json' };
import { loadRuleset, resolve } from '../rules/index.ts';

export const SHOP_KIND_RULES = loadRuleset(data);
const find = (id: string): number | null => (SHOP_KIND_RULES.rules.has(`design.shopKind.${id}`) ? resolve(SHOP_KIND_RULES, `design.shopKind.${id}`).value : null);
/** Square metres in a square foot. */
const FT2 = 0.3048 ** 2;

export interface ShopKind {
  id: string; label: string;
  /** Everyday shops and services, the kinds that suit the ground floor of a block. */
  everyday: boolean;
  /** Floor for each resident by the planning rates (m2), low to high. */
  each: [number, number];
  /** The planning rates, and the floor measured in towns, as the studies print them (sq ft a person). Null: not found. */
  rates: Spread | null; measured: Spread | null;
  /** Share residents buy locally, and share of sales from outside, 0 to 1: the middle of the studies' figures. Null: not found. */
  share: number | null; trade: number | null;
  /** The middle store size of its smaller and its larger sort (m2). Null: not found. */
  store: [number, number] | null;
  /** What the store size is of. */
  one: string;
}
/** Lowest, middle and highest figure, and the number of places. */
export interface Spread { low: number; middle: number; high: number; places: number }
const KINDS: readonly [id: string, label: string, everyday: boolean][] = [
  ['convenience', 'Convenience and specialty food', true], ['restaurant', 'Restaurants and bars', true], ['personal', 'Hair, beauty and laundry', true], ['pharmacy', 'Pharmacy and personal care', true],
  ['supermarket', 'Supermarkets', true], ['health', 'Health and social services', true], ['office', 'Banks, insurance, legal and real estate', true], ['liquor', 'Beer, wine and liquor', true],
  ['general', 'General merchandise', false], ['clothing', 'Clothing, shoes and accessories', false], ['furniture', 'Furniture, home goods and electronics', false], ['building', 'Building and garden supplies', false],
  ['car', 'Car parts', false], ['other', 'Other shops', false], ['recreation', 'Entertainment and recreation', false], ['business', 'Professional and business services', false], ['services', 'Other services', false],
];
/** Every study's figure for one kind. */
const studies = (kind: string, what: 'rate' | 'measured' | 'share' | 'trade'): number[] => [...SHOP_KIND_RULES.rules.keys()].filter((id) => id.startsWith(`design.shopKind.${kind}.${what}.`)).map((id) => resolve(SHOP_KIND_RULES, id).value);
/** The middle one, or null where there is none. */
function median(v: number[]): number | null {
  const a = [...v].sort((x, y) => x - y), m = a.length >> 1;
  return !a.length ? null : a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
}
const spread = (v: number[]): Spread | null => (v.length ? { low: Math.min(...v), middle: median(v)!, high: Math.max(...v), places: v.length } : null);
/** The sizes found are of one sort of business in these kinds. */
const ONE: Record<string, string> = { office: 'bank', health: 'clinic' };
const share = (v: number | null) => (v === null ? null : v / 100);
export const SHOP_KINDS: readonly ShopKind[] = KINDS.map(([id, label, everyday]) => {
  const rates = studies(id, 'rate'), least = find(`${id}.least`), most = find(`${id}.most`);
  return { id, label, everyday, one: ONE[id] ?? 'shop', rates: spread(rates), measured: spread(studies(id, 'measured')), each: [Math.min(...rates) * FT2, Math.max(...rates) * FT2], share: share(median(studies(id, 'share'))), trade: share(median(studies(id, 'trade'))), store: least === null || most === null ? null : [least * FT2, most * FT2] };
});

/** Homes support one; one may work with trade from outside; too few people; or no typical store size was found to judge by. */
export type KindLevel = 'supported' | 'possible' | 'few' | 'size-not-found';
export interface KindDemand {
  kind: ShopKind;
  /** Floor supported (m2). Null: no local share was found and none was entered. */
  floor: [number, number] | null;
  level: KindLevel | null;
  /** Shops of a typical size that floor comes to. Null where not supported. */
  shops: [number, number] | null;
  /** Does a shop space on the plan hold the smaller typical store? Null with no shops drawn, or nothing to place. */
  fits: boolean | null;
}
export interface ShopKindsInput {
  people: number;
  /** The person's own share bought locally, and share of sales from outside, 0 to 1, for every kind. Null: the studies' share, and no trade from outside. */
  share?: number | null; trade?: number | null;
  /** Each stretch of shop floor on the plan that one shop could take whole (m2). */
  spaces?: readonly number[];
}

export function shopKinds({ people, share = null, trade = null, spaces = [] }: ShopKindsInput): { rows: KindDemand[]; everyday: [number, number]; other: [number, number]; largest: number | null } {
  const largest = spaces.length ? Math.max(...spaces) : null;
  const rows = SHOP_KINDS.map((kind): KindDemand => {
    const kept = share ?? kind.share;
    if (kept === null) return { kind, floor: null, level: null, shops: null, fits: null };
    const at = (each: number, from: number) => (people * each * kept) / (1 - from), floor: [number, number] = [at(kind.each[0], trade ?? 0), at(kind.each[1], trade ?? 0)];
    if (!kind.store) return { kind, floor, level: 'size-not-found', shops: null, fits: null };
    const [least, most] = kind.store, level = floor[0] >= least ? 'supported' : at(kind.each[1], trade ?? kind.trade ?? 0) >= least ? 'possible' : 'few';
    return { kind, floor, level, shops: level === 'supported' ? [Math.max(1, Math.floor(floor[0] / most)), Math.floor(floor[1] / least)] : null, fits: level === 'few' || largest === null ? null : largest >= least };
  });
  const sum = (everyday: boolean): [number, number] => rows.reduce<[number, number]>((s, r) => (r.floor && r.kind.everyday === everyday ? [s[0] + r.floor[0], s[1] + r.floor[1]] : s), [0, 0]);
  return { rows, everyday: sum(true), other: sum(false), largest };
}
