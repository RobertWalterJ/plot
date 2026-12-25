/**
 * Retail capacity: the shop floor people's spending can support, with the new homes kept apart from the surrounding
 * community (docs/METHODS.md, section 8). For each kind of goods:
 *
 *   spending kept = spend x (new people x their share kept + surrounding people x theirs) / (1 - share of sales from further away)
 *   shop floor    = spending kept / sales a shop needs for each square metre
 *   room left     = shop floor / (1 - vacancy) - all shop floor there or planned, empty units included
 *
 * Pure functions. Every rate comes from rulesets/plot-design-defaults/retail.json.
 */
import data from '../../rulesets/plot-design-defaults/retail.json' with { type: 'json' };
import { loadRuleset, resolve } from '../rules/index.ts';

export const RETAIL_DEFAULTS = loadRuleset(data);
export const resolveRetail = (id: string) => resolve(RETAIL_DEFAULTS, id).value;
const val = resolveRetail;

export interface RetailCategory {
  id: string;
  label: string;
  /** Spending a person a year (dollars). */
  spend: number;
  /** Share of that kept, 0 to 1: by the new residents, and by the surrounding community. */
  captureOwn: number;
  captureArea: number;
  /** Sales a shop needs for each square metre a year (dollars). */
  salesPerM2: number;
  /** Everyday shops and services people walk to, the kinds that suit a mixed use block. */
  local: boolean;
}

const KINDS: readonly [id: string, label: string, local: boolean][] = [
  ['department', 'Department store goods', false], ['automotive', 'Automotive goods', false], ['home', 'Home improvement', false],
  ['grocery', 'Groceries and convenience', true], ['personal', 'Personal services', true], ['restaurant', 'Restaurants and liquor', true],
];
export const RETAIL_CATEGORIES: readonly RetailCategory[] = KINDS.map(([id, label, local]) => ({
  id, label, local, spend: val(`design.retail.spend.${id}`), captureOwn: val(`design.retail.captureOwn.${id}`) / 100, captureArea: val(`design.retail.captureArea.${id}`) / 100, salesPerM2: val(`design.retail.sales.${id}`),
}));

export interface RetailInput {
  /** People in the new homes. */
  newPeople: number;
  /** People in the surrounding community. */
  areaPeople: number;
  /** Everyday shop floor nearby, built or planned, empty units included (m2). Null: not known, so the room left is not known either. */
  competing: number | null;
  /** Share of all sales that comes from beyond the surrounding community, 0 to 1, as in shopKinds.ts. */
  inflow?: number;
  /** Share of all shop floor expected to stand empty, 0 to 1. */
  vacancy?: number;
  categories?: readonly RetailCategory[];
}

export interface RetailRow { category: RetailCategory; spending: number; floor: number; /** The part the new homes support (m2). */ own: number }

export interface RetailCase {
  rows: RetailRow[];
  /** Every kind of goods: spending kept (dollars a year), shop floor and the new homes' part of it (m2). */
  spending: number;
  floor: number;
  own: number;
  /** Everyday shops only (m2). */
  local: number;
  localOwn: number;
  /** Everyday shop floor there is room for, after the shops nearby and vacancy (m2). Null where those shops are not known. */
  room: number | null;
}

function retailCase(input: RetailInput, kept: number, productivity: number): RetailCase {
  const inflow = 1 / (1 - (input.inflow ?? 0));
  const rows = (input.categories ?? RETAIL_CATEGORIES).map((category): RetailRow => {
    const own = category.spend * input.newPeople * category.captureOwn * kept * inflow, area = category.spend * input.areaPeople * category.captureArea * kept * inflow;
    const sales = category.salesPerM2 * productivity;
    return { category, spending: own + area, floor: (own + area) / sales, own: own / sales };
  });
  const sum = (f: (r: RetailRow) => number, only = false) => rows.reduce((s, r) => s + (only && !r.category.local ? 0 : f(r)), 0);
  const local = sum((r) => r.floor, true);
  return {
    rows, spending: sum((r) => r.spending), floor: sum((r) => r.floor), own: sum((r) => r.own), local, localOwn: sum((r) => r.own, true),
    room: input.competing === null ? null : Math.max(0, local / (1 - (input.vacancy ?? 0)) - input.competing),
  };
}

