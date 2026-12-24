/**
 * Pickup and drop-off beside an apartment building (SPEC Phase 17): a lay-by with an accessible loading zone, in the row
 * of parking nearest a lobby, and the other pickup spaces beside it.
 *
 * A lay-by is a widening of the driving aisle, not a parking space: a way in, a place to stop and a way out, driven
 * forward with the curb on the vehicle's right. The side aisle is level with the vehicle, with a curb ramp at the back,
 * and the curb is cut in the way out. The Building Code sets the aisle and the clear height; the other sizes come from
 * city and transit guides (apartment-checks.json). Pure functions.
 */
import type { LoadedRuleset } from '../rules/index.ts';
import { CHECK_RULES, limitRow, planCheck, type PlanCheck } from './apartmentFloor.ts';
import { inFrame, onGround, type Box, type Frame } from './apartmentForm.ts';
import type { Polygon, Pt } from '../geometry/index.ts';

export interface PickupRules { /** The City of Toronto's own sizes apply, and Wheel-Trans is the service. */ toronto: boolean; rules?: LoadedRuleset }
export interface PickupPlan {
  /** The lay-by, from the start of the way in to the end of the way out, and the way it is driven. */
  layby: Polygon; from: Pt; to: Pt;
  /** The walk beside it that reaches the curb, and the curb cut in the way out. */
  landing: Polygon[]; cut: Polygon;
  /** Parking spaces it takes the place of. */
  cost: number;
  /** Where the vehicle stops, the level aisle beside it, and the ramp up to the walk. */
  vehicle: Polygon; aisle: Polygon; ramp: Polygon;
  /** The other pickup spaces. */
  spaces: Polygon[];
  /** Spaces needed, the accessible one included. */
  needed: number;
  /** Way from the ramp to the nearest lobby door (m). */
  walk: number;
  /** Middle of the stop. */
  at: Pt;
  /** On the street: the paving that joins it to the pavement, and the sidewalk carried round behind it. */
  street?: { pave: Polygon; walk: Polygon[] };
  checks: PlanCheck[];
}
export interface AisleSize { length: number; width: number }
const at = (r: PickupRules, k: string) => limitRow(r.rules ?? CHECK_RULES, k);
/** The side aisle drawn: the municipality's size where it has a larger one. */
export const aisleSize = (r: PickupRules): AisleSize => { const s = (k: 'length' | 'width') => Math.max(at(r, `zone.aisle.${k}`).value, r.toronto ? at(r, `toronto.aisle.${k}`).value : 0); return { length: s('length'), width: s('width') }; };
/** The aisle the Building Code asks for, where a larger one does not fit. */
export const codeAisle = (r: PickupRules): AisleSize => ({ length: at(r, 'zone.aisle.length').value, width: at(r, 'zone.aisle.width').value });
/** Spaces for a number of homes, 0 below the size it is laid out from. One more where residents have no parking. */
export const pickupNeed = (r: PickupRules, homes: number, noParking = false): number => (homes < at(r, 'pickup.from').value ? 0 : Math.max(at(r, 'pickup.least').value, Math.ceil(homes * at(r, 'pickup.rate').value - 1e-9)) + (noParking ? 1 : 0));
/** Depth the stop and its aisle take from the edge of the driving aisle (m). */
export const pickupDepth = (r: PickupRules): number => at(r, 'zone.vehicle.width').value + aisleSize(r).width;
export const laybyOf = (r: PickupRules) => ({ into: at(r, 'layby.in').value, stop: Math.max(at(r, 'layby.stop').value, at(r, 'zone.vehicle.length').value), out: at(r, 'layby.out').value, cut: at(r, 'layby.cut').value, wide: Math.max(at(r, 'layby.width').value, at(r, 'zone.vehicle.width').value) });
/** Curb the lay-by takes along the parking aisle (m). */
export const pickupLength = (r: PickupRules): number => { const l = laybyOf(r); return l.into + l.stop + l.out; };

export interface PickupInput {
  rules: PickupRules; frame: Frame;
  size: AisleSize;
  /** Spaces to lay out, the accessible one included. */
  count: number;
  stalls: readonly Polygon[]; accessible: readonly Polygon[];
  /** The bays, and the depth of a row. */
  bays: readonly Polygon[]; stall: number;
  walkways: readonly Polygon[];
  /** What the stop may not stand on: loading, bins, access aisles and walks across the parking. */
  clear: readonly Polygon[];
  /** Walk to keep behind the aisle (m). */
  walk: number;
  doors: readonly { at: Pt; out: Pt }[];
}
/** The parking spaces nearest a place, for the other pickup spaces. Null where there are too few. */
export function spacesNear(f: Frame, to: Pt, count: number, stalls: readonly Polygon[], accessible: readonly Polygon[]): Polygon[] | null {
  const c = inFrame(f, to), special = accessible.map((p) => boxIn(f, p)), near = stalls.map((p) => ({ p, b: boxIn(f, p) })).filter(({ b }) => !special.some((x) => meet(x, b))).map(({ p, b }) => ({ p, d: Math.hypot((b.x0 + b.x1) / 2 - c.x, 2 * ((b.y0 + b.y1) / 2 - c.y)) })).sort((a, b) => a.d - b.d).slice(0, count);
  return near.length < count ? null : near.map((x) => x.p);
}
export interface PickupPlace { plan: Omit<PickupPlan, 'checks' | 'needed'>; /** Parking spaces the stop and the other pickup spaces take the place of. */ taken: Polygon[]; /** Of those, the ones that go. */ gone: Polygon[] }

