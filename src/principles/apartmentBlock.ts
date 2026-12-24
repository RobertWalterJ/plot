/**
 * The inside of an apartment block (SPEC Phase 17): bars at the street with surface parking behind, on the shops
 * block's layout. Shops take part of the ground floor at the junction where the person asks for them.
 *
 * Storeys start low and rise only where the homes do not fit. The homes drawn never pass what the spaces can serve.
 * Every dimension comes from rulesets/plot-design-defaults/apartment-block.json, with its source. Pure functions.
 */
import type { WasteRules } from './waste.ts';
import data from '../../rulesets/plot-design-defaults/apartment-block.json' with { type: 'json' };
import { totalArea } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import { shopsBlock, type ShopsInput, type ShopsParams, type ShopsPlan } from './shopsBlock.ts';

export const APARTMENT_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['setback.street', 'setback.houses', 'strip', 'depth', 'length.most', 'length.least', 'distance.buildings', 'storeys.least', 'storeys.most', 'parking.home'] as const;
export type ApartmentParams = Record<(typeof KEYS)[number], number>;
export const apartmentParams = (rules: LoadedRuleset = APARTMENT_DEFAULTS): ApartmentParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.apartment.${k}`).value])) as ApartmentParams;

export interface ApartmentPlan extends Omit<ShopsPlan, 'floor' | 'form'> {
  storeys: number;
  homes: number;
  /** Shop floor on the ground floor (m2). */
  shops: number;
  /** Spaces the homes and shops need. */
  spacesNeeded: number;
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
}

/** Lay an apartment block out. Null where the block is on no street, or no building fits with its parking. */
export function apartmentBlock(q: ApartmentInput): ApartmentPlan | null {
  const p = q.params, each = q.averageUnitArea / q.efficiency, ground = q.shops / q.shopShare, perShop = q.shopsParams['parking.floor'];
  if (q.homes <= 0) return null;
  let best: ApartmentPlan | null = null;
  for (let storeys = p['storeys.least']; storeys <= p['storeys.most']; storeys++) {
    // The shops need the ground floor to themselves, so a low building with many shops is long.
    const footprint = Math.max((q.homes * each + ground) / storeys, ground), need = q.homes * p['parking.home'] + q.shops / perShop;
    const plan = shopsBlock({
      block: q.block, streets: q.streets, entries: q.entries, parking: q.parking, edit: q.edit, room: q.room, ...(q.loads ? { loads: q.loads } : {}), ...(q.corner ? { corner: q.corner } : {}), ...(q.waste ? { waste: { rules: q.waste, homes: q.homes } } : {}), floor: footprint,
      params: { ...q.shopsParams, 'setback.street': p['setback.street'], 'setback.houses': p.strip, 'depth.building': p.depth, 'width.unit': p['length.least'], 'parking.floor': footprint / need, 'corner.floor': 0 },
      bars: { longest: p['length.most'], apart: p['distance.buildings'], clear: p['setback.houses'], shops: ground },
    });
    if (!plan) continue;
    const front = totalArea(plan.buildings.flatMap((b) => b.front ?? [])), shops = front * q.shopShare;
    const room = Math.floor((plan.floor * storeys - front) / each + 1e-6), parked = q.edit?.spaces !== undefined ? Infinity : Math.floor((plan.stalls.length - shops / perShop) / p['parking.home'] + 1e-6), homes = Math.max(0, Math.min(q.homes, room, parked));
    if (homes < 1 || (best && homes <= best.homes)) continue;
    const { floor: _floor, form: _form, ...rest } = plan;
    best = { ...rest, ...(rest.collection ? { collection: { ...rest.collection, shared: homes } } : {}), buildings: plan.buildings.map((b) => ({ ...b, units: [b.polygon] })), storeys, homes, shops, spacesNeeded: Math.ceil(homes * p['parking.home'] + shops / perShop - 1e-6), notes: [] };
    if (homes >= q.homes && shops >= q.shops * 0.98) break;
  }
  if (!best) return null;
  if (q.edit?.spaces !== undefined && best.stalls.length < best.spacesNeeded) best.notes.push(`${best.stalls.length} parking spaces, fewer than the ${best.spacesNeeded} the homes and shops need.`);
  if (best.homes < q.homes) best.notes.push(`The block has room for ${best.homes} homes${q.edit?.spaces === undefined ? ' with surface parking' : ''}, short of ${q.homes}.${q.edit?.spaces === undefined ? ' More would need parking under the building.' : ''}`);
  if (best.shops < q.shops * 0.98) best.notes.push(`The ground floor at the street has room for ${Math.round(best.shops)} m² of shops, short of ${Math.round(q.shops)} m².`);
  return best;
}