/** Low, base and high cases. */
export function retailCapacity(input: RetailInput): { low: RetailCase; base: RetailCase; high: RetailCase } {
  const spread = val('design.retail.case.spread') / 100;
  return { low: retailCase(input, 1 - spread, 1 + val('design.retail.case.productivity') / 100), base: retailCase(input, 1, 1), high: retailCase(input, 1 + spread, 1) };
}

export type GateTest = 'demand' | 'frontage' | 'access' | 'competition';
export interface GateResult { test: GateTest; label: string; pass: boolean; text: string }
export type MixedUseSize = 'none' | 'corner' | 'cluster' | 'main-street' | 'centre';

export interface GateInput {
  capacity: ReturnType<typeof retailCapacity>;
  competing: number | null;
  /** What the place shops would go faces, in words ("a collector"), or null where it is none of the places shops need. */
  frontage: string | null;
  /** New homes within the walk of that place, by streets and walkways, and the people in them. */
  homesInWalk: number;
  peopleInWalk: number;
  /** Least shop floor for one corner store (m2). */
  cornerStore: number;
}

const m2 = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m\u00b2`;

/**
 * Whether mixed use suits the site: demand, frontage, access and competition must all pass. It decides what Plot
 * offers. A block the person asked for is still placed, with whatever does not pass said beside it.
 */
export function mixedUseGate(input: GateInput): { tests: GateResult[]; pass: boolean; size: MixedUseSize; advice: string } {
  const least = val('design.mixedUse.floor.min'), cluster = val('design.mixedUse.floor.cluster'), centre = val('design.mixedUse.floor.centre'), walk = val('design.mixedUse.walk');
  const { low, base, high } = input.capacity, room = base.room, known = room !== null, floor = room ?? base.local;
  const people = retailCase({ newPeople: input.peopleInWalk, areaPeople: 0, competing: 0 }, 1, 1).local;
  const inWalk = `${Math.round(input.homesInWalk).toLocaleString('en-CA')} new homes are within a ${walk} m walk`;
  const tests: GateResult[] = [
    { test: 'demand', label: 'Demand', pass: floor >= least, text: `${known ? 'There is room for' : 'Before counting shops nearby, there is room for'} about ${m2(floor)} of everyday shops (${m2(low.room ?? low.local)} to ${m2(high.room ?? high.local)}). A mixed use block needs at least ${m2(least)}.` },
    { test: 'frontage', label: 'Frontage', pass: input.frontage !== null, text: input.frontage ? `The shops would face ${input.frontage}.` : 'Shops need a collector, an arterial or a transit station. None is marked here. Set the class of the outside road on its access point, or place a station.' },
    { test: 'access', label: 'Walking', pass: people >= input.cornerStore, text: `${inWalk}, enough to support about ${m2(people)} by themselves. The smallest corner store is ${m2(input.cornerStore)}.` },
    { test: 'competition', label: 'Shops nearby', pass: known, text: known ? `${m2(input.competing!)} of everyday shops nearby is taken off.` : 'Not known. Enter the shop floor nearby, built or planned. Enter 0 only if there is none.' },
  ];
  const pass = tests.every((t) => t.pass);
  const size: MixedUseSize = !pass ? (known && floor >= input.cornerStore && floor < least ? 'corner' : 'none') : floor <= cluster ? 'cluster' : floor <= centre ? 'main-street' : 'centre';
  const advice = {
    none: 'Homes only, on this evidence.', corner: 'Homes only, with one flexible corner unit or live-work unit.', cluster: 'One corner cluster of shops with homes above.',
    'main-street': 'One main street block, or the edge of a square.', centre: 'A centre with a food store. A market study is needed first.',
  }[size];
  return { tests, pass, size, advice };
}