const boxIn = (f: Frame, p: Polygon): Box => { const q = p.outer.map((v) => inFrame(f, v)), x = q.map((v) => v.x), y = q.map((v) => v.y); return { x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) }; };
const meet = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.01;
/** A place slides along its row in steps of this (m). */
const STEP = 0.25;
/** Metres of extra walk worth keeping one more parking space. */
const SPACE_WORTH = 4;

/** The best place for the stop: near a lobby, taking few spaces. Null where no row beside a walk has room. */
export function placePickup(q: PickupInput): PickupPlace | null {
  const f = q.frame, size = q.size, lay = laybyOf(q.rules), long = pickupLength(q.rules), wide = lay.wide, depth = wide + size.width;
  const box = (l: readonly Polygon[]) => l.map((p) => boxIn(f, p)), stalls = box(q.stalls), barred = [...box(q.clear), ...box(q.accessible)], walks = box(q.walkways), doors = q.doors.map((d) => inFrame(f, d.at));
  const ground = (l: readonly Pt[]): Polygon => { const g = l.map((p) => ({ x: f.a.x + f.u.x * p.x + f.n.x * p.y, y: f.a.y + f.u.y * p.x + f.n.y * p.y })), turn = g.reduce((s, p, i) => { const n = g[(i + 1) % g.length]!; return s + p.x * n.y - n.x * p.y; }, 0); return { outer: turn < 0 ? g.reverse() : g, holes: [] }; };
  let best: { cost: number; walk: number; v: Box; a: Box; r: Box; hit: number[]; shape: () => Pick<PickupPlan, 'layby' | 'from' | 'to' | 'landing' | 'cut'> } | null = null;
  for (const bay of box(q.bays)) {
    // The rows of a bay run along the longer way its spaces stand side by side.
    const inside = stalls.filter((s) => meet(s, bay)), upright = inside.length > 0 && inside[0]!.y1 - inside[0]!.y0 > inside[0]!.x1 - inside[0]!.x0;
    if (!inside.length) continue;
    const [A0, A1, B0, B1] = upright ? [bay.x0, bay.x1, bay.y0, bay.y1] : [bay.y0, bay.y1, bay.x0, bay.x1];
    /** A box from its extent along the row and away from the wall behind it. */
    const make = (a0: number, a1: number, b0: number, b1: number): Box => (upright ? { x0: a0, x1: a1, y0: Math.min(b0, b1), y1: Math.max(b0, b1) } : { x0: Math.min(b0, b1), x1: Math.max(b0, b1), y0: a0, y1: a1 });
    for (const [back, dir] of [[B0, 1], [B1, -1]] as const) {
      const edge = back + dir * q.stall, behind = edge - dir * depth, inner = edge - dir * wide;
      // Driven forward with the curb on the vehicle's right.
      const along = upright ? f.u : f.n, curb = upright ? { x: -dir * f.n.x, y: -dir * f.n.y } : { x: -dir * f.u.x, y: -dir * f.u.y }, ahead = along.y * curb.x - along.x * curb.y > 0, first = ahead ? lay.into : lay.out;
      for (let a = A0; a + long <= A1 + 1e-6; a += STEP) {
        const s0 = a + first, s1 = s0 + lay.stop, v = make(s0, s1, inner, edge), m = s0 + (lay.stop - size.length) / 2, taken = make(a, a + long, back, edge), deep = make(s0, s1, behind, edge);
        if (barred.some((x) => meet(x, taken) || meet(x, deep)) || !stalls.some((s) => meet(s, v))) continue;
        // The walk behind is there for the length of the stop and the curb cut.
        const c0 = ahead ? s1 : s0 - lay.cut, past = make(Math.min(s0, c0), Math.max(s1, c0 + lay.cut), behind - dir * (q.walk - 0.05), behind), cover = walks.reduce((s, w) => s + Math.max(0, Math.min(w.x1, past.x1) - Math.max(w.x0, past.x0)) * Math.max(0, Math.min(w.y1, past.y1) - Math.max(w.y0, past.y0)), 0);
        if (cover < 0.98 * (past.x1 - past.x0) * (past.y1 - past.y0)) continue;
        const on = make(m, m + size.length, behind, inner), r = make(m + size.length / 2 - 1, m + size.length / 2 + 1, behind - dir * 1.2, behind), c = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
        const walk = Math.min(...doors.map((d) => Math.abs(d.x - c.x) + Math.abs(d.y - c.y))), hit = stalls.flatMap((s, i) => (meet(s, taken) ? [i] : [])), cost = walk + hit.length * SPACE_WORTH;
        if (best && cost >= best.cost - 1e-6) continue;
        best = { cost, walk, v, a: on, r, hit, shape: () => {
          const p = (al: number, b: number) => (upright ? { x: al, y: b } : { x: b, y: al }), one = (al: number, b: number) => ground([p(al, b)]).outer[0]!, mid = (inner + edge) / 2, far = c0 === s1 ? s1 + lay.cut : s0 - lay.cut, near = c0 === s1 ? s1 : s0, slope = inner + (dir * wide * lay.cut) / lay.out;
          return {
            layby: ground([p(a, edge), p(s0, inner), p(s1, inner), p(a + long, edge)]), from: one(ahead ? s0 : s1, mid), to: one(ahead ? s1 : s0, mid),
            landing: dir * (inner - back) > 0.01 ? [ground([p(s0, back), p(s1, back), p(s1, inner), p(s0, inner)]), ground([p(near, back), p(far, back), p(far, slope), p(near, inner)])] : [ground([p(near, back), p(far, back), p(far, slope), p(near, back)])],
            cut: ground([p(near, inner - dir * 1.2), p(far, slope - dir * 1.2), p(far, slope), p(near, inner)]),
          };
        } };
      }
    }
  }
  if (!best) return null;
  const mid = { x: (best.v.x0 + best.v.x1) / 2, y: (best.v.y0 + best.v.y1) / 2 }, special = box(q.accessible), left = stalls.map((s, i) => ({ s, i })).filter(({ s, i }) => !best!.hit.includes(i) && !special.some((x) => meet(x, s)));
  const near = left.sort((a, b) => { const d = ({ s }: { s: Box }) => Math.hypot((s.x0 + s.x1) / 2 - mid.x, 2 * ((s.y0 + s.y1) / 2 - mid.y)); return d(a) - d(b); }).slice(0, Math.max(0, q.count - 1));
  if (near.length < q.count - 1) return null;
  const c = onGround(f, best.v).outer, gone = best.hit.map((i) => q.stalls[i]!), spaces = near.map(({ i }) => q.stalls[i]!);
  return { plan: { ...best.shape(), cost: best.hit.length, vehicle: onGround(f, best.v), aisle: onGround(f, best.a), ramp: onGround(f, best.r), spaces, walk: best.walk, at: { x: (c[0]!.x + c[2]!.x) / 2, y: (c[0]!.y + c[2]!.y) / 2 } }, taken: [...gone, ...spaces], gone };
}

