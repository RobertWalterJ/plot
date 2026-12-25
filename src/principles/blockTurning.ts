/**
 * What the turning check tests in one laid-out block: which vehicle goes where, what stands in its way with every parking
 * space full, and the spare spaces that could take snow in winter (SPEC section 6). Pure functions.
 */
import { centroid, difference, offset, polygonArea, pointInPolygon, pt, rect, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { GARAGE_DEFAULTS, garageParams } from './undergroundParking.ts';
import type { Ramp } from './garageRamp.ts';
import { planCheck, type LimitRow, type PlanCheck } from './limits.ts';
import type { TurnGoal, TurnSite } from './turningSearch.ts';
import { checkTurning, widthOnCurve, type TurnReport, type TurnTask } from './vehicleCheck.ts';
import { EDIT_RANGE, VEHICLE_IDS, VEHICLE_USES, usualVehicle, vehicleOf, type TestVehicle, type TurnRules, type VehicleChoice, type VehicleUse } from './vehicles.ts';
import type { WasteRoom } from './waste.ts';

export interface TurnBlock {
  block: Polygon;
  /** Pavement and gates, bins and enclosures; null where the block leaves no way in for a truck. */
  room: WasteRoom | null;
  /** All paved parking land, its spaces, and the accessible ones among them. */
  parking: Polygon[]; stalls: Polygon[]; accessible: Polygon[];
  loading: Polygon[];
  /** Waste pads with no enclosure to drive up to. */
  pads: Polygon[];
  /** Buildings, walls, benches, racks and the like. */
  solids: Polygon[];
  /** Middles of trees. */
  trees: Pt[];
  /** Snow storage on open land. */
  snow: Polygon[];
  doors: Pt[];
  fireLines: Pt[][];
  ramps: Pick<Ramp, 'at' | 'down' | 'open' | 'drive' | 'curve'>[];
  /** Spaces at the surface that are asked for; null where not known. */
  required: number | null;
}
export interface TurnSettings { vehicles?: Partial<Record<VehicleUse, VehicleChoice>>; winter?: { on?: boolean; from: number; to: number } }
/** Winter where the person set none: December to March, a suggestion. */
export const WINTER = { from: 12, to: 3 };

export interface Winter {
  /** Spaces drawn, asked for, and taken by snow. */
  summer: number; required: number | null; taken: Polygon[]; winter: number;
  /** Snow storage wanted, on open land, and still without a place (m2). */
  need: number; open: number; short: number;
  checks: PlanCheck[];
}
export interface BlockTurning { vehicles: Partial<Record<VehicleUse, TestVehicle>>; report: TurnReport; winter: Winter | null; /** The check run again with the snow in place. */ inWinter: TurnReport | null }

/** Half the width of a tree trunk with its guard, and how near a truck stops to bins on the curb and to the end of a fire route (m): drawing and search settings, not standards. */
const TRUNK = 0.3, BINS = 6, END = 5;
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), gapOf = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const sides = (p: Polygon): { length: number; width: number } => { const o = p.outer, long = Math.max(...o.map((a, i) => gapOf(a, o[(i + 1) % o.length]!))); return { length: long, width: polygonArea(p) / long }; };

export function siteOf(b: TurnBlock): TurnSite | null {
  if (!b.room?.gates.length) return null;
  const pads = b.room.enclosures.map((e) => e.pad), stops = [...b.loading, ...b.room.enclosures.map((e) => e.approach)];
  // Pads share an edge with the approach: drawn in a hand's width so the front of the truck can stand at the gates.
  const solids = [...b.solids, ...offset(difference([...b.stalls], stops), -0.05), ...offset(pads, -0.1), ...b.trees.map((t) => rect(t.x - TRUNK, t.y - TRUNK, t.x + TRUNK, t.y + TRUNK))];
  return { road: difference(union([...b.room.pavement, ...b.loading, ...b.room.enclosures.map((e) => e.approach)]), [...b.stalls.filter((s) => !stops.some((x) => pointInPolygon(centroid(s.outer), x))), ...pads]), solids, lot: b.block, gates: b.room.gates };
}

