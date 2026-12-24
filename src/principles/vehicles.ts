/**
 * The vehicles turning is tested with, and what a municipality says about reversing (SPEC section 6, vehicle turning check).
 *
 * Sizes come from rulesets/vehicles, limits from rulesets/turning, and the settings of the check from
 * rulesets/plot-design-defaults/turning.json. A size that was not found has no row: it is never read as zero. Pure functions.
 */
import data from '../../rulesets/vehicles/design-vehicles.json' with { type: 'json' };
import defaults from '../../rulesets/plot-design-defaults/turning.json' with { type: 'json' };
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import { ruleRow, type LimitRow } from './limits.ts';
import type { Vehicle } from './vehiclePath.ts';

export const VEHICLES: LoadedRuleset = loadRuleset(data);
export const TURN_DEFAULTS: LoadedRuleset = loadRuleset(defaults);

export type VehicleUse = 'waste' | 'loading' | 'fire' | 'car';
export const VEHICLE_USES: readonly VehicleUse[] = ['waste', 'loading', 'fire', 'car'];
export const EDIT_KEYS = ['length', 'width', 'front', 'wheelbase', 'steer', 'height'] as const;
export type EditKey = (typeof EDIT_KEYS)[number];
/** A vehicle the person chose, with the sizes they changed. */
export interface VehicleChoice { id: string; edit?: Partial<Record<EditKey | 'trailer', number>> }
export interface TestVehicle {
  id: string; name: string; vehicle: Vehicle;
  /** Null where it was not found. */
  height: number | null;
  source: string; url?: string;
  /** Sizes changed by the person. */
  custom: boolean;
  /** Why this vehicle only stands in for the real one, where it does. */
  standIn?: string;
}

const row = (id: string, k: string) => VEHICLES.rules.get(`vehicle.${id}.${k}`)?.rule;
export const VEHICLE_IDS: readonly string[] = [...new Set([...VEHICLES.rules.keys()].map((k) => k.split('.')[1]!))];
export const vehicleName = (id: string): string => row(id, 'length')!.title.replace(/: length$/, '');
/** What the person may set a size to (m, degrees): beyond these the search has no meaning. */
export const EDIT_RANGE: Record<EditKey | 'trailer', [number, number]> = { length: [2, 25], width: [1, 3.5], front: [0.2, 5], wheelbase: [1.5, 12], steer: [10, 60], height: [1, 6], trailer: [4, 20] };

export function vehicleOf(choice: VehicleChoice): TestVehicle | null {
  const { id, edit = {} } = choice, r = row(id, 'length');
  if (!r) return null;
  const get = (k: EditKey) => edit[k] ?? row(id, k)?.value ?? null, num = (k: string) => row(id, k)!.value!;
  const front = get('front')!, wheelbase = get('wheelbase')!, hasTrailer = !!row(id, 'trailer.length');
  const base: Vehicle = { length: get('length')!, width: get('width')!, front, wheelbase, steer: get('steer')!, lock: row(id, 'lock')?.value ?? TURN_DEFAULTS.rules.get('design.turning.lock')!.rule.value! };
  if (hasTrailer) {
    // The trailer's wheels stay as far from its rear as they are drawn.
    const length = edit.trailer ?? num('trailer.length'), wheels = num('trailer.wheelbase') + length - num('trailer.length');
    base.trailer = { hitch: num('hitch'), wheelbase: Math.max(2, wheels), ahead: num('trailer.ahead'), length, fold: num('trailer.fold') };
  }
  // A vehicle is at least as long as its front overhang and wheelbase.
  base.length = Math.max(base.length, front + wheelbase);
  const custom = Object.keys(edit).length > 0;
  return { id, name: vehicleName(id) + (custom ? ', custom' : ''), vehicle: base, height: get('height'), source: `${r.citation.document}, ${r.citation.clause}`, ...(r.citation.url ? { url: r.citation.url } : {}), custom };
}

const WASTE = ['wasteFront', 'wasteSide', 'wasteCurb', 'wasteRear'];
const FIRE: Record<string, string> = { toronto: 'fireToronto', mississauga: 'fireMississauga', ottawa: 'fireOttawa' };
/** The vehicle to test with where the person chose none. `truck` is the length of the town's collection truck, and whether the town gave it. */
export function usualVehicle(use: VehicleUse, q: { town: { id: string; name: string } | null; truck: { length: number; own: boolean }; /** Front-loaded bins, or bins picked up along a lane. */ bins: boolean; /** The longest loading space (m). */ space: number | null }): TestVehicle {
  if (use === 'car') return vehicleOf({ id: 'P' })!;
  if (use === 'loading') return vehicleOf({ id: q.space !== null && q.space < row('MSU', 'length')!.value! ? 'LSU' : 'MSU' })!;
  if (use === 'fire') {
    const v = vehicleOf({ id: (q.town && FIRE[q.town.id]) || 'fireToronto' })!;
    return q.town?.id === 'toronto' ? v : { ...v, standIn: q.town && FIRE[q.town.id] ? 'The size comes from one project. Confirm the truck in service with the fire department.' : `The fire truck used by ${q.town?.name ?? 'the municipality'} was not found, so the Toronto aerial truck stands in. Ask the fire department.` };
  }
  const toronto = q.town?.id === 'toronto', best = [...WASTE].sort((a, b) => Math.abs(row(a, 'length')!.value! - q.truck.length) - Math.abs(row(b, 'length')!.value! - q.truck.length))[0]!;
  const v = vehicleOf({ id: toronto ? (q.bins ? 'wasteFront' : 'wasteCurb') : best })!;
  return toronto ? v : { ...v, standIn: `${q.town && q.truck.own ? `${q.town.name} gives no wheelbase or steering angle for its truck` : 'The wheelbase and steering angle of the collection truck were not found'}, so the nearest Toronto truck by length stands in. Ask for the truck in service.` };
}

export type TurnKey = 'most' | 'road' | 'turning' | 'times' | 'private' | 'snow' | 'required';
export interface TurnRules {
  /** What the municipality asks for, where it was found. */
  town: (k: TurnKey) => (LimitRow & { text: string }) | null;
  /** The settings of the check. */
  design: (k: 'gap' | 'speed' | 'reverse.most' | 'reverse.times' | 'snow') => LimitRow;
}
export const turnRules = (town: LoadedRuleset | null): TurnRules => ({
  town: (k) => (town?.rules.has(`turning.${k}`) ? { ...ruleRow(town, `turning.${k}`), text: town.rules.get(`turning.${k}`)!.rule.citation.text } : null),
  design: (k) => ruleRow(TURN_DEFAULTS, `design.turning.${k}`),
});
