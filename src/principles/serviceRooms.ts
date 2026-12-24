/**
 * The service rooms of an apartment building (SPEC Phase 17): waste, moving, electrical, fire control, mechanical and
 * bicycle rooms, which floor each belongs on, and whether the ground floor holds them behind its lobby and shops.
 *
 * Sizes are in rulesets/plot-design-defaults/building-core.json. A room measured on one project is drawn at that size
 * and named as an example until the person sets their own. A room with no size found is listed as not found and takes no
 * space: nothing is made up. Pure functions.
 */
import type { Pt } from '../geometry/index.ts';
import { planGround, type GroundInput, type GroundPlan } from './groundFloor.ts';
import type { Box } from './apartmentForm.ts';
import { boxArea } from './apartmentForm.ts';
import { coreRow, townRow } from './buildingCore.ts';
import { amenityRow } from './amenity.ts';
import type { GarbageRoom } from './waste.ts';
import { planCheck, type LimitBasis, type LimitRow, type PlanCheck } from './limits.ts';

export type RoomFloor = 'ground' | 'below' | 'roof';
export interface ServiceRoom {
  id: string; label: string; floor: RoomFloor;
  /** Floor area (m2), null where no size was found and none was set. */
  area: number | null;
  basis: LimitBasis | 'set' | 'none'; source: string; url?: string; text?: string;
  box?: Box;
}
export interface ServiceInput {
  town?: string | null;
  homes: number; storeys: number; shops: boolean;
  /** The municipality's garbage room (m2) and where it says so, where it gives one. */
  garbage?: GarbageRoom | null;
  /** Waste containers are kept in the building, so it has a garbage room whether or not the municipality gives a size. */
  indoors?: boolean;
  /** Whether there is a level below for bicycles and mechanical rooms. */
  below: boolean;
  /** The ground floor of the building: what stands on it, its shops, lobby door and loading. */
  ground: Omit<GroundInput, 'wanted'>;
  /** Homes, shops and the distance to loading (m), null where no loading space is drawn. */
  loadingAt: ((from: Pt) => number) | null;
  /** The top floor, the middle of the lifts, whether it is a tower, and the height of a storey (m). */
  roof: Box; lift: { x: number; y: number }; tower: boolean; storey: number; /** Height of the floor of the top storey over the ground (m). */ topFloor: number;
  /** A shared amenity room on this floor (m2). */
  amenity?: number;
  /** Sizes the person sets (m2). */
  own?: Readonly<Record<string, number>>;
}
export interface ServicePlan { rooms: ServiceRoom[]; plan: GroundPlan; bikes: { long: number; short: number } | null; checks: PlanCheck[] }

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });

/** Floor a bicycle room takes: racks of one kind on both sides of an aisle, and the larger spaces (m2). */
export function bikeRoom(spaces: number): number {
  const v = (k: string) => coreRow(`bikes.${k}`).value, large = Math.ceil((spaces * v('large.share')) / 100 - 1e-6), rest = Math.max(0, spaces - large);
  return rest * v('space.width') * (v('space.length') + v('aisle') / 2) + large * v('large.width') * (v('large.length') + v('aisle.large') / 2);
}