/** The stops of a block, each driven to on its own. */
export function tasksOf(b: TurnBlock): TurnTask[] {
  const out: TurnTask[] = [], gates = b.room?.gates ?? [], away = (p: Pt) => Math.min(Infinity, ...gates.map((g) => gapOf(g.at, p))), many = (n: number, i: number) => (n > 1 ? ` ${i + 1}` : '');
  const rooms = b.room?.enclosures ?? [];
  rooms.forEach((e, i) => out.push({ id: `waste-${i + 1}`, use: 'waste', label: e.inside ? 'Collection truck to the staging area at the building' : `Collection truck to waste enclosure${many(rooms.length, i)}`, goals: [{ kind: 'face', at: e.face, heading: e.heading }] }));
  if (!rooms.length) b.pads.forEach((p, i) => out.push({ id: `pad-${i + 1}`, use: 'waste', label: `Collection truck to waste pad${many(b.pads.length, i)}`, goals: [{ kind: 'near', at: centroid(p.outer), within: BINS }] }));
  // Bins set out along a lane: the farthest from the street, then the farthest from that.
  const spots = (b.room?.homes ?? []).flatMap((h) => (h.at && !h.street ? [h.at] : [])), first = [...spots].sort((a, c) => away(c) - away(a))[0];
  if (first) {
    const second = [...spots].sort((a, c) => Math.min(gapOf(c, first), away(c)) - Math.min(gapOf(a, first), away(a)))[0]!, stops = gapOf(first, second) > 4 * BINS ? [first, second] : [first];
    stops.forEach((at, i) => out.push({ id: `bins-${i + 1}`, use: 'waste', label: `Collection truck to the farthest bins${i ? ' the other way' : ''}`, goals: [{ kind: 'near', at, within: BINS }] }));
  }
  b.loading.forEach((space, i) => out.push({ id: `loading-${i + 1}`, use: 'loading', label: `Truck to loading space${many(b.loading.length, i)}`, goals: [{ kind: 'space', space }], room: sides(space) }));
  const ends = b.fireLines.flatMap((l) => (l.length > 1 ? [away(l[0]!) > away(l.at(-1)!) ? l[0]! : l.at(-1)!] : [])).filter((p, i, a) => a.findIndex((o) => gapOf(o, p) < 2 * END) === i).sort((a, c) => away(c) - away(a)).slice(0, 3);
  ends.forEach((at, i) => out.push({ id: `fire-${i + 1}`, use: 'fire', label: `Fire truck to the end of fire route${many(ends.length, i)}`, goals: [{ kind: 'near', at, within: END }] }));
  b.ramps.forEach((r, i) => { if (!r.drive) out.push({ id: `ramp-${i + 1}`, use: 'car', label: `Car to garage ramp${many(b.ramps.length, i)}`, goals: [{ kind: 'face', at: r.at, heading: r.down } satisfies TurnGoal], extra: [r.open] }); });
  return out;
}

/** The spare parking spaces that could take the snow with no place on open land: never an accessible space, never one asked for. */
export function winterOf(b: TurnBlock, rules: TurnRules): Winter {
  const row = rules.town('snow') ?? rules.design('snow'), need = totalArea(b.parking) * row.value, open = totalArea(b.snow), checks: PlanCheck[] = [];
  const spare = b.required === null ? 0 : Math.max(0, b.stalls.length - Math.ceil(b.required - 1e-9)), at = (p: Polygon) => centroid(p.outer), far = (p: Polygon) => Math.min(Infinity, ...b.doors.map((d) => gapOf(d, at(p))));
  const may = b.stalls.filter((s) => !b.accessible.some((a) => pointInPolygon(at(s), a))).sort((a, c) => far(c) - far(a)), taken: Polygon[] = [];
  let left = need - open;
  for (const s of may) { if (left <= 0 || taken.length >= spare) break; taken.push(s); left -= polygonArea(s); }
  const short = Math.max(0, left), share = (row.value * 100).toLocaleString('en-CA', { maximumFractionDigits: 1 });
  checks.push(planCheck('snow', 'Snow storage', short > 0.5 ? 'warn' : 'fine', row, `${n0(need)} m\u00b2 wanted, ${share} percent of the parking and drives. ${n0(open)} m\u00b2 is on open land${taken.length ? ` and ${n0(totalArea(taken))} m\u00b2 on ${taken.length} spare ${taken.length === 1 ? 'space' : 'spaces'}` : ''}.${short > 0.5 ? ` ${n0(short)} m\u00b2 has no place: ${b.required === null ? 'the number of spaces asked for is not known, so none is offered' : 'no other space is spare'}. Truck the snow away or leave more open land.` : ''}`));
  const must = rules.town('required');
  checks.push(must ? planCheck('snowSpaces', 'Snow on parking spaces', 'fine', must, `${must.text} Only spaces beyond the number asked for are used.`) : planCheck('snowSpaces', 'Snow on parking spaces', 'ask', rules.design('snow'), 'No municipal rule was found. Ask the municipality. Only spaces beyond the number asked for are used.'));
  return { summer: b.stalls.length, required: b.required, taken, winter: b.stalls.length - taken.length, need, open, short, checks };
}

export interface BlockTurningQuery {
  block: TurnBlock; settings: TurnSettings;
  town: { id: string; name: string } | null;
  truck: { length: number; own: boolean };
  deadEnd: LimitRow;
}
export const turningVehicles = (q: Pick<BlockTurningQuery, 'block' | 'settings' | 'town' | 'truck'>): Partial<Record<VehicleUse, TestVehicle>> => {
  const space = q.block.loading.length ? Math.max(...q.block.loading.map((l) => sides(l).length)) : null, uses = new Set<VehicleUse>(tasksOf(q.block).map((t) => t.use));
  if (q.block.ramps.length) uses.add('car');
  return Object.fromEntries([...uses].map((use) => { const own = q.settings.vehicles?.[use]; return [use, (own && vehicleOf(own)) || usualVehicle(use, { town: q.town, truck: q.truck, bins: !!q.block.room?.enclosures.length, space })]; }));
};