export interface PickupFacts {
  rules: PickupRules; homes: number; needed: number; provided: number;
  /** Nothing where the stop is not on the site. */
  zone: { size: AisleSize; /** Parking spaces the lay-by takes the place of. */ cost: number; walk: number; seen: boolean; /** On the street. */ street: boolean; /** The door it is nearest to is a principal entrance, on a street. */ principal: boolean; /** A longer truck drives in and out forward. */ through: boolean; /** Radius of the widest circle on the pavement (m). */ circle: number; /** The truck's space or a garage ramp is in the way. */ clash: string | null } | null;
  /** Front of the block on a street, for a lay-by (m). */
  front: number;
  /** Why it is not on the street, where one was looked for. */
  why?: string;
}
const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 2 });
/** What the stop meets, section by section. */
export function checkPickup(q: PickupFacts): PlanCheck[] {
  const l = (k: string) => at(q.rules, k), out: PlanCheck[] = [], z = q.zone, rate = l('pickup.rate'), from = l('pickup.from');
  if (!z) {
    const need = l('layby.in').value + l('layby.stop').value + l('layby.out').value, room = q.front >= need;
    out.push(planCheck('zone', 'Accessible loading zone', room ? 'warn' : 'stop', from, room ? `No room on the site. A lay-by ${n1(need)} m long and ${n1(l('layby.width').value)} m wide would fit on the ${n1(q.front)} m street front, with a curb cut of at least ${n1(l('layby.cut').value)} m in the way out. It needs the municipality's approval and is not drawn.` : `None: no room on the site, and the street front is too short for a lay-by of ${n1(need)} m.`));
    if (q.why) out[0]!.text += ` ${q.why}`;
    return out;
  }
  const size = z.size, code = l('zone.aisle.width'), len = l('zone.aisle.length'), tor = l('toronto.aisle.width'), vehicle = l('zone.vehicle.length'), low = size.width < code.value - 1e-6 || size.length < len.value - 1e-6, small = q.rules.toronto && (size.width < tor.value - 1e-6 || size.length < l('toronto.aisle.length').value - 1e-6);
  out.push(planCheck('count', 'Pickup and drop-off spaces', q.provided >= q.needed ? 'fine' : 'warn', rate, `${q.provided} for ${q.homes} homes; ${q.needed} suggested. No zoning by-law read sets a number.`));
  const why = q.why ? ` ${q.why}` : '';
  out.push(planCheck('zone', 'Accessible loading zone', 'fine', z.street ? l('layby.corner') : from, z.street ? `On the street, at least ${n1(l('layby.corner').value)} m from a crossing street and ${n1(l('layby.driveway').value)} m from the block's driveways.` : `On the site, beside the parking aisle.${why}`));
  if (z.street) out.push(planCheck('approval', 'Municipal approval', 'ask', l('layby.corner'), 'A lay-by on the street needs it. Bus stops and sight lines are not on the plan.'));
  out.push(planCheck('entrance', 'Principal entrance', z.principal ? 'fine' : 'warn', l('layby.corner'), z.principal ? 'It serves a principal entrance on the street.' : 'It serves a second entrance on the parking side, not the principal entrance on the street.'));
  const way = l('layby.in');
  out.push(planCheck('layby', 'Lay-by', 'fine', way, `${n1(way.value)} m way in, ${n1(l('layby.stop').value)} m to stop and ${n1(l('layby.out').value)} m way out, driven forward with the curb on the vehicle's right. ${z.street ? 'It takes no parking spaces on the site.' : `It takes the place of ${z.cost} parking spaces. These are lengths for a street; none was found for a private drive.`}${q.rules.toronto ? '' : ' Toronto figures stand in here: confirm with the municipality.'}`));
  out.push(planCheck('aisle', 'Side aisle', low ? 'stop' : small ? 'warn' : 'fine', small && !low ? tor : code, `${n1(size.length)} by ${n1(size.width)} m; at least ${n1(len.value)} by ${n1(code.value)} m${q.rules.toronto ? `, and ${n1(l('toronto.aisle.length').value)} by ${n1(tor.value)} m in the City's guide` : ''}.`));
  out.push(planCheck('vehicle', 'Vehicle space', 'fine', vehicle, `${n1(vehicle.value)} by ${n1(l('zone.vehicle.width').value)} m. The Building Code gives no size for it.`));
  const high = q.rules.toronto ? l('toronto.height') : l('zone.height');
  out.push(planCheck('height', 'Clear height', 'fine', high, `Open to the sky, with no building over the stop or its way in. Any canopy must clear ${n1(l('zone.height').value)} m${q.rules.toronto ? `, or ${n1(l('toronto.height').value)} m by the City's guide` : ''}.`));
  const near = l('zone.door'), far = l('zone.door.stop');
  out.push(planCheck('door', 'Distance to an accessible door', z.walk <= near.value ? 'fine' : z.walk <= far.value ? 'warn' : 'stop', z.walk <= far.value ? near : far, `${n1(Math.round(z.walk))} m by the walk; within ${n1(near.value)} m, and never over ${n1(far.value)} m.`));
  const circle = l('transit.circle'), other = q.rules.toronto ? '' : ' Wheel-Trans figures stand in here: confirm with the transit service.', car = `a ${n1(l('transit.vehicle').value)} m vehicle`;
  if (z.street) out.push(planCheck('turn', 'Accessible transit vehicle turning', 'fine', way, `The vehicle pulls in and leaves forward along the street, with no turn on the site.${other}`));
  else out.push(planCheck('turn', 'Accessible transit vehicle turning', z.circle >= circle.value ? 'fine' : z.through ? 'warn' : 'stop', circle, (z.circle >= circle.value ? `A ${n1(circle.value)} m circle fits on the pavement.` : z.through ? `A ${n1(circle.value)} m circle does not fit, but the longer collection truck drives in and out forward, so ${car} can. A turning path drawing is needed.` : `A ${n1(circle.value)} m circle does not fit and there is no way round, so ${car} would have to reverse out.`) + other));
  out.push(planCheck('route', 'Barrier-free route', 'ask', code, 'A level aisle, a curb ramp and a walk to the door are drawn with no steps. Confirm the grades.'));
  out.push(planCheck('seen', 'Seen from the lobby', z.seen ? 'fine' : 'warn', l('pickup.least'), z.seen ? 'The stop is in line of sight of a lobby door.' : 'A building stands between the stop and the lobby door.'));
  out.push(planCheck('clash', 'Clear of trucks and the garage ramp', z.clash ? 'stop' : 'fine', l('pickup.least'), z.clash ?? 'The stop is clear of the loading space, the bins and any garage ramp.'));
  return out;
}