/** Whether the shops of one building reach loading and waste from behind, and are deep enough to let. */
export function groundChecks(plan: GroundPlan, shops: readonly Box[], loadingAt: ServiceInput['loadingAt']): PlanCheck[] {
  const checks: PlanCheck[] = [], width = coreRow('ground.service.width');
  if (plan.blocked) checks.push(planCheck('exitOut', 'Exit at the ground', 'warn', width, `${plan.blocked} ${plan.blocked === 1 ? 'stair has' : 'stairs have'} no room beside ${plan.blocked === 1 ? 'it' : 'them'} for a passage to an outside door.`));
  if (!shops.length) return checks;
  const far = plan.out && loadingAt ? loadingAt(plan.out) : null, waste = !plan.left.includes('shopGarbage'), faults = [
    ...(plan.cut ? [`${plan.cut} of ${plan.cut + plan.backs.length} shops have no rear door`] : []), ...(plan.out ? [] : ['there is no way out behind the shops']), ...(far === null && plan.out ? ['no loading space is drawn'] : []), ...(waste ? [] : ['their garbage room does not fit'])];
  checks.push(planCheck('shopBack', 'Shops to loading and waste', faults.length ? 'warn' : 'fine', width, faults.length ? `${faults.join('; ').replace(/^./, (c) => c.toUpperCase())}.` : `Each shop has a rear door on the service corridor, which leads to their garbage room and out by its own door, ${n0(far!)} m in a straight line from the loading space.`));
  const row = coreRow('ground.shop.depth'), deep = Math.max(0, ...plan.sales.map((b) => b.y1 - b.y0));
  checks.push(planCheck('shopDepth', 'Shop depth', deep >= row.value - 1e-6 ? 'fine' : 'warn', row, `${n1(deep)} m from the street to the service corridor; ${n1(row.value)} m or more suits most shops.`));
  const drawn = plan.sales.reduce((s, b) => s + boxArea(b), 0);
  checks.push(planCheck('shopArea', 'Shop floor area', drawn >= 0.98 * plan.asked ? 'fine' : 'warn', width, `${n0(drawn)} m\u00b2 drawn between the street and the service corridor, ${n0(plan.asked)} m\u00b2 asked for.${drawn >= 0.98 * plan.asked ? '' : ' The front is too short for the rest.'}`));
  return checks;
}