export function blockTurning(q: BlockTurningQuery, rules: TurnRules): BlockTurning {
  const site = siteOf(q.block), vehicles = turningVehicles(q), tasks = tasksOf(q.block), gap = rules.design('gap');
  const at = { tasks, vehicles, town: q.town?.name ?? null, deadEnd: q.deadEnd };
  const report: TurnReport = site ? checkTurning({ ...at, site }, rules) : { results: [] };
  if (vehicles.car && !vehicles.car.missing.length) report.results.push(...q.block.ramps.flatMap((r, i) => (r.curve ? [passing(vehicles.car!, r.curve, gap, `lanes-${i + 1}`)] : [])));
  // How high the trucks reach only matters under something: the routes tested are all in the open.
  const trucks = Object.entries(vehicles).filter(([k]) => k !== 'car').map(([, v]) => v);
  if (site && trucks.length && report.results.length) report.results.push({ id: 'height', use: 'waste', level: 'fine', check: planCheck('height', 'Clear height on the routes', 'fine', rules.design('snow'), `No building stands over the routes tested. ${trucks.map((v) => `${v.name}: ${v.height === null ? 'height not found' : `${v.height.toLocaleString('en-CA')} m high`}`).join('. ')}. Overhead wires and tree branches are not on the plan.`), ...NOTHING });
  const w = q.settings.winter?.on ? winterOf(q.block, rules) : null;
  const inWinter = w && site ? checkTurning({ ...at, site, snow: [...q.block.snow, ...w.taken] }, rules) : null, rank = { fine: 0, warn: 1, ask: 2, stop: 3 };
  // The search does not try every way. One that works between piles of snow works without them too.
  for (const r of inWinter?.results ?? []) { const i = report.results.findIndex((x) => x.id === r.id); if (i >= 0 && rank[r.level] < rank[report.results[i]!.level]) report.results[i] = r; }
  if (!report.results.some((r) => r.use === 'waste' && r.level === 'stop')) delete report.privately;
  return { vehicles, report, winter: w, inWinter };
}
/** Clean saved settings: known vehicles, sizes inside their range, real months. */
export function cleanTurning(raw: unknown): TurnSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as TurnSettings, out: TurnSettings = {}, vehicles: NonNullable<TurnSettings['vehicles']> = {};
  for (const use of VEHICLE_USES) {
    const c = r.vehicles?.[use];
    if (!c || !VEHICLE_IDS.includes(c.id)) continue;
    const edit = Object.fromEntries(Object.entries(c.edit ?? {}).filter(([k, v]) => { const m = EDIT_RANGE[k as keyof typeof EDIT_RANGE]; return m && typeof v === 'number' && v >= m[0] && v <= m[1]; }));
    vehicles[use] = { id: c.id, ...(Object.keys(edit).length ? { edit } : {}) };
  }
  if (Object.keys(vehicles).length) out.vehicles = vehicles;
  const month = (v: unknown, or: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 12 ? (v as number) : or);
  if (r.winter) out.winter = { ...(r.winter.on ? { on: true } : {}), from: month(r.winter.from, WINTER.from), to: month(r.winter.to, WINTER.to) };
  return out;
}
const NOTHING = { path: [], back: [], body: [], wheels: [], tracks: { front: [], rear: [] }, stands: [], vehicle: '', spot: null, clear: null };

/** Two cars passing on the curve of a ramp: the width each takes on its own lane. */
function passing(car: TestVehicle, c: NonNullable<Ramp['curve']>, gap: LimitRow, id: string): TurnReport['results'][number] {
  const median = garageParams(GARAGE_DEFAULTS)['curve.median'], one = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
  const lanes = [{ name: 'inside', width: c.inside, radius: c.radius - (median + c.inside) / 2 }, { name: 'outside', width: c.outside, radius: c.radius + (median + c.outside) / 2 }].map((l) => { const takes = widthOnCurve(car, l.radius); return { ...l, takes, spare: takes === null ? -1 : (l.width - takes) / 2 }; });
  const worst = lanes.reduce((a, b) => (b.spare < a.spare ? b : a)), level = worst.spare < 0 ? 'stop' : worst.spare < gap.value - 0.005 ? 'warn' : 'fine';
  return { id, use: 'car', level, check: planCheck(id, 'Two cars passing on the ramp curve', level, gap, `${car.name}: ${lanes.map((l) => (l.takes === null ? `it cannot turn as tightly as the ${l.name} lane` : `it takes ${one(l.takes)} m of the ${one(l.width)} m ${l.name} lane`)).join(', and ')}. ${worst.spare >= 0 ? `The least room is ${one(worst.spare)} m on each side.` : ''}`.trim()), ...NOTHING };
}