export function serviceRooms(q: ServiceInput): ServicePlan {
  const rooms: ServiceRoom[] = [], checks: PlanCheck[] = [], own = q.own ?? {};
  const add = (id: string, label: string, floor: RoomFloor, row: LimitRow | null, area = row?.value ?? null, text?: string) => {
    const set = own[id];
    rooms.push({ id, label, floor, area: set ?? area, basis: set !== undefined ? 'set' : area === null ? 'none' : row!.basis, source: row?.source ?? '', ...(row?.url ? { url: row.url } : {}), ...(text ? { text } : {}) });
  };
  const g = q.garbage?.own || q.indoors ? q.garbage : null, town = (k: string) => townRow(k, q.town);
  add('garbage', 'Garbage room', 'ground', g ? { value: g.area, basis: g.own ? 'guideline' : 'suggestion', source: g.source, ruleId: '', confirm: '', ...(g.url ? { url: g.url } : {}) } : null, g?.area ?? null, !g ? 'This municipality gives no room size. Outdoor enclosures are drawn.' : g.own ? undefined : 'No size was found for this municipality, so Plot suggests Toronto\u2019s. Confirm with the collector.');
  add('bulk', 'Bulky waste room', 'ground', town('ground.bulk'));
  if (q.shops) add('shopGarbage', 'Garbage room for the shops', 'ground', town('ground.shopGarbage'));
  add('moving', 'Moving room', 'ground', town('ground.moving'));
  const vl = town('ground.vault.length'), vw = town('ground.vault.width');
  add('vault', 'Transformer vault', 'ground', vl, vl && vw ? vl.value * vw.value : null, vl ? 'At ground level, not beside or below homes.' : 'An outdoor transformer is drawn.');
  if (q.topFloor > coreRow('fire.high').value) add('fireControl', 'Fire control room', 'ground', town('ground.fireControl'), undefined, 'High buildings, by the entrance firefighters use.');
  const level: RoomFloor = q.below ? 'below' : 'ground', rate = town('bikes.long'), short = town('bikes.short'), long = rate && Math.ceil(q.homes * rate.value - 1e-6), low = town('bikes.long.low');
  add('bikes', 'Bicycle room', level, rate, long ? bikeRoom(long) : null, long ? `${long} long-term spaces at ${rate!.value} a home${low ? `; ${Math.ceil(q.homes * low.value - 1e-6)} in Bicycle Zone 2` : ''}, 5% of them for large bicycles.` : 'No bicycle rate was found for this municipality.');
  add('mechanical', 'Mechanical rooms', level, town('ground.mechanical'));
  add('water', 'Water entry room', level, town('ground.water'), undefined, 'With a stormwater tank.');
  add('electrical', 'Main electrical room', level, null, null, 'No published size by number of homes was found.');
  add('generator', 'Generator room', level, null, null, 'No published size was found. It needs a room of its own with a 2-hour fire separation.');
  add('firePump', 'Fire pump room', level, null, null, 'No published size was found.');

  const wanted = rooms.filter((r) => r.floor === 'ground' && r.area), plan = planGround({ ...q.ground, wanted: [...wanted.map((r) => ({ id: r.id, area: r.area!, ...(r.id === 'vault' && vw && own.vault === undefined ? { side: vw.value } : {}) })), ...(q.amenity ? [{ id: 'amenity', area: q.amenity, side: amenityRow('side').value, shrink: true }] : [])] });
  for (const p of plan.placed) { const r = rooms.find((x) => x.id === p.id); if (r) r.box = p.box; }
  const left = wanted.filter((r) => plan.left.includes(r.id)), need = wanted.reduce((s, r) => s + r.area!, 0), row = coreRow('ground.lobby');
  if (wanted.length) checks.push(planCheck('rooms', 'Service rooms at the ground floor', left.length ? 'warn' : 'fine', row, left.length
    ? `${n0(need)} m\u00b2 of rooms are needed and no space on the corridor is left for ${left.map((r) => r.label.toLowerCase()).join(', ')}. ${q.below ? 'Put them in the garage or cut the shops.' : 'Add a basement, or cut the homes or shops at the ground.'}`
    : `${n0(need)} m\u00b2 fit${q.shops ? ' behind the shops and lobby' : ''}, of ${n0(boxArea(q.ground.ground))} m\u00b2 at the ground, each with a door on the corridor or outside.`));
  checks.push(...groundChecks(plan, q.ground.shops, q.loadingAt));

  // The room on the roof: only where the by-law gives its size.
  const top = boxArea(q.roof), seen = coreRow('penthouse.example'), towerRule = q.tower ? town('penthouse.tower.area') : null, share = town('penthouse.share'), high = (q.tower ? town('penthouse.tower.height') : null) ?? town('penthouse.height'), allowed = towerRule ? Math.min(top, towerRule.value) : share ? (top * share.value) / 100 : null;
  add('penthouse', 'Rooftop mechanical room', 'roof', towerRule ?? share, allowed, high ? `Up to ${n1(high.value)} m over the height limit.` : 'This municipality\u2019s limit was not found.');
  const p = rooms.at(-1)!;
  if (p.area) {
    const w = q.roof.x1 - q.roof.x0, d = q.roof.y1 - q.roof.y0, k = Math.sqrt(Math.min(1, p.area / top)), hx = (w * k) / 2, hy = (d * k) / 2, cx = Math.min(q.roof.x1 - hx, Math.max(q.roof.x0 + hx, q.lift.x)), cy = Math.min(q.roof.y1 - hy, Math.max(q.roof.y0 + hy, q.lift.y));
    p.box = { x0: cx - hx, x1: cx + hx, y0: cy - hy, y1: cy + hy };
  }
  if (allowed !== null) { const of = (100 * allowed) / top; checks.push(planCheck('penthouse', 'Rooftop mechanical room', of < seen.value ? 'warn' : 'fine', towerRule ?? share!, `Up to ${n0(allowed)} m\u00b2, ${n0(of)}% of the roof.${of < seen.value ? ` One Ottawa tower uses about ${n0(seen.value)}%, so the site may need its own zoning.` : ''}`)); }
  const over = coreRow('lift.overhead').value - q.storey;
  if (high) checks.push(planCheck('overrun', 'Lift shaft above the roof', over <= high.value ? 'fine' : 'warn', high, `The shaft rises about ${n1(over)} m past the roof; up to ${n1(high.value)} m may stand over the height limit.`));
  return { rooms, plan, bikes: long ? { long, short: short ? Math.ceil(q.homes * short.value - 1e-6) : 0 } : null, checks };
}
